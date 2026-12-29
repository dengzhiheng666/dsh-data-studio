/**
 * Data-source access modes shared by the Host (authoritative enforcement) and
 * the client (permission picker / editor hints).
 *
 * Flat files, Parquet and Access are imported as read-only snapshots. SQLite
 * files and live external databases can be opened in read-write mode when the
 * user explicitly selects it and the database account also permits writes.
 */
export const READ_WRITE_KINDS = Object.freeze(new Set([
  'sqlite', 'duckdb', 'postgres', 'mysql', 'sqlserver', 'oracle', 'trino',
]))

export const ACCESS_MODES = Object.freeze(['readonly', 'readwrite'])

export function sourceKindSupportsWrites(kind) {
  return READ_WRITE_KINDS.has(String(kind || '').toLowerCase())
}

export function normalizeAccessMode(source) {
  return source?.accessMode === 'readwrite' && sourceKindSupportsWrites(source?.kind) ? 'readwrite' : 'readonly'
}

export function isSourceWritable(source) {
  return normalizeAccessMode(source) === 'readwrite'
}
