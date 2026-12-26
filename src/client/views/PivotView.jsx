import { useEffect, useMemo, useState } from 'react'
import { Button, Empty, ErrorNote, Icon, IconButton, NameField, Pill, Select, Spinner, TextInput, downloadText } from '../ui.jsx'
import { useStudio, uid, nowIso, defaultPivot, defaultChart } from '../studio-context.js'
import { computePivotData, inferFieldKind, columnKindMap, AGGREGATIONS } from '../../shared/analytics.js'
import { csvCell, formatPivotValue } from '../../shared/format.js'
import PivotFieldBoard from '../PivotFieldBoard.jsx'
import { useSideDock, DockToggle } from '../SideDock.jsx'
import ActionMenuButton from '../ActionMenuButton.jsx'

const AGG_LABEL = { sum: 'Sum', avg: 'Average', count: 'Count', min: 'Min', max: 'Max', countDistinct: 'Distinct' }
const FILTER_OPS = ['contains', 'equals', 'notEquals', 'gt', 'gte', 'lt', 'lte', 'notEmpty', 'isEmpty']
const HEATMAPS = [
  { id: 'blue', mode: 'sequential', color: '#2563eb', label: 'heat_blue' },
  { id: 'teal', mode: 'sequential', color: '#0d9488', label: 'heat_teal' },
  { id: 'amber', mode: 'sequential', color: '#d97706', label: 'heat_amber' },
  { id: 'violet', mode: 'sequential', color: '#7c3aed', label: 'heat_violet' },
  { id: 'redGreen', mode: 'diverging', positive: '#dc2626', negative: '#16a34a', label: 'heat_redGreen' },
  { id: 'redBlue', mode: 'diverging', positive: '#2563eb', negative: '#dc2626', label: 'heat_redBlue' },
  { id: 'gray', mode: 'sequential', color: '#64748b', label: 'heat_gray' },
]

function heatmapSpec(id) { return HEATMAPS.find((item) => item.id === id) || HEATMAPS[0] }

function heatmapBackground(pivot, cell, maxHeat) {
  const numeric = Number(cell)
  if (!Number.isFinite(numeric) || numeric === 0) return undefined
  const spec = heatmapSpec(pivot.heatmapPalette)
  const strength = Math.max(8, Math.min(90, Number(pivot.heatmapStrength ?? 55)))
  let ratio = Math.min(1, Math.abs(numeric) / Math.max(1, maxHeat))
  if (pivot.heatmapReverse) ratio = 1 - ratio
  const color = spec.mode === 'diverging' ? (numeric >= 0 ? spec.positive : spec.negative) : spec.color
  return { background: `color-mix(in srgb, ${color} ${Math.round(ratio * strength)}%, transparent)` }
}

function heatmapLegend(pivot) {
  const spec = heatmapSpec(pivot.heatmapPalette)
  const colors = spec.mode === 'diverging' ? `${spec.negative}, transparent, ${spec.positive}` : `transparent, ${spec.color}`
  return `linear-gradient(90deg, ${pivot.heatmapReverse ? colors.split(',').reverse().join(',') : colors})`
}

