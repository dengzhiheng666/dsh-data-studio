/**
 * Agent tools for KFW Data Studio.
 *
 * A tool call is a first-class way for the native DSH chat to inspect and
 * change the same Host-owned workspace that the Data Studio view renders.
 * Every write goes through the same validate → mutate → atomic-save path as
 * the UI operations.
 */

import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { StudioError } from '../engine/errors.js'
import { validateSourceSql } from '../engine/sql-guard.js'
import { isSourceWritable } from '../shared/access.js'
import { buildCellIdentity } from '../shared/cell-reference.js'
import { describeSourceForHost } from './source-router.js'
import { prepareWorkspaceSource } from './source-utils.js'

const KIND_TO_COLLECTION = {
  query: 'queries', pivot: 'pivots', chart: 'charts', dashboard: 'dashboards',
  analysis: 'analyses', automation: 'automations', template: 'analysesTemplates', source: 'sources',
}
const COLLECTION_TO_KIND = Object.fromEntries(Object.entries(KIND_TO_COLLECTION).map(([k, v]) => [v, k]))
const ID_PREFIX = { query: 'q', pivot: 'pivot', chart: 'chart', dashboard: 'dash', analysis: 'analysis', automation: 'automation', template: 'tpl', source: 'src' }
const ACTIVE_KEY = { query: 'activeQueryId', pivot: 'activePivotId', chart: 'activeChartId', dashboard: 'activeDashboardId', analysis: 'activeAnalysisId', automation: 'activeAutomationId', source: 'activeSourceId' }
const TAB_FOR_KIND = { source: 'data', query: 'sql', pivot: 'pivot', chart: 'chart', dashboard: 'dashboard', analysis: 'analysis', automation: 'automation' }

function nowIso() { return new Date().toISOString() }

function normalizeKind(kind) {
  const raw = typeof kind === 'string' ? kind.trim().toLowerCase() : ''
  if (KIND_TO_COLLECTION[raw]) return raw
  if (COLLECTION_TO_KIND[raw]) return COLLECTION_TO_KIND[raw]
  // a few friendly aliases
  if (raw === 'analyses') return 'analysis'
  if (raw === 'analysistemplate' || raw === 'analysestemplates') return 'template'
  throw new StudioError(`Unknown asset kind "${kind}". Use query, pivot, chart, dashboard, analysis, automation, template or source.`, { kind: 'validation' })
}

function output() {
  return {
    schema: { type: 'object', additionalProperties: true },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  }
}

function toolBase(name, description, parameters) {
  return { name, description, parameters, output: output() }
}

function requireAgent(exec) {
  const sessionId = exec?.agent?.id
  if (typeof sessionId !== 'string' || !sessionId) {
    throw new StudioError('Data Studio tools can only be used from an active conversation.', { kind: 'validation' })
  }
  return sessionId
}

function findSqlReference(state, referenceId) {
  const references = Array.isArray(state.sqlReferences) ? state.sqlReferences : []
  if (referenceId) return references.find((item) => item.id === referenceId) || null
  return references.reduce((latest, item) => !latest || String(item.createdAt || '') > String(latest.createdAt || '') ? item : latest, null)
}

function findResultReference(state, referenceId) {
  const references = Array.isArray(state.resultReferences) ? state.resultReferences : []
  if (referenceId) return references.find((item) => item.id === referenceId) || null
  return references.reduce((latest, item) => !latest || String(item.createdAt || '') > String(latest.createdAt || '') ? item : latest, null)
}

function findCellReference(state, referenceId) {
  const references = Array.isArray(state.cellReferences) ? state.cellReferences : []
  if (referenceId) return references.find((item) => item.id === referenceId) || null
  return references.reduce((latest, item) => !latest || String(item.createdAt || '') > String(latest.createdAt || '') ? item : latest, null)
}

function findElementReference(state, referenceId) {
  const references = Array.isArray(state.elementReferences) ? state.elementReferences : []
  if (referenceId) return references.find((item) => item.id === referenceId) || null
  return references.reduce((latest, item) => !latest || String(item.createdAt || '') > String(latest.createdAt || '') ? item : latest, null)
}

function summarizeResultColumns(reference) {
  const columns = Array.isArray(reference.columns) ? reference.columns : []
  const rows = Array.isArray(reference.rows) ? reference.rows : []
  const types = Array.isArray(reference.columnTypes) ? reference.columnTypes : []
  return columns.map((name, index) => {
    const values = []
    const frequencies = new Map()
    for (const row of rows) {
      const value = Array.isArray(row) ? row[index] : row?.[name]
      if (value === null || value === undefined) continue
      values.push(value)
      const key = typeof value === 'object' ? JSON.stringify(value) : String(value)
      frequencies.set(key, (frequencies.get(key) || 0) + 1)
    }
    const numeric = values.filter((value) => typeof value === 'number' && Number.isFinite(value))
    const stats = { name, type: types[index] || '', nonNull: values.length, distinct: frequencies.size }
    if (values.length && numeric.length === values.length) {
      const sum = numeric.reduce((total, value) => total + value, 0)
      stats.sum = Number(sum.toFixed(6))
      stats.avg = Number((sum / numeric.length).toFixed(6))
      stats.min = Math.min(...numeric)
      stats.max = Math.max(...numeric)
    }
    if (frequencies.size <= 12) {
      stats.topValues = [...frequencies.entries()]
        .sort((left, right) => right[1] - left[1] || String(left[0]).localeCompare(String(right[0])))
        .slice(0, 12)
        .map(([value, count]) => ({ value: String(value).slice(0, 120), count }))
    }
    return stats
  })
}

function cleanProposedSql(value) {
  let text = String(value ?? '').replace(/\r\n?/g, '\n')
  const fenced = /^\s*```(?:sql)?\s*\n([\s\S]*?)\n```\s*$/i.exec(text)
  if (fenced) text = fenced[1]
  return text.trim()
}

function assetSummary(kind, item) {
  const base = { id: item.id, kind, name: item.name ?? item.title ?? item.goal ?? item.label ?? item.id }
  if (kind === 'query') return { ...base, sourceId: item.sourceId, sql: String(item.sql ?? '').slice(0, 240), rows: item.lastRun?.rows }
  if (kind === 'pivot') return { ...base, queryId: item.queryId, rows: item.rows, columns: item.columns, values: item.values }
  if (kind === 'chart') return { ...base, type: item.type, pivotId: item.pivotId, queryId: item.queryId }
  if (kind === 'dashboard') return { ...base, widgets: Array.isArray(item.widgets) ? item.widgets.length : 0 }
  if (kind === 'analysis') return { ...base, sections: Array.isArray(item.sections) ? item.sections.length : 0, goal: item.goal }
  if (kind === 'automation') return { ...base, enabled: item.enabled === true, trigger: item.trigger }
  if (kind === 'template') return { ...base, sections: Array.isArray(item.sections) ? item.sections.length : 0 }
  if (kind === 'source') return { ...base, kind2: item.kind, dialect: item.dialect, status: item.status, tableCount: item.tableCount }
  return base
}

function collectionOf(state, kind) {
  const key = KIND_TO_COLLECTION[kind]
  if (!Array.isArray(state[key])) state[key] = []
  return state[key]
}

