import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { StudioService } from '../src/host/studio-service.js'
import { writeSqliteSnapshot, uniqueName, snapshotObjectName } from '../src/host/snapshot-store.js'
import { resultMatchesFilter, resultSqlFilterClause, compareResultValues } from '../src/shared/result-filters.js'

function makeService() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kds-snapshot-'))
  const sessionId = 'snapshot-test'
  const ctx = {
    sessions: { get: (id) => id === sessionId ? { header: { cwd: root } } : undefined },
    workingDirectory: { get: () => root },
    sessionController: { prompt: async () => ({ accepted: true }) },
    logger: { warn: () => {} },
  }
  return { root, sessionId, service: new StudioService(ctx, {}) }
}

test('SQLite snapshot writer preserves names/types, dedupes columns and keeps NULLs', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kds-snapshot-file-'))
  try {
    const saved = writeSqliteSnapshot({
      directory: path.join(root, 'snapshots'), tableName: 'insurance sales filtered',
      columns: ['month', 'amount', 'amount', ''], columnTypes: ['TEXT', 'REAL', 'REAL', 'TEXT'],
      rows: [['2025-01', 12.5, 2, null], ['2025-02', 3, null, 'x']],
    })
    assert.equal(saved.tableName, 'insurance_sales_filtered')
    assert.deepEqual(saved.columns, ['month', 'amount', 'amount_2', 'column_4'])
    assert.equal(saved.rowCount, 2)
    const db = new DatabaseSync(saved.path, { readOnly: true })
    try {
      const info = db.prepare('PRAGMA table_info("insurance_sales_filtered")').all()
      assert.deepEqual(info.map((column) => [column.name, column.type]), [['month', 'TEXT'], ['amount', 'REAL'], ['amount_2', 'REAL'], ['column_4', 'TEXT']])
      assert.deepEqual(db.prepare('SELECT * FROM "insurance_sales_filtered" ORDER BY rowid').all().map((row) => ({ ...row })), [
        { month: '2025-01', amount: 12.5, amount_2: 2, column_4: null },
        { month: '2025-02', amount: 3, amount_2: null, column_4: 'x' },
      ])
    } finally { db.close() }
    assert.equal(uniqueName(['A'], 'A'), 'A (2)')
    assert.equal(uniqueName(['A', 'A (2)'], 'A'), 'A (3)')
    assert.equal(snapshotObjectName('123 sales'), 't_123_sales')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('client result filters and generated SQL cover nulls and numeric comparisons consistently', () => {
  assert.equal(resultMatchesFilter(null, { op: 'contains', value: 'x' }, 'text'), false)
  assert.equal(resultMatchesFilter(null, { op: 'notContains', value: 'x' }, 'text'), false)
  assert.equal(resultMatchesFilter(null, { op: 'isNull' }, 'text'), true)
  assert.equal(resultMatchesFilter(null, { op: 'in', values: [null] }, 'text'), true)
  assert.equal(resultMatchesFilter(null, { op: 'notIn', values: ['A'] }, 'text'), false)
  assert.equal(resultMatchesFilter(12, { op: 'gte', value: '10' }, 'num'), true)
  assert.equal(resultMatchesFilter('B', { op: 'between', value: 'A', value2: 'C' }, 'text'), true)
  assert.equal(compareResultValues(2, null, 'num') < 0, true)
  assert.equal(compareResultValues(null, 2, 'num') > 0, true)
  assert.equal(compareResultValues(10, 2, 'num') > 0, true)
  const sqlite = { kind: 'sqlite' }
  const containsSql = resultSqlFilterClause(sqlite, 'channel', 'TEXT', { op: 'contains', value: "O'Reilly" })
  assert.ok(containsSql.includes('LOWER(CAST("channel" AS TEXT)) LIKE'))
  assert.ok(containsSql.includes("'%o''reilly%'"))
  assert.equal(resultSqlFilterClause(sqlite, 'month', 'TEXT', { op: 'in', values: ['2025-01', '2025-02'] }), `("month" IN ('2025-01', '2025-02'))`)
})

test('snapshot.save materializes filtered data rows and registers a read-only source + reader query', async () => {
  const { root, sessionId, service } = makeService()
  try {
    await service.enterDemo(sessionId, 'zh')
    const demo = service.docFor(sessionId, false).doc.state
    const source = demo.sources.find((item) => item.name.includes('保险销售')) || demo.sources[0]
    const saved = await service.invoke(sessionId, 'snapshot.save', {
      mode: 'data', sourceId: source.id,
      sql: 'SELECT * FROM "insurance_sales" WHERE "channel" = \'代理人\' ORDER BY "month"',
      name: 'Agent channel snapshot', tableName: 'insurance_sales_filtered', queryName: 'Agent channel reader',
    })
    assert.equal(saved.rowCount, 360)
    assert.equal(saved.tableName, 'insurance_sales_filtered')
    assert.equal(saved.source.kind, 'sqlite')
    assert.equal(saved.source.accessMode, 'readonly')
    assert.ok(saved.source.path.startsWith(root))
    assert.ok(fs.existsSync(saved.source.path))
    const db = new DatabaseSync(saved.source.path, { readOnly: true })
    try {
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM "insurance_sales_filtered"').get().n, 360)
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM "insurance_sales_filtered" WHERE "channel" <> \'代理人\'').get().n, 0)
    } finally { db.close() }
    const after = service.docFor(sessionId, false).doc.state
    assert.ok(after.sources.some((item) => item.id === saved.source.id && item.name === 'Agent channel snapshot'))
    assert.ok(after.queries.some((item) => item.id === saved.query.id && item.sourceId === saved.source.id && item.name === 'Agent channel reader' && item.sql.includes('insurance_sales_filtered')))
    const second = await service.invoke(sessionId, 'snapshot.save', {
      mode: 'data', sourceId: source.id, sql: 'SELECT * FROM "insurance_sales" WHERE "channel" = \'银保渠道\'',
      name: 'Agent channel snapshot', queryName: 'Agent channel reader',
    })
    assert.equal(second.source.name, 'Agent channel snapshot (2)')
    assert.equal(second.query.name, 'Agent channel reader (2)')
  } finally {
    service.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('snapshot.save accepts an already filtered SQL result snapshot', async () => {
  const { root, sessionId, service } = makeService()
  try {
    await service.enterDemo(sessionId, 'zh')
    const saved = await service.invoke(sessionId, 'snapshot.save', {
      mode: 'result', columns: ['channel', 'premium_m', 'note'], columnTypes: ['TEXT', 'REAL', 'TEXT'],
      rows: [['代理人', 12.5, null], ['银保渠道', 8, 'kept'], ['数字渠道', 3.25, 'x']],
      name: 'Result snapshot', tableName: 'result snapshot', queryName: 'Result snapshot reader',
    })
    assert.equal(saved.rowCount, 3)
    assert.equal(saved.tableName, 'result_snapshot')
    const db = new DatabaseSync(saved.source.path, { readOnly: true })
    try {
      assert.deepEqual(db.prepare('SELECT * FROM "result_snapshot" ORDER BY rowid').all().map((row) => ({ ...row })), [
        { channel: '代理人', premium_m: 12.5, note: null },
        { channel: '银保渠道', premium_m: 8, note: 'kept' },
        { channel: '数字渠道', premium_m: 3.25, note: 'x' },
      ])
    } finally { db.close() }
    const after = service.docFor(sessionId, false).doc.state
    const query = after.queries.find((item) => item.id === saved.query.id)
    assert.equal(query.sourceId, saved.source.id)
    assert.match(query.sql, /SELECT \*[\s\S]*FROM "result_snapshot";/)
    assert.ok(after.sources.some((item) => item.id === saved.source.id && item.snapshotOrigin?.mode === 'result'))
  } finally {
    service.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  }
})
