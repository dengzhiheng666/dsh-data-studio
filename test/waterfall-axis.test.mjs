import test from 'node:test'
import assert from 'node:assert/strict'

import { _internals } from '../src/shared/charts.js'

const { waterfallSteps, waterfallAxis, waterfallClip } = _internals

test('waterfall steps keep base, changes, recognised totals and the appended total', () => {
  const steps = waterfallSteps(
    ['2025 年度目标', '投连险', '重疾险', '健康险', '意外险', '寿险', '年金险', '合计 2025 实际保费'],
    [1369, -29.9, -13.6, -5.56, 0.45, 9.84, 28.1, 0],
    { waterfallBase: true, waterfallTotal: true },
  )
  assert.equal(steps.length, 8)
  assert.deepEqual(steps.map((step) => step.kind), ['base', 'down', 'down', 'down', 'up', 'up', 'up', 'total'])
  assert.equal(steps[0].start, 0)
  assert.equal(steps[0].end, 1369)
  assert.ok(Math.abs(steps[2].start - 1339.1) < 1e-9)
  assert.ok(Math.abs(steps[2].end - 1325.5) < 1e-9)
  assert.ok(Math.abs(steps[7].end - 1358.33) < 1e-9)

  const appended = waterfallSteps(['Opening', 'Win', 'Loss'], [100, 20, -5], { waterfallBase: true, waterfallTotal: true })
  assert.deepEqual(appended.map((step) => step.label), ['Opening', 'Win', 'Loss', 'Total'])
  assert.equal(appended[3].start, 0)
  assert.equal(appended[3].end, 115)

  const noExtraTotal = waterfallSteps(['Opening', 'Win', 'Total'], [100, 20, 0], { waterfallBase: true, waterfallTotal: true })
  assert.equal(noExtraTotal.length, 3)
  assert.equal(noExtraTotal[2].kind, 'total')
  assert.equal(noExtraTotal[2].end, 120)

  const disabled = waterfallSteps(['Win', 'Loss'], [10, -3], { waterfallBase: false, waterfallTotal: false })
  assert.deepEqual(disabled.map((step) => [step.start, step.end, step.kind]), [[0, 10, 'up'], [10, 7, 'down']])
})

test('automatic waterfall axis zooms into the bridge while keeping every running total', () => {
  const steps = waterfallSteps(
    ['2025 年度目标', '投连险', '重疾险', '健康险', '意外险', '寿险', '年金险', '合计 2025 实际保费'],
    [1369, -29.9, -13.6, -5.56, 0.45, 9.84, 28.1, 0],
    { waterfallBase: true, waterfallTotal: true },
  )
  const axis = waterfallAxis(steps, { count: 5 })
  const runningTotals = steps.flatMap((step) => step.kind === 'base' || step.kind === 'total' ? [step.end] : [step.start, step.end])
  const low = Math.min(...runningTotals)
  const high = Math.max(...runningTotals)

  // maxTotal 1369 - 1.5 * 29.9 = 1324.15; the lowest running total
  // (1319.94) is lower, so the start expands slightly below it. This is the
  // key regression: the old axis always started at zero and crushed changes.
  assert.ok(axis.autoMin <= 1324.15 + 1e-9)
  assert.ok(axis.autoMin <= low - (high - low) * 0.04 + 1e-9)
  assert.ok(axis.autoMin > 1200)
  assert.ok(axis.autoMax >= high)
  assert.ok(axis.min <= low)
  assert.ok(axis.max >= high)
  assert.ok(axis.max - axis.min < 150, `expected zoomed range, got ${axis.min}..${axis.max}`)
  assert.ok(axis.max - axis.min < (high - 0) * 0.25, 'zoomed range should be much smaller than 0..maxTotal')
  assert.equal(axis.ticks[0], axis.min)
  assert.equal(axis.ticks[axis.ticks.length - 1], axis.max)
  assert.equal(axis.manual, false)
})

