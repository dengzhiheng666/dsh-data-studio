/**
 * Data Manager catalogue: local schema inspection, row counts and cross-database
 * relationship inference, ported from studio_catalog.py.
 *
 * Remote sources are never dialled here. Callers may pass already-loaded
 * `cachedTables`/`tables`; otherwise the source appears as offline.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { DatabaseSync } from "node:sqlite";
import { StudioError } from "./errors.js";
import { describeSqliteSource, describeFlatFileSource } from "./sqlite.js";

export const MAX_CATALOG_SOURCES = 60;
export const MAX_CATALOG_TABLES = 240;
export const MAX_CATALOG_RELATIONSHIPS = 400;
export const COUNT_TABLE_BUDGET = 2.0;
export const COUNT_TABLE_LIMIT = 80;

export const SOURCE_KINDS = Object.freeze({
  sqlite: { label: "SQLite", dialect: "SQLite" },
  duckdb: { label: "DuckDB", dialect: "DuckDB" },
  file: { label: "Data file", dialect: "SQLite (virtual)" },
  sqlserver: { label: "SQL Server", dialect: "T-SQL" },
  oracle: { label: "Oracle", dialect: "Oracle SQL" },
  access: { label: "Microsoft Access", dialect: "Access SQL" },
  trino: { label: "Trino", dialect: "Trino SQL" },
  postgres: { label: "PostgreSQL", dialect: "PostgreSQL" },
  mysql: { label: "MySQL / MariaDB", dialect: "MySQL" },
});

export const GENERIC_KEYS = Object.freeze(new Set([
  "id", "key", "code", "name", "title", "type", "kind", "status", "state",
  "category", "class", "group", "level", "value", "label", "slug", "date",
  "time", "timestamp", "created", "created_at", "updated", "updated_at",
  "deleted_at", "start_date", "end_date", "month", "year", "quarter",
  "amount", "total", "count", "number", "index", "position", "order",
  "is_active", "active", "enabled", "description", "notes", "note",
]));

export function norm(value) {
  return String(value || "").trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function sourceId(source, index) {
  return source && source.id ? String(source.id) : `catalog_source_${index + 1}`;
}

function quote(name) {
  return `"${String(name || "").replace(/"/g, '""')}"`;
}

function tableKey(id, table) {
  return `${id}|${table.schema || "main"}.${table.name || ""}`;
}

function toCount(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : null;
}

/** Normalize one schema table descriptor to the catalogue DTO. */
export function normalizeTable(table, rowCount = undefined) {
  if (!table || typeof table !== "object" || Array.isArray(table)) return null;
  const name = String(table.name || "").trim();
  if (!name) return null;
  const columns = [];
  for (const col of Array.isArray(table.columns) ? table.columns : []) {
    if (!col || typeof col !== "object" || !col.name) continue;
    const item = {
      name: String(col.name),
      type: String(col.type || ""),
      nullable: col.nullable === undefined ? null : col.nullable,
      pk: Boolean(col.pk),
    };
    if (col.unique) item.unique = true;
    const fk = col.fk;
    if (fk && typeof fk === "object" && fk.ref_table) {
      item.fk = {
        ref_table: String(fk.ref_table),
        ref_column: String(fk.ref_column || ""),
      };
    }
    columns.push(item);
  }
  let count = rowCount;
  if ((count === null || count === undefined) && table.rowCount !== null && table.rowCount !== undefined) {
    count = toCount(table.rowCount);
  }
  return {
    schema: String(table.schema || ""),
    name,
    type: String(table.type || "").toLowerCase() === "view" ? "view" : "table",
    columnCount: columns.length,
    rowCount: count === undefined ? null : count,
    columns,
    primaryKey: columns.filter((col) => col.pk).map((col) => col.name),
  };
}

/** Stable topological order: referenced tables before child tables. */
export function sortTables(tables) {
  if (!Array.isArray(tables) || tables.length < 2) return Array.isArray(tables) ? tables : [];
  const names = tables.map((table) => table.name);
  const lookup = new Map();
  for (const name of names) lookup.set(name.toLowerCase(), name);
  const deps = new Map(names.map((name) => [name, new Set()]));
  for (const table of tables) {
    for (const col of table.columns || []) {
      if (!col || !col.fk || typeof col.fk !== "object") continue;
      const target = lookup.get(String(col.fk.ref_table || "").toLowerCase());
      if (target && target !== table.name) deps.get(table.name).add(target);
    }
  }
  const byName = new Map(tables.map((table) => [table.name, table]));
  const ordered = [];
  const remaining = names.slice();
  while (remaining.length) {
    const ready = remaining.filter((name) => ![...deps.get(name) || []].some((dep) => remaining.includes(dep)));
    if (!ready.length) {
      for (const name of remaining) ordered.push(byName.get(name));
      break;
    }
    for (const name of ready) {
      ordered.push(byName.get(name));
      remaining.splice(remaining.indexOf(name), 1);
    }
  }
  return ordered;
}

