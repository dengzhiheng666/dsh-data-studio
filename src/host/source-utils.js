import fs from 'node:fs'
import path from 'node:path'
import { StudioError } from '../engine/errors.js'
import { isContainedPath, resolveWorkspaceRoot } from '../engine/state-store.js'

const SQLITE_EXTS = new Set(['.db', '.sqlite', '.sqlite3'])
const DUCKDB_EXTS = new Set(['.duckdb', '.ddb'])
const PARQUET_EXTS = new Set(['.parquet'])
const ACCESS_EXTS = new Set(['.mdb', '.accdb'])
const FLAT_EXTS = new Set(['.csv', '.tsv', '.txt', '.json', '.jsonl', '.xlsx', '.xlsm'])

/** Build the source object persisted by Data Studio for a local file inside the workspace. */
export function prepareWorkspaceSource(root, rawPath, name) {
  const rootReal = resolveWorkspaceRoot(root)
  const raw = String(rawPath ?? '').trim()
  if (!raw) throw new StudioError('A workspace-relative file path is required.', { kind: 'validation' })
  const resolved = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(rootReal, raw)
  if (!isContainedPath(rootReal, resolved)) {
    throw new StudioError('Data files must be inside this conversation workspace. Upload the file first.', { kind: 'validation' })
  }
  let canonical
  try { canonical = fs.realpathSync.native(resolved) } catch {
    throw new StudioError(`File not found: ${raw}`, { kind: 'not_found' })
  }
  if (!isContainedPath(rootReal, canonical)) throw new StudioError('Refusing a symlink that leaves the workspace.', { kind: 'validation' })
  const stat = fs.statSync(canonical)
  if (!stat.isFile()) throw new StudioError('Data Studio can only add files, not folders.', { kind: 'validation' })
  const ext = path.extname(canonical).toLowerCase()
  let kind = 'file'
  if (SQLITE_EXTS.has(ext)) kind = 'sqlite'
  else if (DUCKDB_EXTS.has(ext)) kind = 'duckdb'
  else if (PARQUET_EXTS.has(ext)) kind = 'parquet'
  else if (ACCESS_EXTS.has(ext)) kind = 'access'
  else if (!FLAT_EXTS.has(ext)) {
    // KFW treats unknown files as delimited text; keep that behaviour but only for text-like files.
    kind = 'file'
  }
  const display = String(name ?? path.basename(canonical, ext)).trim() || path.basename(canonical)
  return {
    name: display,
    kind,
    path: canonical,
    options: kind === 'file' ? { delimiter: 'auto', header: true } : {},
  }
}

export function describeSourceKind(source) {
  return String(source?.kind || 'file').toLowerCase()
}

export function isLocalSourceKind(kind) {
  return ['file', 'sqlite', 'duckdb', 'parquet', 'access'].includes(String(kind || '').toLowerCase())
}
