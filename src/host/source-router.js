/**
 * Host-side source router.
 *
 * Keeps the pure-Node SQLite/file engine as the default path, materializes
 * Parquet/Access into a cached SQLite database, and delegates remote databases
 * to the lazily loaded external connector module.
 */

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { StudioError } from '../engine/errors.js'
import { describeSource, runSqliteQuery, quoteIdent } from '../engine/sqlite.js'
import { inferColumnType, coerceValue, sanitizeTableName } from '../engine/importers.js'
import { resolveStudioPaths, isContainedPath } from '../engine/state-store.js'

const EXTERNAL_DIALECTS = {
  postgres: 'postgres', postgresql: 'postgres', pg: 'postgres',
  mysql: 'mysql', mariadb: 'mysql',
  sqlserver: 'sqlserver', mssql: 'sqlserver',
  oracle: 'oracle',
  trino: 'trino',
}

export function dialectForSource(source) {
  const kind = String(source?.kind || 'file').toLowerCase()
  if (['file', 'sqlite', 'parquet', 'access'].includes(kind)) return 'sqlite'
  if (kind === 'duckdb') return 'duckdb'
  return EXTERNAL_DIALECTS[kind] ?? kind
}

function isExternal(kind) {
  return ['postgres', 'postgresql', 'pg', 'mysql', 'mariadb', 'sqlserver', 'mssql', 'oracle', 'trino'].includes(kind)
}

function cacheDir(root) {
  const studio = resolveStudioPaths(root, { create: true })
  const dir = path.join(studio.studioDir, 'cache')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function cachePathFor(root, source, suffix) {
  const filePath = String(source.path || '')
  let stat
  try { stat = fs.statSync(filePath, { bigint: true }) } catch { stat = null }
  const key = crypto.createHash('sha1').update(JSON.stringify([filePath, stat ? stat.size.toString() : '', stat ? stat.mtimeNs.toString() : '', source.kind || '', source.options || {}])).digest('hex').slice(0, 16)
  const dir = cacheDir(root)
  const target = path.join(dir, `${source.kind || 'file'}-${key}.sqlite`)
  if (!isContainedPath(root, target)) throw new StudioError('Refusing an invalid cache path.', { kind: 'validation' })
  return target
}

function toSqliteValue(value) {
  if (value === undefined || value === null) return null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'bigint') return Number(value)
  if (value instanceof Date) return value.toISOString()
  if (Buffer.isBuffer(value)) return value.toString('hex')
  if (Array.isArray(value) || (typeof value === 'object' && value.constructor === Object)) return JSON.stringify(value)
  if (typeof value === 'number' && !Number.isFinite(value)) return null
  return value
}

function buildMaterializedDatabase(target, tables) {
  const tmp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  try { fs.rmSync(tmp, { force: true }) } catch {}
  const db = new DatabaseSync(tmp)
  try {
    db.exec('BEGIN')
    for (const table of tables) {
      const tableName = sanitizeTableName(table.name, 'data')
      const columns = table.columns.map((name) => String(name))
      const simpleTypes = ['INTEGER', 'REAL', 'TEXT', 'NUMERIC', 'BLOB']
      const columnTypes = columns.map((_, i) => {
        const raw = String(table.columnTypes?.[i] || '').toUpperCase()
        if (raw.includes('INT') || raw === 'BOOLEAN' || raw === 'BOOL') return 'INTEGER'
        if (raw.includes('DOUBLE') || raw.includes('FLOAT') || raw.includes('REAL') || raw.includes('DECIMAL') || raw.includes('NUMERIC')) return 'REAL'
        if (simpleTypes.includes(raw)) return raw
        return inferColumnType(table.rows.slice(0, 200).map((r) => r[i]))
      })
      const definitions = columns.map((name, i) => `${quoteIdent(name)} ${String(columnTypes[i] || 'TEXT').replace(/[^A-Za-z0-9_(), ]/g, '') || 'TEXT'}`)
      db.exec(`CREATE TABLE ${quoteIdent(tableName)} (${definitions.join(', ')})`)
      const insert = db.prepare(`INSERT INTO ${quoteIdent(tableName)} VALUES (${columns.map(() => '?').join(', ')})`)
      for (const row of table.rows) {
        const values = columns.map((_, i) => {
          const v = toSqliteValue(row[i])
          try { return coerceValue(v, columnTypes[i] || 'TEXT') } catch { return v }
        })
        insert.run(...values)
      }
      if (table.rowCount != null && table.rowCount !== table.rows.length) { /* rows may be capped */ }
    }
    db.exec('COMMIT')
  } catch (error) {
    try { db.exec('ROLLBACK') } catch {}
    db.close()
    try { fs.rmSync(tmp, { force: true }) } catch {}
    throw new StudioError(`Could not materialize ${target.includes('parquet') ? 'Parquet' : 'Access'} data: ${error.message}`, { kind: 'validation', cause: error })
  }
  db.close()
  fs.renameSync(tmp, target)
}

