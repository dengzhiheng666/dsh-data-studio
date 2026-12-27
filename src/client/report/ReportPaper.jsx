import { Icon } from '../ui.jsx'
import ChartHost from '../ChartHost.jsx'
import {
  citationSourceLabel,
  formatReportDate,
  getReportTheme,
  orderedCitations,
  reportMarkdownHtml,
  reportThemeStyle,
} from '../../shared/report.js'

function exhibitChartConfig(chart) {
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

function ReportExhibit({ model, isWide, tr, isZh }) {
  const chart = model.chart || {}
  const title = chart.title || chart.name || chart.id || tr('chart')
  const typeLabel = isZh ? tr(`charttype_${chart.type}`) : (chart.type || tr('chart'))
  const height = isWide ? 260 : 224
  let body
  if (model.error) {
    body = <div className="kds-rp-visual-empty"><Icon name="warning" size={16} /><span>{tr('reportChartError')}: {model.error}</span></div>
  } else if (model.loading) {
    body = <div className="kds-rp-visual-empty kds-rp-visual-loading"><span>{tr('reportChartLoading')}</span></div>
  } else if (!model.hasData) {
    body = <div className="kds-rp-visual-empty"><Icon name="chart" size={16} /><span>{tr('reportChartNoData')}</span></div>
  } else {
    body = <ChartHost chart={exhibitChartConfig(chart)} data={model.data} height={height} />
  }
  return (
    <article
      className={`kds-rp-visual ${isWide ? 'is-wide' : ''}`}
      data-kds-kind="chart"
      data-kds-id={chart.id || ''}
      data-kds-title={title}
      data-kds-summary={typeLabel}
    >
      <div className="kds-rp-visual-head">
        <span className="kds-rp-visual-icon"><Icon name="chart" size={14} /></span>
        <div className="kds-rp-visual-title">
          <strong title={title}>{title}</strong>
          <small>{typeLabel}</small>
        </div>
      </div>
      <div className="kds-rp-visual-body">{body}</div>
    </article>
  )
}

function ReportCitations({ citations, tr, idPrefix = '' }) {
  if (!citations.length) return null
  return (
    <section className="kds-rp-citations" aria-label={tr('citationsTitle')}>
      <div className="kds-rp-citations-head">
        <div>
          <span className="kds-rp-eyebrow">{tr('reportCitationsKicker')}</span>
          <h2>{tr('citationsTitle')}</h2>
          <p>{tr('citationsHint')}</p>
        </div>
        <span className="kds-rp-count">{citations.length}</span>
      </div>
      <ol className="kds-rp-citation-list">
        {citations.map((citation, index) => {
          const id = `${idPrefix}kds-citation-${citation.number}`
          const source = citation.source || ''
          const title = citation.title || citation.documentTitle || tr('untitledSource')
          return (
            <li
              key={citation.chunkId || citation.id || index}
              id={id}
              className="kds-rp-citation-item"
              data-kds-kind="citation"
              data-kds-id={citation.chunkId || citation.id || String(citation.number || index)}
              data-kds-title={title}
            >
              <span className="kds-rp-citation-num">[{citation.number}]</span>
              <div className="kds-rp-citation-body">
                <div className="kds-rp-citation-title">
                  <strong>{title}</strong>
                  {citation.heading ? <span>§ {citation.heading}</span> : null}
                </div>
                {citation.snippet ? <blockquote className="kds-rp-citation-quote">{citation.snippet}</blockquote> : null}
                <div className="kds-rp-citation-meta">
                  <span>{citationSourceLabel(citation.sourceType, tr)}</span>
                  {source && /^https?:\/\//i.test(source)
                    ? <a href={source} target="_blank" rel="noreferrer">{source}</a>
                    : source ? <span>{source}</span> : null}
                  {citation.query ? <span>{tr('citationQuery')}: {citation.query}</span> : null}
                  {citation.chunkId ? <code>{citation.chunkId}</code> : null}
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/**
 * The visual report paper. Used both in the live preview and in the
 * off-screen export sandbox, so what the user sees is what every export uses.
 */
export default function ReportPaper({
  analysis,
  theme: themeInput,
  models = [],
  datasetName = '',
  preparedAt = '',
  tr,
  lang = 'en',
  isZh = false,
  idPrefix = '',
  className = '',
}) {
  if (!analysis) return null
  const theme = getReportTheme(typeof themeInput === 'string' ? themeInput : themeInput?.id)
  const citations = orderedCitations(analysis.citations)
  const sections = analysis.sections || []
  const title = analysis.name || tr('analysis')
  const langAttr = isZh ? 'zh-CN' : 'en'
  const themeName = tr(theme.nameKey)
  const preparedLabel = tr('reportPrepared', { date: formatReportDate(lang, preparedAt || analysis.updatedAt) })
  const isWide = models.length === 1
  return (
    <article
      className={`kds-report-paper kds-report-theme-${theme.id} ${className}`}
      lang={langAttr}
      dir="ltr"
      style={reportThemeStyle(theme)}
      data-report-theme={theme.id}
      data-kds-kind="analysis"
      data-kds-id={analysis.id || ''}
      data-kds-title={title}
    >
      <header className="kds-rp-cover">
        <div className="kds-rp-cover-top">
          <span className="kds-rp-kicker">{tr('reportKicker')}</span>
          <span className="kds-rp-cover-mark" aria-hidden="true">DS</span>
        </div>
        <div className="kds-rp-cover-main">
          <h1>{title}</h1>
          {analysis.subtitle ? <p className="kds-rp-subtitle">{analysis.subtitle}</p> : null}
          <div className="kds-rp-cover-rule" aria-hidden="true" />
          {analysis.goal ? (
            <div className="kds-rp-goal">
              <span>{tr('goal')}</span>
              <p>{analysis.goal}</p>
            </div>
          ) : null}
        </div>
        <div className="kds-rp-cover-meta">
          {datasetName ? <span><Icon name="database" size={12} />{datasetName}</span> : null}
          <span><Icon name="clock" size={12} />{preparedLabel}</span>
          <span><Icon name="analysis" size={12} />{sections.length} {tr('reportSectionsUnit')}</span>
        </div>
      </header>
      <div className="kds-rp-body">
        {models.length ? (
          <section className="kds-rp-exhibits" aria-label={tr('reportVisualsTitle')}>
            <div className="kds-rp-block-head">
              <span className="kds-rp-eyebrow">{tr('reportExhibitsKicker')}</span>
              <h2>{tr('reportVisualsTitle')}</h2>
              <span className="kds-rp-count">{models.length}</span>
            </div>
            <div className="kds-rp-exhibits-flex">
              {models.map((model, index) => (
                <ReportExhibit key={`${model.chart?.id || 'chart'}:${index}`} model={model} isWide={isWide} tr={tr} isZh={isZh} />
              ))}
            </div>
          </section>
        ) : null}
        <div className="kds-rp-sections">
          {sections.map((section, index) => {
            const content = String(section.content || '').trim()
            return (
              <article
                key={section.id || index}
                className="kds-rp-section"
                data-kds-kind="report_section"
                data-kds-id={section.id || String(index)}
                data-kds-title={section.title || tr('section')}
              >
                <div className="kds-rp-section-head">
                  <span className="kds-rp-section-num">{String(index + 1).padStart(2, '0')}</span>
                  <div>
                    <span className="kds-rp-section-kicker">{tr('reportSectionKicker', { number: index + 1 })}</span>
                    <h2>{section.title || tr('section')}</h2>
                  </div>
                </div>
                {content
                  ? <div className="kds-rp-markdown" dangerouslySetInnerHTML={{ __html: reportMarkdownHtml(section.content, citations, idPrefix) }} />
                  : <p className="kds-rp-empty">{tr('sectionEmpty')}</p>}
              </article>
            )
          })}
        </div>
        {!sections.length ? <div className="kds-rp-empty-block">{tr('noSectionsBody')}</div> : null}
        <ReportCitations citations={citations} tr={tr} idPrefix={idPrefix} />
        <footer className="kds-rp-footer">
          <span>{tr('reportFooterNote', { theme: themeName })}</span>
          <span>{preparedLabel}</span>
        </footer>
      </div>
    </article>
  )
}
