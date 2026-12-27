import test from 'node:test'
import assert from 'node:assert/strict'

import {
  CANVAS_DEFAULTS,
  MIN_WIDGET_SIZES,
  MAX_ROWS,
  normalizeCanvas,
  defaultSize,
  collides,
  clampWidgetLayout,
  minWidgetSize,
  placeTile,
} from '../src/shared/layout.js'

const canvas = normalizeCanvas({ cols: 12, rowHeight: 70, gap: 10, compact: true })

test('widget minimum sizes are practical and exposed by type', () => {
  assert.deepEqual(MIN_WIDGET_SIZES.chart, { w: 3, h: 3 })
  assert.deepEqual(MIN_WIDGET_SIZES.kpi, { w: 2, h: 2 })
  assert.deepEqual(minWidgetSize('chart'), { w: 3, h: 3 })
  assert.deepEqual(minWidgetSize('pivot'), { w: 3, h: 2 })
  assert.deepEqual(minWidgetSize('text'), { w: 2, h: 1 })
  assert.deepEqual(minWidgetSize('unknown'), { w: 2, h: 1 })
})

test('clampWidgetLayout enforces minimums, canvas width and maximum rows', () => {
  assert.deepEqual(clampWidgetLayout({ x: 0, y: 0, w: 1, h: 1 }, 'chart', canvas), { x: 0, y: 0, w: 3, h: 3, type: 'chart' })
  assert.deepEqual(clampWidgetLayout({ x: 9, y: 0, w: 6, h: 3 }, 'chart', canvas), { x: 9, y: 0, w: 3, h: 3, type: 'chart' })
  assert.deepEqual(clampWidgetLayout({ x: -5, y: -9, w: 99, h: 99 }, 'kpi', canvas), { x: 0, y: 0, w: 12, h: 60, type: 'kpi' })
  const low = clampWidgetLayout({ x: 2, y: MAX_ROWS - 1, w: 4, h: 8 }, 'text', canvas)
  assert.equal(low.h, 1)
  assert.equal(low.y, MAX_ROWS - 1)
  assert.equal(low.w, 4)
})

test('placeTile keeps the anchor where it was dropped and pushes neighbours down', () => {
  const tiles = [
    { id: 'a', type: 'kpi', x: 0, y: 0, w: 6, h: 2 },
    { id: 'b', type: 'kpi', x: 6, y: 0, w: 6, h: 2 },
    { id: 'c', type: 'chart', x: 0, y: 2, w: 12, h: 2 },
  ]
  const snapshot = JSON.stringify(tiles)
  const moved = placeTile(tiles, 'a', { x: 6, y: 0, w: 6, h: 2 }, canvas)
  assert.equal(JSON.stringify(tiles), snapshot, 'inputs are not mutated')
  assert.deepEqual([moved.find((t) => t.id === 'a').x, moved.find((t) => t.id === 'a').y], [6, 0], 'anchor stays at the drop target')
  assert.deepEqual([moved.find((t) => t.id === 'b').x, moved.find((t) => t.id === 'b').y], [6, 2], 'overlapped widget is pushed to anchor bottom')
  assert.deepEqual([moved.find((t) => t.id === 'c').x, moved.find((t) => t.id === 'c').y], [0, 4], 'cascading collisions are resolved')
  for (const tile of moved) {
    assert.equal(collides(moved.filter((other) => other.id !== tile.id), tile), false, `${tile.id} does not overlap`)
  }
  assert.equal(moved.find((t) => t.id === 'a').w, 6)
})

test('moving a tile to empty lower rows does not snap back to the top', () => {
  const tiles = [
    { id: 'a', type: 'chart', x: 0, y: 0, w: 6, h: 2 },
    { id: 'b', type: 'chart', x: 6, y: 0, w: 6, h: 2 },
  ]
  const moved = placeTile(tiles, 'a', { x: 0, y: 18, w: 6, h: 3 }, canvas)
  const a = moved.find((t) => t.id === 'a')
  const b = moved.find((t) => t.id === 'b')
  assert.deepEqual([a.x, a.y, a.w, a.h], [0, 18, 6, 3])
  assert.deepEqual([b.x, b.y, b.w, b.h], [6, 0, 6, 2], 'unrelated widget is untouched')
})

test('resizing can grow and shrink while respecting the opposite edge', () => {
  const tiles = [
    { id: 'a', type: 'chart', x: 3, y: 2, w: 6, h: 3 },
    { id: 'b', type: 'kpi', x: 0, y: 0, w: 3, h: 2 },
  ]
  const shrunk = placeTile(tiles, 'a', { x: 3, y: 2, w: 1, h: 1 }, canvas)
  assert.deepEqual([shrunk.find((t) => t.id === 'a').w, shrunk.find((t) => t.id === 'a').h], [3, 3], 'below-minimum resize clamps to type minimum')
  const grown = placeTile(tiles, 'a', { x: 3, y: 2, w: 9, h: 3 }, canvas)
  assert.deepEqual([grown.find((t) => t.id === 'a').w, grown.find((t) => t.id === 'a').h], [9, 3])
  assert.deepEqual([grown.find((t) => t.id === 'b').x, grown.find((t) => t.id === 'b').y], [0, 0], 'non-overlapping widget stays put')
})

test('default size and grid contract remain unchanged for existing callers', () => {
  assert.deepEqual(defaultSize('kpi', 12), { w: 3, h: 2 })
  assert.deepEqual(defaultSize('chart', 12), { w: 6, h: 4 })
  assert.equal(CANVAS_DEFAULTS.cols, 12)
  assert.equal(CANVAS_DEFAULTS.compact, true)
})
