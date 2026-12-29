/**
 * Local DuckDB (.duckdb / .ddb) source engine.
 *
 * - The optional native driver (@duckdb/node-api) is imported lazily, only when
 *   a source is inspected or queried. Importing this module has no side effects.
 * - Each call opens its own DuckDB instance + connection and closes both in
 *   `finally`; the database file itself stays untouched on disk.
 * - Read queries open the database in DuckDB's READ_ONLY mode, so the storage
 *   engine rejects writes even if a validator were bypassed. File system and
 *   network access are disabled on the instance (`enable_external_access=false`),
 *   so read_csv/read_parquet/attach-style table functions cannot leave the
 *   connected database or the workspace. Configuration is locked at creation.
 * - A source explicitly marked `readwrite` may run one guarded INSERT / UPDATE /
 *   DELETE / REPLACE request (the Host still decides write intent per call).
 * - Results are read with a bounded reader (`limit + 1` rows) and converted to
 *   JSON-safe values before they reach the client.
 */

import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { StudioError } from './errors.js';
import { redact } from './secrets.js';
import { validateSourceSql, isDataWriteSql } from './sql-guard.js';
import { expandHome } from './importers.js';
import { toJsonSafe } from './connectors.js';

export const MAX_QUERY_ROWS = 2000;
export const MAX_SCHEMA_TABLES = 240;
export const MAX_SCHEMA_COLUMNS = 2600;
export const DEFAULT_QUERY_LIMIT = 500;
export const MAX_SCHEMA_CONSTRAINTS = 5000;
export const DUCKDB_FILE_EXTS = Object.freeze(['.duckdb', '.ddb']);

const LOCKED_CONFIG = Object.freeze({
  enable_external_access: 'false',
  allow_community_extensions: 'false',
  autoinstall_known_extensions: 'false',
  autoload_known_extensions: 'false',
  allow_persistent_secrets: 'false',
  lock_configuration: 'true',
});

export const DUCKDB_TABLES_SQL = [
  'SELECT table_schema, table_name, table_type',
  'FROM information_schema.tables',
  "WHERE table_catalog = current_database() AND table_schema NOT IN ('information_schema', 'pg_catalog')",
  'ORDER BY table_schema, table_name',
  `LIMIT ${MAX_SCHEMA_TABLES + 1}`,
].join('\n');

export const DUCKDB_COLUMNS_SQL = [
  'SELECT table_schema, table_name, column_name, data_type, is_nullable, ordinal_position',
  'FROM information_schema.columns',
  "WHERE table_catalog = current_database() AND table_schema NOT IN ('information_schema', 'pg_catalog')",
  'ORDER BY table_schema, table_name, ordinal_position',
  `LIMIT ${MAX_SCHEMA_COLUMNS + 1}`,
].join('\n');

export const DUCKDB_CONSTRAINT_SQL = [
  'SELECT tc.table_schema, tc.table_name, kcu.column_name, tc.constraint_type, tc.constraint_name',
  'FROM information_schema.table_constraints tc',
  'LEFT JOIN information_schema.key_column_usage kcu',
  '  ON kcu.constraint_catalog = tc.constraint_catalog',
  ' AND kcu.constraint_schema = tc.constraint_schema',
  ' AND kcu.constraint_name = tc.constraint_name',
  ' AND kcu.table_schema = tc.table_schema',
  ' AND kcu.table_name = tc.table_name',
  "WHERE tc.table_catalog = current_database() AND tc.constraint_type IN ('PRIMARY KEY', 'UNIQUE')",
  'ORDER BY tc.table_schema, tc.table_name, tc.constraint_name, kcu.ordinal_position',
  `LIMIT ${MAX_SCHEMA_CONSTRAINTS}`,
].join('\n');