function validateAssetObject(asset) {
  if (!asset || typeof asset !== 'object' || Array.isArray(asset)) throw new StudioError('asset must be a JSON object.', { kind: 'validation' })
  return asset
}

export function registerStudioTools(ctx, service) {
  const register = (tool) => {
    const run = tool.execute
    tool.execute = async (args, exec) => {
      const value = await run(args, exec)
      // Tool canonical values must be lossless JSON: drop undefined optional
      // fields, serialise bigint query cells and normalise non-finite numbers.
      return JSON.parse(JSON.stringify(value, (_key, item) => {
        if (typeof item === 'bigint') return Number(item)
        if (typeof item === 'number' && !Number.isFinite(item)) return null
        return item
      }))
    }
    ctx.effect(() => ctx.tools.register(tool), `dsh-data-studio: tool ${tool.name}`)
  }

  register({
    ...toolBase(
      'data_studio_status',
      'Read the current KFW Data Studio workspace for this conversation: workspace folder, available data sources, saved queries/pivots/charts/dashboards/analyses/automations, active tab and selected asset, plus what the user is currently looking at. Call this before inspecting or changing Data Studio.',
      { type: 'object', properties: {}, additionalProperties: false },
    ),
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      const sessionId = requireAgent(exec)
      const { doc, root, demo } = service.docFor(sessionId, service.demoDocs.has(sessionId))
      const state = doc.state
      const ui = service.getUiContext(sessionId)
      const assetList = (kind) => collectionOf(state, kind).slice(0, 40).map((item) => assetSummary(kind, item))
      const result = {
        workspace: root,
        demo,
        savedAt: doc.savedAt ?? null,
        activeTab: state.settings?.activeTab ?? 'data',
        active: {
          sourceId: state.settings?.activeSourceId ?? null,
          queryId: state.settings?.activeQueryId ?? null,
          pivotId: state.settings?.activePivotId ?? null,
          chartId: state.settings?.activeChartId ?? null,
          dashboardId: state.settings?.activeDashboardId ?? null,
          analysisId: state.settings?.activeAnalysisId ?? null,
          automationId: state.settings?.activeAutomationId ?? null,
        },
        counts: Object.fromEntries(Object.entries(KIND_TO_COLLECTION).map(([kind, key]) => [kind, Array.isArray(state[key]) ? state[key].length : 0])),
        sources: (state.sources || []).slice(0, 30).map((s) => ({
          id: s.id, name: s.name, kind: s.kind, dialect: s.dialect,
          tableCount: s.tableCount ?? (Array.isArray(s.tables) ? s.tables.length : 0), status: s.status ?? 'unknown',
        })),
        assets: {
          queries: assetList('query'), pivots: assetList('pivot'), charts: assetList('chart'),
          dashboards: assetList('dashboard'), analyses: assetList('analysis'),
          automations: assetList('automation'), templates: assetList('template'),
        },
        pageContext: ui,
        sqlContext: {
          latestReference: (() => {
            const latest = findSqlReference(state)
            return latest ? { referenceId: latest.id, queryId: latest.queryId, selectedText: latest.selectedText, fromLine: latest.fromLine, toLine: latest.toLine, createdAt: latest.createdAt } : null
          })(),
          latestResultReference: (() => {
            const latest = findResultReference(state)
            return latest ? { referenceId: latest.id, queryId: latest.queryId, rows: latest.returnedRows, columns: latest.columns?.length || 0, createdAt: latest.createdAt } : null
          })(),
          latestCellReference: (() => {
            const latest = findCellReference(state)
            return latest ? { referenceId: latest.id, sourceId: latest.sourceId, table: latest.tableName, column: latest.columnName, value: latest.value, rowNumber: latest.rowNumber, createdAt: latest.createdAt } : null
          })(),
          latestElementReference: (() => {
            const latest = findElementReference(state)
            return latest ? { referenceId: latest.id, kind: latest.kind, tab: latest.tab, assetId: latest.assetId, action: latest.action, title: latest.title, createdAt: latest.createdAt } : null
          })(),
          pendingProposals: (state.queryProposals || []).map((proposal) => ({ id: proposal.id, queryId: proposal.queryId, summary: proposal.summary, createdAt: proposal.createdAt })),
        },
        nextStep: 'Use data_studio_sources to inspect schemas, data_studio_query for read-only SQL, data_studio_assets to create or update saved assets, data_studio_open to show a tab or asset. Whenever a message contains a SQL, query-result, cell or generic element reference id, call data_studio_sql_reference, data_studio_result_reference, data_studio_cell_reference or data_studio_element_reference first to load the whole context. For SQL changes the user should approve, use data_studio_sql_propose_edit instead of writing the query directly.',
      }
      return result
    },
  })

  register({
    ...toolBase(
      'data_studio_sources',
      'Inspect, discover or add local data sources for the current KFW Data Studio workspace. Actions: list (sources and cached tables), describe (live schema + tables for one source), catalog (tables and inferred relationships across all sources), scan (data files found inside the workspace), add_local (add a CSV/TSV/JSON/JSONL/XLSX/Parquet/SQLite/DuckDB/Access file from inside the workspace). Remote database passwords are never accepted by this tool.',
      {
        type: 'object', additionalProperties: false,
        properties: {
          action: { type: 'string', enum: ['list', 'describe', 'catalog', 'scan', 'add_local'] },
          sourceId: { type: 'string', description: 'Existing source id for describe.' },
          sourceName: { type: 'string', description: 'Alternative to sourceId for describe.' },
          path: { type: 'string', description: 'Workspace-relative path for add_local.' },
          name: { type: 'string', description: 'Display name for add_local.' },
        },
        required: ['action'],
      },
    ),
    isConcurrencySafe: (args) => args?.action !== 'add_local',
    async execute(args, exec) {
      const sessionId = requireAgent(exec)
      const action = String(args?.action || '')
      if (action === 'scan') return service.opSourcesScan(sessionId, {})
      if (action === 'catalog') return service.opSourcesCatalog(sessionId, {})
      if (action === 'list') {
        const { doc } = service.docFor(sessionId, false)
        return { sources: (doc.state.sources || []).map((s) => ({
          id: s.id, name: s.name, kind: s.kind, dialect: s.dialect, status: s.status,
          tableCount: s.tableCount, tables: (s.tables || []).map((t) => ({ schema: t.schema, name: t.name, columns: (t.columns || []).length, rowCount: t.rowCount })),
        })) }
      }
      if (action === 'describe') {
        const { doc, root } = service.docFor(sessionId, false)
        const source = doc.state.sources.find((s) => s.id === args.sourceId || s.name === args.sourceName)
        if (!source) throw new StudioError('Data source not found in the saved workspace.', { kind: 'not_found' })
        const prepared = service.prepareSource(source, root)
        const described = await describeSourceForHost(prepared, { root, signal: args.__signal, credential: service.secretFor(root, source.id) })
        return { sourceId: source.id, name: source.name, ...described }
      }
      if (action === 'add_local') {
        const { doc, root } = service.docFor(sessionId, false)
        const raw = String(args.path || '').trim()
        if (!raw) throw new StudioError('path is required for add_local.', { kind: 'validation' })
        const source = prepareWorkspaceSource(root, raw, args.name)
        const described = await describeSourceForHost(source, { root })
        const id = `src_${randomUUID().slice(0, 10)}`
        const saved = {
          ...source, id, status: 'connected', dialect: described.dialect || source.dialect,
          serverVersion: described.serverVersion || undefined,
          tables: described.tables || [], tableCount: described.tableCount ?? (described.tables?.length ?? 0),
          createdAt: nowIso(), updatedAt: nowIso(), lastConnectedAt: nowIso(),
        }
        await service.mutate(sessionId, {}, (draft) => {
          draft.sources = draft.sources || []
          draft.sources.push(saved)
          draft.settings = { ...(draft.settings || {}), activeSourceId: id }
        })
        return { source: assetSummary('source', saved), tables: described.tables || [] }
      }
      throw new StudioError(`Unknown data_studio_sources action: ${action}`, { kind: 'validation' })
    },
  })

  register({
    ...toolBase(
      'data_studio_query',
      'Run a READ-ONLY SQL query against a saved Data Studio source or a saved query. Returns columns, column types, rows, truncation and timing. Use it to inspect data before answering or creating pivots, charts, dashboards and analyses. Mutating SQL is rejected.',
      {
        type: 'object', additionalProperties: false,
        properties: {
          queryId: { type: 'string', description: 'Run the SQL of this saved query. If sql is also given, sql wins.' },
          sourceId: { type: 'string', description: 'Saved data source to query when running ad-hoc sql.' },
          sql: { type: 'string', description: 'Read-only SQL text (SELECT/WITH/SHOW/DESCRIBE/EXPLAIN/PRAGMA read).' },
          limit: { type: 'integer', description: 'Maximum rows to return, 1-500. Default 100.', minimum: 1, maximum: 500 },
          saveAs: { type: 'string', description: 'Optional name: save this SQL as a new Data Studio query asset.' },
        },
      },
    ),
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const sessionId = requireAgent(exec)
      const limit = Math.max(1, Math.min(500, Number.isFinite(Number(args?.limit)) ? Math.floor(Number(args.limit)) : 100))
      return service.invoke(sessionId, 'query.run', {
        queryId: args?.queryId, sourceId: args?.sourceId, sql: args?.sql, limit, saveAs: args?.saveAs,
      }, exec.signal)
    },
  })

  register({
    ...toolBase(
      'data_studio_assets',
      'List, read, create, update or delete saved Data Studio assets: queries, pivots, charts, dashboards, analyses, automation runbooks and analysis templates. Assets are persisted in the conversation workspace and appear live in the Data Studio view. For update, pass asset as a partial patch (top-level fields replace their previous values). For create, pass a complete asset object; ids and timestamps are assigned automatically. Never put passwords in assets. When changing the SQL of an existing saved query in response to an inline SQL reference, use data_studio_sql_propose_edit instead so the user can review a red/green diff and Accept or Reject it; do not bypass review with this tool.',
      {
        type: 'object', additionalProperties: false,
        properties: {
          action: { type: 'string', enum: ['list', 'get', 'create', 'update', 'delete'] },
          kind: { type: 'string', enum: ['query', 'pivot', 'chart', 'dashboard', 'analysis', 'automation', 'template'] },
          id: { type: 'string', description: 'Asset id for get/update/delete.' },
          asset: { type: 'object', additionalProperties: true, description: 'Asset body for create, or partial patch for update.' },
          limit: { type: 'integer', description: 'Maximum assets for list (default 50, max 200).' },
        },
        required: ['action'],
      },
    ),
    isConcurrencySafe: (args) => ['list', 'get'].includes(args?.action),
    async execute(args, exec) {
      const sessionId = requireAgent(exec)
      const action = String(args?.action || '')
      const kind = action === 'list' && !args?.kind ? null : normalizeKind(args?.kind)
      const { doc } = service.docFor(sessionId, false)
      if (action === 'list') {
        const kinds = kind ? [kind] : ['query', 'pivot', 'chart', 'dashboard', 'analysis', 'automation', 'template']
        const limit = Math.max(1, Math.min(200, Number.isFinite(Number(args?.limit)) ? Math.floor(Number(args.limit)) : 50))
        const out = {}
        for (const k of kinds) out[KIND_TO_COLLECTION[k]] = collectionOf(doc.state, k).slice(0, limit).map((a) => assetSummary(k, a))
        return { assets: out }
      }
      if (!kind) throw new StudioError('kind is required for this action.', { kind: 'validation' })
      if (action === 'get') {
        const item = collectionOf(doc.state, kind).find((a) => a.id === args?.id)
        if (!item) throw new StudioError(`${kind} asset not found: ${args?.id ?? '(missing id)'}`, { kind: 'not_found' })
        return { kind, asset: item }
      }
      if (action === 'create') {
        const asset = validateAssetObject(args?.asset)
        if (kind === 'source') throw new StudioError('Use data_studio_sources add_local for sources.', { kind: 'validation' })
        const created = { ...asset }
        const id = typeof created.id === 'string' && created.id ? created.id : `${ID_PREFIX[kind]}_${randomUUID().slice(0, 8)}`
        if (collectionOf(doc.state, kind).some((a) => a.id === id)) throw new StudioError(`An asset with id ${id} already exists.`, { kind: 'validation' })
        created.id = id
        if (!created.name) created.name = `${kind[0].toUpperCase()}${kind.slice(1)} ${collectionOf(doc.state, kind).length + 1}`
        created.createdAt = created.createdAt || nowIso()
        created.updatedAt = nowIso()
        if (kind === 'query' && typeof created.sql !== 'string') created.sql = ''
        if (kind === 'dashboard') { created.canvas = created.canvas || {}; created.widgets = Array.isArray(created.widgets) ? created.widgets : [] }
        if (kind === 'analysis') { created.sections = Array.isArray(created.sections) ? created.sections : [] }
        await service.mutate(sessionId, {}, (draft) => {
          collectionOf(draft, kind).push(created)
          draft.settings = { ...(draft.settings || {}), [ACTIVE_KEY[kind]]: id }
          if (draft.settings.activeTab === undefined) draft.settings.activeTab = TAB_FOR_KIND[kind]
        })
        return { kind, asset: created, created: true }
      }
      if (action === 'update') {
        const asset = validateAssetObject(args?.asset)
        if (!args?.id) throw new StudioError('id is required for update.', { kind: 'validation' })
        let updated
        await service.mutate(sessionId, {}, (draft) => {
          const list = collectionOf(draft, kind)
          const idx = list.findIndex((a) => a.id === args.id)
          if (idx < 0) throw new StudioError(`${kind} asset not found: ${args.id}`, { kind: 'not_found' })
          const prev = list[idx]
          const next = { ...prev, ...asset, id: prev.id, createdAt: prev.createdAt || nowIso(), updatedAt: nowIso() }
          list[idx] = next
          updated = next
        })
        return { kind, asset: updated, updated: true }
      }
      if (action === 'delete') {
        if (!args?.id) throw new StudioError('id is required for delete.', { kind: 'validation' })
        await service.mutate(sessionId, {}, (draft) => {
          const list = collectionOf(draft, kind)
          const idx = list.findIndex((a) => a.id === args.id)
          if (idx < 0) throw new StudioError(`${kind} asset not found: ${args.id}`, { kind: 'not_found' })
          list.splice(idx, 1)
          if (draft.settings && draft.settings[ACTIVE_KEY[kind]] === args.id) delete draft.settings[ACTIVE_KEY[kind]]
        })
        return { kind, id: args.id, deleted: true }
      }
      throw new StudioError(`Unknown data_studio_assets action: ${action}`, { kind: 'validation' })
    },
  })

  register({
    ...toolBase(
      'data_studio_open',
      'Show a Data Studio workspace tab or a saved asset in the user\'s Data Studio view. Use after creating or updating an asset when it would help the user to see it. Setting assetKind + assetId selects that asset and the appropriate tab; tab alone only switches tabs.',
      {
        type: 'object', additionalProperties: false,
        properties: {
          tab: { type: 'string', enum: ['sql', 'data', 'pivot', 'chart', 'dashboard', 'analysis', 'knowledge', 'automation'] },
          assetKind: { type: 'string', enum: ['source', 'query', 'pivot', 'chart', 'dashboard', 'analysis', 'automation'] },
          assetId: { type: 'string' },
        },
      },
    ),
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const sessionId = requireAgent(exec)
      let kind = null
      if (args?.assetKind) kind = normalizeKind(args.assetKind)
      if (args?.assetId && !kind) throw new StudioError('assetKind is required when assetId is provided.', { kind: 'validation' })
      if (kind && !args?.assetId) throw new StudioError('assetId is required when assetKind is provided.', { kind: 'validation' })
      await service.mutate(sessionId, {}, (draft) => {
        if (!draft.settings) draft.settings = {}
        if (kind) {
          const item = collectionOf(draft, kind).find((a) => a.id === args.assetId)
          if (!item) throw new StudioError(`${kind} asset not found: ${args.assetId}`, { kind: 'not_found' })
          draft.settings[ACTIVE_KEY[kind]] = args.assetId
          draft.settings.activeTab = TAB_FOR_KIND[kind]
        } else if (args?.tab) {
          draft.settings.activeTab = args.tab
        } else {
          throw new StudioError('Provide tab or assetKind + assetId.', { kind: 'validation' })
        }
      })
      const { doc } = service.docFor(sessionId, false)
      return {
        opened: true,
        activeTab: doc.state.settings?.activeTab ?? 'data',
        assetKind: kind, assetId: args?.assetId ?? null,
      }
    },
  })

  register({
    ...toolBase(
      'data_studio_knowledge_list',
      'List the Data Studio knowledge base documents for this conversation (titles, tags, chunk counts and source types). Use this before answering questions about available internal guidance. Demo and real knowledge bases are isolated.',
      { type: 'object', additionalProperties: false, properties: {} },
    ),
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      return await service.opKnowledgeList(requireAgent(exec), {})
    },
  })

  register({
    ...toolBase(
      'data_studio_knowledge_search',
      'Function-call retrieval over the Data Studio knowledge base (agentic RAG). Search for relevant internal knowledge before writing analysis or recommendations. Returns ranked chunks with chunkId, documentId, title, source, heading, snippet, full content and score. Cite the relevant retrieved knowledge in analysis reports using [1], [2]… and put matching citation snapshots into the analysis citations array via data_studio_assets update. Only cite chunks actually returned by this tool.',
      {
        type: 'object', additionalProperties: false,
        properties: {
          query: { type: 'string', description: 'Natural-language or keyword query, e.g. 赔付率口径、健康险风险、续保率行动建议.' },
          limit: { type: 'integer', description: 'Maximum results, 1-20. Default 5.', minimum: 1, maximum: 20 },
          collection: { type: 'string', description: 'Optional knowledge collection name.' },
          tags: { type: 'array', items: { type: 'string' }, description: 'Optional AND tag filter.' },
        },
        required: ['query'],
      },
    ),
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      return await service.opKnowledgeSearch(requireAgent(exec), {
        query: args?.query, limit: args?.limit, collection: args?.collection, tags: args?.tags,
      })
    },
  })

  register({
    ...toolBase(
      'data_studio_knowledge_get',
      'Read one knowledge chunk (chunkId from data_studio_knowledge_search) or a full knowledge document (documentId from list/search). Use it to verify details before citing or when a snippet is insufficient.',
      {
        type: 'object', additionalProperties: false,
        properties: {
          chunkId: { type: 'string', description: 'Knowledge chunk id from data_studio_knowledge_search.' },
          documentId: { type: 'string', description: 'Knowledge document id from data_studio_knowledge_list/search.' },
        },
      },
    ),
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      return await service.opKnowledgeGet(requireAgent(exec), { chunkId: args?.chunkId, documentId: args?.documentId })
    },
  })

  register({
    ...toolBase(
      'data_studio_knowledge_add',
      'Add a knowledge document to the current conversation knowledge base. Provide Markdown/text content, a workspace-local .md/.txt/.html/.pdf/.docx path, or a public http(s) web URL. The document is chunked and indexed locally in SQLite; PDF/DOCX/web extraction happens in the plugin Host only.',
      {
        type: 'object', additionalProperties: false,
        properties: {
          title: { type: 'string', description: 'Optional display title.' },
          content: { type: 'string', description: 'Markdown or plain text to add (for pasted knowledge).' },
          path: { type: 'string', description: 'Workspace-relative or absolute-contained file path.' },
          url: { type: 'string', description: 'Public http(s) page URL to fetch and extract.' },
          tags: { type: 'array', items: { type: 'string' } },
          collection: { type: 'string' },
        },
      },
    ),
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      return await service.opKnowledgeAdd(requireAgent(exec), {
        title: args?.title, content: args?.content, path: args?.path, url: args?.url, tags: args?.tags, collection: args?.collection,
      })
    },
  })

  register({
    ...toolBase(
      'data_studio_knowledge_delete',
      'Delete one document from the current Data Studio knowledge base by documentId. This only removes knowledge documents; data sources and analyses are untouched.',
      {
        type: 'object', additionalProperties: false,
        properties: { documentId: { type: 'string' } },
        required: ['documentId'],
      },
    ),
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      return await service.opKnowledgeDelete(requireAgent(exec), { documentId: args?.documentId })
    },
  })

  register({
    ...toolBase(
      'data_studio_sql_reference',
      'Load the complete context behind an inline Data Studio SQL reference. When a user message contains a marker like [Data Studio SQL reference: sqlref_xxx], call this first with that referenceId. Returns the exact selected SQL, its line range, the whole current saved query, the original query snapshot at reference time, the source schema (tables and columns), recent run metadata, pending SQL proposals and next-step guidance. Use this context to answer questions about the selected query parts or to prepare a complete replacement query.',
      {
        type: 'object', additionalProperties: false,
        properties: {
          referenceId: { type: 'string', description: 'Id from [Data Studio SQL reference: <id>]. If omitted, the most recent reference in this conversation is used.' },
        },
      },
    ),
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const sessionId = requireAgent(exec)
      const { doc, demo } = service.docFor(sessionId, false)
      const state = doc.state || {}
      const requestedId = String(args?.referenceId || '').trim()
      const reference = findSqlReference(state, requestedId)
      if (!reference) {
        throw new StudioError(requestedId ? `SQL reference not found: ${requestedId}` : 'No Data Studio SQL reference is available in this conversation yet. Ask the user to select SQL in Data Studio and press Ctrl+Shift+I.', { kind: 'not_found' })
      }
      const query = (state.queries || []).find((item) => item.id === reference.queryId) || null
      const source = (state.sources || []).find((item) => item.id === (query?.sourceId || reference.sourceId)) || null
      const tables = (source?.tables || []).slice(0, 120).map((table) => ({
        name: table.name,
        schema: table.schema || '',
        type: table.type || 'table',
        rowCount: table.rowCount ?? null,
        columns: (table.columns || []).slice(0, 160).map((column) => ({
          name: column.name,
          type: column.type || '',
          nullable: column.nullable !== false,
          pk: column.pk === true,
          fk: column.fk === true,
        })),
      }))
      const pendingProposals = (Array.isArray(state.queryProposals) ? state.queryProposals : [])
        .filter((proposal) => proposal.queryId === reference.queryId)
        .map((proposal) => ({ id: proposal.id, queryId: proposal.queryId, referenceId: proposal.referenceId || '', summary: proposal.summary || '', baseSql: proposal.baseSql || '', proposedSql: proposal.proposedSql || '', createdAt: proposal.createdAt || '' }))
      return {
        reference: {
          id: reference.id,
          queryId: reference.queryId,
          sourceId: reference.sourceId || '',
          queryName: reference.queryName || '',
          sourceName: reference.sourceName || '',
          selectedText: reference.selectedText || '',
          fromLine: reference.fromLine ?? null,
          toLine: reference.toLine ?? null,
          querySqlAtReference: reference.querySql || '',
          createdAt: reference.createdAt || '',
        },
        currentQuery: query ? {
          id: query.id,
          name: query.name || '',
          sourceId: query.sourceId || '',
          sql: query.sql || '',
          updatedAt: query.updatedAt || '',
          lastRun: query.lastRun || null,
          recentHistory: (query.history || []).slice(-3).map((entry) => ({ sql: entry.sql || '', rows: entry.rows ?? null, error: entry.error || '', at: entry.at || '' })),
        } : null,
        changedSinceReference: query && typeof reference.querySql === 'string' ? String(query.sql || '') !== reference.querySql : null,
        source: source ? {
          id: source.id,
          name: source.name || '',
          kind: source.kind || '',
          dialect: source.dialect || source.kind || '',
          tableCount: source.tableCount ?? (source.tables || []).length,
          tables,
          tablesTruncated: (source.tables || []).length > tables.length,
        } : null,
        pendingProposals,
        demo: demo === true,
        guidance: [
          'Answer using currentQuery.sql, reference.selectedText, the whole source schema and the user question. The selection alone may omit important joins, filters or context.',
          'If the user asks you to modify the query, call data_studio_sql_propose_edit with this referenceId (or queryId), the complete proposedSql and a short summary of the change.',
          'The proposal is pending review only. Do not call data_studio_assets update to overwrite the query SQL directly and do not say the query was changed until the user accepts the diff in Data Studio.',
          'If you need actual result evidence, call data_studio_query for the saved queryId after reading this context.',
        ],
      }
    },
  })

  register({
    ...toolBase(
      'data_studio_sql_propose_edit',
      'Propose a complete replacement SQL for a saved Data Studio query so the user can review a red/green diff in the SQL workspace and Accept or Reject it. The saved query is NOT changed while pending. Use this after data_studio_sql_reference OR data_studio_result_reference when the user asks you to fix or modify the SQL. Pass the full replacement SQL (not a fragment), never only the selected lines unless that is the intended whole query.',
      {
        type: 'object', additionalProperties: false,
        properties: {
          referenceId: { type: 'string', description: 'Inline SQL reference id or query-result reference id from the user message.' },
          queryId: { type: 'string', description: 'Saved query id. Optional when referenceId is provided.' },
          proposedSql: { type: 'string', description: 'The complete new SQL for the saved query, without Markdown fences.' },
          summary: { type: 'string', description: 'Short user-facing explanation of what changed and why.' },
        },
        required: ['proposedSql'],
      },
    ),
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const sessionId = requireAgent(exec)
      const { doc } = service.docFor(sessionId, false)
      const state = doc.state || {}
      const requestedReferenceId = String(args?.referenceId || '').trim()
      const reference = requestedReferenceId ? findSqlReference(state, requestedReferenceId) : null
      const resultReference = requestedReferenceId && !reference ? findResultReference(state, requestedReferenceId) : null
      if (requestedReferenceId && !reference && !resultReference) throw new StudioError(`SQL or query-result reference not found: ${requestedReferenceId}`, { kind: 'not_found' })
      const queryId = String(args?.queryId || reference?.queryId || resultReference?.queryId || '').trim()
      if (!queryId) throw new StudioError('Provide referenceId or queryId to propose a SQL edit.', { kind: 'validation' })
      const current = (state.queries || []).find((item) => item.id === queryId)
      if (!current) throw new StudioError(`query asset not found: ${queryId}`, { kind: 'not_found' })
      const proposedSql = cleanProposedSql(args?.proposedSql)
      if (!proposedSql) throw new StudioError('proposedSql must be a non-empty complete SQL statement.', { kind: 'validation' })
      if (proposedSql === String(current.sql || '').trim()) throw new StudioError('The proposed SQL is identical to the current saved query, so there is nothing to review.', { kind: 'validation' })
      const source = (state.sources || []).find((item) => item.id === current.sourceId)
      try {
        validateSourceSql(proposedSql, { dialect: source?.kind || 'sqlite', allowWrite: isSourceWritable(source) })
      } catch (error) {
        throw new StudioError(`The proposed SQL is not valid for this source: ${String(error?.message ?? error)}`, { kind: 'validation' })
      }
      let proposal = null
      await service.mutate(sessionId, {}, (draft) => {
        const query = (draft.queries || []).find((item) => item.id === queryId)
        if (!query) throw new StudioError(`query asset not found: ${queryId}`, { kind: 'not_found' })
        if (proposedSql === String(query.sql || '').trim()) throw new StudioError('The query already matches this proposal.', { kind: 'validation' })
        proposal = {
          id: `sqlproposal_${randomUUID().slice(0, 10)}`,
          queryId,
          sourceId: query.sourceId || '',
          referenceId: reference?.id || resultReference?.id || '',
          summary: String(args?.summary || '').trim().slice(0, 1600) || 'Suggested SQL update',
          baseSql: String(query.sql ?? ''),
          proposedSql,
          createdAt: nowIso(),
          status: 'pending',
        }
        draft.queryProposals = [...(Array.isArray(draft.queryProposals) ? draft.queryProposals : []).filter((item) => item.queryId !== queryId), proposal]
        draft.settings = { ...(draft.settings || {}), activeTab: 'sql', activeQueryId: queryId, activeSourceId: query.sourceId || draft.settings?.activeSourceId }
      })
      return {
        ok: true,
        pending: true,
        proposal,
        message: 'Proposal saved for review. The query is NOT changed yet. The user can Accept or Reject it in the red/green diff panel in Data Studio → SQL.',
      }
    },
  })

  register({
    ...toolBase(
      'data_studio_result_reference',
      'Load the full context behind a Data Studio query-result reference. When a user message contains a marker like [Data Studio query result reference: resref_xxx], call this first. Returns the captured result snapshot: columns, column stats, a row page (use offset/limit to page through), row counts, truncation, elapsed time and executed SQL, plus the whole current saved query, its original SQL snapshot, history, the complete source schema (tables/columns), pending SQL proposals and next-step guidance. Use it both to answer questions about the result and to prepare SQL changes with data_studio_sql_propose_edit.',
      {
        type: 'object', additionalProperties: false,
        properties: {
          referenceId: { type: 'string', description: 'Id from [Data Studio query result reference: <id>]. If omitted, the most recent result reference in this conversation is used.' },
          offset: { type: 'integer', description: 'Zero-based row offset into the captured result snapshot. Default 0.', minimum: 0 },
          limit: { type: 'integer', description: 'Rows to return, 1-200. Default 50. Call again with another offset to read more.' },
        },
      },
    ),
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const sessionId = requireAgent(exec)
      const { doc, demo } = service.docFor(sessionId, false)
      const state = doc.state || {}
      const requestedId = String(args?.referenceId || '').trim()
      const reference = findResultReference(state, requestedId)
      if (!reference) {
        throw new StudioError(requestedId ? `query-result reference not found: ${requestedId}` : 'No Data Studio query-result reference is available in this conversation yet. Run a query in Data Studio, then right-click the result area and choose "Quote query result for DSH Agent".', { kind: 'not_found' })
      }
      const query = (state.queries || []).find((item) => item.id === reference.queryId) || null
      const source = (state.sources || []).find((item) => item.id === (query?.sourceId || reference.sourceId)) || null
      const rows = Array.isArray(reference.rows) ? reference.rows : []
      const columns = Array.isArray(reference.columns) ? reference.columns : []
      const columnTypes = Array.isArray(reference.columnTypes) ? reference.columnTypes : []
      const offsetNumber = Number(args?.offset)
      const limitNumber = Number(args?.limit)
      const offset = Math.max(0, Math.floor(Number.isFinite(offsetNumber) ? offsetNumber : 0))
      const limit = Math.max(1, Math.min(200, Math.floor(Number.isFinite(limitNumber) ? limitNumber : 50)))
      const pageRows = rows.slice(offset, offset + limit)
      const tables = (source?.tables || []).slice(0, 120).map((table) => ({
        name: table.name,
        schema: table.schema || '',
        type: table.type || 'table',
        rowCount: table.rowCount ?? null,
        columns: (table.columns || []).slice(0, 160).map((column) => ({
          name: column.name,
          type: column.type || '',
          nullable: column.nullable !== false,
          pk: column.pk === true,
          fk: column.fk === true,
        })),
      }))
      const pendingProposals = (Array.isArray(state.queryProposals) ? state.queryProposals : [])
        .filter((proposal) => proposal.queryId === reference.queryId)
        .map((proposal) => ({ id: proposal.id, queryId: proposal.queryId, referenceId: proposal.referenceId || '', summary: proposal.summary || '', proposedSql: proposal.proposedSql || '', createdAt: proposal.createdAt || '' }))
      return {
        reference: {
          id: reference.id,
          queryId: reference.queryId,
          sourceId: reference.sourceId || '',
          queryName: reference.queryName || '',
          sourceName: reference.sourceName || '',
          executedSql: reference.sql || '',
          createdAt: reference.createdAt || '',
          elapsedMs: reference.elapsedMs ?? null,
          rowCount: Number(reference.rowCount ?? rows.length),
          returnedRows: rows.length,
          truncated: reference.truncated === true,
        },
        snapshot: {
          offset, limit,
          hasMore: offset + pageRows.length < rows.length,
          columns, columnTypes,
          columnStats: summarizeResultColumns(reference),
          rows: pageRows,
        },
        currentQuery: query ? {
          id: query.id,
          name: query.name || '',
          sourceId: query.sourceId || '',
          sql: query.sql || '',
          updatedAt: query.updatedAt || '',
          lastRun: query.lastRun || null,
          recentHistory: (query.history || []).slice(-3).map((entry) => ({ sql: entry.sql || '', rows: entry.rows ?? null, error: entry.error || '', at: entry.at || '' })),
        } : null,
        changedSinceReference: query ? String(query.sql || '') !== String(reference.sql || '') : null,
        source: source ? {
          id: source.id,
          name: source.name || '',
          kind: source.kind || '',
          dialect: source.dialect || source.kind || '',
          tableCount: source.tableCount ?? (source.tables || []).length,
          tables,
          tablesTruncated: (source.tables || []).length > tables.length,
        } : null,
        pendingProposals,
        demo: demo === true,
        guidance: [
          'Answer using snapshot.rows/page data, snapshot.columnStats, reference.executedSql and metadata, currentQuery.sql and the complete source schema. The captured rows are the exact result snapshot shown in Data Studio.',
          'Only the requested row page is returned. Use another offset/limit call when more rows are needed; check reference.returnedRows and reference.truncated before claiming the snapshot is complete.',
          'If the user asks you to modify the query, call data_studio_sql_propose_edit with this referenceId (or queryId), the complete proposedSql and a short summary. Explain the reasoning against the whole SQL, not only the rows.',
          'The proposal is pending review only. Do not call data_studio_assets update to overwrite the query SQL directly and do not say the query was changed until the user accepts the diff in Data Studio.',
          'If the user wants fresh results or rows outside the captured snapshot, call data_studio_query for the saved queryId.',
        ],
      }
    },
  })

  register({
    ...toolBase(
      'data_studio_cell_reference',
      'Load the full context behind a Data Studio cell reference. When a message contains a marker like [Data Studio cell reference: cellref_xxx], call this first. Returns the source, table and selected column/value, the complete captured row snapshot, row identity (primary key, unique column, or an unsafe all-column fallback), write readiness, the full source schema, related saved queries and guidance for answering questions or creating a SELECT/UPDATE query. It never executes a write.',
      {
        type: 'object', additionalProperties: false,
        properties: {
          referenceId: { type: 'string', description: 'Id from [Data Studio cell reference: <id>]. If omitted, the most recent cell reference in this conversation is used.' },
        },
      },
    ),
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const sessionId = requireAgent(exec)
      const { doc, demo } = service.docFor(sessionId, false)
      const state = doc.state || {}
      const requestedId = String(args?.referenceId || '').trim()
      const reference = findCellReference(state, requestedId)
      if (!reference) {
        throw new StudioError(requestedId ? `cell reference not found: ${requestedId}` : 'No Data Studio cell reference is available in this conversation yet. Right-click a data cell and choose "Reference cell to DSH".', { kind: 'not_found' })
      }
      const source = (state.sources || []).find((item) => item.id === reference.sourceId) || null
      const sourceTables = source?.tables || []
      const table = sourceTables.find((item) => item.name === reference.tableName && String(item.schema || '') === String(reference.tableSchema || ''))
        || sourceTables.filter((item) => item.name === reference.tableName)[0]
        || null
      const columns = Array.isArray(reference.columns) ? reference.columns.map(String) : []
      const values = Array.isArray(reference.rowValues) ? reference.rowValues : []
      const columnTypes = Array.isArray(reference.columnTypes) ? reference.columnTypes : []
      const rowObject = Object.fromEntries(columns.map((name, index) => [name, values[index] ?? null]))
      const identity = Array.isArray(reference.identity?.columns) ? reference.identity : buildCellIdentity(columns, values, table?.columns || [])
      const writable = isSourceWritable(source)
      const accessMode = source?.accessMode || reference.accessMode || 'readonly'
      const tables = sourceTables.slice(0, 120).map((item) => ({
        name: item.name,
        schema: item.schema || '',
        type: item.type || 'table',
        rowCount: item.rowCount ?? null,
        columns: (item.columns || []).slice(0, 160).map((column) => ({
          name: column.name,
          type: column.type || '',
          nullable: column.nullable !== false,
          pk: column.pk === true,
          unique: column.unique === true,
          fk: column.fk === true,
        })),
      }))
      const relatedQueries = (state.queries || [])
        .filter((query) => query.sourceId === reference.sourceId)
        .slice(-12)
        .map((query) => ({ id: query.id, name: query.name || '', sql: String(query.sql || '').slice(0, 8000), updatedAt: query.updatedAt || '' }))
      return {
        reference: {
          id: reference.id,
          createdAt: reference.createdAt || '',
          value: reference.value ?? null,
          valueType: typeof reference.value,
          column: { name: reference.columnName, type: reference.columnType || columnTypes[columns.indexOf(reference.columnName)] || '', index: columns.indexOf(reference.columnName) },
          table: { name: reference.tableName || '', schema: reference.tableSchema || '', type: table?.type || reference.tableType || 'table', qualifiedName: reference.qualifiedTable || reference.tableName || '' },
          sourceId: reference.sourceId || '',
          sourceName: source?.name || reference.sourceName || '',
          rowNumber: reference.rowNumber ?? null,
          page: reference.page ?? 0,
          rowIndex: reference.rowIndex ?? 0,
        },
        row: { columns, types: columnTypes, values, object: rowObject },
        identity,
        writeReadiness: {
          writable, accessMode, sourceKind: source?.kind || reference.sourceKind || '',
          tableType: table?.type || reference.tableType || 'table', tableExists: Boolean(table),
          message: writable
            ? 'The source is marked writable in Data Studio. SQL still requires explicit write permission at execution time and the user must review and run the statement.'
            : 'The source is read-only in Data Studio. You can prepare a saved query draft, but the user must explicitly switch the source to "Can modify data" (and the real database account must permit writes) before an UPDATE can run.',
        },
        source: source ? {
          id: source.id, name: source.name || '', kind: source.kind || '', dialect: source.dialect || source.kind || '',
          accessMode, writable, tableCount: source.tableCount ?? sourceTables.length, tables, tablesTruncated: sourceTables.length > tables.length,
        } : null,
        table: table ? {
          name: table.name, schema: table.schema || '', type: table.type || 'table', estimatedRows: table.rowCount ?? null,
          primaryKey: (table.columns || []).filter((column) => column.pk === true).map((column) => column.name),
          uniqueColumns: (table.columns || []).filter((column) => column.unique === true).map((column) => column.name),
        } : null,
        relatedQueries,
        demo: demo === true,
        guidance: [
          'Use reference.value, row.object/row.values, identity and the full source schema to answer questions about this cell. rowNumber is only the current page position and is NOT a SQL WHERE key.',
          'To create a new saved UPDATE query, use data_studio_assets with action=create, kind=query, a clear name, sourceId and sql. To adjust an existing saved query, use data_studio_sql_propose_edit. Agent tools never execute writes: do not claim a row changed; tell the user to review and run the query in SQL.',
          'For identity.strategy primary_key or unique, filter by identity.columns/values only. For all_columns the data has no declared key: do not present the UPDATE as guaranteed one-row. Give a SELECT COUNT(*) check using all captured values (IS NULL or equality), explain the ambiguity, and ask for a stable key before recommending execution. Never use rowNumber, page, filters or ORDER BY as row identity.',
          'If writeReadiness.writable is false (including all demo sources), say clearly that only a draft can be created and the user must switch the source to "Can modify data" before running. Do not build an UPDATE for a view unless the source dialect explicitly allows it.',
          'If the user only asks a question about the cell, answer read-only. Create or propose SQL only when asked.',
        ],
      }
    },
  })

  register({
    ...toolBase(
      'data_studio_element_reference',
      'Load the full context behind a generic Data Studio element reference. When a user message contains a marker like [Data Studio element reference: elref_xxx], call this first. Returns the referenced element kind/tab/action/title and captured context, the freshest matching asset when the element is a query/pivot/chart/dashboard/widget/analysis/automation/source, active workspace context, compact asset inventory, and guidance for either answering or automating the action (buttons such as New Query, New Pivot, Add Knowledge). It only reads context; it never performs the action or a write.',
      {
        type: 'object', additionalProperties: false,
        properties: {
          referenceId: { type: 'string', description: 'Id from [Data Studio element reference: <id>]. If omitted, the most recent element reference in this conversation is used.' },
        },
      },
    ),
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const sessionId = requireAgent(exec)
      const { doc, demo } = service.docFor(sessionId, false)
      const state = doc.state || {}
      const requestedId = String(args?.referenceId || '').trim()
      const reference = findElementReference(state, requestedId)
      if (!reference) {
        throw new StudioError(requestedId ? `element reference not found: ${requestedId}` : 'No Data Studio element reference is available in this conversation yet. Right-click a Data Studio element or use an action menu to insert one.', { kind: 'not_found' })
      }
      const settings = state.settings || {}
      const findById = (items, id) => (Array.isArray(items) ? items.find((item) => item && item.id === id) || null : null)
      const safeSource = (source) => source ? {
        id: source.id, name: source.name || '', kind: source.kind || '', dialect: source.dialect || source.kind || '',
        accessMode: source.accessMode || 'readonly', writable: isSourceWritable(source), tableCount: source.tableCount ?? (source.tables || []).length,
      } : null
      const activeQuery = findById(state.queries, settings.activeQueryId)
      const activePivot = findById(state.pivots, settings.activePivotId)
      const activeChart = findById(state.charts, settings.activeChartId)
      const activeDashboard = findById(state.dashboards, settings.activeDashboardId)
      const activeAnalysis = findById(state.analyses, settings.activeAnalysisId)
      const activeAutomation = findById(state.automations, settings.activeAutomationId)
      const activeSource = findById(state.sources, settings.activeSourceId) || state.sources?.[0] || null
      const context = reference.context && typeof reference.context === 'object' ? reference.context : {}
      let currentAsset = null
      let related = null
      if (reference.kind === 'query') currentAsset = findById(state.queries, reference.assetId)
      else if (reference.kind === 'pivot') currentAsset = findById(state.pivots, reference.assetId)
      else if (reference.kind === 'chart') currentAsset = findById(state.charts, reference.assetId)
      else if (reference.kind === 'dashboard') currentAsset = findById(state.dashboards, reference.assetId)
      else if (reference.kind === 'analysis') currentAsset = findById(state.analyses, reference.assetId)
      else if (reference.kind === 'automation') currentAsset = findById(state.automations, reference.assetId)
      else if (reference.kind === 'template') currentAsset = findById(state.analysesTemplates, reference.assetId)
      else if (reference.kind === 'source') currentAsset = safeSource(findById(state.sources, reference.assetId))
      else if (reference.kind === 'dashboard_widget') {
        for (const dashboard of state.dashboards || []) {
          const widget = (dashboard.widgets || []).find((item) => item.id === reference.assetId)
          if (widget) { currentAsset = { widget, dashboard: { id: dashboard.id, name: dashboard.name || '', canvas: dashboard.canvas || null } }; break }
        }
      } else if (reference.kind === 'automation_step') {
        if (activeAutomation) {
          const stepIndex = Number(context?.element?.id ?? reference.assetId)
          const step = Number.isInteger(stepIndex) ? (activeAutomation.steps || [])[stepIndex] || null : null
          currentAsset = { automationId: activeAutomation.id, automationName: activeAutomation.name || '', enabled: activeAutomation.enabled === true, trigger: activeAutomation.trigger || null, stepCount: (activeAutomation.steps || []).length, stepIndex: Number.isInteger(stepIndex) ? stepIndex : null, step }
        }
      } else if (reference.kind === 'tab') {
        related = { tabId: reference.assetId || reference.tab || '', tabLabel: reference.title || '' }
      } else if (reference.kind === 'report_section') {
        const sections = activeAnalysis?.sections || []
        const section = sections.find((item) => item.id === reference.assetId) || sections[Number(reference.assetId)]
        related = { section: section || null, analysisId: activeAnalysis?.id || '' }
      } else if (reference.kind === 'citation') {
        const citations = activeAnalysis?.citations || []
        related = { citation: citations.find((item) => String(item.chunkId || item.id || item.number) === String(reference.assetId)) || null, analysisId: activeAnalysis?.id || '' }
      } else if (reference.kind === 'knowledge_document') {
        related = { knowledgeDocumentId: reference.assetId || '', nextTool: 'data_studio_knowledge_get', args: { documentId: reference.assetId || '' } }
      } else if (reference.kind === 'knowledge_chunk') {
        related = { chunkId: reference.assetId || '', nextTool: 'data_studio_knowledge_get', args: { chunkId: reference.assetId || '' } }
      }
      const activeContext = {
        activeTab: settings.activeTab || 'data',
        activeSource: safeSource(activeSource),
        activeQuery: activeQuery ? { id: activeQuery.id, name: activeQuery.name || '', sourceId: activeQuery.sourceId || '', sql: activeQuery.sql || '', updatedAt: activeQuery.updatedAt || '', lastRun: activeQuery.lastRun || null } : null,
        activePivot: activePivot ? { id: activePivot.id, name: activePivot.name || '', queryId: activePivot.queryId || '', rows: activePivot.rows || [], columns: activePivot.columns || [], values: activePivot.values || [], filters: activePivot.filters || [] } : null,
        activeChart: activeChart ? { id: activeChart.id, name: activeChart.name || '', type: activeChart.type || '', queryId: activeChart.queryId || '', pivotId: activeChart.pivotId || '' } : null,
        activeDashboard: activeDashboard ? { id: activeDashboard.id, name: activeDashboard.name || '', widgetCount: (activeDashboard.widgets || []).length, widgets: (activeDashboard.widgets || []).map((item) => ({ id: item.id, type: item.type, title: item.title || '', refId: item.refId || '' })) } : null,
        activeAnalysis: activeAnalysis ? { id: activeAnalysis.id, name: activeAnalysis.name || '', queryId: activeAnalysis.queryId || '', goal: activeAnalysis.goal || '', sections: (activeAnalysis.sections || []).map((item) => ({ id: item.id || '', title: item.title || '' })) } : null,
        activeAutomation: activeAutomation ? { id: activeAutomation.id, name: activeAutomation.name || '', enabled: activeAutomation.enabled === true, trigger: activeAutomation.trigger || null, stepCount: (activeAutomation.steps || []).length, lastRun: activeAutomation.lastRun || null } : null,
      }
      const workspace = {
        settings: { ...settings },
        counts: {
          sources: (state.sources || []).length, queries: (state.queries || []).length, pivots: (state.pivots || []).length,
          charts: (state.charts || []).length, dashboards: (state.dashboards || []).length, analyses: (state.analyses || []).length,
          automations: (state.automations || []).length,
        },
        sources: (state.sources || []).map(safeSource),
        queries: (state.queries || []).map((item) => ({ id: item.id, name: item.name || '', sourceId: item.sourceId || '', updatedAt: item.updatedAt || '' })),
        pivots: (state.pivots || []).map((item) => ({ id: item.id, name: item.name || '', queryId: item.queryId || '' })),
        charts: (state.charts || []).map((item) => ({ id: item.id, name: item.name || '', type: item.type || '', queryId: item.queryId || '', pivotId: item.pivotId || '' })),
        dashboards: (state.dashboards || []).map((item) => ({ id: item.id, name: item.name || '', widgetCount: (item.widgets || []).length })),
        analyses: (state.analyses || []).map((item) => ({ id: item.id, name: item.name || '', queryId: item.queryId || '', sectionCount: (item.sections || []).length })),
        automations: (state.automations || []).map((item) => ({ id: item.id, name: item.name || '', enabled: item.enabled === true, trigger: item.trigger || null, stepCount: (item.steps || []).length, lastRun: item.lastRun || null })),
      }
      return {
        reference: { id: reference.id, kind: reference.kind, tab: reference.tab, assetId: reference.assetId || '', action: reference.action || '', title: reference.title || '', summary: reference.summary || '', instruction: reference.instruction || '', createdAt: reference.createdAt || '' },
        context,
        currentAsset,
        related,
        activeContext,
        workspace,
        demo: demo === true,
        guidance: [
          'Use reference, context, currentAsset, related and activeContext to understand what the user right-clicked. If reference.instruction is present, treat it as the user’s requested follow-up for this element. For ordinary create/update tasks requested through the menu, use the data_studio_* tools and verify the result with data_studio_open.',
          'You may directly create or update ordinary assets (queries, pivots, charts, dashboards, analyses) when the user sent the request. Before deleting, overwriting, bulk-changing, writing data, enabling/running an automation, or disclosing connections, explain the impact and wait for explicit confirmation. Never claim an action succeeded unless a tool result confirms it.',
          'For reference.kind=action without currentAsset, consult the workspace inventory and the button title/action id to interpret the intent. For example actionId=newQuery means design and create a saved query for the current source; addSource means guide or import a local workspace source; newPivot/newChart/newDashboard/newAnalysis mean design and create via data_studio_assets; addKnowledge/searchKnowledge use the knowledge tools; newAutomation/runAutomation must not enable or run anything without confirmation.',
          'For table_cell context, use context.table headers/rowTexts and activeContext to infer the dataset; it is a snapshot of the on-screen cell, not a guaranteed stable row identity. Use data_studio_query/data_studio_sources for richer data. For knowledge_document/knowledge_chunk use related.nextTool args to load full knowledge content.',
        ],
      }
    },
  })
}
