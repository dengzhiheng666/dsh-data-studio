import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Empty, ErrorNote, Field, Icon, IconButton, Modal, NameField, Pill, Select, Spinner, TextArea, TextInput } from '../ui.jsx'
import { useStudio, uid, nowIso, defaultDashboard } from '../studio-context.js'
import {
  normalizeCanvas, normalizeTile, defaultSize, findFreeSlot, settle, autoArrange, canvasRows, COLUMN_CHOICES,
} from '../../shared/layout.js'
import { computePivotData, chartDataForView, aggregateValues, columnKindMap, AGGREGATIONS } from '../../shared/analytics.js'
import { formatPivotValue, formatKpiValue, markdownToHtml, toNum } from '../../shared/format.js'
import ChartHost from '../ChartHost.jsx'
import { useSideDock, DockToggle } from '../SideDock.jsx'
import ActionMenuButton from '../ActionMenuButton.jsx'

const AGG_LABEL = { sum: 'Sum', avg: 'Average', count: 'Count', min: 'Min', max: 'Max', countDistinct: 'Distinct' }
const WIDGET_TYPES = ['chart', 'pivot', 'kpi', 'text']

function widgetsWithLayouts(dashboard) {
  const canvas = normalizeCanvas(dashboard?.canvas || {})
  const widgets = dashboard?.widgets || []
  return {
    canvas,
    tiles: widgets.map((w) => ({ ...normalizeTile({ ...(w.layout || {}), type: w.type }, canvas, w.type), id: w.id, type: w.type })),
  }
}

function layoutMapToWidgets(widgets, tiles) {
  const byId = new Map(tiles.map((tile) => [tile.id, tile]))
  return widgets.map((w) => {
    const t = byId.get(w.id)
    return t ? { ...w, layout: { ...(w.layout || {}), x: t.x, y: t.y, w: t.w, h: t.h } } : w
  })
}