export const DUCKDB_FK_SQL = [
  'SELECT fk.table_schema, fk.table_name, fk.column_name,',
  "       'FOREIGN KEY' AS constraint_type, fk.constraint_name,",
  '       pk.table_schema AS ref_schema, pk.table_name AS ref_table, pk.column_name AS ref_column',
  'FROM information_schema.referential_constraints rc',
  'JOIN information_schema.table_constraints fkt',
  '  ON fkt.constraint_catalog = rc.constraint_catalog',
  ' AND fkt.constraint_schema = rc.constraint_schema',
  ' AND fkt.constraint_name = rc.constraint_name',
  'JOIN information_schema.key_column_usage fk',
  '  ON fk.constraint_catalog = fkt.constraint_catalog',
  ' AND fk.constraint_schema = fkt.constraint_schema',
  ' AND fk.constraint_name = fkt.constraint_name',
  ' AND fk.table_schema = fkt.table_schema',
  ' AND fk.table_name = fkt.table_name',
  'JOIN information_schema.table_constraints pkt',
  '  ON pkt.constraint_catalog = rc.unique_constraint_catalog',
  ' AND pkt.constraint_schema = rc.unique_constraint_schema',
  ' AND pkt.constraint_name = rc.unique_constraint_name',
  'JOIN information_schema.key_column_usage pk',
  '  ON pk.constraint_catalog = pkt.constraint_catalog',
  ' AND pk.constraint_schema = pkt.constraint_schema',
  ' AND pk.constraint_name = pkt.constraint_name',
  ' AND pk.ordinal_position = fk.position_in_unique_constraint',
  "WHERE fkt.table_catalog = current_database() AND rc.constraint_catalog = current_database()",
  'LIMIT 5000',
].join('\n');

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function errorText(error) {
  if (error && typeof error === 'object' && error.message) return String(error.message);
  return String(error ?? 'Unknown DuckDB error');
}

function cancelledError() {
  return new StudioError('The DuckDB query was cancelled.', { kind: 'cancelled' });
}

function mapDuckDbError(error, { phase, source }) {
  if (error instanceof StudioError) return error;
  const message = redact(errorText(error), source).trim() || 'Unknown DuckDB error';
  const prefix = phase === 'connect'
    ? 'Connection failed: '
    : phase === 'schema'
      ? 'Could not read schema: '
      : 'Query error: ';
  return new StudioError(prefix + message, {
    kind: phase === 'connect' ? 'connection' : 'query',
    cause: error,
  });
}

