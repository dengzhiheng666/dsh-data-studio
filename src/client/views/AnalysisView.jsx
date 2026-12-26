import { useEffect, useMemo, useState } from 'react'
import { Button, Empty, ErrorNote, Icon, IconButton, NameField, Pill, Select, TextArea, TextInput, downloadText } from '../ui.jsx'
import { useSideDock, DockToggle } from '../SideDock.jsx'
import { useStudio, uid, nowIso, defaultAnalysis } from '../studio-context.js'
import { markdownToHtml } from '../../shared/format.js'
import { chartDataForView, computePivotData } from '../../shared/analytics.js'
import ChartHost from '../ChartHost.jsx'
import KnowledgeQuoteDialog from './KnowledgeQuoteDialog.jsx'
import ActionMenuButton from '../ActionMenuButton.jsx'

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

function analysisMarkdown(analysis, tr) {
  const lines = [`# ${analysis.name || tr('analysis')}`, '']
  if (analysis.goal) lines.push(`> ${analysis.goal}`, '')
  for (const section of analysis.sections || []) {
    lines.push(`## ${section.title || tr('section')}`, '', section.content || '', '')
  }
  const citations = orderedCitations(analysis.citations)
  if (citations.length) {
    lines.push(`## ${tr('citationsTitle')}`, '')
    for (const citation of citations) {
      const heading = citation.heading ? ` · ${citation.heading}` : ''
      const source = citation.source ? ` — ${citation.source}` : ''
      lines.push(`- [${citation.number}] **${citation.title || tr('untitledSource')}**${heading}${source}${citation.snippet ? `: ${String(citation.snippet).replace(/\s+/g, ' ')}` : ''}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

function orderedCitations(citations) {
  if (!Array.isArray(citations)) return []
  return citations.map((citation, index) => ({ ...citation, number: Number(citation.number) || index + 1 })).sort((a, b) => a.number - b.number)
}

function reportMarkdownHtml(markdown, citations) {
  const html = markdownToHtml(markdown || '')
  const numbers = new Set(orderedCitations(citations).map((citation) => citation.number))
  if (!numbers.size) return html
  return html.replace(/\[(\d+)\]/g, (match, raw) => {
    const number = Number(raw)
    if (!numbers.has(number)) return match
    return `<sup class="kds-citation-ref"><a href="#kds-citation-${number}" aria-label="${number}">[${number}]</a></sup>`
  })
}

function appendCitationMarker(content, number) {
  const text = String(content || '').trimEnd()
  return text ? `${text} [${number}]` : `[${number}]`
}

function citationSourceLabel(type, tr) {
  if (type === 'demo') return tr('knowledgeSrcDemo')
  if (type === 'file') return tr('knowledgeSrcFile')
  if (type === 'url') return tr('knowledgeSrcUrl')
  if (type === 'text') return tr('knowledgeSrcText')
  return tr('knowledgeSrcText')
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

function standaloneHtml(title, bodyHtml) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title.replace(/[<>&]/g, '')}</title><style>body{max-width:860px;margin:40px auto;padding:0 24px;font:16px/1.65 system-ui,sans-serif;color:#1f2328}h1{font-size:30px}h2{margin-top:34px;border-bottom:1px solid #ddd;padding-bottom:6px}blockquote{border-left:3px solid #3d8f86;margin:12px 0;padding:2px 14px;color:#57606a}code{background:#f2f4f5;padding:1px 4px;border-radius:4px}pre{background:#f6f8fa;padding:14px;overflow:auto}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:6px 10px}.kds-citation-ref{font-size:.72em;line-height:0;vertical-align:super}.kds-citation-ref a{color:#1a6f66;text-decoration:none}.kds-report-citations{border-top:1px solid #d0d7de;margin-top:34px;padding-top:14px}.kds-report-citations h3{margin:0 0 6px;font-size:18px}.kds-citation-list{padding-left:0;list-style:none}.kds-citation-item{display:flex;gap:8px;margin:10px 0}.kds-citation-number{font-weight:700;color:#1a6f66}.kds-citation-title span{color:#57606a;font-size:.9em}.kds-citation-quote{margin:5px 0;font-size:.92em}.kds-citation-meta{display:flex;flex-wrap:wrap;gap:8px;font-size:.8em;color:#57606a}</style></head><body><h1>${title.replace(/[<>&]/g, '')}</h1>${bodyHtml}</body></html>`
}

function chartQueryId(chart, pivots, fallback) {
  if (!chart) return ''
  if (chart.pivotId) return pivots.find((pivot) => pivot.id === chart.pivotId)?.queryId || fallback || ''
  return chart.queryId || fallback || ''
}

function ReportVisualCard({ chart, result, pivots, tr, isZh, editable, error, onOpen, onRemove }) {
  const linkedPivot = chart.pivotId ? pivots.find((pivot) => pivot.id === chart.pivotId) || null : null
  const pivotTable = useMemo(() => {
    if (!linkedPivot || !result) return null
    try { return computePivotData(linkedPivot, result, { aggLabel: (agg) => tr('agg_' + agg) }) } catch { return null }
  }, [linkedPivot, result, tr])
  const data = useMemo(() => {
    if (!result) return { categories: [], series: [] }
    try { return chartDataForView(chart, { result, pivotTable, totalLabel: tr('total') }) } catch (err) { return { categories: [], series: [], error: String(err?.message ?? err) } }
  }, [chart, result, pivotTable, tr])
  const hasData = (data.categories || []).length > 0 && (data.series || []).some((series) => (series.values || []).some((value) => value != null))
  return (
    <article className="kds-report-visual" data-kds-kind="chart" data-kds-id={chart.id} data-kds-title={chart.name || chart.title || chart.id}>
      <div className="kds-report-visual-head">
        <span className="kds-report-visual-icon"><Icon name="chart" size={14} /></span>
        <div className="kds-report-visual-title">
          <strong title={chart.name}>{chart.name || chart.title || chart.id}</strong>
          <small>{isZh ? tr('charttype_' + chart.type) : chart.type}{linkedPivot ? ` · ${linkedPivot.name || linkedPivot.id}` : ''}</small>
        </div>
        <Button size="sm" kind="ghost" icon="external" onClick={() => onOpen(chart.id)}>{tr('editChart')}</Button>
        {editable ? <IconButton icon="close" label={tr('removeChartFromReport')} onClick={() => onRemove(chart.id)} /> : null}
      </div>
      <div className="kds-report-visual-body">
        {error ? <div className="kds-report-visual-empty"><Icon name="warning" size={16} /><span>{tr('reportChartError')}: {error}</span></div>
          : !result ? <div className="kds-report-visual-empty"><Icon name="clock" size={16} /><span>{tr('reportChartLoading')}</span></div>
            : hasData ? <ChartHost chart={{ ...chart, title: '', showLegend: chart.showLegend !== false, showLabels: chart.showLabels === true, compact: true, valueFormat: chart.valueFormat || chart.numberFormat || 'auto' }} data={data} height={238} />
              : <div className="kds-report-visual-empty"><Icon name="chart" size={16} /><span>{data.error || tr('reportChartNoData')}</span></div>}
      </div>
    </article>
  )
}

export default function AnalysisView() {
  const studio = useStudio()
  const [dockCollapsed, toggleDock] = useSideDock('analysis')
  const { doc, update, tr, t, askAI, pushToast, lang, isZh, invoke, results, cacheResult } = studio
  const analyses = doc.analyses || []
  const queries = doc.queries || []
  const charts = doc.charts || []
  const pivots = doc.pivots || []
  const activeAnalysis = analyses.find((a) => a.id === doc.settings?.activeAnalysisId) || analyses[0] || null
  const [preview, setPreview] = useState(false)
  const [activeSectionIndex, setActiveSectionIndex] = useState(0)
  const [visualErrors, setVisualErrors] = useState({})
  const [quoteSection, setQuoteSection] = useState(null)
  const sections = activeAnalysis?.sections || []
  const sectionIndex = Math.min(activeSectionIndex, Math.max(0, sections.length - 1))
  const attachments = activeAnalysis?.attachments || []
  const attachedCharts = attachments.map((attachment) => attachment?.type === 'chart' ? charts.find((chart) => chart.id === attachment.id) : null).filter(Boolean)
  const availableCharts = charts.filter((chart) => !attachments.some((attachment) => attachment?.type === 'chart' && attachment.id === chart.id))
  const neededQueryIds = [...new Set(attachedCharts.map((chart) => chartQueryId(chart, pivots, activeAnalysis?.queryId)).filter(Boolean))]
  const missingQueryKey = neededQueryIds.filter((queryId) => !results?.has?.(queryId)).join('|')

  useEffect(() => {
    if (!missingQueryKey) return undefined
    let alive = true
    setVisualErrors({})
    ;(async () => {
      for (const queryId of missingQueryKey.split('|')) {
        try {
          const result = await invoke('query.run', { queryId, limit: 1000 })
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
    const a = { ...defaultAnalysis(queryId, ''), name: `Analysis ${analyses.length + 1}`, sections: templateSections(lang, 'review').map((s) => ({ ...s, id: uid('section'), content: '', status: 'idle' })) }
    update((prev) => ({ ...prev, analyses: [...(prev.analyses || []), a], settings: { ...(prev.settings || {}), activeAnalysisId: a.id } }))
  }
  function duplicateAnalysis() {
    if (!activeAnalysis) return
    const copy = { ...structuredClone(activeAnalysis), id: uid('analysis'), name: `${activeAnalysis.name || 'Analysis'} copy`, createdAt: nowIso(), updatedAt: nowIso() }
    update((prev) => ({ ...prev, analyses: [...(prev.analyses || []), copy], settings: { ...(prev.settings || {}), activeAnalysisId: copy.id } }))
  }
  function deleteAnalysis() {
    if (!activeAnalysis || !window.confirm(tr('confirmDeleteAnalysis'))) return
    update((prev) => {
      const list = (prev.analyses || []).filter((a) => a.id !== activeAnalysis.id)
      const settings = { ...(prev.settings || {}) }
      if (settings.activeAnalysisId === activeAnalysis.id) settings.activeAnalysisId = list[0]?.id || null
      return { ...prev, analyses: list, settings }
    })
  }
  function patchAnalysis(patch) {
    if (!activeAnalysis) return
    update((prev) => ({ ...prev, analyses: (prev.analyses || []).map((a) => a.id === activeAnalysis.id ? { ...a, ...patch, updatedAt: nowIso() } : a) }))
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
  }
  function buildPrompt(action, index) {
    const sec = sections[index] || {}
    const analysis = activeAnalysis
    const zh = String(lang).toLowerCase().startsWith('zh')
    const head = zh ? '请使用 data_studio_assets 工具操作当前会话的 Data Studio 工作区。' : 'Use data_studio_assets on this conversation\'s Data Studio workspace.'
    const base = zh
      ? `${head}\n先 get analysis (id: ${analysis.id})，读取其全部内容；然后用 data_studio_query 查询数据集 queryId: ${analysis.queryId || '(未选择)'} 并获取真实证据；最后 update 同一个 analysis 的 sections 数组（若引用了知识库，必须在同一次 update 中写回 citations 数组）。`
      : `${head}\nFirst get the analysis asset (id: ${analysis.id}), then run data_studio_query on dataset queryId: ${analysis.queryId || '(none)'} to gather real evidence, and finally update that analysis's sections array (if knowledge is cited, write the citations array back in the same update).`
    const knowledgeRules = zh
      ? '知识库与引用（涉及指标口径、制度或分析框架时使用，不要为了凑引用而引用）：先用 data_studio_knowledge_list 查看可用文档，再用 data_studio_knowledge_search 针对本节主题检索（可换 2–3 组关键词），必要时用 data_studio_knowledge_get 读取命中 chunk 全文。只能引用实际返回的 chunkId，并在相关句子旁加入 [1]、[2] 等行内编号；全文编号从 1 开始，且与 citations 数组中的 number 一一对应。citations 每条保存快照：{number, chunkId, documentId, title, sourceType, source, heading, snippet（不超过 300 字的原文摘录）, query}。已有引用及其编号必须保留；新增引用使用已有最大编号 + 1。知识库没有相关材料时，不要编造引用或来源。'
      : 'Knowledge base and citations (use only when metric definitions, policies or analysis frameworks are relevant; never cite just to inflate the list): first call data_studio_knowledge_list, then data_studio_knowledge_search for this section topic (try 2–3 keyword sets) and data_studio_knowledge_get when the snippet is insufficient. Cite only chunkIds actually returned. Add inline markers [1], [2] next to the relevant sentence; numbering starts at 1 and must match the citations array. Save one snapshot per citation: {number, chunkId, documentId, title, sourceType, source, heading, snippet (verbatim excerpt up to 300 chars), query}. Preserve existing citations and their numbers; new citations use the next free number. If nothing relevant is found, do not invent a citation or source.'
    if (action === 'plan') return `${base}\n\n${zh ? '请根据下面目标为报告生成或补充最多 6 个章节标题和每个章节的写作要点（brief）。保留所有已有章节及其标题/正文，绝不能删除或覆盖已有 content；只追加缺少的章节，并更新 goal。不要捏造数据。' : 'Plan or extend the report with up to 6 section titles and a brief for each section based on the goal below. Keep every existing section and its title/body; never delete or overwrite existing content. Only append missing sections and update goal. Do not invent data.'}\n\n${zh ? '目标' : 'Goal'}: ${analysis.goal || analysis.name}`
    if (action === 'all') return `${base}\n\n${knowledgeRules}\n\n${zh ? '请依次为所有内容为空的章节撰写完整 Markdown 内容，并写回 sections；已有内容的章节保持不动。每节要引用数据证据，明确局限，不要编造。完成后调用 data_studio_open，assetKind=analysis, assetId=' + analysis.id : 'Draft complete Markdown for every section that is still empty and write it back into sections; leave sections that have content unchanged. Ground each section in data evidence, state limits, and do not fabricate. Finish with data_studio_open assetKind=analysis assetId=' + analysis.id}.`
    return `${base}\n\n${knowledgeRules}\n\n${zh ? '现在只处理第 ' + index + ' 节。' : 'Work on section index ' + index + ' only.'}\n${zh ? '章节标题' : 'Section title'}: ${sec.title || ''}\n${zh ? '章节要点' : 'Section brief'}: ${sec.prompt || ''}\n${zh ? '已有内容（可能为空）' : 'Existing content (may be empty)'}:\n${String(sec.content || '').slice(0, 6000)}\n\n${zh ? '请写出这一节的完整 Markdown 正文（可以保留/修订已有内容）。只修改该节的 content 字段；若本节新增了知识引用，同时更新 citations 数组。完成 update 后可用 data_studio_open 展示分析页。' : 'Write the complete Markdown body for this section (may revise existing content). Only change this section\'s content; if you add knowledge citations for it, update citations in the same call. When update succeeds, optionally call data_studio_open for the analysis page.'}`
  }
  async function askSection(index) { await askAI(buildPrompt('section', index)) }
  async function askPlan() { if (activeAnalysis) await askAI(buildPrompt('plan')) }
  async function askAll() { if (activeAnalysis) await askAI(buildPrompt('all')) }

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

  function exportMd() {
    if (!activeAnalysis) return
    downloadText(`${activeAnalysis.name || 'analysis'}.md`, analysisMarkdown(activeAnalysis, tr), 'text/markdown;charset=utf-8')
  }
  function exportHtml() {
    if (!activeAnalysis) return
    const md = analysisMarkdown(activeAnalysis, tr)
    const body = reportMarkdownHtml(md.replace(/^# .*\n+/, ''), activeAnalysis.citations)
    downloadText(`${activeAnalysis.name || 'analysis'}.html`, standaloneHtml(activeAnalysis.name || 'Analysis', body), 'text/html;charset=utf-8')
  }

  if (!activeAnalysis) {
    return <div className="kds-view kds-view-center"><Empty icon="analysis" title={tr('analysisEmptyTitle')} action={<ActionMenuButton action="newAnalysis" menuTitle={tr('newAnalysis')} onManual={createAnalysis} kind="primary" icon="plus">{tr('newAnalysis')}</ActionMenuButton>}>{tr('analysisEmptyBody')}</Empty></div>
  }

  const completeCount = sections.filter((s) => String(s.content || '').trim()).length
  const citations = orderedCitations(activeAnalysis.citations)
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
        {!preview ? (
          <Select className="kds-report-add-chart" value="" onChange={(e) => { if (e.target.value) addChartToReport(e.target.value) }} disabled={!availableCharts.length} aria-label={tr('addReportChart')}>
            <option value="">{tr('addReportChart')}</option>
            {availableCharts.map((chart) => <option key={chart.id} value={chart.id}>{chart.name || chart.title || chart.id}</option>)}
          </Select>
        ) : null}
      </div>
      {attachedCharts.length ? (
        <div className="kds-report-visual-grid">
          {attachedCharts.map((chart, index) => {
            const queryId = chartQueryId(chart, pivots, activeAnalysis.queryId)
            return (
              <ReportVisualCard key={`${chart.id}:${index}`} chart={chart} result={results?.get?.(queryId) || null} pivots={pivots} tr={tr} isZh={isZh}
                editable={!preview} error={visualErrors[queryId]} onOpen={openChart} onRemove={removeChartFromReport} />
            )
          })}
        </div>
      ) : (
        <div className="kds-report-visuals-empty"><Icon name="chart" size={16} /><span>{tr('reportNoCharts')}</span></div>
      )}
    </section>
  )

  return (
    <div className="kds-view kds-analysis-view kds-right-dock-view" data-tour="analysis-view">
      <aside className={`kds-view-side kds-analysis-side kds-right-dock ${dockCollapsed ? 'is-collapsed' : ''}`}>
        <div className="kds-side-head"><div className="kds-side-title">{tr('reportOutline')}</div><Button size="sm" kind="ghost" icon="plus" onClick={addSection}>{tr('addSection')}</Button><DockToggle collapsed={dockCollapsed} onToggle={toggleDock} label={tr('reportOutline')} tr={tr} /></div>
        <div className="kds-analysis-progress"><div className="kds-progress"><span style={{ width: `${sections.length ? (completeCount / sections.length) * 100 : 0}%` }} /></div><span>{completeCount}/{sections.length} {tr('sectionsDone')}</span></div>
        <div className="kds-outline-list">
          {sections.map((section, i) => (
            <button key={section.id || i} type="button" className={`kds-outline-item ${i === sectionIndex && !preview ? 'is-active' : ''}`} onClick={() => { setActiveSectionIndex(i); if (preview) setActiveSectionIndex(i) }}>
              <span className={`kds-outline-dot ${String(section.content || '').trim() ? 'is-done' : ''}`}>{String(section.content || '').trim() ? <Icon name="check" size={10} /> : i + 1}</span>
              <span className="kds-outline-title">{section.title || tr('section')}</span>
            </button>
          ))}
          {!sections.length ? <div className="kds-side-hint">{tr('noSections')}</div> : null}
        </div>
        <div className="kds-side-foot"><div className="kds-side-actions"><Button size="sm" kind="ghost" icon="sparkles" onClick={askAll} disabled={!sections.length}>{tr('generateAll')}</Button><Button size="sm" kind="ghost" icon="download" onClick={exportMd}>{tr('exportMarkdown')}</Button></div></div>
      </aside>
      <div className="kds-analysis-main">
        <div className="kds-toolbar">
          <Select value={activeAnalysis.id} data-kds-kind="analysis" data-kds-id={activeAnalysis.id} data-kds-title={activeAnalysis.name || 'Analysis'} onChange={(e) => { update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeAnalysisId: e.target.value } })); setActiveSectionIndex(0) }} aria-label={tr('savedAnalyses')}>{analyses.map((a) => <option key={a.id} value={a.id}>{a.name || a.id}</option>)}</Select>
          <NameField value={activeAnalysis.name || ''} onChange={(e) => patchAnalysis({ name: e.target.value })} aria-label={tr('analysisName')} />
          <ActionMenuButton action="newAnalysis" menuTitle={tr('newAnalysis')} onManual={createAnalysis} size="sm" kind="primary" icon="plus">{tr('newAnalysis')}</ActionMenuButton>
          <Button size="sm" kind="ghost" icon="copy" onClick={duplicateAnalysis}>{tr('duplicate')}</Button>
          <Button size="sm" kind="ghost" icon="trash" onClick={deleteAnalysis}>{tr('delete')}</Button>
          <div className="kds-toolbar-spacer" />
          <Button size="sm" kind="ghost" icon="download" onClick={exportHtml}>{tr('exportHtml')}</Button>
          <Button size="sm" kind="ghost" icon="sparkles" onClick={() => setPreview((v) => !v)}>{preview ? tr('editReport') : tr('preview')}</Button>
        </div>
        <div className="kds-analysis-meta">
          <label className="kds-analysis-goal"><span>{tr('goal')}</span><input className="kds-input" value={activeAnalysis.goal || ''} onChange={(e) => patchAnalysis({ goal: e.target.value })} placeholder={tr('analysisGoalPlaceholder')} /></label>
          <label><span>{tr('dataset')}</span><Select value={activeAnalysis.queryId || ''} onChange={(e) => patchAnalysis({ queryId: e.target.value })}><option value="">{tr('none')}</option>{queries.map((q) => <option key={q.id} value={q.id}>{q.name || q.id}</option>)}</Select></label>
          <label><span>{tr('template')}</span><Select value={activeAnalysis.templateId || ''} onChange={(e) => applyTemplate(e.target.value)}><option value="">{tr('customOutline')}</option><option value="review">{tr('templateReview')}</option><option value="sales">{tr('templateSales')}</option><option value="data-quality">{tr('templateDataQuality')}</option></Select></label>
          <div className="kds-toolbar-spacer" />
          <Button size="sm" kind="ghost" icon="sparkles" onClick={askPlan}>{tr('askAiPlan')}</Button>
        </div>
        {!sections.length ? <div className="kds-view-center"><Empty icon="analysis" title={tr('noSectionsTitle')} action={<Button icon="plus" onClick={addSection}>{tr('addSection')}</Button>}>{tr('noSectionsBody')}</Empty></div> : preview ? (
          <div className="kds-analysis-document kds-analysis-preview">
            {visuals}
            {sections.map((section, i) => <article key={i} data-kds-kind="report_section" data-kds-id={section.id || String(i)} data-kds-title={section.title || tr('section')} className="kds-analysis-section"><h2>{section.title || tr('section')}</h2>{String(section.content || '').trim() ? <div className="kds-markdown" dangerouslySetInnerHTML={{ __html: reportMarkdownHtml(section.content, citations) }} /> : <p className="kds-muted">{tr('sectionEmpty')}</p>}</article>)}
            <ReportCitations citations={citations} tr={tr} />
          </div>
        ) : (
          <div className="kds-analysis-document">
            {visuals}
            {sections.map((section, i) => (
              <article key={section.id || i} data-kds-kind="report_section" data-kds-id={section.id || String(i)} data-kds-title={section.title || tr('section')} className={`kds-analysis-section ${i === sectionIndex ? 'is-active' : ''}`} onClick={() => setActiveSectionIndex(i)}>
                <div className="kds-section-edit-head">
                  <span className="kds-section-num">{i + 1}</span>
                  <input className="kds-input kds-section-title-input" value={section.title || ''} onChange={(e) => patchSection(i, { title: e.target.value })} placeholder={tr('sectionTitle')} aria-label={tr('sectionTitle')} />
                  <Button size="sm" kind="ghost" icon="sparkles" onClick={() => askSection(i)}>{tr('generateSection')}</Button>
                  <IconButton icon="knowledge" label={tr('citeFromKnowledge')} onClick={() => { setActiveSectionIndex(i); setQuoteSection({ index: i, title: section.title || '', query: [section.title, section.prompt].filter(Boolean).join(' ').slice(0, 300) }) }} />
                  <IconButton icon="trash" label={tr('removeSection')} onClick={() => removeSection(i)} />
                </div>
                <div className="kds-section-brief">{tr('sectionBrief')}<input className="kds-input" value={section.prompt || ''} onChange={(e) => patchSection(i, { prompt: e.target.value })} placeholder={tr('sectionBriefPlaceholder')} /></div>
                <textarea className="kds-input kds-section-content" rows={10} value={section.content || ''} onChange={(e) => patchSection(i, { content: e.target.value })} placeholder={tr('sectionContentPlaceholder')} />
                {section.error ? <ErrorNote>{section.error}</ErrorNote> : null}
              </article>
            ))}
            <div className="kds-analysis-end"><Button icon="sparkles" onClick={askAll}>{tr('generateAll')}</Button><span className="kds-muted">{tr('generateAllHint')}</span></div>
            <ReportCitations citations={citations} tr={tr} editable onRemove={removeCitation} />
          </div>
        )}
      </div>
      {quoteSection ? <KnowledgeQuoteDialog initialQuery={quoteSection.query} existing={citations} onPick={(result, queryText) => citeKnowledgeResult(quoteSection.index, result, queryText)} onClose={() => setQuoteSection(null)} /> : null}
    </div>
  )
}
