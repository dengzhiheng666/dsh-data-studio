/**
 * KFW Data Studio - local Microsoft Access (.mdb / .accdb) file reader.
 *
 * This is the pure Node replacement for the Python ODBC Access connector. It
 * reads the Jet / ACE database file locally with `mdb-reader` and exposes
 * table metadata plus JSON-safe rows so the Host engine can materialize the
 * tables in SQLite (or query the returned arrays directly).
 *
 * IMPORTANT LIMITATIONS (not covered by this module):
 *   - No ODBC. Remote Access databases, ODBC DSNs, user/system DSNs and
 *     Access Database Engine drivers are NOT supported.
 *   - Linked tables (Access links to ODBC data sources or other Access files)
 *     are skipped. Only data physically stored in the local file is available.
 *   - Access queries, forms, reports, macros and VBA are not executed. There
 *     is no Access SQL engine here: after import the query dialect is SQLite.
 *   - mdb-reader does not expose primary keys / unique indexes, so `pk` is
 *     always false and `unique` is omitted. Do not infer keys from this data.
 *   - The whole file is loaded into a Buffer (an mdb-reader requirement).
 *   - Database passwords are forwarded to mdb-reader when provided.
 *
 * Row values are passed through `toJsonSafe`: Dates become ISO strings,
 * BigInt becomes a number (when safe) or string, binary/OLE become bounded
 * hex previews, and attachment arrays remain JSON-safe nested arrays/objects.
 *
 * Shape note:
 *   - `readAccessFile` / `readAccessTable` return data tables that plug into
 *     the engine's SQLite materializer: `columns` is string[] (names),
 *     `columnTypes` is the suggested SQLite declaration type[] and
 *     `columnMeta` holds the full column descriptors
 *     ({name, type, sqlType, nullable, pk}).
 *   - `describeAccessFile` returns schema tables whose `columns` entries are
 *     those full descriptors (same shape as describeExternalSource).
 *
 * The `mdb-reader` driver is imported lazily inside the functions below.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StudioError } from './errors.js';
import { toJsonSafe, redactSecrets } from './connectors.js';

/** Default maximum number of rows read per Access table (same idea as KFW MAX_FILE_ROWS). */
export const MAX_ACCESS_ROWS = 200_000;
/** Suggested maximum number of columns materialized per table. */
export const MAX_ACCESS_COLUMNS = 500;

const INTEGER_ACCESS_TYPES = new Set(['boolean', 'byte', 'integer', 'long']);
const REAL_ACCESS_TYPES = new Set(['double', 'float']);

function expandHome(raw) {
  if (raw === '~') return process.env.USERPROFILE || process.env.HOME || raw;
  if (raw.startsWith('~/') || raw.startsWith('~\\')) {
    const home = process.env.USERPROFILE || process.env.HOME;
    if (home) return path.join(home, raw.slice(2));
  }
  return raw;
}

function resolveAccessPath(source) {
  let raw;
  if (typeof source === 'string' || source instanceof URL) {
    raw = source instanceof URL ? fileURLToPath(source) : source;
  } else if (source && typeof source === 'object') {
    const kind = source.kind == null ? '' : String(source.kind).toLowerCase();
    if (kind && kind !== 'access' && kind !== 'file') {
      throw new StudioError('readAccessFile only supports Access file data sources.', { kind: 'validation' });
    }
    raw = source.path;
    if (raw instanceof URL) raw = fileURLToPath(raw);
  }
  const text = raw == null ? '' : String(raw).trim();
  if (!text) throw new StudioError('This data source is missing its file path.', { kind: 'config' });
  const absolute = path.resolve(expandHome(text));
  let stat;
  try {
    stat = fs.statSync(absolute);
  } catch {
    throw new StudioError(`File not found: ${absolute}`, { kind: 'not_found' });
  }
  if (!stat.isFile()) throw new StudioError(`File not found: ${absolute}`, { kind: 'not_found' });
  const ext = path.extname(absolute).toLowerCase();
  if (ext !== '.mdb' && ext !== '.accdb') {
    throw new StudioError('Microsoft Access sources must be local .mdb or .accdb files.', { kind: 'validation' });
  }
  return absolute;
}