function clampInt(value, fallback, low, high) {
  if (value === null || value === undefined || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(low, Math.min(high, Math.trunc(number)));
}

/** Resolve and validate a local DuckDB database file. */
function resolveDuckDbFile(source) {
  const raw = typeof source === 'string' ? source : (source && source.path);
  if (!raw) throw new StudioError('This DuckDB source is missing its file path.', { kind: 'config' });
  const resolved = path.resolve(expandHome(String(raw)));
  let stat;
  try { stat = fs.statSync(resolved); } catch { stat = null; }
  if (!stat || !stat.isFile()) {
    throw new StudioError(`DuckDB file not found: ${resolved}`, { kind: 'not_found' });
  }
  return resolved;
}

async function loadDriver(options = {}) {
  const moduleName = '@duckdb/node-api';
  try {
    const api = typeof options.loadDriver === 'function'
      ? await options.loadDriver(moduleName)
      : await import(moduleName);
    const DuckDBInstance = api?.DuckDBInstance ?? api?.default?.DuckDBInstance;
    if (!DuckDBInstance || typeof DuckDBInstance.create !== 'function') {
      throw new StudioError('The DuckDB driver did not expose DuckDBInstance.create.', {
        kind: 'driver_missing',
      });
    }
    return { DuckDBInstance };
  } catch (error) {
    if (error instanceof StudioError) throw error;
    const detail = redact(errorText(error), {});
    throw new StudioError(
      `The DuckDB connector needs the optional "@duckdb/node-api" driver package in node_modules. Install the plugin dependencies and retry. (${detail})`,
      { kind: 'driver_missing', cause: error },
    );
  }
}

function safeCloseSync(target) {
  try { target?.closeSync?.(); } catch { /* best effort */ }
}

async function openSession(source, { readOnly, options, signal }) {
  if (signal?.aborted) throw cancelledError();
  const filePath = resolveDuckDbFile(source);
  const { DuckDBInstance } = await loadDriver(options);
  let instance = null;
  let connection = null;
  try {
    instance = await DuckDBInstance.create(filePath, {
      ...LOCKED_CONFIG,
      access_mode: readOnly ? 'READ_ONLY' : 'READ_WRITE',
    });
    if (signal?.aborted) throw cancelledError();
    connection = await instance.connect();
    if (signal?.aborted) throw cancelledError();
    return { instance, connection, filePath };
  } catch (error) {
    safeCloseSync(connection);
    safeCloseSync(instance);
    if (error instanceof StudioError) throw error;
    throw mapDuckDbError(error, { phase: 'connect', source });
  }
}

function closeSession(session) {
  if (!session) return;
  safeCloseSync(session.connection);
  safeCloseSync(session.instance);
}

/**
 * Run one statement through DuckDB's bounded reader. The native result is
 * closed in `finally`; cancellation interrupts the running query and closes a
 * reader that arrives late.
 */
async function readRows(connection, sql, maxRows, signal) {
  if (signal?.aborted) throw cancelledError();
  const pending = connection.runAndReadUntil(sql, Math.max(1, Math.trunc(Number(maxRows) || 1)));
  let reader;
  let onAbort = null;
  try {
    if (signal) {
      const aborted = new Promise((_, reject) => {
        onAbort = () => {
          try { connection.interrupt(); } catch { /* ignore */ }
          reject(cancelledError());
        };
        signal.addEventListener('abort', onAbort, { once: true });
      });
      reader = await Promise.race([pending, aborted]);
    } else {
      reader = await pending;
    }
  } catch (error) {
    // Keep a late rejection handled and release a reader that resolves after
    // the abort/cancellation won the race.
    pending.then((late) => safeCloseSync(late), () => {});
    throw error;
  } finally {
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
  }
  try {
    const columns = reader.columnNames();
    const columnTypes = reader.columnTypes().map((type) => String(type));
    const rawRows = reader.getRowsJS();
    const rows = toJsonSafe(rawRows);
    return {
      columns,
      columnTypes,
      rows: Array.isArray(rows) ? rows : [],
      rowsChanged: Number(reader.rowsChanged) || 0,
    };
  } finally {
    safeCloseSync(reader);
  }
}

// ---------------------------------------------------------------------------
// Schema introspection
// ---------------------------------------------------------------------------

function createSchemaAccumulator() {
  return { tables: new Map(), columnCount: 0, truncated: false };
}

function schemaKey(schema, table) {
  return `${schema}\u0000${table}`;
}

function addSchemaTable(acc, schemaName, tableName, tableType = 'TABLE') {
  const schema = schemaName == null ? '' : String(schemaName);
  const name = tableName == null ? '' : String(tableName);
  if (!name) return null;
  const key = schemaKey(schema, name);
  let table = acc.tables.get(key);
  if (!table) {
    if (acc.tables.size >= MAX_SCHEMA_TABLES) {
      acc.truncated = true;
      return null;
    }
    table = { schema, name, type: /VIEW/i.test(String(tableType || '')) ? 'view' : 'table', columns: [] };
    acc.tables.set(key, table);
  } else if (/VIEW/i.test(String(tableType || ''))) {
    table.type = 'view';
  }
  return table;
}

function addSchemaColumn(acc, table, { name, type, nullable, position }) {
  if (!table || name == null || name === '') return null;
  if (acc.columnCount >= MAX_SCHEMA_COLUMNS) {
    acc.truncated = true;
    return null;
  }
  const column = {
    name: String(name),
    type: String(type ?? ''),
    nullable: nullable === null || nullable === undefined ? null : Boolean(nullable),
    pk: false,
  };
  if (position !== null && position !== undefined) column.position = Number(position) || 0;
  table.columns.push(column);
  acc.columnCount += 1;
  return column;
}

function findColumn(table, name) {
  if (!table) return null;
  const wanted = String(name ?? '');
  const exact = table.columns.find((column) => column.name === wanted);
  if (exact) return exact;
  const lower = wanted.toLowerCase();
  return table.columns.find((column) => column.name.toLowerCase() === lower) || null;
}

function applyDuckDbConstraints(acc, rows) {
  const uniqueGroups = new Map();
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const [schema, tableName, columnName, type, constraintName] = row;
    const table = acc.tables.get(schemaKey(String(schema ?? ''), String(tableName ?? '')));
    const column = findColumn(table, columnName);
    if (!table || !column) continue;
    const kind = String(type ?? '').trim().toUpperCase();
    if (kind === 'PRIMARY KEY' || kind === 'P') {
      column.pk = true;
    } else if (kind === 'UNIQUE' || kind === 'U') {
      const key = `${schema ?? ''}\u0000${tableName ?? ''}\u0000${constraintName ?? columnName ?? ''}`;
      let group = uniqueGroups.get(key);
      if (!group) {
        group = { table, columns: new Set() };
        uniqueGroups.set(key, group);
      }
      group.columns.add(column.name);
    } else if (kind === 'FOREIGN KEY' || kind === 'R') {
      // Foreign keys are applied by applyDuckDbForeignKeys; keep this branch
      // for callers that pass the normalized connector-style row shape.
      if (row.refTable && row.refColumn) {
        column.fk = {
          ref_schema: String(row.refSchema ?? row.schema ?? ''),
          ref_table: String(row.refTable),
          ref_column: String(row.refColumn),
        };
      }
    }
  }
  for (const group of uniqueGroups.values()) {
    if (group.columns.size !== 1) continue;
    const [columnName] = group.columns;
    const column = findColumn(group.table, columnName);
    if (column) column.unique = true;
  }
}

