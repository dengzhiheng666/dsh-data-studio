import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, Empty, ErrorNote, Field, Icon, IconButton, Modal, NameField, Pill, Select, Spinner, TextArea, TextInput } from '../ui.jsx'
import { useStudio, uid, nowIso, defaultDashboard } from '../studio-context.js'
import {
  normalizeCanvas, normalizeTile, defaultSize, findFreeSlot, settle, autoArrange, canvasRows, COLUMN_CHOICES,
  MAX_ROWS, clamp, minWidgetSize, placeTile,
} from '../../shared/layout.js'
import {
  normalizeDashboardFilters, activeDashboardFilterCount,
  filterResultByDashboard, dashboardFilterSummary,
} from '../../shared/dashboard-filters.js'
import { computePivotData, chartDataForView, aggregateValues, columnKindMap, AGGREGATIONS } from '../../shared/analytics.js'
import { formatPivotValue, formatKpiValue, markdownToHtml, toNum } from '../../shared/format.js'
import ChartHost from '../ChartHost.jsx'
import ContextMenu from '../ContextMenu.jsx'
import { useSideDock, DockToggle } from '../SideDock.jsx'
import ActionMenuButton from '../ActionMenuButton.jsx'
import dashboardCss from '../dashboard.css'

const AGG_LABEL = { sum: 'Sum', avg: 'Average', count: 'Count', min: 'Min', max: 'Max', countDistinct: 'Distinct' }
const WIDGET_TYPES = ['chart', 'pivot', 'kpi', 'text']
// Clockwise CSS resize handles: edges first, then corners. "e"/"s" grow the
// tile right/down; "w"/"n" move the origin and preserve the opposite edge.
const RESIZE_HANDLES = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw']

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

function pointerLayout(session, event) {
  const { origin, kind, handle } = session
  const dx = Math.round((event.clientX - session.startClientX) / session.colStep)
  const dy = Math.round((event.clientY - session.startClientY) / session.rowStep)
  if (kind === 'move') {
    return {
      x: clamp(origin.x + dx, 0, session.cols - origin.w),
      y: clamp(origin.y + dy, 0, MAX_ROWS - origin.h),
      w: origin.w,
      h: origin.h,
    }
  }
  const min = session.min
  let x = origin.x
  let y = origin.y
  let w = origin.w
  let h = origin.h
  if (handle.includes('e')) w = origin.w + dx
  if (handle.includes('s')) h = origin.h + dy
  if (handle.includes('w')) {
    const right = origin.x + origin.w
    x = clamp(origin.x + dx, 0, right - min.w)
    w = right - x
  }
  if (handle.includes('n')) {
    const bottom = origin.y + origin.h
    y = clamp(origin.y + dy, 0, bottom - min.h)
    h = bottom - y
  }
  if (handle.includes('e')) w = clamp(w, min.w, session.cols - origin.x)
  if (handle.includes('s')) h = clamp(h, min.h, MAX_ROWS - origin.y)
  if (handle.includes('w')) w = Math.max(min.w, w)
  if (handle.includes('n')) h = Math.max(min.h, h)
  return { x, y, w, h }
}

