import { createContext, useContext } from 'react'

export const StudioContext = createContext(null)

export function useStudio() {
  const value = useContext(StudioContext)
  if (!value) throw new Error('Data Studio view must be rendered under a StudioContext')
  return value
}

export function basename(path) {
  const raw = String(path || '').replace(/[\\/]+$/, '')
  const parts = raw.split(/[\\/]/)
  return parts[parts.length - 1] || raw || 'Workspace'
}

export function activeId(doc, kind) {
  const s = doc?.settings || {}
  const map = {
    source: 'activeSourceId', query: 'activeQueryId', pivot: 'activePivotId', chart: 'activeChartId',
    dashboard: 'activeDashboardId', analysis: 'activeAnalysisId', automation: 'activeAutomationId',
  }
  return s[map[kind]] || null
}

export function currentItem(doc, kind) {
  const coll = { query: 'queries', pivot: 'pivots', chart: 'charts', dashboard: 'dashboards', analysis: 'analyses', automation: 'automations', source: 'sources' }[kind]
  const id = activeId(doc, kind)
  const list = doc?.[coll] || []
  return list.find((x) => x.id === id) || null
}

export function uid(prefix = 'id') {
  const rand = Math.random().toString(36).slice(2, 8)
  return `${prefix}_${Date.now().toString(36)}_${rand}`
}

export function nowIso() { return new Date().toISOString() }

export function defaultChart() {
  return {
    id: uid('chart'), name: 'Chart', type: 'bar', pivotId: '', queryId: '', measure: '', x: '', value: '', agg: 'sum', series: '',
    title: '', subtitle: '', showLegend: true, legendPosition: 'top', stacked: false, palette: '', valueFormat: 'auto', decimals: 'auto',
    sort: 'none', topN: 0, otherBucket: true, showGrid: true, xAxisTitle: '', yAxisTitle: '', smooth: false,
    cfMode: 'off', cfThreshold: '', cfHigh: '#dc6b5a', cfLow: '#4b9c8c', gaugeMin: 0, gaugeMax: 100, gaugeTarget: '', bins: 0, sankeyOpacity: 0.32,
    referenceMode: 'off', referenceValue: '', referenceLabel: '', trendline: false, bubbleSizeLegend: true,
    donutInner: 0.62, donutCenter: true, boxMean: true, boxOutliers: true, heatmapLabels: true, heatmapReverse: false, radarFillOpacity: 0.16,
    waterfallBase: false, waterfallTotal: true, waterfallRise: '', waterfallFall: '', waterfallYMin: '', waterfallYMax: '', createdAt: nowIso(), updatedAt: nowIso(),
  }
}

export function defaultPivot(queryId = '') {
  return {
    id: uid('pivot'), name: 'Pivot', queryId, rows: [], columns: [], values: [], filters: [],
    numberFormat: 'auto', showHeatmap: false, showTotals: true, sort: { by: 'row', index: 0, dir: 'asc' }, createdAt: nowIso(),
  }
}

export function defaultDashboard() {
  return {
    id: uid('dash'), name: 'Dashboard', description: '', canvas: {}, widgets: [], createdAt: nowIso(), updatedAt: nowIso(),
  }
}

export function defaultAnalysis(queryId = '', sourceId = '') {
  return {
    id: uid('analysis'), name: 'Analysis', goal: '', subtitle: '', queryId, sourceId, templateId: '', model: '',
    sections: [], attachments: [], citations: [], createdAt: nowIso(), updatedAt: nowIso(),
  }
}

export function defaultAutomation() {
  return {
    id: uid('automation'), name: 'Automation', description: '', trigger: { type: 'manual' }, steps: [],
    enabled: false, lastRun: null, nextRun: null, logs: [], createdAt: nowIso(),
  }
}

export function parseJsonLoose(text) {
  if (typeof text !== 'string') return text
  const trimmed = text.trim()
  if (!trimmed) return null
  return JSON.parse(trimmed)
}

export function localIso() { return new Date().toISOString() }

export function makeId(prefix) { return uid(prefix) }
