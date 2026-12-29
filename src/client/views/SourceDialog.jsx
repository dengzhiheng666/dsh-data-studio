import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, ErrorNote, Field, Icon, Modal, Pill, Select, Spinner, TextInput } from '../ui.jsx'
import { useStudio, uid, nowIso, basename } from '../studio-context.js'
import { sourceKindSupportsWrites, normalizeAccessMode } from '../../shared/access.js'

const KINDS = [
  ['file', 'Data file (CSV, TSV, TXT, JSON, XLSX)'], ['sqlite', 'SQLite'], ['duckdb', 'DuckDB (.duckdb / .ddb)'], ['parquet', 'Parquet'], ['access', 'Access (.mdb / .accdb)'],
  ['postgres', 'PostgreSQL'], ['mysql', 'MySQL / MariaDB'], ['sqlserver', 'SQL Server'], ['oracle', 'Oracle'], ['trino', 'Trino'],
]
const LOCAL = new Set(['file', 'sqlite', 'duckdb', 'parquet', 'access'])
const DEFAULT_PORTS = { postgres: 5432, mysql: 3306, sqlserver: 1433, oracle: 1521, trino: 8080 }
const EXT_KIND = { '.csv': 'file', '.tsv': 'file', '.txt': 'file', '.json': 'file', '.jsonl': 'file', '.xlsx': 'file', '.xlsm': 'file', '.db': 'sqlite', '.sqlite': 'sqlite', '.sqlite3': 'sqlite', '.duckdb': 'duckdb', '.ddb': 'duckdb', '.parquet': 'parquet', '.mdb': 'access', '.accdb': 'access' }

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

export function sourcePayload(form) {
  const kind = form.kind
  const payload = {
    id: form.id, name: form.name.trim() || basename(form.path || form.host || kind), kind,
    accessMode: normalizeAccessMode({ kind, accessMode: form.accessMode }),
  }
  if (LOCAL.has(kind)) {
    payload.path = form.path
    if (kind === 'file') {
      payload.options = { delimiter: form.delimiter || 'auto', header: form.header !== false, textFormat: form.textFormat || 'auto' }
      if (String(form.fixedWidth || '').trim()) payload.options.fixedWidth = String(form.fixedWidth).trim()
    }
  } else {
    payload.host = form.host.trim()
    const port = Number(form.port)
    if (Number.isFinite(port) && port > 0) payload.port = port
    for (const key of ['database', 'service', 'user', 'dsn', 'schema', 'catalog', 'httpScheme']) {
      if (typeof form[key] === 'string' && form[key].trim()) payload[key] = form[key].trim()
    }
    if (kind === 'sqlserver') { payload.encrypt = form.encrypt !== false; payload.trustCertificate = form.trustCertificate !== false }
  }
  return payload
}

