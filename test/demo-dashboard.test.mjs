import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

import {
  normalizeDashboardFilters,
  filterResultByDashboard,
} from '../src/shared/dashboard-filters.js'
import { buildAggregatedData, computePivotData } from '../src/shared/analytics.js'
import { normalizeCanvas, normalizeTile, canvasRows, canvasHeight, overlaps } from '../src/shared/layout.js'

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const BASELINE_LAYOUTS = {
  'demo-w-premium': { x: 0, y: 0, w: 3, h: 2 },
  'demo-w-loss': { x: 3, y: 0, w: 3, h: 2 },
  'demo-w-target': { x: 6, y: 0, w: 3, h: 2 },
  'demo-w-customers': { x: 9, y: 0, w: 3, h: 2 },
  'demo-w-waterfall': { x: 0, y: 2, w: 12, h: 6 },
  'demo-w-trend': { x: 0, y: 8, w: 6, h: 5 },
  'demo-w-mix': { x: 6, y: 8, w: 6, h: 5 },
  'demo-w-target-chart': { x: 0, y: 13, w: 4, h: 3 },
  'demo-w-pivot': { x: 4, y: 13, w: 8, h: 3 },
  'demo-w-note': { x: 0, y: 16, w: 12, h: 2 },
  'demo-w-loss-chart': { x: 0, y: 18, w: 4, h: 3 },
  'demo-w-loss-pivot': { x: 4, y: 18, w: 8, h: 3 },
}

function loadDemo(lang) {
  const state = JSON.parse(fs.readFileSync(path.join(pluginRoot, 'assets', 'demo', lang, 'state.json'), 'utf8'))
  const db = new DatabaseSync(path.join(pluginRoot, 'assets', 'demo', lang, 'db', `insurance_sales_2025_${lang}.db`), { readOnly: true })
  const cache = new Map()
  const runQuery = (id) => {
    if (cache.has(id)) return cache.get(id)
    const query = state.queries.find((item) => item.id === id)
    assert.ok(query, `missing query ${id}`)
    const stmt = db.prepare(query.sql)
    const columns = stmt.columns().map((column) => column.name)
    const rows = stmt.all().map((row) => columns.map((column) => row[column]))
    const result = { columns, rows, rowCount: rows.length }
    cache.set(id, result)
    return result
  }
  const dashboard = state.dashboards.find((item) => item.id === 'demo-dashboard')
  assert.ok(dashboard)
  const filterDefs = normalizeDashboardFilters(dashboard.filters)
  return { state, db, runQuery, dashboard, filterDefs }
}

const LABELS = {
  zh: { target: '2025 年度目标', total: '合计 2025 实际保费', noteScope: '全量口径' },
  en: { target: '2025 Annual Target', total: 'Total 2025 Actual Premium', noteScope: 'full scope' },
}