/**
 * Bounded row counts for local SQLite tables (max 80 tables, 2s budget).
 * node:sqlite has no progress callback; the deadline is checked before each
 * table. A single extremely large COUNT may still exceed the budget; long work
 * should be hosted in a Worker with an external time limit.
 */
export function countSqliteRows(filePath, tables, options = {}) {
  const { budget = COUNT_TABLE_BUDGET, limit = COUNT_TABLE_LIMIT } = options || {};
  const counts = new Map();
  const work = (tables || []).filter((table) => table && table.name).slice(0, limit);
  if (!work.length) return counts;
  let db;
  try {
    db = new DatabaseSync(filePath, { readOnly: true });
    const deadline = performance.now() + budget * 1000;
    for (const table of work) {
      const key = table.name;
      if (performance.now() >= deadline) {
        counts.set(key, null);
        continue;
      }
      let qualified = quote(table.name);
      if (table.schema && table.schema !== "main") qualified = `${quote(table.schema)}.${qualified}`;
      try {
        const row = db.prepare(`SELECT COUNT(*) AS n FROM ${qualified}`).get();
        counts.set(key, row && row.n !== null && row.n !== undefined ? Number(row.n) : 0);
      } catch {
        counts.set(key, null);
      }
    }
  } catch {
    return counts;
  } finally {
    if (db) {
      try { db.close(); } catch { /* ignore */ }
    }
  }
  return counts;
}

/** Build one catalogue database entry. Never dials remote sources. */
export function databaseDescriptor(source, index = 0) {
  const src = source && typeof source === "object" ? source : {};
  const kind = String(src.kind || "").toLowerCase();
  const id = sourceId(src, index);
  const rawPath = String(src.path || "");
  let name = String(src.name || "").trim();
  if (!name) name = rawPath ? path.basename(rawPath) : `Database ${index + 1}`;
  const db = {
    sourceId: id,
    name,
    kind,
    kindLabel: (SOURCE_KINDS[kind] || {}).label || "Data source",
    dialect: String(src.dialect || ""),
    path: rawPath,
    fileName: rawPath ? path.basename(rawPath) : "",
    size: null,
    status: "ready",
    error: "",
    tables: [],
    tableCount: 0,
    rowCount: 0,
  };
  if (rawPath) {
    try {
      const stat = fs.statSync(rawPath);
      if (stat.size) db.size = stat.size;
    } catch { /* ignore */ }
  }

  if (kind === "sqlite" || kind === "file") {
    let described;
    try {
      described = kind === "sqlite" ? describeSqliteSource(src) : describeFlatFileSource(src);
    } catch (error) {
      db.status = "error";
      db.error = error && error.message ? error.message : String(error);
      return db;
    }
    const rawTables = Array.isArray(described.tables) ? described.tables : [];
    let counts = new Map();
    if (kind === "sqlite" && rawPath) counts = countSqliteRows(rawPath, rawTables);
    const tables = [];
    for (const table of rawTables.slice(0, MAX_CATALOG_TABLES)) {
      const normalized = normalizeTable(table, counts.has(table.name) ? counts.get(table.name) : undefined);
      if (normalized) tables.push(normalized);
    }
    db.dialect = described.dialect || db.dialect;
    db.tables = sortTables(tables);
    db.tableCount = tables.length;
    db.rowCount = tables.reduce((sum, table) => sum + (table.rowCount || 0), 0);
    if (described.truncated) db.truncated = true;
    return db;
  }

  // Remote/cached source: use the schema the client already loaded, if any.
  const cached = Array.isArray(src.cachedTables) ? src.cachedTables
    : (Array.isArray(src.tables) ? src.tables : []);
  const tables = [];
  for (const table of cached.slice(0, MAX_CATALOG_TABLES)) {
    const normalized = normalizeTable(table);
    if (normalized) tables.push(normalized);
  }
  if (tables.length) {
    db.status = "cached";
    db.tables = sortTables(tables);
    db.tableCount = tables.length;
    db.rowCount = tables.reduce((sum, table) => sum + (table.rowCount || 0), 0);
    db.dialect = db.dialect || (SOURCE_KINDS[kind] || {}).dialect || "";
  } else {
    db.status = "offline";
    db.error = "Open this source in the SQL editor once so its schema can be cached.";
  }
  return db;
}

