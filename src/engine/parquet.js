/**
 * KFW Data Studio - local Parquet reader (pure Node).
 *
 * Uses `hyparquet` for parsing and `hyparquet-compressors` for compressed
 * pages (snappy, gzip, zstd, brotli, lz4). The replacement for the Python
 * pyarrow path returns the same table-oriented shape the Data Studio engine
 * uses: { columns, columnTypes, rows }.
 *
 * Values are converted with `toJsonSafe`:
 *   - BigInt -> number when safe, otherwise decimal string
 *   - Date -> ISO string (DATE columns become YYYY-MM-DD)
 *   - bytes -> bounded "0x..." hex preview
 *   - struct / list / map -> JSON-safe nested objects / arrays
 *   - NaN / Infinity -> their string form
 *
 * Row and column limits bound how much is read (`rowEnd` is passed to
 * hyparquet so only the requested row range is decoded). The driver package is
 * imported lazily; no Parquet dependency is loaded by importing this module.
 */

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StudioError } from './errors.js';
import { toJsonSafe } from './connectors.js';

/** Default row cap for a Parquet file (matches KFW MAX_FILE_ROWS). */
export const MAX_PARQUET_ROWS = 200_000;
/** Default column cap for a Parquet file (matches KFW MAX_FILE_COLUMNS). */
export const MAX_PARQUET_COLUMNS = 500;

function expandHome(raw) {
  if (raw === '~') return process.env.USERPROFILE || process.env.HOME || raw;
  if (raw.startsWith('~/') || raw.startsWith('~\\')) {
    const home = process.env.USERPROFILE || process.env.HOME;
    if (home) return path.join(home, raw.slice(2));
  }
  return raw;
}

function toAbsolutePath(source) {
  let raw;
  if (typeof source === 'string' || source instanceof URL) {
    raw = source instanceof URL ? fileURLToPath(source) : source;
  } else if (source && typeof source === 'object') {
    const kind = source.kind == null ? '' : String(source.kind).toLowerCase();
    if (kind && kind !== 'parquet' && kind !== 'file') {
      throw new StudioError('readParquetFile only supports Parquet / data file sources.', { kind: 'validation' });
    }
    raw = source.path;
    if (raw instanceof URL) raw = fileURLToPath(raw);
  }
  const text = raw == null ? '' : String(raw).trim();
  if (!text) throw new StudioError('This data source is missing its file path.', { kind: 'config' });
  return path.resolve(expandHome(text));
}

async function checkParquetPath(source) {
  const absolute = toAbsolutePath(source);
  let stat;
  try {
    stat = await fsp.stat(absolute);
  } catch {
    throw new StudioError(`File not found: ${absolute}`, { kind: 'not_found' });
  }
  if (!stat.isFile()) throw new StudioError(`File not found: ${absolute}`, { kind: 'not_found' });
  let handle;
  try {
    handle = await fsp.open(absolute, 'r');
    const header = Buffer.alloc(4);
    const { bytesRead } = await handle.read(header, 0, 4, 0);
    if (bytesRead < 4 || header.toString('latin1') !== 'PAR1') {
      throw new StudioError(`Not a Parquet file: ${absolute}`, { kind: 'validation' });
    }
    if (stat.size < 12) throw new StudioError(`Not a valid Parquet file: ${absolute}`, { kind: 'validation' });
  } catch (error) {
    if (error instanceof StudioError) throw error;
    throw new StudioError(`Could not read Parquet file: ${error?.message ?? error}`, { kind: 'not_found', cause: error });
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
  return absolute;
}

async function loadParquetModules() {
  let hyparquet;
  try {
    hyparquet = await import('hyparquet');
  } catch (error) {
    throw new StudioError(
      `Parquet support needs the optional "hyparquet" package in node_modules. Install the plugin dependencies and retry. (${error?.message ?? error})`,
      { kind: 'driver_missing', cause: error },
    );
  }
  let compressors;
  try {
    const mod = await import('hyparquet-compressors');
    compressors = mod.compressors ?? mod.default?.compressors ?? mod.default;
  } catch (error) {
    throw new StudioError(
      `Parquet support needs the optional "hyparquet-compressors" package in node_modules. Install the plugin dependencies and retry. (${error?.message ?? error})`,
      { kind: 'driver_missing', cause: error },
    );
  }
  if (!hyparquet || typeof hyparquet.parquetRead !== 'function'
    || typeof hyparquet.parquetMetadataAsync !== 'function'
    || typeof hyparquet.asyncBufferFromFile !== 'function'
    || typeof hyparquet.parquetSchema !== 'function') {
    throw new StudioError('The hyparquet package did not expose the expected reader functions.', {
      kind: 'driver_missing',
    });
  }
  if (!compressors || typeof compressors !== 'object') {
    throw new StudioError('The hyparquet-compressors package did not expose compressors.', {
      kind: 'driver_missing',
    });
  }
  return { hyparquet, compressors };
}

function parseLimit(value, fallback, name) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) {
    throw new StudioError(`${name} must be a positive integer.`, { kind: 'validation' });
  }
  return parsed;
}

