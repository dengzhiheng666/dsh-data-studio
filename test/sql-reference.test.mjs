import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { StudioService } from '../src/host/studio-service.js'
import { registerStudioTools } from '../src/host/tools.js'
import { buildCellIdentity } from '../src/shared/cell-reference.js'

function makeService() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kds-sql-ref-'))
  const sessionId = 'sql-ref-test'
  const ctx = {
    sessions: { get: (id) => id === sessionId ? { header: { cwd: root } } : undefined },
    workingDirectory: { get: () => root },
    sessionController: { prompt: async () => ({ accepted: true }) },
    logger: { warn: () => {} },
  }
  return { root, sessionId, service: new StudioService(ctx, {}) }
}

function registerTools(service) {
  const tools = new Map()
  const ctx = {
    effect(effect) { effect(); return () => {} },
    tools: { register(tool) { tools.set(tool.name, tool); return () => {} } },
  }
  registerStudioTools(ctx, service)
  return tools
}

test('inline SQL reference loads whole query/schema and agent changes stay pending until accepted', async () => {
  const { root, sessionId, service } = makeService()
  try {
    await service.enterDemo(sessionId, 'zh')
    const demo = service.docFor(sessionId, false).doc.state
    const sourceId = demo.sources[0].id
    const described = await service.invoke(sessionId, 'sources.test', { source: demo.sources[0], remember: false })
    const queryId = 'q_sqlref_review_test'
    const originalSql = 'SELECT * FROM insurance_sales LIMIT 100;'
    const selectedText = 'ORDER BY month\nLIMIT 100;'
    const referenceId = 'sqlref_test_001'
    await service.mutate(sessionId, {}, (draft) => {
      draft.queries.push({ id: queryId, name: 'SQL review test', sourceId, sql: originalSql, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z', history: [], lastRun: null })
      draft.sources[0] = { ...draft.sources[0], tables: described.tables, tableCount: described.tableCount }
      draft.sqlReferences = [{ id: referenceId, queryId, sourceId, queryName: 'SQL review test', sourceName: demo.sources[0].name, selectedText, fromLine: 3, toLine: 4, querySql: originalSql, createdAt: '2025-01-01T00:00:00.000Z' }]
      draft.settings = { ...(draft.settings || {}), activeTab: 'sql', activeQueryId: queryId, activeSourceId: sourceId }
    })
    const tools = registerTools(service)
    const exec = { agent: { id: sessionId } }
    assert.ok(tools.has('data_studio_sql_reference'))
    assert.ok(tools.has('data_studio_sql_propose_edit'))

    const context = await tools.get('data_studio_sql_reference').execute({ referenceId }, exec)
    assert.equal(context.reference.id, referenceId)
    assert.equal(context.reference.selectedText, selectedText)
    assert.equal(context.reference.queryId, queryId)
    assert.equal(context.currentQuery.sql, originalSql)
    assert.equal(context.changedSinceReference, false)
    assert.ok(context.source.tables.some((table) => table.name === 'insurance_sales' && table.columns.some((column) => column.name === 'policies_renewal')))
    assert.match(context.guidance.join(' '), /data_studio_sql_propose_edit/)
    assert.equal(context.pendingProposals.length, 0)

    const proposedSql = 'SELECT * FROM insurance_sales LIMIT 50;'
    const proposed = await tools.get('data_studio_sql_propose_edit').execute({ referenceId, proposedSql, summary: 'Reduce the sample to 50 rows.' }, exec)
    assert.equal(proposed.ok, true)
    assert.equal(proposed.pending, true)
    assert.equal(proposed.proposal.baseSql, originalSql)
    assert.equal(proposed.proposal.proposedSql, proposedSql)
    assert.equal(proposed.proposal.queryId, queryId)
    assert.equal(proposed.proposal.referenceId, referenceId)
    const after = service.docFor(sessionId, false).doc.state
    assert.equal(after.queries.find((query) => query.id === queryId).sql, originalSql, 'pending proposal must not change the saved query')
    assert.equal(after.queryProposals.length, 1)
    assert.equal(after.settings.activeQueryId, queryId)
    assert.equal(after.settings.activeTab, 'sql')

    const contextWithPending = await tools.get('data_studio_sql_reference').execute({ referenceId }, exec)
    assert.equal(contextWithPending.pendingProposals[0].proposedSql, proposedSql)
    assert.match(contextWithPending.guidance.join(' '), /NOT changed|pending review/i)

    await assert.rejects(() => tools.get('data_studio_sql_propose_edit').execute({ referenceId, proposedSql: originalSql }, exec), /identical/i)
    await assert.rejects(() => tools.get('data_studio_sql_propose_edit').execute({ referenceId, proposedSql: 'DELETE FROM insurance_sales;' }, exec), /valid for this source|read-only/i)
    await assert.rejects(() => tools.get('data_studio_sql_reference').execute({ referenceId: 'sqlref_missing' }, exec), /not found/i)
    const latest = await tools.get('data_studio_sql_reference').execute({}, exec)
    assert.equal(latest.reference.id, referenceId)
  } finally {
    service.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('query-result reference loads snapshot pages, column stats, full query/schema and can feed SQL proposals', async () => {
  const { root, sessionId, service } = makeService()
  try {
    await service.enterDemo(sessionId, 'zh')
    const demo = service.docFor(sessionId, false).doc.state
    const sourceId = demo.sources[0].id
    const described = await service.invoke(sessionId, 'sources.test', { source: demo.sources[0], remember: false })
    const queryId = 'q_resultref_test'
    const sql = 'SELECT channel, SUM(premium_m) AS premium_m FROM insurance_sales GROUP BY channel'
    const referenceId = 'resref_test_001'
    const rows = [['代理人', 215.4], ['数字渠道', 477.0], ['银保渠道', 294.1], ['经纪渠道', 64.2]]
    await service.mutate(sessionId, {}, (draft) => {
      draft.sources[0] = { ...draft.sources[0], tables: described.tables, tableCount: described.tableCount }
      draft.queries.push({ id: queryId, name: 'Result reference test', sourceId, sql, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z', history: [], lastRun: null })
      draft.resultReferences = [{
        id: referenceId, queryId, sourceId, queryName: 'Result reference test', sourceName: demo.sources[0].name,
        sql, columns: ['channel', 'premium_m'], columnTypes: ['TEXT', 'REAL'], rows,
        rowCount: 4, returnedRows: 4, truncated: false, elapsedMs: 3, createdAt: '2025-01-01T00:00:01.000Z',
      }]
      draft.settings = { ...(draft.settings || {}), activeTab: 'sql', activeQueryId: queryId, activeSourceId: sourceId }
    })
    const tools = registerTools(service)
    const exec = { agent: { id: sessionId } }
    assert.ok(tools.has('data_studio_result_reference'))
    const context = await tools.get('data_studio_result_reference').execute({ referenceId, offset: 1, limit: 2 }, exec)
    assert.equal(context.reference.id, referenceId)
    assert.equal(context.reference.executedSql, sql)
    assert.equal(context.reference.returnedRows, 4)
    assert.equal(context.reference.truncated, false)
    assert.deepEqual(context.snapshot.rows, [['数字渠道', 477], ['银保渠道', 294.1]])
    assert.equal(context.snapshot.offset, 1)
    assert.equal(context.snapshot.limit, 2)
    assert.equal(context.snapshot.hasMore, true)
    const premiumStats = context.snapshot.columnStats.find((column) => column.name === 'premium_m')
    assert.equal(premiumStats.sum, 1050.7)
    assert.equal(premiumStats.max, 477)
    const channelStats = context.snapshot.columnStats.find((column) => column.name === 'channel')
    assert.equal(channelStats.distinct, 4)
    assert.ok(channelStats.topValues.some((entry) => entry.value === '数字渠道' && entry.count === 1))
    assert.equal(context.currentQuery.sql, sql)
    assert.equal(context.changedSinceReference, false)
    assert.ok(context.source.tables.some((table) => table.name === 'insurance_sales' && table.columns.some((column) => column.name === 'policies_renewal')))
    assert.match(context.guidance.join(' '), /data_studio_sql_propose_edit/)
    assert.match(context.guidance.join(' '), /whole SQL|complete source schema/i)

    const proposed = await tools.get('data_studio_sql_propose_edit').execute({
      referenceId, proposedSql: sql + ' ORDER BY premium_m DESC',
      summary: 'Sort channels by premium descending.',
    }, exec)
    assert.equal(proposed.pending, true)
    assert.equal(proposed.proposal.referenceId, referenceId)
    assert.equal(proposed.proposal.queryId, queryId)
    const after = service.docFor(sessionId, false).doc.state
    assert.equal(after.queries.find((query) => query.id === queryId).sql, sql)
    assert.equal(after.queryProposals.length, 1)
  } finally {
    service.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('cell identity prefers primary keys, then single unique columns, and marks keyless rows unsafe', () => {
  const pk = buildCellIdentity(['policy_id', 'status', 'annual_premium'], ['POL-2025-0001', 'Active', 4206.34], [
    { name: 'policy_id', pk: true }, { name: 'status' }, { name: 'annual_premium' },
  ])
  assert.equal(pk.strategy, 'primary_key')
  assert.equal(pk.safe, true)
  assert.deepEqual(pk.columns, ['policy_id'])
  assert.deepEqual(pk.values, ['POL-2025-0001'])
  const composite = buildCellIdentity(['product_line', 'channel', 'priority'], ['寿险', '代理人', 1], [
    { name: 'product_line', pk: true }, { name: 'channel', pk: true }, { name: 'priority' },
  ])
  assert.equal(composite.strategy, 'primary_key')
  assert.deepEqual(composite.columns, ['product_line', 'channel'])
  const unique = buildCellIdentity(['email', 'segment'], ['ava@example.com', 'Retail'], [
    { name: 'email', unique: true }, { name: 'segment' },
  ])
  assert.equal(unique.strategy, 'unique')
  assert.equal(unique.safe, true)
  assert.deepEqual(unique.columns, ['email'])
  const keyless = buildCellIdentity(['month', 'channel'], ['2025-01', '银保渠道'], [{ name: 'month' }, { name: 'channel' }])
  assert.equal(keyless.strategy, 'all_columns')
  assert.equal(keyless.safe, false)
  assert.match(keyless.warning, /more than one row/)
  assert.deepEqual(keyless.values, ['2025-01', '银保渠道'])
})

test('cell reference tool loads full row, source schema, identity and write readiness', async () => {
  const { root, sessionId, service } = makeService()
  try {
    await service.enterDemo(sessionId, 'zh')
    const demo = service.docFor(sessionId, false).doc.state
    const source = demo.sources[0]
    const described = await service.invoke(sessionId, 'sources.test', { source, remember: false })
    const table = described.tables.find((item) => item.name === 'insurance_sales')
    const columns = ['month', 'product_line', 'region', 'channel', 'premium_m']
    const values = ['2025-01', '寿险', '华东', '银保渠道', 2.488684]
    const referenceId = 'cellref_test_001'
    const identity = buildCellIdentity(columns, values, table.columns)
    await service.mutate(sessionId, {}, (draft) => {
      draft.sources[0] = { ...draft.sources[0], tables: described.tables, tableCount: described.tableCount }
      draft.cellReferences = [{
        id: referenceId, sourceId: source.id, sourceName: source.name, sourceKind: source.kind,
        accessMode: 'readonly', writable: false, tableName: 'insurance_sales', tableSchema: '',
        tableType: 'table', qualifiedTable: '"insurance_sales"',
        columns, columnTypes: ['TEXT', 'TEXT', 'TEXT', 'TEXT', 'REAL'], rowValues: values,
        columnName: 'premium_m', columnType: 'REAL', value: 2.488684,
        rowNumber: 2, page: 0, rowIndex: 1, identity, createdAt: '2025-01-01T00:00:00.000Z',
      }]
    })
    const tools = registerTools(service)
    assert.ok(tools.has('data_studio_cell_reference'))
    const exec = { agent: { id: sessionId } }
    const context = await tools.get('data_studio_cell_reference').execute({ referenceId }, exec)
    assert.equal(context.reference.id, referenceId)
    assert.equal(context.reference.value, 2.488684)
    assert.equal(context.reference.column.name, 'premium_m')
    assert.equal(context.reference.table.name, 'insurance_sales')
    assert.equal(context.row.object.channel, '银保渠道')
    assert.equal(context.row.values[0], '2025-01')
    assert.equal(context.identity.strategy, 'all_columns')
    assert.equal(context.identity.safe, false)
    assert.equal(context.writeReadiness.writable, false)
    assert.match(context.writeReadiness.message, /read-only/i)
    assert.ok(context.source.tables.some((item) => item.name === 'insurance_sales' && item.columns.some((column) => column.name === 'loss_ratio_pct')))
    assert.ok(context.table.primaryKey.length === 0)
    assert.match(context.guidance.join(' '), /COUNT\(\*\)/)
    assert.match(context.guidance.join(' '), /data_studio_assets/)
    const status = await tools.get('data_studio_status').execute({}, exec)
    assert.equal(status.sqlContext.latestCellReference.referenceId, referenceId)
    assert.equal(status.sqlContext.latestCellReference.column, 'premium_m')
  } finally {
    service.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('generic element reference tool loads action context, current asset and workspace inventory', async () => {
  const { root, sessionId, service } = makeService()
  try {
    await service.enterDemo(sessionId, 'zh')
    const demo = service.docFor(sessionId, false).doc.state
    const query = demo.queries[0]
    assert.ok(query)
    const actionId = 'elref_action_001'
    const queryRefId = 'elref_query_001'
    await service.mutate(sessionId, {}, (draft) => {
      draft.elementReferences = [
        { id: actionId, kind: 'action', tab: 'sql', assetId: '', action: 'newQuery', title: '新建查询', summary: '按钮 · SQL 标签页', context: { trigger: 'action-menu', actionId: 'newQuery', label: '新建查询' }, instruction: '请新建查询', createdAt: '2025-01-01T00:00:00.000Z' },
        { id: queryRefId, kind: 'query', tab: 'sql', assetId: query.id, action: '', title: query.name || query.id, summary: '元素上下文', context: { element: { kind: 'query', id: query.id, title: query.name, text: query.name } }, instruction: '', createdAt: '2025-01-01T00:00:01.000Z' },
      ]
    })
    const tools = registerTools(service)
    assert.ok(tools.has('data_studio_element_reference'))
    const exec = { agent: { id: sessionId } }
    const action = await tools.get('data_studio_element_reference').execute({ referenceId: actionId }, exec)
    assert.equal(action.reference.kind, 'action')
    assert.equal(action.reference.action, 'newQuery')
    assert.equal(action.reference.instruction, '请新建查询')
    assert.equal(action.activeContext.activeQuery.id, demo.settings.activeQueryId)
    assert.ok(action.workspace.counts.queries >= 1)
    assert.ok(action.workspace.sources.every((source) => !('password' in source)))
    assert.ok(action.workspace.dashboards.some((dashboard) => 'widgetCount' in dashboard))
    assert.match(action.guidance.join(' '), /newQuery/)
    const asset = await tools.get('data_studio_element_reference').execute({ referenceId: queryRefId }, exec)
    assert.equal(asset.reference.kind, 'query')
    assert.equal(asset.currentAsset.id, query.id)
    assert.ok('sql' in asset.currentAsset)
    const status = await tools.get('data_studio_status').execute({}, exec)
    assert.equal(status.sqlContext.latestElementReference.referenceId, queryRefId)
  } finally {
    service.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  }
})