export default function PivotView() {
  const studio = useStudio()
  const [dockCollapsed, toggleDock] = useSideDock('pivot')
  const { doc, update, invoke, flushSave, tr, t, pushToast, askAI, getCachedResult, cacheResult, lang } = studio
  const queries = doc.queries || []
  const pivots = doc.pivots || []
  const activePivot = pivots.find((p) => p.id === doc.settings?.activePivotId) || pivots[0] || null
  const activeQuery = queries.find((q) => q.id === activePivot?.queryId) || queries.find((q) => q.id === doc.settings?.activeQueryId) || queries[0] || null
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [filterDraft, setFilterDraft] = useState({ field: '', op: 'contains', value: '' })

  useEffect(() => {
    let alive = true
    if (!activeQuery) { setResult(null); setError(''); return }
    const cached = getCachedResult(activeQuery.id)
    if (cached) { setResult(cached); setError(''); return }
    setLoading(true); setError('')
    ;(async () => {
      try {
        const res = await invoke('query.run', { queryId: activeQuery.id, limit: 1000 })
        if (!alive) return
        setResult(res); cacheResult(activeQuery.id, res)
      } catch (err) { if (alive) { setError(String(err?.message ?? err)); setResult(null) } } finally { if (alive) setLoading(false) }
    })()
    return () => { alive = false }
  }, [activeQuery?.id])

  const columns = result?.columns || []
  const kinds = useMemo(() => columnKindMap(result), [result])

  function patchPivot(patch) {
    if (!activePivot) return
    update((prev) => ({ ...prev, pivots: (prev.pivots || []).map((p) => p.id === activePivot.id ? { ...p, ...patch } : p) }))
  }

  function createPivot() {
    const queryId = activeQuery?.id || queries[0]?.id || ''
    if (!queryId) { pushToast(tr('needQueryFirst'), 'info'); return }
    const p = { ...defaultPivot(queryId), name: `Pivot ${pivots.length + 1}` }
    update((prev) => ({ ...prev, pivots: [...(prev.pivots || []), p], settings: { ...(prev.settings || {}), activePivotId: p.id, activeQueryId: queryId } }))
  }

  function duplicatePivot() {
    if (!activePivot) return
    const copy = { ...structuredClone(activePivot), id: uid('pivot'), name: `${activePivot.name || 'Pivot'} copy`, createdAt: nowIso() }
    update((prev) => ({ ...prev, pivots: [...(prev.pivots || []), copy], settings: { ...(prev.settings || {}), activePivotId: copy.id } }))
  }

  function deletePivot() {
    if (!activePivot || !window.confirm(tr('confirmDeletePivot'))) return
    update((prev) => {
      const list = (prev.pivots || []).filter((p) => p.id !== activePivot.id)
      const settings = { ...(prev.settings || {}) }
      if (settings.activePivotId === activePivot.id) settings.activePivotId = list[0]?.id || null
      return { ...prev, pivots: list, settings }
    })
  }

  function switchQuery(queryId) {
    if (!activePivot) return
    const hasConfig = (activePivot.rows || []).length || (activePivot.columns || []).length || (activePivot.values || []).length || (activePivot.filters || []).length
    if (hasConfig && !window.confirm(tr('switchDatasetConfirm'))) return
    patchPivot({ queryId, rows: [], columns: [], values: [], filters: [] })
    update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeQueryId: queryId } }))
  }

  function createChartFromPivot() {
    if (!activePivot) return
    const chart = { ...defaultChart(), name: `${activePivot.name || 'Pivot'} chart`, type: 'bar', pivotId: activePivot.id, queryId: activePivot.queryId || '', measure: '' }
    update((prev) => ({
      ...prev, charts: [...(prev.charts || []), chart],
      settings: { ...(prev.settings || {}), activeChartId: chart.id, activeTab: 'chart' },
    }))
  }

  function addRow(field) {
    if (!activePivot || activePivot.rows?.includes(field)) return
    if ((activePivot.rows || []).length >= 4) { pushToast(tr('maxRows'), 'info'); return }
    patchPivot({ rows: [...(activePivot.rows || []), field] })
  }
  function addCol(field) {
    if (!activePivot || activePivot.columns?.includes(field)) return
    if ((activePivot.columns || []).length >= 3) { pushToast(tr('maxCols'), 'info'); return }
    patchPivot({ columns: [...(activePivot.columns || []), field] })
  }
  function addValue(field) {
    if (!activePivot || (activePivot.values || []).some((v) => v.field === field)) return
    const agg = kinds[field] === 'num' ? 'sum' : 'count'
    patchPivot({ values: [...(activePivot.values || []), { field, agg }] })
  }
  function removeFrom(field, zone) {
    if (!activePivot) return
    if (zone === 'values') patchPivot({ values: (activePivot.values || []).filter((v) => v.field !== field) })
    else patchPivot({ [zone]: (activePivot[zone] || []).filter((f) => f !== field) })
  }
  function setValueAgg(field, agg) {
    if (!activePivot) return
    patchPivot({ values: (activePivot.values || []).map((v) => v.field === field ? { ...v, agg } : v) })
  }
  function autoConfigure() {
    if (!activePivot || !columns.length) return
    const isNum = (f) => kinds[f] === 'num'
    const dims = columns.filter((c) => !isNum(c))
    const nums = columns.filter((c) => isNum(c))
    const rows = dims.slice(0, 1)
    const values = nums.length ? [{ field: nums[0], agg: 'sum' }] : (dims.length ? [{ field: dims[0], agg: 'count' }] : [])
    patchPivot({ rows, columns: [], values, filters: [], numberFormat: activePivot.numberFormat || 'auto' })
  }
  function addFilter() {
    if (!activePivot || !filterDraft.field) return
    if (['notEmpty', 'isEmpty'].includes(filterDraft.op)) {
      patchPivot({ filters: [...(activePivot.filters || []), { field: filterDraft.field, op: filterDraft.op }] })
    } else if (filterDraft.value.trim() !== '') {
      patchPivot({ filters: [...(activePivot.filters || []), { field: filterDraft.field, op: filterDraft.op, value: filterDraft.value }] })
    } else { pushToast(tr('filterValue'), 'info'); return }
    setFilterDraft((prev) => ({ ...prev, value: '' }))
  }
  function removeFilter(index) { if (activePivot) patchPivot({ filters: (activePivot.filters || []).filter((_, i) => i !== index) }) }

  async function refresh() {
    if (!activeQuery) return
    setLoading(true); setError('')
    try {
      const res = await invoke('query.run', { queryId: activeQuery.id, limit: 1000 })
      setResult(res); cacheResult(activeQuery.id, res)
    } catch (err) { setError(String(err?.message ?? err)); setResult(null) } finally { setLoading(false) }
  }

  const pivotForCalc = useMemo(() => {
    if (!activePivot) return null
    return { ...activePivot, rows: activePivot.rows || [], columns: activePivot.columns || [], values: activePivot.values || [], filters: activePivot.filters || [] }
  }, [activePivot])
  const table = useMemo(() => {
    if (!pivotForCalc || !result) return null
    try { return computePivotData(pivotForCalc, result, { aggLabel: (agg) => tr('agg_' + agg) }) } catch (err) { return { error: String(err?.message ?? err) } }
  }, [pivotForCalc, result, lang])

  function exportCsv() {
    if (!table || table.error) return
    const showRows = activePivot.showRowTotals ?? activePivot.showTotals !== false
    const showCols = activePivot.showColumnTotals ?? activePivot.showTotals !== false
    const valueTitle = (value) => `${tr('agg_' + (value.agg || 'sum'))} ${value.field}`
    const header = [...table.rowLabels, ...table.measureCols.map((m) => m.label), ...(showRows ? table.values.map((v) => `${tr('rowTotals')} · ${valueTitle(v)}`) : [])]
    const lines = [
      '\ufeff' + header.map(csvCell).join(','),
      ...table.rows.map((row) => [...row.labels.map(csvCell), ...row.cells.map((c) => csvCell(c)), ...(showRows ? row.rowTotals.map((c) => csvCell(c)) : [])].join(',')),
    ]
    if (showCols && table.rowLabels.length) {
      const bottomLabels = Array(table.rowLabels.length).fill('')
      bottomLabels[0] = tr('columnTotals')
      lines.push([...bottomLabels.map(csvCell), ...table.columnTotals.map(csvCell), ...(showRows ? table.grandTotals.map(csvCell) : [])].join(','))
    }
    downloadText(`${activePivot.name || 'pivot'}.csv`, lines.join('\r\n'), 'text/csv;charset=utf-8')
  }

  function askPivot(instruction) {
    if (!activePivot) return
    askAI(`${instruction}\n\n当前透视表: ${activePivot.name} (${activePivot.id})\n数据集 queryId: ${activePivot.queryId}\n字段: ${columns.join(', ')}\n配置: ${JSON.stringify({ rows: activePivot.rows, columns: activePivot.columns, values: activePivot.values })}`)
  }

  if (!queries.length) {
    return <div className="kds-view kds-view-center"><Empty icon="pivot" title={tr('pivotNoQueryTitle')} action={<Button kind="primary" onClick={() => update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeTab: 'sql' } }))}>{tr('goToSql')}</Button>}>{tr('pivotNoQueryBody')}</Empty></div>
  }

  if (!activePivot) {
    return <div className="kds-view kds-view-center"><Empty icon="pivot" title={tr('pivotEmptyTitle')} action={<ActionMenuButton action="newPivot" menuTitle={tr('newPivot')} onManual={createPivot} kind="primary" icon="plus">{tr('newPivot')}</ActionMenuButton>}>{tr('pivotEmptyBody')}</Empty></div>
  }

  const maxHeat = table && !table.error ? Math.max(1, ...table.rows.flatMap((r) => r.cells.map((c) => Math.abs(Number(c) || 0)))) : 1
  const showRowTotals = activePivot.showRowTotals ?? activePivot.showTotals !== false
  const showColumnTotals = activePivot.showColumnTotals ?? activePivot.showTotals !== false
  const hasColFields = Boolean(table?.colFields?.length)
  const multiValue = (table?.values?.length || 0) > 1
  const headerRows = hasColFields && multiValue ? 2 : 1
  const labelSpan = Math.max(1, table?.rowLabels?.length || 0)
  const measureTitle = (value) => `${tr('agg_' + (value?.agg || 'sum'))} ${value?.field || ''}`.trim()
  const groupTitle = (group) => group.labels?.length ? group.labels.map((label) => label == null || label === '' ? EM_DASH : String(label)).join(' · ') : tr('total')
  const heatBase = heatmapSpec(activePivot.heatmapPalette)
  const heatStrength = Math.max(8, Math.min(90, Number(activePivot.heatmapStrength ?? 55)))
  const stickyRowTotals = showRowTotals && (table?.values?.length || 0) === 1

  return (
    <div className="kds-view kds-pivot-view kds-right-dock-view" data-tour="pivot-view">
      <aside className={`kds-view-side kds-pivot-side kds-right-dock ${dockCollapsed ? 'is-collapsed' : ''}`}>
        <div className="kds-side-head"><div className="kds-side-title">{tr('pivotDataset')}</div><DockToggle collapsed={dockCollapsed} onToggle={toggleDock} label={tr('pivotFields')} tr={tr} /></div>
        <div className="kds-pad">
          <Select value={activePivot.queryId || activeQuery?.id || ''} onChange={(e) => switchQuery(e.target.value)} aria-label={tr('dataset')}>
            {queries.map((q) => <option key={q.id} value={q.id}>{q.name || q.id}</option>)}
          </Select>
          <div className="kds-side-sub"><Icon name="sql" size={12} /><span>{result ? tr('rowsAvailable', { count: result.rows?.length || 0 }) : loading ? tr('loading') : '—'}</span></div>
        </div>
        <PivotFieldBoard pivot={activePivot} columns={columns} kinds={kinds} onPatch={patchPivot} tr={tr} pushToast={pushToast} />
      </aside>

      <div className="kds-pivot-main">
        <div className="kds-toolbar">
          <Select value={activePivot.id} data-kds-kind="pivot" data-kds-id={activePivot.id} data-kds-title={activePivot.name || 'Pivot'} onChange={(e) => update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activePivotId: e.target.value } }))} aria-label={tr('savedPivots')}>
            {pivots.map((p) => <option key={p.id} value={p.id}>{p.name || p.id}</option>)}
          </Select>
          <NameField value={activePivot.name || ''} onChange={(e) => patchPivot({ name: e.target.value })} aria-label={tr('pivotName')} />
          <ActionMenuButton action="newPivot" menuTitle={tr('newPivot')} onManual={createPivot} size="sm" kind="primary" icon="plus">{tr('newPivot')}</ActionMenuButton>
          <Button size="sm" kind="ghost" icon="copy" onClick={duplicatePivot}>{tr('duplicate')}</Button>
          <Button size="sm" kind="ghost" icon="trash" onClick={deletePivot}>{tr('delete')}</Button>
          <div className="kds-toolbar-spacer" />
          <Button size="sm" kind="ghost" icon="sparkles" onClick={() => askPivot(tr('pivotAiPrompt'))}>{tr('askAi')}</Button>
          <Button size="sm" kind="ghost" icon="refresh" onClick={refresh} disabled={loading}>{tr('refresh')}</Button>
        </div>
        <div className="kds-pivot-subbar">
          <label><span>{tr('numberFormat')}</span><Select value={activePivot.numberFormat || 'auto'} onChange={(e) => patchPivot({ numberFormat: e.target.value })}>{['auto', 'number', 'compact', 'percent', 'currency'].map((f) => <option key={f} value={f}>{tr('fmt_' + f)}</option>)}</Select></label>
          <label className="kds-check"><input type="checkbox" checked={activePivot.showHeatmap === true} onChange={(e) => patchPivot({ showHeatmap: e.target.checked })} /><span>{tr('heatmap')}</span></label>
          {activePivot.showHeatmap === true ? (
            <span className="kds-pivot-heat-controls">
              <Select value={heatBase.id} onChange={(e) => patchPivot({ heatmapPalette: e.target.value })} aria-label={tr('heatmapPalette')}>{HEATMAPS.map((item) => <option key={item.id} value={item.id}>{tr(item.label)}</option>)}</Select>
              <label className="kds-heat-range" title={tr('heatIntensity')}><span>{tr('heatIntensity')}</span><input type="range" min="8" max="90" step="1" value={heatStrength} onChange={(e) => patchPivot({ heatmapStrength: Number(e.target.value) })} /><em>{heatStrength}%</em></label>
              <label className="kds-check"><input type="checkbox" checked={activePivot.heatmapReverse === true} onChange={(e) => patchPivot({ heatmapReverse: e.target.checked })} /><span>{tr('heatReverse')}</span></label>
            </span>
          ) : null}
          <label className="kds-check" title={tr('rowTotalsHint')}><input type="checkbox" checked={showRowTotals} onChange={(e) => patchPivot({ showRowTotals: e.target.checked })} /><span>{tr('rowTotals')}</span></label>
          <label className="kds-check" title={tr('columnTotalsHint')}><input type="checkbox" checked={showColumnTotals} onChange={(e) => patchPivot({ showColumnTotals: e.target.checked })} /><span>{tr('columnTotals')}</span></label>
          <div className="kds-toolbar-spacer" />
          <Button size="sm" kind="ghost" icon="sparkles" onClick={autoConfigure} disabled={!columns.length}>{tr('autoConfigure')}</Button>
          <Button size="sm" kind="ghost" icon="chart" onClick={createChartFromPivot} disabled={!(activePivot.rows || []).length && !(activePivot.values || []).length}>{tr('createFromPivot')}</Button>
          <Button size="sm" kind="ghost" icon="download" onClick={exportCsv} disabled={!table || !!table.error}>{tr('exportCsv')}</Button>
        </div>
        {error ? <div className="kds-pad"><ErrorNote action={<Button size="sm" onClick={refresh}>{tr('retry')}</Button>}>{error}</ErrorNote></div> : null}
        {table?.error ? <div className="kds-pad"><ErrorNote>{table.error}</ErrorNote></div> : null}
        {loading && !result ? <div className="kds-center-inline"><Spinner /><span>{tr('loadingDataset')}</span></div> : null}
        {result && table && !table.error ? (
          table.rows.length || table.grandTotals?.length ? (
            <div className="kds-pivot-table-wrap">
              <div className="kds-pivot-meta">
                <span>{tr('pivotMeta', { rows: table.meta?.filteredRows ?? 0, groups: table.meta?.groups ?? 0, cells: table.meta?.cells ?? 0 })}</span>
                {table.values.length === 1 ? <span className="kds-pivot-value-caption">{tr('valuesZone')}: {measureTitle(table.values[0])}</span> : null}
                {activePivot.showHeatmap ? (
                  <span className="kds-pivot-heat-legend" title={`${tr('heatIntensity')} ${heatStrength}%`}>
                    <span>{tr('heatmap')}</span><i style={{ background: heatmapLegend(activePivot) }} /><small>{tr('heatLow')} → {tr('heatHigh')}</small>
                  </span>
                ) : null}
              </div>
              <div className="kds-table-scroll">
                <table className="kds-data-table kds-pivot-table">
                  <thead>
                    {headerRows === 2 ? (
                      <tr className="kds-pivot-header-groups">
                        {table.rowLabels.map((label, i) => <th key={`rg:${i}`} rowSpan={2} className={`kds-pivot-dim ${i === 0 ? 'kds-pivot-rowlabel-sticky' : ''}`}><button type="button" className="kds-th-button" onClick={() => patchPivot({ sort: { by: 'row', index: i, dir: (activePivot.sort?.by === 'row' && activePivot.sort.index === i && activePivot.sort.dir === 'asc') ? 'desc' : 'asc' } })}><span>{label}</span>{activePivot.sort?.by === 'row' && activePivot.sort.index === i ? <span className="kds-sort-mark">{activePivot.sort.dir === 'desc' ? '↓' : '↑'}</span> : null}</button></th>)}
                        {table.colGroups.map((group, gi) => <th key={`cg:${gi}`} colSpan={table.values.length} className="kds-pivot-colgroup">{groupTitle(group)}</th>)}
                        {showRowTotals ? <th key="rtg" colSpan={table.values.length} className="kds-pivot-colgroup kds-pivot-total">{tr('rowTotals')}</th> : null}
                      </tr>
                    ) : null}
                    <tr className="kds-pivot-header-values">
                      {headerRows === 1 ? table.rowLabels.map((label, i) => <th key={`rh:${i}`} className={`kds-pivot-dim ${i === 0 ? 'kds-pivot-rowlabel-sticky' : ''}`}><button type="button" className="kds-th-button" onClick={() => patchPivot({ sort: { by: 'row', index: i, dir: (activePivot.sort?.by === 'row' && activePivot.sort.index === i && activePivot.sort.dir === 'asc') ? 'desc' : 'asc' } })}><span>{label}</span>{activePivot.sort?.by === 'row' && activePivot.sort.index === i ? <span className="kds-sort-mark">{activePivot.sort.dir === 'desc' ? '↓' : '↑'}</span> : null}</button></th>) : null}
                      {hasColFields && !multiValue ? table.colGroups.map((group, gi) => {
                        const sortIndex = gi * table.values.length
                        return (
                          <th key={`gl:${gi}`} className="kds-pivot-measure">
                            <button type="button" className="kds-th-button" onClick={() => patchPivot({ sort: { by: 'value', index: sortIndex, dir: 'desc' } })}><span>{groupTitle(group)}</span>{activePivot.sort?.by === 'value' && activePivot.sort.index === sortIndex ? <span className="kds-sort-mark">↓</span> : null}</button>
                          </th>
                        )
                      }) : table.measureCols.map((measure, i) => <th key={`m:${i}`} className="kds-pivot-measure"><button type="button" className="kds-th-button" onClick={() => patchPivot({ sort: { by: 'value', index: i, dir: 'desc' } })}><span>{measureTitle(measure.valueSpec)}</span>{activePivot.sort?.by === 'value' && activePivot.sort.index === i ? <span className="kds-sort-mark">↓</span> : null}</button></th>)}
                      {showRowTotals && headerRows === 1 ? (hasColFields ? <th className={`kds-pivot-measure kds-pivot-total ${stickyRowTotals ? 'kds-pivot-rowtotal-sticky' : ''}`}>{tr('rowTotals')}</th> : table.values.map((value, i) => <th key={`rt:${i}`} className={`kds-pivot-measure kds-pivot-total ${stickyRowTotals ? 'kds-pivot-rowtotal-sticky' : ''}`}>{tr('rowTotals')}{multiValue ? ` · ${measureTitle(value)}` : ''}</th>)) : null}
                      {showRowTotals && headerRows === 2 ? table.values.map((value, i) => <th key={`rt2:${i}`} className="kds-pivot-measure kds-pivot-total">{measureTitle(value)}</th>) : null}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row, ri) => (
                      <tr key={ri}>
                        {row.labels.map((label, li) => <th key={`l:${li}`} scope="row" className={`kds-pivot-rowlabel ${li === 0 ? 'kds-pivot-rowlabel-sticky' : ''}`}>{label == null || label === '' ? <span className="kds-null">{EM_DASH}</span> : String(label)}</th>)}
                        {row.cells.map((cell, ci) => <td key={`c:${ci}`} className="is-num kds-pivot-cell" style={activePivot.showHeatmap ? heatmapBackground(activePivot, cell, maxHeat) : undefined}>{formatPivotValue(cell, activePivot.numberFormat || 'auto', {}, lang)}</td>)}
                        {showRowTotals ? row.rowTotals.map((cell, i) => <td key={`rtt:${i}`} className={`is-num kds-pivot-total kds-pivot-rowtotal ${stickyRowTotals ? 'kds-pivot-rowtotal-sticky' : ''}`}>{formatPivotValue(cell, activePivot.numberFormat || 'auto', {}, lang)}</td>) : null}
                      </tr>
                    ))}
                  </tbody>
                  {showColumnTotals ? (
                    <tfoot>
                      <tr className="kds-pivot-grand kds-pivot-column-totals">
                        {table.rowLabels.length ? <th scope="row" colSpan={table.rowLabels.length} className="kds-pivot-rowlabel kds-pivot-column-total-label kds-pivot-rowlabel-sticky">{tr('columnTotals')}</th> : null}
                        {table.columnTotals.map((cell, i) => <td key={`ct:${i}`} className="is-num kds-pivot-cell kds-pivot-total">{formatPivotValue(cell, activePivot.numberFormat || 'auto', {}, lang)}</td>)}
                        {showRowTotals ? table.grandTotals.map((cell, i) => <td key={`gt:${i}`} className={`is-num kds-pivot-total kds-pivot-grandtotal${i === table.grandTotals.length - 1 ? ' kds-pivot-corner-total' : ''} ${stickyRowTotals ? 'kds-pivot-rowtotal-sticky' : ''}`}>{formatPivotValue(cell, activePivot.numberFormat || 'auto', {}, lang)}</td>) : null}
                      </tr>
                    </tfoot>
                  ) : null}
                </table>
              </div>
            </div>
          ) : <div className="kds-pad"><Empty icon="pivot" title={tr('pivotNotConfiguredTitle')}>{tr('pivotNotConfiguredBody')}</Empty></div>
        ) : null}
        {!result && !loading && !error ? <div className="kds-pad"><Empty icon="pivot" title={tr('noDatasetTitle')}>{tr('noDatasetBody')}</Empty></div> : null}
      </div>
    </div>
  )
}

function Zone({ title, fields, onRemove, empty }) {
  return (
    <div className="kds-zone">
      <div className="kds-zone-title">{title}</div>
      {fields.length ? fields.map((field) => (
        <div key={field} className="kds-zone-chip"><span title={field}>{field}</span><button type="button" aria-label="Remove" onClick={() => onRemove(field)}><Icon name="close" size={11} /></button></div>
      )) : <div className="kds-zone-empty">{empty}</div>}
    </div>
  )
}

const EM_DASH = '—'
