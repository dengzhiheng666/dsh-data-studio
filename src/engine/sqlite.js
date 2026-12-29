/**
 * SQLite source/import query engine backed by Node's built-in node:sqlite.
 *
 * - Persistent SQLite files are opened with `readOnly: true` and query_only.
 * - Every user query gets a SQLite authorizer allowing only read actions.
 * - Flat files are imported into an in-memory SQLite connection (one table).
 * - Queries stop after `limit + 1` rows so `truncated` is known.
 *
 * node:sqlite is synchronous. Long imports/queries must be run by a Worker in
 * the DSH plugin so a large source cannot block the host event loop.
 */

import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { DatabaseSync, constants as C } from "node:sqlite";
import { StudioError } from "./errors.js";
import { redact } from "./secrets.js";
import { validateReadSql, validateSourceSql, isDataWriteSql, SQL_PRAGMA_WRITES } from "./sql-guard.js";
import { readDataFile, expandHome, dataFileKindFromPath } from "./importers.js";
import { DB_FILE_EXTS } from "./state-store.js";

export const MAX_QUERY_ROWS = 2000;
export const MAX_SCHEMA_TABLES = 240;
export const MAX_SCHEMA_COLUMNS = 2600;
export const DEFAULT_QUERY_LIMIT = 500;
export const FILE_CACHE_LIMIT = 6;

export const SOURCE_KINDS = Object.freeze({
  sqlite: { label: "SQLite", dialect: "SQLite" },
  file: { label: "Data file", dialect: "SQLite (virtual)" },
});

const READ_ONLY_ACTIONS = new Set([
  C.SQLITE_SELECT,
  C.SQLITE_READ,
  C.SQLITE_FUNCTION,
  C.SQLITE_RECURSIVE,
  C.SQLITE_PRAGMA,
]);

const READ_WRITE_ACTIONS = new Set([
  ...READ_ONLY_ACTIONS,
  C.SQLITE_INSERT,
  C.SQLITE_UPDATE,
  C.SQLITE_DELETE,
]);

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

export { quoteIdent };

function clampInt(value, fallback, low, high) {
  if (value === null || value === undefined || value === "") return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(low, Math.min(high, Math.trunc(number)));
}

function sourcePath(source) {
  const raw = typeof source === "string" ? source : (source && source.path);
  if (!raw) throw new StudioError("This data source is missing its file path.", { kind: "config" });
  const resolved = path.resolve(expandHome(raw));
  let stat;
  try { stat = fs.statSync(resolved); } catch { stat = null; }
  if (!stat || !stat.isFile()) {
    throw new StudioError(`File not found: ${resolved}`, { kind: "not_found" });
  }
  return resolved;
}

/**
 * Authorizer for user queries. Write/DDL/ATTACH/transaction actions are denied;
 * safe PRAGMA reads (table_info etc.) and SELECT/READ/FUNCTION/RECURSIVE are
 * allowed. load_extension is denied even though node:sqlite disables it by default.
 */
export function installReadOnlyAuthorizer(db) {
  if (!db || typeof db.setAuthorizer !== "function") return false;
  db.setAuthorizer((action, arg1, arg2) => {
    if (!READ_ONLY_ACTIONS.has(action)) return C.SQLITE_DENY;
    if (action === C.SQLITE_PRAGMA) {
      const name = String(arg1 || "").toLowerCase();
      return SQL_PRAGMA_WRITES.has(name) ? C.SQLITE_DENY : C.SQLITE_OK;
    }
    if (action === C.SQLITE_FUNCTION) {
      const name = String(arg2 || arg1 || "").toLowerCase();
      if (name === "load_extension") return C.SQLITE_DENY;
    }
    return C.SQLITE_OK;
  });
  return true;
}

/**
 * Authorizer used only for SQLite sources explicitly marked read-write.
 * It permits data changes but continues to deny DDL, ATTACH, transactions and
 * administrative PRAGMAs, complementing the lexical validator.
 */
export function installWritableAuthorizer(db) {
  if (!db || typeof db.setAuthorizer !== "function") return false;
  db.setAuthorizer((action, arg1, arg2) => {
    if (!READ_WRITE_ACTIONS.has(action)) return C.SQLITE_DENY;
    if (action === C.SQLITE_PRAGMA) {
      const name = String(arg1 || "").toLowerCase();
      return SQL_PRAGMA_WRITES.has(name) ? C.SQLITE_DENY : C.SQLITE_OK;
    }
    if (action === C.SQLITE_FUNCTION) {
      const name = String(arg2 || arg1 || "").toLowerCase();
      if (name === "load_extension") return C.SQLITE_DENY;
    }
    return C.SQLITE_OK;
  });
  return true;
}