export default function DashboardView() {
  const studio = useStudio()
  const [dockCollapsed, toggleDock] = useSideDock('dashboard')
  const {
    doc, update, invoke, tr, t, pushToast, askAI, cacheResult, results, flushSave, demo,
    agentPending,
  } = studio
  const dashboards = doc.dashboards || []
  const activeDashboard = dashboards.find((d) => d.id === doc.settings?.activeDashboardId) || dashboards[0] || null
  const [editMode, setEditMode] = useState(false)
  const [selectedId, setSelectedId] = useState(null)
  const [addOpen, setAddOpen] = useState(false)
  const [settingsWidget, setSettingsWidget] = useState(null)
  const [loadingQueries, setLoadingQueries] = useState(false)
  const [dataError, setDataError] = useState('')
  const [filterMenu, setFilterMenu] = useState(null)
  const [dragPreview, setDragPreview] = useState(null)
  const [dragActive, setDragActive] = useState(false)

  const canvasRef = useRef(null)
  const dragSessionRef = useRef(null)
  const dragPreviewRef = useRef(null)
  const widgetsRef = useRef([])
  const activeDashboardRef = useRef(null)
  const commitDragRef = useRef(null)

  const { canvas, tiles } = useMemo(() => widgetsWithLayouts(activeDashboard), [activeDashboard])
  const widgets = activeDashboard?.widgets || []
  widgetsRef.current = widgets
  activeDashboardRef.current = activeDashboard

  const filterDefs = useMemo(() => normalizeDashboardFilters(activeDashboard?.filters), [activeDashboard])
  const filterState = activeDashboard?.filterState || {}
  const activeFilterCount = activeDashboardFilterCount(filterDefs, filterState)
  const filterSummary = dashboardFilterSummary(filterDefs, filterState)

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
          // Host caps one query run at 2,000 rows; the finest demo dataset
          // (insurance_sales, 1,440 rows) must arrive complete for filters
          // and client-side pivots to stay accurate.
          const res = await invoke('query.run', { queryId: id, limit: 2000 })
          if (!alive) return
          cacheResult(id, res)
        }
      } catch (error) { if (alive) setDataError(String(error?.message ?? error)) } finally { if (alive) setLoadingQueries(false) }
    })()
    return () => { alive = false }
  }, [neededQueryIds.join('|')])

  // Switching dashboards abandons any in-progress drag and closes an open
  // filter menu so stale coordinates never commit to the new canvas.
  useEffect(() => {
    dragSessionRef.current = null
    dragPreviewRef.current = null
    setDragPreview(null)
    setDragActive(false)
    setSelectedId(null)
    setFilterMenu(null)
  }, [activeDashboard?.id])

  // Layout effect so the pointer listeners are attached before the browser can
  // paint or dispatch an immediate pointerup after the pointerdown event.
  useLayoutEffect(() => {
    if (!dragActive) return undefined
    const onMove = (event) => {
      const session = dragSessionRef.current
      if (!session || event.pointerId !== session.pointerId) return
      const layout = pointerLayout(session, event)
      const previous = dragPreviewRef.current
      if (previous?.layout && previous.layout.x === layout.x && previous.layout.y === layout.y && previous.layout.w === layout.w && previous.layout.h === layout.h) return
      const preview = { id: session.id, kind: session.kind, layout }
      dragPreviewRef.current = preview
      setDragPreview(preview)
    }
    const finish = (event) => {
      const session = dragSessionRef.current
      if (!session || (event?.pointerId != null && event.pointerId !== session.pointerId)) return
      const preview = dragPreviewRef.current
      dragSessionRef.current = null
      dragPreviewRef.current = null
      setDragActive(false)
      setDragPreview(null)
      if (preview?.layout) commitDragRef.current?.(session, preview.layout)
    }
    const cancel = (event) => {
      const session = dragSessionRef.current
      if (!session || (event?.pointerId != null && event.pointerId !== session.pointerId)) return
      dragSessionRef.current = null
      dragPreviewRef.current = null
      setDragActive(false)
      setDragPreview(null)
    }
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        cancel()
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', onKey)
    }
  }, [dragActive])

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

  /**
   * Commit a moved/resized tile. Unlike settle(), placeTile() keeps the anchor
   * exactly where it was dropped and pushes colliding neighbours downwards, so
   * dragging a widget to a lower row does not snap it back to the top.
   */
  function commitWidgetLayout(id, layout) {
    const currentDashboard = activeDashboardRef.current
    const currentWidgets = widgetsRef.current
    if (!currentDashboard) return
    const current = currentWidgets.find((w) => w.id === id)
    if (!current) return
    const nextWidgets = currentWidgets.map((w) => w.id === id ? { ...w, layout: { ...(w.layout || {}), ...layout } } : w)
    const { tiles: baseTiles } = widgetsWithLayouts({ ...currentDashboard, widgets: nextWidgets })
    const placed = placeTile(baseTiles, id, { ...layout, type: current.type }, canvas)
    setWidgets(layoutMapToWidgets(nextWidgets, placed))
  }

  function moveWidget(id, dx, dy) {
    const tile = tiles.find((item) => item.id === id)
    if (!tile) return
    commitWidgetLayout(id, { x: tile.x + dx, y: tile.y + dy, w: tile.w, h: tile.h })
  }
  function resizeWidget(id, dw, dh) {
    const tile = tiles.find((item) => item.id === id)
    if (!tile) return
    const min = minWidgetSize(tile.type)
    commitWidgetLayout(id, {
      x: tile.x, y: tile.y,
      w: Math.min(canvas.cols - tile.x, Math.max(min.w, tile.w + dw)),
      h: Math.min(MAX_ROWS - tile.y, Math.max(min.h, tile.h + dh)),
    })
  }

  function startDrag(event, widget, tile, kind, handle = '') {
    if (!editMode || event.button !== 0 || dragSessionRef.current) return false
    const canvasEl = canvasRef.current
    if (!canvasEl || !tile) return false
    event.preventDefault()
    const contentWidth = Math.max(1, canvasEl.clientWidth - canvas.pad * 2)
    const colWidth = Math.max(1, (contentWidth - canvas.gap * (canvas.cols - 1)) / canvas.cols)
    const colStep = colWidth + canvas.gap
    const rowStep = canvas.rowHeight + canvas.gap
    const session = {
      id: widget.id, type: widget.type, kind, handle,
      origin: { x: tile.x, y: tile.y, w: tile.w, h: tile.h },
      startClientX: event.clientX, startClientY: event.clientY,
      colStep, rowStep, cols: canvas.cols, min: minWidgetSize(widget.type),
      pointerId: event.pointerId,
    }
    dragSessionRef.current = session
    const preview = { id: widget.id, kind, layout: { ...session.origin } }
    dragPreviewRef.current = preview
    setSelectedId(widget.id)
    setDragPreview(preview)
    setDragActive(true)
    return true
  }

  function beginMove(event, widget) {
    if (!editMode || event.button !== 0) return
    if (event.target instanceof Element && event.target.closest('.kds-dash-resize-handle')) return
    if (event.target instanceof Element && event.target.closest('button,a,input,select,textarea')) return
    const tile = tiles.find((item) => item.id === widget.id)
    startDrag(event, widget, tile, 'move')
  }

  function beginResize(event, widget, handle) {
    if (!editMode || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const tile = tiles.find((item) => item.id === widget.id)
    startDrag(event, widget, tile, 'resize', handle)
  }

  commitDragRef.current = (session, layout) => {
    const origin = session.origin
    if (layout.x === origin.x && layout.y === origin.y && layout.w === origin.w && layout.h === origin.h) return
    commitWidgetLayout(session.id, layout)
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

  function setDashboardFilter(field, value) {
    if (!activeDashboard) return
    const next = { ...(activeDashboard.filterState || {}) }
    if (value == null || value === '') delete next[field]
    else next[field] = String(value)
    patchDashboard({ filterState: next })
  }
  function resetDashboardFilters() {
    if (!activeDashboard) return
    patchDashboard({ filterState: {} })
  }
  function openFilterMenu(event, filter) {
    const rect = event.currentTarget?.getBoundingClientRect?.()
    setFilterMenu({
      x: Math.round(rect ? rect.left : 24),
      y: Math.round(rect ? rect.bottom + 6 : 64),
      filter,
    })
  }
  function buildFilterMenuItems(filter) {
    const raw = filterState?.[filter.field]
    const selected = raw != null && filter.values.includes(String(raw)) ? String(raw) : ''
    const items = [{ heading: filter.label }]
    items.push({
      label: filter.allLabel || tr('dashFilterAll'),
      icon: selected ? undefined : 'check',
      primary: !selected,
      onSelect: () => setDashboardFilter(filter.field, ''),
    })
    items.push({ separator: true })
    for (const value of filter.values) {
      const active = selected === value
      items.push({
        label: value,
        icon: active ? 'check' : undefined,
        primary: active,
        onSelect: () => setDashboardFilter(filter.field, value),
      })
    }
    return items
  }

  async function optimizeWithDsh() {
    if (!activeDashboard || !widgets.length) return
    const rows = Math.max(6, canvasRows(tiles), ...tiles.map((tile) => Math.ceil((tile.y || 0) + (tile.h || 1))))
    // Persist the current filter/layout edits before asking the agent to read
    // and rewrite the same dashboard, so it never optimizes a stale snapshot.
    await flushSave()
    await askAI(tr('dshOptimizeDashboardPrompt', { id: activeDashboard.id, cols: canvas.cols, rows }))
  }

  if (!activeDashboard) {
    return (
      <>
        <style>{dashboardCss}</style>
        <div className="kds-view kds-view-center">
          <Empty icon="dashboard" title={tr('dashEmptyTitle')} action={<ActionMenuButton action="newDashboard" menuTitle={tr('newDashboard')} onManual={createDashboard} kind="primary" icon="plus">{tr('newDashboard')}</ActionMenuButton>}>{tr('dashEmptyBody')}</Empty>
        </div>
      </>
    )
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
  const draggingWidgetId = dragActive ? dragPreview?.id : null

  return (
    <>
      <style>{dashboardCss}</style>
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
            <div className="kds-toolbar-actions">
              <Button size="sm" kind="ghost" icon="sparkles" data-tour="dsh-optimize" onClick={optimizeWithDsh} disabled={!widgets.length || Boolean(agentPending)} title={tr('dshOptimizeLayout')}>
                {agentPending ? <Spinner /> : null}{agentPending ? tr('agentSending') : tr('dshOptimizeLayout')}
              </Button>
              <Button size="sm" kind="ghost" icon="refresh" onClick={arrangeAll} disabled={!widgets.length} title={tr('autoArrange')}>{tr('autoArrange')}</Button>
              <Button size="sm" kind="ghost" icon="edit" aria-pressed={editMode} onClick={() => { setEditMode((v) => !v); setSelectedId(null); setFilterMenu(null) }}>{editMode ? tr('preview') : tr('layout')}</Button>
              <ActionMenuButton action="addWidget" menuTitle={tr('addWidget')} onManual={() => setAddOpen(true)} size="sm" kind="primary" icon="plus">{tr('addWidget')}</ActionMenuButton>
            </div>
          </div>
          {editMode ? (
            <div className="kds-dash-subbar">
              <span className="kds-dash-drag-hint"><Icon name="edit" size={12} /><span>{tr('dashboardDragHint')}</span></span>
              {selected ? (
                <>
                  <span className="kds-dash-subbar-sep" aria-hidden="true" />
                  <span className="kds-toolbar-label kds-dash-selected-name" title={selected.title || widgetDefaultTitle(selected, doc, tr)}>{selected.title || widgetDefaultTitle(selected, doc, tr)}</span>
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
                </>
              ) : null}
            </div>
          ) : null}
          {filterDefs.length ? (
            <div className="kds-dash-filters" role="region" aria-label={tr('dashFilters')} data-tour="dashboard-filters">
              <div className="kds-dash-filters-title"><span className="kds-dash-filters-mark"><Icon name="filter" size={12} /></span><span>{tr('dashFilters')}</span></div>
              <div className="kds-dash-filters-list">
                {filterDefs.map((filter) => {
                  const raw = filterState?.[filter.field]
                  const value = raw != null && filter.values.includes(String(raw)) ? String(raw) : ''
                  const label = value || filter.allLabel || tr('dashFilterAll')
                  const open = filterMenu?.filter?.field === filter.field
                  return (
                    <button
                      key={filter.field}
                      type="button"
                      className={`kds-dash-filter-trigger ${value ? 'is-active' : ''} ${open ? 'is-open' : ''}`}
                      onClick={(event) => openFilterMenu(event, filter)}
                      aria-haspopup="menu"
                      aria-expanded={open}
                      aria-label={`${filter.label}: ${label}`}
                      title={`${filter.label}: ${label}`}
                    >
                      <span className="kds-dash-filter-name">{filter.label}</span>
                      <span className="kds-dash-filter-value">{label}</span>
                      <Icon name="chevron" size={12} />
                    </button>
                  )
                })}
              </div>
              <div className="kds-toolbar-spacer" />
              {activeFilterCount ? (
                <>
                  <span className="kds-dash-filters-status is-active" aria-live="polite" title={filterSummary}>
                    <strong>{tr('dashFilterActiveCount', { count: activeFilterCount })}</strong>
                    <span>{filterSummary}</span>
                  </span>
                  <button type="button" className="kds-dash-filters-reset" onClick={resetDashboardFilters} title={tr('dashFilterReset')}>
                    <Icon name="close" size={11} /><span>{tr('dashFilterReset')}</span>
                  </button>
                </>
              ) : (
                <span className="kds-dash-filters-hint">{tr('dashFilterHint')}</span>
              )}
            </div>
          ) : null}
          {dataError ? <div className="kds-pad"><ErrorNote action={<Button size="sm" onClick={() => window.location.reload()}>{tr('reload')}</Button>}>{dataError}</ErrorNote></div> : null}
          {loadingQueries && !neededQueryIds.every((id) => results.has(id)) ? <div className="kds-dash-loading"><Spinner /><span>{tr('loadingDashboardData')}</span></div> : null}
          {!widgets.length ? (
            <div className="kds-view-center">
              <Empty icon="dashboard" title={tr('dashNoWidgetsTitle')} action={<ActionMenuButton action="addWidget" menuTitle={tr('addWidget')} onManual={() => setAddOpen(true)} kind="primary" icon="plus">{tr('addWidget')}</ActionMenuButton>}>{tr('dashNoWidgetsBody')}</Empty>
            </div>
          ) : (
            <div className="kds-dash-scroll">
              <div ref={canvasRef} className="kds-dash-canvas" style={canvasStyle} onClick={(e) => { if (e.target === e.currentTarget && !dragActive) setSelectedId(null) }}>
                {widgets.map((w) => {
                  const tile = tiles.find((item) => item.id === w.id) || normalizeTile({ ...(w.layout || {}), type: w.type }, canvas, w.type)
                  const style = w.style || {}
                  const isSelected = editMode && selectedId === w.id
                  const isDragging = draggingWidgetId === w.id
                  const widgetTitle = w.title || widgetDefaultTitle(w, doc, tr)
                  return (
                    <div
                      key={w.id}
                      data-kds-kind="dashboard_widget"
                      data-kds-id={w.id}
                      data-kds-title={widgetTitle}
                      className={`kds-dash-widget ${isSelected ? 'is-selected' : ''} ${editMode ? 'is-edit' : ''} ${isDragging ? 'is-dragging' : ''} ${style.hideHeader && !editMode ? 'kds-widget-bare' : ''}`}
                      style={{ gridColumn: `${tile.x + 1} / span ${tile.w}`, gridRow: `${tile.y + 1} / span ${tile.h}`, accentColor: style.accent || undefined, background: style.fill || undefined, borderRadius: style.radius != null ? `${style.radius}px` : undefined, textAlign: style.align || undefined }}
                      title={editMode ? tr('dashboardWidgetA11y', { title: widgetTitle }) : undefined}
                      role={editMode ? 'group' : undefined}
                      aria-label={editMode ? tr('dashboardWidgetA11y', { title: widgetTitle }) : undefined}
                      tabIndex={editMode ? 0 : undefined}
                      onFocus={(event) => { if (editMode && event.target === event.currentTarget) setSelectedId(w.id) }}
                      onKeyDown={(event) => {
                        if (!editMode || event.target !== event.currentTarget) return
                        const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
                        if (!delta) return
                        event.preventDefault()
                        if (event.shiftKey) resizeWidget(w.id, delta[0], delta[1])
                        else moveWidget(w.id, delta[0], delta[1])
                      }}
                      onPointerDown={(event) => beginMove(event, w)}
                      onClick={() => { if (editMode) setSelectedId(w.id) }}
                      onDoubleClick={() => { if (editMode) { setSelectedId(w.id); setSettingsWidget(w) } }}
                    >
                      <div className="kds-widget-head">
                        <div className="kds-widget-title-wrap"><span className="kds-widget-title">{w.title || widgetDefaultTitle(w, doc, tr)}</span>{w.subtitle || w.style?.subtitle ? <span className="kds-widget-subtitle">{w.subtitle || w.style?.subtitle}</span> : null}</div>
                        {editMode ? <span className="kds-widget-drag-hint"><Icon name="more" size={15} /></span> : null}
                      </div>
                      <div className="kds-widget-body">
                        {w.type === 'chart' ? <DashboardChart widget={w} doc={doc} results={results} height={Math.max(150, Math.round(tile.h * (canvas.rowHeight + canvas.gap) - 54))} tr={tr} t={t} filters={filterDefs} filterState={filterState} /> : null}
                        {w.type === 'pivot' ? <DashboardPivot widget={w} doc={doc} results={results} canvas={canvas} tile={tile} tr={tr} filters={filterDefs} filterState={filterState} /> : null}
                        {w.type === 'kpi' ? <DashboardKpi widget={w} doc={doc} results={results} tr={tr} filters={filterDefs} filterState={filterState} /> : null}
                        {w.type === 'text' ? <DashboardText widget={w} /> : null}
                      </div>
                      {isSelected ? RESIZE_HANDLES.map((handle) => (
                        <span
                          key={handle}
                          className={`kds-dash-resize-handle is-${handle}`}
                          aria-hidden="true"
                          role="presentation"
                          onPointerDown={(event) => beginResize(event, w, handle)}
                        />
                      )) : null}
                    </div>
                  )
                })}
                {dragPreview?.layout ? (
                  <div className="kds-dash-drag-preview" aria-hidden="true" style={{ gridColumn: `${dragPreview.layout.x + 1} / span ${dragPreview.layout.w}`, gridRow: `${dragPreview.layout.y + 1} / span ${dragPreview.layout.h}` }}>
                    <span>{dragPreview.layout.w} × {dragPreview.layout.h}</span>
                  </div>
                ) : null}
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
      {filterMenu ? (
        <ContextMenu
          x={filterMenu.x}
          y={filterMenu.y}
          items={buildFilterMenuItems(filterMenu.filter)}
          label={tr('dashFilters')}
          onClose={() => setFilterMenu(null)}
        />
      ) : null}
    </>
  )
}

function widgetDefaultTitle(w, doc, tr) {
  if (w.type === 'chart') return (doc.charts || []).find((c) => c.id === w.refId)?.name || tr('chartWidget')
  if (w.type === 'pivot') return (doc.pivots || []).find((p) => p.id === w.refId)?.name || tr('pivotWidget')
  if (w.type === 'kpi') return w.kpi?.label || tr('kpiWidget')
  return w.type
}

function DashboardChart({ widget, doc, results, height, tr, t, filters, filterState }) {
  const chart = (doc.charts || []).find((c) => c.id === widget.refId)
  if (!chart) return <div className="kds-widget-empty">{tr('widgetMissingChart')}</div>
  const result = results.get(chart.queryId) || null
  let pivotTable = null, pivotQueryId = null
  if (chart.pivotId) {
    const pivot = (doc.pivots || []).find((p) => p.id === chart.pivotId)
    pivotQueryId = pivot?.queryId || null
    const raw = pivotQueryId ? filterResultByDashboard(results.get(pivotQueryId), filters, filterState) : null
    if (pivot && raw) { try { pivotTable = computePivotData(pivot, raw, { aggLabel: (agg) => tr('agg_' + agg) }) } catch { pivotTable = null } }
  }
  const chartResult = chart.pivotId ? results.get(pivotQueryId) : result
  const filteredResult = filterResultByDashboard(chartResult, filters, filterState)
  const data = chartDataForView(chart, { result: filteredResult, pivotTable, totalLabel: tr('total') })
  if (!data.categories?.length || !data.series?.length) return <div className="kds-widget-empty">{tr('widgetNoChartData')}</div>
  return <ChartHost chart={{ ...chart, ...(widget.style || {}), compact: true, title: '', valueFormat: chart.valueFormat || chart.numberFormat || 'auto' }} data={data} height={height} />
}

function DashboardPivot({ widget, doc, results, canvas, tile, tr, filters, filterState }) {
  const pivot = (doc.pivots || []).find((p) => p.id === widget.refId)
  if (!pivot) return <div className="kds-widget-empty">{tr('widgetMissingPivot')}</div>
  const result = filterResultByDashboard(results.get(pivot.queryId), filters, filterState)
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

function DashboardKpi({ widget, doc, results, tr, filters, filterState }) {
  const kpi = widget.kpi || {}
  const queryId = widget.queryId || kpi.queryId
  const result = filterResultByDashboard(results.get(queryId), filters, filterState)
  if (!result || !kpi.field) return <div className="kds-widget-empty">{tr('widgetNoKpiData')}</div>
  if (!result.rows?.length) return <div className="kds-widget-empty">{tr('widgetNoData')}</div>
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