function tableLookup(db) {
  const exact = new Map();
  const byName = new Map();
  for (const table of db.tables || []) {
    const schema = norm(table.schema || "main");
    const name = norm(table.name);
    exact.set(`${schema}\u0000${name}`, table);
    if (!byName.has(name)) byName.set(name, table);
  }
  return { exact, byName };
}

function findTable(db, refTable, schema) {
  const { exact, byName } = tableLookup(db);
  const name = norm(refTable);
  const targetSchema = norm(schema || "main");
  return exact.get(`${targetSchema}\u0000${name}`)
    || exact.get(`main\u0000${name}`)
    || byName.get(name)
    || null;
}

function findColumn(table, column) {
  const wanted = String(column || "").toLowerCase();
  return (table.columns || []).find((col) => String(col.name || "").toLowerCase() === wanted) || null;
}

function relationshipId(fromInfo, toInfo) {
  const raw = `${fromInfo.databaseId}|${fromInfo.table}.${fromInfo.column}|${toInfo.databaseId}.${toInfo.table}`;
  return `rel_${crypto.createHash("sha1").update(raw, "utf8").digest("hex").slice(0, 12)}`;
}

function uniqueColumns(table) {
  const columns = table.columns || [];
  const primary = columns.filter((col) => col.pk).map((col) => col.name);
  const unique = new Set(primary.length === 1 ? primary : []);
  for (const col of columns) if (col.unique) unique.add(col.name);
  return unique;
}

function endMultiplicity(table, column) {
  return uniqueColumns(table).has(column) ? "one" : "many";
}

function cardinality(fromEnd, toEnd) {
  if (fromEnd === "one" && toEnd === "one") return "one-to-one";
  if (fromEnd === "one") return "one-to-many";
  if (toEnd === "one") return "many-to-one";
  return "many-to-many";
}

function relation(sourceDb, sourceTable, sourceColumn, targetDb, targetTable, targetColumn,
  kind, confidence, crossDatabase) {
  const fromInfo = {
    databaseId: sourceDb.sourceId,
    databaseName: sourceDb.name,
    schema: sourceTable.schema || "",
    table: sourceTable.name,
    tableKey: tableKey(sourceDb.sourceId, sourceTable),
    column: sourceColumn,
  };
  const toInfo = {
    databaseId: targetDb.sourceId,
    databaseName: targetDb.name,
    schema: targetTable.schema || "",
    table: targetTable.name,
    tableKey: tableKey(targetDb.sourceId, targetTable),
    column: targetColumn,
  };
  const fromEnd = endMultiplicity(sourceTable, sourceColumn);
  const toEnd = endMultiplicity(targetTable, targetColumn);
  return {
    id: relationshipId(fromInfo, toInfo),
    kind,
    confidence: Math.round(Number(confidence) * 100) / 100,
    crossDatabase: Boolean(crossDatabase),
    cardinality: cardinality(fromEnd, toEnd),
    fromEnd,
    toEnd,
    from: fromInfo,
    to: toInfo,
  };
}

function plausibleKey(name) {
  const key = norm(name);
  if (!key || GENERIC_KEYS.has(key) || key.length < 4) return false;
  return !key.startsWith("column_");
}

function anchorScore(anchor, sourceDb, sourceTable, key) {
  let score = 0;
  if (anchor.db.sourceId !== sourceDb.sourceId) score += 10;
  const tableName = norm(anchor.table.name);
  const stem = key.endsWith("_id") ? key.slice(0, -3) : key;
  if (stem && (tableName.startsWith(stem) || tableName.replace(/s+$/, "").startsWith(stem))) score += 3;
  if (anchor.table.name === sourceTable.name) score -= 4;
  return score;
}

function compareStrings(a, b) {
  const left = a === null || a === undefined ? "" : String(a);
  const right = b === null || b === undefined ? "" : String(b);
  return left < right ? -1 : (left > right ? 1 : 0);
}

