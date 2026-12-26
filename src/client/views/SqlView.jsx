import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Empty, ErrorNote, Icon, IconButton, Modal, NameField, Pill, Select, Spinner, TextInput, downloadText } from '../ui.jsx'
import { useSideDock, DockToggle } from '../SideDock.jsx'
import { useStudio, uid, nowIso, defaultChart } from '../studio-context.js'
import { buildAggregatedData, columnKindMap, inferFieldKind } from '../../shared/analytics.js'
import { csvCell, EM_DASH } from '../../shared/format.js'
import { TYPES } from '../../shared/charts.js'
import { isSourceWritable } from '../../shared/access.js'
import { resolveSqlReviewUnit } from '../../shared/sql-diff.js'
import { validateSourceSql } from '../../engine/sql-guard.js'
import ChartHost from '../ChartHost.jsx'
import SqlEditor from '../SqlEditor.jsx'
import ActionMenuButton from '../ActionMenuButton.jsx'
import ColumnFilterMenu, { filterSummary } from '../ColumnFilterMenu.jsx'
import { compareResultValues, quoteResultIdentifier, resultLikeLiteral, resultMatchesFilter, resultSqlFilterClause } from '../../shared/result-filters.js'

function defaultSqlForSource(source) {
  const table = source?.tables?.[0]?.name || source?.table
  if (!table) return 'SELECT 1 AS ready;'
  return `SELECT *\nFROM "${String(table).replaceAll('"', '""')}"\nLIMIT 100;`
}

function resultFromError(error) {
  return { columns: [], rows: [], columnTypes: [], __error: String(error?.message ?? error) }
}

