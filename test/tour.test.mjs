import test from 'node:test'
import assert from 'node:assert/strict'
import { placeTourCard, sameTourRect, spotlightRect } from '../src/client/tour-geometry.js'
import { TOUR_STEPS, TOUR_UI, fillTourText, tourAutoDisabled, setTourAutoDisabled } from '../src/client/tour-steps.js'

test('guided tour: spotlight rects are padded and clipped to the viewport', () => {
  assert.deepEqual(spotlightRect({ left: 20, top: 30, width: 200, height: 100 }, { width: 800, height: 600 }, 8), { x: 12, y: 22, w: 216, h: 116 })
  assert.deepEqual(spotlightRect({ left: -20, top: -10, width: 120, height: 80 }, { width: 800, height: 600 }, 8), { x: 0, y: 0, w: 108, h: 78 })
  assert.equal(spotlightRect({ left: 900, top: 700, width: 20, height: 20 }, { width: 800, height: 600 }), null)
  assert.equal(spotlightRect(null, { width: 800, height: 600 }), null)
})

test('guided tour: card placement prefers the right, then the left of a target', () => {
  const viewport = { width: 1440, height: 900 }
  const card = { width: 400, height: 300 }
  assert.deepEqual(placeTourCard({ x: 80, y: 180, w: 500, h: 400 }, card, viewport), { centered: false, left: 598, top: 230 })
  assert.deepEqual(placeTourCard({ x: 850, y: 120, w: 500, h: 650 }, card, viewport), { centered: false, left: 432, top: 295 })
})

test('guided tour: card stays inside the viewport and centres on narrow layouts', () => {
  const viewport = { width: 1440, height: 900 }
  const card = { width: 400, height: 300 }
  assert.deepEqual(placeTourCard({ x: 0, y: 0, w: 1440, h: 900 }, card, viewport), { centered: false, left: 1024, top: 584 })
  assert.deepEqual(placeTourCard({ x: 80, y: 80, w: 300, h: 200 }, card, { width: 600, height: 900 }), { centered: true, left: 0, top: 0 })
  assert.equal(placeTourCard(null, card, viewport).centered, true)
})

test('guided tour: stable rect comparison tolerates sub-pixel jitter', () => {
  const a = { x: 10, y: 20, w: 300, h: 100 }
  assert.equal(sameTourRect(a, { x: 10.4, y: 19.7, w: 300.2, h: 100 }), true)
  assert.equal(sameTourRect(a, { x: 12, y: 20, w: 300, h: 100 }), false)
  assert.equal(sameTourRect(null, null), true)
  assert.equal(sameTourRect(a, null), false)
})

test('guided tour: steps cover all eight workspaces and have bilingual copy', () => {
  const ids = TOUR_STEPS.map((s) => s.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(TOUR_STEPS.length >= 10)
  assert.equal(ids[0], 'welcome')
  assert.equal(ids.at(-1), 'finish')
  assert.equal(TOUR_STEPS[0].selector, null)
  assert.equal(TOUR_STEPS.at(-1).selector, null)
  const tabs = new Set(TOUR_STEPS.map((s) => s.tab))
  for (const tab of ['data', 'sql', 'pivot', 'chart', 'dashboard', 'analysis', 'knowledge', 'automation']) assert.ok(tabs.has(tab), `missing ${tab} step`)
  for (const step of TOUR_STEPS) {
    for (const lang of ['en', 'zh']) {
      assert.ok(step.copy[lang].title.length > 2, `${step.id} ${lang} title`)
      assert.ok(step.copy[lang].body.length > 20, `${step.id} ${lang} body`)
    }
    if (step.selector) {
      const selectors = step.selector.split(',').map((item) => item.trim())
      assert.ok(selectors.length >= 1)
      for (const selector of selectors) assert.match(selector, /^\[data-tour="[a-z-]+"\]$/)
    }
    // Data steps may explicitly choose Browse or Relationships.
    if (step.subtab) assert.ok(['browse', 'relations'].includes(step.subtab))
  }
  assert.ok(TOUR_UI.en.finish && TOUR_UI.zh.finish)
  assert.equal(fillTourText(TOUR_UI.en.stepAria, { n: 3, title: 'Charts' }), 'Go to step 3: Charts')
  assert.equal(fillTourText(TOUR_UI.zh.progress, { n: 2, total: 14 }), '第 2 / 14 步')
})

test('guided tour: storage helpers fail closed when localStorage is unavailable', () => {
  assert.equal(tourAutoDisabled(), false)
  assert.doesNotThrow(() => setTourAutoDisabled(true))
  assert.doesNotThrow(() => setTourAutoDisabled(false))
})