function closeQuietly(db) {
  try { db.close(); } catch { /* ignore */ }
}

function openSqliteReadOnly(filePath) {
  const db = new DatabaseSync(filePath, { readOnly: true });
  try {
    try { db.exec("PRAGMA query_only = ON"); } catch { /* optional */ }
  } catch (error) {
    closeQuietly(db);
    throw error;
  }
  return db;
}

function openSqliteWritable(filePath) {
  const db = new DatabaseSync(filePath);
  try {
    try { db.exec("PRAGMA busy_timeout = 5000"); } catch { /* optional */ }
    installWritableAuthorizer(db);
  } catch (error) {
    closeQuietly(db);
    throw error;
  }
  return db;
}

function tableAccumulator() {
  return { tables: new Map(), columnCount: 0, truncated: false };
}

function addTable(acc, schemaName, tableName, tableType = "TABLE") {
  const key = `${schemaName || ""}\u0000${tableName}`;
  if (!acc.tables.has(key)) {
    if (acc.tables.size >= MAX_SCHEMA_TABLES) {
      acc.truncated = true;
      return null;
    }
    acc.tables.set(key, {
      schema: String(schemaName || ""),
      name: String(tableName),
      type: String(tableType || "").toUpperCase().includes("VIEW") ? "view" : "table",
      columns: [],
    });
  }
  return acc.tables.get(key);
}

function addColumn(acc, table, name, dataType = "", nullable = null, pk = false,
  fk = null, position = null, unique = false) {
  if (!table || !name) return;
  if (acc.columnCount >= MAX_SCHEMA_COLUMNS) {
    acc.truncated = true;
    return;
  }
  const col = {
    name: String(name),
    type: String(dataType || ""),
    nullable,
    pk: Boolean(pk),
  };
  if (unique) col.unique = true;
  if (fk) col.fk = fk;
  if (position !== null && position !== undefined) col.position = position;
  table.columns.push(col);
  acc.columnCount += 1;
}

function finishSchema(acc) {
  const tables = Array.from(acc.tables.values());
  for (const table of tables) {
    table.columns.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    for (const col of table.columns) delete col.position;
  }
  return tables;
}

/** @internal Exported for tests and catalog diagnostics. */
export function schemaSqlite(filePath) {
  const db = openSqliteReadOnly(filePath);
  try {
    const acc = tableAccumulator();
    const names = db.prepare(
      "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name",
    ).all();
    for (const info of names) {
      const name = info.name;
      const table = addTable(acc, "main", name, info.type);
      if (!table) continue;
      const fkMap = new Map();
      let uniqueColumns = new Set();
      try {
        for (const row of db.prepare(`PRAGMA foreign_key_list(${quoteIdent(name)})`).all()) {
          // PRAGMA returns one row per FK column; KFW maps by local column name and lets last win.
          fkMap.set(row.from, { ref_table: row.table, ref_column: row.to });
        }
      } catch { /* views/odd schemas */ }
      try {
        for (const idx of db.prepare(`PRAGMA index_list(${quoteIdent(name)})`).all()) {
          if (!idx.unique) continue;
          if (idx.partial) continue;
          const indexed = db.prepare(`PRAGMA index_info(${quoteIdent(idx.name)})`).all()
            .map((row) => row.name).filter((columnName) => columnName !== null && columnName !== undefined);
          if (indexed.length === 1) uniqueColumns.add(indexed[0]);
        }
      } catch { /* views/odd indexes */ }
      try {
        for (const row of db.prepare(`PRAGMA table_info(${quoteIdent(name)})`).all()) {
          addColumn(
            acc, table, row.name, row.type || "", !row.notnull, Boolean(row.pk),
            fkMap.get(row.name) || null, row.cid, uniqueColumns.has(row.name),
          );
        }
      } catch { /* views */ }
    }
    return { tables: finishSchema(acc), truncated: acc.truncated };
  } finally {
    closeQuietly(db);
  }
}

/**
 * Describe a persistent SQLite database using read-only PRAGMAs.
 * Returns the KFW-compatible connection/schema payload.
 */
