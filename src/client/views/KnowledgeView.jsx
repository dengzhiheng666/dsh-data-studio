import { useEffect, useState } from 'react'
import { Button, Empty, ErrorNote, Icon, IconButton, Pill, Spinner } from '../ui.jsx'
import { useStudio } from '../studio-context.js'
import { useSideDock, DockToggle } from '../SideDock.jsx'
import KnowledgeDialog from './KnowledgeDialog.jsx'
import ActionMenuButton from '../ActionMenuButton.jsx'

const SUGGESTED_QUERIES = ['赔付率口径', '健康险赔付风险', '续保率管理', '目标缺口桥', '销售合规']

function sourceLabel(type, tr) {
  if (type === 'demo') return tr('knowledgeSrcDemo')
  if (type === 'file') return tr('knowledgeSrcFile')
  if (type === 'url') return tr('knowledgeSrcUrl')
  return tr('knowledgeSrcText')
}

function sourceIcon(type) {
  if (type === 'file') return 'file'
  if (type === 'url') return 'link'
  if (type === 'text') return 'edit'
  return 'knowledge'
}

export default function KnowledgeView() {
  const studio = useStudio()
  const { invoke, tr, t, demo, pushToast, lang } = studio
  const [dockCollapsed, toggleDock] = useSideDock('knowledge')
  const [data, setData] = useState(null)
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [document, setDocument] = useState(null)
  const [documentLoading, setDocumentLoading] = useState(false)
  const [documentError, setDocumentError] = useState('')
  const [query, setQuery] = useState('')
  const [searchResult, setSearchResult] = useState(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [showAdd, setShowAdd] = useState(false)

  async function loadDocument(id) {
    if (!id) return
    setSearchResult(null)
    setSelectedId(id)
    setDocumentLoading(true); setDocumentError('')
    try { setDocument(await invoke('knowledge.get', { documentId: id })) }
    catch (error) { setDocument(null); setDocumentError(String(error?.message ?? error)) }
    finally { setDocumentLoading(false) }
  }

  async function loadList(preferredId = '') {
    setListLoading(true); setListError('')
    try {
      const result = await invoke('knowledge.list', {})
      setData(result)
      const docs = result?.documents || []
      const nextId = preferredId || selectedId || docs[0]?.id || ''
      if (nextId && docs.some((doc) => doc.id === nextId)) await loadDocument(nextId)
      else { setSelectedId(''); setDocument(null) }
    } catch (error) { setListError(String(error?.message ?? error)); setData(null) }
    finally { setListLoading(false) }
  }

  useEffect(() => { loadList() }, [demo, lang])

  async function runSearch(text = query) {
    const value = String(text || '').trim()
    if (!value) { setSearchResult(null); return }
    setSearching(true); setSearchError('')
    try { setSearchResult(await invoke('knowledge.search', { query: value, limit: 8 })) }
    catch (error) { setSearchError(String(error?.message ?? error)); setSearchResult(null) }
    finally { setSearching(false) }
  }

  function suggestedSearch(value) { setQuery(value); runSearch(value) }

  async function deleteDocument() {
    if (!document || !window.confirm(tr('confirmDeleteKnowledge'))) return
    try {
      await invoke('knowledge.delete', { documentId: document.id })
      pushToast(tr('knowledgeDeleted'), 'success')
      setDocument(null); setSelectedId('')
      await loadList('')
    } catch (error) { pushToast(String(error?.message ?? error), 'error') }
  }

  const docs = data?.documents || []
  return (
    <div className="kds-view kds-knowledge-view kds-right-dock-view" data-tour="knowledge-view">
      <aside className={`kds-view-side kds-knowledge-side kds-right-dock ${dockCollapsed ? 'is-collapsed' : ''}`}>
        <div className="kds-side-head">
          <div className="kds-side-title">{tr('knowledgeDocuments')}</div>
          <ActionMenuButton action="addKnowledge" menuTitle={tr('addKnowledge')} onManual={() => setShowAdd(true)} size="sm" kind="primary" icon="plus">{tr('addKnowledgeShort')}</ActionMenuButton>
          <DockToggle collapsed={dockCollapsed} onToggle={toggleDock} label={tr('knowledgeBase')} tr={tr} />
        </div>
        <div className="kds-knowledge-side-stats">
          <span><strong>{data?.totalDocuments ?? 0}</strong>{tr('knowledgeDocumentsUnit')}</span>
          <span><strong>{data?.totalChunks ?? 0}</strong>{tr('knowledgeChunksUnit')}</span>
          {data?.demo ? <Pill tone="neutral">{tr('knowledgeDemo')}</Pill> : <Pill tone="neutral">SQLite</Pill>}
        </div>
        <div className="kds-knowledge-doc-list">
          {listLoading && !docs.length ? <div className="kds-side-hint"><Spinner />{tr('loading')}</div> : null}
          {listError ? <ErrorNote>{listError}</ErrorNote> : null}
          {docs.map((doc) => (
            <button key={doc.id} type="button" data-kds-kind="knowledge_document" data-kds-id={doc.id} data-kds-title={doc.title} data-kds-summary={`${doc.sourceType} · ${doc.chunkCount} ${tr('knowledgeChunksUnit')}`} className={`kds-knowledge-doc ${doc.id === selectedId && !searchResult ? 'is-active' : ''}`} onClick={() => loadDocument(doc.id)} title={doc.title}>
              <span className="kds-knowledge-doc-icon"><Icon name={sourceIcon(doc.sourceType)} size={14} /></span>
              <span className="kds-knowledge-doc-main">
                <strong>{doc.title}</strong>
                <small>{doc.sourceType === 'demo' ? tr('knowledgeSrcDemo') : doc.sourceType === 'file' ? doc.metadata?.filename || tr('knowledgeSrcFile') : doc.sourceType === 'url' ? doc.source || 'URL' : tr('knowledgeSrcText')} · {doc.chunkCount} {tr('knowledgeChunksUnit')}</small>
              </span>
            </button>
          ))}
          {!listLoading && !listError && !docs.length ? <div className="kds-side-hint">{tr('knowledgeEmptySide')}</div> : null}
        </div>
        <div className="kds-side-foot">
          <div className="kds-side-hint kds-knowledge-side-hint"><Icon name="sparkles" size={12} /><span>{tr('knowledgeAgentHint')}</span></div>
        </div>
      </aside>

      <div className="kds-knowledge-main">
        <div className="kds-knowledge-top">
          <div className="kds-knowledge-brand">
            <span className="kds-knowledge-brand-mark"><Icon name="knowledge" size={17} /></span>
            <div><strong>{tr('knowledgeBase')}</strong><small>{tr('knowledgeSubtitle')}</small></div>
          </div>
          <div className="kds-toolbar-spacer" />
          <ActionMenuButton action="addKnowledge" menuTitle={tr('addKnowledge')} onManual={() => setShowAdd(true)} size="sm" kind="primary" icon="plus">{tr('addKnowledge')}</ActionMenuButton>
        </div>

        <div className="kds-knowledge-search-zone">
          <div className="kds-knowledge-search-box">
            <Icon name="search" size={17} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') runSearch() }} placeholder={tr('knowledgeSearchPlaceholder')} aria-label={tr('knowledgeSearchPlaceholder')} />
            {query ? <button type="button" aria-label={tr('close')} onClick={() => { setQuery(''); setSearchResult(null) }}><Icon name="close" size={12} /></button> : null}
            <ActionMenuButton action="searchKnowledge" menuTitle={tr('knowledgeSearchAction')} prompt={String(lang).toLowerCase().startsWith('zh') ? `请用 DSH 按当前问题“${query.trim() || '当前知识库的核心主题'}”检索知识库（data_studio_knowledge_search），核对命中内容并给出带引用的摘要。` : `Use DSH to search this knowledge base for “${query.trim() || 'the key topics in this knowledge base'}” with data_studio_knowledge_search, verify the hits and answer with citations.`} onManual={() => runSearch()} kind="primary" icon={searching ? undefined : 'search'} disabled={searching}>{searching ? <Spinner /> : null}{tr('knowledgeSearchAction')}</ActionMenuButton>
          </div>
          <div className="kds-knowledge-suggestions">
            <span>{tr('knowledgeTry')}</span>
            {SUGGESTED_QUERIES.map((value) => <button key={value} type="button" onClick={() => suggestedSearch(value)}>{value}</button>)}
          </div>
        </div>

        <div className="kds-knowledge-body">
          {searchError ? <ErrorNote>{searchError}</ErrorNote> : null}
          {searching ? <div className="kds-knowledge-center"><Spinner /><span>{tr('knowledgeSearching')}</span></div> : null}
          {!searching && searchResult ? (
            <div className="kds-knowledge-results">
              <div className="kds-knowledge-results-head">
                <div><strong>{tr('knowledgeResultsTitle')}</strong><span>{tr('knowledgeResultsFor', { query: searchResult.query, count: searchResult.results?.length || 0 })}</span></div>
                <div className="kds-toolbar-spacer" />
                <Pill tone="neutral">{tr('knowledgeRetrievalTag')}</Pill>
                <Button size="sm" kind="ghost" icon="close" onClick={() => { setSearchResult(null); setQuery('') }}>{tr('knowledgeExitSearch')}</Button>
              </div>
              {searchResult.results?.length ? searchResult.results.map((result, index) => (
                <article key={result.chunkId} data-kds-kind="knowledge_chunk" data-kds-id={result.chunkId} data-kds-title={result.title} data-kds-summary={result.snippet || ''} className="kds-knowledge-result">
                  <div className="kds-knowledge-rank">{index + 1}</div>
                  <div className="kds-knowledge-result-main">
                    <div className="kds-knowledge-result-title"><strong>{result.title}</strong>{result.heading ? <span>§ {result.heading}</span> : null}</div>
                    <p>{result.snippet}</p>
                    <div className="kds-knowledge-result-meta">
                      <Pill tone="neutral">{sourceLabel(result.sourceType, tr)}</Pill>
                      {result.tags?.slice(0, 3).map((tag) => <span key={tag} className="kds-knowledge-tag">{tag}</span>)}
                      <span className="kds-toolbar-spacer" />
                      <span className="kds-knowledge-score">{tr('knowledgeScore', { score: Number(result.score || 0).toFixed(2) })}</span>
                      <Button size="sm" kind="ghost" icon="external" onClick={() => loadDocument(result.documentId)}>{tr('knowledgeViewSource')}</Button>
                    </div>
                  </div>
                </article>
              )) : <div className="kds-knowledge-center"><Empty icon="search" title={tr('knowledgeNoResultsTitle')}>{tr('knowledgeNoResultsBody')}</Empty></div>}
            </div>
          ) : null}
          {!searching && !searchResult ? (
            documentLoading ? <div className="kds-knowledge-center"><Spinner /><span>{tr('loading')}</span></div>
              : documentError ? <ErrorNote>{documentError}</ErrorNote>
                : document ? (
                  <article className="kds-knowledge-document" data-kds-kind="knowledge_document" data-kds-id={document.id} data-kds-title={document.title}>
                    <div className="kds-knowledge-document-head">
                      <div>
                        <div className="kds-knowledge-document-kicker"><Icon name={sourceIcon(document.sourceType)} size={13} />{sourceLabel(document.sourceType, tr)}</div>
                        <h2>{document.title}</h2>
                        <div className="kds-knowledge-result-meta">
                          <span>{document.source || '—'}</span><span>·</span><span>{document.chunkCount} {tr('knowledgeChunksUnit')}</span><span>·</span><span>{document.charCount} {tr('knowledgeCharsUnit')}</span>
                        </div>
                        <div className="kds-knowledge-result-meta">
                          {document.tags?.map((tag) => <span key={tag} className="kds-knowledge-tag">{tag}</span>)}
                        </div>
                      </div>
                      <div className="kds-knowledge-document-actions">
                        <IconButton icon="trash" label={tr('deleteKnowledge')} onClick={deleteDocument} />
                      </div>
                    </div>
                    <div className="kds-knowledge-chunks">
                      {document.chunks?.map((chunk) => (
                        <section key={chunk.chunkId} data-kds-kind="knowledge_chunk" data-kds-id={chunk.chunkId} data-kds-title={chunk.heading || document.title} className="kds-knowledge-chunk">
                          <div className="kds-knowledge-chunk-meta"><span>#{chunk.chunkIndex + 1}</span>{chunk.heading ? <strong>{chunk.heading}</strong> : null}<span className="kds-toolbar-spacer" /><code>{chunk.chunkId}</code></div>
                          <div className="kds-knowledge-chunk-text">{chunk.content}</div>
                        </section>
                      ))}
                    </div>
                  </article>
                ) : <div className="kds-knowledge-center"><Empty icon="knowledge" title={tr('knowledgeNoDocsTitle')}>{tr('knowledgeNoDocsBody')}</Empty></div>
          ) : null}
        </div>
      </div>
      {showAdd ? <KnowledgeDialog onClose={() => setShowAdd(false)} onAdded={(doc) => loadList(doc?.id || '')} /> : null}
    </div>
  )
}