function logicalTypeName(element) {
  const logical = element?.logical_type;
  if (!logical) return '';
  if (typeof logical === 'string') return logical;
  return String(logical.type || '');
}

function logicalUnit(logical) {
  if (!logical || typeof logical !== 'object') return '';
  const unit = logical.unit;
  if (typeof unit === 'string') return unit;
  if (unit && typeof unit === 'object') {
    const key = Object.keys(unit).find((name) => unit[name] !== undefined);
    if (key) return key;
  }
  return '';
}

/** Human-readable Parquet type label for a schema tree node. */
export function parquetTypeLabel(node) {
  const element = node?.element || {};
  const logicalName = logicalTypeName(element);
  const hasChildren = Array.isArray(node?.children) && node.children.length > 0;
  if (hasChildren) {
    if (logicalName === 'LIST' || element.converted_type === 'LIST') return 'LIST';
    if (logicalName === 'MAP' || element.converted_type === 'MAP') return 'MAP';
    return 'STRUCT';
  }
  if (logicalName === 'STRING') return 'STRING';
  if (logicalName === 'DECIMAL') {
    return `DECIMAL(${element.logical_type.precision ?? element.precision ?? '?'},${element.logical_type.scale ?? element.scale ?? '?'})`;
  }
  if (logicalName === 'DATE') return 'DATE';
  if (logicalName === 'TIME') return `TIME(${logicalUnit(element.logical_type)})`;
  if (logicalName === 'TIMESTAMP') {
    return `TIMESTAMP(${logicalUnit(element.logical_type)}${element.logical_type.isAdjustedToUTC ? ',UTC' : ''})`;
  }
  if (logicalName === 'INTEGER') return String(element.type || 'INTEGER');
  if (logicalName === 'FLOAT16') return 'FLOAT16';
  if (logicalName) return logicalName;
  if (element.converted_type) {
    if (element.converted_type === 'UTF8') return 'STRING';
    if (element.converted_type === 'DECIMAL') return `DECIMAL(${element.precision ?? '?'},${element.scale ?? '?'})`;
    if (element.converted_type === 'DATE') return 'DATE';
    if (String(element.converted_type).startsWith('TIMESTAMP_')) {
      return `TIMESTAMP(${String(element.converted_type).slice('TIMESTAMP_'.length)})`;
    }
    return String(element.converted_type);
  }
  return String(element.type || 'UNKNOWN');
}

function parquetColumns(tree) {
  const children = Array.isArray(tree?.children) ? tree.children : [];
  return children.map((child) => ({
    name: String(child.element?.name ?? ''),
    type: parquetTypeLabel(child),
  }));
}

/**
 * SQLite declaration type for a Parquet type label. The engine materializes
 * Parquet files into SQLite using `columnTypes` directly in CREATE TABLE, so
 * these must be plain SQLite type names (the rich Parquet labels are kept in
 * `parquetTypes` / `columnMeta` for display).
 */
function sqliteTypeForParquet(label) {
  const type = String(label || '').toUpperCase();
  if (type.startsWith('DECIMAL') || type === 'FLOAT16' || type === 'FLOAT' || type === 'DOUBLE') return 'REAL';
  if (type === 'BOOLEAN') return 'INTEGER';
  if (/^(?:U?INT(?:EGER)?)(?:_|\d|$)/.test(type) && type !== 'INTERVAL') return 'INTEGER';
  return 'TEXT';
}

function normalizeDateOnly(value) {
  const time = value.getTime();
  return Number.isFinite(time) ? value.toISOString().slice(0, 10) : String(value);
}

