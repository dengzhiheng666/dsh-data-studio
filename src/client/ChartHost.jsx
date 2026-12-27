import { useEffect, useMemo, useRef, useState } from 'react'
import { draw, hideTip, serialize, toPng, STUDIO_LIGHT, STUDIO_DARK } from '../shared/charts.js'
import { chartLabelDefault, prepareChartData } from '../shared/chart-options.js'
import { downloadBlob, downloadText, Icon } from './ui.jsx'
import { useStudio } from './studio-context.js'

function parseColor(value) {
  const raw = String(value || '').trim()
  if (!raw) return null
  let m = raw.match(/^#([0-9a-f]{3,8})$/i)
  if (m) {
    let h = m[1]
    if (h.length === 3) h = h.split('').map((c) => c + c).join('')
    if (h.length >= 6) return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
  }
  m = raw.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i)
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])]
  return null
}

export function readChartTheme(host) {
  const docEl = document.documentElement
  const cs = getComputedStyle(host || docEl)
  const read = (name) => cs.getPropertyValue(name).trim()
  const rootCs = getComputedStyle(docEl)
  const root = (name) => rootCs.getPropertyValue(name).trim()
  const bgBase = read('--dsw-alias-bg-base') || root('--dsw-alias-bg-base') || '#ffffff'
  const rgb = parseColor(bgBase)
  const dark = rgb ? (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) < 120 : false
  return {
    dark,
    text0: read('--dsw-alias-label-primary') || '#1f2937',
    text1: read('--dsw-alias-label-secondary') || '#4b5563',
    text2: read('--dsw-alias-label-secondary') || '#6b7280',
    bg: read('--dsw-alias-bg-layer-1') || bgBase,
    surface: read('--dsw-alias-bg-layer-2') || bgBase,
    border: read('--dsw-alias-border-l1') || (dark ? '#3a4048' : '#e5e7eb'),
    pos: dark ? '#7bc49a' : '#4c9f70',
    neg: dark ? '#f08b82' : '#d8675c',
    warn: dark ? '#f2c66d' : '#d99020',
    total: dark ? '#9dc3e6' : '#3f5f7f',
    chart: dark ? STUDIO_DARK : STUDIO_LIGHT,
  }
}

function safeChartConfig(chart) {
  const c = chart || {}
  const type = c.type || 'bar'
  return {
    type,
    palette: c.palette || '',
    showLegend: c.showLegend !== false,
    showLabels: c.showLabels === undefined ? chartLabelDefault(type) : c.showLabels === true,
    legendPosition: c.legendPosition || 'top',
    showGrid: c.showGrid !== false,
    xAxisTitle: c.xAxisTitle || '',
    yAxisTitle: c.yAxisTitle || '',
    stacked: c.stacked === true,
    compact: c.compact === true,
    title: c.title !== undefined ? c.title : (c.name || ''),
    subtitle: c.subtitle || '',
    valueFormat: c.valueFormat || c.numberFormat || 'auto',
    decimals: c.decimals ?? 'auto',
    sort: c.sort || 'none',
    topN: Number(c.topN) || 0,
    otherBucket: c.otherBucket !== false,
    referenceMode: c.referenceMode || 'off',
    referenceValue: c.referenceValue ?? '',
    referenceLabel: c.referenceLabel || '',
    averageLabel: c.averageLabel || '',
    targetLabel: c.targetLabel || '',
    otherLabel: c.otherLabel || '',
    trendline: c.trendline === true,
    bubbleSizeLegend: c.bubbleSizeLegend !== false,
    smooth: c.smooth === true,
    cfMode: c.cfMode || 'off',
    cfThreshold: c.cfThreshold ?? 0,
    cfHigh: c.cfHigh || '#dc6b5a',
    cfLow: c.cfLow || '#4b9c8c',
    gaugeMax: c.gaugeMax ?? 100,
    gaugeMin: c.gaugeMin ?? 0,
    gaugeTarget: c.gaugeTarget ?? '',
    bins: c.bins ?? 0,
    donutInner: c.donutInner ?? 0.62,
    donutCenter: c.donutCenter !== false,
    boxMean: c.boxMean !== false,
    boxOutliers: c.boxOutliers !== false,
    heatmapLabels: c.heatmapLabels !== false,
    heatmapReverse: c.heatmapReverse === true,
    radarFillOpacity: c.radarFillOpacity ?? 0.16,
    sankeyOpacity: c.sankeyOpacity ?? 0.32,
    waterfallLabels: c.waterfallLabels || null,
    waterfallBase: c.waterfallBase === true,
    waterfallTotal: c.waterfallTotal !== false,
    waterfallRise: c.waterfallRise || '',
    waterfallFall: c.waterfallFall || '',
    waterfallYMin: c.waterfallYMin ?? '',
    waterfallYMax: c.waterfallYMax ?? '',
    lightTheme: false,
  }
}