async function loadMdbReader() {
  let mod;
  try {
    mod = await import('mdb-reader');
  } catch (error) {
    const detail = error && error.message ? String(error.message) : String(error);
    throw new StudioError(
      `Microsoft Access support needs the optional "mdb-reader" package in node_modules. Install the plugin dependencies and retry. (${detail})`,
      { kind: 'driver_missing', cause: error },
    );
  }
  const MDBReader = mod.default ?? mod.MDBReader ?? mod;
  if (typeof MDBReader !== 'function') {
    throw new StudioError('The mdb-reader package did not expose a default MDBReader constructor.', {
      kind: 'driver_missing',
    });
  }
  return MDBReader;
}

async function openAccessDatabase(source) {
  const filePath = resolveAccessPath(source);
  const MDBReader = await loadMdbReader();
  let buffer;
  try {
    buffer = fs.readFileSync(filePath);
  } catch (error) {
    throw new StudioError(`Could not read Access file: ${error?.message ?? error}`, {
      kind: 'not_found',
      cause: error,
    });
  }
  const password = source && typeof source === 'object' && source.password != null && source.password !== ''
    ? String(source.password)
    : undefined;
  let db;
  try {
    db = password ? new MDBReader(buffer, { password }) : new MDBReader(buffer);
  } catch (error) {
    const safeSource = source && typeof source === 'object' ? source : {};
    const message = redactSecrets(error && error.message ? error.message : String(error), safeSource);
    throw new StudioError(`Could not open Microsoft Access database: ${message}`, {
      kind: 'query',
      cause: error,
    });
  }
  return { db, filePath };
}

/**
 * The local reader only supports normal tables stored in the file. Linked
 * tables need an ODBC/Jet link that mdb-reader cannot follow, so they are
 * reported via `linked` and skipped. Names starting with "MSys" are Access
 * system tables and are hidden unless `includeSystem` is true.
 */
function collectTableNames(db, includeSystem = false) {
  let names = [];
  try {
    names = db.getTableNames({ normalTables: true, systemTables: Boolean(includeSystem), linkedTables: false }) || [];
  } catch {
    names = db.getTableNames() || [];
  }
  let linked = [];
  try {
    linked = db.getTableNames({ normalTables: false, systemTables: false, linkedTables: true }) || [];
  } catch {
    linked = [];
  }
  const linkedSet = new Set(linked.map((name) => String(name)));
  const selected = [];
  const seen = new Set();
  for (const rawName of names) {
    const name = String(rawName ?? '');
    if (!name || seen.has(name)) continue;
    if (!includeSystem && /^msys/i.test(name)) continue;
    if (linkedSet.has(name)) continue;
    seen.add(name);
    selected.push(name);
  }
  return { names: selected, linked: Array.from(linkedSet) };
}

function linkedTableWarning(linked) {
  return linked.length
    ? `Skipped ${linked.length} linked table${linked.length === 1 ? '' : 's'}; the local Access reader cannot reach ODBC or linked data sources.`
    : '';
}

function accessSqlType(accessType) {
  const type = String(accessType || '').toLowerCase();
  if (INTEGER_ACCESS_TYPES.has(type)) return 'INTEGER';
  if (REAL_ACCESS_TYPES.has(type)) return 'REAL';
  // memo/text, numeric/currency (decimal strings), datetime strings, binary
  // previews and attachment JSON stay TEXT so SQLite does not lose precision.
  return 'TEXT';
}

function describeAccessTable(table) {
  const columns = table.getColumns().map((column) => ({
    name: String(column.name),
    type: String(column.type),
    sqlType: accessSqlType(column.type),
    nullable: column.nullable !== false,
    pk: false,
  }));
  return {
    schema: 'main',
    name: String(table.name),
    type: 'table',
    rowCount: Number.isFinite(table.rowCount) ? table.rowCount : null,
    columns,
  };
}

