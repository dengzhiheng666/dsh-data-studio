import { useState } from 'react'
import { Button, Empty, ErrorNote, Icon, IconButton, NameField, Pill, Select, Spinner, TextArea, TextInput } from '../ui.jsx'
import { useSideDock, DockToggle } from '../SideDock.jsx'
import { useStudio, uid, nowIso, defaultAutomation } from '../studio-context.js'
import { computeNextRun, describeTrigger } from '../../shared/schedule.js'
import ActionMenuButton from '../ActionMenuButton.jsx'

const STEP_TYPES = ['refresh_source', 'refresh_pivot', 'refresh_chart', 'export_csv', 'export_analysis', 'export_dashboard', 'notify']
const TRIGGER_TYPES = ['manual', 'interval', 'daily', 'weekly', 'monthly']
const DAY_NAMES_ZH = ['一', '二', '三', '四', '五', '六', '日']

export default function AutomationView() {
  const studio = useStudio()
  const [dockCollapsed, toggleDock] = useSideDock('automation')
  const { doc, update, invoke, tr, t, pushToast, askAI, reloadDoc, demo } = studio
  const automations = doc.automations || []
  const activeAutomation = automations.find((a) => a.id === doc.settings?.activeAutomationId) || automations[0] || null
  const sources = doc.sources || []
  const pivots = doc.pivots || []
  const charts = doc.charts || []
  const queries = doc.queries || []
  const analyses = doc.analyses || []
  const dashboards = doc.dashboards || []
  const [running, setRunning] = useState(false)
  const [runError, setRunError] = useState('')
  const [newStepType, setNewStepType] = useState('refresh_source')

  function patch(patchObj) {
    if (!activeAutomation) return
    update((prev) => ({ ...prev, automations: (prev.automations || []).map((a) => a.id === activeAutomation.id ? { ...a, ...patchObj, updatedAt: nowIso() } : a) }))
  }
  function createAutomation() {
    const a = { ...defaultAutomation(), name: `Automation ${automations.length + 1}` }
    update((prev) => ({ ...prev, automations: [...(prev.automations || []), a], settings: { ...(prev.settings || {}), activeAutomationId: a.id } }))
  }
  function duplicateAutomation() {
    if (!activeAutomation) return
    const copy = { ...structuredClone(activeAutomation), id: uid('automation'), name: `${activeAutomation.name || 'Automation'} copy`, enabled: false, nextRun: null, lastRun: null, logs: [], createdAt: nowIso() }
    update((prev) => ({ ...prev, automations: [...(prev.automations || []), copy], settings: { ...(prev.settings || {}), activeAutomationId: copy.id } }))
  }
  function deleteAutomation() {
    if (!activeAutomation || !window.confirm(tr('confirmDeleteAutomation'))) return
    update((prev) => {
      const list = (prev.automations || []).filter((a) => a.id !== activeAutomation.id)
      const settings = { ...(prev.settings || {}) }
      if (settings.activeAutomationId === activeAutomation.id) settings.activeAutomationId = list[0]?.id || null
      return { ...prev, automations: list, settings }
    })
  }
  function setTrigger(patchTrigger) {
    if (!activeAutomation) return
    const trigger = { ...(activeAutomation.trigger || {}), ...patchTrigger }
    const nextRun = activeAutomation.enabled ? computeNextRun(trigger, Date.now()) : null
    patch({ trigger, nextRun })
  }
  function validationErrorFor(auto) {
    const steps = auto?.steps || []
    if (!steps.length) return tr('automationNeedsTargets')
    for (const step of steps) {
      if (!STEP_TYPES.includes(step.type)) return tr('automationNeedsTargets')
      if (step.type === 'notify') continue
      if (!step.assetId) return tr('automationNeedsTargets')
      let exists = false
      if (step.type === 'refresh_source' || step.type === 'export_csv') exists = queries.some((q) => q.id === step.assetId)
      else if (step.type === 'refresh_pivot') exists = pivots.some((p) => p.id === step.assetId)
      else if (step.type === 'refresh_chart') exists = charts.some((c) => c.id === step.assetId)
      else if (step.type === 'export_analysis') exists = analyses.some((a) => a.id === step.assetId)
      else if (step.type === 'export_dashboard') exists = dashboards.some((d) => d.id === step.assetId)
      if (!exists) return tr('automationNeedsTargets')
    }
    return ''
  }
  function setEnabled(enabled) {
    if (!activeAutomation) return
    if (enabled) {
      if (demo) { pushToast(tr('demoScheduleDisabled'), 'info', 4500); return }
      const invalid = validationErrorFor(activeAutomation)
      if (invalid) { pushToast(invalid, 'error', 4500); return }
    }
    const nextRun = enabled ? computeNextRun(activeAutomation.trigger || {}, Date.now()) : null
    patch({ enabled, nextRun })
  }
  function addStep() {
    if (!activeAutomation) return
    const step = { type: newStepType, label: '', assetId: '', message: '' }
    patch({ steps: [...(activeAutomation.steps || []), step] })
  }
  function patchStep(index, patchObj) {
    if (!activeAutomation) return
    patch({ steps: (activeAutomation.steps || []).map((s, i) => i === index ? { ...s, ...patchObj } : s) })
  }
  function removeStep(index) {
    if (!activeAutomation) return
    patch({ steps: (activeAutomation.steps || []).filter((_, i) => i !== index) })
  }
  function moveStep(index, dir) {
    if (!activeAutomation) return
    const list = [...(activeAutomation.steps || [])]
    const j = index + dir
    if (j < 0 || j >= list.length) return
    ;[list[index], list[j]] = [list[j], list[index]]
    patch({ steps: list })
  }
  async function runNow() {
    if (!activeAutomation) return
    setRunning(true); setRunError('')
    try {
      const res = await invoke('automation.run', { automationId: activeAutomation.id, demo })
      pushToast(res.status === 'ok' ? tr('automationRanOk') : tr('automationRanError', { message: res.message }), res.status === 'ok' ? 'success' : 'error', 4500)
      await reloadDoc()
    } catch (error) { setRunError(String(error?.message ?? error)); pushToast(String(error?.message ?? error), 'error', 4500) } finally { setRunning(false) }
  }
  function askAutomation() {
    if (!activeAutomation) return
    askAI(`${tr('automationAiPrompt')}\n\nAutomation: ${activeAutomation.name} (${activeAutomation.id})\n可用数据源: ${sources.map((s) => `${s.name}(${s.id})`).join(', ')}\n可用查询: ${queries.map((q) => `${q.name}(${q.id})`).join(', ')}\n可用透视: ${pivots.map((p) => `${p.name}(${p.id})`).join(', ')}\n可用图表: ${charts.map((c) => `${c.name}(${c.id})`).join(', ')}\n可用分析: ${analyses.map((a) => `${a.name}(${a.id})`).join(', ')}\n支持的 step 类型: ${STEP_TYPES.join(', ')}`)
  }

  if (!activeAutomation) {
    return <div className="kds-view kds-view-center"><Empty icon="automation" title={tr('autoEmptyTitle')} action={<ActionMenuButton action="newAutomation" menuTitle={tr('newAutomation')} onManual={createAutomation} kind="primary" icon="plus">{tr('newAutomation')}</ActionMenuButton>}>{tr('autoEmptyBody')}</Empty></div>
  }

  const trigger = activeAutomation.trigger || { type: 'manual' }
  const targetOptions = (type) => {
    if (type === 'refresh_source') return queries.map((q) => [q.id, q.name])
    if (type === 'refresh_pivot') return pivots.map((p) => [p.id, p.name])
    if (type === 'refresh_chart') return charts.map((c) => [c.id, c.name])
    if (type === 'export_csv') return queries.map((q) => [q.id, q.name])
    if (type === 'export_analysis') return analyses.map((a) => [a.id, a.name])
    if (type === 'export_dashboard') return dashboards.map((d) => [d.id, d.name])
    return []
  }
  const logs = [...(activeAutomation.logs || [])].reverse().slice(0, 30)

  return (
    <div className="kds-view kds-automation-view kds-right-dock-view" data-tour="automation-view">
      <aside className={`kds-view-side kds-auto-side kds-right-dock ${dockCollapsed ? 'is-collapsed' : ''}`}>
        <div className="kds-side-head"><div className="kds-side-title">{tr('automations')}</div><ActionMenuButton action="newAutomation" menuTitle={tr('newAutomation')} onManual={createAutomation} size="sm" kind="primary" icon="plus">{tr('new')}</ActionMenuButton><DockToggle collapsed={dockCollapsed} onToggle={toggleDock} label={tr('automations')} tr={tr} /></div>
        <div className="kds-side-list">
          {automations.map((a) => (
            <button key={a.id} type="button" data-kds-kind="automation" data-kds-id={a.id} data-kds-title={a.name || tr('automation')} className={`kds-side-item ${a.id === activeAutomation.id ? 'is-active' : ''}`} onClick={() => { update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeAutomationId: a.id } })); setRunError('') }}>
              <span className={`kds-dot kds-dot-${a.enabled ? 'ok' : 'idle'}`} />
              <span className="kds-side-item-text"><span className="kds-side-item-name">{a.name || tr('automation')}</span><span className="kds-side-item-sub">{describeTrigger(a.trigger)}</span></span>
            </button>
          ))}
        </div>
        <div className="kds-side-foot"><div className="kds-side-hint">{tr('automationSideHint')}</div></div>
      </aside>

      <div className="kds-auto-main">
        <div className="kds-toolbar">
          <NameField className="kds-auto-name" value={activeAutomation.name || ''} onChange={(e) => patch({ name: e.target.value })} aria-label={tr('automationName')} />
          <label className="kds-check kds-check-inline"><input type="checkbox" checked={activeAutomation.enabled === true} onChange={(e) => setEnabled(e.target.checked)} /><span>{tr('enabled')}</span></label>
          <div className="kds-toolbar-spacer" />
          <Button size="sm" kind="ghost" icon="sparkles" onClick={askAutomation}>{tr('askAi')}</Button>
          <Button size="sm" icon="copy" onClick={duplicateAutomation}>{tr('duplicate')}</Button>
          <Button size="sm" kind="ghost" icon="trash" onClick={deleteAutomation}>{tr('delete')}</Button>
          <ActionMenuButton action="runAutomation" menuTitle={activeAutomation.enabled ? tr('runNow') : tr('dryRun')} onManual={runNow} size="sm" kind="primary" icon={running ? undefined : 'play'} disabled={running}>{running ? <><Spinner />{tr('running')}</> : (activeAutomation.enabled ? tr('runNow') : tr('dryRun'))}</ActionMenuButton>
        </div>
        {runError ? <div className="kds-pad"><ErrorNote>{runError}</ErrorNote></div> : null}
        <div className="kds-auto-scroll" data-kds-kind="automation" data-kds-id={activeAutomation.id} data-kds-title={activeAutomation.name || tr('automation')}>
          <div className="kds-auto-card">
            <div className="kds-auto-card-head"><h3>{tr('schedule')}</h3><Pill tone={activeAutomation.enabled ? 'success' : 'neutral'}>{activeAutomation.enabled ? tr('enabled') : tr('disabled')}</Pill></div>
            <TextArea rows={2} className="kds-auto-desc" value={activeAutomation.description || ''} onChange={(e) => patch({ description: e.target.value })} placeholder={tr('automationDescPlaceholder')} />
            <div className="kds-form-grid kds-form-grid-4">
              <label className="kds-config-field"><span>{tr('triggerType')}</span><Select value={trigger.type || 'manual'} onChange={(e) => setTrigger({ type: e.target.value })}>{TRIGGER_TYPES.map((id) => <option key={id} value={id}>{tr(`trigger_${id}`)}</option>)}</Select></label>
              {trigger.type === 'interval' ? <label className="kds-config-field"><span>{tr('everyMinutes')}</span><TextInput type="number" min={5} max={10080} value={trigger.everyMinutes ?? 60} onChange={(e) => setTrigger({ everyMinutes: Math.max(5, Math.min(10080, Number(e.target.value) || 60)) })} /></label> : null}
              {['daily', 'weekly', 'monthly'].includes(trigger.type) ? <label className="kds-config-field"><span>{tr('timeOfDay')}</span><TextInput type="time" value={trigger.time || '08:00'} onChange={(e) => setTrigger({ time: e.target.value })} /></label> : null}
              {trigger.type === 'monthly' ? <label className="kds-config-field"><span>{tr('dayOfMonth')}</span><TextInput type="number" min={1} max={28} value={trigger.day ?? 1} onChange={(e) => setTrigger({ day: Math.max(1, Math.min(28, Number(e.target.value) || 1)) })} /></label> : null}
            </div>
            {trigger.type === 'weekly' ? (
              <div className="kds-weekdays"><span>{tr('weekdays')}</span>{(trigger.days?.length ? trigger.days : [1, 2, 3, 4, 5]).map((day) => (
                <label key={day} className="kds-check kds-check-inline"><input type="checkbox" checked={(trigger.days || [1, 2, 3, 4, 5]).includes(day)} onChange={(e) => setTrigger({ days: e.target.checked ? [...new Set([...(trigger.days || [1, 2, 3, 4, 5]), day])].sort((a, b) => a - b) : (trigger.days || [1, 2, 3, 4, 5]).filter((d) => d !== day) })} /><span>{tr('weekday')}{tr('day' + day)}</span></label>
              ))}</div>
            ) : null}
            <div className="kds-auto-next">{activeAutomation.enabled ? (activeAutomation.nextRun ? <><Icon name="clock" size={13} />{tr('nextRun')}: {new Date(activeAutomation.nextRun).toLocaleString()}</> : <span className="kds-muted">{tr('nextRunManual')}</span>) : <span className="kds-muted">{tr('disabledHint')}</span>}</div>
            <p className="kds-form-hint">{tr('automationScheduleHint')}</p>
          </div>

          <div className="kds-auto-card">
            <div className="kds-auto-card-head"><h3>{tr('runbook')}</h3><span className="kds-muted">{tr('stepsCount', { count: activeAutomation.steps?.length || 0 })}</span></div>
            <div className="kds-runbook-list">
              {(activeAutomation.steps || []).map((step, index) => (
                <div key={index} data-kds-kind="automation_step" data-kds-id={String(index)} data-kds-title={step.label || tr(`step_${step.type}`)} className="kds-runbook-step">
                  <div className="kds-runbook-index">{index + 1}</div>
                  <div className="kds-runbook-fields">
                    <div className="kds-runbook-row">
                      <Select value={step.type} onChange={(e) => patchStep(index, { type: e.target.value, assetId: '' })} aria-label={tr('stepType')}>{STEP_TYPES.map((type) => <option key={type} value={type}>{tr(`step_${type}`)}</option>)}</Select>
                      <input className="kds-input" value={step.label || ''} onChange={(e) => patchStep(index, { label: e.target.value })} placeholder={tr('stepLabel')} />
                    </div>
                    {step.type === 'notify' ? <TextInput value={step.message || ''} onChange={(e) => patchStep(index, { message: e.target.value })} placeholder={tr('notifyPlaceholder')} /> : (
                      <Select value={step.assetId || ''} onChange={(e) => patchStep(index, { assetId: e.target.value })} aria-label={tr('stepTarget')}><option value="">{tr('selectTarget')}</option>{targetOptions(step.type).map(([id, name]) => <option key={id} value={id}>{name || id}</option>)}</Select>
                    )}
                  </div>
                  <div className="kds-runbook-actions">
                    <IconButton icon="chevron" label={tr('moveUp')} onClick={() => moveStep(index, -1)} className="kds-rot-180" />
                    <IconButton icon="chevron" label={tr('moveDown')} onClick={() => moveStep(index, 1)} />
                    <IconButton icon="trash" label={tr('remove')} onClick={() => removeStep(index)} />
                  </div>
                </div>
              ))}
              {!(activeAutomation.steps || []).length ? <div className="kds-runbook-empty">{tr('runbookEmpty')}</div> : null}
            </div>
            <div className="kds-runbook-add">
              <Select value={newStepType} onChange={(e) => setNewStepType(e.target.value)} aria-label={tr('stepType')}>{STEP_TYPES.map((type) => <option key={type} value={type}>{tr(`step_${type}`)}</option>)}</Select>
              <Button icon="plus" onClick={addStep}>{tr('addStep')}</Button>
            </div>
          </div>

          <div className="kds-auto-card">
            <div className="kds-auto-card-head"><h3>{tr('runHistory')}</h3>{activeAutomation.lastRun ? <span className="kds-muted">{tr('lastRun')}: {new Date(activeAutomation.lastRun.at).toLocaleString()}</span> : null}</div>
            {logs.length ? <div className="kds-auto-logs">{logs.map((log, i) => (
              <div key={i} className={`kds-auto-log ${log.status === 'ok' ? 'is-ok' : 'is-error'}`}>
                <span className="kds-auto-log-icon"><Icon name={log.status === 'ok' ? 'check' : 'warning'} size={13} /></span>
                <div><div className="kds-auto-log-message">{log.message || log.status}</div><div className="kds-auto-log-time">{new Date(log.at).toLocaleString()}{log.ms != null ? ` · ${log.ms} ms` : ''}</div></div>
              </div>
            ))}</div> : <div className="kds-runbook-empty">{tr('noRunsYet')}</div>}
          </div>
        </div>
      </div>
    </div>
  )
}