async function readableSourceForLocal(source, root) {
  const kind = String(source.kind || 'file').toLowerCase()
  if (kind === 'parquet') {
    const target = cachePathFor(root, source, 'parquet')
    if (!fs.existsSync(target)) {
      const mod = await import('../engine/parquet.js')
      const parsed = await mod.readParquetFile(source, { maxRows: 200000, maxColumns: 500 })
      if (!parsed || !Array.isArray(parsed.columns)) throw new StudioError('The Parquet reader returned no table.', { kind: 'validation' })
      const table = { name: sanitizeTableName(path.basename(source.path || 'data').replace(/\.parquet$/i, ''), 'data'), columns: parsed.columns, columnTypes: parsed.columnTypes, rows: parsed.rows || [] }
      buildMaterializedDatabase(target, [table])
    }
    return { ...source, kind: 'sqlite', path: target, name: source.name || tableNameFromPath(source.path), table: sanitizeTableName(path.basename(source.path || 'data').replace(/\.parquet$/i, ''), 'data') }
  }
  if (kind === 'access') {
    const target = cachePathFor(root, source, 'access')
    if (!fs.existsSync(target)) {
      const mod = await import('../engine/access.js')
      const parsed = await mod.readAccessFile(source, { maxRows: 200000 })
      if (!parsed || !Array.isArray(parsed.tables)) throw new StudioError('The Access reader returned no tables.', { kind: 'validation' })
      buildMaterializedDatabase(target, parsed.tables.map((t) => ({
        ...t, name: sanitizeTableName(t.name, 'data'),
        columns: (t.columns || []).map((c) => (typeof c === 'string' ? c : c.name)),
      })))
    }
    return { ...source, kind: 'sqlite', path: target, name: source.name || path.basename(source.path || 'access'), table: source.table || '' }
  }
  return source
}

function tableNameFromPath(filePath) {
  return sanitizeTableName(path.basename(String(filePath || 'data')).replace(/\.[^.]+$/, ''), 'data')
}

function normalizeDescription(raw, source, started) {
  return {
    ok: true,
    source: raw?.source ?? source.name ?? source.id ?? 'data source',
    kind: raw?.kind ?? source.kind,
    dialect: raw?.dialect ?? dialectForSource(source),
    serverVersion: raw?.serverVersion ?? '',
    tables: Array.isArray(raw?.tables) ? raw.tables : [],
    tableCount: raw?.tableCount ?? (Array.isArray(raw?.tables) ? raw.tables.length : 0),
    truncated: raw?.truncated === true,
    warnings: Array.isArray(raw?.warnings) ? raw.warnings : (raw?.warning ? [raw.warning] : []),
    latencyMs: raw?.latencyMs ?? raw?.elapsedMs ?? Math.max(0, Math.round(performance.now() - started)),
    filePath: raw?.filePath ?? (['file', 'sqlite', 'duckdb', 'parquet', 'access'].includes(String(source.kind || '').toLowerCase()) ? source.path : undefined),
    ...(raw?.parser ? { parser: raw.parser } : {}),
  }
}

export async function describeSourceForHost(source, options = {}) {
  const started = performance.now()
  const root = options.root
  const rootSource = source || {}
  const kind = String(rootSource.kind || 'file').toLowerCase()
  if (kind === 'file' || kind === 'sqlite') {
    if (kind === 'file' && /\.parquet$/i.test(String(rootSource.path || ''))) {
      const effective = await readableSourceForLocal({ ...rootSource, kind: 'parquet' }, root)
      return normalizeDescription(describeSource(effective), { ...rootSource, kind: 'parquet' }, started)
    }
    return normalizeDescription(describeSource(rootSource), rootSource, started)
  }
  if (kind === 'parquet' || kind === 'access') {
    const effective = await readableSourceForLocal(rootSource, root)
    const described = describeSource(effective)
    return normalizeDescription({ ...described, kind, dialect: kind === 'parquet' ? 'Parquet (SQLite cache)' : 'Access (SQLite cache)' }, rootSource, started)
  }
  if (kind === 'duckdb') {
    const mod = await import('../engine/duckdb.js')
    const described = await mod.describeDuckDbSource(rootSource, { signal: options.signal })
    return normalizeDescription(described, rootSource, started)
  }
  if (isExternal(kind)) {
    const mod = await import('../engine/connectors.js')
    const described = await mod.describeExternalSource(rootSource, { signal: options.signal })
    return normalizeDescription(described, rootSource, started)
  }
  throw new StudioError(`Unsupported data source kind: ${kind}`, { kind: 'validation' })
}

export async function querySourceForHost(source, sql, options = {}) {
  const root = options.root
  const kind = String(source?.kind || 'file').toLowerCase()
  const limit = options.limit ?? 1000
  if (kind === 'file' || kind === 'sqlite') {
    if (kind === 'file' && /\.parquet$/i.test(String(source.path || ''))) {
      const effective = await readableSourceForLocal({ ...source, kind: 'parquet' }, root)
      return runSqliteQuery(effective, sql, { limit })
    }
    return runSqliteQuery(source, sql, { limit, allowWrite: options.allowWrite === true })
  }
  if (kind === 'parquet' || kind === 'access') {
    const effective = await readableSourceForLocal(source, root)
    return runSqliteQuery(effective, sql, { limit })
  }
  if (kind === 'duckdb') {
    const mod = await import('../engine/duckdb.js')
    return mod.runDuckDbQuery(source, sql, { limit, signal: options.signal, allowWrite: options.allowWrite === true })
  }
  if (isExternal(kind)) {
    const mod = await import('../engine/connectors.js')
    return mod.runExternalQuery(source, sql, { limit, signal: options.signal, allowWrite: options.allowWrite === true })
  }
  throw new StudioError(`Unsupported data source kind: ${kind}`, { kind: 'validation' })
}