export function describeSqliteSource(source) {
  const started = performance.now();
  const filePath = sourcePath(source);
  let result;
  try {
    result = schemaSqlite(filePath);
  } catch (error) {
    if (error instanceof StudioError) throw error;
    throw new StudioError(`Connection failed: ${redact(error.message, source)}`, { kind: "connection", cause: error });
  }
  const warnings = [];
  if (result.truncated) {
    warnings.push(`The schema is large; only the first ${MAX_SCHEMA_TABLES} tables/columns are shown.`);
  }
  const kind = "sqlite";
  return {
    ok: true,
    source: (source && source.name) || kind,
    kind,
    dialect: SOURCE_KINDS[kind].dialect,
    serverVersion: "",
    latencyMs: Math.max(0, Math.round(performance.now() - started)),
    tableCount: result.tables.length,
    tables: result.tables,
    truncated: Boolean(result.truncated),
    warnings,
  };
}

// ---------------------------------------------------------------------------
// In-memory SQLite table for imported flat files
// ---------------------------------------------------------------------------

function toSqliteValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "bigint" || typeof value === "number" || typeof value === "string") return value;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function jsonValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") {
    return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(value) : value.toString();
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    const raw = Buffer.isBuffer(value) ? value : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    return `0x${raw.subarray(0, 128).toString("hex")}${raw.length > 128 ? "…" : ""}`;
  }
  if (value instanceof Date) return value.toISOString();
  return String(value).slice(0, 20_000);
}

/**
 * Build an in-memory one-table SQLite database from a flat file.
 * @returns {{db: DatabaseSync, conn: DatabaseSync, table: string, meta: object}}
 */
export function buildFileDatabase(source, options = {}) {
  const result = readDataFile(source, options);
  const db = new DatabaseSync(":memory:");
  let table;
  try {
    const definitions = result.columns.map((name, index) => `${quoteIdent(name)} ${result.columnTypes[index]}`);
    table = result.table;
    db.exec(`CREATE TABLE ${quoteIdent(table)} (${definitions.join(", ")})`);
    if (result.rows.length) {
      const placeholders = result.columns.map(() => "?").join(", ");
      const insert = db.prepare(`INSERT INTO ${quoteIdent(table)} VALUES (${placeholders})`);
      db.exec("BEGIN");
      try {
        for (const row of result.rows) insert.run(...row.map(toSqliteValue));
        db.exec("COMMIT");
      } catch (error) {
        try { db.exec("ROLLBACK"); } catch { /* ignore */ }
        throw error;
      }
    }
    try { db.exec("PRAGMA query_only = ON"); } catch { /* authorizer still applies */ }
    installReadOnlyAuthorizer(db);
  } catch (error) {
    closeQuietly(db);
    if (error instanceof StudioError) throw error;
    throw new StudioError(`Could not build the analysis table: ${error.message}`, { kind: "validation", cause: error });
  }
  const meta = {
    columns: result.columns,
    columnTypes: result.columnTypes,
    headers: result.columns,
    types: result.columnTypes,
    rowCount: result.rowCount,
    truncated: Boolean(result.truncated),
    warnings: result.warnings || [],
    textParser: result.textParser || null,
  };
  return { db, conn: db, table, meta, lock: null };
}

// Keep the Python-ish alias available to callers moving from studio_data.
export const createFileDatabase = buildFileDatabase;

let fileCacheLimit = FILE_CACHE_LIMIT;
const fileCache = new Map();

function fileCacheKey(source) {
  const filePath = sourcePath(source);
  let stat;
  try { stat = fs.statSync(filePath, { bigint: true }); } catch { stat = null; }
  const options = (source && source.options) || {};
  return JSON.stringify([
    filePath,
    stat ? stat.size.toString() : "0",
    stat ? stat.mtimeNs.toString() : "0",
    dataFileKindFromPath(filePath),
    String((source && source.table) || ""),
    options.delimiter || "auto",
    options.header === undefined ? "auto" : options.header,
    options.encoding || "",
    options.textFormat || "auto",
    options.fixedWidth || "",
  ]);
}

/**
 * LRU-cached in-memory database for a flat file (KFW cache limit 6).
 * Entries are closed on eviction; file change invalidates by stat key.
 */
