import { useRef, useState } from 'react'
import { Button, ErrorNote, Field, Icon, Modal, Select, Spinner, TextArea, TextInput } from '../ui.jsx'
import { useStudio } from '../studio-context.js'

const ACCEPT = '.md,.markdown,.txt,.text,.html,.htm,.pdf,.docx'

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error || new Error('Could not read file'))
    reader.onload = () => {
      const result = String(reader.result || '')
      resolve(result.includes(',') ? result.slice(result.indexOf(',') + 1) : result)
    }
    reader.readAsDataURL(file)
  })
}

export default function KnowledgeDialog({ onClose, onAdded }) {
  const { invoke, pushToast, tr, demo } = useStudio()
  const [tab, setTab] = useState('text')
  const [title, setTitle] = useState('')
  const [tags, setTags] = useState('')
  const [collection, setCollection] = useState('')
  const [content, setContent] = useState('')
  const [url, setUrl] = useState('')
  const [uploaded, setUploaded] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef(null)

  async function chooseFile(file) {
    if (!file) { setUploaded(null); return }
    setUploading(true); setError('')
    try {
      const data = await fileToBase64(file)
      const result = await invoke('sources.upload', { filename: file.name, data })
      setUploaded({ path: result.path, name: file.name })
      if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ''))
      pushToast(tr('fileUploaded'), 'success')
    } catch (err) { setError(String(err?.message ?? err)); setUploaded(null) } finally { setUploading(false) }
  }

  async function submit() {
    setError('')
    const tagList = tags.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean)
    const payload = { title: title.trim(), tags: tagList, collection: collection.trim() || undefined }
    if (tab === 'text') {
      if (!content.trim()) { setError(tr('knowledgeContentRequired')); return }
      payload.content = content
    } else if (tab === 'url') {
      if (!/^https?:\/\//i.test(url.trim())) { setError(tr('knowledgeUrlRequired')); return }
      payload.url = url.trim()
    } else if (tab === 'file') {
      if (!uploaded?.path) { setError(tr('knowledgeFileRequired')); return }
      payload.path = uploaded.path
    }
    setSaving(true)
    try {
      const result = await invoke('knowledge.add', payload)
      pushToast(tr('knowledgeAdded'), 'success')
      onAdded?.(result.document)
      onClose?.()
    } catch (err) { setError(String(err?.message ?? err)) } finally { setSaving(false) }
  }

  const footer = (
    <>
      <div className="kds-toolbar-spacer" />
      <Button kind="ghost" onClick={onClose}>{tr('cancel')}</Button>
      <Button kind="primary" icon="plus" onClick={submit} disabled={saving || uploading}>{saving ? <Spinner /> : null}{tr('knowledgeAddAction')}</Button>
    </>
  )

  return (
    <Modal title={tr('addKnowledge')} subtitle={tr('addKnowledgeHint')} onClose={onClose} size="md" footer={footer}>
      <div className="kds-knowledge-dialog">
        <div className="kds-mode-switch kds-knowledge-source-tabs">
          {[['text', 'knowledgeTabText', 'edit'], ['file', 'knowledgeTabFile', 'upload'], ['url', 'knowledgeTabUrl', 'link']].map(([id, key, icon]) => (
            <button key={id} type="button" className={tab === id ? 'is-active' : ''} onClick={() => { setTab(id); setError('') }}><Icon name={icon} size={13} />{tr(key)}</button>
          ))}
        </div>
        <div className="kds-form-grid kds-form-grid-2">
          <Field label={tr('title')} hint={tr('knowledgeTitleHint')}><TextInput value={title} onChange={(event) => setTitle(event.target.value)} placeholder={tr('knowledgeTitlePlaceholder')} /></Field>
          <Field label={tr('knowledgeTags')} hint={tr('knowledgeTagsHint')}><TextInput value={tags} onChange={(event) => setTags(event.target.value)} placeholder={tr('knowledgeTagsPlaceholder')} /></Field>
        </div>
        <Field label={tr('knowledgeCollection')} hint={tr('knowledgeCollectionHint')}><Select value={collection} onChange={(event) => setCollection(event.target.value)}><option value="">{tr('knowledgeDefaultCollection')}</option><option value="经营分析手册">{tr('knowledgeInsuranceHandbook')}</option><option value="培训与制度">培训与制度</option></Select></Field>

        {tab === 'text' ? (
          <Field label={tr('knowledgeContent')} hint={tr('knowledgeContentHint')}><TextArea rows={11} value={content} onChange={(event) => setContent(event.target.value)} placeholder={tr('knowledgeContentPlaceholder')} /></Field>
        ) : null}
        {tab === 'file' ? (
          <div className="kds-knowledge-filebox">
            <div className="kds-knowledge-file-icon"><Icon name="file" size={22} /></div>
            <div>
              <strong>{uploaded?.name || tr('knowledgeChooseFile')}</strong>
              <small>{tr('knowledgeFileHint')}</small>
              <div className="kds-row-gap">
                <Button size="sm" icon="upload" onClick={() => fileRef.current?.click()} disabled={uploading || saving}>{uploading ? <Spinner /> : null}{uploaded ? tr('knowledgeChooseAnotherFile') : tr('knowledgeChooseFile')}</Button>
                <input ref={fileRef} type="file" accept={ACCEPT} hidden onChange={(event) => chooseFile(event.target.files?.[0])} />
              </div>
              {demo ? <div className="kds-form-hint">{tr('knowledgeUploadDemoHint')}</div> : null}
            </div>
          </div>
        ) : null}
        {tab === 'url' ? (
          <Field label={tr('knowledgeUrl')} hint={tr('knowledgeUrlHint')}><TextInput value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com/guide" /></Field>
        ) : null}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </div>
    </Modal>
  )
}
