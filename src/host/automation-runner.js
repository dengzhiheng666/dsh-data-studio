/**
 * Deterministic Data Studio automation runner.
 *
 * Runs refresh / export / notify steps while the DSH Host is alive. AI creation
 * steps are intentionally left to the native chat; this runner never calls a
 * model and never needs an API key.
 */

import { StudioError, asStudioError } from '../engine/errors.js'
import { validateReadSql } from '../engine/sql-guard.js'
import { saveExport } from '../engine/state-store.js'
import { computeNextRun } from '../shared/schedule.js'
import { csvCell } from '../shared/format.js'
import { describeSourceForHost, querySourceForHost, dialectForSource } from './source-router.js'

function nowIso() { return new Date().toISOString() }
function shortError(error) { return String(error?.message ?? error ?? '').slice(0, 1000) }
function clone(value) { return structuredClone(value) }

function findQuery(state, id) { return (state.queries || []).find((q) => q.id === id) || null }

async function querySaved(service, state, root, queryId, signal) {
  const q = findQuery(state, queryId)
  if (!q) throw new StudioError(`Saved query not found: ${queryId}`, { kind: 'not_found' })
  const sourceRaw = (state.sources || []).find((s) => s.id === q.sourceId)
  if (!sourceRaw) throw new StudioError(`Data source not found for query: ${q.name || q.id}`, { kind: 'not_found' })
  const source = service.prepareSource(sourceRaw, root)
  validateReadSql(q.sql, { dialect: dialectForSource(source) })
  return await querySourceForHost(source, q.sql, { root, limit: 1000, signal })
}

function analysisMarkdown(analysis) {
  const lines = [`# ${analysis.name || 'Analysis'}`, '']
  if (analysis.goal) lines.push(`> ${analysis.goal}`, '')
  for (const section of analysis.sections || []) {
    lines.push(`## ${section.title || 'Section'}`, '', section.content || '', '')
  }
  return lines.join('\n')
}

