import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { StudioService } from '../src/host/studio-service.js'

function makeService() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kds-service-'))
  const sessionId = 'session-test-1'
  const session = { header: { cwd: root } }
  const prompts = []
  const ctx = {
    sessions: { get: (id) => id === sessionId ? session : undefined },
    workingDirectory: { get: () => root },
    sessionController: { prompt: async (request) => { prompts.push(request); return { accepted: true } } },
    logger: { warn: () => {} },
  }
  const service = new StudioService(ctx, {})
  return { root, sessionId, service, prompts }
}

test('Host service loads, tests, saves and queries a workspace-local CSV with a read-only guard', async () => {
  const { root, sessionId, service, prompts } = makeService()
  try {
    fs.writeFileSync(path.join(root, 'sales.csv'), 'region,revenue,units\nNorth,1200,4\nSouth,900,3\nEast,1500,5\n')
    const boot = await service.bootstrap(sessionId)
    assert.equal(boot.root, fs.realpathSync(root))
    assert.equal(boot.demo, false)
    assert.equal(boot.state.sources.length, 0)

    const desc = await service.invoke(sessionId, 'sources.test', {
      source: { id: 'src1', name: 'Sales', kind: 'file', path: 'sales.csv' },
    })
    assert.equal(desc.tableCount, 1)
    assert.deepEqual(desc.tables[0].columns.map((c) => c.name), ['region', 'revenue', 'units'])
    assert.equal(desc.tables[0].rowCount, 3)

    const state = boot.state
    state.sources.push({ id: 'src1', name: 'Sales', kind: 'file', path: path.join(root, 'sales.csv'), options: { delimiter: 'auto', header: true }, status: 'connected', dialect: desc.dialect, tables: desc.tables, tableCount: desc.tableCount })
    state.queries.push({ id: 'q1', name: 'Revenue by region', sourceId: 'src1', sql: 'SELECT region, revenue FROM sales ORDER BY revenue DESC', history: [] })
    state.settings = { activeTab: 'sql', activeSourceId: 'src1', activeQueryId: 'q1' }
    const saved = await service.invoke(sessionId, 'doc.save', { state, baseRevision: boot.revision })
    assert.equal(saved.revision, boot.revision + 1)

    const result = await service.invoke(sessionId, 'query.run', { queryId: 'q1', limit: 1000 })
    assert.deepEqual(result.columns, ['region', 'revenue'])
    assert.deepEqual(result.rows, [['East', 1500], ['North', 1200], ['South', 900]])
    assert.equal(result.rowCount, 3)
    assert.equal(result.truncated, false)

    const after = await service.bootstrap(sessionId)
    const q = after.state.queries.find((item) => item.id === 'q1')
    assert.equal(q.lastRun.rows, 3)
    assert.equal(q.history.length, 1)
    assert.equal(q.history[0].error, '')

    await assert.rejects(() => service.invoke(sessionId, 'query.run', { sourceId: 'src1', sql: 'DELETE FROM sales' }), /read-only/i)
    const persisted = JSON.parse(fs.readFileSync(path.join(root, '.kungfu-studio', 'studio.json'), 'utf8'))
    assert.equal(persisted.queries[0].lastRun.rows, 3)
    assert.equal(persisted.sources[0].path, fs.realpathSync(path.join(root, 'sales.csv')))

    const promptResult = await service.invoke(sessionId, 'chat.prompt', { text: 'Review this query' })
    assert.equal(promptResult.accepted, true)
    assert.equal(prompts.length, 1)
    assert.equal(prompts[0].sessionId, sessionId)
    assert.equal(prompts[0].mode, 'queue')
    assert.deepEqual(prompts[0].content, [{ type: 'text', text: 'Review this query' }])
    assert.equal(service && (await service.invoke(sessionId, 'ui.context', { context: { tab: 'sql', activeQueryId: 'q1' } })).ok, true)
    assert.equal(service.getUiContext(sessionId).activeQueryId, 'q1')
  } finally {
    service.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('Host service connects a workspace-local DuckDB file and enforces read-only then guarded write mode', async () => {
  const { root, sessionId, service } = makeService()
  try {
    const file = path.join(root, 'analytics.duckdb')
    const { DuckDBInstance } = await import('@duckdb/node-api')
    const instance = await DuckDBInstance.create(file)
    const connection = await instance.connect()
    try {
      await connection.run('CREATE TABLE items (id BIGINT PRIMARY KEY, label VARCHAR)')
      await connection.run("INSERT INTO items VALUES (1, 'one'), (2, 'two')")
    } finally {
      connection.closeSync()
      instance.closeSync()
    }

    const boot = await service.bootstrap(sessionId)
    const desc = await service.invoke(sessionId, 'sources.test', {
      source: { id: 'duck1', name: 'Analytics', kind: 'duckdb', path: 'analytics.duckdb' },
    })
    assert.equal(desc.kind, 'duckdb')
    assert.equal(desc.dialect, 'DuckDB')
    assert.equal(desc.tables[0].name, 'items')
    assert.equal(desc.source.path, fs.realpathSync.native(file))

    const state = boot.state
    state.sources.push({
      id: 'duck1', name: 'Analytics', kind: 'duckdb', path: desc.source.path, accessMode: 'readonly',
      status: 'connected', dialect: desc.dialect, tables: desc.tables, tableCount: desc.tableCount,
    })
    state.queries.push({ id: 'dq1', name: 'Items', sourceId: 'duck1', sql: 'SELECT id, label FROM items ORDER BY id', history: [] })
    state.settings = { ...state.settings, activeTab: 'sql', activeSourceId: 'duck1', activeQueryId: 'dq1' }
    const saved = await service.invoke(sessionId, 'doc.save', { state, baseRevision: boot.revision })

    const result = await service.invoke(sessionId, 'query.run', { queryId: 'dq1' })
    assert.deepEqual(result.rows, [[1, 'one'], [2, 'two']])
    assert.equal(result.mutated, false)
    await assert.rejects(
      () => service.invoke(sessionId, 'query.run', { sourceId: 'duck1', sql: "INSERT INTO items VALUES (3, 'three')", write: true }),
      /read-only/i,
    )

    const afterRun = await service.bootstrap(sessionId)
    const next = afterRun.state
    next.sources[0].accessMode = 'readwrite'
    await service.invoke(sessionId, 'doc.save', { state: next, baseRevision: afterRun.revision })
    const write = await service.invoke(sessionId, 'query.run', {
      sourceId: 'duck1', sql: "INSERT INTO items VALUES (3, 'three')", write: true,
    })
    assert.equal(write.mutated, true)
    assert.equal(write.affectedRows, 1)
    const after = await service.invoke(sessionId, 'query.run', { sourceId: 'duck1', sql: 'SELECT COUNT(*) FROM items' })
    assert.deepEqual(after.rows, [[3]])
  } finally {
    service.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('demo is isolated, runs real tool actions, and its automation can execute deterministic steps', async () => {
  const { root, sessionId, service } = makeService()
  try {
    const real = await service.bootstrap(sessionId)
    // Add a real query so we can prove demo activity never overwrites it.
    fs.writeFileSync(path.join(root, 'real.csv'), 'name,value\na,1\n')
    const desc = await service.invoke(sessionId, 'sources.test', { source: { id: 'real-src', name: 'Real', kind: 'file', path: 'real.csv' } })
    real.state.sources.push({ id: 'real-src', name: 'Real', kind: 'file', path: path.join(root, 'real.csv'), options: {}, status: 'connected', dialect: desc.dialect, tables: desc.tables, tableCount: 1 })
    real.state.queries.push({ id: 'real-q', name: 'Real Query', sourceId: 'real-src', sql: 'SELECT * FROM real', history: [] })
    real.state.settings = { ...real.state.settings, activeSourceId: 'real-src', activeQueryId: 'real-q' }
    const savedReal = await service.invoke(sessionId, 'doc.save', { state: real.state, baseRevision: real.revision })

    const demo = await service.invoke(sessionId, 'demo.enter', { lang: 'zh' })
    assert.equal(demo.demo, true)
    assert.equal(demo.state.sources.length, 4)
    assert.equal(demo.state.queries.length, 8)
    assert.equal(demo.state.charts.some((chart) => chart.type === 'waterfall'), true)
    assert.equal(demo.state.analyses[0].attachments.some((item) => item.type === 'chart'), true)
    assert.equal(demo.state.dashboards.length, 1)
    assert.equal(demo.state.analyses.length, 1)
    assert.equal(demo.state.automations.length, 1)
    assert.equal(demo.state.sources[0].tables, undefined)

    // A demo source is populated lazily through the same read-only schema path.
    const demoSource = demo.state.sources[0]
    const described = await service.invoke(sessionId, 'sources.test', { source: demoSource })
    assert.ok(described.tables.length >= 2)
    assert.equal(described.tables.some((table) => table.name === 'insurance_sales'), true)

    const demoResult = await service.invoke(sessionId, 'query.run', { queryId: demo.state.queries[0].id, limit: 10 })
    assert.equal(demoResult.rows.length, 10)
    assert.equal(demoResult.columns.includes('month'), true)

    // Tool entry points use the same live demo doc while the page is in demo mode.
    const status = await service.invoke(sessionId, 'query.run', { queryId: demo.state.queries[1].id, limit: 5 })
    assert.ok(Array.isArray(status.rows))

    const demoAutomation = demo.state.automations[0]
    const run = await service.invoke(sessionId, 'automation.run', { automationId: demoAutomation.id, demo: true })
    assert.equal(run.status, 'ok')
    assert.match(run.message, /refresh|refreshed|刷新/i)
    const exportsDir = path.join(root, '.kungfu-studio', 'exports')
    const exported = fs.readdirSync(exportsDir).sort()
    assert.ok(exported.some((name) => name.endsWith('.md')))
    assert.ok(exported.some((name) => name.endsWith('.json')))

    const back = await service.invoke(sessionId, 'demo.exit')
    assert.equal(back.demo, false)
    assert.equal(back.state.sources.length, 1)
    assert.equal(back.state.sources[0].id, 'real-src')
    assert.equal(back.state.queries.length, 1)
    assert.equal(back.state.queries[0].id, 'real-q')
    assert.equal(savedReal.revision, 2)

    // Saving a demo-flagged payload over the real workspace is refused.
    await assert.rejects(() => service.invoke(sessionId, 'doc.save', { state: demo.state, baseRevision: back.revision }), /demo workspace cannot be saved/i)
  } finally {
    service.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  }
})
