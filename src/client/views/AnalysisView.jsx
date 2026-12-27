import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Button, Empty, ErrorNote, Icon, IconButton, NameField, Pill, Select, Spinner,
} from '../ui.jsx'
import { useSideDock, DockToggle } from '../SideDock.jsx'
import { useStudio, uid, nowIso, defaultAnalysis } from '../studio-context.js'
import ChartHost from '../ChartHost.jsx'
import KnowledgeQuoteDialog from './KnowledgeQuoteDialog.jsx'
import ActionMenuButton from '../ActionMenuButton.jsx'
import ContextMenu from '../ContextMenu.jsx'
import ReportPaper from '../report/ReportPaper.jsx'
import { REPORT_CSS } from '../report/report-styles.js'
import { REPORT_EXPORT_FORMATS, exportAnalysisReport } from '../report-export.js'
import {
  REPORT_THEMES,
  buildReportVisualModels,
  citationSourceLabel,
  getReportTheme,
  orderedCitations,
  reportThemeSwatchStyle,
} from '../../shared/report.js'

function templateSections(lang, kind = 'review') {
  const zh = String(lang).toLowerCase().startsWith('zh')
  if (kind === 'data-quality') {
    return zh ? [
      { title: '评估范围', prompt: '说明数据源、表、字段、行数、时间范围与本次分析的限制。' },
      { title: '完整性检查', prompt: '找出空值、缺失的主键、重复记录和异常的字段分布，引用查询结果。' },
      { title: '质量风险', prompt: '按影响程度排序数据质量问题，并说明这些问题如何影响业务判断。' },
      { title: '改进建议', prompt: '给出可执行的清洗、校验和长期数据治理建议。' },
    ] : [
      { title: 'Scope', prompt: 'Describe sources, tables, fields, row counts, period and limits.' },
      { title: 'Completeness', prompt: 'Find nulls, missing keys, duplicate records and unusual distributions, citing the query results.' },
      { title: 'Quality risks', prompt: 'Prioritize data-quality issues by business impact.' },
      { title: 'Recommendations', prompt: 'Give actionable cleaning, validation and data-governance recommendations.' },
    ]
  }
  if (kind === 'sales') {
    return zh ? [
      { title: '执行摘要', prompt: '用三到五条要点总结销售表现，给出关键数字。' },
      { title: '产品与区域', prompt: '分析产品、区域与渠道的差异，引用具体指标。' },
      { title: '趋势与异常', prompt: '描述趋势、异常值和可能原因，不要编造未提供的数据。' },
      { title: '行动计划', prompt: '给出短期与中期可执行的行动建议。' },
    ] : [
      { title: 'Executive summary', prompt: 'Summarize sales performance in three to five bullets with key numbers.' },
      { title: 'Products and regions', prompt: 'Analyze differences across products, regions and channels with specific metrics.' },
      { title: 'Trends and anomalies', prompt: 'Describe trends, outliers and plausible causes without inventing data.' },
      { title: 'Action plan', prompt: 'Give executable short-term and medium-term recommendations.' },
    ]
  }
  return zh ? [
    { title: '执行摘要', prompt: '用三到五条要点回答核心业务问题，并引用关键数字。' },
    { title: '关键发现', prompt: '展开最重要的发现，每条都基于数据集中的证据。' },
    { title: '数据与限制', prompt: '说明使用的数据、统计口径、局限和可能的风险。' },
    { title: '建议与下一步', prompt: '给出按优先级排序的可执行建议和下一步验证动作。' },
  ] : [
    { title: 'Executive summary', prompt: 'Answer the core business question in three to five bullets with key numbers.' },
    { title: 'Key findings', prompt: 'Explain the most important findings, each grounded in evidence from the dataset.' },
    { title: 'Data and limits', prompt: 'Describe the data, definitions, limitations and risks.' },
    { title: 'Recommendations', prompt: 'Give prioritized, actionable next steps and validation ideas.' },
  ]
}

function appendCitationMarker(content, number) {
  const text = String(content || '').trimEnd()
  return text ? `${text} [${number}]` : `[${number}]`
}

function editChartConfig(chart) {
  const config = {
    ...chart,
    title: '',
    showLegend: chart.showLegend !== false,
    compact: true,
    valueFormat: chart.valueFormat || chart.numberFormat || 'auto',
  }
  if (chart.showLabels !== undefined) config.showLabels = chart.showLabels === true
  return config
}