function applyDuckDbForeignKeys(acc, rows) {
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const [schema, tableName, columnName, _type, _constraintName, refSchema, refTable, refColumn] = row;
    const table = acc.tables.get(schemaKey(String(schema ?? ''), String(tableName ?? '')));
    const column = findColumn(table, columnName);
    if (!column || !refTable || !refColumn) continue;
    column.fk = {
      ref_schema: String(refSchema ?? schema ?? ''),
      ref_table: String(refTable),
      ref_column: String(refColumn),
    };
  }
}

function finishSchema(acc) {
  const tables = Array.from(acc.tables.values());
  for (const table of tables) {
    table.columns.sort((left, right) => (left.position ?? 0) - (right.position ?? 0));
    for (const column of table.columns) delete column.position;
  }
  return { tables, truncated: acc.truncated };
}

/**
 * Describe a local DuckDB database: version, tables/views, columns and
 * primary/unique/foreign-key metadata. Always opens the file read-only.
 */
export async function describeDuckDbSource(source, options = {}) {
  const started = performance.now();
  const src = isPlainObject(source) ? source : {};
  const signal = options.signal;
  const session = await openSession(src, { readOnly: true, options, signal });
  try {
    const acc = createSchemaAccumulator();

    let serverVersion = '';
    try {
      const versionResult = await readRows(session.connection, 'SELECT version() AS version', 1, signal);
      serverVersion = versionResult.rows[0]?.[0] == null ? '' : String(versionResult.rows[0][0]);
    } catch (error) {
      if (error instanceof StudioError && error.kind === 'cancelled') throw error;
      if (signal?.aborted) throw error;
      /* version is best effort */
    }

    const tableResult = await readRows(session.connection, DUCKDB_TABLES_SQL, MAX_SCHEMA_TABLES + 1, signal);
    for (const row of tableResult.rows) {
      addSchemaTable(acc, row[0], row[1], row[2]);
    }

    const columnResult = await readRows(session.connection, DUCKDB_COLUMNS_SQL, MAX_SCHEMA_COLUMNS + 1, signal);
    for (const row of columnResult.rows) {
      const [schemaName, tableName, columnName, dataType, nullable, ordinal] = row;
      const table = acc.tables.get(schemaKey(String(schemaName ?? ''), String(tableName ?? '')));
      if (!table) {
        acc.truncated = true;
        continue;
      }
      addSchemaColumn(acc, table, {
        name: columnName,
        type: dataType,
        nullable: String(nullable ?? '').trim().toUpperCase() === 'YES',
        position: ordinal,
      });
    }

    try {
      const constraintResult = await readRows(session.connection, DUCKDB_CONSTRAINT_SQL, MAX_SCHEMA_CONSTRAINTS, signal);
      applyDuckDbConstraints(acc, constraintResult.rows);
    } catch (error) {
      if (error instanceof StudioError && error.kind === 'cancelled') throw error;
      if (signal?.aborted) throw error;
      /* constraint metadata is best effort */
    }
    try {
      const fkResult = await readRows(session.connection, DUCKDB_FK_SQL, MAX_SCHEMA_CONSTRAINTS, signal);
      applyDuckDbForeignKeys(acc, fkResult.rows);
    } catch (error) {
      if (error instanceof StudioError && error.kind === 'cancelled') throw error;
      if (signal?.aborted) throw error;
      /* constraint metadata is best effort */
    }

    const schema = finishSchema(acc);
    const warnings = [];
    if (schema.truncated) {
      warnings.push(`The DuckDB schema is large; only the first ${MAX_SCHEMA_TABLES} tables and ${MAX_SCHEMA_COLUMNS} columns are shown.`);
    }
    return {
      ok: true,
      source: src.name || src.id || src.path || 'duckdb',
      kind: 'duckdb',
      dialect: 'DuckDB',
      serverVersion,
      latencyMs: Math.max(0, Math.round(performance.now() - started)),
      tableCount: schema.tables.length,
      tables: schema.tables,
      truncated: Boolean(schema.truncated),
      warnings,
      filePath: session.filePath,
    };
  } catch (error) {
    throw mapDuckDbError(error, { phase: 'schema', source: src });
  } finally {
    closeSession(session);
  }
}