export default function DashboardView() {
  const studio = useStudio()
  const [dockCollapsed, toggleDock] = useSideDock('dashboard')
  const { doc, update, invoke, tr, t, pushToast, askAI, cacheResult, results, flushSave, demo } = studio
  const dashboards = doc.dashboards || []
  const activeDashboard = dashboards.find((d) => d.id === doc.settings?.activeDashboardId) || dashboards[0] || null
  const [editMode, setEditMode] = useState(false)
  const [selectedId, setSelectedId] = useState(null)
  const [addOpen, setAddOpen] = useState(false)
  const [canvasOpen, setCanvasOpen] = useState(false)
  const [settingsWidget, setSettingsWidget] = useState(null)
  const [loadingQueries, setLoadingQueries] = useState(false)
  const [dataError, setDataError] = useState('')

  const { canvas, tiles } = useMemo(() => widgetsWithLayouts(activeDashboard), [activeDashboard])
  const widgets = activeDashboard?.widgets || []

  const neededQueryIds = useMemo(() => {
    const ids = new Set()
    for (const w of widgets) {
      if (w.type === 'chart') {
        const chart = (doc.charts || []).find((c) => c.id === w.refId)
        if (chart?.pivotId) { const pivot = (doc.pivots || []).find((p) => p.id === chart.pivotId); if (pivot?.queryId) ids.add(pivot.queryId) }
        else if (chart?.queryId) ids.add(chart.queryId)
      } else if (w.type === 'pivot') {
        const pivot = (doc.pivots || []).find((p) => p.id === w.refId)
        if (pivot?.queryId) ids.add(pivot.queryId)
      } else if (w.type === 'kpi') {
        if (w.queryId) ids.add(w.queryId)
        else if (w.kpi?.queryId) ids.add(w.kpi.queryId)
      }
    }
    return [...ids]
  }, [widgets, doc.charts, doc.pivots])

  useEffect(() => {
    const missing = neededQueryIds.filter((id) => !results.has(id))
    if (!missing.length) return
    let alive = true
    setLoadingQueries(true); setDataError('')
    ;(async () => {
      try {
        await flushSave()
        for (const id of missing) {
          const res = await invoke('query.run', { queryId: id, limit: 1000 })
          if (!alive) return
          cacheResult(id, res)
        }
      } catch (error) { if (alive) setDataError(String(error?.message ?? error)) } finally { if (alive) setLoadingQueries(false) }
    })()
    return () => { alive = false }
  }, [neededQueryIds.join('|')])

  function patchDashboard(patch) {
    if (!activeDashboard) return
    update((prev) => ({ ...prev, dashboards: (prev.dashboards || []).map((d) => d.id === activeDashboard.id ? { ...d, ...patch, updatedAt: nowIso() } : d) }))
  }
  function setWidgets(nextWidgets) {
    patchDashboard({ widgets: nextWidgets })
  }

  function createDashboard() {
    const d = { ...defaultDashboard(), name: `Dashboard ${dashboards.length + 1}`, canvas: normalizeCanvas({}) }
    update((prev) => ({ ...prev, dashboards: [...(prev.dashboards || []), d], settings: { ...(prev.settings || {}), activeDashboardId: d.id } }))
  }
  function duplicateDashboard() {
    if (!activeDashboard) return
    const copy = { ...structuredClone(activeDashboard), id: uid('dash'), name: `${activeDashboard.name || 'Dashboard'} copy`, createdAt: nowIso(), updatedAt: nowIso() }
    copy.widgets = (copy.widgets || []).map((w) => ({ ...w, id: uid('widget') }))
    update((prev) => ({ ...prev, dashboards: [...(prev.dashboards || []), copy], settings: { ...(prev.settings || {}), activeDashboardId: copy.id } }))
  }
  function deleteDashboard() {
    if (!activeDashboard || !window.confirm(tr('confirmDeleteDashboard'))) return
    update((prev) => {
      const list = (prev.dashboards || []).filter((d) => d.id !== activeDashboard.id)
      const settings = { ...(prev.settings || {}) }
      if (settings.activeDashboardId === activeDashboard.id) settings.activeDashboardId = list[0]?.id || null
      return { ...prev, dashboards: list, settings }
    })
  }

  function settleWidgets(nextWidgets, anchorId) {
    const { tiles: baseTiles } = widgetsWithLayouts({ ...activeDashboard, widgets: nextWidgets })
    const settledTiles = settle(baseTiles, anchorId, canvas)
    return layoutMapToWidgets(nextWidgets, settledTiles)
  }

  function updateWidget(id, patch) {
    setWidgets(widgets.map((w) => w.id === id ? { ...w, ...patch } : w))
  }
  function removeWidget(id) {
    if (!window.confirm(tr('confirmRemoveWidget'))) return
    setWidgets(settleWidgets(widgets.filter((w) => w.id !== id), null))
    if (selectedId === id) setSelectedId(null)
  }
  function duplicateWidget(id) {
    const original = widgets.find((w) => w.id === id)
    if (!original) return
    const copy = { ...structuredClone(original), id: uid('widget'), title: `${original.title || 'Widget'} copy` }
    const { tiles: base } = widgetsWithLayouts({ ...activeDashboard, widgets })
    const slot = findFreeSlot(base, normalizeTile({ ...original.layout, type: original.type }, canvas).w, normalizeTile({ ...original.layout, type: original.type }, canvas).h, canvas.cols)
    copy.layout = { ...original.layout, ...slot }
    const next = settleWidgets([...widgets, copy], copy.id)
    setWidgets(next); setSelectedId(copy.id)
  }

  function moveWidget(id, dx, dy) {
    const next = widgets.map((w) => w.id === id ? { ...w, layout: { ...(w.layout || {}), x: (w.layout?.x || 0) + dx, y: Math.max(0, (w.layout?.y || 0) + dy) } } : w)
    setWidgets(settleWidgets(next, id))
  }
  function resizeWidget(id, dw, dh) {
    const next = widgets.map((w) => w.id === id ? { ...w, layout: { ...(w.layout || {}), w: Math.max(1, (w.layout?.w || 2) + dw), h: Math.max(1, (w.layout?.h || 2) + dh) } } : w)
    setWidgets(settleWidgets(next, id))
  }

  function addWidget(widget) {
    const size = defaultSize(widget.type, canvas.cols)
    const { tiles: base } = widgetsWithLayouts({ ...activeDashboard, widgets })
    const slot = findFreeSlot(base, size.w, size.h, canvas.cols)
    const created = { ...widget, id: uid('widget'), layout: { ...slot }, style: widget.style || {} }
    setWidgets(settleWidgets([...widgets, created], created.id))
    setSelectedId(created.id); setAddOpen(false)
  }

  function arrangeAll() {
    const { tiles: base } = widgetsWithLayouts({ ...activeDashboard, widgets })
    const arranged = autoArrange(base.map((tile) => ({ ...tile, id: tile.id })), canvas.cols)
    setWidgets(layoutMapToWidgets(widgets, arranged))
  }
  function updateCanvas(patch) {
    const nextCanvas = normalizeCanvas({ ...canvas, ...patch })
    const { tiles: base } = widgetsWithLayouts({ ...activeDashboard, widgets })
    const nextTiles = settle(base, null, nextCanvas)
    patchDashboard({ canvas: nextCanvas, widgets: layoutMapToWidgets(widgets, nextTiles) })
  }

  function askDashboard(instruction) {
    if (!activeDashboard) return
    askAI(`${instruction}\n\n当前仪表板: ${activeDashboard.name} (${activeDashboard.id})\n控件: ${widgets.map((w) => `${w.type}:${w.title || w.id}`).join(', ')}\n已有图表: ${(doc.charts || []).map((c) => `${c.name}(${c.id})`).join(', ')}\n已有透视表: ${(doc.pivots || []).map((p) => `${p.name}(${p.id})`).join(', ')}`)
  }

  if (!activeDashboard) {
    return <div className="kds-view kds-view-center"><Empty icon="dashboard" title={tr('dashEmptyTitle')} action={<ActionMenuButton action="newDashboard" menuTitle={tr('newDashboard')} onManual={createDashboard} kind="primary" icon="plus">{tr('newDashboard')}</ActionMenuButton>}>{tr('dashEmptyBody')}</Empty></div>
  }

  const rowsCount = Math.max(6, canvasRows(tiles), ...tiles.map((tile) => Math.ceil((tile.y || 0) + (tile.h || 1))))
  const canvasStyle = {
    gridTemplateColumns: `repeat(${canvas.cols}, minmax(0, 1fr))`,
    gridAutoRows: `${canvas.rowHeight}px`,
    gap: `${canvas.gap}px`, padding: `${canvas.pad}px`,
    minHeight: `${Math.max(150, rowsCount * (canvas.rowHeight + canvas.gap) + canvas.pad * 2)}px`,
    background: canvas.background === 'dots' ? 'radial-gradient(var(--kds-border) 1px, transparent 1px)' : canvas.background === 'grid' ? 'linear-gradient(var(--kds-border) 1px, transparent 1px), linear-gradient(90deg, var(--kds-border) 1px, transparent 1px)' : 'transparent',
    backgroundSize: canvas.background === 'dots' ? '16px 16px' : '24px 24px',
  }
  const selected = widgets.find((w) => w.id === selectedId) || null

  return (
    <div className={`kds-view kds-dash-view kds-has-right-dock ${editMode ? 'is-editing' : ''}`} data-tour="dashboard-view">
      <div className="kds-dash-main">
      <div className="kds-toolbar kds-dash-toolbar">
        <Select value={activeDashboard.id} data-kds-kind="dashboard" data-kds-id={activeDashboard.id} data-kds-title={activeDashboard.name || 'Dashboard'} onChange={(e) => { update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeDashboardId: e.target.value } })); setSelectedId(null) }} aria-label={tr('savedDashboards')}>
          {dashboards.map((d) => <option key={d.id} value={d.id}>{d.name || d.id}</option>)}
        </Select>
        <NameField value={activeDashboard.name || ''} onChange={(e) => patchDashboard({ name: e.target.value })} aria-label={tr('dashboardName')} />
        <ActionMenuButton action="newDashboard" menuTitle={tr('newDashboard')} onManual={createDashboard} size="sm" kind="primary" icon="plus">{tr('newDashboard')}</ActionMenuButton>
        <Button size="sm" kind="ghost" icon="copy" onClick={duplicateDashboard}>{tr('duplicate')}</Button>
        <Button size="sm" kind="ghost" icon="trash" onClick={deleteDashboard}>{tr('delete')}</Button>
        <div className="kds-toolbar-spacer" />
        <Button size="sm" kind="ghost" icon="sparkles" data-tour="ask-ai" onClick={() => askDashboard(tr('dashAiPrompt'))}>{tr('askAi')}</Button>
        <Button size="sm" kind="ghost" icon="refresh" onClick={arrangeAll} disabled={!widgets.length}>{tr('autoArrange')}</Button>
        <Button size="sm" kind="ghost" icon="edit" onClick={() => { setEditMode((v) => !v); setSelectedId(null) }}>{editMode ? tr('preview') : tr('layout')}</Button>
        <ActionMenuButton action="addWidget" menuTitle={tr('addWidget')} onManual={() => setAddOpen(true)} size="sm" kind="primary" icon="plus">{tr('addWidget')}</ActionMenuButton>
      </div>
      {editMode && selected ? (
        <div className="kds-dash-subbar">
          <span className="kds-toolbar-label">{selected.title || widgetDefaultTitle(selected, doc, tr)}</span>
          <div className="kds-toolbar-spacer" />
          <div className="kds-widget-tools">
            <IconButton icon="chevron" label={tr('moveUp')} onClick={() => moveWidget(selected.id, 0, -1)} className="kds-rot-180" />
            <IconButton icon="chevron" label={tr('moveDown')} onClick={() => moveWidget(selected.id, 0, 1)} />
            <button type="button" className="kds-mini-tool" onClick={() => moveWidget(selected.id, -1, 0)} title={tr('moveLeft')}>←</button>
            <button type="button" className="kds-mini-tool" onClick={() => moveWidget(selected.id, 1, 0)} title={tr('moveRight')}>→</button>
            <span className="kds-widget-tools-sep" />
            <button type="button" className="kds-mini-tool" onClick={() => resizeWidget(selected.id, -1, 0)} title={tr('narrower')}>−W</button>
            <button type="button" className="kds-mini-tool" onClick={() => resizeWidget(selected.id, 1, 0)} title={tr('wider')}>+W</button>
            <button type="button" className="kds-mini-tool" onClick={() => resizeWidget(selected.id, 0, -1)} title={tr('shorter')}>−H</button>
            <button type="button" className="kds-mini-tool" onClick={() => resizeWidget(selected.id, 0, 1)} title={tr('taller')}>+H</button>
            <span className="kds-widget-tools-sep" />
            <IconButton icon="edit" label={tr('widgetSettings')} onClick={() => setSettingsWidget(selected)} />
            <IconButton icon="copy" label={tr('duplicate')} onClick={() => duplicateWidget(selected.id)} />
            <IconButton icon="trash" label={tr('remove')} onClick={() => removeWidget(selected.id)} />
          </div>
        </div>
      ) : null}
      {dataError ? <div className="kds-pad"><ErrorNote action={<Button size="sm" onClick={() => window.location.reload()}>{tr('reload')}</Button>}>{dataError}</ErrorNote></div> : null}
      {loadingQueries && !neededQueryIds.every((id) => results.has(id)) ? <div className="kds-dash-loading"><Spinner /><span>{tr('loadingDashboardData')}</span></div> : null}
      {!widgets.length ? (
        <div className="kds-view-center"><Empty icon="dashboard" title={tr('dashNoWidgetsTitle')} action={<div className="kds-row-gap"><ActionMenuButton action="addWidget" menuTitle={tr('addWidget')} onManual={() => setAddOpen(true)} kind="primary" icon="plus">{tr('addWidget')}</ActionMenuButton><Button icon="sparkles" onClick={() => askDashboard(tr('dashBuildPrompt'))}>{tr('askAiToBuild')}</Button></div>}>{tr('dashNoWidgetsBody')}</Empty></div>
      ) : (
        <div className="kds-dash-scroll">
          <div className="kds-dash-canvas" style={canvasStyle} onClick={(e) => { if (e.target === e.currentTarget) setSelectedId(null) }}>
            {widgets.map((w) => {
              const tile = tiles.find((tile) => tile.id === w.id) || normalizeTile({ ...(w.layout || {}), type: w.type }, canvas, w.type)
              const style = w.style || {}
              const isSelected = editMode && selectedId === w.id
              return (
                <div key={w.id} data-kds-kind="dashboard_widget" data-kds-id={w.id} data-kds-title={w.title || widgetDefaultTitle(w, doc, tr)} className={`kds-dash-widget ${isSelected ? 'is-selected' : ''} ${editMode ? 'is-edit' : ''} ${style.hideHeader && !editMode ? 'kds-widget-bare' : ''}`}
                  style={{ gridColumn: `${tile.x + 1} / span ${tile.w}`, gridRow: `${tile.y + 1} / span ${tile.h}`, accentColor: style.accent || undefined, background: style.fill || undefined, borderRadius: style.radius != null ? `${style.radius}px` : undefined, textAlign: style.align || undefined }}
                  onClick={() => { if (editMode) setSelectedId(w.id) }} onDoubleClick={() => { if (editMode) { setSelectedId(w.id); setSettingsWidget(w) } }}>
                  <div className="kds-widget-head">
                    <div className="kds-widget-title-wrap"><span className="kds-widget-title">{w.title || widgetDefaultTitle(w, doc, tr)}</span>{w.subtitle || w.style?.subtitle ? <span className="kds-widget-subtitle">{w.subtitle || w.style?.subtitle}</span> : null}</div>
                    {editMode ? <span className="kds-widget-drag-hint"><Icon name="more" size={15} /></span> : null}
                  </div>
                  <div className="kds-widget-body">
                    {w.type === 'chart' ? <DashboardChart widget={w} doc={doc} results={results} height={Math.max(150, Math.round(tile.h * (canvas.rowHeight + canvas.gap) - 54))} tr={tr} t={t} /> : null}
                    {w.type === 'pivot' ? <DashboardPivot widget={w} doc={doc} results={results} canvas={canvas} tile={tile} tr={tr} /> : null}
                    {w.type === 'kpi' ? <DashboardKpi widget={w} doc={doc} results={results} tr={tr} /> : null}
                    {w.type === 'text' ? <DashboardText widget={w} /> : null}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {addOpen ? <AddWidgetModal dashboard={activeDashboard} onAdd={addWidget} onClose={() => setAddOpen(false)} /> : null}
      {settingsWidget ? <WidgetSettingsModal widget={settingsWidget} dashboard={activeDashboard} onUpdate={(patch) => { updateWidget(settingsWidget.id, patch); setSettingsWidget({ ...settingsWidget, ...patch }) }} onClose={() => setSettingsWidget(null)} /> : null}
      </div>
      <aside className={`kds-view-side kds-dash-side kds-right-dock ${dockCollapsed ? 'is-collapsed' : ''}`}>
        <div className="kds-side-head"><div className="kds-side-title">{tr('dashboardSettings')}</div><DockToggle collapsed={dockCollapsed} onToggle={toggleDock} label={tr('dashboardSettings')} tr={tr} /></div>
        <div className="kds-dash-settings">
          <label><span>{tr('canvasColumns')}</span><Select value={canvas.cols} onChange={(e) => updateCanvas({ cols: Number(e.target.value) })}>{COLUMN_CHOICES.map((n) => <option key={n} value={n}>{n}</option>)}</Select></label>
          <label><span>{tr('rowHeight')}</span><input className="kds-input kds-input-number" type="number" min={40} max={140} value={canvas.rowHeight} onChange={(e) => updateCanvas({ rowHeight: Number(e.target.value) })} /></label>
          <label><span>{tr('gap')}</span><input className="kds-input kds-input-number" type="number" min={0} max={28} value={canvas.gap} onChange={(e) => updateCanvas({ gap: Number(e.target.value) })} /></label>
          <label className="kds-check"><input type="checkbox" checked={canvas.compact !== false} onChange={(e) => updateCanvas({ compact: e.target.checked })} /><span>{tr('compactLayout')}</span></label>
        </div>
        <div className="kds-side-foot"><div className="kds-side-hint">{tr('dashboardSettingsHint')}</div></div>
      </aside>
    </div>
  )
}

function widgetDefaultTitle(w, doc, tr) {
  if (w.type === 'chart') return (doc.charts || []).find((c) => c.id === w.refId)?.name || tr('chartWidget')
  if (w.type === 'pivot') return (doc.pivots || []).find((p) => p.id === w.refId)?.name || tr('pivotWidget')
  if (w.type === 'kpi') return w.kpi?.label || tr('kpiWidget')
  return w.type
}

function DashboardChart({ widget, doc, results, height, tr, t }) {
  const chart = (doc.charts || []).find((c) => c.id === widget.refId)
  if (!chart) return <div className="kds-widget-empty">{tr('widgetMissingChart')}</div>
  const result = results.get(chart.queryId) || null
  let pivotTable = null, pivotQueryId = null
  if (chart.pivotId) {
    const pivot = (doc.pivots || []).find((p) => p.id === chart.pivotId)
    pivotQueryId = pivot?.queryId || null
    const pr = pivotQueryId ? results.get(pivotQueryId) : null
    if (pivot && pr) { try { pivotTable = computePivotData(pivot, pr, { aggLabel: (agg) => tr('agg_' + agg) }) } catch { pivotTable = null } }
  }
  const data = chartDataForView(chart, { result: chart.pivotId ? results.get(pivotQueryId) : result, pivotTable, totalLabel: tr('total') })
  if (!data.categories?.length || !data.series?.length) return <div className="kds-widget-empty">{tr('widgetNoChartData')}</div>
  return <ChartHost chart={{ ...chart, ...(widget.style || {}), compact: true, title: '', valueFormat: chart.valueFormat || chart.numberFormat || 'auto' }} data={data} height={height} />
}

function DashboardPivot({ widget, doc, results, canvas, tile, tr }) {
  const pivot = (doc.pivots || []).find((p) => p.id === widget.refId)
  if (!pivot) return <div className="kds-widget-empty">{tr('widgetMissingPivot')}</div>
  const result = results.get(pivot.queryId)
  if (!result) return <div className="kds-widget-empty">{tr('widgetNoData')}</div>
  let table
  try { table = computePivotData(pivot, result, { aggLabel: (agg) => tr('agg_' + agg) }) } catch { return <div className="kds-widget-empty">{tr('widgetNoData')}</div> }
  if (!table?.rows?.length) return <div className="kds-widget-empty">{tr('widgetNoData')}</div>
  const limit = Math.max(2, Number(widget.style?.pivotRows) || Math.max(2, Math.floor((tile.h * (canvas.rowHeight + canvas.gap) - 42) / 26)))
  const shown = table.rows.slice(0, limit)
  return (
    <div className="kds-mini-pivot-scroll">
      <table className="kds-mini-table">
        <thead><tr>{table.rowLabels.map((label, i) => <th key={i}>{label}</th>)}{table.measureCols.slice(0, 3).map((m, i) => <th key={i} className="is-num">{m.label}</th>)}</tr></thead>
        <tbody>{shown.map((row, ri) => <tr key={ri}>{row.labels.map((label, i) => <th key={i}>{label == null ? '—' : String(label)}</th>)}{row.cells.slice(0, 3).map((cell, i) => <td key={i} className="is-num">{formatPivotValue(cell, pivot.numberFormat || 'auto', {})}</td>)}</tr>)}</tbody>
      </table>
      {table.rows.length > shown.length ? <div className="kds-mini-more">+{table.rows.length - shown.length} {tr('moreGroups')}</div> : null}
    </div>
  )
}

function DashboardKpi({ widget, doc, results, tr }) {
  const kpi = widget.kpi || {}
  const queryId = widget.queryId || kpi.queryId
  const result = results.get(queryId)
  if (!result || !kpi.field) return <div className="kds-widget-empty">{tr('widgetNoKpiData')}</div>
  const index = result.columns.indexOf(kpi.field)
  if (index < 0) return <div className="kds-widget-empty">{tr('widgetMissingField')}</div>
  const values = (result.rows || []).map((row) => row[index])
  const value = aggregateValues(values, kpi.agg || 'sum')
  const numeric = values.map(toNum).filter((v) => v != null)
  let delta = null
  if (kpi.compare?.field) {
    const ci = result.columns.indexOf(kpi.compare.field)
    if (ci >= 0) {
      const cmp = aggregateValues((result.rows || []).map((row) => row[ci]), kpi.compare.agg || 'sum')
      if (cmp !== 0) delta = kpi.compare.mode === 'value' ? value - cmp : ((value - cmp) / Math.abs(cmp)) * 100
      else delta = value - cmp
    }
  }
  return (
    <div className="kds-kpi">
      <div className="kds-kpi-value">{formatKpiValue(value, kpi)}</div>
      <div className="kds-kpi-meta"><span>{kpi.caption || ''}</span>{delta != null ? <span className={delta >= 0 ? 'is-pos' : 'is-neg'}>{delta >= 0 ? '▲' : '▼'} {Math.abs(delta).toFixed(1)}{kpi.compare?.mode === 'value' ? '' : '%'}</span> : null}</div>
      {numeric.length ? <div className="kds-kpi-spark" aria-hidden="true">{numeric.slice(-28).map((v, i) => { const max = Math.max(...numeric.slice(-28).map((x) => Math.abs(x)), 1); return <span key={i} style={{ height: `${Math.max(8, Math.abs(v) / max * 26)}px` }} /> })}</div> : null}
    </div>
  )
}

function DashboardText({ widget }) {
  const html = useMemo(() => markdownToHtml(widget.text || ''), [widget.text])
  return <div className="kds-widget-markdown" dangerouslySetInnerHTML={{ __html: html }} />
}

function AddWidgetModal({ dashboard, onAdd, onClose }) {
  const { doc, results, invoke, flushSave, tr, update } = useStudio()
  const [type, setType] = useState('chart')
  const [title, setTitle] = useState('')
  const [refId, setRefId] = useState('')
  const [queryId, setQueryId] = useState(doc.queries?.[0]?.id || '')
  const [field, setField] = useState('')
  const [agg, setAgg] = useState('sum')
  const [text, setText] = useState('')
  const charts = doc.charts || []
  const pivots = doc.pivots || []
  const queries = doc.queries || []

  useEffect(() => {
    if (type === 'chart') setRefId((id) => charts.some((c) => c.id === id) ? id : (charts[0]?.id || ''))
    if (type === 'pivot') setRefId((id) => pivots.some((p) => p.id === id) ? id : (pivots[0]?.id || ''))
  }, [type])

  function submit() {
    if (type === 'chart' || type === 'pivot') {
      if (!refId) return
      onAdd({ type, refId, title: title.trim() || undefined, style: {} })
    } else if (type === 'kpi') {
      if (!queryId || !field.trim()) return
      onAdd({ type, title: title.trim() || undefined, queryId, kpi: { field: field.trim(), agg, label: title.trim() || field.trim(), caption: '', format: 'auto' }, style: {} })
    } else {
      onAdd({ type, title: title.trim() || undefined, text, style: {} })
    }
  }

  function goTo(tab) {
    onClose()
    update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeTab: tab } }))
  }

  return (
    <Modal title={tr('addWidget')} subtitle={tr('addWidgetSubtitle')} onClose={onClose} size="md"
      footer={<><Button kind="ghost" onClick={onClose}>{tr('cancel')}</Button><Button kind="primary" icon="plus" onClick={submit} disabled={type !== 'text' && !refId && type !== 'kpi'}>{tr('addWidget')}</Button></>}>
      <div className="kds-add-widget">
        <div className="kds-widget-type-picker">
          {WIDGET_TYPES.map((id) => <button key={id} type="button" className={type === id ? 'is-active' : ''} onClick={() => setType(id)}><Icon name={id === 'chart' ? 'chart' : id === 'pivot' ? 'pivot' : id === 'kpi' ? 'sparkles' : 'file'} size={16} /><span>{tr(`widget_${id}`)}</span></button>)}
        </div>
        <Field label={tr('title')}><TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr('optionalTitle')} /></Field>
        {type === 'chart' ? (charts.length ? <Field label={tr('chart')}><Select value={refId} onChange={(e) => setRefId(e.target.value)}><option value="">{tr('selectChart')}</option>{charts.map((c) => <option key={c.id} value={c.id}>{c.name || c.id}</option>)}</Select></Field> : <Empty icon="chart" title={tr('needChartFirst')} action={<Button size="sm" icon="chart" onClick={() => goTo('chart')}>{tr('chart')}</Button>} />) : null}
        {type === 'pivot' ? (pivots.length ? <Field label={tr('pivotWidget')}><Select value={refId} onChange={(e) => setRefId(e.target.value)}><option value="">{tr('selectPivot')}</option>{pivots.map((p) => <option key={p.id} value={p.id}>{p.name || p.id}</option>)}</Select></Field> : <Empty icon="pivot" title={tr('needPivotFirst')} action={<Button size="sm" icon="pivot" onClick={() => goTo('pivot')}>{tr('pivotWidget')}</Button>} />) : null}
        {type === 'kpi' ? (
          <div className="kds-form-grid kds-form-grid-3">
            <Field label={tr('dataset')}><Select value={queryId} onChange={(e) => setQueryId(e.target.value)}>{queries.map((q) => <option key={q.id} value={q.id}>{q.name || q.id}</option>)}</Select></Field>
            <Field label={tr('field')}><TextInput value={field} onChange={(e) => setField(e.target.value)} placeholder={tr('fieldNamePlaceholder')} /></Field>
            <Field label={tr('aggregation')}><Select value={agg} onChange={(e) => setAgg(e.target.value)}>{AGGREGATIONS.map((a) => <option key={a} value={a}>{tr('agg_' + a)}</option>)}</Select></Field>
          </div>
        ) : null}
        {type === 'text' ? <Field label={tr('noteMarkdown')}><TextArea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={tr('notePlaceholder')} /></Field> : null}
      </div>
    </Modal>
  )
}