export function getFileDatabase(source, options = {}) {
  const filePath = sourcePath(source);
  const key = fileCacheKey(source);
  if (fileCache.has(key)) {
    const hit = fileCache.get(key);
    fileCache.delete(key);
    fileCache.set(key, hit);
    return hit;
  }
  const entry = buildFileDatabase(source, options);
  entry.path = filePath;
  fileCache.set(key, entry);
  while (fileCache.size > fileCacheLimit) {
    const oldestKey = fileCache.keys().next().value;
    const oldest = fileCache.get(oldestKey);
    fileCache.delete(oldestKey);
    if (oldest && oldest.db) closeQuietly(oldest.db);
  }
  return entry;
}

export function clearFileDatabaseCache() {
  for (const entry of fileCache.values()) {
    if (entry && entry.db) closeQuietly(entry.db);
  }
  fileCache.clear();
}

export function setFileDatabaseCacheLimit(limit) {
  const parsed = Number(limit);
  if (Number.isFinite(parsed) && parsed >= 1) fileCacheLimit = Math.trunc(parsed);
}

/** Describe a flat file through the same in-memory table the query uses. */
export function describeFlatFileSource(source) {
  const started = performance.now();
  const filePath = sourcePath(source);
  let entry;
  try {
    entry = getFileDatabase(source);
  } catch (error) {
    if (error instanceof StudioError) throw error;
    throw new StudioError(`Could not import the file: ${error.message}`, { kind: "validation", cause: error });
  }
  const warnings = Array.from(entry.meta.warnings || []);
  const table = {
    schema: "main",
    name: entry.table,
    type: "table",
    rowCount: entry.meta.rowCount,
    columns: entry.meta.columns.map((name, index) => ({
      name,
      type: entry.meta.columnTypes[index],
      nullable: true,
      pk: false,
    })),
  };
  return {
    ok: true,
    source: (source && source.name) || "file",
    kind: "file",
    dialect: SOURCE_KINDS.file.dialect,
    serverVersion: "",
    latencyMs: Math.max(0, Math.round(performance.now() - started)),
    tableCount: 1,
    tables: [table],
    truncated: Boolean(entry.meta.truncated),
    warnings,
    filePath,
    parser: entry.meta.textParser || undefined,
  };
}

/** Dispatch local source kinds handled by this module. External drivers live elsewhere. */
export function describeSource(source) {
  const kind = String((source && source.kind) || "sqlite").toLowerCase();
  if (kind === "sqlite") return describeSqliteSource(source);
  if (kind === "file") {
    const ext = path.extname(String(source.path || "")).toLowerCase();
    if (Object.prototype.hasOwnProperty.call(DB_FILE_EXTS, ext)) {
      throw new StudioError("This file is a SQLite database. Open it with the SQLite source type.", {
        kind: "validation",
      });
    }
    if (ext === ".duckdb" || ext === ".ddb") {
      throw new StudioError("This file is a DuckDB database. Open it with the DuckDB source type.", {
        kind: "validation",
      });
    }
    return describeFlatFileSource(source);
  }
  throw new StudioError(`The ${kind} connector is not handled by the local SQLite engine.`, {
    kind: "config",
  });
}

// ---------------------------------------------------------------------------
// Query execution
// ---------------------------------------------------------------------------

function executeStatement(db, sql, limit, writeStatement = false) {
  let stmt;
  try {
    stmt = db.prepare(sql);
  } catch (error) {
    throw new StudioError(`Query error: ${error.message}`, { kind: "query", cause: error });
  }
  let described = [];
  try { described = stmt.columns(); } catch { described = []; }
  const columns = described.map((col) => String(col.name));
  const columnTypes = described.map((col) => (col.type == null ? "" : String(col.type)));
  if (!columns.length) {
    if (!writeStatement) return { columns, columnTypes, rows: [], truncated: false, mutated: false };
    try {
      const info = stmt.run();
      return {
        columns: [],
        columnTypes: [],
        rows: [],
        truncated: false,
        mutated: true,
        affectedRows: Number(info?.changes ?? 0) || 0,
        ...(Number(info?.lastInsertRowid) > 0 ? { lastInsertRowid: jsonValue(info.lastInsertRowid) } : {}),
      };
    } catch (error) {
      throw new StudioError(`Query error: ${error.message}`, { kind: "query", cause: error });
    }
  }
  stmt.setReturnArrays(true);
  // Read integers as BigInt, then jsonValue() converts safe integers to Number
  // and preserves larger values as decimal strings (JSON-safe, no precision loss).
  try { stmt.setReadBigInts(true); } catch { /* optional */ }
  const rows = [];
  let truncated = false;
  try {
    for (const rawRow of stmt.iterate()) {
      if (rows.length >= limit) {
        truncated = true;
        break;
      }
      rows.push(Array.from(rawRow, jsonValue));
    }
  } catch (error) {
    throw new StudioError(`Query error: ${error.message}`, { kind: "query", cause: error });
  }
  return {
    columns, columnTypes, rows, truncated,
    mutated: Boolean(writeStatement),
    ...(writeStatement ? { affectedRows: null } : {}),
  };
}