function buildCsv(columns, rows) {
  return '\ufeff' + [columns, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')
}

export default function SqlView() {
  const studio = useStudio()
  const [dockCollapsed, toggleDock] = useSideDock('sql')
  const { doc, update, flushSave, invoke, enterDemo, askAI, referenceSqlSelection, referenceQueryResult, pushToast, t, tr, demo, isZh, getCachedResult, cacheResult, invalidateResult, results } = studio
  const sources = doc.sources || []
  const queries = doc.queries || []
  const activeQueryId = doc.settings?.activeQueryId
  const activeQuery = queries.find((q) => q.id === activeQueryId) || queries[0] || null
  const activeSource = sources.find((s) => s.id === (activeQuery?.sourceId || doc.settings?.activeSourceId)) || sources[0] || null
  const writeEnabled = isSourceWritable(activeSource)
  const [result, setResult] = useState(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [pane, setPane] = useState('results')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState({ index: -1, dir: 1 })
  const [filters, setFilters] = useState([])
  const [filterMenu, setFilterMenu] = useState(null)
  const [snapshotSaving, setSnapshotSaving] = useState(false)
  const [snapshotDialog, setSnapshotDialog] = useState(null)
  const [visual, setVisual] = useState({ type: 'bar', x: '', y: '', agg: 'sum', series: '' })
  const autoCreatedRef = useRef(false)
  const autoRunRef = useRef('')

  useEffect(() => {
    const cached = activeQuery ? getCachedResult(activeQuery.id) : null
    setResult(cached || null)
    setError('')
    setSearch('')
    setSort({ index: -1, dir: 1 })
    setFilters([])
    setFilterMenu(null)
    setVisual({ type: 'bar', x: '', y: '', agg: 'sum', series: '' })
  }, [activeQuery?.id])

  useEffect(() => {
    if (queries.length === 0 && sources.length > 0 && !autoCreatedRef.current) {
      autoCreatedRef.current = true
      createQuery(sources[0])
    }
  }, [queries.length, sources.length])

  useEffect(() => {
    const query = activeQuery
    if (!query?.autoRun || autoRunRef.current === query.id) return
    autoRunRef.current = query.id
    update((prev) => ({ ...prev, queries: (prev.queries || []).map((item) => item.id === query.id ? { ...item, autoRun: false } : item) }))
    runQuery(query.sql)
  }, [activeQuery?.id, activeQuery?.autoRun])

  function createQuery(source = activeSource) {
    if (!source) {
      pushToast(tr('needSource'), 'info')
      return null
    }
    const q = {
      id: uid('q'), name: `Query ${queries.length + 1}`, sourceId: source.id,
      sql: defaultSqlForSource(source), createdAt: nowIso(), updatedAt: nowIso(), history: [], lastRun: null,
    }
    update((prev) => ({
      ...prev, queries: [...(prev.queries || []), q],
      settings: { ...(prev.settings || {}), activeQueryId: q.id, activeSourceId: source.id },
    }))
    return q
  }

  function patchQuery(patch) {
    if (!activeQuery) return
    if (Object.prototype.hasOwnProperty.call(patch, 'sql') || Object.prototype.hasOwnProperty.call(patch, 'sourceId')) {
      invalidateResult(activeQuery.id)
    }
    update((prev) => ({
      ...prev,
      queries: (prev.queries || []).map((q) => q.id === activeQuery.id ? { ...q, ...patch, updatedAt: nowIso() } : q),
    }))
  }

  function resolveSqlProposalChange(proposalId, changeId, decision) {
    if (!activeQuery) return
    const proposal = (doc.queryProposals || []).find((item) => item.id === proposalId)
    if (!proposal) return
    if (String(activeQuery.sql ?? '') !== String(proposal.baseSql ?? '')) {
      pushToast(tr('sqlProposalStale'), 'error', 5200)
      return
    }
    let next
    try {
      next = resolveSqlReviewUnit(proposal.baseSql, proposal.proposedSql, changeId, decision)
      if (decision === 'accept') {
        validateSourceSql(next.baseSql, { dialect: activeSource?.kind || 'sqlite', allowWrite: writeEnabled })
      }
    } catch (error) {
      pushToast(tr(decision === 'accept' ? 'sqlProposalInvalid' : 'sqlChangeRejected', { message: String(error?.message ?? error) }), 'error', 5200)
      return
    }
    const accepted = decision === 'accept'
    if (accepted) {
      invalidateResult(activeQuery.id)
      setResult(null); setError('')
    }
    update((prev) => {
      const proposals = (prev.queryProposals || []).filter((item) => item.id !== proposal.id)
      if (next.pending) proposals.push({ ...proposal, baseSql: next.baseSql, proposedSql: next.proposedSql })
      return {
        ...prev,
        queries: accepted
          ? (prev.queries || []).map((item) => item.id === proposal.queryId ? { ...item, sql: next.baseSql, updatedAt: nowIso() } : item)
          : prev.queries,
        queryProposals: proposals,
      }
    })
    if (!next.pending) pushToast(tr(accepted ? 'sqlReviewFinishedAccept' : 'sqlReviewFinishedReject'), accepted ? 'success' : 'info', 4200)
    else pushToast(tr(accepted ? 'sqlChangeAccepted' : 'sqlChangeRejected'), accepted ? 'success' : 'info', 2200)
  }

  function dismissSqlProposal(proposalId) {
    update((prev) => ({ ...prev, queryProposals: (prev.queryProposals || []).filter((item) => item.id !== proposalId) }))
    pushToast(tr('sqlProposalRejected'), 'info')
  }

  function resolveSqlProposalAll(proposalId, decision) {
    if (!activeQuery) return
    const proposal = (doc.queryProposals || []).find((item) => item.id === proposalId)
    if (!proposal) return
    if (String(activeQuery.sql ?? '') !== String(proposal.baseSql ?? '')) {
      pushToast(tr('sqlProposalStale'), 'error', 5200)
      return
    }
    if (decision === 'accept') {
      try {
        validateSourceSql(proposal.proposedSql, { dialect: activeSource?.kind || 'sqlite', allowWrite: writeEnabled })
      } catch (error) {
        pushToast(tr('sqlProposalInvalid', { message: String(error?.message ?? error) }), 'error', 5200)
        return
      }
      invalidateResult(activeQuery.id)
      setResult(null); setError('')
      update((prev) => ({
        ...prev,
        queries: (prev.queries || []).map((item) => item.id === proposal.queryId ? { ...item, sql: proposal.proposedSql, updatedAt: nowIso() } : item),
        queryProposals: (prev.queryProposals || []).filter((item) => item.id !== proposal.id),
      }))
      pushToast(tr('sqlReviewFinishedAcceptAll'), 'success', 4200)
      return
    }
    update((prev) => ({ ...prev, queryProposals: (prev.queryProposals || []).filter((item) => item.id !== proposal.id) }))
    pushToast(tr('sqlReviewFinishedRejectAll'), 'info', 3600)
  }

  function changeSource(sourceId) {
    if (!activeQuery) return
    const source = sources.find((s) => s.id === sourceId)
    const patch = { sourceId }
    if (source && (activeQuery.sql === '' || activeQuery.sql === defaultSqlForSource(activeSource))) patch.sql = defaultSqlForSource(source)
    patchQuery(patch)
    update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeSourceId: sourceId } }))
  }

  async function runQuery(sqlOverride) {
    let q = activeQuery
    if (!q) q = createQuery(activeSource)
    if (!q) return
    const sql = String(sqlOverride ?? q.sql ?? '').trim()
    if (!sql) { setError(tr('emptySql')); setPane('results'); return }
    if (!q.sourceId && !activeSource) { setError(tr('needSource')); setPane('results'); return }
    setRunning(true); setError(''); setPane('results')
    try {
      await flushSave()
      const res = await invoke('query.run', { queryId: q.id, sql, limit: 1000, sourceId: q.sourceId || activeSource?.id, write: writeEnabled })
      setResult({ ...res, _queryId: q.id, _ranSql: sql, _sourceId: q.sourceId || activeSource?.id || '' })
      if (res.mutated) {
        for (const key of [...results.keys()]) invalidateResult(key)
        pushToast(tr('writeSuccess'), 'success')
      }
      cacheResult(q.id, res)
    } catch (err) {
      setError(String(err?.message ?? err))
      setResult(null)
    } finally {
      setRunning(false)
    }
  }

  function runFromEditor(selection) {
    runQuery(selection?.trim() || undefined)
  }

  async function deleteQuery(q) {
    if (!q || !window.confirm(tr('confirmDeleteQuery'))) return
    update((prev) => {
      const next = (prev.queries || []).filter((item) => item.id !== q.id)
      const settings = { ...(prev.settings || {}) }
      if (settings.activeQueryId === q.id) settings.activeQueryId = next[0]?.id || null
      return { ...prev, queries: next, settings }
    })
    if (result && result._queryId === q.id) setResult(null)
  }

  function saveVisualAsChart() {
    if (!activeQuery) return
    const chart = {
      ...defaultChart(), name: `${activeQuery.name || tr('untitledQuery')} ${tr('chart')}`, type: visual.type,
      queryId: activeQuery.id, pivotId: '', x: vx, value: vy, agg: visual.agg || 'sum', series: visual.series || '',
    }
    update((prev) => ({
      ...prev, charts: [...(prev.charts || []), chart],
      settings: { ...(prev.settings || {}), activeChartId: chart.id, activeTab: 'chart' },
    }))
    pushToast(isZh ? '已保存为图表，正在打开图表工作区。' : 'Saved as a chart. Opening the Charts workspace.', 'success')
  }

  function duplicateQuery(q) {
    if (!q) return
    const copy = { ...q, id: uid('q'), name: `${q.name || 'Query'} copy`, createdAt: nowIso(), updatedAt: nowIso(), history: [], lastRun: null }
    update((prev) => ({ ...prev, queries: [...(prev.queries || []), copy], settings: { ...(prev.settings || {}), activeQueryId: copy.id } }))
  }

  const columns = result?.columns || []
  const rows = result?.rows || []
  const resultSource = sources.find((source) => source.id === (result?._sourceId || result?.sourceId || activeQuery?.sourceId)) || activeSource
  const kinds = useMemo(() => columnKindMap(result), [result])
  const visibleRows = useMemo(() => {
    let list = rows
    if (filters.length) {
      const activeFilters = filters.map((filter) => ({ filter, index: columns.indexOf(filter.field) })).filter((entry) => entry.index >= 0)
      if (activeFilters.length) {
        list = list.filter((row) => activeFilters.every(({ filter, index }) => resultMatchesFilter(row[index], filter, kinds[filter.field] || inferFieldKind(columns[index], result?.columnTypes?.[index]))))
      }
    }
    const needle = search.trim().toLowerCase()
    if (needle) list = list.filter((row) => row.some((cell) => String(cell ?? '').toLowerCase().includes(needle)))
    if (sort.index >= 0) {
      const kind = kinds[columns[sort.index]] || inferFieldKind(columns[sort.index], result?.columnTypes?.[sort.index])
      list = [...list].sort((a, b) => compareResultValues(a[sort.index], b[sort.index], kind) * sort.dir)
    }
    return list
  }, [rows, columns, kinds, filters, search, sort, result])

  const loadResultColumnValues = useCallback(async (columnName, searchText) => {
    const index = columns.indexOf(columnName)
    if (index < 0) return { values: [], truncated: false }
    const needle = String(searchText ?? '').trim().toLowerCase()
    const seen = new Set()
    const values = []
    for (const row of rows) {
      const value = row[index] ?? null
      const key = value === null ? '∅' : `${typeof value}:${String(value)}`
      if (seen.has(key)) continue
      if (needle && !String(value ?? '').toLowerCase().includes(needle)) continue
      seen.add(key)
      values.push(value)
      if (values.length >= 1000) return { values, truncated: true }
    }
    return { values, truncated: false }
  }, [rows, columns])

  function openResultFilterMenu(column, event) {
    const rect = event.currentTarget.getBoundingClientRect()
    setFilterMenu((prev) => prev?.column === column ? null : { column, anchor: { left: rect.left, top: rect.top, bottom: rect.bottom, right: rect.right } })
  }

  function applyResultColumnFilter(column, nextFilter) {
    setFilters((prev) => [...prev.filter((filter) => filter.field !== column), ...(nextFilter ? [{ id: uid('f'), field: column, ...nextFilter }] : [])])
    setFilterMenu(null)
  }

  function clearResultColumnFilter(column) {
    setFilters((prev) => prev.filter((filter) => filter.field !== column))
    setFilterMenu(null)
  }

  function nextQueryName(base) {
    const names = new Set((doc.queries || []).map((query) => query.name))
    if (!names.has(base)) return base
    for (let index = 2; index < 1000; index += 1) if (!names.has(`${base} (${index})`)) return `${base} (${index})`
    return `${base} ${Date.now()}`
  }

  function buildResultQuerySql() {
    const baseSql = String(result?._ranSql ?? result?.sql ?? activeQuery?.sql ?? '').trim().replace(/;\s*$/, '')
    if (!baseSql) return ''
    const filterConditions = filters.map((filter) => {
      const index = columns.indexOf(filter.field)
      if (index < 0) return ''
      const type = result?.columnTypes?.[index] || ''
      return resultSqlFilterClause(resultSource, filter.field, type, filter)
    }).filter(Boolean)
    const needle = search.trim().toLowerCase()
    if (needle) {
      const like = resultLikeLiteral(needle)
      const searchConditions = columns.map((column) => `LOWER(CAST(${quoteResultIdentifier(resultSource, column)} AS TEXT)) LIKE ${like} ESCAPE '\\'`)
      if (searchConditions.length) filterConditions.push('(' + searchConditions.join(' OR ') + ')')
    }
    const order = sort.index >= 0 && columns[sort.index] ? `ORDER BY ${quoteResultIdentifier(resultSource, columns[sort.index])} ${sort.dir > 0 ? 'ASC' : 'DESC'}` : ''
    if (!filterConditions.length && !order) return baseSql + (baseSql.endsWith(';') ? '' : ';')
    const indented = baseSql.split('\n').map((line) => `  ${line}`).join('\n')
    return `SELECT *\nFROM (\n${indented}\n) AS kds_filtered${filterConditions.length ? `\nWHERE ${filterConditions.join(' AND ')}` : ''}${order ? `\n${order}` : ''};`
  }

  function generateQueryFromResult() {
    if (!result || !columns.length) return
    const sql = buildResultQuerySql()
    if (!sql) return
    const source = resultSource
    if (!source) { pushToast(tr('needSource'), 'error'); return }
    const base = isZh ? `${activeQuery?.name || 'SQL'} · 筛选查询` : `${activeQuery?.name || 'SQL'} · filtered query`
    const query = {
      id: uid('q'), name: nextQueryName(base), sourceId: source.id, sql,
      createdAt: nowIso(), updatedAt: nowIso(), history: [], lastRun: null,
    }
    update((prev) => ({
      ...prev, queries: [...(prev.queries || []), query],
      settings: { ...(prev.settings || {}), activeQueryId: query.id, activeSourceId: source.id, activeTab: 'sql' },
    }))
    pushToast(tr('filteredQueryCreated'), 'success', 5000)
  }

  function saveResultSnapshot() {
    if (!result || !columns.length) return
    const defaultName = isZh ? `${activeQuery?.name || 'SQL'} · 筛选结果快照` : `${activeQuery?.name || 'SQL'} · filtered result snapshot`
    setSnapshotDialog({ name: defaultName })
  }

  async function confirmSaveResultSnapshot() {
    if (!snapshotDialog || !result || !columns.length || snapshotSaving) return
    const name = snapshotDialog.name.trim()
    if (!name) { pushToast(tr('snapshotNameRequired'), 'error'); return }
    setSnapshotSaving(true)
    try {
      await flushSave()
      const saved = await invoke('snapshot.save', {
        mode: 'result', sourceId: resultSource?.id || '', sourceName: resultSource?.name || '',
        queryId: activeQuery?.id || '', columns, columnTypes: result.columnTypes || [], rows: visibleRows,
        name, tableName: activeQuery?.name || 'query_result',
        queryName: isZh ? `${name} · 读取查询` : `${name} · reader query`,
      })
      pushToast(tr('snapshotSaved', { source: saved.source.name, query: saved.query.name, rows: saved.rowCount }), 'success', 6800)
      setSnapshotDialog(null)
    } catch (error) {
      pushToast(String(error?.message ?? error), 'error', 5500)
    } finally {
      setSnapshotSaving(false)
    }
  }

  const defaultX = columns.find((c) => kinds[c] !== 'num') || columns[0] || ''
  const defaultY = columns.find((c) => kinds[c] === 'num' && c !== defaultX) || columns.find((c) => kinds[c] === 'num') || columns[1] || ''
  const vx = visual.x || defaultX
  const vy = visual.y || defaultY
  const chartData = useMemo(() => buildAggregatedData(result || { columns: [], rows: [] }, vx, vy, visual.agg || 'sum', visual.series || ''), [result, vx, vy, visual])
  const chartConfig = useMemo(() => ({ type: visual.type, showLegend: true, showLabels: false, stacked: false, palette: '', valueFormat: 'auto' }), [visual.type])
  const stale = !!result && (String(result._ranSql ?? result.sql ?? '').trim() !== String(activeQuery?.sql ?? '').trim() || String(result._sourceId ?? result.sourceId ?? '') !== String(activeQuery?.sourceId || activeSource?.id || ''))
  const resultReferenceUnavailable = !result ? tr('resultReferenceNeedRun')
    : (error || result.__error) ? tr('resultReferenceError')
      : result.mutated ? tr('resultReferenceDml')
        : stale ? tr('resultReferenceStale') : ''

  if (!sources.length) {
    return (
      <div className="kds-view kds-view-center">
        <Empty icon="database" title={tr('sqlNoSourcesTitle')}
          action={<div className="kds-row-gap">
            <ActionMenuButton action="addSource" menuTitle={tr('addDataSource')} onManual={() => update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeTab: 'data' } }))} kind="primary" icon="plus">{tr('addDataSource')}</ActionMenuButton>
            {!demo && <Button icon="play" onClick={enterDemo}>{tr('loadDemo')}</Button>}
          </div>}>
          {tr('sqlNoSourcesBody')}
        </Empty>
      </div>
    )
  }

  const activeName = activeQuery?.name || ''

  return (
    <div className="kds-view kds-sql-view kds-right-dock-view" data-tour="sql-view">
      <aside className={`kds-view-side kds-sql-side kds-right-dock ${dockCollapsed ? 'is-collapsed' : ''}`}>
        <div className="kds-side-head">
          <div className="kds-side-title">{tr('savedQueries')}</div>
          <ActionMenuButton action="newQuery" menuTitle={tr('newQuery')} onManual={() => createQuery()} size="sm" kind="primary" icon="plus">{tr('newQuery')}</ActionMenuButton>
          <DockToggle collapsed={dockCollapsed} onToggle={toggleDock} label={tr('savedQueries')} tr={tr} />
        </div>
        <div className="kds-side-list">
          {queries.map((q) => (
            <button key={q.id} type="button" data-kds-kind="query" data-kds-id={q.id} data-kds-title={q.name || q.id} className={`kds-side-item ${q.id === activeQuery?.id ? 'is-active' : ''}`}
              onClick={() => update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeQueryId: q.id, activeSourceId: q.sourceId || prev.settings?.activeSourceId } }))}>
              <Icon name="sql" size={13} />
              <span className="kds-side-item-text"><span className="kds-side-item-name">{q.name || tr('untitledQuery')}</span><span className="kds-side-item-sub">{sources.find((s) => s.id === q.sourceId)?.name || tr('noSource')}</span></span>
            </button>
          ))}
          {!queries.length ? <div className="kds-side-hint">{tr('noQueriesYet')}</div> : null}
        </div>
        <div className="kds-side-foot">
          <div className="kds-side-title">{tr('sources')}</div>
          <div className="kds-source-mini-list">
            {sources.slice(0, 8).map((s) => (
              <button key={s.id} type="button" className="kds-source-mini" onClick={() => activeQuery ? changeSource(s.id) : createQuery(s)} title={s.name}>
                <span className={`kds-dot kds-dot-${s.status === 'connected' ? 'ok' : 'idle'}`} />
                <span>{s.name}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>

      <div className="kds-sql-main">
        <div className="kds-toolbar kds-sql-toolbar">
          <div className="kds-toolbar-group">
            <span className="kds-toolbar-label">{tr('source')}</span>
            <Select value={activeQuery?.sourceId || activeSource?.id || ''} onChange={(e) => changeSource(e.target.value)} aria-label={tr('source')} style={{ maxWidth: 210 }}>
              {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
            {activeSource ? <Pill tone={writeEnabled ? 'warning' : 'neutral'} title={tr(writeEnabled ? 'sourceReadwriteHint' : 'sourceReadonlyHint')}>{tr(writeEnabled ? 'sourceReadwrite' : 'sourceReadonly')}</Pill> : null}
          </div>
          <div className="kds-toolbar-sep" />
          <NameField value={activeName} placeholder={tr('queryName')} aria-label={tr('queryName')} onChange={(e) => patchQuery({ name: e.target.value })} />
          <div className="kds-toolbar-spacer" />
          <Button kind="primary" icon={running ? undefined : 'play'} disabled={running || !activeQuery} onClick={() => runQuery()}>
            {running ? <Spinner label={tr('running')} /> : null}{running ? tr('running') : tr('run')}
          </Button>
          <Button size="sm" icon="copy" onClick={() => duplicateQuery(activeQuery)} disabled={!activeQuery}>{tr('duplicate')}</Button>
          <Button size="sm" kind="ghost" icon="trash" onClick={() => deleteQuery(activeQuery)} disabled={!activeQuery}>{tr('delete')}</Button>
        </div>

        <div className={`kds-sql-editor-wrap ${(doc.queryProposals || []).some((proposal) => proposal.queryId === activeQuery?.id) ? 'is-reviewing' : ''}`}>
          <div className="kds-editor-bar">
            <span className="kds-editor-label"><Icon name="sql" size={13} />SQL</span>
            <span className="kds-editor-hint">{tr('sqlEditorHint')}</span>
            <div className="kds-toolbar-spacer" />
            {activeQuery?.history?.length ? (
              <Select className="kds-history-select" value="" onChange={(e) => { if (e.target.value) patchQuery({ sql: e.target.value }) }} aria-label={tr('queryHistory')} title={tr('queryHistory')}>
                <option value="">{tr('history')} ({activeQuery.history.length})</option>
                {activeQuery.history.map((entry, index) => <option key={index} value={entry.sql}>{new Date(entry.at).toLocaleString()} · {entry.rows} {isZh ? '行' : 'rows'}{entry.error ? ' · error' : ''}</option>)}
              </Select>
            ) : null}
            <Button size="sm" kind="ghost" icon="sparkles" onClick={() => askAI(isZhPrompt(tr('sqlExplainPrompt'), activeQuery))}>{tr('askAi')}</Button>
          </div>
          <SqlEditor
            key={`${activeQuery?.id || 'none'}:${activeSource?.id || 'none'}`}
            value={activeQuery?.sql ?? ''}
            onChange={(nextSql) => patchQuery({ sql: nextSql })}
            onRun={runFromEditor}
            onReferenceSelection={referenceSqlSelection}
            source={activeSource}
            disabled={!activeQuery}
            allowWrite={writeEnabled}
            tr={tr}
            placeholderText={tr('sqlPlaceholder')}
            ariaLabel={tr('sqlLabel')}
            reviewProposals={(doc.queryProposals || []).filter((proposal) => proposal.queryId === activeQuery?.id)}
            onReviewDecision={resolveSqlProposalChange}
            onReviewDecisionAll={resolveSqlProposalAll}
            onReviewDismiss={dismissSqlProposal}
          />
        </div>

        <div className="kds-result-panel">
          <div className="kds-result-tabs">
            {[
              ['results', 'results'], ['visual', 'visual'], ['insights', 'aiInsights'],
            ].map(([id, key]) => (
              <button key={id} type="button" className={`kds-result-tab ${pane === id ? 'is-active' : ''}`} onClick={() => setPane(id)}>
                {id === 'insights' ? <Icon name="sparkles" size={13} /> : null}{tr(key)}
              </button>
            ))}
            <div className="kds-toolbar-spacer" />
            {result && !result.mutated && pane === 'results' ? (
              <>
                <div className="kds-result-search"><Icon name="search" size={13} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr('searchResults')} aria-label={tr('searchResults')} /></div>
                <Button size="sm" kind="ghost" icon="sql" onClick={generateQueryFromResult} disabled={!visibleRows.length}>{tr('generateQueryFromView')}</Button>
                <Button size="sm" kind="ghost" icon="database" onClick={saveResultSnapshot} disabled={snapshotSaving || !visibleRows.length}>{snapshotSaving ? <Spinner /> : null}{tr('saveFilteredSnapshot')}</Button>
                <Button size="sm" kind="ghost" icon="download" onClick={() => downloadText(`${activeQuery?.name || 'query'}${filters.length || search ? '-filtered' : ''}.csv`, buildCsv(columns, visibleRows), 'text/csv;charset=utf-8')} disabled={!visibleRows.length}>{tr('exportCsv')}</Button>
              </>
            ) : null}
          </div>

          {error ? <div className="kds-result-pad"><ErrorNote action={<Button size="sm" kind="ghost" icon="sparkles" onClick={() => askAI(`${tr('sqlErrorPrompt')}\n\nSQL:\n${activeQuery?.sql || ''}\n\nError:\n${error}`)}>{tr('askAiFix')}</Button>}>{error}</ErrorNote></div> : null}
          {stale && result ? (
            <div className="kds-stale-note" role="status">
              <Icon name="warning" size={14} /><span><strong>{tr('resultStale')}</strong> {tr('resultStaleHint')}</span>
              <Button size="sm" kind="ghost" icon="play" onClick={() => runQuery()}>{tr('run')}</Button>
            </div>
          ) : null}

          {pane === 'results' ? (
            result ? (
              result.mutated ? (
                <div className="kds-write-result">
                  <span className="kds-write-result-icon"><Icon name="check" size={24} /></span>
                  <strong>{tr('writeSuccess')}</strong>
                  <span>{tr('writeAffected', { count: Number(result.affectedRows || 0) })}</span>
                  {result.lastInsertRowid != null && Number(result.lastInsertRowid) > 0 ? <span>{tr('writeLastInsert', { id: result.lastInsertRowid })}</span> : null}
                </div>
              ) : (
              <div className="kds-result-table-wrap">
                {filters.length ? (
                  <div className="kds-filter-chips" role="region" aria-label={tr('activeFilters')}>
                    <span className="kds-filter-chips-label"><Icon name="filter" size={12} />{tr('activeFilters')}</span>
                    {filters.map((filter) => (
                      <span key={filter.id} className="kds-filter-chip">
                        <span className="kds-filter-chip-text" title={filter.field + ': ' + filterSummary(filter, tr)}><strong>{filter.field}</strong> {filterSummary(filter, tr)}</span>
                        <button type="button" aria-label={tr('removeFilter')} title={tr('removeFilter')} onClick={() => clearResultColumnFilter(filter.field)}><Icon name="close" size={11} /></button>
                      </span>
                    ))}
                    <button type="button" className="kds-filter-clear-all" onClick={() => { setFilters([]); setFilterMenu(null) }}>{tr('clearAllFilters')}</button>
                  </div>
                ) : null}
                <div className="kds-result-stats">
                  <span>{tr('rowsShown', { count: visibleRows.length })}{visibleRows.length !== rows.length ? ` · ${tr('filteredFromTotal', { total: rows.length })}` : ''}</span>
                  <span>{tr('columnsCount', { count: columns.length })}</span>
                  {result.elapsedMs != null ? <span>{tr('elapsedMs', { ms: result.elapsedMs })}</span> : null}
                  {result.truncated ? <Pill tone="warning">{tr('truncated')}</Pill> : null}
                </div>
                <div className="kds-table-scroll">
                  <table className="kds-data-table">
                    <thead><tr><th className="kds-row-num">#</th>{columns.map((col, i) => {
                      const activeFilter = filters.find((filter) => filter.field === col)
                      return (
                        <th key={`${col}:${i}`} className={activeFilter ? 'is-filtered' : ''}>
                          <div className="kds-col-head">
                            <button type="button" className="kds-th-button" onClick={() => setSort((prev) => prev.index === i ? { index: i, dir: -prev.dir } : { index: i, dir: 1 })}>
                              <span>{col}</span>{sort.index === i ? <span className="kds-sort-mark">{sort.dir > 0 ? '↑' : '↓'}</span> : null}
                            </button>
                            <button type="button" data-kds-filter-trigger="true" className={'kds-col-filter-btn ' + (activeFilter ? 'is-active ' : '') + (filterMenu?.column === col ? 'is-open' : '')} aria-label={tr('filterByColumn', { column: col })} title={tr('filterByColumn', { column: col })} aria-pressed={filterMenu?.column === col} onClick={(event) => openResultFilterMenu(col, event)}>
                              <Icon name="filter" size={11} />
                            </button>
                          </div>
                        </th>
                      )
                    })}</tr></thead>
                    <tbody>
                      {visibleRows.slice(0, 300).map((row, ri) => (
                        <tr key={ri}><td className="kds-row-num">{ri + 1}</td>{columns.map((_, ci) => (
                          <td key={ci} className={kinds[columns[ci]] === 'num' ? 'is-num' : ''}>{row[ci] == null ? <span className="kds-null">{EM_DASH}</span> : String(row[ci])}</td>
                        ))}</tr>
                      ))}
                      {!visibleRows.length ? <tr><td colSpan={columns.length + 1} className="kds-table-empty">{tr('noResultRows')}</td></tr> : null}
                    </tbody>
                  </table>
                </div>
                {visibleRows.length > 300 ? <div className="kds-table-footnote">{tr('showingFirstRows', { shown: 300, total: visibleRows.length })}</div> : null}
              </div>
              )
            ) : <div className="kds-result-pad"><Empty icon="table" title={tr('runQueryEmptyTitle')}>{tr('runQueryEmptyBody')}</Empty></div>
          ) : null}

          {pane === 'visual' ? (
            result && columns.length ? (
              <div className="kds-visual-panel">
                <div className="kds-visual-config">
                  <label><span>{tr('chartType')}</span><Select value={visual.type} onChange={(e) => setVisual((v) => ({ ...v, type: e.target.value }))}>{TYPES.map((type) => <option key={type.id} value={type.id}>{isZh ? tr('charttype_' + type.id) : type.label}</option>)}</Select></label>
                  <label><span>X</span><Select value={vx} onChange={(e) => setVisual((v) => ({ ...v, x: e.target.value }))}>{columns.map((c) => <option key={c} value={c}>{c}</option>)}</Select></label>
                  <label><span>Y</span><Select value={vy} onChange={(e) => setVisual((v) => ({ ...v, y: e.target.value }))}>{columns.map((c) => <option key={c} value={c}>{c}</option>)}</Select></label>
                  <label><span>{tr('aggregation')}</span><Select value={visual.agg} onChange={(e) => setVisual((v) => ({ ...v, agg: e.target.value }))}>{['sum', 'avg', 'count', 'min', 'max', 'countDistinct'].map((a) => <option key={a} value={a}>{tr('agg_' + a)}</option>)}</Select></label>
                  <label><span>{tr('series')}</span><Select value={visual.series} onChange={(e) => setVisual((v) => ({ ...v, series: e.target.value }))}><option value="">{tr('none')}</option>{columns.map((c) => <option key={c} value={c}>{c}</option>)}</Select></label>
                </div>
                <div className="kds-visual-stage">
                  {chartData.categories.length && chartData.series.length
                    ? <ChartHost chart={{ ...chartConfig, title: activeQuery?.name || '' }} data={chartData} height={300} showExport filename={activeQuery?.name || 'query-chart'} />
                    : <Empty icon="chart" title={tr('noChartData')}>{tr('noChartDataBody')}</Empty>}
                </div>
                <div className="kds-visual-actions"><Button kind="primary" size="sm" icon="chart" onClick={saveVisualAsChart}>{tr('saveAsChart')}</Button></div>
              </div>
            ) : <div className="kds-result-pad"><Empty icon="chart" title={tr('visualEmptyTitle')}>{tr('visualEmptyBody')}</Empty></div>
          ) : null}

          {pane === 'insights' ? (
            <div className="kds-insights-panel">
              <div className="kds-insights-copy">
                <div className="kds-insights-icon"><Icon name="sparkles" size={22} /></div>
                <h3>{tr('aiInsightsTitle')}</h3>
                <p>{tr('aiInsightsBody')}</p>
                {result?.__error || error ? <ErrorNote>{result?.__error || error}</ErrorNote> : null}
                <div className="kds-quick-prompts">
                  {[
                    [tr('insightPromptSummary'), tr('insightPromptSummaryBody')],
                    [tr('insightPromptChart'), tr('insightPromptChartBody')],
                    [tr('insightPromptSql'), tr('insightPromptSqlBody')],
                  ].map(([title, body], i) => (
                    <button key={i} type="button" className="kds-quick-prompt" onClick={() => askAI(`${title}。\n${body}`)}>
                      <span className="kds-quick-prompt-title">{title}</span><span>{body}</span><Icon name="chevronRight" size={14} />
                    </button>
                  ))}
                </div>
                <div className="kds-result-reference-card">
                  <div className="kds-result-reference-copy">
                    <span className="kds-result-reference-mark"><Icon name="chat" size={15} /></span>
                    <div>
                      <strong>{tr('resultReferenceTitle')}</strong>
                      <p>{tr('resultReferenceBody')}</p>
                    </div>
                  </div>
                  <Button
                    kind="primary"
                    icon="chat"
                    disabled={Boolean(resultReferenceUnavailable)}
                    onClick={() => referenceQueryResult({ result, queryId: activeQuery?.id, sourceId: activeSource?.id })}
                  >{tr('resultReferenceAction')}</Button>
                  <div className="kds-result-reference-hint">{resultReferenceUnavailable || tr('resultReferenceHint')}</div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
      {filterMenu && result ? (() => {
        const index = columns.indexOf(filterMenu.column)
        if (index < 0) return null
        const kind = kinds[filterMenu.column] || inferFieldKind(filterMenu.column, result.columnTypes?.[index])
        return (
          <ColumnFilterMenu
            key={`result:${result._queryId || activeQuery?.id || ''}:${filterMenu.column}`}
            anchor={filterMenu.anchor}
            column={filterMenu.column}
            isNumeric={kind === 'num'}
            isDate={kind === 'date'}
            filter={filters.find((filter) => filter.field === filterMenu.column) || null}
            sortDir={sort.index === index ? sort.dir : 0}
            loadValues={loadResultColumnValues}
            onApply={(next) => applyResultColumnFilter(filterMenu.column, next)}
            onClear={() => clearResultColumnFilter(filterMenu.column)}
            onSort={(dir) => { setSort({ index, dir }); setFilterMenu(null) }}
            onClose={() => setFilterMenu(null)}
            tr={tr}
          />
        )
      })() : null}
      {snapshotDialog ? (
        <Modal title={tr('saveFilteredSnapshot')} subtitle={tr('snapshotNamePrompt')} onClose={() => { if (!snapshotSaving) setSnapshotDialog(null) }} size="sm"
          footer={<><Button onClick={() => setSnapshotDialog(null)} disabled={snapshotSaving}>{tr('cancel')}</Button><Button kind="primary" icon="database" onClick={confirmSaveResultSnapshot} disabled={snapshotSaving || !snapshotDialog.name.trim()}>{snapshotSaving ? <Spinner /> : null}{tr('saveFilteredSnapshot')}</Button></>}>
          <TextInput autoFocus value={snapshotDialog.name} onChange={(event) => setSnapshotDialog((prev) => ({ ...prev, name: event.target.value }))} onKeyDown={(event) => { if (event.key === 'Enter') confirmSaveResultSnapshot() }} aria-label={tr('snapshotNamePrompt')} maxLength={120} />
        </Modal>
      ) : null}
    </div>
  )
}

function isZhPrompt(template, query) {
  return `${template}\n\n${query?.name ? `Query: ${query.name}\n` : ''}${query?.sql ? `SQL:\n${query.sql}` : ''}`
}
