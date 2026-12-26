import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

export const MAX_SNAPSHOT_ROWS = 50000

export function uniqueName(existing, desired, fallback = 'Snapshot') {
  const taken = existing instanceof Set ? existing : new Set(existing || [])
  const base = String(desired || '').trim().slice(0, 120) || fallback
  if (!taken.has(base)) return base
  for (let index = 2; index < 10000; index += 1) {
    const candidate = `${base} (${index})`
    if (!taken.has(candidate)) return candidate
  }
  return `${base} ${Date.now()}`
}

export function snapshotObjectName(preferred, fallback = 'snapshot') {
  const raw = String(preferred || '').trim().replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^_+|_+$/g, '')
  const base = raw || fallback
  const safe = /^\d/.test(base) ? `t_${base}` : base
  return safe.slice(0, 64) || fallback
}

function uniqueColumnNames(columns) {
  const used = new Set()
  return columns.map((column, index) => {
    let base = String(column ?? '').trim().slice(0, 160) || `column_${index + 1}`
    let name = base
    let suffix = 2
    while (used.has(name.toLowerCase())) name = `${base}_${suffix++}`
    used.add(name.toLowerCase())
    return name
  })
}

function sqliteType(type) {
  const raw = String(type || '').toUpperCase()
  if (/\b(INT|INTEGER|BIGINT|SMALLINT|TINYINT|MEDIUMINT|BOOL|BOOLEAN)\b/.test(raw)) return 'INTEGER'
  if (/\b(REAL|FLOA|DOUBLE|DECIMAL|DEC|NUMERIC|NUMBER)\b/.test(raw)) return 'REAL'
  return 'TEXT'
}

function sqliteValue(value) {
  if (value == null) return null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') return value
  try { return JSON.stringify(value) } catch { return String(value) }
}

/**
 * Materialize a filtered table/result snapshot into a new standalone SQLite file.
 * Column names/types are preserved where SQLite allows; duplicate/blank names get
 * deterministic suffixes. The file is the only durable artifact.
 */
export function writeSqliteSnapshot({ directory, tableName, columns, columnTypes = [], rows = [] }) {
  if (!Array.isArray(columns) || !columns.length) throw new Error('A snapshot needs at least one column.')
  if (!Array.isArray(rows)) throw new Error('Snapshot rows must be an array.')
  const dir = path.resolve(directory)
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `snapshot-${Date.now()}-${randomUUID().slice(0, 8)}.sqlite`)
  const table = snapshotObjectName(tableName, 'snapshot')
  const names = uniqueColumnNames(columns)
  const db = new DatabaseSync(file)
  try {
    const defs = names.map((name, index) => `"${name.replaceAll('"', '""')}" ${sqliteType(columnTypes[index])}`).join(', ')
    db.exec(`CREATE TABLE "${table.replaceAll('"', '""')}" (${defs})`)
    const quoted = names.map((name) => `"${name.replaceAll('"', '""')}"`).join(', ')
    const insert = db.prepare(`INSERT INTO "${table.replaceAll('"', '""')}" (${quoted}) VALUES (${names.map(() => '?').join(', ')})`)
    db.exec('BEGIN')
    try {
      for (const row of rows) {
        const cells = Array.isArray(row) ? row : names.map((_, index) => row?.[columns[index]])
        if (cells.length !== names.length) throw new Error(`Snapshot row width ${cells.length} does not match ${names.length} columns.`)
        insert.run(...cells.map(sqliteValue))
      }
      db.exec('COMMIT')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* already rolled back */ }
      throw error
    }
  } catch (error) {
    try { db.close() } catch { /* ignore */ }
    try { fs.unlinkSync(file) } catch { /* ignore */ }
    throw error
  }
  db.close()
  return { path: file, tableName: table, columns: names, rowCount: rows.length }
}