/**
 * Run a guarded DuckDB query. Read statements open the file read-only; only an
 * explicit readwrite source + Host write intent opens it read-write for one
 * data-changing statement. Returns bounded, JSON-safe rows.
 */
export async function runDuckDbQuery(source, sql, options = {}) {
  const src = isPlainObject(source) ? source : {};
  const limit = clampInt(options?.limit, DEFAULT_QUERY_LIMIT, 1, MAX_QUERY_ROWS);
  const writeAllowed = options?.allowWrite === true && src.accessMode === 'readwrite';
  const validated = validateSourceSql(sql, { dialect: 'duckdb', allowWrite: writeAllowed });
  const writeStatement = writeAllowed && isDataWriteSql(validated, { dialect: 'duckdb' });
  const signal = options?.signal;
  const started = performance.now();
  const session = await openSession(src, { readOnly: !writeStatement, options, signal });
  try {
    const result = await readRows(session.connection, validated, limit + 1, signal);
    let { columns, columnTypes, rows } = result;
    let affectedRows;
    let truncated = false;

    if (writeStatement) {
      const countOnly = columns.length === 1 && columns[0] === 'Count';
      if (countOnly) {
        affectedRows = Number(rows?.[0]?.[0] ?? result.rowsChanged ?? 0) || 0;
        columns = [];
        columnTypes = [];
        rows = [];
      } else {
        affectedRows = Number(result.rowsChanged) || rows.length;
        truncated = rows.length > limit;
        if (truncated) rows = rows.slice(0, limit);
      }
    } else {
      truncated = rows.length > limit;
      if (truncated) rows = rows.slice(0, limit);
    }

    const response = {
      ok: true,
      columns,
      columnTypes,
      rows,
      truncated,
      rowCount: rows.length,
      limit,
      elapsedMs: Math.max(0, Math.round(performance.now() - started)),
      mutated: writeStatement,
      table: '',
      warning: '',
    };
    if (writeStatement) response.affectedRows = affectedRows ?? null;
    if (truncated) response.warning = `Showing the first ${limit} rows; the result was truncated.`;
    return response;
  } catch (error) {
    throw mapDuckDbError(error, { phase: 'query', source: src });
  } finally {
    closeSession(session);
  }
}

export default {
  describeDuckDbSource,
  runDuckDbQuery,
  DUCKDB_FILE_EXTS,
};