function ReportCitations({ citations, tr, editable = false, onRemove }) {
  const entries = orderedCitations(citations)
  if (!entries.length) return null
  return (
    <section className="kds-report-citations" aria-label={tr('citationsTitle')}>
      <div className="kds-report-citations-head">
        <span className="kds-report-citations-mark"><Icon name="knowledge" size={15} /></span>
        <div className="kds-report-citations-heading"><h3>{tr('citationsTitle')}</h3><p>{tr('citationsHint')}</p></div>
        <Pill tone="neutral">{entries.length}</Pill>
      </div>
      <ol className="kds-citation-list">
        {entries.map((citation, index) => (
          <li key={citation.chunkId || citation.id || index} id={`kds-citation-${citation.number}`} data-kds-kind="citation" data-kds-id={citation.chunkId || citation.id || String(citation.number || index)} data-kds-title={citation.title || citation.documentTitle || tr('untitledSource')} className="kds-citation-item">
            <span className="kds-citation-number">[{citation.number}]</span>
            <div className="kds-citation-body">
              <div className="kds-citation-title">
                <strong>{citation.title || citation.documentTitle || tr('untitledSource')}</strong>
                {citation.heading ? <span>§ {citation.heading}</span> : null}
                {editable && onRemove ? <IconButton icon="close" label={tr('removeCitation')} onClick={() => onRemove(citation.number)} /> : null}
              </div>
              {citation.snippet ? <blockquote className="kds-citation-quote">{citation.snippet}</blockquote> : null}
              <div className="kds-citation-meta">
                <Pill tone="neutral">{citationSourceLabel(citation.sourceType, tr)}</Pill>
                {citation.source && /^https?:\/\//i.test(citation.source) ? <a href={citation.source} target="_blank" rel="noreferrer">{citation.source}</a> : <span>{citation.source}</span>}
                {citation.query ? <span>{tr('citationQuery')}: {citation.query}</span> : null}
                {citation.chunkId ? <code>{citation.chunkId}</code> : null}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

function ReportVisualCard({ model, tr, isZh, onOpen, onRemove }) {
  const chart = model.chart || {}
  const title = chart.name || chart.title || chart.id || tr('chart')
  let body
  if (model.error) {
    body = <div className="kds-report-visual-empty"><Icon name="warning" size={16} /><span>{tr('reportChartError')}: {model.error}</span></div>
  } else if (model.loading) {
    body = <div className="kds-report-visual-empty"><Icon name="clock" size={16} /><span>{tr('reportChartLoading')}</span></div>
  } else if (!model.hasData) {
    body = <div className="kds-report-visual-empty"><Icon name="chart" size={16} /><span>{tr('reportChartNoData')}</span></div>
  } else {
    body = <ChartHost chart={editChartConfig(chart)} data={model.data} height={238} />
  }
  return (
    <article className="kds-report-visual" data-kds-kind="chart" data-kds-id={chart.id} data-kds-title={title}>
      <div className="kds-report-visual-head">
        <span className="kds-report-visual-icon"><Icon name="chart" size={14} /></span>
        <div className="kds-report-visual-title">
          <strong title={title}>{title}</strong>
          <small>{isZh ? tr(`charttype_${chart.type}`) : chart.type}{model.pivot ? ` · ${model.pivot.name || model.pivot.id}` : ''}</small>
        </div>
        <Button size="sm" kind="ghost" icon="external" onClick={() => onOpen(chart.id)}>{tr('editChart')}</Button>
        <IconButton icon="close" label={tr('removeChartFromReport')} onClick={() => onRemove(chart.id)} />
      </div>
      <div className="kds-report-visual-body">{body}</div>
    </article>
  )
}

export default function AnalysisView() {
  const studio = useStudio()
  const [dockCollapsed, toggleDock] = useSideDock('analysis')
  const {
    doc, update, tr, askAI, pushToast, lang, isZh, invoke, results, cacheResult, agentPending,
  } = studio
  const analyses = doc.analyses || []
  const queries = doc.queries || []
  const charts = doc.charts || []
  const pivots = doc.pivots || []
  const activeAnalysis = analyses.find((a) => a.id === doc.settings?.activeAnalysisId) || analyses[0] || null
  const [preview, setPreview] = useState(true)
  const [activeSectionIndex, setActiveSectionIndex] = useState(0)
  const [visualErrors, setVisualErrors] = useState({})
  const [quoteSection, setQuoteSection] = useState(null)
  const [exportMenu, setExportMenu] = useState(null)
  const [exporting, setExporting] = useState('')
  const exportRootRef = useRef(null)
  const previewScrollRef = useRef(null)
  const sections = activeAnalysis?.sections || []
  const sectionIndex = Math.min(activeSectionIndex, Math.max(0, sections.length - 1))
  const attachments = activeAnalysis?.attachments || []
  const attachedCharts = attachments.map((attachment) => attachment?.type === 'chart' ? charts.find((chart) => chart.id === attachment.id) : null).filter(Boolean)
  const availableCharts = charts.filter((chart) => !attachments.some((attachment) => attachment?.type === 'chart' && attachment.id === chart.id))
  const neededQueryIds = [...new Set(attachedCharts.map((chart) => {
    if (chart.pivotId) return pivots.find((pivot) => pivot.id === chart.pivotId)?.queryId || activeAnalysis?.queryId || ''
    return chart.queryId || activeAnalysis?.queryId || ''
  }).filter(Boolean))]
  const missingQueryKey = neededQueryIds.filter((queryId) => !results?.has?.(queryId)).join('|')
  const theme = getReportTheme(activeAnalysis?.reportTheme)
  const datasetName = useMemo(() => queries.find((query) => query.id === activeAnalysis?.queryId)?.name || '', [queries, activeAnalysis?.queryId])
  const preparedAt = useMemo(() => new Date().toISOString(), [activeAnalysis?.id, activeAnalysis?.updatedAt, lang])
  const models = useMemo(() => buildReportVisualModels({
    analysis: activeAnalysis, charts, pivots, results, tr, errors: visualErrors,
  }), [activeAnalysis, charts, pivots, results, visualErrors, tr])

  useEffect(() => {
    if (!missingQueryKey) return undefined
    let alive = true
    setVisualErrors({})
    ;(async () => {
      for (const queryId of missingQueryKey.split('|')) {
        try {
          const result = await invoke('query.run', { queryId, limit: 2000 })
          if (!alive) return
          cacheResult(queryId, result)
          setVisualErrors((previous) => { const next = { ...previous }; delete next[queryId]; return next })
        } catch (error) {
          if (alive) setVisualErrors((previous) => ({ ...previous, [queryId]: String(error?.message ?? error) }))
        }
      }
    })()
    return () => { alive = false }
    // The key changes as results arrive; the effect must not run on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingQueryKey])

  function createAnalysis() {
    const queryId = doc.settings?.activeQueryId || queries[0]?.id || ''
    const a = {
      ...defaultAnalysis(queryId, ''),
      name: `Analysis ${analyses.length + 1}`,
      sections: templateSections(lang, 'review').map((s) => ({ ...s, id: uid('section'), content: '', status: 'idle' })),
    }
    update((prev) => ({ ...prev, analyses: [...(prev.analyses || []), a], settings: { ...(prev.settings || {}), activeAnalysisId: a.id } }))
    setActiveSectionIndex(0)
    setPreview(true)
  }
  function duplicateAnalysis() {
    if (!activeAnalysis) return
    const copy = { ...structuredClone(activeAnalysis), id: uid('analysis'), name: `${activeAnalysis.name || 'Analysis'} copy`, createdAt: nowIso(), updatedAt: nowIso() }
    update((prev) => ({ ...prev, analyses: [...(prev.analyses || []), copy], settings: { ...(prev.settings || {}), activeAnalysisId: copy.id } }))
    setActiveSectionIndex(0)
    setPreview(true)
  }
  function deleteAnalysis() {
    if (!activeAnalysis || !window.confirm(tr('confirmDeleteAnalysis'))) return
    update((prev) => {
      const list = (prev.analyses || []).filter((a) => a.id !== activeAnalysis.id)
      const settings = { ...(prev.settings || {}) }
      if (settings.activeAnalysisId === activeAnalysis.id) settings.activeAnalysisId = list[0]?.id || null
      return { ...prev, analyses: list, settings }
    })
    setPreview(true)
  }
  function patchAnalysis(patch) {
    if (!activeAnalysis) return
    update((prev) => ({ ...prev, analyses: (prev.analyses || []).map((a) => a.id === activeAnalysis.id ? { ...a, ...patch, updatedAt: nowIso() } : a) }))
  }
  function selectAnalysis(id) {
    update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeAnalysisId: id } }))
    setActiveSectionIndex(0)
    setPreview(true)
  }
  function patchSection(index, patch) {
    const next = sections.map((s, i) => i === index ? { ...s, ...patch, updatedAt: nowIso() } : s)
    patchAnalysis({ sections: next })
  }
  function citeKnowledgeResult(sectionIndex, result, queryText) {
    if (!activeAnalysis || !result?.chunkId) return
    const current = orderedCitations(activeAnalysis.citations)
    let citation = current.find((item) => item.chunkId === result.chunkId)
    if (!citation) {
      citation = {
        id: uid('cite'),
        number: current.reduce((max, item) => Math.max(max, Number(item.number) || 0), 0) + 1,
        chunkId: result.chunkId,
        documentId: result.documentId,
        title: result.title || tr('untitledSource'),
        sourceType: result.sourceType || 'text',
        source: result.source || '',
        heading: result.heading || '',
        snippet: result.snippet || String(result.content || '').slice(0, 280),
        content: String(result.content || '').slice(0, 4000),
        query: queryText || result.query || '',
        score: result.score ?? null,
        addedAt: nowIso(),
      }
    }
    const next = sections.map((section, index) => index === sectionIndex
      ? { ...section, content: appendCitationMarker(section.content, citation.number), updatedAt: nowIso() }
      : section)
    patchAnalysis({ sections: next, citations: current.some((item) => item.chunkId === citation.chunkId) ? current : [...current, citation] })
    setQuoteSection(null)
    pushToast(tr('citationAdded', { number: citation.number }), 'success')
  }
  function removeCitation(number) {
    if (!activeAnalysis) return
    const current = orderedCitations(activeAnalysis.citations)
    const remaining = current.filter((citation) => citation.number !== number)
    const mapping = new Map(remaining.map((citation, index) => [citation.number, index + 1]))
    const renumbered = remaining.map((citation, index) => ({ ...citation, number: index + 1 }))
    const nextSections = sections.map((section) => ({
      ...section,
      content: String(section.content || '').replace(/\[(\d+)\]/g, (match, raw) => {
        const value = Number(raw)
        if (value === number) return ''
        return mapping.has(value) ? `[${mapping.get(value)}]` : match
      }).replace(/[ \t]{2,}/g, ' ').trimEnd(),
    }))
    patchAnalysis({ sections: nextSections, citations: renumbered })
  }
  function addSection() {
    patchAnalysis({ sections: [...sections, { id: uid('section'), title: tr('newSection'), prompt: '', content: '', status: 'idle' }] })
    setActiveSectionIndex(sections.length)
    setPreview(false)
  }
  function removeSection(index) {
    if (!window.confirm(tr('confirmDeleteSection'))) return
    patchAnalysis({ sections: sections.filter((_, i) => i !== index) })
    setActiveSectionIndex(Math.max(0, index - 1))
  }
  function applyTemplate(kind) {
    if (!activeAnalysis) return
    if (sections.some((section) => String(section.content || '').trim()) && !window.confirm(tr('resetTemplateConfirm'))) {
      patchAnalysis({ templateId: activeAnalysis.templateId || '' })
      return
    }
    const tpl = templateSections(lang, kind)
    patchAnalysis({ templateId: kind, sections: tpl.map((s) => ({ ...s, id: uid('section'), content: '', status: 'idle' })) })
    setActiveSectionIndex(0)
    setPreview(false)
  }
  function focusSection(index) {
    setActiveSectionIndex(index)
    if (!preview) return
    requestAnimationFrame(() => {
      const scroller = previewScrollRef.current
      if (!scroller) return
      const sectionsInPaper = scroller.querySelectorAll('[data-kds-kind="report_section"]')
      const target = sectionsInPaper[index]
      if (target?.scrollIntoView) {
        try { target.scrollIntoView({ behavior: 'smooth', block: 'start' }) } catch { /* older engines */ }
      }
    })
  }
  function addChartToReport(chartId) {
    if (!activeAnalysis || !chartId || attachments.some((attachment) => attachment?.type === 'chart' && attachment.id === chartId)) return
    patchAnalysis({ attachments: [...attachments, { type: 'chart', id: chartId }] })
  }
  function removeChartFromReport(chartId) {
    if (!activeAnalysis) return
    patchAnalysis({ attachments: attachments.filter((attachment) => !(attachment?.type === 'chart' && attachment.id === chartId)) })
  }
  function openChart(chartId) {
    update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeChartId: chartId, activeTab: 'chart' } }))
  }
  async function askGenerateLayout() {
    if (!activeAnalysis) return
    await askAI(tr('dshGenerateLayoutPrompt', { id: activeAnalysis.id, queryId: activeAnalysis.queryId || '' }))
  }
  function openExportMenu(anchor) {
    const rect = anchor?.getBoundingClientRect?.()
    if (!rect) return
    const bounds = anchor.closest('[data-kds-root]')?.getBoundingClientRect?.()
    const left = bounds?.left ?? 8
    const right = bounds?.right ?? window.innerWidth
    const width = 264
    const x = Math.max(left + 8, Math.min(rect.right - width, right - width - 8))
    setExportMenu({ x: Math.round(x), y: Math.round(rect.bottom + 5) })
  }
  function buildExportMenuItems() {
    const items = [{ heading: `${tr('exportMenuTitle')} · ${tr(theme.nameKey)}` }]
    for (const format of REPORT_EXPORT_FORMATS) {
      items.push({
        id: format.id,
        label: tr(format.labelKey),
        icon: format.icon,
        hint: tr('exportMenuHint'),
        disabled: Boolean(exporting),
        onSelect: () => { runExport(format.id) },
      })
    }
    return items
  }
  async function runExport(format) {
    if (!activeAnalysis || exporting) return
    setExporting(format)
    try {
      const paperElement = exportRootRef.current?.querySelector('.kds-report-paper') || null
      const result = await exportAnalysisReport({
        format,
        analysis: activeAnalysis,
        theme,
        tr,
        lang,
        preparedAt,
        datasetName,
        models,
        paperElement,
      })
      pushToast(tr('exported', { format: result.label }), 'success', 3600)
    } catch (error) {
      pushToast(tr('exportFailed', { message: String(error?.message ?? error) }), 'error', 6000)
    } finally {
      setExporting('')
    }
  }

  if (!activeAnalysis) {
    return (
      <div className="kds-view kds-view-center">
        <style>{REPORT_CSS}</style>
        <Empty icon="analysis" title={tr('analysisEmptyTitle')} action={<ActionMenuButton action="newAnalysis" menuTitle={tr('newAnalysis')} onManual={createAnalysis} kind="primary" icon="plus">{tr('newAnalysis')}</ActionMenuButton>}>{tr('analysisEmptyBody')}</Empty>
      </div>
    )
  }

  const completeCount = sections.filter((section) => String(section.content || '').trim()).length
  const citations = orderedCitations(activeAnalysis.citations)
  const sendingAgent = agentPending === true
  const exportBusy = Boolean(exporting)
  const visuals = (
    <section className="kds-report-visuals">
      <div className="kds-report-visuals-head">
        <span className="kds-report-visuals-mark"><Icon name="chart" size={15} /></span>
        <div className="kds-report-visuals-heading">
          <strong>{tr('reportVisualsTitle')}</strong>
          <small>{tr('reportVisualsHint')}</small>
        </div>
        <span className="kds-report-visuals-count">{attachedCharts.length}</span>
        <div className="kds-toolbar-spacer" />
        <Select className="kds-report-add-chart" value="" onChange={(e) => { if (e.target.value) addChartToReport(e.target.value) }} disabled={!availableCharts.length} aria-label={tr('addReportChart')}>
          <option value="">{tr('addReportChart')}</option>
          {availableCharts.map((chart) => <option key={chart.id} value={chart.id}>{chart.name || chart.title || chart.id}</option>)}
        </Select>
      </div>
      {models.length ? (
        <div className="kds-report-visual-grid">
          {models.map((model, index) => (
            <ReportVisualCard key={`${model.chart.id}:${index}`} model={model} tr={tr} isZh={isZh} onOpen={openChart} onRemove={removeChartFromReport} />
          ))}
        </div>
      ) : (
        <div className="kds-report-visuals-empty"><Icon name="chart" size={16} /><span>{tr('reportNoCharts')}</span></div>
      )}
    </section>
  )

  return (
    <>
      <div className="kds-view kds-analysis-view kds-right-dock-view" data-tour="analysis-view">
        <style>{REPORT_CSS}</style>
        <aside className={`kds-view-side kds-analysis-side kds-right-dock ${dockCollapsed ? 'is-collapsed' : ''}`}>
          <div className="kds-side-head"><div className="kds-side-title">{tr('reportOutline')}</div><Button size="sm" kind="ghost" icon="plus" onClick={addSection}>{tr('addSection')}</Button><DockToggle collapsed={dockCollapsed} onToggle={toggleDock} label={tr('reportOutline')} tr={tr} /></div>
          <div className="kds-analysis-progress"><div className="kds-progress"><span style={{ width: `${sections.length ? (completeCount / sections.length) * 100 : 0}%` }} /></div><span>{completeCount}/{sections.length} {tr('sectionsDone')}</span></div>
          <div className="kds-outline-list">
            {sections.map((section, i) => (
              <button key={section.id || i} type="button" className={`kds-outline-item ${i === sectionIndex ? 'is-active' : ''}`} onClick={() => focusSection(i)}>
                <span className={`kds-outline-dot ${String(section.content || '').trim() ? 'is-done' : ''}`}>{String(section.content || '').trim() ? <Icon name="check" size={10} /> : i + 1}</span>
                <span className="kds-outline-title">{section.title || tr('section')}</span>
              </button>
            ))}
            {!sections.length ? <div className="kds-side-hint">{tr('noSections')}</div> : null}
          </div>
          <div className="kds-side-foot"><div className="kds-side-hint">{preview ? tr('reportThemeHint') : tr('reportEditHint')}</div></div>
        </aside>
        <div className="kds-analysis-main">
          <div className="kds-toolbar">
            <Select value={activeAnalysis.id} data-kds-kind="analysis" data-kds-id={activeAnalysis.id} data-kds-title={activeAnalysis.name || 'Analysis'} onChange={(e) => selectAnalysis(e.target.value)} aria-label={tr('savedAnalyses')}>{analyses.map((a) => <option key={a.id} value={a.id}>{a.name || a.id}</option>)}</Select>
            <NameField value={activeAnalysis.name || ''} onChange={(e) => patchAnalysis({ name: e.target.value })} aria-label={tr('analysisName')} />
            <ActionMenuButton action="newAnalysis" menuTitle={tr('newAnalysis')} onManual={createAnalysis} size="sm" kind="primary" icon="plus">{tr('newAnalysis')}</ActionMenuButton>
            <Button size="sm" kind="ghost" icon="copy" onClick={duplicateAnalysis}>{tr('duplicate')}</Button>
            <Button size="sm" kind="ghost" icon="trash" onClick={deleteAnalysis}>{tr('delete')}</Button>
            <div className="kds-toolbar-actions">
              <Button size="sm" kind="ghost" icon={preview ? 'edit' : 'analysis'} onClick={() => setPreview((value) => !value)}>{preview ? tr('editReport') : tr('preview')}</Button>
              <Button size="sm" kind="ghost" icon="sparkles" data-tour="dsh-generate-analysis" onClick={askGenerateLayout} disabled={sendingAgent} title={tr('dshGenerateLayoutHint')}>
                {sendingAgent ? <Spinner /> : null}{tr('dshGenerateLayout')}
              </Button>
              <Button
                size="sm"
                kind="ghost"
                icon={exportBusy ? undefined : 'download'}
                aria-haspopup="menu"
                aria-expanded={Boolean(exportMenu)}
                disabled={exportBusy}
                title={tr('exportMenuHint')}
                onClick={(event) => openExportMenu(event.currentTarget)}
              >
                {exportBusy ? <Spinner /> : null}{exportBusy ? tr('exporting') : tr('exportReport')}
              </Button>
            </div>
          </div>
          <div className="kds-analysis-meta">
            <label className="kds-analysis-goal"><span>{tr('goal')}</span><input className="kds-input" value={activeAnalysis.goal || ''} onChange={(e) => patchAnalysis({ goal: e.target.value })} placeholder={tr('analysisGoalPlaceholder')} /></label>
            <label><span>{tr('dataset')}</span><Select value={activeAnalysis.queryId || ''} onChange={(e) => patchAnalysis({ queryId: e.target.value })}><option value="">{tr('none')}</option>{queries.map((q) => <option key={q.id} value={q.id}>{q.name || q.id}</option>)}</Select></label>
            <label><span>{tr('template')}</span><Select value={activeAnalysis.templateId || ''} onChange={(e) => applyTemplate(e.target.value)}><option value="">{tr('customOutline')}</option><option value="review">{tr('templateReview')}</option><option value="sales">{tr('templateSales')}</option><option value="data-quality">{tr('templateDataQuality')}</option></Select></label>
            <div className="kds-rp-theme-field" title={tr('reportThemeHint')}>
              <span className="kds-rp-theme-label">{tr('reportTheme')}</span>
              <div className="kds-rp-theme-options" role="radiogroup" aria-label={tr('reportTheme')}>
                {REPORT_THEMES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={theme.id === item.id}
                    className={`kds-rp-theme-btn ${theme.id === item.id ? 'is-active' : ''}`}
                    title={`${tr(item.nameKey)} — ${tr(item.descKey)}`}
                    onClick={() => patchAnalysis({ reportTheme: item.id })}
                  >
                    <span className="kds-rp-theme-swatch" style={reportThemeSwatchStyle(item)} aria-hidden="true" />
                    <span>{tr(item.nameKey)}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          {!sections.length ? (
            <div className="kds-view-center"><Empty icon="analysis" title={tr('noSectionsTitle')} action={<Button icon="plus" onClick={addSection}>{tr('addSection')}</Button>}>{tr('noSectionsBody')}</Empty></div>
          ) : preview ? (
            <div className="kds-analysis-document kds-analysis-preview kds-rp-preview-wrap" ref={previewScrollRef} data-tour="report-preview">
              <ReportPaper
                analysis={activeAnalysis}
                theme={theme}
                models={models}
                datasetName={datasetName}
                preparedAt={preparedAt}
                tr={tr}
                lang={lang}
                isZh={isZh}
              />
            </div>
          ) : (
            <div className="kds-analysis-document">
              {visuals}
              {sections.map((section, i) => (
                <article key={section.id || i} data-kds-kind="report_section" data-kds-id={section.id || String(i)} data-kds-title={section.title || tr('section')} className={`kds-analysis-section ${i === sectionIndex ? 'is-active' : ''}`} onClick={() => setActiveSectionIndex(i)}>
                  <div className="kds-section-edit-head">
                    <span className="kds-section-num">{i + 1}</span>
                    <input className="kds-input kds-section-title-input" value={section.title || ''} onChange={(e) => patchSection(i, { title: e.target.value })} placeholder={tr('sectionTitle')} aria-label={tr('sectionTitle')} />
                    <IconButton icon="knowledge" label={tr('citeFromKnowledge')} onClick={() => { setActiveSectionIndex(i); setQuoteSection({ index: i, title: section.title || '', query: [section.title, section.prompt].filter(Boolean).join(' ').slice(0, 300) }) }} />
                    <IconButton icon="trash" label={tr('removeSection')} onClick={() => removeSection(i)} />
                  </div>
                  <div className="kds-section-brief">{tr('sectionBrief')}<input className="kds-input" value={section.prompt || ''} onChange={(e) => patchSection(i, { prompt: e.target.value })} placeholder={tr('sectionBriefPlaceholder')} /></div>
                  <textarea className="kds-input kds-section-content" rows={10} value={section.content || ''} onChange={(e) => patchSection(i, { content: e.target.value })} placeholder={tr('sectionContentPlaceholder')} />
                  {section.error ? <ErrorNote>{section.error}</ErrorNote> : null}
                </article>
              ))}
              <div className="kds-analysis-end"><Icon name="chat" size={13} /><span className="kds-muted">{tr('reportEditHint')}</span></div>
              <ReportCitations citations={citations} tr={tr} editable onRemove={removeCitation} />
            </div>
          )}
        </div>
        {quoteSection ? <KnowledgeQuoteDialog initialQuery={quoteSection.query} existing={citations} onPick={(result, queryText) => citeKnowledgeResult(quoteSection.index, result, queryText)} onClose={() => setQuoteSection(null)} /> : null}
      </div>
      {createPortal(
        <div className="kds-rp-export-sandbox" aria-hidden="true" ref={exportRootRef}>
          <ReportPaper
            analysis={activeAnalysis}
            theme={theme}
            models={models}
            datasetName={datasetName}
            preparedAt={preparedAt}
            tr={tr}
            lang={lang}
            isZh={isZh}
            idPrefix="kds-export-"
          />
        </div>,
        document.body,
      )}
      {exportMenu ? (
        <ContextMenu
          x={exportMenu.x}
          y={exportMenu.y}
          items={buildExportMenuItems()}
          label={tr('exportMenuTitle')}
          onClose={() => setExportMenu(null)}
        />
      ) : null}
    </>
  )
}
