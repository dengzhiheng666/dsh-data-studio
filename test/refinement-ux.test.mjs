import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { en, zh } from '../src/client/i18n.js'
import { TOUR_STEPS } from '../src/client/tour-steps.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8')

test('primary buttons use the DSH foreground token instead of hard-coded white text', () => {
  const css = read('src/client/styles.css')
  assert.match(css, /--kds-on-accent:\s*var\(--dsw-alias-label-primary-foreground/)
  assert.match(css, /--kds-primary-fill:\s*var\(--dsw-alias-button-primary-fill/)
  assert.match(css, /\.kds-btn-primary\s*\{[^}]*color:\s*var\(--kds-on-accent\)/)
  assert.match(css, /\.kds-btn-primary:hover:not\(:disabled\)\s*\{[^}]*color:\s*var\(--kds-on-accent\)/)
  assert.doesNotMatch(css, /\.kds-btn-primary\s*\{[^}]*color:\s*#fff/)
  // The brand mark is an explicit teal lockup so it remains visible when the
  // DSH dark theme maps the generic brand-primary alias to near-white.
  assert.match(css, /--kds-brand-fill:\s*linear-gradient\(145deg,\s*#0f766e,\s*#155e75\)/)
})

test('the global right-click hint explains quoting for DSH Agent', () => {
  const page = read('src/client/DataStudioPage.jsx')
  assert.match(page, /data-tour="agent-hint"/)
  assert.match(page, /tr\('agentHintTitle'\)/)
  assert.match(page, /tr\('agentHintBody'\)/)
  assert.match(page, /contextInstructionFor/)
  const agentStep = TOUR_STEPS.find((step) => step.id === 'agent')
  assert.ok(agentStep)
  assert.match(agentStep.selector, /agent-hint/)
  assert.match(agentStep.copy.zh.body, /右键/)
  assert.match(agentStep.copy.en.body, /Right-click/)
})

test('generic Ask AI buttons are gone; only the two dedicated agent workflows remain', () => {
  const viewDir = path.join(root, 'src/client/views')
  const views = fs.readdirSync(viewDir).filter((name) => name.endsWith('.jsx'))
  const all = views.map((name) => read(`src/client/views/${name}`)).join('\n')
  for (const label of ['askAi', 'askAiFix', 'askAiToBuild', 'askAiPlan', 'generateAll', 'generateSection']) {
    assert.doesNotMatch(all, new RegExp(`tr\\(['"]${label}['"]\\)`), `${label} should no longer render`)
  }
  const calls = [...all.matchAll(/\baskAI\(/g)].length
  assert.equal(calls, 2, 'only dashboard optimize and analysis generate/layout call askAI')
  const dashboard = read('src/client/views/DashboardView.jsx')
  const analysis = read('src/client/views/AnalysisView.jsx')
  assert.match(dashboard, /data-tour="dsh-optimize"/)
  assert.match(dashboard, /dshOptimizeDashboardPrompt/)
  assert.match(analysis, /data-tour="dsh-generate-analysis"/)
  assert.match(analysis, /dshGenerateLayoutPrompt/)
  assert.doesNotMatch(analysis, /askAiPlan|generateAll|generateSection/)
  // Primary creation/run controls perform their labelled action on the first
  // click. Generic agent hand-off no longer hides behind an unlabelled menu;
  // it lives in the global right-click reference menu.
  const primary = read('src/client/ActionMenuButton.jsx')
  assert.doesNotMatch(primary, /openActionMenu|studio\.openActionMenu/)
  assert.match(primary, /onClick=\{onClick \|\| onManual\}/)
  const page = read('src/client/DataStudioPage.jsx')
  assert.doesNotMatch(page, /function openActionMenu|openActionMenu,/)
  assert.match(page, /function buildElementMenuItems/)
  // Layout widgets are keyboard-selectable and support direct move/resize keys.
  assert.match(dashboard, /tabIndex=\{editMode \? 0 : undefined\}/)
  assert.match(dashboard, /onKeyDown=\{\(event\) => \{[\s\S]*?resizeWidget\(w\.id, delta\[0\], delta\[1\]\)[\s\S]*?moveWidget\(w\.id, delta\[0\], delta\[1\]\)/)
  assert.match(dashboard, /dashboardWidgetA11y/)
  // Analysis sends no literal "none" query id; the prompt resolves an unbound query.
  assert.match(analysis, /queryId: activeAnalysis\.queryId \|\| ''/)
  assert.doesNotMatch(analysis, /activeAnalysis\.queryId \|\| tr\('none'\)/)
  assert.match(en.dshGenerateLayoutPrompt, /if no query is bound/i)
  assert.match(zh.dshGenerateLayoutPrompt, /尚未绑定查询/)
})

test('new refinement copy exists in both English and Chinese', () => {
  const keys = [
    'agentHintTitle', 'agentHintBody', 'agentHintClose',
    'dashFilters', 'dashFilterAll', 'dashFilterReset', 'dashFilterHint', 'dashFilterActiveCount',
    'dashboardDragHint', 'dashboardWidgetA11y', 'dshOptimizeLayout', 'agentSending', 'dshOptimizeDashboardPrompt',
    'dshGenerateLayout', 'dshGenerateLayoutHint', 'dshGenerateLayoutPrompt',
    'reportTheme', 'reportThemeHint', 'reportTheme_ivory', 'reportTheme_navy', 'reportTheme_mist', 'reportTheme_midnight',
    'exportReport', 'exportMenuTitle', 'exportMenuHint', 'exportFormatHtml', 'exportFormatPdf', 'exportFormatDocx',
    'exportFormatMarkdown', 'exportFormatJson', 'exporting', 'exported', 'exportFailed',
    'chartWaterfallYRange', 'chartWaterfallYMin', 'chartWaterfallYMax', 'chartWaterfallYHint', 'chartWaterfallYReset',
    'chartWaterfallYInvalid',
  ]
  for (const key of keys) {
    assert.equal(typeof en[key], 'string', `missing English copy: ${key}`)
    assert.ok(en[key].trim().length > 0, `empty English copy: ${key}`)
    assert.equal(typeof zh[key], 'string', `missing Chinese copy: ${key}`)
    assert.ok(zh[key].trim().length > 0, `empty Chinese copy: ${key}`)
  }
  for (const id of ['ivory', 'navy', 'mist', 'midnight']) {
    assert.notEqual(en[`reportTheme_${id}`], zh[`reportTheme_${id}`])
  }
  assert.match(en.dshOptimizeDashboardPrompt, /\{id\}.*\{cols\}.*\{rows\}/s)
  assert.match(zh.dshOptimizeDashboardPrompt, /\{id\}.*\{cols\}.*\{rows\}/s)
  assert.match(en.dshGenerateLayoutPrompt, /\{id\}.*\{queryId\}/s)
  assert.match(zh.dshGenerateLayoutPrompt, /\{id\}.*\{queryId\}/s)
})
