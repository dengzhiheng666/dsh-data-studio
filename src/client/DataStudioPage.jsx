import { useEffect, useMemo, useRef, useState } from 'react'
import css from './styles.css'
import { StudioContext, basename, uid, nowIso } from './studio-context.js'
import { Button, Icon, Select, Spinner, ToastHost, downloadText, useToast } from './ui.jsx'
import { translate } from './i18n.js'
import { buildCellIdentity } from '../shared/cell-reference.js'
import { isSourceWritable } from '../shared/access.js'
import ContextMenu from './ContextMenu.jsx'
import SqlView from './views/SqlView.jsx'
import DataView from './views/DataView.jsx'
import PivotView from './views/PivotView.jsx'
import ChartView from './views/ChartView.jsx'
import DashboardView from './views/DashboardView.jsx'
import AnalysisView from './views/AnalysisView.jsx'
import AutomationView from './views/AutomationView.jsx'
import KnowledgeView from './views/KnowledgeView.jsx'
import GuidedTour from './GuidedTour.jsx'
import { TOUR_STEPS, setTourAutoDisabled, tourAutoDisabled } from './tour-steps.js'

const CHANNEL = '/dsh-data-studio'
const TABS = [
  { id: 'data', icon: 'table' },
  { id: 'sql', icon: 'sql' },
  { id: 'pivot', icon: 'pivot' },
  { id: 'chart', icon: 'chart' },
  { id: 'dashboard', icon: 'dashboard' },
  { id: 'analysis', icon: 'analysis' },
  { id: 'knowledge', icon: 'knowledge' },
  { id: 'automation', icon: 'automation' },
]

// An empty workspace gets the tour automatically once per DSH page load,
// unless the user opted out. Manual replay is always available from the header.
let autoTourAttemptedThisPage = false

const ACTION_AUTOMATION_PROMPTS = {
  addSource: {
    zh: '请用 DSH 帮我添加一个数据源。先读取当前工作区上下文，说明需要哪些连接信息；如果是我工作区中的本地文件，请用 data_studio_sources 的 scan/add_local 导入并验证。',
    en: 'Use DSH to help me add a data source. Read the current workspace context first and tell me what connection details are needed. If this is a local workspace file, use data_studio_sources scan/add_local to import and verify it.',
  },
  newQuery: {
    zh: '请用 DSH 基于当前数据源和工作区上下文，新建一条实用、可读的 SQL 查询。先用 data_studio_status 和 data_studio_sources 了解数据，确认只读结果后通过 data_studio_assets 创建 kind=query 的已保存查询，并用 data_studio_open 展示。',
    en: 'Use DSH to create a useful, readable SQL query from the current source and workspace context. Inspect data with data_studio_status and data_studio_sources, verify it read-only, create a saved query via data_studio_assets kind=query, and show it with data_studio_open.',
  },
  newPivot: {
    zh: '请用 DSH 基于当前数据源与查询上下文，设计并新建一个透视表（data_studio_assets kind=pivot），选择合理的行、列和数值字段，完成后展示。',
    en: 'Use DSH to design and create a pivot from the current source/query context via data_studio_assets kind=pivot, choosing sensible row, column and value fields, then show it.',
  },
  newChart: {
    zh: '请用 DSH 基于当前数据上下文，设计并新建一张最能说明关键信息的图表（data_studio_assets kind=chart），完成后展示。',
    en: 'Use DSH to choose a chart that best communicates the current data and create it via data_studio_assets kind=chart, then show it.',
  },
  newDashboard: {
    zh: '请用 DSH 基于当前工作区已有查询、透视表和图表，新建一个结构清晰的仪表板（data_studio_assets kind=dashboard），完成后展示。',
    en: 'Use DSH to create a clear dashboard from the workspace queries, pivots and charts via data_studio_assets kind=dashboard, then show it.',
  },
  newAnalysis: {
    zh: '请用 DSH 基于当前工作区数据，设计并新建一份分析报告（data_studio_assets kind=analysis），给出关键发现、证据与可执行建议，完成后展示。',
    en: 'Use DSH to draft and create an analysis report via data_studio_assets kind=analysis, with key findings, evidence and actionable recommendations, then show it.',
  },
  addWidget: {
    zh: '请用 DSH 为当前仪表板新增一个合适的控件（KPI、图表、透视表或文本），读取当前仪表板与可用资产后直接更新仪表板并展示结果。',
    en: 'Use DSH to add a fitting widget (KPI, chart, pivot or text) to the current dashboard. Read the dashboard and available assets, update it and show the result.',
  },
  addKnowledge: {
    zh: '请用 DSH 帮我添加知识文档。先读取当前知识库上下文并向我确认来源或内容，再使用 data_studio_knowledge_add 添加；完成后列出文档和片段数。',
    en: 'Use DSH to help me add knowledge. Read the current knowledge context, confirm the source or content with me, then use data_studio_knowledge_add and report the document/chunk count.',
  },
  searchKnowledge: {
    zh: '请用 DSH 按当前问题检索知识库（data_studio_knowledge_search），核对命中内容并给出带引用的摘要。',
    en: 'Use DSH to search this knowledge base for the current question with data_studio_knowledge_search, verify hits and answer with citations.',
  },
  newAutomation: {
    zh: '请用 DSH 根据当前工作区设计一条自动化运行手册，并通过 data_studio_assets 创建 kind=automation 的未启用草稿。先说明触发器、每个步骤和风险，完成创建后展示，但不要自动启用或运行。',
    en: 'Use DSH to design an automation runbook for this workspace and create an unpublished automation via data_studio_assets kind=automation. Explain the trigger, steps and risks first. Do not enable or run it automatically.',
  },
  runAutomation: {
    zh: '请用 DSH 检查当前自动化的触发器、步骤、目标资产和上次运行记录，说明预计影响和风险；在我明确确认前不要启用或运行它。',
    en: 'Use DSH to inspect this automation’s trigger, steps, targets and recent runs, and explain expected effects and risks. Do not enable or run it until I explicitly confirm.',
  },
}

function automationPromptFor(action, title, isZh) {
  const preset = ACTION_AUTOMATION_PROMPTS[action]
  if (preset) return isZh ? preset.zh : preset.en
  return isZh
    ? `请基于这个 Data Studio 引用的上下文，用 DSH 帮我完成“${title || '该操作'}”。先读取完整上下文；普通的创建或修改可直接完成并展示结果，删除、覆盖、批量变更、写数据、启用或运行自动化前必须先说明并等待我确认。`
    : `Using this Data Studio reference context, use DSH to help me with “${title || 'this action'}”. Read the full context first. You may complete ordinary create/update work and show the result; pause and ask me before deleting, overwriting, bulk changes, writing data, or enabling/running an automation.`
}