/**
 * Read a local Parquet file into columns + JSON-safe row arrays.
 *
 * @param {string|{path: string, kind?: string}} source Local file path or KFW source descriptor.
 * @param {{maxRows?: number, maxColumns?: number, signal?: AbortSignal}} [options]
 * @returns {Promise<{ok: true, kind: 'parquet', columns: string[], columnTypes: string[], parquetTypes: string[], columnMeta: {name: string, type: string, sqlType: string}[], rows: unknown[][], truncated: boolean, truncatedRows: boolean, truncatedColumns: boolean, rowCount: number, totalRows: number|string, totalColumns: number, warnings: string[], elapsedMs: number}>}
 *   `columnTypes` are SQLite declaration types (INTEGER / REAL / TEXT) ready
 *   for `CREATE TABLE`; `parquetTypes` holds the original Parquet labels.
 */
export async function readParquetFile(source, options = {}) {
  const started = Date.now();
  const opts = options && typeof options === 'object' ? options : {};
  const maxRows = parseLimit(opts.maxRows, MAX_PARQUET_ROWS, 'maxRows');
  const maxColumns = parseLimit(opts.maxColumns, MAX_PARQUET_COLUMNS, 'maxColumns');
  if (opts.signal && opts.signal.aborted) {
    throw new StudioError('Parquet read was cancelled.', { kind: 'cancelled' });
  }
  const filePath = await checkParquetPath(source);
  const { hyparquet, compressors } = await loadParquetModules();

  let file;
  let metadata;
  let tree;
  try {
    file = await hyparquet.asyncBufferFromFile(filePath);
    metadata = await hyparquet.parquetMetadataAsync(file);
    tree = hyparquet.parquetSchema(metadata);
  } catch (error) {
    throw new StudioError(`Could not read Parquet file: ${error?.message ?? error}`, {
      kind: 'query',
      cause: error,
    });
  }

  const allColumns = parquetColumns(tree);
  const selected = allColumns.slice(0, maxColumns);
  const columnNames = selected.map((column) => column.name);
  const columnTypes = selected.map((column) => sqliteTypeForParquet(column.type));
  const numRows = typeof metadata.num_rows === 'bigint'
    ? metadata.num_rows
    : BigInt(Math.max(0, Math.trunc(Number(metadata.num_rows ?? 0) || 0)));
  const maxRowsBig = BigInt(maxRows);
  const rowsTruncated = numRows > maxRowsBig;
  const columnsTruncated = allColumns.length > maxColumns;
  const rowEnd = Number(numRows < maxRowsBig ? numRows : maxRowsBig);
  const totalRows = numRows <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(numRows) : numRows.toString();
  const warnings = [];
  if (rowsTruncated) warnings.push(`Only the first ${maxRows} of ${String(totalRows)} rows were read from the Parquet file.`);
  if (columnsTruncated) warnings.push(`Only the first ${maxColumns} of ${allColumns.length} columns were read from the Parquet file.`);

  const rawRows = [];
  if (columnNames.length && rowEnd > 0) {
    if (opts.signal && opts.signal.aborted) {
      throw new StudioError('Parquet read was cancelled.', { kind: 'cancelled' });
    }
    try {
      await hyparquet.parquetRead({
        file,
        metadata,
        compressors,
        columns: columnNames,
        rowStart: 0,
        rowEnd,
        rowFormat: 'array',
        // Mirror pyarrow semantics: unannotated BYTE_ARRAY is binary, while
        // STRING/UTF8-annotated columns are still decoded as text by hyparquet.
        utf8: false,
        onComplete: (data) => {
          for (const row of data) {
            if (rawRows.length >= maxRows) break;
            rawRows.push(row);
          }
        },
      });
    } catch (error) {
      throw new StudioError(`Could not read Parquet file: ${error?.message ?? error}`, {
        kind: 'query',
        cause: error,
      });
    }
  }

  const rows = rawRows.slice(0, maxRows).map((row) => selected.map((column, index) => {
    const value = Array.isArray(row) ? row[index] : undefined;
    if (value instanceof Date) {
      if (column.type === 'DATE') return normalizeDateOnly(value);
      return toJsonSafe(value);
    }
    return toJsonSafe(value);
  }));

  return {
    ok: true,
    kind: 'parquet',
    columns: columnNames,
    columnTypes,
    parquetTypes: selected.map((column) => column.type),
    columnMeta: selected.map((column, index) => ({
      name: column.name,
      type: column.type,
      sqlType: columnTypes[index],
    })),
    rows,
    truncated: rowsTruncated || columnsTruncated,
    truncatedRows: rowsTruncated,
    truncatedColumns: columnsTruncated,
    rowCount: rows.length,
    totalRows,
    totalColumns: allColumns.length,
    warnings,
    elapsedMs: Date.now() - started,
  };
}

export default { readParquetFile, parquetTypeLabel, MAX_PARQUET_ROWS, MAX_PARQUET_COLUMNS };