function normalizeReadOptions(options) {
  const opts = options && typeof options === 'object' ? options : {};
  let maxRows = MAX_ACCESS_ROWS;
  if (opts.maxRows !== undefined && opts.maxRows !== null && opts.maxRows !== '') {
    const parsed = Number(opts.maxRows);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) {
      throw new StudioError('maxRows must be a positive integer.', { kind: 'validation' });
    }
    maxRows = parsed;
  }
  let maxColumns = MAX_ACCESS_COLUMNS;
  if (opts.maxColumns !== undefined && opts.maxColumns !== null && opts.maxColumns !== '') {
    const parsed = Number(opts.maxColumns);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) {
      throw new StudioError('maxColumns must be a positive integer.', { kind: 'validation' });
    }
    maxColumns = parsed;
  }
  let requestedTables = null;
  if (opts.tables !== undefined && opts.tables !== null) {
    const raw = Array.isArray(opts.tables) ? opts.tables : [opts.tables];
    requestedTables = raw.map((name) => String(name));
  }
  return { maxRows, maxColumns, requestedTables, includeSystem: Boolean(opts.includeSystem) };
}

function resolveRequestedTables(names, requestedTables) {
  if (!requestedTables) return names;
  const exact = new Set(names);
  const folded = new Map(names.map((name) => [name.toLowerCase(), name]));
  const result = [];
  const seen = new Set();
  for (const requested of requestedTables) {
    let actual = exact.has(requested) ? requested : folded.get(requested.toLowerCase());
    if (!actual) {
      throw new StudioError(`Table not found in this Access database: ${requested}`, { kind: 'not_found' });
    }
    if (seen.has(actual)) continue;
    seen.add(actual);
    result.push(actual);
  }
  return result;
}

function readTableRows(table, columnNames, maxRows) {
  try {
    return {
      data: table.getData({ columns: columnNames, rowLimit: maxRows, ignoreCorruptValues: false }),
      corruptFallback: false,
    };
  } catch (firstError) {
    try {
      const data = table.getData({ columns: columnNames, rowLimit: maxRows, ignoreCorruptValues: true });
      return { data, corruptFallback: true };
    } catch (secondError) {
      throw new StudioError(
        `Could not read Access table "${table.name}": ${redactSecrets(
          secondError && secondError.message ? secondError.message : String(secondError),
          {},
        )}`,
        { kind: 'query', cause: secondError },
      );
    }
  }
}

/**
 * Read metadata only (no row data) for every local table in an Access file.
 * Suitable for `describeSource`.
 *
 * @param {string|{path: string, password?: string, kind?: string}} source
 * @param {{includeSystem?: boolean}} [options]
 * @returns {Promise<{ok: true, kind: 'access', dialect: 'SQLite', serverVersion: string, tables: any[], tableCount: number, truncated: boolean, warnings: string[]}>}
 */
export async function describeAccessFile(source, options = {}) {
  const started = Date.now();
  const opts = options && typeof options === 'object' ? options : {};
  const { db } = await openAccessDatabase(source);
  const { names, linked } = collectTableNames(db, Boolean(opts.includeSystem));
  const warnings = [];
  const linkedWarning = linkedTableWarning(linked);
  if (linkedWarning) warnings.push(linkedWarning);
  const tables = [];
  for (const name of names) {
    let table;
    try {
      table = db.getTable(name);
      tables.push(describeAccessTable(table));
    } catch (error) {
      warnings.push(`Could not read table metadata for "${name}": ${error?.message ?? error}`);
    }
  }
  return {
    ok: true,
    kind: 'access',
    dialect: 'SQLite',
    serverVersion: 'Microsoft Access',
    tables,
    tableCount: tables.length,
    truncated: false,
    warnings,
    latencyMs: Date.now() - started,
  };
}

/**
 * Read local Access tables as metadata plus JSON-safe row arrays (aligned with
 * `table.columns`). Intended for materializing the tables in SQLite.
 *
 * Table object shape:
 *   { schema: 'main', name, type: 'table', rowCount, totalRows, truncated,
 *     columns: string[],
 *     columnTypes: string[],        // suggested SQLite declaration types
 *     columnMeta: [{name, type, sqlType, nullable, pk:false}],
 *     rows: unknown[][] }
 *
 * @param {string|{path: string, password?: string, kind?: string}} source
 * @param {{maxRows?: number, maxColumns?: number, tables?: string|string[], includeSystem?: boolean}} [options]
 * @returns {Promise<{ok: true, kind: 'access', dialect: 'SQLite', tables: any[], tableCount: number, truncated: boolean, warnings: string[], elapsedMs: number}>}
 */