/** Derive declared, inferred and shared-key relationships. */
export function inferRelationships(databases) {
  const relationships = [];
  const seen = new Set();
  const add = (rel) => {
    if (relationships.length >= MAX_CATALOG_RELATIONSHIPS) return;
    if (seen.has(rel.id)) return;
    seen.add(rel.id);
    relationships.push(rel);
  };

  // Declared foreign keys are authoritative.
  for (const db of databases) {
    for (const table of db.tables || []) {
      for (const col of table.columns || []) {
        const fk = col.fk;
        if (!fk || typeof fk !== "object" || !fk.ref_table) continue;
        const target = findTable(db, fk.ref_table, table.schema);
        if (!target) continue;
        const targetCol = findColumn(target, fk.ref_column);
        if (!targetCol) continue;
        add(relation(db, table, col.name, db, target, targetCol.name, "foreign_key", 1.0, false));
      }
    }
  }

  // Unique keys power inferred links and shared dimensions. A column that is
  // only one component of a composite PK is not unique on its own.
  const keyIndex = new Map();
  for (const db of databases) {
    for (const table of db.tables || []) {
      const unique = uniqueColumns(table);
      for (const col of table.columns || []) {
        if (!unique.has(col.name)) continue;
        const key = norm(col.name);
        if (!plausibleKey(key)) continue;
        if (!keyIndex.has(key)) keyIndex.set(key, []);
        keyIndex.get(key).push({ db, table, column: col, key });
      }
    }
  }

  const explicitPairs = new Set(relationships.map((rel) => JSON.stringify([
    rel.from.databaseId, rel.from.tableKey, rel.from.column,
    rel.to.databaseId, rel.to.tableKey, rel.to.column,
  ])));

  // 1) Non-key or composite-PK columns matching a unique key in another/same DB.
  for (const db of databases) {
    for (const table of db.tables || []) {
      const unique = uniqueColumns(table);
      for (const col of table.columns || []) {
        if (col.fk || (col.pk && unique.has(col.name))) continue;
        const key = norm(col.name);
        if (!plausibleKey(key)) continue;
        const anchors = (keyIndex.get(key) || []).filter((anchor) => anchor.table.name !== table.name);
        if (!anchors.length) continue;
        anchors.sort((a, b) => {
          const diff = anchorScore(b, db, table, key) - anchorScore(a, db, table, key);
          return diff !== 0 ? diff : compareStrings(a.db.sourceId, b.db.sourceId);
        });
        const anchor = anchors[0];
        const targetDb = anchor.db;
        const targetTable = anchor.table;
        const targetColumn = anchor.column;
        const cross = targetDb.sourceId !== db.sourceId;
        const pair = JSON.stringify([
          db.sourceId, tableKey(db.sourceId, table), col.name,
          targetDb.sourceId, tableKey(targetDb.sourceId, targetTable), targetColumn.name,
        ]);
        if (explicitPairs.has(pair)) continue;
        const confidence = cross && key.endsWith("_id") ? 0.92 : (cross ? 0.88 : 0.8);
        add(relation(db, table, col.name, targetDb, targetTable, targetColumn.name,
          "inferred", confidence, cross));
      }
    }
  }

  // 2) Same natural key unique in two databases -> shared dimension link.
  for (const anchors of keyIndex.values()) {
    if (anchors.length < 2) continue;
    const ordered = anchors.slice().sort((a, b) => compareStrings(a.db.sourceId, b.db.sourceId)
      || compareStrings(a.table.name, b.table.name));
    const origin = ordered[0];
    for (const anchor of ordered.slice(1)) {
      if (anchor.db.sourceId === origin.db.sourceId) continue;
      if (anchorDbTable(anchor) === anchorDbTable(origin)) continue;
      add(relation(origin.db, origin.table, origin.column.name,
        anchor.db, anchor.table, anchor.column.name, "shared_key", 0.7, true));
    }
  }
  return relationships;
}

function anchorDbTable(anchor) {
  return `${anchor.db.sourceId}\u0000${tableKey(anchor.db.sourceId, anchor.table)}`;
}