function buildCsv(columns, rows) {
  return '\ufeff' + [columns, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')
}

async function runSteps(service, state, root, automation, signal) {
  const messages = []
  for (let index = 0; index < (automation.steps || []).length; index += 1) {
    const step = automation.steps[index]
    const label = step.label || step.type
    try {
      switch (step.type) {
        case 'refresh_source': {
          // KFW calls this step "Refresh query data": its target is a saved
          // query. Also accept a legacy source id so older workspaces keep
          // working without manual edits.
          const query = findQuery(state, step.assetId)
          if (query) {
            const result = await querySaved(service, state, root, query.id, signal)
            query.lastRun = { at: nowIso(), ms: result.elapsedMs ?? 0, rows: result.rows?.length ?? 0, error: '' }
            query.history = [{ sql: query.sql, at: nowIso(), ms: result.elapsedMs ?? 0, rows: result.rows?.length ?? 0, error: '' }, ...(query.history || [])].slice(0, 30)
            messages.push(`${label}: ${query.name || query.id} refreshed (${result.rows?.length ?? 0} rows)`)
            break
          }
          const sourceRaw = (state.sources || []).find((s) => s.id === step.assetId)
          if (!sourceRaw) throw new StudioError('The query or source selected by refresh_source no longer exists.', { kind: 'not_found' })
          const prepared = service.prepareSource(sourceRaw, root)
          const described = await describeSourceForHost(prepared, { root, signal })
          Object.assign(sourceRaw, {
            status: 'connected', dialect: described.dialect || sourceRaw.dialect, serverVersion: described.serverVersion || sourceRaw.serverVersion,
            tables: described.tables || [], tableCount: described.tableCount ?? described.tables?.length ?? 0,
            lastConnectedAt: nowIso(), error: '',
          })
          messages.push(`${label}: ${sourceRaw.name} refreshed (${described.tableCount ?? described.tables?.length ?? 0} tables)`)
          break
        }
        case 'refresh_pivot':
        case 'refresh_chart': {
          const collection = step.type === 'refresh_pivot' ? state.pivots : state.charts
          const asset = (collection || []).find((a) => a.id === step.assetId)
          if (!asset) throw new StudioError(`The ${step.type === 'refresh_pivot' ? 'pivot' : 'chart'} selected by this step no longer exists.`, { kind: 'not_found' })
          let queryId = asset.queryId
          if (step.type === 'refresh_chart' && asset.pivotId) {
            const pivot = (state.pivots || []).find((p) => p.id === asset.pivotId)
            queryId = pivot?.queryId
          }
          if (!queryId) throw new StudioError('This asset has no dataset to refresh.', { kind: 'validation' })
          const result = await querySaved(service, state, root, queryId, signal)
          messages.push(`${label}: ${asset.name || asset.id} refreshed (${result.rows?.length ?? 0} rows)`)
          break
        }
        case 'export_csv': {
          if (!step.assetId) throw new StudioError('export_csv needs a query asset id.', { kind: 'validation' })
          const q = findQuery(state, step.assetId)
          if (!q) throw new StudioError('The query selected by export_csv no longer exists.', { kind: 'not_found' })
          const result = await querySaved(service, state, root, q.id, signal)
          const saved = saveExport(root, `${q.name || 'query'}.csv`, buildCsv(result.columns || [], result.rows || []))
          messages.push(`${label}: exported ${saved.name} (${saved.size} bytes)`)
          break
        }
        case 'export_analysis': {
          const analysis = (state.analyses || []).find((a) => a.id === step.assetId)
          if (!analysis) throw new StudioError('The analysis selected by this step no longer exists.', { kind: 'not_found' })
          const saved = saveExport(root, `${analysis.name || 'analysis'}.md`, analysisMarkdown(analysis))
          messages.push(`${label}: exported ${saved.name} (${saved.size} bytes)`)
          break
        }
        case 'export_dashboard': {
          const dashboard = (state.dashboards || []).find((d) => d.id === step.assetId)
          if (!dashboard) throw new StudioError('The dashboard selected by this step no longer exists.', { kind: 'not_found' })
          const saved = saveExport(root, `${dashboard.name || 'dashboard'}.json`, JSON.stringify(dashboard, null, 2))
          messages.push(`${label}: exported ${saved.name} (${saved.size} bytes)`)
          break
        }
        case 'notify': {
          messages.push(`${label}: ${step.message || step.label || 'notification'}`)
          break
        }
        default:
          throw new StudioError(`Unsupported automation step: ${step.type}. AI creation steps should be requested from the native chat.`, { kind: 'validation' })
      }
    } catch (error) {
      const wrapped = asStudioError(error, 'Automation step failed.', 'automation')
      wrapped.stepIndex = index
      wrapped.stepLabel = label
      throw wrapped
    }
  }
  return messages
}

export async function runAutomationOnDoc(service, docInfo, automationId) {
  if (!automationId) throw new StudioError('automationId is required.', { kind: 'validation' })
  const { doc, root, demo, queueKey } = docInfo
  const runKey = `automation:${queueKey}:${automationId}`
  if (!service.runningAutomations) service.runningAutomations = new Set()
  if (service.runningAutomations.has(runKey)) throw new StudioError('This automation is already running.', { kind: 'conflict' })
  service.runningAutomations.add(runKey)
  try {
    return await service.withQueue(queueKey, async () => {
      const draft = clone(doc.state)
      const automation = (draft.automations || []).find((a) => a.id === automationId)
      if (!automation) throw new StudioError('Automation not found.', { kind: 'not_found' })
      const started = Date.now()
      const at = nowIso()
      let status = 'ok'
      let message = ''
      try {
        const messages = await runSteps(service, draft, root, automation, undefined)
        message = messages.join(' · ') || 'Completed'
      } catch (error) {
        status = 'error'
        message = shortError(error)
      }
      automation.logs = [...(automation.logs || []), { at, status, message, ms: Date.now() - started }].slice(-80)
      automation.lastRun = { at, status, message, ms: Date.now() - started }
      automation.nextRun = automation.enabled ? computeNextRun(automation.trigger, Date.now()) : null
      automation.updatedAt = nowIso()
      await service.commitDraft(doc, draft, { demo })
      return { automationId, status, message, logs: automation.logs.slice(-12), lastRun: automation.lastRun }
    })
  } finally {
    service.runningAutomations.delete(runKey)
  }
}

export async function runAutomation(service, sessionId, automationId, options = {}) {
  const demo = options.demo === true || service.demoDocs.has(sessionId)
  const info = service.docFor(sessionId, demo)
  return runAutomationOnDoc(service, info, automationId)
}
