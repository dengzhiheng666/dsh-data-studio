import test from 'node:test'
import assert from 'node:assert/strict'

import {
  normalizeDashboardFilters,
  activeDashboardFilters,
  activeDashboardFilterCount,
  filterResultByDashboard,
  dashboardFilterSummary,
} from '../src/shared/dashboard-filters.js'

const filters = [
  { id: 'product', field: 'product_line', label: 'Product line', allLabel: 'All products', values: ['Health', 'Life', 'Health', null, ''] },
  { id: 'region', field: 'region', label: 'Region', allLabel: 'All regions', values: ['East', 'South'] },
  { id: 'bad', field: '', label: 'Bad', values: ['x'] },
  { id: 'dup', field: 'product_line', label: 'Duplicate', values: ['Other'] },
  { id: 'empty', field: 'channel', label: 'Channel', values: [] },
]

const result = {
  columns: ['product_line', 'region', 'sales'],
  rows: [
    ['Health', 'East', 10],
    ['Health', 'South', 20],
    ['Life', 'East', 30],
    ['Life', 'South', 40],
  ],
  rowCount: 4,
  elapsedMs: 2,
}

test('normalizes filter definitions, de-duplicates fields/options and drops empty ones', () => {
  const defs = normalizeDashboardFilters(filters)
  assert.deepEqual(defs.map((item) => item.field), ['product_line', 'region'])
  assert.deepEqual(defs[0].values, ['Health', 'Life'])
  assert.equal(defs[0].id, 'product')
  assert.equal(defs[0].allLabel, 'All products')
  assert.equal(defs[1].label, 'Region')
  assert.deepEqual(normalizeDashboardFilters(null), [])
  assert.deepEqual(normalizeDashboardFilters('nope'), [])
  const fallback = normalizeDashboardFilters([{ field: 'year', values: [2025, '2026'] }])
  assert.equal(fallback[0].id, 'year')
  assert.equal(fallback[0].label, 'year')
  assert.deepEqual(fallback[0].values, ['2025', '2026'])
})

test('active selections require a known option value and a non-empty value', () => {
  const defs = normalizeDashboardFilters(filters)
  assert.equal(activeDashboardFilterCount(defs, {}), 0)
  assert.equal(activeDashboardFilterCount(defs, { product_line: '', region: '' }), 0)
  assert.equal(activeDashboardFilterCount(defs, { product_line: 'Unknown' }), 0)
  assert.equal(activeDashboardFilterCount(defs, { product_line: 'Health', region: 'East' }), 2)
  const active = activeDashboardFilters(defs, { product_line: 'Health', region: 'Unknown', channel: 'Digital' })
  assert.deepEqual(active.map((item) => [item.field, item.value]), [['product_line', 'Health']])
  assert.equal(dashboardFilterSummary(defs, { product_line: 'Health', region: 'South' }), 'Product line: Health · Region: South')
})

test('filters rows with AND semantics and only when the column exists', () => {
  const defs = normalizeDashboardFilters(filters)
  const unchanged = filterResultByDashboard(result, defs, {})
  assert.equal(unchanged, result, 'no selection returns the original result')

  const health = filterResultByDashboard(result, defs, { product_line: 'Health' })
  assert.deepEqual(health.rows, [['Health', 'East', 10], ['Health', 'South', 20]])
  assert.equal(health.rowCount, 4)
  assert.equal(health.elapsedMs, 2)
  assert.equal(result.rows.length, 4, 'input rows are not mutated')

  const combined = filterResultByDashboard(result, defs, { product_line: 'Health', region: 'South' })
  assert.deepEqual(combined.rows, [['Health', 'South', 20]])

  const missing = filterResultByDashboard(result, defs, { channel: 'Digital' })
  assert.equal(missing, result, 'filters whose field is absent are ignored for this result')

  const partial = filterResultByDashboard(result, defs, { product_line: 'Life', channel: 'Digital' })
  assert.deepEqual(partial.rows, [['Life', 'East', 30], ['Life', 'South', 40]])

  const stale = filterResultByDashboard(result, defs, { product_line: 'Unknown' })
  assert.equal(stale, result)
})

test('handles empty and unusual results defensively', () => {
  const defs = normalizeDashboardFilters(filters)
  assert.equal(filterResultByDashboard(null, defs, { product_line: 'Health' }), null)
  assert.equal(filterResultByDashboard({ columns: ['product_line'], rows: null }, defs, { product_line: 'Health' }).rows, null)
  const empty = filterResultByDashboard({ columns: ['product_line'], rows: [] }, defs, { product_line: 'Health' })
  assert.deepEqual(empty.rows, [])
  assert.deepEqual(empty.columns, ['product_line'])
})
