// Capability-driven chart settings. A control is rendered only when the engine
// (and the selected chart type) can actually honour it.
export const CHART_PROFILES = {
  bar: { legend: true, legendPosition: true, labels: true, axes: true, grid: true, smooth: false, stacked: true, sort: true, topN: true, reference: true, trendline: false, palette: true, cf: true },
  hbar: { legend: true, legendPosition: true, labels: true, axes: true, grid: true, smooth: false, stacked: true, sort: true, topN: true, reference: true, trendline: false, palette: true, cf: true },
  stacked: { legend: true, legendPosition: true, labels: true, axes: true, grid: true, smooth: false, stacked: false, sort: true, topN: true, reference: false, trendline: false, palette: true, cf: false },
  stacked100: { legend: true, legendPosition: true, labels: true, axes: true, grid: true, smooth: false, stacked: false, sort: true, topN: true, reference: false, trendline: false, palette: true, cf: false },
  combo: { legend: true, legendPosition: true, labels: true, axes: true, grid: true, smooth: true, stacked: false, sort: false, topN: false, reference: true, trendline: false, palette: true, cf: true },
  line: { legend: true, legendPosition: true, labels: true, axes: true, grid: true, smooth: true, stacked: false, sort: false, topN: false, reference: true, trendline: false, palette: true, cf: false },
  area: { legend: true, legendPosition: true, labels: true, axes: true, grid: true, smooth: true, stacked: true, sort: false, topN: false, reference: true, trendline: false, palette: true, cf: false },
  waterfall: { legend: true, legendPosition: true, labels: true, axes: true, grid: true, smooth: false, stacked: false, sort: false, topN: false, reference: true, trendline: false, palette: false, cf: false, waterfall: true },
  pie: { legend: true, legendPosition: false, labels: true, axes: false, grid: false, smooth: false, stacked: false, sort: true, topN: true, reference: false, trendline: false, palette: true, cf: false },
  donut: { legend: true, legendPosition: false, labels: true, axes: false, grid: false, smooth: false, stacked: false, sort: true, topN: true, reference: false, trendline: false, palette: true, cf: false, donut: true },
  treemap: { legend: false, legendPosition: false, labels: false, axes: false, grid: false, smooth: false, stacked: false, sort: true, topN: true, reference: false, trendline: false, palette: true, cf: false },
  funnel: { legend: false, legendPosition: false, labels: false, axes: false, grid: false, smooth: false, stacked: false, sort: true, topN: true, reference: false, trendline: false, palette: true, cf: false },
  histogram: { legend: false, legendPosition: false, labels: true, axes: true, grid: true, smooth: false, stacked: false, sort: false, topN: false, reference: true, trendline: false, palette: true, cf: true, bins: true },
  box: { legend: false, legendPosition: false, labels: false, axes: true, grid: true, smooth: false, stacked: false, sort: false, topN: false, reference: true, trendline: false, palette: true, cf: false, box: true },
  heatmap: { legend: false, legendPosition: false, labels: false, axes: false, grid: false, smooth: false, stacked: false, sort: false, topN: false, reference: false, trendline: false, palette: true, cf: false, heatmap: true },
  scatter: { legend: true, legendPosition: true, labels: false, axes: true, grid: true, smooth: false, stacked: false, sort: false, topN: false, reference: true, trendline: true, palette: true, cf: false },
  bubble: { legend: false, legendPosition: false, labels: true, axes: true, grid: true, smooth: false, stacked: false, sort: false, topN: false, reference: true, trendline: true, palette: true, cf: false, bubble: true },
  radar: { legend: true, legendPosition: false, labels: false, axes: false, grid: false, smooth: false, stacked: false, sort: false, topN: false, reference: false, trendline: false, palette: true, cf: false, radar: true },
  gauge: { legend: false, legendPosition: false, labels: false, axes: false, grid: false, smooth: false, stacked: false, sort: false, topN: false, reference: false, trendline: false, palette: true, cf: true, gauge: true },
  sankey: { legend: false, legendPosition: false, labels: false, axes: false, grid: false, smooth: false, stacked: false, sort: false, topN: false, reference: false, trendline: false, palette: true, cf: false, sankey: true },
}

export function chartProfile(type) {
  return CHART_PROFILES[type] || CHART_PROFILES.bar
}

/** Defaults for switches whose natural default differs by chart type. */
export function chartLabelDefault(type) {
  return type === 'waterfall' || type === 'heatmap'
}

export function chartDecimals(value) {
  if (value === undefined || value === null || value === '' || value === 'auto') return null
  const number = Number(value)
  return Number.isInteger(number) && number >= 0 && number <= 4 ? number : null
}

function numericTotal(row) {
  return row.reduce((sum, value) => sum + (typeof value === 'number' && Number.isFinite(value) ? Math.abs(value) : 0), 0)
}

/**
 * Applies the category-level settings that BI tools expose as "Top N" and
 * "include remaining as Other". The engine still owns sorting, scaling and drawing.
 */
export function prepareChartData(data, config) {
  const topN = Math.max(0, Math.floor(Number(config?.topN) || 0))
  if (!data || !Array.isArray(data.categories) || !Array.isArray(data.series) || !topN || topN >= data.categories.length) return data
  const rows = data.categories.map((category, index) => ({
    category,
    values: data.series.map((series) => series.values?.[index] ?? null),
  }))
  const ranked = rows.map((row, index) => ({ row, index, total: numericTotal(row.values.map((v) => (typeof v === 'number' ? v : Number(v) || 0))) }))
    .sort((a, b) => b.total - a.total || a.index - b.index)
  const keep = ranked.slice(0, topN)
  if (config.otherBucket === false || keep.length === rows.length) {
    return { ...data, categories: keep.map((item) => item.row.category), series: data.series.map((series, si) => ({ ...series, values: keep.map((item) => item.row.values[si]) })) }
  }
  const rest = ranked.slice(topN)
  return {
    ...data,
    categories: [...keep.map((item) => item.row.category), config.otherLabel || 'Other'],
    series: data.series.map((series, si) => ({ ...series, values: [...keep.map((item) => item.row.values[si]), rest.reduce((sum, item) => { const value = Number(item.row.values[si]); return sum + (Number.isFinite(value) ? value : 0) }, 0)] })),
  }
}

export default { CHART_PROFILES, chartProfile, chartLabelDefault, chartDecimals, prepareChartData }
