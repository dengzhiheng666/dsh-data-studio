import { useEffect, useState } from 'react'
import { Button, Empty, ErrorNote, Icon, Modal, Pill, Spinner } from '../ui.jsx'
import { useStudio } from '../studio-context.js'

function sourceLabel(type, tr) {
  if (type === 'demo') return tr('knowledgeSrcDemo')
  if (type === 'file') return tr('knowledgeSrcFile')
  if (type === 'url') return tr('knowledgeSrcUrl')
  return tr('knowledgeSrcText')
}

export default function KnowledgeQuoteDialog({ initialQuery, existing = [], onPick, onClose }) {
  const { invoke, tr } = useStudio()
  const [query, setQuery] = useState(initialQuery || '')
  const [results, setResults] = useState(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  const [searchValue, setSearchValue] = useState(initialQuery || '')

  async function search(text = query) {
    const value = String(text || '').trim()
    if (!value) return
    setSearching(true); setError(''); setSearchValue(value)
    try { setResults(await invoke('knowledge.search', { query: value, limit: 8 })) }
    catch (err) { setResults(null); setError(String(err?.message ?? err)) }
    finally { setSearching(false) }
  }

  useEffect(() => { if (String(initialQuery || '').trim()) search(initialQuery) }, [])

  const byChunk = new Map((existing || []).map((citation) => [citation.chunkId, citation]))

  return (
    <Modal title={tr('citeDialogTitle')} subtitle={tr('citeDialogSubtitle')} onClose={onClose} size="lg" footer={<><div className="kds-toolbar-spacer" /><Button kind="ghost" onClick={onClose}>{tr('close')}</Button></>}>
      <div className="kds-quote-dialog">
        <div className="kds-knowledge-search-box kds-quote-search">
          <Icon name="search" size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') search() }} placeholder={tr('knowledgeSearchPlaceholder')} aria-label={tr('knowledgeSearchPlaceholder')} autoFocus />
          <Button kind="primary" icon={searching ? undefined : 'search'} onClick={() => search()} disabled={searching || !query.trim()}>{searching ? <Spinner /> : null}{tr('knowledgeSearchAction')}</Button>
        </div>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {searching ? <div className="kds-knowledge-center"><Spinner /><span>{tr('knowledgeSearching')}</span></div> : null}
        {!searching && results ? (
          <div className="kds-knowledge-results">
            <div className="kds-knowledge-results-head"><span>{tr('knowledgeResultsFor', { query: searchValue, count: results.results?.length || 0 })}</span><div className="kds-toolbar-spacer" /><Pill tone="neutral">{tr('knowledgeRetrievalTag')}</Pill></div>
            {results.results?.length ? results.results.map((result, index) => {
              const existingCitation = byChunk.get(result.chunkId)
              return (
                <article key={result.chunkId} className="kds-knowledge-result">
                  <div className="kds-knowledge-rank">{index + 1}</div>
                  <div className="kds-knowledge-result-main">
                    <div className="kds-knowledge-result-title"><strong>{result.title}</strong>{result.heading ? <span>§ {result.heading}</span> : null}</div>
                    <p>{result.snippet}</p>
                    <div className="kds-knowledge-result-meta">
                      <Pill tone="neutral">{sourceLabel(result.sourceType, tr)}</Pill>
                      {result.tags?.slice(0, 2).map((tag) => <span key={tag} className="kds-knowledge-tag">{tag}</span>)}
                      <span className="kds-toolbar-spacer" />
                      {existingCitation ? <span className="kds-knowledge-tag">{tr('citeExistingNumber', { number: existingCitation.number })}</span> : null}
                      <Button size="sm" kind={existingCitation ? 'ghost' : 'primary'} icon="knowledge" onClick={() => onPick(result, searchValue)}>{existingCitation ? tr('citeInsertAgain') : tr('citeToSection')}</Button>
                    </div>
                  </div>
                </article>
              )
            }) : <div className="kds-knowledge-center"><Empty icon="search" title={tr('knowledgeNoResultsTitle')}>{tr('knowledgeNoResultsBody')}</Empty></div>}
          </div>
        ) : null}
        {!searching && !results ? <div className="kds-knowledge-center"><Empty icon="knowledge" title={tr('citeNoSearchTitle')}>{tr('citeNoSearchBody')}</Empty></div> : null}
      </div>
    </Modal>
  )
}