test('automatic axis handles negative and flat waterfalls without losing values', () => {
  const negative = waterfallSteps(['Opening', 'Claims', 'Costs', 'Total'], [-100, -20, -10, 0], { waterfallBase: true, waterfallTotal: true })
  const negAxis = waterfallAxis(negative, { count: 5 })
  assert.ok(negAxis.min <= -130)
  assert.ok(negAxis.max >= -100)
  assert.ok(negAxis.min < negAxis.max)
  // maxTotal is -100 and maxDelta is 20, so the zoom target is -130. The
  // lowest running total is -130, and the 4% padding keeps the bar inside.
  const negHigh = -100, negLow = -130
  const negPad = (negHigh - negLow) * 0.04
  assert.ok(Math.abs(negAxis.autoMin - Math.min(negHigh - 1.5 * 20, negLow - negPad)) < 1e-9)
  assert.equal(negAxis.autoMin, -131.2)

  const flat = waterfallSteps(['Opening', 'Total'], [100, 0], { waterfallBase: true, waterfallTotal: true })
  const flatAxis = waterfallAxis(flat, { count: 5 })
  assert.ok(flatAxis.min <= 100 && flatAxis.max >= 100)
  assert.ok(flatAxis.max > flatAxis.min)
})

test('manual Y bounds are honoured independently and invalid bounds recover', () => {
  const steps = waterfallSteps(
    ['Opening', 'A', 'B', 'Total'],
    [100, 30, -20, 0],
    { waterfallBase: true, waterfallTotal: true },
  )
  const auto = waterfallAxis(steps, { count: 5 })

  const both = waterfallAxis(steps, { yMin: 90, yMax: 140, count: 5 })
  assert.equal(both.min, 90)
  assert.equal(both.max, 140)
  assert.equal(both.manual, true)
  assert.equal(both.requestedMin, 90)
  assert.equal(both.requestedMax, 140)

  const onlyMin = waterfallAxis(steps, { yMin: 95, count: 5 })
  assert.ok(onlyMin.min <= 95, `manual start ${onlyMin.min} should not exceed 95`)
  assert.ok(onlyMin.max >= 110)
  assert.equal(onlyMin.requestedMax, null)

  const onlyMax = waterfallAxis(steps, { yMax: 105, count: 5 })
  assert.ok(onlyMax.max >= 105)
  assert.ok(onlyMax.min <= 90)
  assert.equal(onlyMax.requestedMin, null)

  // Reversed or non-finite values never produce an empty/invalid scale.
  const reversed = waterfallAxis(steps, { yMin: 140, yMax: 90, count: 5 })
  assert.ok(reversed.max > reversed.min)
  assert.equal(reversed.min, auto.min)
  assert.equal(reversed.max, auto.max)

  const nan = waterfallAxis(steps, { yMin: 'not-a-number', yMax: Number.NaN, count: 5 })
  assert.equal(nan.manual, false)
  assert.ok(nan.max > nan.min)

  const aboveData = waterfallAxis(steps, { yMin: 500, count: 5 })
  assert.ok(aboveData.max > aboveData.min)
  assert.ok(aboveData.min >= 500)

  const belowData = waterfallAxis(steps, { yMax: -50, count: 5 })
  assert.ok(belowData.max > belowData.min)
  assert.ok(belowData.max >= -50)
  assert.ok(belowData.min < -50)
})

test('clipping trims bars at the visible axis and skips fully out-of-range bars', () => {
  assert.deepEqual(waterfallClip(0, 1369, 1324, 1380), { start: 1324, end: 1369 })
  assert.deepEqual(waterfallClip(1339.1, 1308.8, 1324, 1380), { start: 1339.1, end: 1324 })
  assert.deepEqual(waterfallClip(1339.1, 1355, 1324, 1350), { start: 1339.1, end: 1350 })
  assert.equal(waterfallClip(0, 100, 200, 300), null)
  assert.equal(waterfallClip(500, 700, 200, 300), null)
  assert.equal(waterfallClip(1200, 1200, 1000, 1300), null)
  // Every returned segment is inside the axis and has the original direction.
  for (const [start, end, min, max] of [
    [1369, 0, 1324, 1380],
    [1300, 1320, 1310, 1340],
    [-5, 5, -2, 3],
  ]) {
    const clipped = waterfallClip(start, end, min, max)
    assert.ok(clipped)
    assert.ok(clipped.start >= min && clipped.start <= max)
    assert.ok(clipped.end >= min && clipped.end <= max)
    assert.equal(clipped.start <= clipped.end, start <= end)
  }
})
