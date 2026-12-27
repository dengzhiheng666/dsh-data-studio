import { useEffect, useMemo, useState } from 'react'
import { Button, Empty, ErrorNote, Icon, Modal, NameField, Pill, Select, Spinner, TextInput } from '../ui.jsx'
import { useStudio, uid, nowIso, defaultChart } from '../studio-context.js'
import { chartDataForView, computePivotData, columnKindMap, AGGREGATIONS } from '../../shared/analytics.js'
import { TYPES, PALETTES, typeIcon } from '../../shared/charts.js'
import { chartProfile, chartLabelDefault } from '../../shared/chart-options.js'
import ChartHost from '../ChartHost.jsx'
import PivotFieldBoard from '../PivotFieldBoard.jsx'
import { useSideDock, DockToggle } from '../SideDock.jsx'
import ActionMenuButton from '../ActionMenuButton.jsx'

const AGG_LABEL = { sum: 'Sum', avg: 'Average', count: 'Count', min: 'Min', max: 'Max', countDistinct: 'Distinct' }
const NUMBER_FORMATS = ['auto', 'number', 'compact', 'percent', 'currency']

export default function ChartView() {
  const studio = useStudio()
  const [dockCollapsed, toggleDock] = useSideDock('chart')
  const { doc, update, invoke, flushSave, tr, t, pushToast, getCachedResult, cacheResult, isZh, lang } = studio
  const charts = doc.charts || []
  const pivots = doc.pivots || []
  const queries = doc.queries || []
  const activeChart = charts.find((c) => c.id === doc.settings?.activeChartId) || charts[0] || null
  const linkedPivot = activeChart?.pivotId ? pivots.find((p) => p.id === activeChart.pivotId) || null : null
  const activeQuery = queries.find((q) => q.id === (linkedPivot?.queryId || activeChart?.queryId || doc.settings?.activeQueryId)) || queries[0] || null
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [pivotFieldsOpen, setPivotFieldsOpen] = useState(false)

  useEffect(() => {
    let alive = true
    if (!activeQuery) { setResult(null); return }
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

  function patchChart(patch) {
    if (!activeChart) return
    update((prev) => ({ ...prev, charts: (prev.charts || []).map((c) => c.id === activeChart.id ? { ...c, ...patch, updatedAt: nowIso() } : c) }))
  }

  function patchLinkedPivot(patch) {
    if (!linkedPivot) return
    update((prev) => ({ ...prev, pivots: (prev.pivots || []).map((p) => p.id === linkedPivot.id ? { ...p, ...patch } : p) }))
  }

  function createChart() {
    if (!queries.length) { pushToast(tr('needQueryFirst'), 'info'); return }
    const chart = { ...defaultChart(), name: `Chart ${charts.length + 1}`, queryId: activeQuery?.id || queries[0]?.id || '' }
    update((prev) => ({ ...prev, charts: [...(prev.charts || []), chart], settings: { ...(prev.settings || {}), activeChartId: chart.id } }))
  }
  function duplicateChart() {
    if (!activeChart) return
    const copy = { ...structuredClone(activeChart), id: uid('chart'), name: `${activeChart.name || 'Chart'} copy`, createdAt: nowIso(), updatedAt: nowIso() }
    update((prev) => ({ ...prev, charts: [...(prev.charts || []), copy], settings: { ...(prev.settings || {}), activeChartId: copy.id } }))
  }
  function deleteChart() {
    if (!activeChart || !window.confirm(tr('confirmDeleteChart'))) return
    update((prev) => {
      const list = (prev.charts || []).filter((c) => c.id !== activeChart.id)
      const settings = { ...(prev.settings || {}) }
      if (settings.activeChartId === activeChart.id) settings.activeChartId = list[0]?.id || null
      return { ...prev, charts: list, settings }
    })
  }

  function setMode(mode) {
    if (mode === 'pivot') {
      const pivot = pivots.find((p) => p.id === activeChart.pivotId) || pivots[0]
      if (!pivot) { pushToast(tr('needPivotFirst'), 'info'); return }
      patchChart({ pivotId: pivot.id, queryId: linkedPivot?.queryId || activeQuery?.id || '' })
    } else {
      patchChart({ pivotId: '', queryId: activeQuery?.id || queries[0]?.id || '' })
    }
  }

  useEffect(() => {
    if (!activeChart || activeChart.pivotId || !result) return
    const nums = columns.filter((c) => kinds[c] === 'num')
    const dims = columns.filter((c) => kinds[c] !== 'num')
    if ((!activeChart.x && dims.length) || (!activeChart.value && nums.length)) {
      patchChart({ x: activeChart.x || dims[0] || columns[0] || '', value: activeChart.value || nums[0] || columns[1] || '', agg: activeChart.agg || 'sum' })
    }
  }, [activeChart?.id, activeChart?.pivotId, result])

  async function refreshResult() {
    if (!activeQuery) return
    setLoading(true); setError('')
    try {
      const res = await invoke('query.run', { queryId: activeQuery.id, limit: 1000 })
      setResult(res); cacheResult(activeQuery.id, res)
    } catch (err) { setError(String(err?.message ?? err)); setResult(null) } finally { setLoading(false) }
  }

  const pivotTable = useMemo(() => {
    if (!linkedPivot || !result) return null
    try { return computePivotData(linkedPivot, result, { aggLabel: (agg) => tr('agg_' + agg) }) } catch { return null }
  }, [linkedPivot, result, lang])

  const chartData = useMemo(() => {
    if (!activeChart) return { categories: [], series: [] }
    try { return chartDataForView(activeChart, { result, pivotTable, totalLabel: tr('total') }) } catch (e) { return { categories: [], series: [], error: String(e?.message ?? e) } }
  }, [activeChart, result, pivotTable, tr])

  if (!queries.length) {
    return <div className="kds-view kds-view-center"><Empty icon="chart" title={tr('chartNoQueryTitle')} action={<Button kind="primary" onClick={() => update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeTab: 'sql' } }))}>{tr('goToSql')}</Button>}>{tr('chartNoQueryBody')}</Empty></div>
  }
  if (!activeChart) {
    return <div className="kds-view kds-view-center"><Empty icon="chart" title={tr('chartEmptyTitle')} action={<ActionMenuButton action="newChart" menuTitle={tr('newChart')} onManual={createChart} kind="primary" icon="plus">{tr('newChart')}</ActionMenuButton>}>{tr('chartEmptyBody')}</Empty></div>
  }

  const usePivot = !!activeChart.pivotId
  const activeChartType = TYPES.find((type) => type.id === activeChart.type) || TYPES[0]
  const profile = chartProfile(activeChart.type)
  const chartHasReference = profile.reference && !(activeChart.stacked === true && ['bar', 'hbar', 'area'].includes(activeChart.type))
  const chartTypeName = (type) => isZh ? tr('charttype_' + (type?.id || 'bar')) : (type?.label || type?.id || '')
  const mergedChartConfig = {
    ...activeChart, title: activeChart.title || activeChart.name || '',
    valueFormat: activeChart.valueFormat || activeChart.numberFormat || 'auto',
    compact: false,
  }

  return (
    <>
    <div className="kds-view kds-chart-view kds-right-dock-view" data-tour="chart-view">
      <aside className={`kds-view-side kds-chart-side kds-right-dock ${dockCollapsed ? 'is-collapsed' : ''}`}>
        <div className="kds-side-head"><div className="kds-side-title">{tr('chartSettings')}</div><DockToggle collapsed={dockCollapsed} onToggle={toggleDock} label={tr('chartSettings')} tr={tr} /></div>
        <div className="kds-chart-config-scroll">
          <div className="kds-config-section">
            <div className="kds-config-label">{tr('dataSourceMode')}</div>
            <div className="kds-mode-switch">
              <button type="button" className={!usePivot ? 'is-active' : ''} onClick={() => setMode('query')}>{tr('independentQuery')}</button>
              <button type="button" className={usePivot ? 'is-active' : ''} onClick={() => setMode('pivot')} disabled={!pivots.length}>{tr('linkedPivot')}</button>
            </div>
          </div>
          {usePivot ? (
            <div className="kds-config-section">
              <label className="kds-config-field"><span>{tr('pivotDataset')}</span><Select value={activeChart.pivotId} onChange={(e) => { const p = pivots.find((x) => x.id === e.target.value); patchChart({ pivotId: e.target.value, queryId: p?.queryId || activeChart.queryId || '' }) }}>{pivots.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></label>
              <label className="kds-config-field"><span>{tr('measure')}</span><Select value={activeChart.measure || ''} onChange={(e) => patchChart({ measure: e.target.value })}><option value="">{tr('allMeasures')}</option>{pivotTable?.measureCols?.map((m) => <option key={m.label} value={m.label}>{m.label}</option>) || []}</Select></label>
              <Button size="sm" kind="primary" icon="edit" className="kds-pivot-fields-btn" onClick={() => setPivotFieldsOpen(true)} disabled={!linkedPivot}>{tr('pivotFields')}</Button>
            </div>
          ) : (
            <div className="kds-config-section">
              <label className="kds-config-field"><span>{tr('dataset')}</span><Select value={activeChart.queryId || activeQuery?.id || ''} onChange={(e) => patchChart({ queryId: e.target.value, x: '', value: '', series: '' })}>{queries.map((q) => <option key={q.id} value={q.id}>{q.name || q.id}</option>)}</Select></label>
              <div className="kds-config-grid">
                <label className="kds-config-field"><span>X</span><Select value={activeChart.x || ''} onChange={(e) => patchChart({ x: e.target.value })}><option value="">—</option>{columns.map((c) => <option key={c} value={c}>{c}</option>)}</Select></label>
                <label className="kds-config-field"><span>Y</span><Select value={activeChart.value || ''} onChange={(e) => patchChart({ value: e.target.value })}><option value="">—</option>{columns.map((c) => <option key={c} value={c}>{c}</option>)}</Select></label>
                <label className="kds-config-field"><span>{tr('aggregation')}</span><Select value={activeChart.agg || 'sum'} onChange={(e) => patchChart({ agg: e.target.value })}>{AGGREGATIONS.map((agg) => <option key={agg} value={agg}>{tr('agg_' + agg)}</option>)}</Select></label>
                <label className="kds-config-field"><span>{tr('series')}</span><Select value={activeChart.series || ''} onChange={(e) => patchChart({ series: e.target.value })}><option value="">{tr('none')}</option>{columns.map((c) => <option key={c} value={c}>{c}</option>)}</Select></label>
              </div>
            </div>
          )}

          <div className="kds-config-section">
            <div className="kds-config-label kds-chart-type-heading">
              <span>{tr('chartType')}</span>
              <span className="kds-chart-type-current">{chartTypeName(activeChartType)}</span>
            </div>
            <div className="kds-chart-type-grid">
              {TYPES.map((type) => (
                <button key={type.id} type="button" title={`${chartTypeName(type)}${type.hint ? ` — ${type.hint}` : ''}`} aria-label={chartTypeName(type)} aria-pressed={activeChart.type === type.id} className={`kds-chart-type ${activeChart.type === type.id ? 'is-active' : ''}`} onClick={() => patchChart({ type: type.id })}>
                  <span className="kds-chart-type-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: typeIcon(type.id) }} />
                </button>
              ))}
            </div>
          </div>

          <div className="kds-config-section">
            <div className="kds-config-label">{tr('chartSectionTitle')}</div>
            <label className="kds-config-field"><span>{tr('title')}</span><TextInput value={activeChart.title || ''} placeholder={activeChart.name || ''} onChange={(e) => patchChart({ title: e.target.value })} /></label>
            <label className="kds-config-field"><span>{tr('subtitle')}</span><TextInput value={activeChart.subtitle || ''} placeholder={tr('subtitle')} onChange={(e) => patchChart({ subtitle: e.target.value })} /></label>
            <div className="kds-config-grid">
              {profile.palette ? <label className="kds-config-field"><span>{tr('palette')}</span><Select value={activeChart.palette || ''} onChange={(e) => patchChart({ palette: e.target.value })}><option value="">{tr('defaultPalette')}</option>{PALETTES.map((p) => <option key={p.id} value={p.id}>{p.label || p.id}</option>)}</Select></label> : null}
              {!profile.sankey ? <label className="kds-config-field"><span>{tr('numberFormat')}</span><Select value={activeChart.valueFormat || activeChart.numberFormat || 'auto'} onChange={(e) => patchChart({ valueFormat: e.target.value })}>{NUMBER_FORMATS.map((f) => <option key={f} value={f}>{tr('fmt_' + f)}</option>)}</Select></label> : null}
              {!profile.sankey ? <label className="kds-config-field"><span>{tr('chartDecimals')}</span><Select value={String(activeChart.decimals ?? 'auto')} onChange={(e) => patchChart({ decimals: e.target.value === 'auto' ? 'auto' : Number(e.target.value) })}><option value="auto">{tr('chartAuto')}</option>{[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</Select></label> : null}
            </div>
          </div>

          {(profile.legend || profile.labels || profile.stacked || profile.smooth || profile.grid || profile.axes) ? (
            <div className="kds-config-section">
              <div className="kds-config-label">{tr('chartSectionLegend')}</div>
              <div className="kds-check-grid">
                {profile.legend ? <label className="kds-check"><input type="checkbox" checked={activeChart.showLegend !== false} onChange={(e) => patchChart({ showLegend: e.target.checked })} /><span>{tr('legend')}</span></label> : null}
                {profile.labels ? <label className="kds-check"><input type="checkbox" checked={activeChart.type === 'waterfall' ? activeChart.showLabels !== false : activeChart.showLabels === undefined ? chartLabelDefault(activeChart.type) : activeChart.showLabels === true} onChange={(e) => patchChart({ showLabels: e.target.checked })} /><span>{tr('dataLabels')}</span></label> : null}
                {profile.stacked ? <label className="kds-check"><input type="checkbox" checked={activeChart.stacked === true} onChange={(e) => patchChart({ stacked: e.target.checked })} /><span>{tr('stacked')}</span></label> : null}
                {profile.smooth ? <label className="kds-check"><input type="checkbox" checked={activeChart.smooth === true} onChange={(e) => patchChart({ smooth: e.target.checked })} /><span>{tr('smooth')}</span></label> : null}
                {profile.grid ? <label className="kds-check"><input type="checkbox" checked={activeChart.showGrid !== false} onChange={(e) => patchChart({ showGrid: e.target.checked })} /><span>{tr('chartShowGrid')}</span></label> : null}
              </div>
              {profile.legendPosition ? <label className="kds-config-field"><span>{tr('chartLegendPosition')}</span><Select value={activeChart.legendPosition === 'bottom' ? 'bottom' : 'top'} onChange={(e) => patchChart({ legendPosition: e.target.value })}><option value="top">{tr('chartLegendTop')}</option><option value="bottom">{tr('chartLegendBottom')}</option></Select></label> : null}
              {profile.axes ? (
                <div className="kds-config-grid">
                  <label className="kds-config-field"><span>{tr('chartXAxisTitle')}</span><TextInput value={activeChart.xAxisTitle || ''} placeholder="X" onChange={(e) => patchChart({ xAxisTitle: e.target.value })} /></label>
                  <label className="kds-config-field"><span>{tr('chartYAxisTitle')}</span><TextInput value={activeChart.yAxisTitle || ''} placeholder="Y" onChange={(e) => patchChart({ yAxisTitle: e.target.value })} /></label>
                </div>
              ) : null}
            </div>
          ) : null}

          {(profile.sort || profile.topN) ? (
            <div className="kds-config-section">
              <div className="kds-config-label">{tr('chartSectionSort')}</div>
              <div className="kds-config-grid">
                {profile.sort ? <label className="kds-config-field"><span>{tr('chartSort')}</span><Select value={activeChart.sort || 'none'} onChange={(e) => patchChart({ sort: e.target.value })}><option value="none">{tr('chartSortNone')}</option><option value="asc">{tr('chartSortAsc')}</option><option value="desc">{tr('chartSortDesc')}</option></Select></label> : null}
                {profile.topN ? <label className="kds-config-field"><span>{tr('chartTopN')}</span><TextInput type="number" min="1" step="1" value={activeChart.topN || ''} placeholder={tr('chartTopNPlaceholder')} onChange={(e) => patchChart({ topN: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} /></label> : null}
              </div>
              {profile.topN && Number(activeChart.topN) > 0 ? <label className="kds-check"><input type="checkbox" checked={activeChart.otherBucket !== false} onChange={(e) => patchChart({ otherBucket: e.target.checked })} /><span>{tr('chartOtherBucket')}</span></label> : null}
            </div>
          ) : null}

          {(chartHasReference || profile.trendline) ? (
            <div className="kds-config-section">
              <div className="kds-config-label">{tr('chartSectionReference')}</div>
              {chartHasReference ? (
                <>
                  <label className="kds-config-field"><span>{tr('chartReferenceLine')}</span><Select value={activeChart.referenceMode || 'off'} onChange={(e) => patchChart({ referenceMode: e.target.value })}><option value="off">{tr('chartReferenceOff')}</option>{!['histogram', 'waterfall'].includes(activeChart.type) ? <option value="average">{tr('chartReferenceAverage')}</option> : null}<option value="custom">{tr('chartReferenceCustom')}</option></Select></label>
                  {activeChart.referenceMode === 'custom' ? <label className="kds-config-field"><span>{tr('chartReferenceValue')}</span><TextInput type="number" step="any" value={activeChart.referenceValue ?? ''} onChange={(e) => patchChart({ referenceValue: e.target.value })} /></label> : null}
                  {activeChart.referenceMode && activeChart.referenceMode !== 'off' ? <label className="kds-config-field"><span>{tr('chartReferenceLabel')}</span><TextInput value={activeChart.referenceLabel || ''} placeholder={activeChart.referenceMode === 'average' ? tr('chartAverageLabel') : tr('chartReferenceTarget')} onChange={(e) => patchChart({ referenceLabel: e.target.value })} /></label> : null}
                </>
              ) : null}
              {profile.trendline ? <label className="kds-check"><input type="checkbox" checked={activeChart.trendline === true} onChange={(e) => patchChart({ trendline: e.target.checked })} /><span>{tr('chartTrendline')}</span></label> : null}
            </div>
          ) : null}

          {(profile.bins || profile.donut || profile.waterfall || profile.box || profile.heatmap || profile.radar || profile.gauge || profile.bubble || profile.sankey) ? (
            <div className="kds-config-section">
              <div className="kds-config-label">{tr('chartSectionSpecific')}</div>
              {profile.bins ? <label className="kds-config-field"><span>{tr('chartBins')} <em className="kds-config-hint">{tr('chartBinsHint')}</em></span><TextInput type="number" min="0" max="24" value={activeChart.bins ?? 0} onChange={(e) => patchChart({ bins: Math.max(0, Math.min(24, Number(e.target.value) || 0)) })} /></label> : null}
              {profile.donut ? (
                <>
                  <label className="kds-config-field"><span>{tr('chartDonutInner')}</span><Select value={String(activeChart.donutInner ?? 0.62)} onChange={(e) => patchChart({ donutInner: Number(e.target.value) })}>{[0.45, 0.55, 0.62, 0.7, 0.78].map((n) => <option key={n} value={n}>{Math.round(n * 100)}%</option>)}</Select></label>
                  <label className="kds-check"><input type="checkbox" checked={activeChart.donutCenter !== false} onChange={(e) => patchChart({ donutCenter: e.target.checked })} /><span>{tr('chartDonutCenter')}</span></label>
                </>
              ) : null}
              {profile.waterfall ? (
                <>
                  <label className="kds-check"><input type="checkbox" checked={activeChart.waterfallTotal !== false} onChange={(e) => patchChart({ waterfallTotal: e.target.checked })} /><span>{tr('chartWaterfallTotal')}</span></label>
                  <label className="kds-check"><input type="checkbox" checked={activeChart.waterfallBase === true} onChange={(e) => patchChart({ waterfallBase: e.target.checked })} /><span>{tr('chartWaterfallBase')}</span></label>
                  <div className="kds-config-grid">
                    <label className="kds-config-field"><span>{tr('chartWaterfallRise')}</span><input className="kds-color-input" type="color" value={activeChart.waterfallRise || '#4c9f70'} onChange={(e) => patchChart({ waterfallRise: e.target.value })} aria-label={tr('chartWaterfallRise')} /></label>
                    <label className="kds-config-field"><span>{tr('chartWaterfallFall')}</span><input className="kds-color-input" type="color" value={activeChart.waterfallFall || '#d8675c'} onChange={(e) => patchChart({ waterfallFall: e.target.value })} aria-label={tr('chartWaterfallFall')} /></label>
                  </div>
                  <div className="kds-config-label">{tr('chartWaterfallYRange')}</div>
                  <div className="kds-config-grid">
                    <label className="kds-config-field"><span>{tr('chartWaterfallYMin')}</span><TextInput type="number" step="any" value={activeChart.waterfallYMin ?? ''} placeholder={tr('chartAuto')} onChange={(e) => patchChart({ waterfallYMin: e.target.value === '' ? '' : Number(e.target.value) })} /></label>
                    <label className="kds-config-field"><span>{tr('chartWaterfallYMax')}</span><TextInput type="number" step="any" value={activeChart.waterfallYMax ?? ''} placeholder={tr('chartAuto')} onChange={(e) => patchChart({ waterfallYMax: e.target.value === '' ? '' : Number(e.target.value) })} /></label>
                  </div>
                  <div className="kds-form-hint">{tr('chartWaterfallYHint')}</div>
                  {activeChart.waterfallYMin !== '' && activeChart.waterfallYMin != null && activeChart.waterfallYMax !== '' && activeChart.waterfallYMax != null && Number(activeChart.waterfallYMin) >= Number(activeChart.waterfallYMax) ? (
                    <div className="kds-form-hint kds-form-hint-warn" role="status">{tr('chartWaterfallYInvalid')}</div>
                  ) : null}
                  {(activeChart.waterfallYMin !== '' && activeChart.waterfallYMin != null) || (activeChart.waterfallYMax !== '' && activeChart.waterfallYMax != null) ? (
                    <div style={{ marginTop: 6 }}><Button size="sm" kind="ghost" icon="refresh" onClick={() => patchChart({ waterfallYMin: '', waterfallYMax: '' })}>{tr('chartWaterfallYReset')}</Button></div>
                  ) : null}
                </>
              ) : null}
              {profile.box ? (
                <div className="kds-check-grid">
                  <label className="kds-check"><input type="checkbox" checked={activeChart.boxMean !== false} onChange={(e) => patchChart({ boxMean: e.target.checked })} /><span>{tr('chartBoxMean')}</span></label>
                  <label className="kds-check"><input type="checkbox" checked={activeChart.boxOutliers !== false} onChange={(e) => patchChart({ boxOutliers: e.target.checked })} /><span>{tr('chartBoxOutliers')}</span></label>
                </div>
              ) : null}
              {profile.heatmap ? (
                <div className="kds-check-grid">
                  <label className="kds-check"><input type="checkbox" checked={activeChart.heatmapReverse === true} onChange={(e) => patchChart({ heatmapReverse: e.target.checked })} /><span>{tr('chartHeatmapReverse')}</span></label>
                  <label className="kds-check"><input type="checkbox" checked={activeChart.heatmapLabels !== false} onChange={(e) => patchChart({ heatmapLabels: e.target.checked })} /><span>{tr('chartHeatmapLabels')}</span></label>
                </div>
              ) : null}
              {profile.radar ? <label className="kds-config-field"><span>{tr('chartRadarFill')}</span><Select value={String(activeChart.radarFillOpacity ?? 0.16)} onChange={(e) => patchChart({ radarFillOpacity: Number(e.target.value) })}><option value="0.1">{tr('chartRadarFillLow')}</option><option value="0.18">{tr('chartRadarFillMedium')}</option><option value="0.3">{tr('chartRadarFillHigh')}</option></Select></label> : null}
              {profile.gauge ? (
                <div className="kds-config-grid">
                  <label className="kds-config-field"><span>{tr('chartGaugeMin')}</span><TextInput type="number" step="any" value={activeChart.gaugeMin ?? 0} onChange={(e) => patchChart({ gaugeMin: Number(e.target.value) || 0 })} /></label>
                  <label className="kds-config-field"><span>{tr('gaugeMax')}</span><TextInput type="number" step="any" value={activeChart.gaugeMax ?? 100} onChange={(e) => patchChart({ gaugeMax: Number(e.target.value) || 0 })} /></label>
                  <label className="kds-config-field"><span>{tr('chartGaugeTarget')}</span><TextInput type="number" step="any" value={activeChart.gaugeTarget ?? ''} placeholder="—" onChange={(e) => patchChart({ gaugeTarget: e.target.value })} /></label>
                </div>
              ) : null}
              {profile.bubble ? <label className="kds-check"><input type="checkbox" checked={activeChart.bubbleSizeLegend !== false} onChange={(e) => patchChart({ bubbleSizeLegend: e.target.checked })} /><span>{tr('chartBubbleSizeLegend')}</span></label> : null}
              {profile.sankey ? <label className="kds-config-field"><span>{tr('chartSankeyOpacity')}</span><Select value={String(activeChart.sankeyOpacity ?? 0.32)} onChange={(e) => patchChart({ sankeyOpacity: Number(e.target.value) })}><option value="0.2">20%</option><option value="0.32">32%</option><option value="0.45">45%</option></Select></label> : null}
            </div>
          ) : null}

          {profile.cf ? (
            <div className="kds-config-section">
              <label className="kds-config-field"><span>{tr('chartCfMode')}</span><Select value={activeChart.cfMode || 'off'} onChange={(e) => patchChart({ cfMode: e.target.value })}><option value="off">{tr('chartCfOff')}</option><option value="threshold">{tr('chartCfThreshold')}</option><option value="gradient">{tr('chartCfGradient')}</option></Select></label>
              {activeChart.cfMode === 'threshold' ? (
                <>
                  <div className="kds-config-grid">
                    <label className="kds-config-field"><span>{tr('chartCfThresholdValue')}</span><TextInput type="number" step="any" value={activeChart.cfThreshold ?? ''} placeholder={tr('chartAverageLabel')} onChange={(e) => patchChart({ cfThreshold: e.target.value === '' ? '' : Number(e.target.value) })} /></label>
                  </div>
                  <div className="kds-config-grid">
                    <label className="kds-config-field"><span>{tr('chartCfHighColor')}</span><input className="kds-color-input" type="color" value={activeChart.cfHigh || '#d8675c'} onChange={(e) => patchChart({ cfHigh: e.target.value })} aria-label={tr('chartCfHighColor')} /></label>
                    <label className="kds-config-field"><span>{tr('chartCfLowColor')}</span><input className="kds-color-input" type="color" value={activeChart.cfLow || '#4c9f70'} onChange={(e) => patchChart({ cfLow: e.target.value })} aria-label={tr('chartCfLowColor')} /></label>
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </aside>

      <div className="kds-chart-main">
        <div className="kds-toolbar">
          <Select value={activeChart.id} data-kds-kind="chart" data-kds-id={activeChart.id} data-kds-title={activeChart.name || 'Chart'} onChange={(e) => update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeChartId: e.target.value } }))} aria-label={tr('savedCharts')}>
            {charts.map((c) => <option key={c.id} value={c.id}>{c.name || c.id}</option>)}
          </Select>
          <NameField value={activeChart.name || ''} onChange={(e) => patchChart({ name: e.target.value })} aria-label={tr('chartName')} />
          <ActionMenuButton action="newChart" menuTitle={tr('newChart')} onManual={createChart} size="sm" kind="primary" icon="plus">{tr('newChart')}</ActionMenuButton>
          <Button size="sm" kind="ghost" icon="copy" onClick={duplicateChart}>{tr('duplicate')}</Button>
          <Button size="sm" kind="ghost" icon="trash" onClick={deleteChart}>{tr('delete')}</Button>
          <div className="kds-toolbar-spacer" />
          <Button size="sm" kind="ghost" icon="refresh" onClick={refreshResult} disabled={loading}>{tr('refresh')}</Button>
        </div>
        {error ? <div className="kds-pad"><ErrorNote action={<Button size="sm" onClick={refreshResult}>{tr('retry')}</Button>}>{error}</ErrorNote></div> : null}
        <div className="kds-chart-stage" data-kds-kind="chart" data-kds-id={activeChart.id} data-kds-title={activeChart.name || 'Chart'}>
          {usePivot && !linkedPivot ? <Empty icon="pivot" title={tr('missingPivotTitle')}>{tr('missingPivotBody')}</Empty> : null}
          {chartData.error ? <ErrorNote>{chartData.error}</ErrorNote> : null}
          {loading && !result ? <div className="kds-center-inline"><Spinner /><span>{tr('loadingData')}</span></div> : null}
          {!loading && chartData.categories?.length && chartData.series?.length ? (
            <div className="kds-chart-stage-inner">
              <div className="kds-chart-stage-meta">
                <Pill tone="neutral">{usePivot ? tr('linkedPivot') : tr('independentQuery')}</Pill>
                {activeQuery ? <span><Icon name="sql" size={12} />{activeQuery.name}</span> : null}
                <span>{chartData.categories.length} × {chartData.series.length}</span>
                <div className="kds-toolbar-spacer" />
                <span className="kds-muted">{tr('chartStageHint')}</span>
              </div>
              <ChartHost chart={mergedChartConfig} data={chartData} height={420} showExport filename={activeChart.name || 'chart'} />
            </div>
          ) : (!loading && !chartData.error && !(usePivot && !linkedPivot) ? (
            <Empty icon="chart" title={tr('chartNoDataTitle')}>{tr('chartNoDataBody')}</Empty>
          ) : null)}
        </div>
      </div>
    </div>
    {pivotFieldsOpen && linkedPivot ? (
      <Modal title={tr('pivotFields')} subtitle={tr('pivotFieldsHint')} onClose={() => setPivotFieldsOpen(false)} size="lg">
        <PivotFieldBoard pivot={linkedPivot} columns={columns} kinds={kinds} onPatch={patchLinkedPivot} tr={tr} pushToast={pushToast} modal />
      </Modal>
    ) : null}
    </>
  )
}