function normalizeLoadedState(state) {
  const s = state && typeof state === 'object' ? state : {}
  const settings = { ...(s.settings || {}) }
  if (!TABS.some((tab) => tab.id === settings.activeTab)) settings.activeTab = 'data'
  return { ...s, settings, sources: s.sources || [], queries: s.queries || [], pivots: s.pivots || [], charts: s.charts || [], dashboards: s.dashboards || [], analyses: s.analyses || [], automations: s.automations || [], analysesTemplates: s.analysesTemplates || [] }
}

export default function DataStudioPage({ sessionId, ctx, t, globalWorkspace = null, surface = 'conversation' }) {
  const { toasts, push: pushToast, dismiss: dismissToast } = useToast()
  const [phase, setPhase] = useState('loading')
  const [loadError, setLoadError] = useState('')
  const [doc, setDoc] = useState(null)
  const [revision, setRevision] = useState(0)
  const [savedAt, setSavedAt] = useState(null)
  const [root, setRoot] = useState('')
  const [demo, setDemo] = useState(false)
  const [warning, setWarning] = useState('')
  const [saveStatus, setSaveStatus] = useState('saved')
  const [saveError, setSaveError] = useState('')
  const [remoteNotice, setRemoteNotice] = useState(false)
  const [aiSent, setAiSent] = useState(false)
  const [agentPending, setAgentPending] = useState(false)
  const [agentHintOpen, setAgentHintOpen] = useState(true)
  const [results, setResults] = useState(() => new Map())
  const [elementMenu, setElementMenu] = useState(null)
  const [tourOpen, setTourOpen] = useState(false)
  const [dataSubtab, setDataSubtab] = useState('browse')
  const [, setLocaleTick] = useState(0)
  const docRef = useRef(null)
  const revRef = useRef(0)
  const demoRef = useRef(false)
  const dirtyRef = useRef(false)
  const savingRef = useRef(false)
  const saveTimerRef = useRef(null)
  const saveChainRef = useRef(Promise.resolve())
  const aliveRef = useRef(true)
  const saveRef = useRef(null)
  const elementContextHandlerRef = useRef(null)
  const tourOpenRef = useRef(false)
  const tourStartingRef = useRef(false)
  const tourRestoreRef = useRef(null)
  const tourStartRef = useRef(null)
  const pendingViewOpsRef = useRef(0)

  const lang = String(ctx.locale?.getSnapshot?.().active || 'en')
  const isZh = lang.toLowerCase().startsWith('zh')
  const tr = (key, vars) => translate(lang, key, vars)

  useEffect(() => {
    aliveRef.current = true
    if (!ctx.locale?.subscribe) return () => { aliveRef.current = false }
    const off = ctx.locale.subscribe(() => setLocaleTick((x) => x + 1))
    return () => { aliveRef.current = false; if (typeof off === 'function') off() }
  }, [ctx])

  async function rpcCall(endpoint, payload, signal) {
    const connection = ctx.get('connection')
    if (!connection?.rpc?.call) throw new Error('DSH connection RPC is unavailable')
    return await connection.rpc.call(CHANNEL, endpoint, payload, signal)
  }

  async function invoke(operation, args = {}, signal) {
    const changesRevision = operation === 'query.run' || operation === 'automation.run' || operation === 'snapshot.save'
    if (changesRevision) pendingViewOpsRef.current += 1
    try {
      if ((operation === 'query.run' || operation === 'automation.run') && dirtyRef.current) {
        await flushSave()
      }
      const result = await rpcCall('invoke', { sessionId, operation, args }, signal)
      if (result?.ok !== true) {
        const error = new Error(result?.error?.message ?? `Data Studio ${operation} failed`)
        error.code = result?.error?.code
        throw error
      }
      const value = result.value
      // Query history and automation runs are committed by the Host under the
      // same document. Pull the fresh revision before allowing more edits so a
      // quick edit after running SQL cannot race a stale baseRevision.
      if (changesRevision && !dirtyRef.current) {
        try {
          const fresh = await rpcCall('bootstrap', { sessionId })
          if (fresh?.ok === true) applySnapshot(fresh.value, { keepResults: true })
        } catch { /* the polling loop retries a lost sync */ }
      }
      return value
    } finally {
      if (changesRevision) pendingViewOpsRef.current = Math.max(0, pendingViewOpsRef.current - 1)
    }
  }

  function applySnapshot(snap, options = {}) {
    const next = normalizeLoadedState(snap.state)
    docRef.current = next
    revRef.current = snap.revision
    demoRef.current = snap.demo === true
    dirtyRef.current = false
    savingRef.current = false
    setDoc(next)
    setRevision(snap.revision)
    setSavedAt(snap.savedAt ?? null)
    setRoot(snap.root || '')
    setDemo(snap.demo === true)
    setWarning(snap.warning || '')
    setSaveStatus(snap.demo ? 'demo' : 'saved')
    setSaveError('')
    setRemoteNotice(false)
    if (!options.keepResults) setResults(new Map())
    setPhase('ready')
  }

  async function loadInitial() {
    aliveRef.current = true
    setPhase('loading'); setLoadError('')
    try {
      const result = await rpcCall('bootstrap', { sessionId })
      if (result?.ok !== true) throw new Error(result?.error?.message ?? 'Could not load Data Studio')
      if (!aliveRef.current) return
      applySnapshot(result.value)
    } catch (error) {
      if (!aliveRef.current) return
      setLoadError(String(error?.message ?? error))
      setPhase('error')
    }
  }

  useEffect(() => {
    loadInitial()
    return () => {
      aliveRef.current = false
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    }
    // Load once per session. The session view remounts for a different session.
  }, [sessionId])

  // Leaving the view inside the debounce window must not lose the last edits.
  // pagehide covers tab/desktop close; unmount covers switching conversation
  // views. The Host save is idempotent and serialized by baseRevision.
  useEffect(() => {
    const flushOnLeave = () => {
      if (!dirtyRef.current || !docRef.current) return
      const connection = ctx.get('connection')
      if (!connection?.rpc?.call) return
      if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null }
      try {
        const pending = connection.rpc.call(CHANNEL, 'invoke', { sessionId, operation: 'doc.save', args: { state: docRef.current, baseRevision: revRef.current, demo: demoRef.current } })
        pending?.catch?.(() => {})
      } catch { /* best-effort persistence on teardown */ }
    }
    window.addEventListener('pagehide', flushOnLeave)
    return () => {
      window.removeEventListener('pagehide', flushOnLeave)
      flushOnLeave()
    }
  }, [sessionId, ctx])

  function scheduleSave(delay = 700) {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null
      const fn = saveRef.current
      if (fn) fn()
    }, delay)
  }

  async function flushSave() {
    if (!docRef.current) return
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null }
    // Nothing to persist: wait for any save already in flight, but do not issue
    // a redundant write. Read-only view loads and silent tour navigation call
    // flushSave() before reading; skipping no-op writes also avoids revision
    // conflicts while dashboard/analysis queries record their own run history.
    if (!dirtyRef.current) return saveChainRef.current
    const run = async () => {
      if (!aliveRef.current || !docRef.current) return
      savingRef.current = true
      dirtyRef.current = false
      setSaveStatus('saving'); setSaveError('')
      try {
        const state = docRef.current
        const base = revRef.current
        const saved = await invoke('doc.save', { state, baseRevision: base, demo: demoRef.current })
        revRef.current = saved.revision
        setRevision(saved.revision)
        setSavedAt(saved.savedAt ?? null)
        setRemoteNotice(false)
        setAiSent(false)
        if (dirtyRef.current) {
          setSaveStatus('dirty')
          scheduleSave(120)
        } else {
          setSaveStatus(demoRef.current ? 'demo' : 'saved')
        }
      } catch (error) {
        dirtyRef.current = true
        setSaveStatus('error')
        setSaveError(String(error?.message ?? error))
        if (String(error?.code ?? '').endsWith('/conflict')) setRemoteNotice(true)
      } finally {
        savingRef.current = false
      }
    }
    saveChainRef.current = saveChainRef.current.then(run, run)
    return saveChainRef.current
  }
  saveRef.current = flushSave

  function update(updater, options = {}) {
    const prev = docRef.current
    if (!prev) return
    const next = typeof updater === 'function' ? updater(prev) : updater
    if (next === prev) return
    docRef.current = next
    setDoc(next)
    if (!options.silent) {
      dirtyRef.current = true
      setSaveStatus('dirty')
      scheduleSave()
    }
  }

  async function askAI(request) {
    const text = String(request || '').trim()
    if (!text) return
    const prefix = isZh
      ? '请处理这个 Data Studio 请求。请使用 data_studio_* 工具查看或更新当前会话的 Data Studio 工作区；完成后可用 data_studio_open 把结果展示在我的 Data Studio 页面。\n\n'
      : 'Handle this Data Studio request. Use the data_studio_* tools to inspect or update this conversation\'s Data Studio workspace; when useful, call data_studio_open to show the result in my Data Studio view.\n\n'
    try {
      setAgentPending(true)
      await flushSave()
      const accepted = await invoke('chat.prompt', { text: prefix + text })
      if (accepted?.accepted === false) throw new Error(isZh ? '对话没有接受这条请求，请稍后重试。' : 'The chat did not accept this request. Try again.')
      setAiSent(true)
      pushToast(isZh ? '已发送给 DSH Agent。回复会出现在对话标签中；助手对 Data Studio 的修改会自动同步。' : 'Sent to DSH Agent. The reply appears in the chat tab; Data Studio changes sync automatically.', 'success', 5200)
    } catch (error) {
      pushToast(String(error?.message ?? error), 'error', 5000)
    } finally {
      setAgentPending(false)
    }
  }

  async function referenceSqlSelection(selection) {
    const text = String(selection?.text || '').replace(/\r\n?/g, '\n')
    if (!text.trim()) {
      pushToast(tr('sqlReferenceEmpty'), 'info', 4200)
      return
    }
    try {
      const binding = ctx.sessions?.binding?.(sessionId)
      const input = binding ? ctx.conversation?.input?.for(binding.ctx) : null
      if (!input) throw new Error(tr('sqlReferenceUnavailable'))
      await flushSave()
      const current = docRef.current || {}
      const query = (current.queries || []).find((item) => item.id === current.settings?.activeQueryId)
      if (!query) throw new Error(tr('sqlReferenceFailed'))
      const source = (current.sources || []).find((item) => item.id === (query?.sourceId || current.settings?.activeSourceId))
      const from = Math.max(1, Number(selection?.fromLine) || 1)
      const to = Math.max(from, Number(selection?.toLine) || from)
      const lineLabel = from === to ? tr('sqlReferenceLine', { from }) : tr('sqlReferenceLines', { from, to })
      const detail = `${lineLabel} · ${tr('sqlReferenceChars', { count: text.length })}`
      const compact = text.replace(/\s+/g, ' ').trim()
      const body = compact.length > 160 ? `${compact.slice(0, 157).trimEnd()}…` : compact
      const title = `${source?.name || tr('studioTitle')} · ${query?.name || 'SQL'}`
      const referenceId = uid('sqlref')
      const reference = {
        id: referenceId, queryId: query.id, sourceId: query.sourceId || source?.id || '',
        queryName: query.name || '', sourceName: source?.name || '',
        selectedText: text, fromLine: from, toLine: to, querySql: String(query.sql ?? ''), createdAt: nowIso(),
      }
      const quoteText = `[Data Studio SQL reference: ${referenceId}]\n${title} · ${lineLabel}\n${text}`
      const inserted = input.insertQuote(quoteText, { label: tr('sqlReferenceLabel'), title, detail, body })
      if (!inserted) throw new Error(tr('sqlReferenceFailed'))
      update((prev) => ({
        ...prev,
        sqlReferences: [...(prev.sqlReferences || []).filter((item) => item.id !== referenceId).slice(-39), reference],
      }))
      await flushSave()
      pushToast(tr('sqlReferenceInserted'), 'success', 4600)
    } catch (error) {
      pushToast(String(error?.message ?? error), 'error', 5000)
    }
  }

  async function referenceQueryResult(payload) {
    const result = payload?.result
    if (!result || result.__error || result.mutated || !Array.isArray(result.rows)) {
      pushToast(tr('resultReferenceNoResult'), 'info', 4200)
      return
    }
    try {
      const binding = ctx.sessions?.binding?.(sessionId)
      const input = binding ? ctx.conversation?.input?.for(binding.ctx) : null
      if (!input) throw new Error(tr('sqlReferenceUnavailable'))
      await flushSave()
      const current = docRef.current || {}
      const query = (current.queries || []).find((item) => item.id === (payload.queryId || result._queryId || current.settings?.activeQueryId))
      if (!query) throw new Error(tr('resultReferenceNoQuery'))
      const source = (current.sources || []).find((item) => item.id === (result._sourceId || query.sourceId))
      const rows = JSON.parse(JSON.stringify(result.rows, (_key, value) => {
        if (typeof value === 'bigint') return Number(value)
        if (typeof value === 'number' && !Number.isFinite(value)) return null
        return value
      }))
      const columns = Array.isArray(result.columns) ? result.columns.map(String) : []
      const columnTypes = Array.isArray(result.columnTypes) ? result.columnTypes.map((value) => value == null ? '' : String(value)) : []
      const referenceId = uid('resref')
      const reference = {
        id: referenceId, queryId: query.id, sourceId: source?.id || query.sourceId || '',
        queryName: query.name || '', sourceName: source?.name || '',
        sql: String(result._ranSql ?? result.sql ?? query.sql ?? ''),
        columns, columnTypes, rows,
        rowCount: Number(result.rowCount ?? rows.length), returnedRows: rows.length,
        truncated: result.truncated === true,
        elapsedMs: Number.isFinite(Number(result.elapsedMs)) ? Number(result.elapsedMs) : null,
        createdAt: nowIso(),
      }
      const title = `${reference.sourceName || tr('studioTitle')} · ${reference.queryName || 'SQL'}`
      const detail = tr('resultReferenceDetail', { rows: rows.length, columns: columns.length })
      const compactColumns = columns.slice(0, 6).join(', ') + (columns.length > 6 ? ', …' : '')
      const quoteText = `[Data Studio query result reference: ${referenceId}]\n${title}\n${detail}\n${tr('resultReferenceColumns')}: ${columns.join(', ')}`
      const inserted = input.insertQuote(quoteText, { label: tr('resultReferenceLabel'), title, detail, body: compactColumns || '—' })
      if (!inserted) throw new Error(tr('sqlReferenceFailed'))
      update((prev) => ({
        ...prev,
        resultReferences: [...(prev.resultReferences || []).filter((item) => item.id !== referenceId).slice(-4), reference],
      }))
      await flushSave()
      pushToast(tr('resultReferenceInserted'), 'success', 4600)
    } catch (error) {
      pushToast(String(error?.message ?? error), 'error', 5000)
    }
  }

  async function referenceCell(payload) {
    try {
      const binding = ctx.sessions?.binding?.(sessionId)
      const input = binding ? ctx.conversation?.input?.for(binding.ctx) : null
      if (!input) throw new Error(tr('sqlReferenceUnavailable'))
      await flushSave()
      const current = docRef.current || {}
      const source = (current.sources || []).find((item) => item.id === payload?.sourceId)
      if (!source) throw new Error(tr('cellReferenceNoSource'))
      const columns = Array.isArray(payload?.columns) ? payload.columns.map(String) : []
      const columnName = String(payload?.columnName ?? columns[Number(payload?.columnIndex)] ?? '')
      const columnIndex = columns.indexOf(columnName)
      if (!columnName || columnIndex < 0) throw new Error(tr('cellReferenceNoCell'))
      const rowValues = JSON.parse(JSON.stringify(Array.isArray(payload?.rowValues) ? payload.rowValues : [], (_key, value) => {
        if (typeof value === 'bigint') return Number(value)
        if (typeof value === 'number' && !Number.isFinite(value)) return null
        return value
      }))
      const tableColumns = Array.isArray(payload?.tableColumns) ? payload.tableColumns : []
      const columnTypes = Array.isArray(payload?.columnTypes) ? payload.columnTypes.map((value) => value == null ? '' : String(value)) : []
      const identity = buildCellIdentity(columns, rowValues, tableColumns)
      const referenceId = uid('cellref')
      const reference = {
        id: referenceId, sourceId: source.id, sourceName: source.name || '',
        sourceKind: source.kind || '', accessMode: source.accessMode || 'readonly', writable: isSourceWritable(source),
        tableName: String(payload?.tableName || ''), tableSchema: String(payload?.tableSchema || ''),
        tableType: String(payload?.tableType || 'table'), qualifiedTable: String(payload?.qualifiedTable || payload?.tableName || ''),
        columns, columnTypes, rowValues,
        columnName, columnType: columnTypes[columnIndex] || String(payload?.columnType || ''),
        value: rowValues[columnIndex] ?? null,
        rowNumber: Math.max(1, Number(payload?.rowNumber) || 1),
        page: Math.max(0, Number(payload?.page) || 0), rowIndex: Math.max(0, Number(payload?.rowIndex) || 0),
        identity, createdAt: nowIso(),
      }
      const valueText = reference.value == null ? 'NULL' : String(reference.value)
      const compactValue = valueText.length > 90 ? `${valueText.slice(0, 87)}…` : valueText
      const identityText = identity.strategy === 'primary_key'
        ? `${identity.columns.map((name, index) => `${name} = ${identity.values[index] == null ? 'NULL' : String(identity.values[index])}`).join(', ')} (${tr('cellReferencePrimaryKey')})`
        : identity.strategy === 'unique'
          ? `${identity.columns[0]} = ${identity.values[0] == null ? 'NULL' : String(identity.values[0])} (${tr('cellReferenceUnique')})`
          : tr('cellReferenceNoKey')
      const title = `${reference.sourceName || tr('studioTitle')} · ${reference.tableName}.${reference.columnName}`
      const detail = tr('cellReferenceDetail', { row: reference.rowNumber, value: compactValue })
      const quoteText = `[Data Studio cell reference: ${referenceId}]\n${title}\n${detail}\n${tr('cellReferenceRowIdentity')}: ${identityText}`
      const inserted = input.insertQuote(quoteText, { label: tr('cellReferenceLabel'), title, detail, body: `${reference.columnName} = ${compactValue}` })
      if (!inserted) throw new Error(tr('sqlReferenceFailed'))
      update((prev) => ({
        ...prev,
        cellReferences: [...(prev.cellReferences || []).filter((item) => item.id !== referenceId).slice(-39), reference],
      }))
      await flushSave()
      pushToast(tr('cellReferenceInserted'), 'success', 5000)
    } catch (error) {
      pushToast(String(error?.message ?? error), 'error', 5000)
    }
  }

  function elementReferenceParts(payload) {
    const current = docRef.current || {}
    const referenceId = uid('elref')
    const title = String(payload?.title || tr('elementReferenceLabel')).trim().slice(0, 320)
    const summary = String(payload?.summary || '').trim().slice(0, 600)
    let context = {}
    try {
      context = JSON.parse(JSON.stringify(payload?.context || {}, (_key, value) => {
        if (typeof value === 'bigint') return Number(value)
        if (typeof value === 'number' && !Number.isFinite(value)) return null
        return value
      }))
    } catch { context = { note: 'Context could not be serialized.' } }
    const reference = {
      id: referenceId, kind: String(payload?.kind || 'element'), tab: String(payload?.tab || current.settings?.activeTab || 'data'),
      assetId: String(payload?.assetId || ''), action: String(payload?.action || ''),
      title, summary, context, instruction: String(payload?.instruction || ''), createdAt: nowIso(),
    }
    const quoteText = `[Data Studio element reference: ${referenceId}]\n${title}${summary ? `\n${summary}` : ''}`
    return { reference, quoteText }
  }

  async function insertElementReference(payload, instruction = '') {
    try {
      const binding = ctx.sessions?.binding?.(sessionId)
      const input = binding ? ctx.conversation?.input?.for(binding.ctx) : null
      if (!input) throw new Error(tr('sqlReferenceUnavailable'))
      const { reference, quoteText } = elementReferenceParts(payload)
      const inserted = input.insertQuote(quoteText, {
        label: tr('elementReferenceLabel'), title: reference.title,
        detail: reference.summary || tr('elementReferenceDetail'), body: reference.summary || reference.title,
      })
      if (!inserted) throw new Error(tr('sqlReferenceFailed'))
      let instructionApplied = false
      if (instruction) {
        try {
          const outcome = ctx.conversation?.input?.requestDraftInitialization?.(binding, { prompt: instruction, whenDraftExists: 'append' })
          instructionApplied = outcome === 'applied'
        } catch { instructionApplied = false }
      }
      if (instruction) reference.instruction = instruction
      update((prev) => ({
        ...prev,
        elementReferences: [...(prev.elementReferences || []).filter((item) => item.id !== reference.id).slice(-79), reference],
      }))
      await flushSave()
      if (instruction) pushToast(tr(instructionApplied ? 'elementAutomationInserted' : 'elementAutomationFallback'), instructionApplied ? 'success' : 'info', 5200)
      else pushToast(tr('elementReferenceInserted'), 'success', 4600)
      return true
    } catch (error) {
      pushToast(String(error?.message ?? error), 'error', 5000)
      return false
    }
  }

  async function referenceElement(payload) {
    return await insertElementReference(payload, '')
  }

  async function automateWithDsh(payload) {
    const instruction = String(payload?.instruction || automationPromptFor(payload?.action, payload?.title, isZh)).trim()
    return await insertElementReference(payload, instruction)
  }

  function annotatedPayload(element) {
    const kind = element.getAttribute('data-kds-kind') || 'element'
    const assetId = element.getAttribute('data-kds-id') || ''
    const text = String(element.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 2400)
    const title = String(element.getAttribute('data-kds-title') || element.getAttribute('aria-label') || text || tr('elementReferenceLabel')).slice(0, 200)
    const summary = String(element.getAttribute('data-kds-summary') || tr('elementReferenceDetail')).slice(0, 400)
    const tab = kind === 'tab' && assetId ? assetId : (docRef.current?.settings?.activeTab || 'data')
    return {
      kind, tab, assetId, title, summary,
      context: { element: { kind, id: assetId, title, text }, tabId: tab },
      instruction: contextInstructionFor({ kind, title }, isZh),
    }
  }

  function contextInstructionFor(payload, zh) {
    const kind = payload?.kind || ''
    const title = payload?.title || (zh ? '这个元素' : 'this element')
    if (kind === 'report_section') {
      return zh
        ? `请阅读我引用的报告章节“${title}”，结合当前分析的数据证据与知识引用，帮我改进这一节的标题、结构与正文；保持引用真实，不编造来源，并使用 data_studio_assets 更新当前 analysis 的 sections（必要时同步 citations）。`
        : `Read the referenced report section “${title}”. Improve its heading, structure and body using evidence from the current analysis and its knowledge citations. Do not invent sources or citations. Update the active analysis sections (and citations when needed) with data_studio_assets.`
    }
    if (kind === 'dashboard_widget') {
      return zh
        ? `请查看我引用的仪表板控件“${title}”，结合当前仪表板上下文，帮我优化它的内容、配置或布局；保留现有数据绑定与筛选配置，使用 data_studio_assets 更新当前 dashboard，并说明改动。`
        : `Review the referenced dashboard widget “${title}”. Optimize its content, configuration or layout using the current dashboard context, preserving existing data bindings and filters. Update the dashboard with data_studio_assets and explain the changes.`
    }
    if (kind === 'chart' || kind === 'chart_visual') {
      return zh
        ? `请审阅我引用的图表“${title}”，结合当前数据给出更清晰的图表类型、字段、坐标轴或说明建议；如适合修改，请用 data_studio_assets 更新该 chart，并用 data_studio_open 展示。`
        : `Review the referenced chart “${title}”. Suggest or apply a clearer chart type, fields, axes or annotations using the current data. If useful, update the chart with data_studio_assets and open it with data_studio_open.`
    }
    if (kind === 'table_cell') {
      return zh
        ? `请结合我引用的表格单元格“${title}”及周围行列表头，说明它的含义或异常；如需更完整的上下文，请使用 data_studio_query 或 data_studio_element_reference。`
        : `Explain the referenced table cell “${title}” and its surrounding row/column context. If more context is needed, use data_studio_query or data_studio_element_reference.`
    }
    if (kind === 'citation') {
      return zh
        ? `请核对引用来源“${title}”与正文观点的对应关系，判断引用是否恰当、是否需要补充限定；必要时用 data_studio_knowledge_search 核对原文。`
        : `Verify how citation “${title}” supports the report claim. Check whether it is relevant and needs qualification; use data_studio_knowledge_search to verify the source when needed.`
    }
    return automationPromptFor('', title, zh)
  }

  function buildElementContextPayload(target) {
    if (!(target instanceof Element) || target.closest('.cm-editor')) return null
    const current = docRef.current || {}
    const activeTab = current.settings?.activeTab || 'data'
    const annotated = target.closest('[data-kds-kind]')
    const button = target.closest('button,a,[role="button"],[role="tab"],[role="menuitem"]')
    if (button) {
      const kind = button.getAttribute('data-kds-kind')
      if (kind && kind !== 'action') return annotatedPayload(button)
      const label = String(button.getAttribute('aria-label') || button.getAttribute('title') || button.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 200)
      if (!label) return null
      const action = button.getAttribute('data-kds-action') || ''
      const container = annotated && annotated !== button ? annotatedPayload(annotated) : null
      return {
        kind: 'action', tab: activeTab, action, title: label,
        summary: tr('elementReferenceActionSummary', { tab: tr(`tab_${activeTab}`) }),
        context: {
          trigger: 'button', label, actionId: action,
          disabled: button.disabled === true || button.getAttribute('aria-disabled') === 'true',
          ariaPressed: button.getAttribute('aria-pressed') || '', title: button.title || '',
          role: button.getAttribute('role') || '', container: container ? { kind: container.kind, id: container.assetId, title: container.title } : null,
        },
        instruction: automationPromptFor(action, label, isZh),
      }
    }
    const control = target.closest('input,textarea,select,[contenteditable="true"]')
    if (control) {
      if (control.tagName === 'SELECT' && control.hasAttribute('data-kds-kind')) return annotatedPayload(control)
      return null
    }
    const cell = target.closest('td,th')
    if (cell) {
      const row = cell.closest('tr')
      const table = cell.closest('table')
      const headers = table ? [...table.querySelectorAll('thead th')].slice(0, 80).map((item) => String(item.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 200)) : []
      const rowTexts = row ? [...row.children].slice(0, 120).map((item) => String(item.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 600)) : []
      const text = String(cell.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 2400)
      const rowIndex = row && row.parentElement ? [...row.parentElement.children].indexOf(row) : 0
      const columnIndex = row ? [...row.children].indexOf(cell) : 0
      const tabLabel = tr(`tab_${activeTab}`)
      const title = `${tabLabel} · ${text.slice(0, 80) || tr('elementReferenceLabel')}`
    return {
      kind: 'table_cell', tab: activeTab, title,
      summary: tr('elementReferenceTableSummary', { row: rowIndex + 1, col: columnIndex + 1 }),
        context: {
          cell: { tag: cell.tagName.toLowerCase(), text, rowIndex, columnIndex },
          table: { headers, rowTexts, className: table?.className || '' },
          container: annotated && !cell.contains(annotated) ? (() => { const payload = annotatedPayload(annotated); return { kind: payload.kind, id: payload.assetId, title: payload.title } })() : null,
        },
      instruction: contextInstructionFor({ kind: 'table_cell', title }, isZh),
      }
    }
    if (annotated) return annotatedPayload(annotated)
    if (target.closest('canvas,svg')) {
      const title = tr(`tab_${activeTab}`)
      return {
        kind: 'chart_visual', tab: activeTab, title, summary: tr('elementReferenceDetail'),
        context: { element: { kind: 'chart_visual', text: String(target.closest('canvas,svg')?.getAttribute('aria-label') || '').slice(0, 300) }, tabId: activeTab },
        instruction: contextInstructionFor({ kind: 'chart_visual', title }, isZh),
      }
    }
    return null
  }

  function handleElementContextMenu(event) {
    if (event.defaultPrevented) return
    const target = event.target
    if (!(target instanceof Element)) return
    if (!target.closest('.kds-root, .kds-modal')) return
    if (target.closest('.kds-context-menu')) return
    const payload = buildElementContextPayload(target)
    if (!payload) return
    event.preventDefault(); event.stopPropagation()
    setElementMenu({ x: event.clientX, y: event.clientY, payload })
  }

  function buildElementMenuItems(menu) {
    if (!menu) return []
    const payload = menu.payload
    const items = [{ heading: payload.title || tr('elementReferenceLabel') }]
    items.push({ label: tr('ctxReferenceElement'), icon: 'chat', primary: true, onSelect: () => referenceElement(payload) })
    items.push({ label: tr('ctxAutomateElement'), icon: 'sparkles', onSelect: () => automateWithDsh(payload) })
    return items
  }

  async function enterDemo(options = {}) {
    if (demoRef.current) return true
    try {
      await flushSave()
      const result = await invoke('demo.enter', { lang: isZh ? 'zh' : 'en', initialTab: options.initialTab })
      if (!result) throw new Error('Demo could not be loaded')
      applySnapshot({ ...result, state: result.state, revision: result.revision ?? 1, root: result.root || root, demo: true, lang: result.lang })
      if (!options.quiet) pushToast(isZh ? '已加载内置演示。演示中的修改不会写回真实工作区。' : 'Built-in demo loaded. Demo changes never overwrite your real workspace.', 'info', 4500)
      return true
    } catch (error) {
      pushToast(String(error?.message ?? error), 'error', 5000)
      return false
    }
  }

  async function exitDemo(options = {}) {
    if (!demoRef.current) return true
    try {
      const result = await invoke('demo.exit')
      if (!result || typeof result !== 'object') throw new Error('Could not exit demo')
      applySnapshot(result)
      if (!options.quiet) pushToast(isZh ? '已退出演示，回到真实工作区。' : 'Demo closed. Your real workspace is back.', 'success')
      return true
    } catch (error) {
      pushToast(String(error?.message ?? error), 'error', 5000)
      return false
    }
  }

  // Let in-flight queries record their history, then bring the local revision
  // in line with the Host before a tour step persists its view change.
  async function waitForViewIdle(maxMs = 3000) {
    const deadline = Date.now() + maxMs
    while (pendingViewOpsRef.current > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
    try { await Promise.race([saveChainRef.current, new Promise((resolve) => setTimeout(resolve, Math.max(0, deadline - Date.now())))]) } catch { /* save errors are surfaced elsewhere */ }
    for (let i = 0; i < 4 && Date.now() < deadline && !dirtyRef.current; i += 1) {
      try {
        const res = await rpcCall('revision', { sessionId })
        if (res?.ok !== true || !res.value) break
        if (Number(res.value.revision) === Number(revRef.current) && res.value.demo === demoRef.current) break
        const fresh = await rpcCall('bootstrap', { sessionId })
        if (fresh?.ok === true && !dirtyRef.current) applySnapshot(fresh.value, { keepResults: true })
      } catch { /* the next loop / poll retries */ }
      await new Promise((resolve) => setTimeout(resolve, 70))
    }
  }

  // Prepare a tour view. Tab changes are persisted after pending queries settle
  // so late history commits cannot move the user back to a previous view.
  async function applyTourStep(step, options = {}) {
    if (!step) return
    // A step may be waiting for queries when the user closes the tour. Do not
    // let that stale preparation change the workspace after the tour is gone.
    // The closing restore passes keep:true so it can still put the prior tab back.
    const allowed = () => tourOpenRef.current || options.keep === true
    if (!allowed()) return
    const targetTab = step.tab || (docRef.current?.settings?.activeTab || 'data')
    const currentTab = docRef.current?.settings?.activeTab || 'data'
    if (step.tab === 'data') setDataSubtab(step.subtab || 'browse')
    if (currentTab === targetTab) return
    await waitForViewIdle()
    if (!allowed() || !docRef.current) return
    if ((docRef.current.settings?.activeTab || 'data') === targetTab) return
    update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeTab: targetTab } }), { silent: true })
    const persist = async () => {
      const saved = await invoke('doc.save', { state: docRef.current, baseRevision: revRef.current, demo: demoRef.current })
      revRef.current = saved.revision
      setRevision(saved.revision)
      setSavedAt(saved.savedAt ?? null)
    }
    try {
      if (!allowed()) return
      await persist()
    } catch (error) {
      // A late query history commit can race this view-only save. Refresh when
      // there are no user edits, reapply the view tab and try exactly once more.
      if (!allowed()) return
      if (dirtyRef.current) throw error
      const fresh = await rpcCall('bootstrap', { sessionId })
      if (!allowed()) return
      if (fresh?.ok !== true) throw error
      applySnapshot(fresh.value, { keepResults: true })
      update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeTab: targetTab } }), { silent: true })
      await persist()
    }
    if (!dirtyRef.current) setSaveStatus(demoRef.current ? 'demo' : 'saved')
  }

  async function startTour() {
    if (tourOpenRef.current || tourStartingRef.current || !docRef.current) return
    tourStartingRef.current = true
    try {
      const previous = { tab: docRef.current.settings?.activeTab || 'data', subtab: dataSubtab, ownsDemo: false }
      if (!demoRef.current) {
        const loaded = await enterDemo({ quiet: true, initialTab: TOUR_STEPS[0].tab || 'dashboard' })
        if (!loaded || !demoRef.current) {
          pushToast(isZh ? '暂时无法开始导览，请稍后从顶部「导览」重试。' : 'Could not start the tour right now. Try again from the Tour button.', 'error', 5000)
          return
        }
        previous.ownsDemo = true
      }
      tourRestoreRef.current = previous
      tourOpenRef.current = true
      setTourOpen(true)
    } finally {
      tourStartingRef.current = false
    }
  }

  function endTour(result = {}) {
    setTourAutoDisabled(result.optOut === true)
    tourOpenRef.current = false
    setTourOpen(false)
    const restore = tourRestoreRef.current
    tourRestoreRef.current = null
    const settle = async () => {
      if (restore?.ownsDemo) {
        await exitDemo({ quiet: true })
        setDataSubtab(restore.subtab || 'browse')
      } else {
        if (restore?.tab) {
          await applyTourStep({ tab: restore.tab, subtab: restore.subtab || 'browse' }, { keep: true })
        }
        setDataSubtab(restore?.subtab || 'browse')
      }
      if (result.completed) {
        pushToast(isZh ? '导览结束，已回到之前的工作区。' : 'Tour complete. Your workspace is back where you left it.', 'success', 3800)
      }
    }
    settle().catch((error) => pushToast(String(error?.message ?? error), 'error', 5000))
  }
  tourStartRef.current = startTour

  // First-run guidance: only auto-start in an empty real workspace, at most
  // once per page load. It waits for any other DSH modal to clear first.
  useEffect(() => {
    if (phase !== 'ready' || autoTourAttemptedThisPage || demoRef.current || tourAutoDisabled()) return undefined
    const current = docRef.current
    if (!current) return undefined
    const hasWork = ['sources', 'queries', 'pivots', 'charts', 'dashboards', 'analyses', 'automations'].some((key) => (current[key]?.length || 0) > 0)
    if (hasWork) return undefined
    let cancelled = false
    let tries = 0
    let timer = null
    const attempt = () => {
      if (cancelled || autoTourAttemptedThisPage || tourOpenRef.current) return
      // Do not stack the tour over DSH's own dialogs (notices, sign-in, settings).
      if (document.querySelector('[aria-modal="true"]')) {
        if (++tries <= 12) timer = setTimeout(attempt, 700)
        return
      }
      autoTourAttemptedThisPage = true
      tourStartRef.current?.()
    }
    timer = setTimeout(attempt, 800)
    return () => { cancelled = true; if (timer) clearTimeout(timer) }
  }, [phase, sessionId])

  async function reloadDoc() {
    if (dirtyRef.current && !window.confirm(tr('remoteConflictBackupHint'))) return
    try {
      const result = await rpcCall('bootstrap', { sessionId })
      if (result?.ok !== true) throw new Error(result?.error?.message ?? 'Could not reload Data Studio')
      applySnapshot(result.value)
      pushToast(isZh ? '已重新载入 Data Studio。' : 'Data Studio reloaded.', 'success')
    } catch (error) {
      pushToast(String(error?.message ?? error), 'error', 5000)
    }
  }

  function downloadLocalBackup() {
    if (!docRef.current) return
    downloadText('data-studio-local-recovery.json', JSON.stringify(docRef.current, null, 2), 'application/json')
    pushToast(isZh ? '已下载本地备份。' : 'Local backup downloaded.', 'success')
  }

  // Poll revisions changed by chat tools or another view. A remote change while
  // the user has unsaved edits raises a notice instead of clobbering the draft.
  useEffect(() => {
    if (phase !== 'ready') return
    let cancelled = false
    const tick = async () => {
      if (cancelled || document.visibilityState === 'hidden' || savingRef.current || dirtyRef.current || tourOpenRef.current) return
      try {
        const res = await rpcCall('revision', { sessionId })
        if (cancelled || res?.ok !== true || !res.value) return
        if (res.value.revision !== revRef.current || res.value.demo !== demoRef.current) {
          const fresh = await rpcCall('bootstrap', { sessionId })
          if (cancelled || fresh?.ok !== true) return
          if (dirtyRef.current || savingRef.current) { setRemoteNotice(true); return }
          applySnapshot(fresh.value, { keepResults: true })
          pushToast(isZh ? '已同步聊天带来的 Data Studio 更新。' : 'Synced Data Studio changes made from chat.', 'info', 2600)
        }
      } catch { /* transient connection errors are retried by the next tick */ }
    }
    const timer = setInterval(tick, 1700)
    return () => { cancelled = true; clearInterval(timer) }
  }, [phase, sessionId, isZh])

  // Publish a small, live "what the user is looking at" context for agent tools.
  useEffect(() => {
    if (phase !== 'ready' || !doc) return
    const s = doc.settings || {}
    const timer = setTimeout(() => {
      invoke('ui.context', { context: {
        tab: s.activeTab || 'data', activeSourceId: s.activeSourceId || null, activeQueryId: s.activeQueryId || null,
        activePivotId: s.activePivotId || null, activeChartId: s.activeChartId || null, activeDashboardId: s.activeDashboardId || null,
        activeAnalysisId: s.activeAnalysisId || null, activeAutomationId: s.activeAutomationId || null,
        workspaceName: basename(root), demo: demoRef.current,
      } }).catch(() => {})
    }, 180)
    return () => clearTimeout(timer)
  }, [phase, doc?.settings?.activeTab, doc?.settings?.activeSourceId, doc?.settings?.activeQueryId, doc?.settings?.activePivotId, doc?.settings?.activeChartId, doc?.settings?.activeDashboardId, doc?.settings?.activeAnalysisId, doc?.settings?.activeAutomationId, root])

  // Ctrl/Cmd+S flushes immediately rather than waiting for the debounce timer.
  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        flushSave()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const onContextMenu = (event) => elementContextHandlerRef.current?.(event)
    window.addEventListener('contextmenu', onContextMenu)
    return () => window.removeEventListener('contextmenu', onContextMenu)
  }, [])

  const cacheResult = (key, result) => setResults((prev) => { const next = new Map(prev); next.set(key, result); return next })
  const invalidateResult = (key) => setResults((prev) => {
    if (!prev.has(key)) return prev
    const next = new Map(prev); next.delete(key); return next
  })
  const getCachedResult = (key) => results.get(key) || null
  const clearResults = () => setResults(new Map())

  const contextValue = useMemo(() => ({
    sessionId, ctx, t, tr, isZh, lang, doc, revision, savedAt, root, demo, warning,
    saveStatus, saveError, remoteNotice, agentPending, update, flushSave, invoke, rpcCall, askAI, referenceSqlSelection, referenceQueryResult, referenceCell, referenceElement, automateWithDsh,
    enterDemo, exitDemo, reloadDoc, cacheResult, invalidateResult, getCachedResult, results,
    pushToast, toasts, dismissToast, dataSubtab, setDataSubtab,
  }), [sessionId, doc, revision, savedAt, root, demo, warning, saveStatus, saveError, remoteNotice, results, lang, toasts, dataSubtab])
  elementContextHandlerRef.current = doc ? handleElementContextMenu : null

  if (phase === 'loading') {
    return (
      <section className="kds-root kds-state-page" data-kds-root="true" data-kds-surface={surface}>
        <style>{css}</style>
        <div className="kds-loading-card"><Spinner /><div className="kds-loading-title">{tr('loadingTitle')}</div><div className="kds-loading-sub">{tr('loadingSub')}</div></div>
      </section>
    )
  }
  if (phase === 'error') {
    return (
      <section className="kds-root kds-state-page" data-kds-root="true" data-kds-surface={surface}>
        <style>{css}</style>
        <div className="kds-loading-card">
          <div className="kds-load-error-icon"><Icon name="warning" size={26} /></div>
          <div className="kds-loading-title">{tr('loadFailedTitle')}</div>
          <div className="kds-loading-sub">{loadError || tr('loadFailedSub')}</div>
          <Button kind="primary" icon="refresh" onClick={loadInitial}>{tr('retry')}</Button>
        </div>
      </section>
    )
  }
  if (!doc) return null

  const activeTab = TABS.some((tab) => tab.id === doc.settings?.activeTab) ? doc.settings.activeTab : 'data'
  const setTab = (tab) => { if (tab !== activeTab) update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeTab: tab } })) }
  const viewProps = { key: `${sessionId}:${demo ? 'demo' : 'real'}:${activeTab}` }
  const VIEWS = { sql: SqlView, data: DataView, pivot: PivotView, chart: ChartView, dashboard: DashboardView, analysis: AnalysisView, knowledge: KnowledgeView, automation: AutomationView }
  const ActiveView = VIEWS[activeTab] || DataView
  const saveLabel = saveStatus === 'saving' ? tr('saving') : saveStatus === 'dirty' ? tr('unsaved') : saveStatus === 'error' ? tr('saveFailed') : saveStatus === 'demo' ? tr('demoNotSaved') : tr('saved')
  const saveIcon = saveStatus === 'saved' ? 'check' : saveStatus === 'error' ? 'warning' : saveStatus === 'saving' ? 'refresh' : 'save'

  return (
    <StudioContext.Provider value={contextValue}>
      <section className="kds-root" data-kds-root="true" data-kds-surface={surface} data-demo={demo ? 'true' : 'false'}>
        <style>{css}</style>
        <header className="kds-topbar" data-tour="topbar">
          <div className="kds-brand">
            <span className="kds-brand-mark"><Icon name="database" size={18} /></span>
            <span className="kds-brand-name">{tr('studioTitle')}</span>
            {globalWorkspace ? (
              <Select className="kds-global-workspace" value={globalWorkspace.workspaceId} onChange={(e) => globalWorkspace.onChange(e.target.value)} aria-label={tr('globalWorkspacePicker')} title={tr('globalWorkspacePicker')}>
                {globalWorkspace.workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.title}</option>)}
              </Select>
            ) : null}
            <span className="kds-workspace-chip" title={root}><Icon name="folder" size={12} /><span>{basename(root)}</span></span>
          </div>
          <nav className="kds-maintabs" role="tablist" aria-label={tr('workspaces')} data-tour="tabs">
            {TABS.map((tab) => (
              <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id}
                data-kds-kind="tab" data-kds-id={tab.id} data-kds-title={tr(`tab_${tab.id}`)}
                className={`kds-maintab ${activeTab === tab.id ? 'is-active' : ''}`} onClick={() => setTab(tab.id)} title={tr(`tab_${tab.id}`)}>
                <Icon name={tab.icon} size={14} /><span>{tr(`tab_${tab.id}`)}</span>
              </button>
            ))}
          </nav>
          <div className="kds-topactions" data-tour="actions">
            <Button size="sm" kind="ghost" icon="compass" onClick={() => startTour()}
              title={isZh ? '打开产品导览' : 'Open the guided tour'}>{isZh ? '导览' : 'Tour'}</Button>
            <button type="button" className={`kds-save-status is-${saveStatus}`} onClick={() => flushSave()} title={tr('saveNowHint')}>
              <Icon name={saveIcon} size={13} /><span>{saveLabel}</span>
            </button>
            {demo ? (
              <Button size="sm" icon="close" onClick={exitDemo}>{tr('exitDemo')}</Button>
            ) : (
              <Button size="sm" kind="ghost" icon="play" onClick={enterDemo}>{tr('demo')}</Button>
            )}
          </div>
        </header>
        {warning ? <div className="kds-banner kds-banner-warning" role="status"><Icon name="warning" size={14} /><span>{warning}</span></div> : null}
        {demo ? <div className="kds-banner kds-banner-demo" role="status"><Icon name="info" size={14} /><span>{tr('demoBanner')}</span></div> : null}
        {agentHintOpen ? (
          <div className="kds-agent-hint" data-tour="agent-hint" role="note">
            <Icon name="chat" size={14} />
            <span className="kds-agent-hint-text"><strong>{tr('agentHintTitle')}</strong> {tr('agentHintBody')}</span>
            <button type="button" className="kds-agent-hint-close" aria-label={tr('agentHintClose')} title={tr('agentHintClose')} onClick={() => setAgentHintOpen(false)}><Icon name="close" size={12} /></button>
          </div>
        ) : null}
        {aiSent ? <div className="kds-banner kds-banner-ai" role="status"><Icon name="sparkles" size={14} /><span>{tr('aiSentBanner')}</span><Button size="sm" kind="ghost" onClick={() => setAiSent(false)}>{tr('dismiss')}</Button></div> : null}
        {remoteNotice || saveStatus === 'error' ? (
          <div className="kds-banner kds-banner-error" role="alert">
            <Icon name="warning" size={14} />
            <span>{saveStatus === 'error' ? (saveError || tr('saveFailedHint')) : tr('remoteChanged')}</span>
            <Button size="sm" kind="ghost" icon="download" onClick={downloadLocalBackup}>{tr('localBackup')}</Button>
            <Button size="sm" kind="ghost" icon="refresh" onClick={() => reloadDoc()}>{tr('reload')}</Button>
          </div>
        ) : null}
        <main className="kds-main">
          <ActiveView {...viewProps} />
        </main>
        <ToastHost toasts={toasts} onDismiss={dismissToast} />
        {elementMenu ? <ContextMenu x={elementMenu.x} y={elementMenu.y} items={buildElementMenuItems(elementMenu)} label={tr('ctxElementMenu')} onClose={() => setElementMenu(null)} /> : null}
        <GuidedTour open={tourOpen} isZh={isZh} onPrepare={(step) => applyTourStep(step)} onClose={endTour} />
      </section>
    </StudioContext.Provider>
  )
}