function queryPersistentSqlite(filePath, sql, limit, source = null, options = {}) {
  let db;
  try {
    const writeStatement = options.writeStatement === true;
    if (writeStatement) {
      db = openSqliteWritable(filePath);
    } else {
      db = openSqliteReadOnly(filePath);
      installReadOnlyAuthorizer(db);
    }
    return executeStatement(db, sql, limit, writeStatement);
  } catch (error) {
    if (error instanceof StudioError) throw error;
    throw new StudioError(`Query error: ${redact(error.message, source)}`, { kind: "query", cause: error });
  } finally {
    if (db) closeQuietly(db);
  }
}

/**
 * Execute a read-only query against a SQLite file or an imported flat file.
 *
 * @param {string|{path:string,kind?:string}} source
 * @param {string} sql
 * @param {{limit?: number}} [options]
 */
export function runSqliteQuery(source, sql, options = {}) {
  const sourceObject = typeof source === "string" ? { path: source, kind: "sqlite" } : (source || {});
  const kind = String(sourceObject.kind || "sqlite").toLowerCase();
  if (kind !== "sqlite" && kind !== "file") {
    throw new StudioError("runSqliteQuery only handles SQLite and flat-file sources.", { kind: "validation" });
  }
  const limit = clampInt(options && options.limit, DEFAULT_QUERY_LIMIT, 1, MAX_QUERY_ROWS);
  const allowWrite = options && options.allowWrite === true && sourceObject.accessMode === "readwrite";
  if (allowWrite && kind !== "sqlite") {
    throw new StudioError("Flat files and imported data snapshots are read-only. Use a read-write SQLite or external database source to modify data.", { kind: "validation" });
  }
  const validated = validateSourceSql(sql, { dialect: "sqlite", allowWrite });
  const writeStatement = allowWrite && isDataWriteSql(validated, { dialect: "sqlite" });
  const started = performance.now();

  if (kind === "file") {
    const entry = getFileDatabase(sourceObject);
    let result;
    try {
      result = executeStatement(entry.db, validated, limit, false);
    } catch (error) {
      if (error instanceof StudioError) throw error;
      throw new StudioError(`Query error: ${error.message}`, { kind: "query", cause: error });
    }
    return {
      ok: true,
      ...result,
      sourceTruncated: Boolean(entry.meta.truncated),
      rowCount: result.rows.length,
      limit,
      elapsedMs: Math.max(0, Math.round(performance.now() - started)),
      table: entry.table,
      warning: (entry.meta.warnings || []).join("; "),
    };
  }

  const filePath = sourcePath(sourceObject);
  const result = queryPersistentSqlite(filePath, validated, limit, sourceObject, { writeStatement });
  return {
    ok: true,
    ...result,
    sourceTruncated: false,
    rowCount: result.rows.length,
    limit,
    elapsedMs: Math.max(0, Math.round(performance.now() - started)),
    table: "",
    warning: "",
  };
}

/** Run a query against a SQLite database file directly. */
export function runSqliteFileQuery(filePath, sql, options = {}) {
  return runSqliteQuery({ path: filePath, kind: "sqlite" }, sql, options);
}

/** Dispatch queries for the local kinds; remote drivers are a separate layer. */
export function runQuery(source, sql, options = {}) {
  const kind = String((source && source.kind) || "sqlite").toLowerCase();
  if (kind === "sqlite" || kind === "file") return runSqliteQuery(source, sql, options);
  throw new StudioError(`The ${kind} connector is not handled by the local SQLite engine.`, {
    kind: "config",
  });
}

export default {
  describeSqliteSource,
  describeFlatFileSource,
  runSqliteQuery,
  buildFileDatabase,
  getFileDatabase,
};