/** A React host around the vendored SVG chart engine. */
export function ChartHost({ chart, data, height = 300, className = '', showExport = false, filename = 'chart', compact = false }) {
  const hostRef = useRef(null)
  const { ctx, tr } = useStudio()
  const [themeKey, setThemeKey] = useState(0)
  const config = useMemo(() => safeChartConfig({
    ...chart, compact,
    waterfallLabels: {
      increase: tr('wfIncrease'), decrease: tr('wfDecrease'), total: tr('wfTotal'),
      change: tr('wfChange'), runningTotal: tr('wfRunningTotal'),
    },
    averageLabel: tr('chartAverageLabel'),
    targetLabel: tr('chartReferenceTarget'),
    otherLabel: tr('chartOtherLabel'),
  }), [chart, compact, tr])
  const preparedData = useMemo(() => prepareChartData(data || { categories: [], series: [] }, config), [data, config])
  const dataKey = useMemo(() => JSON.stringify({ data: preparedData, config, height }), [preparedData, config, height])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let raf = 0
    let disposed = false
    const render = () => {
      if (disposed) return
      const rect = host.getBoundingClientRect()
      const h = Math.max(140, Math.round(height || rect.height || 300))
      const theme = readChartTheme(host)
      try {
        draw(host, preparedData, config, { height: h, theme })
      } catch (error) {
        // Drawing must never crash the surrounding page; the chart simply stays empty.
        try { console.warn('[dsh-data-studio] chart draw failed', error) } catch {}
      }
    }
    const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render) }
    schedule()
    let ro = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule)
      ro.observe(host)
    }
    const onTheme = () => setThemeKey((x) => x + 1)
    let offTheme = null
    try {
      const themeService = ctx.get('theme')
      if (themeService?.subscribe) { offTheme = themeService.subscribe(onTheme); if (typeof offTheme !== 'function') offTheme = null }
      else if (themeService?.on) { offTheme = themeService.on('theme/change', onTheme); if (typeof offTheme !== 'function') offTheme = null }
    } catch { /* theme hook is optional */ }
    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      if (ro) ro.disconnect()
      if (offTheme) { try { offTheme() } catch {} }
      hideTip()
    }
  }, [dataKey, themeKey, ctx])

  const exportSvg = () => {
    const svg = hostRef.current?.querySelector('svg')
    if (!svg) return
    const background = readChartTheme(hostRef.current).bg || '#ffffff'
    downloadText(`${filename}.svg`, serialize(svg, { background, scale: 1 }), 'image/svg+xml')
  }
  const exportPng = async () => {
    const svg = hostRef.current?.querySelector('svg')
    if (!svg) return
    try {
      const background = readChartTheme(hostRef.current).bg || '#ffffff'
      downloadBlob(`${filename}.png`, await toPng(svg, { scale: 2, background }))
    } catch (error) { try { console.warn('[dsh-data-studio] PNG export failed', error) } catch {} }
  }

  return (
    <div className={`kds-chart-wrap ${className}`}>
      <div ref={hostRef} className="kds-chart-host" style={{ height: `${height}px` }} aria-label={chart?.title || chart?.name || 'Chart'} />
      {showExport ? (
        <div className="kds-chart-export">
          <button type="button" onClick={exportSvg}><Icon name="download" size={12} />SVG</button>
          <button type="button" onClick={exportPng}><Icon name="download" size={12} />PNG</button>
        </div>
      ) : null}
    </div>
  )
}

export default ChartHost