export default function SourceDialog({ onClose, initialSource = null }) {
  const { doc, update, invoke, pushToast, tr, demo } = useStudio()
  const existing = doc.sources || []
  const [form, setForm] = useState(() => {
    const s = initialSource || {}
    return {
      id: s.id || uid('src'), name: s.name || '', kind: s.kind || 'file', path: s.path || '',
      delimiter: s.options?.delimiter || 'auto', header: s.options?.header !== false,
      textFormat: s.options?.textFormat || 'auto', fixedWidth: typeof s.options?.fixedWidth === 'string' ? s.options.fixedWidth : (Array.isArray(s.options?.fixedWidth) ? s.options.fixedWidth.join(',') : ''),
      accessMode: normalizeAccessMode(s),
      host: s.host || 'localhost', port: s.port ? String(s.port) : '', database: s.database || '', service: s.service || '',
      user: s.user || '', password: '', dsn: s.dsn || '', schema: s.schema || '', catalog: s.catalog || '',
      httpScheme: s.httpScheme || 'http', encrypt: s.encrypt !== false, trustCertificate: s.trustCertificate !== false,
    }
  })
  const [tab, setTab] = useState(LOCAL.has(initialSource?.kind || 'file') ? 'file' : 'db')
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState(null)
  const [testError, setTestError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [scan, setScan] = useState(null)
  const fileRef = useRef(null)

  useEffect(() => {
    invoke('sources.scan', {}).then((res) => { if (res?.files) setScan(res.files) }).catch(() => {})
  }, [])

  function setField(key, value) {
    setForm((prev) => {
      const next = { ...prev, [key]: value }
      if (key === 'kind') {
        if (!sourceKindSupportsWrites(value)) next.accessMode = 'readonly'
        if (LOCAL.has(value)) { setTab('file'); if (next.port === '') next.port = '' }
        else { setTab('db'); if (!next.port || DEFAULT_PORTS[prev.kind] === Number(next.port)) next.port = String(DEFAULT_PORTS[value] || '') }
      }
      return next
    })
    setTestResult(null); setTestError('')
  }

  function chooseFile(path) {
    const lower = path.toLowerCase()
    const ext = Object.keys(EXT_KIND).sort((a, b) => b.length - a.length).find((e) => lower.endsWith(e))
    const kind = EXT_KIND[ext] || 'file'
    setForm((prev) => ({ ...prev, kind, path, name: prev.name || basename(path), ...(!sourceKindSupportsWrites(kind) ? { accessMode: 'readonly' } : {}) }))
    setTestResult(null); setTestError('')
  }

  async function upload(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 25 * 1024 * 1024) { setTestError(tr('fileTooLarge')); return }
    setUploading(true); setTestError('')
    try {
      const data = await fileToBase64(file)
      const res = await invoke('sources.upload', { filename: file.name, data })
      chooseFile(res.path)
      setForm((prev) => ({ ...prev, name: prev.name || file.name.replace(/\.[^.]+$/, '') }))
      pushToast(tr('fileUploaded'), 'success')
    } catch (error) { setTestError(String(error?.message ?? error)) } finally { setUploading(false) }
  }

  async function testConnection() {
    const payload = sourcePayload({ ...form, id: form.id })
    if (LOCAL.has(form.kind) && !payload.path) { setTestError(tr('pathRequired')); return }
    if (!LOCAL.has(form.kind) && !payload.host) { setTestError(tr('hostRequired')); return }
    setTesting(true); setTestError(''); setTestResult(null)
    try {
      const res = await invoke('sources.test', { source: payload, password: form.password, remember: true })
      setTestResult(res)
    } catch (error) { setTestError(String(error?.message ?? error)) } finally { setTesting(false) }
  }

  function saveSource() {
    if (!testResult) { setTestError(tr('testFirst')); return }
    if (!form.name.trim()) { setTestError(tr('nameRequired')); return }
    const raw = sourcePayload(form)
    const clean = { ...raw, ...testResult.source, id: form.id, name: form.name.trim(), accessMode: normalizeAccessMode(raw), status: 'connected', dialect: testResult.dialect || testResult.source?.dialect, serverVersion: testResult.serverVersion || '', tables: testResult.tables || [], tableCount: testResult.tableCount ?? (testResult.tables?.length || 0), lastConnectedAt: nowIso(), updatedAt: nowIso(), createdAt: existing.find((s) => s.id === form.id)?.createdAt || nowIso() }
    delete clean.password; delete clean.pwd; delete clean.secret; delete clean.token
    if (clean.kind === 'file') {
      clean.options = { delimiter: form.delimiter || 'auto', header: form.header !== false, textFormat: form.textFormat || 'auto' }
      if (String(form.fixedWidth || '').trim()) clean.options.fixedWidth = String(form.fixedWidth).trim()
    }
    update((prev) => {
      const list = Array.isArray(prev.sources) ? [...prev.sources] : []
      const idx = list.findIndex((s) => s.id === form.id)
      if (idx >= 0) list[idx] = clean; else list.push(clean)
      return { ...prev, sources: list, settings: { ...(prev.settings || {}), activeSourceId: form.id, activeTab: 'data' } }
    })
    pushToast(tr('sourceAdded'), 'success')
    onClose()
  }

  const local = LOCAL.has(form.kind)
  const canWrite = sourceKindSupportsWrites(form.kind)
  const isTxt = form.kind === 'file' && /\.txt$/i.test(form.path || '')
  const accessMode = normalizeAccessMode({ kind: form.kind, accessMode: form.accessMode })
  const tables = testResult?.tables || []
  const scanFiles = useMemo(() => (scan || []).slice(0, 60), [scan])

  return (
    <Modal title={initialSource ? tr('editSourceTitle') : tr('addSourceTitle')} subtitle={initialSource ? tr('sourceNeedsReconnect') : tr('addSourceSubtitle')} onClose={onClose} size="lg"
      footer={<>
        <Button icon="refresh" onClick={testConnection} disabled={testing || uploading}>{testing ? <><Spinner />{tr('testing')}</> : (local ? tr('inspectFile') : tr('testConnection'))}</Button>
        <div className="kds-toolbar-spacer" />
        <Button kind="ghost" onClick={onClose}>{tr('cancel')}</Button>
        <Button kind="primary" icon="plus" onClick={saveSource} disabled={!testResult || testing}>{tr('addSource')}</Button>
      </>}>
      <div className="kds-source-dialog">
        <div className="kds-form-grid kds-form-grid-2">
          <Field label={tr('sourceKind')}>
            <Select value={form.kind} onChange={(e) => setField('kind', e.target.value)} disabled={demo}>
              {KINDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </Select>
          </Field>
          <Field label={tr('sourceName')} hint={tr('sourceNameHint')}>
            <TextInput value={form.name} onChange={(e) => setField('name', e.target.value)} placeholder={tr('sourceNamePlaceholder')} />
          </Field>
        </div>

        <div className="kds-source-access">
          <div className="kds-source-access-label">{tr('sourceAccess')}</div>
          <div className="kds-access-options" role="group" aria-label={tr('sourceAccess')}>
            <button type="button" className={`kds-access-option ${accessMode === 'readonly' ? 'is-active' : ''}`} onClick={() => setField('accessMode', 'readonly')} aria-pressed={accessMode === 'readonly'}>
              <Icon name="key" size={16} />
              <span><strong>{tr('sourceReadonly')}</strong><small>{tr('sourceReadonlyHint')}</small></span>
            </button>
            <button type="button" className={`kds-access-option ${accessMode === 'readwrite' ? 'is-active' : ''}`} onClick={() => setField('accessMode', 'readwrite')} aria-pressed={accessMode === 'readwrite'} disabled={!canWrite} title={!canWrite ? tr('sourceWriteUnsupported') : tr('sourceReadwriteHint')}>
              <Icon name="edit" size={16} />
              <span><strong>{tr('sourceReadwrite')}</strong><small>{canWrite ? tr('sourceReadwriteHint') : tr('sourceWriteUnsupported')}</small></span>
            </button>
          </div>
          <div className="kds-form-hint">{canWrite ? tr('sourceWriteAccountHint') : tr('sourceWriteUnsupported')}</div>
        </div>

        {local ? (
          <>
            <div className="kds-source-tabs">
              <button type="button" className={tab === 'file' ? 'is-active' : ''} onClick={() => setTab('file')}>{tr('workspaceFile')}</button>
              {!demo ? <button type="button" className={tab === 'upload' ? 'is-active' : ''} onClick={() => setTab('upload')}>{tr('uploadFile')}</button> : null}
            </div>
            {tab === 'file' ? (
              <>
                <Field label={tr('filePath')} hint={tr('filePathHint')}>
                  <TextInput value={form.path} onChange={(e) => setForm((p) => ({ ...p, path: e.target.value }))} placeholder="data/sales.csv" />
                </Field>
                {scanFiles.length ? (
                  <div className="kds-scan-list"><div className="kds-mini-title">{tr('workspaceDataFiles')}</div>
                    <div className="kds-scan-items">{scanFiles.map((file) => (
                      <button type="button" key={file.path} className={`kds-scan-item ${form.path === file.path ? 'is-active' : ''}`} onClick={() => chooseFile(file.path)} title={file.path}>
                        <Icon name="file" size={13} /><span>{file.name || basename(file.path)}</span><span className="kds-scan-size">{Math.max(1, Math.round((file.size || 0) / 1024))} KB</span>
                      </button>
                    ))}</div>
                  </div>
                ) : <div className="kds-form-hint">{tr('noWorkspaceFiles')}</div>}
              </>
            ) : (
              <div className="kds-upload-box">
                <input ref={fileRef} type="file" onChange={upload} style={{ display: 'none' }} accept=".csv,.tsv,.txt,.json,.jsonl,.xlsx,.xlsm,.parquet,.db,.sqlite,.sqlite3,.duckdb,.ddb,.mdb,.accdb" />
                <Button icon="upload" onClick={() => fileRef.current?.click()} disabled={uploading}>{uploading ? tr('uploading') : tr('chooseFile')}</Button>
                <p>{tr('uploadHint')}</p>
              </div>
            )}
            {form.kind === 'file' ? (
              <>
                {isTxt ? (
                  <div className="kds-form-grid kds-form-grid-2">
                    <Field label={tr('txtLayout')} hint={tr('txtLayoutHint')}>
                      <Select value={form.textFormat || 'auto'} onChange={(e) => setField('textFormat', e.target.value)}>
                        <option value="auto">{tr('txtLayoutAuto')}</option>
                        <option value="delimited">{tr('txtLayoutDelimited')}</option>
                        <option value="fixedWidth">{tr('txtLayoutFixed')}</option>
                      </Select>
                    </Field>
                    {form.textFormat === 'fixedWidth' ? <Field label={tr('fixedWidth')} hint={tr('fixedWidthHint')}><TextInput value={form.fixedWidth} onChange={(e) => setField('fixedWidth', e.target.value)} placeholder={tr('fixedWidthPlaceholder')} /></Field> : null}
                  </div>
                ) : null}
                <div className="kds-form-grid kds-form-grid-3">
                  {isTxt && form.textFormat === 'fixedWidth' ? null : <Field label={tr('delimiter')}><Select value={form.delimiter} onChange={(e) => setField('delimiter', e.target.value)}><option value="auto">Auto</option><option value=",">{tr('comma')}</option><option value="tab">Tab</option><option value=";">{tr('semicolon')}</option><option value="|">{tr('pipe')}</option>{isTxt ? <option value="space">{tr('whitespaceSeparator')}</option> : null}</Select></Field>}
                  <Field label={tr('firstRowHeader')}><label className="kds-check"><input type="checkbox" checked={form.header !== false} onChange={(e) => setField('header', e.target.checked)} /><span>{tr('firstRowHeaderHint')}</span></label></Field>
                </div>
              </>
            ) : null}
          </>
        ) : (
          <>
            <div className="kds-form-grid kds-form-grid-3">
              <Field label={tr('host')}><TextInput value={form.host} onChange={(e) => setField('host', e.target.value)} placeholder="localhost" /></Field>
              <Field label={tr('port')}><TextInput value={form.port} onChange={(e) => setField('port', e.target.value)} placeholder={String(DEFAULT_PORTS[form.kind] || '')} inputMode="numeric" /></Field>
              <Field label={form.kind === 'oracle' ? tr('service') : form.kind === 'trino' ? tr('catalog') : tr('database')}>
                <TextInput value={form.kind === 'oracle' ? form.service : form.kind === 'trino' ? form.catalog : form.database} onChange={(e) => setField(form.kind === 'oracle' ? 'service' : form.kind === 'trino' ? 'catalog' : 'database', e.target.value)} />
              </Field>
            </div>
            <div className="kds-form-grid kds-form-grid-3">
              <Field label={tr('user')}><TextInput value={form.user} onChange={(e) => setField('user', e.target.value)} autoComplete="off" /></Field>
              <Field label={tr('password')} hint={tr('passwordHint')}><TextInput type="password" value={form.password} onChange={(e) => setField('password', e.target.value)} autoComplete="new-password" /></Field>
              {form.kind === 'trino' ? <Field label={tr('schema')}><TextInput value={form.schema} onChange={(e) => setField('schema', e.target.value)} placeholder="default" /></Field> : null}
              {form.kind === 'trino' ? <Field label={tr('httpScheme')}><Select value={form.httpScheme} onChange={(e) => setField('httpScheme', e.target.value)}><option value="http">http</option><option value="https">https</option></Select></Field> : null}
            </div>
            {form.kind === 'oracle' ? <Field label={tr('dsn')} hint={tr('dsnHint')}><TextInput value={form.dsn} onChange={(e) => setField('dsn', e.target.value)} placeholder="host:1521/service" /></Field> : null}
            {form.kind === 'sqlserver' ? (
              <div className="kds-check-row">
                <label className="kds-check"><input type="checkbox" checked={form.encrypt !== false} onChange={(e) => setField('encrypt', e.target.checked)} /><span>{tr('encrypt')}</span></label>
                <label className="kds-check"><input type="checkbox" checked={form.trustCertificate !== false} onChange={(e) => setField('trustCertificate', e.target.checked)} /><span>{tr('trustCert')}</span></label>
              </div>
            ) : null}
            <p className="kds-form-hint">{tr('enterpriseSecurityHint')}</p>
          </>
        )}

        {testError ? <ErrorNote>{testError}</ErrorNote> : null}
        {testedPreview(testResult, tr)}
      </div>
    </Modal>
  )
}

function testedPreview(result, tr) {
  if (!result) return null
  const tables = result.tables || []
  const parser = result.parser || null
  const parserName = parser ? ({
    fixedWidth: tr('txtFormatFixedWidth'), delimited: tr('txtFormatDelimited'),
    whitespace: tr('txtFormatWhitespace'), singleColumn: tr('txtFormatSingleColumn'),
  }[parser.format] || parser.format) : ''
  return (
    <div className="kds-test-result">
      <div className="kds-test-head"><span className="kds-test-icon"><Icon name="check" size={14} /></span><strong>{tr('connectionOk')}</strong><Pill tone="neutral">{result.dialect || result.kind}</Pill>{result.serverVersion ? <span className="kds-test-version">{String(result.serverVersion).slice(0, 80)}</span> : null}</div>
      <div className="kds-test-meta">{tr('tablesFound', { count: result.tableCount ?? tables.length })}{result.latencyMs != null ? ` · ${result.latencyMs} ms` : ''}</div>
      {tables.length ? <div className="kds-test-tables">{tables.slice(0, 8).map((table, i) => <span key={i} className="kds-chip"><Icon name="table" size={11} />{table.schema && table.schema !== 'main' ? `${table.schema}.` : ''}{table.name}<span className="kds-chip-sub">{table.columns?.length || 0}</span></span>)}</div> : null}
      {parser ? <div className="kds-form-hint">{tr('txtDetected', { format: parserName, columns: parser.columns })}</div> : null}
      {result.warnings?.length ? <div className="kds-form-hint">{result.warnings.join(' · ')}</div> : null}
    </div>
  )
}
