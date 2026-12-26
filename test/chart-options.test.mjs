import test from 'node:test'
import assert from 'node:assert/strict'
import { TYPES, TYPE_IDS, PALETTES, STUDIO_LIGHT, STUDIO_DARK, _internals } from '../src/shared/charts.js'
import { CHART_PROFILES, chartProfile, chartLabelDefault, chartDecimals, prepareChartData } from '../src/shared/chart-options.js'

test('all 20 chart types have an explicit capability profile', () => {
  assert.equal(TYPES.length, 20)
  assert.deepEqual(Object.keys(CHART_PROFILES).sort(), [...TYPE_IDS].sort())
  // Invalid controls are removed instead of being shown for every chart.
  assert.equal(chartProfile('bar').smooth, false)
  assert.equal(chartProfile('bar').stacked, true)
  assert.equal(chartProfile('line').smooth, true)
  assert.equal(chartProfile('line').stacked, false)
  assert.equal(chartProfile('pie').axes, false)
  assert.equal(chartProfile('pie').reference, false)
  assert.equal(chartProfile('donut').donut, true)
  assert.equal(chartProfile('scatter').trendline, true)
  assert.equal(chartProfile('scatter').labels, false)
  assert.equal(chartProfile('histogram').bins, true)
  assert.equal(chartProfile('heatmap').heatmap, true)
  assert.equal(chartProfile('heatmap').labels, false)
  assert.equal(chartProfile('bubble').legend, false)
  assert.equal(chartProfile('bubble').bubble, true)
  assert.equal(chartProfile('gauge').gauge, true)
  assert.equal(chartProfile('waterfall').palette, false)
  assert.equal(chartProfile('waterfall').waterfall, true)
})

test('Top N ranking excludes smaller categories and can aggregate them into Other', () => {
  const data = {
    categories: ['A', 'B', 'C', 'D'],
    series: [{ name: 'Sales', values: [10, 40, 20, 30] }, { name: 'Margin', values: [1, 4, 2, 3] }],
  }
  const top = prepareChartData(data, { topN: 2, otherBucket: true, otherLabel: '其他' })
  assert.deepEqual(top.categories, ['B', 'D', '其他'])
  assert.deepEqual(top.series.map((series) => series.values), [[40, 30, 30], [4, 3, 3]])
  const noOther = prepareChartData(data, { topN: 2, otherBucket: false })
  assert.deepEqual(noOther.categories, ['B', 'D'])
  assert.equal(prepareChartData(data, { topN: 0 }).categories.length, 4)
  assert.equal(prepareChartData(data, { topN: 99 }).categories.length, 4)
  assert.equal(prepareChartData(data, { topN: 2 }).categories[2], 'Other')
})

test('type-specific label defaults, decimals and professional palettes are stable', () => {
  assert.equal(chartLabelDefault('waterfall'), true)
  assert.equal(chartLabelDefault('heatmap'), true)
  assert.equal(chartLabelDefault('bar'), false)
  assert.equal(chartDecimals('auto'), null)
  assert.equal(chartDecimals('2'), 2)
  assert.equal(chartDecimals(9), null)
  assert.equal(chartDecimals(-1), null)
  assert.equal(STUDIO_LIGHT.length, 8)
  assert.equal(STUDIO_DARK.length, 8)
  assert.equal(STUDIO_LIGHT[0], '#4e79a7')
  for (const palette of PALETTES.slice(1)) {
    assert.equal(palette.colors.length, 8)
    assert.equal(new Set(palette.colors).size, 8)
    for (const color of palette.colors) assert.match(color, /^#[0-9a-f]{6}$/i)
  }
  const fmt = _internals.formatter({ valueFormat: 'number', decimals: 2 })
  assert.match(fmt.full(1234.5), /1,234\.50/)
  assert.match(fmt.axis(1234.5), /1,234\.5/)
})