/** Derive many-to-many links through composite-PK junction tables. */
export function junctionRelationships(databases, relationships) {
  const outgoing = new Map();
  for (const rel of relationships) {
    if (!outgoing.has(rel.from.tableKey)) outgoing.set(rel.from.tableKey, []);
    outgoing.get(rel.from.tableKey).push(rel);
  }
  const derived = [];
  for (const db of databases) {
    for (const table of db.tables || []) {
      const primary = Array.isArray(table.primaryKey) ? table.primaryKey : [];
      if (primary.length < 2) continue;
      const key = tableKey(db.sourceId, table);
      const byColumn = new Map();
      for (const rel of outgoing.get(key) || []) {
        if (primary.includes(rel.from.column) && !byColumn.has(rel.from.column)) {
          byColumn.set(rel.from.column, rel);
        }
      }
      if (byColumn.size < 2) continue;
      const targets = new Map();
      for (const rel of byColumn.values()) {
        if (rel.to.tableKey === key) continue;
        if (!targets.has(rel.to.tableKey)) targets.set(rel.to.tableKey, rel);
      }
      if (targets.size < 2) continue;
      const ordered = Array.from(targets.values()).sort((a, b) => compareStrings(a.to.databaseId, b.to.databaseId)
        || compareStrings(a.to.tableKey, b.to.tableKey));
      for (let i = 0; i < ordered.length; i += 1) {
        for (let j = i + 1; j < ordered.length; j += 1) {
          const first = ordered[i];
          const second = ordered[j];
          const raw = `junction|${key}|${first.to.tableKey}.${first.from.column}|${second.to.tableKey}.${second.from.column}`;
          derived.push({
            id: `rel_${crypto.createHash("sha1").update(raw, "utf8").digest("hex").slice(0, 12)}`,
            kind: "junction",
            confidence: Math.round(Math.min(first.confidence, second.confidence) * 100) / 100,
            crossDatabase: first.to.databaseId !== second.to.databaseId,
            cardinality: "many-to-many",
            fromEnd: "many",
            toEnd: "many",
            from: first.to,
            to: second.to,
            via: {
              databaseId: db.sourceId,
              databaseName: db.name,
              schema: table.schema || "",
              table: table.name,
              tableKey: key,
              columns: [first.from.column, second.from.column],
              primaryKey: primary.slice(),
            },
          });
          if (relationships.length + derived.length >= MAX_CATALOG_RELATIONSHIPS) return derived;
        }
      }
    }
  }
  return derived;
}

/**
 * Build the full Data Manager catalogue from source descriptors.
 * @param {Array<object>} sources
 */
export function buildCatalog(sources = []) {
  if (!Array.isArray(sources)) {
    throw new StudioError("A list of data sources is required.", { kind: "validation" });
  }
  const databases = [];
  const warnings = [];
  for (let index = 0; index < Math.min(sources.length, MAX_CATALOG_SOURCES); index += 1) {
    const source = sources[index];
    if (!source || typeof source !== "object" || Array.isArray(source)) continue;
    const db = databaseDescriptor(source, index);
    if (db.status === "error") warnings.push(`${db.name}: ${db.error}`);
    databases.push(db);
  }
  const relationships = inferRelationships(databases);
  relationships.push(...junctionRelationships(databases, relationships));
  const explicit = relationships.filter((rel) => rel.kind === "foreign_key");
  const inferred = relationships.filter((rel) => rel.kind === "inferred");
  const shared = relationships.filter((rel) => rel.kind === "shared_key");
  const junctions = relationships.filter((rel) => rel.kind === "junction");
  const cardinalityCounts = {
    oneToOne: relationships.filter((rel) => rel.cardinality === "one-to-one").length,
    oneToMany: relationships.filter((rel) => rel.cardinality === "one-to-many").length,
    manyToOne: relationships.filter((rel) => rel.cardinality === "many-to-one").length,
    manyToMany: relationships.filter((rel) => rel.cardinality === "many-to-many").length,
  };
  return {
    ok: true,
    databases,
    relationships,
    summary: {
      databaseCount: databases.length,
      tableCount: databases.reduce((sum, db) => sum + (db.tables || []).length, 0),
      rowCount: databases.reduce((sum, db) => sum + (db.rowCount || 0), 0),
      relationshipCount: relationships.length,
      explicitCount: explicit.length,
      inferredCount: inferred.length,
      sharedKeyCount: shared.length,
      junctionCount: junctions.length,
      crossDatabaseCount: relationships.filter((rel) => rel.crossDatabase).length,
      cardinality: cardinalityCounts,
    },
    warnings,
    truncated: sources.length > MAX_CATALOG_SOURCES,
  };
}

export {
  uniqueColumns,
  endMultiplicity,
  cardinality,
  relationshipId,
  tableKey,
  findTable,
  findColumn,
  plausibleKey,
};

export default { buildCatalog };