for (const lang of ['zh', 'en']) {
  test(`demo ${lang}: dashboard declares product/region/channel filters and full-scope note`, () => {
    const { db, state, dashboard, filterDefs } = loadDemo(lang)
    try {
      assert.deepEqual(filterDefs.map((item) => item.field), ['product_line', 'region', 'channel'])
      assert.deepEqual(filterDefs.map((item) => item.values.length), [6, 5, 4])
      for (const filter of filterDefs) {
        assert.ok(filter.label)
        assert.ok(filter.allLabel)
        assert.equal(new Set(filter.values).size, filter.values.length)
        for (const value of filter.values) assert.equal(typeof value, 'string')
      }
      assert.deepEqual(dashboard.filterState, {})
      const note = dashboard.widgets.find((widget) => widget.id === 'demo-w-note')
      assert.ok(note.title.includes(LABELS[lang].noteScope))
      assert.ok(note.subtitle && note.subtitle.length > 0)
      const targetChart = dashboard.widgets.find((widget) => widget.id === 'demo-w-target-chart')
      assert.ok(targetChart)
      const targetAsset = state.charts.find((item) => item.id === targetChart.refId)
      assert.equal(targetAsset.sort, 'asc')
    } finally { db.close() }
  })

  test(`demo ${lang}: optimized dashboard baseline keeps a compact, conflict-free hierarchy`, () => {
    const { dashboard } = loadDemo(lang)
    const canvas = normalizeCanvas(dashboard.canvas || {})
    assert.deepEqual(
      { cols: canvas.cols, rowHeight: canvas.rowHeight, gap: canvas.gap, pad: canvas.pad, compact: canvas.compact },
      { cols: 12, rowHeight: 70, gap: 10, pad: 14, compact: true },
    )
    assert.equal(dashboard.widgets.length, 12)
    const tiles = dashboard.widgets.map((widget) => ({
      ...normalizeTile({ ...(widget.layout || {}), type: widget.type }, canvas, widget.type),
      id: widget.id,
      type: widget.type,
    }))
    for (const tile of tiles) {
      assert.deepEqual(
        { x: tile.x, y: tile.y, w: tile.w, h: tile.h },
        BASELINE_LAYOUTS[tile.id],
        `${tile.id} keeps its approved baseline placement`,
      )
      assert.ok(tile.x + tile.w <= canvas.cols, `${tile.id} stays inside the 12-column grid`)
      assert.ok(tile.y + tile.h <= canvasRows(tiles), `${tile.id} stays inside the baseline height`)
    }
    const kpis = tiles.filter((tile) => tile.type === 'kpi').sort((a, b) => a.x - b.x)
    assert.deepEqual(kpis.map((tile) => [tile.x, tile.y, tile.w, tile.h]), [
      [0, 0, 3, 2], [3, 0, 3, 2], [6, 0, 3, 2], [9, 0, 3, 2],
    ])
    for (let i = 0; i < tiles.length; i += 1) {
      for (let j = i + 1; j < tiles.length; j += 1) {
        assert.equal(overlaps(tiles[i], tiles[j]), false, `${tiles[i].id} must not overlap ${tiles[j].id}`)
      }
    }
    assert.equal(canvasRows(tiles), 21)
    assert.equal(canvasHeight(tiles, canvas), 1670)
    assert.equal(tiles.reduce((sum, tile) => sum + tile.w * tile.h, 0), canvas.cols * 21, 'baseline fills the grid without dead cells')
  })

  test(`demo ${lang}: fine-grained queries stay within the 2,000-row dashboard cap`, () => {
    const { db, runQuery, state } = loadDemo(lang)
    try {
      assert.equal(state.queries.length, 8)
      const expected = {
        'demo-q0': 1440,
        'demo-q1': 1440,
        'demo-q2': 120,
        'demo-q3': 120,
        'demo-q5': 120,
        'demo-q6': 120,
        'demo-q-waterfall': 360,
      }
      for (const [id, rows] of Object.entries(expected)) {
        const result = runQuery(id)
        assert.equal(result.rows.length, rows, `${id} row count`)
        assert.ok(result.rows.length <= 2000, `${id} fits the Host query cap`)
        for (const field of ['product_line', 'region', 'channel']) {
          assert.ok(result.columns.includes(field), `${id} exposes ${field} for client-side filters`)
        }
      }
      for (const id of ['demo-q0', 'demo-q1', 'demo-q2', 'demo-q3', 'demo-q5', 'demo-q6', 'demo-q-waterfall']) {
        const result = runQuery(id)
        const dims = ['product_line', 'region', 'channel'].map((field) => result.columns.indexOf(field))
        for (const row of result.rows) {
          for (const index of dims) assert.ok(row[index] != null && row[index] !== '', `${id} has complete filter dimensions`)
        }
      }
    } finally { db.close() }
  })

  test(`demo ${lang}: unfiltered KPIs keep the original business totals`, () => {
    const { db, runQuery, filterDefs } = loadDemo(lang)
    try {
      const sum = (result, field) => {
        const index = result.columns.indexOf(field)
        return result.rows.reduce((total, row) => total + Number(row[index]), 0)
      }
      const avg = (result, field) => {
        const index = result.columns.indexOf(field)
        return result.rows.reduce((total, row) => total + Number(row[index]), 0) / result.rows.length
      }
      const q1 = runQuery('demo-q1')
      const q2 = runQuery('demo-q2')
      const q5 = runQuery('demo-q5')
      const q6 = runQuery('demo-q6')

      assert.ok(Math.abs(sum(q1, 'premium_m') - 1357.9) < 0.1, 'premium KPI stays near ¥1357.9M')
      assert.ok(Math.abs(avg(q2, 'loss_ratio_pct') - 35.08) < 0.1, 'loss-ratio KPI stays near 35%')
      assert.ok(Math.abs(sum(q2, 'premium_m') - 1357.9) < 0.1, 'product-mix premium stays near ¥1357.9M')
      assert.ok(Math.abs(avg(q5, 'attainment_pct') - 98.3) < 0.1, 'attainment KPI stays near 98%')
      assert.ok(Math.abs(sum(q5, 'premium_m') - 1357.9) < 0.1)
      assert.ok(Math.abs(sum(q5, 'target_m') - 1368.6) < 0.1)
      assert.equal(sum(q6, 'new_customers'), 55940)
      assert.ok(Math.abs(sum(q6, 'premium_m') - 1357.9) < 0.1)

      // Every declared option must be reachable and meaningful on the KPI datasets.
      for (const filter of filterDefs) {
        for (const value of filter.values) {
          const selected = filterResultByDashboard(q1, filterDefs, { [filter.field]: value })
          assert.ok(selected.rows.length > 0, `${filter.field}=${value} has rows`)
          const premium = sum(selected, 'premium_m')
          assert.ok(premium > 0 && premium < sum(q1, 'premium_m'), `${filter.field}=${value} narrows the premium scope`)
        }
        const parts = filter.values.map((value) => filterResultByDashboard(q1, filterDefs, { [filter.field]: value }))
        assert.equal(parts.reduce((total, part) => total + part.rows.length, 0), q1.rows.length, `${filter.field} options partition rows`)
        assert.ok(Math.abs(parts.reduce((total, part) => total + sum(part, 'premium_m'), 0) - sum(q1, 'premium_m')) < 0.02)
      }
    } finally { db.close() }
  })

  test(`demo ${lang}: waterfall query aggregates into the original eight-step bridge and responds to filters`, () => {
    const { db, runQuery, filterDefs } = loadDemo(lang)
    try {
      const waterfall = runQuery('demo-q-waterfall')
      const data = buildAggregatedData(waterfall, 'step', 'delta_m', 'sum')
      assert.equal(data.categories.length, 8)
      assert.equal(data.categories[0], LABELS[lang].target)
      assert.equal(data.categories.at(-1), LABELS[lang].total)
      const values = data.series[0].values
      assert.ok(Math.abs(values[0] - 1368.6) < 0.1, 'opening target')
      assert.ok(Math.abs(values.at(-1) - 1357.9) < 0.1, 'closing actual premium')
      assert.ok(Math.abs(values[0] + values.slice(1, -1).reduce((a, b) => a + b, 0) - values.at(-1)) < 0.05, 'changes bridge opening to closing')
      assert.ok(values[1] < values[2] && values[2] < values[3], 'negative products are ordered least-negative-last, matching the demo story')

      const sumStep = (rows, step) => rows.filter((row) => row[0] === step).reduce((total, row) => total + Number(row[1]), 0)
      for (const selection of [
        { product_line: filterDefs[0].values[0] },
        { region: filterDefs[1].values[1] },
        { channel: filterDefs[2].values[2] },
        { product_line: filterDefs[0].values[3], region: filterDefs[1].values[0], channel: filterDefs[2].values[0] },
      ]) {
        const filtered = filterResultByDashboard(waterfall, filterDefs, selection)
        assert.ok(filtered.rows.length > 0)
        const agg = buildAggregatedData(filtered, 'step', 'delta_m', 'sum')
        assert.equal(agg.categories[0], LABELS[lang].target)
        assert.equal(agg.categories.at(-1), LABELS[lang].total)
        assert.equal(agg.categories.length >= 3, true)
        assert.ok(Math.abs(agg.series[0].values.at(-1) - sumStep(filtered.rows, LABELS[lang].total)) < 0.01)
        const filteredTotal = sumStep(filtered.rows, LABELS[lang].total)
        assert.ok(filteredTotal > 0)
      }
    } finally { db.close() }
  })

  test(`demo ${lang}: every widget binds to datasets exposing its fields, and pivots filter correctly`, () => {
    const { state, db, runQuery, dashboard, filterDefs } = loadDemo(lang)
    try {
      for (const widget of dashboard.widgets) {
        if (widget.type === 'chart') {
          const chart = state.charts.find((item) => item.id === widget.refId)
          assert.ok(chart)
          const pivot = chart.pivotId ? state.pivots.find((item) => item.id === chart.pivotId) : null
          const queryId = pivot ? pivot.queryId : chart.queryId
          const result = runQuery(queryId)
          if (!pivot) {
            assert.ok(result.columns.includes(chart.x), `${widget.id} x column ${chart.x}`)
            assert.ok(result.columns.includes(chart.value), `${widget.id} value column ${chart.value}`)
          }
        } else if (widget.type === 'kpi') {
          const result = runQuery(widget.queryId || widget.kpi?.queryId)
          assert.ok(result.columns.includes(widget.kpi.field), `${widget.id} KPI column`)
        } else if (widget.type === 'pivot') {
          const pivot = state.pivots.find((item) => item.id === widget.refId)
          const result = runQuery(pivot.queryId)
          for (const field of [...(pivot.rows || []), ...(pivot.columns || []), ...(pivot.values || []).map((item) => item.field)]) {
            assert.ok(result.columns.includes(field), `${widget.id} pivot field ${field}`)
          }
        }
      }
      const q0 = runQuery('demo-q0')
      const pivot = state.pivots.find((item) => item.id === 'demo-pivot-product-month')
      const full = computePivotData(pivot, q0)
      assert.equal(full.rows.length, 6)
      const region = filterDefs[1].values[0]
      const filteredRows = filterResultByDashboard(q0, filterDefs, { region })
      const filteredPivot = computePivotData(pivot, filteredRows)
      assert.equal(filteredPivot.rows.length, 6)
      assert.ok(filteredRows.rows.length > 0 && filteredRows.rows.length < q0.rows.length)
      const fullTotal = full.grandTotals[0] ?? 0
      const regionTotal = filteredPivot.grandTotals[0] ?? 0
      assert.ok(regionTotal > 0 && regionTotal < fullTotal, 'pivot responds to the region filter')
      assert.equal(q0.rows.length, 1440, 'raw detail query is complete for pivots')
    } finally { db.close() }
  })
}