function WidgetSettingsModal({ widget, dashboard, onUpdate, onClose }) {
  const { doc, tr } = useStudio()
  const charts = doc.charts || []
  const pivots = doc.pivots || []
  const [title, setTitle] = useState(widget.title || '')
  const [subtitle, setSubtitle] = useState(widget.subtitle || widget.style?.subtitle || '')
  const [accent, setAccent] = useState(widget.style?.accent || '')
  const [fill, setFill] = useState(widget.style?.fill || '')
  const [hideHeader, setHideHeader] = useState(widget.style?.hideHeader === true)
  const [refId, setRefId] = useState(widget.refId || '')
  const [kpiField, setKpiField] = useState(widget.kpi?.field || '')
  const [kpiLabel, setKpiLabel] = useState(widget.kpi?.label || '')
  const [kpiAgg, setKpiAgg] = useState(widget.kpi?.agg || 'sum')
  const [text, setText] = useState(widget.text || '')
  const [pivotRows, setPivotRows] = useState(widget.style?.pivotRows || '')

  function apply() {
    const patch = { title, subtitle, style: { ...(widget.style || {}), subtitle, accent: accent || undefined, fill: fill || undefined, hideHeader, pivotRows: pivotRows ? Number(pivotRows) : undefined } }
    if (widget.type === 'chart' || widget.type === 'pivot') {
      if (!refId) return
      patch.refId = refId
    } else if (widget.type === 'kpi') patch.kpi = { ...(widget.kpi || {}), field: kpiField, label: kpiLabel || kpiField, agg: kpiAgg }
    else if (widget.type === 'text') patch.text = text
    onUpdate(patch); onClose()
  }

  return (
    <Modal title={tr('widgetSettings')} onClose={onClose} size="md"
      footer={<><Button kind="ghost" onClick={onClose}>{tr('cancel')}</Button><Button kind="primary" onClick={apply}>{tr('apply')}</Button></>}>
      <div className="kds-widget-settings">
        <div className="kds-form-grid kds-form-grid-2">
          <Field label={tr('title')}><TextInput value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label={tr('subtitle')}><TextInput value={subtitle} onChange={(e) => setSubtitle(e.target.value)} /></Field>
        </div>
        {widget.type === 'chart' ? <Field label={tr('chart')}><Select value={refId} onChange={(e) => setRefId(e.target.value)}>{charts.map((c) => <option key={c.id} value={c.id}>{c.name || c.id}</option>)}</Select></Field> : null}
        {widget.type === 'pivot' ? <>
          <Field label={tr('pivotWidget')}><Select value={refId} onChange={(e) => setRefId(e.target.value)}>{pivots.map((p) => <option key={p.id} value={p.id}>{p.name || p.id}</option>)}</Select></Field>
          <Field label={tr('pivotRowsShown')}><TextInput type="number" value={pivotRows} onChange={(e) => setPivotRows(e.target.value)} placeholder="auto" /></Field>
        </> : null}
        {widget.type === 'kpi' ? (
          <div className="kds-form-grid kds-form-grid-3">
            <Field label={tr('field')}><TextInput value={kpiField} onChange={(e) => setKpiField(e.target.value)} /></Field>
            <Field label={tr('kpiLabel')}><TextInput value={kpiLabel} onChange={(e) => setKpiLabel(e.target.value)} /></Field>
            <Field label={tr('aggregation')}><Select value={kpiAgg} onChange={(e) => setKpiAgg(e.target.value)}>{AGGREGATIONS.map((a) => <option key={a} value={a}>{tr('agg_' + a)}</option>)}</Select></Field>
          </div>
        ) : null}
        {widget.type === 'text' ? <Field label={tr('noteMarkdown')}><TextArea rows={8} value={text} onChange={(e) => setText(e.target.value)} /></Field> : null}
        <div className="kds-form-grid kds-form-grid-2">
          <Field label={tr('accentColor')}><TextInput value={accent} onChange={(e) => setAccent(e.target.value)} placeholder="#3d8f86" /></Field>
          <Field label={tr('cardBackground')}><TextInput value={fill} onChange={(e) => setFill(e.target.value)} placeholder="var(--kds-surface)" /></Field>
        </div>
        <label className="kds-check"><input type="checkbox" checked={hideHeader} onChange={(e) => setHideHeader(e.target.checked)} /><span>{tr('hideWidgetHeader')}</span></label>
      </div>
    </Modal>
  )
}