export async function readAccessFile(source, options = {}) {
  const started = Date.now();
  const opts = normalizeReadOptions(options);
  const { db } = await openAccessDatabase(source);
  const collected = collectTableNames(db, opts.includeSystem);
  const names = resolveRequestedTables(collected.names, opts.requestedTables);
  const warnings = [];
  const linkedWarning = linkedTableWarning(collected.linked);
  if (linkedWarning) warnings.push(linkedWarning);
  const tables = [];

  for (const name of names) {
    let table;
    try {
      table = db.getTable(name);
    } catch (error) {
      throw new StudioError(`Could not open Access table "${name}": ${error?.message ?? error}`, {
        kind: 'query',
        cause: error,
      });
    }
    let meta;
    try {
      meta = describeAccessTable(table);
    } catch (error) {
      throw new StudioError(`Could not read columns for Access table "${name}": ${error?.message ?? error}`, {
        kind: 'query',
        cause: error,
      });
    }
    const totalColumns = meta.columns.length;
    const columns = meta.columns.slice(0, opts.maxColumns);
    const columnsTruncated = totalColumns > columns.length;
    if (columnsTruncated) {
      warnings.push(`Table "${name}" was limited to its first ${columns.length} of ${totalColumns} columns.`);
    }
    const columnNames = columns.map((column) => column.name);
    if (!columnNames.length) {
      tables.push({
        ...meta,
        columns: [],
        columnTypes: [],
        columnMeta: [],
        rows: [],
        rowCount: 0,
        totalRows: meta.rowCount ?? 0,
        truncated: false,
      });
      continue;
    }
    const { data, corruptFallback } = readTableRows(table, columnNames, opts.maxRows);
    if (corruptFallback) {
      warnings.push(`Table "${name}" contained unreadable/corrupt values; empty fallback values were used for those cells.`);
    }
    const rows = data.slice(0, opts.maxRows).map((row) => columnNames.map((columnName) => toJsonSafe(row[columnName])));
    const totalRows = meta.rowCount == null ? rows.length : meta.rowCount;
    const rowsTruncated = rows.length < totalRows;
    if (rowsTruncated) {
      warnings.push(`Table "${name}" was limited to the first ${rows.length} of ${totalRows} rows.`);
    }
    tables.push({
      schema: 'main',
      name: meta.name,
      type: 'table',
      columns: columnNames,
      columnTypes: columns.map((column) => column.sqlType),
      columnMeta: columns,
      rows,
      rowCount: rows.length,
      totalRows,
      truncated: rowsTruncated || columnsTruncated,
    });
  }

  return {
    ok: true,
    kind: 'access',
    dialect: 'SQLite',
    tables,
    tableCount: tables.length,
    truncated: tables.some((table) => table.truncated),
    warnings,
    elapsedMs: Date.now() - started,
  };
}

/**
 * Convenience wrapper around `readAccessFile` for a single table. The table
 * name is matched exactly first, then case-insensitively.
 *
 * @param {string|{path: string, password?: string}} source
 * @param {string} tableName
 * @param {{maxRows?: number, maxColumns?: number, includeSystem?: boolean}} [options]
 * @returns {Promise<{schema: string, name: string, type: string, columns: string[], columnTypes: string[], columnMeta: any[], rows: unknown[][], rowCount: number, totalRows: number, truncated: boolean}>}
 */
export async function readAccessTable(source, tableName, options = {}) {
  const requested = tableName == null ? '' : String(tableName);
  if (!requested.trim()) throw new StudioError('An Access table name is required.', { kind: 'validation' });
  const result = await readAccessFile(source, { ...options, tables: [requested] });
  if (!result.tables.length) throw new StudioError(`Table not found in this Access database: ${requested}`, { kind: 'not_found' });
  return result.tables[0];
}

export default {
  readAccessFile,
  describeAccessFile,
  readAccessTable,
  MAX_ACCESS_ROWS,
  MAX_ACCESS_COLUMNS,
};
