/**
 * KFW Data Studio host service.
 *
 * Owns per-workspace state (the KFW `.kungfu-studio/studio.json` format), read
 * only query execution, source lifecycle, demo isolation, exports, chat handoff
 * and the agent tools. Client RPC and agent tools call the very same operations.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { StudioError, asStudioError, studioErrorPayload } from '../engine/errors.js'
import { stripSecrets } from '../engine/secrets.js'
import {
  loadState,
  saveState,
  scanDataFiles,
  saveUpload,
  saveExport,
  resolveWorkspaceRoot,
  isContainedPath,
  resolveStudioPaths,
} from '../engine/state-store.js'
import { normalizeState, createDefaultState } from '../engine/state-shape.js'
import { validateReadSql, validateSourceSql, isDataWriteSql } from '../engine/sql-guard.js'
import { isSourceWritable, sourceKindSupportsWrites } from '../shared/access.js'
import {
  describeSourceForHost,
  querySourceForHost,
  dialectForSource,
} from './source-router.js'
import { computeNextRun } from '../shared/schedule.js'
import { KnowledgeStore } from './knowledge-store.js'
import { MAX_SNAPSHOT_ROWS, writeSqliteSnapshot, uniqueName } from './snapshot-store.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DEMO_ASSETS = path.resolve(HERE, '../../assets/demo')
const TAB_IDS = ['data', 'sql', 'pivot', 'chart', 'dashboard', 'analysis', 'knowledge', 'automation']
const ASSET_KINDS = ['queries', 'pivots', 'charts', 'dashboards', 'analyses', 'automations', 'analysesTemplates', 'sources']

function isoNow() { return new Date().toISOString() }
function shortError(error) { return String(error?.message ?? error ?? '').slice(0, 1200) }
function clone(value) { return structuredClone(value) }

function cleanStateForClient(state) {
  const next = normalizeState(state, { legacy: true })
  return next
}

function ensureSettings(state) {
  const s = state.settings && typeof state.settings === 'object' ? state.settings : {}
  if (!TAB_IDS.includes(s.activeTab)) s.activeTab = 'data'
  if (s.sidebarCollapsed === undefined) s.sidebarCollapsed = false
  state.settings = s
  return state
}

export class StudioService {
  constructor(ctx, config = {}) {
    this.ctx = ctx
    this.config = config ?? {}
    /** @type {Map<string,{root:string,state:any,revision:number,savedAt:string|null,warning:string}>} */
    this.docs = new Map()
    /** @type {Map<string,{root:string,state:any,revision:number,savedAt:string|null,lang:string}>} */
    this.demoDocs = new Map()
    /** @type {Map<string, KnowledgeStore>} */
    this.knowledgeStores = new Map()
    /** @type {Map<string, KnowledgeStore>} */
    this.demoKnowledge = new Map()
    /** @type {Map<string,Map<string,string>>} */
    this.secrets = new Map()
    this.queues = new Map()
    this.uiContext = new Map()
    this.toolStatus = new Map()
    this.scheduler = null
    this.disposed = false
    this.startedAt = Date.now()
    try {
      this.scheduler = setInterval(() => { this.tickAutomations().catch((error) => this.loggerWarn(`scheduler: ${shortError(error)}`)) }, 30000)
      this.scheduler.unref?.()
    } catch {}
  }

  dispose() {
    this.disposed = true
    if (this.scheduler) clearInterval(this.scheduler)
    this.scheduler = null
    this.demoDocs.clear()
    for (const store of this.knowledgeStores.values()) store.dispose()
    this.knowledgeStores.clear()
    for (const store of this.demoKnowledge.values()) store.dispose()
    this.demoKnowledge.clear()
    for (const perRoot of this.secrets.values()) perRoot.clear()
    this.secrets.clear()
  }

  loggerWarn(message) {
    try { this.ctx.logger?.warn?.(`[dsh-data-studio] ${message}`) } catch { /* diagnostics must not throw */ }
  }

  async tickAutomations() {
    if (this.disposed) return
    const now = Date.now()
    for (const doc of [...this.docs.values()]) {
      const automations = doc.state?.automations || []
      for (const automation of automations) {
        if (automation.enabled !== true) continue
        if (!automation.nextRun) {
          automation.nextRun = computeNextRun(automation.trigger, now)
          continue
        }
        const due = Date.parse(automation.nextRun)
        if (!Number.isFinite(due) || due > now) continue
        try {
          const mod = await import('./automation-runner.js')
          await mod.runAutomationOnDoc(this, { doc, root: doc.root, demo: false, queueKey: doc.root }, automation.id)
        } catch (error) {
          this.loggerWarn(`automation ${automation.id} failed: ${shortError(error)}`)
        }
      }
    }
  }

  // ---------------------------------------------------------------- workspace / docs

  resolveSessionRoot(sessionId) {
    if (typeof sessionId !== 'string' || !sessionId) throw new StudioError('A session id is required.', { kind: 'validation' })
    const session = this.ctx.sessions.get(sessionId)
    let root = null
    if (session) {
      try {
        root = this.ctx.workingDirectory.get(session)
      } catch {}
      if (!root) root = session.header?.cwd
    }
    if (!root) {
      // A global Data Studio page may hold a persisted session id for a
      // workspace whose conversation is not currently live. The durable
      // workspace membership still identifies its canonical directory.
      try {
        const workspace = this.ctx.workspaceRegistry?.list?.().find((w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(sessionId))
        if (workspace?.path) root = workspace.path
      } catch {}
    }
    if (!root) throw new StudioError('This conversation has no working directory yet, or its workspace is no longer registered.', { kind: 'not_found' })
    try { return resolveWorkspaceRoot(root) } catch (error) { throw asStudioError(error, 'The workspace folder is not available.', 'not_found') }
  }

  async listWorkspaces() {
    const list = this.ctx.workspaceRegistry?.list?.() ?? []
    return {
      workspaces: list.map((workspace) => ({
        id: String(workspace.id),
        title: workspace.title || path.basename(workspace.path || '') || String(workspace.id),
        path: workspace.path || '',
        sessionId: Array.isArray(workspace.sessionIds) ? (workspace.sessionIds[0] ?? null) : null,
        sessionCount: Array.isArray(workspace.sessionIds) ? workspace.sessionIds.length : 0,
      })),
    }
  }

  ensureDoc(root) {
    let doc = this.docs.get(root)
    if (doc) return doc
    const loaded = loadState(root)
    const state = ensureSettings(cleanStateForClient(loaded.state))
    doc = {
      root,
      state,
      revision: 1,
      savedAt: loaded.savedAt ?? null,
      warning: loaded.warning ?? '',
      loadedAt: Date.now(),
    }
    this.docs.set(root, doc)
    return doc
  }

  docFor(sessionId, demo = false) {
    const root = this.resolveSessionRoot(sessionId)
    const usingDemo = demo === true || this.demoDocs.has(sessionId)
    if (usingDemo) {
      const doc = this.demoDocs.get(sessionId)
      if (!doc) throw new StudioError('The demo workspace is no longer open. Click Demo to reload it.', { kind: 'not_found' })
      return { doc, root, demo: true, queueKey: `demo:${sessionId}` }
    }
    return { doc: this.ensureDoc(root), root, demo: false, queueKey: root }
  }

  async withQueue(key, fn) {
    const prior = this.queues.get(key) ?? Promise.resolve()
    let release
    const gate = new Promise((resolve) => { release = resolve })
    const current = prior.then(() => gate)
    this.queues.set(key, current)
    await prior.catch(() => {})
    try { return await fn() } finally {
      release()
      if (this.queues.get(key) === current) this.queues.delete(key)
    }
  }

  async commitDraft(doc, draft, { demo = false, save = true } = {}) {
    const next = ensureSettings(cleanStateForClient(draft))
    if (save && !demo) {
      const saved = saveState(doc.root, next)
      doc.state = next
      doc.revision += 1
      doc.savedAt = saved.savedAt ?? isoNow()
      return
    }
    doc.state = next
    doc.revision += 1
    doc.savedAt = demo ? null : isoNow()
  }

  snapshot(doc, extra = {}) {
    return {
      state: clone(doc.state),
      revision: doc.revision,
      savedAt: doc.savedAt ?? null,
      ...extra,
    }
  }

  async bootstrap(sessionId) {
    const root = this.resolveSessionRoot(sessionId)
    const demo = this.demoDocs.has(sessionId)
    if (demo) {
      const doc = this.demoDocs.get(sessionId)
      return this.snapshot(doc, {
        root, workspaceName: path.basename(root), demo: true, lang: doc.lang,
      })
    }
    const doc = this.ensureDoc(root)
    return this.snapshot(doc, {
      root, workspaceName: path.basename(root), demo: false,
      warning: doc.warning || '',
    })
  }

  async revision(sessionId) {
    const root = this.resolveSessionRoot(sessionId)
    const demo = this.demoDocs.get(sessionId)
    if (demo) return { revision: demo.revision, savedAt: null, demo: true }
    const doc = this.ensureDoc(root)
    return { revision: doc.revision, savedAt: doc.savedAt ?? null, demo: false }
  }

  async saveDocument(sessionId, rawState, baseRevision, demoFlag = false) {
    if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) {
      throw new StudioError('Invalid Data Studio state.', { kind: 'validation' })
    }
    const root = this.resolveSessionRoot(sessionId)
    const usingDemo = demoFlag === true || this.demoDocs.has(sessionId)
    if (usingDemo) {
      const existing = this.demoDocs.get(sessionId)
      if (!existing) throw new StudioError('The demo workspace is not open.', { kind: 'not_found' })
      return this.withQueue(`demo:${sessionId}`, async () => {
        if (baseRevision !== undefined && baseRevision !== null && Number(baseRevision) !== existing.revision) {
          throw new StudioError('Data Studio changed elsewhere. Reload before saving again.', { kind: 'conflict' })
        }
        const next = normalizeState(rawState, { legacy: true })
        next.ui = { ...(next.ui || {}), demo: true, lang: existing.lang }
        next.__demo = true
        existing.state = ensureSettings(next)
        existing.revision += 1
        return { revision: existing.revision, savedAt: null, demo: true }
      })
    }
    const doc = this.ensureDoc(root)
    return this.withQueue(root, async () => {
      if (baseRevision !== undefined && baseRevision !== null && Number(baseRevision) !== doc.revision) {
        throw new StudioError('Data Studio changed elsewhere (for example from chat). Reload before saving again.', { kind: 'conflict' })
      }
      if (doc.state?.ui?.demo === true || doc.state?.__demo === true) {
        throw new StudioError('A demo workspace cannot be saved as the real workspace.', { kind: 'validation' })
      }
      const next = normalizeState(rawState, { legacy: true })
      if (next.ui?.demo === true || next.__demo === true) {
        throw new StudioError('A demo workspace cannot be saved as the real workspace.', { kind: 'validation' })
      }
      const saved = saveState(root, next)
      doc.state = ensureSettings(cleanStateForClient(next))
      doc.revision += 1
      doc.savedAt = saved.savedAt ?? isoNow()
      return { revision: doc.revision, savedAt: doc.savedAt }
    })
  }

  // ---------------------------------------------------------------- demo

  async enterDemo(sessionId, lang = 'zh', initialTab = null) {
    const root = this.resolveSessionRoot(sessionId)
    const chosen = String(lang).toLowerCase().startsWith('zh') ? 'zh' : 'en'
    const dir = path.join(DEMO_ASSETS, chosen)
    const stateFile = path.join(dir, 'state.json')
    const dbDir = path.join(dir, 'db')
    if (!fs.existsSync(stateFile)) throw new StudioError('The built-in demo assets are missing from this plugin installation.', { kind: 'not_found' })
    const targetDemo = path.join(root, '.kungfu-studio', 'demo')
    fs.mkdirSync(targetDemo, { recursive: true })
    for (const name of fs.readdirSync(dbDir)) {
      if (!name.endsWith('.db')) continue
      const from = path.join(dbDir, name)
      const to = path.join(targetDemo, name)
      if (!isContainedPath(root, to)) throw new StudioError('Refusing to copy demo files outside the workspace.', { kind: 'validation' })
      fs.copyFileSync(from, to)
    }
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    for (const source of state.sources || []) {
      if (typeof source.path === 'string' && source.path.startsWith('{{DEMO_DB}}/')) {
        source.path = path.join(targetDemo, source.path.slice('{{DEMO_DB}}/'.length))
      }
    }
    state.ui = { ...(state.ui || {}), demo: true, lang: chosen }
    state.__demo = true
    const requestedTab = String(initialTab || '').toLowerCase()
    const activeTab = ['data', 'sql', 'pivot', 'chart', 'dashboard', 'analysis', 'knowledge', 'automation'].includes(requestedTab)
      ? requestedTab
      : (state.settings?.activeTab || 'data')
    state.settings = { ...(state.settings || {}), activeTab }
    const doc = { root, state: ensureSettings(cleanStateForClient(state)), revision: 1, savedAt: null, lang: chosen }
    this.demoDocs.set(sessionId, doc)
    try {
      const previous = this.demoKnowledge.get(sessionId)
      if (previous) previous.dispose()
      this.demoKnowledge.set(sessionId, new KnowledgeStore({ demo: true, lang: chosen }))
    } catch (error) {
      this.loggerWarn(`demo knowledge seed failed: ${shortError(error)}`)
      this.demoKnowledge.delete(sessionId)
    }
    return this.snapshot(doc, { root, workspaceName: path.basename(root), demo: true, lang: chosen })
  }

  async exitDemo(sessionId) {
    this.demoDocs.delete(sessionId)
    const knowledge = this.demoKnowledge.get(sessionId)
    if (knowledge) { try { knowledge.dispose() } catch { /* ignore */ } }
    this.demoKnowledge.delete(sessionId)
    return this.bootstrap(sessionId)
  }

  // ---------------------------------------------------------------- secrets in memory only

  secretFor(root, sourceId) {
    return this.secrets.get(root)?.get(sourceId)
  }

  rememberSecret(root, sourceId, password) {
    if (!sourceId || typeof password !== 'string' || password.length === 0) return
    let m = this.secrets.get(root)
    if (!m) { m = new Map(); this.secrets.set(root, m) }
    m.set(sourceId, password)
  }

  forgetSecret(root, sourceId) {
    this.secrets.get(root)?.delete(sourceId)
  }

  // ---------------------------------------------------------------- source preparation and operations

  prepareSource(source, root, password) {
    if (!source || typeof source !== 'object') throw new StudioError('A data source definition is required.', { kind: 'validation' })
    const kind = String(source.kind || 'file').toLowerCase()
    const next = { ...source, kind, accessMode: source.accessMode === 'readwrite' && sourceKindSupportsWrites(kind) ? 'readwrite' : 'readonly' }
    if (['file', 'sqlite', 'duckdb', 'parquet', 'access'].includes(kind)) {
      const raw = String(source.path || '').trim()
      if (!raw) throw new StudioError('A file path is required for this data source.', { kind: 'validation' })
      const abs = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(root, raw)
      if (!isContainedPath(root, abs)) {
        throw new StudioError('Data source files must be inside this conversation workspace. Upload the file or copy it into the workspace first.', { kind: 'validation' })
      }
      let canonical = abs
      try { canonical = fs.realpathSync.native(abs) } catch { /* let the importer report a clearer not-found error */ }
      if (!isContainedPath(root, canonical)) throw new StudioError('Refusing a data source symlink that leaves the workspace.', { kind: 'validation' })
      next.path = canonical
    }
    const pwd = typeof password === 'string' && password.length > 0 ? password : (next.password || (next.id ? this.secretFor(root, next.id) : undefined))
    if (typeof pwd === 'string' && pwd.length > 0) next.password = pwd
    return next
  }

  async opSourcesTest(sessionId, args = {}) {
    const { doc, root, demo } = this.docFor(sessionId, args.demo === true)
    const rawSource = args.source && typeof args.source === 'object' ? args.source : args
    const prepared = this.prepareSource(rawSource, root, args.password)
    const started = Date.now()
    let described
    try {
      described = await describeSourceForHost(prepared, { root, signal: args.__signal })
    } catch (error) {
      throw asStudioError(error, 'Could not inspect this data source.', 'connection')
    }
    if (described && typeof described === 'object') {
      // Persisted source must never carry credentials.
      if (prepared.id && args.remember !== false) this.rememberSecret(root, prepared.id, prepared.password)
    }
    const cleanSource = stripSecrets(prepared)
    return {
      ...described,
      ok: true,
      source: cleanSource,
      elapsedMs: described?.latencyMs ?? described?.elapsedMs ?? Date.now() - started,
      demo,
    }
  }

  async opSourcesCatalog(sessionId, args = {}) {
    const { doc } = this.docFor(sessionId, args.demo === true)
    const { buildCatalog } = await import('../engine/catalog.js')
    return await buildCatalog(doc.state.sources)
  }

  async opSourcesScan(sessionId, args = {}) {
    const root = this.resolveSessionRoot(sessionId)
    return scanDataFiles(root, { maxDepth: args.maxDepth ?? 4 })
  }

  async opSourcesUpload(sessionId, args = {}) {
    const root = this.resolveSessionRoot(sessionId)
    if (this.demoDocs.has(sessionId)) throw new StudioError('Exit the demo before uploading data.', { kind: 'validation' })
    return saveUpload(root, args.filename || 'upload.csv', args.data)
  }

  // ---------------------------------------------------------------- workspace knowledge base

  knowledgeStoreFor(sessionId, args = {}) {
    if (this.demoDocs.has(sessionId) || args.demo === true) {
      const doc = this.demoDocs.get(sessionId)
      if (!doc) throw new StudioError('Load the demo before using its knowledge base.', { kind: 'not_found' })
      let store = this.demoKnowledge.get(sessionId)
      if (!store) {
        store = new KnowledgeStore({ demo: true, lang: doc.lang || 'zh' })
        this.demoKnowledge.set(sessionId, store)
      }
      return { store, demo: true, root: doc.root, lang: doc.lang || 'zh' }
    }
    const root = this.resolveSessionRoot(sessionId)
    let store = this.knowledgeStores.get(root)
    if (!store) {
      const paths = resolveStudioPaths(root, { create: true })
      const file = path.join(paths.studioDir, 'knowledge.sqlite')
      if (!isContainedPath(root, file)) throw new StudioError('Refusing an invalid knowledge database path.', { kind: 'validation' })
      store = new KnowledgeStore({ filePath: file, demo: false })
      this.knowledgeStores.set(root, store)
    }
    return { store, demo: false, root }
  }

  async opKnowledgeList(sessionId, args = {}) {
    const { store, demo } = this.knowledgeStoreFor(sessionId, args)
    return { ...store.list(), demo }
  }

  async opKnowledgeSearch(sessionId, args = {}) {
    const { store, demo } = this.knowledgeStoreFor(sessionId, args)
    return { ...store.search(args.query, { limit: args.limit, collection: args.collection, tags: args.tags }), demo }
  }

  async opKnowledgeGet(sessionId, args = {}) {
    const { store, demo } = this.knowledgeStoreFor(sessionId, args)
    if (args.chunkId) return { ...store.getChunk(args.chunkId), demo }
    if (args.documentId) return { ...store.getDocument(args.documentId), demo }
    throw new StudioError('Provide chunkId or documentId for knowledge.get.', { kind: 'validation' })
  }

  async opKnowledgeAdd(sessionId, args = {}) {
    const { store, demo, root } = this.knowledgeStoreFor(sessionId, args)
    let input
    if (args.url) input = { sourceType: 'url', url: args.url, title: args.title, tags: args.tags, collection: args.collection }
    else if (args.path) {
      const raw = String(args.path || '').trim()
      if (!raw) throw new StudioError('A knowledge file path is required.', { kind: 'validation' })
      let absolute = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(root, raw)
      if (!isContainedPath(root, absolute)) throw new StudioError('Knowledge files must be inside this conversation workspace. Upload the file first.', { kind: 'validation' })
      try { absolute = fs.realpathSync.native(absolute) } catch { /* let ingestion return not-found */ }
      if (!isContainedPath(root, absolute)) throw new StudioError('Refusing a knowledge file symlink that leaves the workspace.', { kind: 'validation' })
      input = { sourceType: 'file', path: absolute, title: args.title, tags: args.tags, collection: args.collection }
    } else if (args.content != null || args.text != null) {
      input = { sourceType: 'text', content: args.content ?? args.text, title: args.title, tags: args.tags, collection: args.collection }
    } else {
      throw new StudioError('Provide content, a workspace file path, or a public web URL.', { kind: 'validation' })
    }
    const document = await store.ingest(input)
    return { ok: true, demo, document }
  }

  async opKnowledgeDelete(sessionId, args = {}) {
    const { store, demo } = this.knowledgeStoreFor(sessionId, args)
    const result = store.deleteDocument(args.documentId)
    return { ...result, demo }
  }

  // ---------------------------------------------------------------- query execution

  async opQueryRun(sessionId, args = {}, signal) {
    const usingDemoDoc = args.demo === true || this.demoDocs.has(sessionId)
    const { doc, root, queueKey } = this.docFor(sessionId, usingDemoDoc)
    return this.withQueue(queueKey, async () => {
      const state = doc.state
      let savedQuery = null
      if (args.queryId) {
        savedQuery = (state.queries || []).find((q) => q.id === args.queryId)
        if (!savedQuery) throw new StudioError('The saved query no longer exists.', { kind: 'not_found' })
      }
      const sql = String(args.sql ?? savedQuery?.sql ?? '').trim()
      if (!sql) throw new StudioError('Write a SQL query first.', { kind: 'validation' })
      const sourceId = String(args.sourceId ?? savedQuery?.sourceId ?? '')
      const sourceRaw = (state.sources || []).find((s) => s.id === sourceId)
      if (!sourceRaw) throw new StudioError('Choose a connected data source first.', { kind: 'not_found' })
      const source = this.prepareSource(sourceRaw, root)
      const limit = Math.max(1, Math.min(2000, Number.isFinite(Number(args.limit)) ? Math.floor(Number(args.limit)) : 1000))
      const started = Date.now()
      let result
      let failure = null
      try {
        const dialect = dialectForSource(source)
        const writeAllowed = args.write === true && isSourceWritable(source)
        const writeStatement = writeAllowed && isDataWriteSql(sql, { dialect })
        validateSourceSql(sql, { dialect, allowWrite: writeAllowed })
        result = await querySourceForHost(source, sql, { root, limit, signal, allowWrite: writeStatement })
      } catch (error) {
        failure = asStudioError(error, 'The query failed.', 'query')
      }
      const finishedAt = isoNow()
      const elapsedMs = Date.now() - started
      let rows = 0
      if (!failure) rows = result.mutated ? Number(result.affectedRows || 0) : (Array.isArray(result.rows) ? result.rows.length : 0)
      // Record history in the same transaction whether the query worked or not.
      const draft = clone(state)
      let queryId = savedQuery?.id
      const draftQuery = savedQuery ? (draft.queries || []).find((q) => q.id === savedQuery.id) : null
      if (draftQuery) {
        draftQuery.history = draftQuery.history || []
        draftQuery.history.unshift({ sql, at: finishedAt, ms: elapsedMs, rows, error: failure ? shortError(failure) : '' })
        draftQuery.history = draftQuery.history.slice(0, 30)
        draftQuery.lastRun = { at: finishedAt, ms: elapsedMs, rows, error: failure ? shortError(failure) : '' }
        draftQuery.updatedAt = finishedAt
      } else if (args.saveAs) {
        queryId = `q_${randomUUID().slice(0, 8)}`
        draft.queries = draft.queries || []
        draft.queries.push({
          id: queryId, name: String(args.saveAs), sourceId, sql,
          createdAt: finishedAt, updatedAt: finishedAt,
          history: [{ sql, at: finishedAt, ms: elapsedMs, rows, error: failure ? shortError(failure) : '' }],
          lastRun: { at: finishedAt, ms: elapsedMs, rows, error: failure ? shortError(failure) : '' },
        })
        draft.settings = { ...(draft.settings || {}), activeQueryId: queryId }
      }
      if (savedQuery || args.saveAs) {
        try { await this.commitDraft(doc, draft, { demo: usingDemoDoc }) }
        catch (error) { this.loggerWarn(`could not save query history: ${shortError(error)}`) }
      }
      if (failure) {
        failure.message = shortError(failure)
        failure.queryId = queryId
        throw failure
      }
      return {
        ...result,
        mutated: result.mutated === true,
        sourceId, sql, queryId: queryId ?? null, limit,
        elapsedMs: result.elapsedMs ?? elapsedMs,
        rowCount: rows,
      }
    })
  }

  async opSnapshotSave(sessionId, args = {}) {
    const { doc, root, demo } = this.docFor(sessionId, args.demo === true)
    const state = doc.state || {}
    const mode = String(args.mode || '')
    let columns
    let columnTypes
    let rows
    if (mode === 'data') {
      const sourceId = String(args.sourceId || '')
      const rawSource = (state.sources || []).find((source) => source.id === sourceId)
      if (!rawSource) throw new StudioError('Choose a connected data source before saving a snapshot.', { kind: 'not_found' })
      const sql = String(args.sql || '').trim()
      if (!sql) throw new StudioError('The filtered table has no SQL to snapshot.', { kind: 'validation' })
      const source = this.prepareSource(rawSource, root)
      validateSourceSql(sql, { dialect: dialectForSource(source), allowWrite: false })
      const result = await querySourceForHost(source, sql, { root, limit: MAX_SNAPSHOT_ROWS + 1 })
      rows = result.rows || []
      columns = result.columns || []
      columnTypes = result.columnTypes || []
      if (rows.length > MAX_SNAPSHOT_ROWS) throw new StudioError(`The filtered table has more than ${MAX_SNAPSHOT_ROWS} rows; narrow the filters before saving it as a SQLite snapshot.`, { kind: 'validation' })
    } else if (mode === 'result') {
      columns = Array.isArray(args.columns) ? args.columns.map((name) => String(name ?? '')) : []
      columnTypes = Array.isArray(args.columnTypes) ? args.columnTypes.map((type) => String(type ?? '')) : []
      rows = Array.isArray(args.rows) ? args.rows : []
      if (rows.length > MAX_SNAPSHOT_ROWS) throw new StudioError(`The result has more than ${MAX_SNAPSHOT_ROWS} rows; use the original SQL with a filter before saving.`, { kind: 'validation' })
      if (rows.some((row) => !Array.isArray(row) || row.length !== columns.length)) throw new StudioError('The result snapshot has inconsistent row widths.', { kind: 'validation' })
    } else {
      throw new StudioError('Unknown snapshot mode.', { kind: 'validation' })
    }
    if (!columns.length) throw new StudioError('The filtered table has no columns to save.', { kind: 'validation' })
    const directory = path.join(root, '.kungfu-studio', demo ? 'demo/snapshots' : 'personal-data')
    const saved = writeSqliteSnapshot({
      directory, tableName: args.tableName || 'snapshot', columns, columnTypes, rows,
    })
    let described
    try {
      described = await describeSourceForHost({ kind: 'sqlite', path: saved.path, accessMode: 'readonly' }, { root })
    } catch (error) {
      try { fs.unlinkSync(saved.path) } catch { /* ignore */ }
      throw asStudioError(error, 'Could not verify the saved SQLite snapshot.', 'snapshot')
    }
    const now = isoNow()
    const sourceId = `src_snap_${randomUUID().slice(0, 8)}`
    const queryId = `q_snap_${randomUUID().slice(0, 8)}`
    let created
    try {
      await this.mutate(sessionId, { demo }, (draft) => {
        const sourceName = uniqueName((draft.sources || []).map((item) => item.name), String(args.name || '').trim() || 'Filtered table', 'Filtered table')
        const source = {
          id: sourceId, name: sourceName, kind: 'sqlite', path: saved.path, accessMode: 'readonly', status: 'connected',
          dialect: described.dialect || 'SQLite', serverVersion: described.serverVersion || '',
          tables: described.tables || [], tableCount: described.tableCount ?? (described.tables?.length || 1),
          lastConnectedAt: now, updatedAt: now, createdAt: now,
          snapshotOrigin: { mode, sourceId: String(args.sourceId || ''), queryId: String(args.queryId || ''), sourceName: String(args.sourceName || ''), createdAt: now },
        }
        const queryName = uniqueName((draft.queries || []).map((item) => item.name), String(args.queryName || '').trim() || `${sourceName} data`, `${sourceName} data`)
        const query = {
          id: queryId, name: queryName, sourceId, sql: `SELECT *\nFROM "${saved.tableName.replaceAll('"', '""')}";`,
          createdAt: now, updatedAt: now, history: [], lastRun: null,
        }
        draft.sources = [...(draft.sources || []), source]
        draft.queries = [...(draft.queries || []), query]
        created = { source, query, rowCount: rows.length, tableName: saved.tableName, fileName: path.basename(saved.path), directory: path.relative(root, path.dirname(saved.path)).split(path.sep).join('/') }
        return created
      })
    } catch (error) {
      try { fs.unlinkSync(saved.path) } catch { /* ignore */ }
      throw error
    }
    return created
  }

  // ---------------------------------------------------------------- exports / chat / ui

  async opFileExport(sessionId, args = {}) {
    const root = this.resolveSessionRoot(sessionId)
    if (this.demoDocs.has(sessionId)) throw new StudioError('Exit the demo before exporting files to the workspace.', { kind: 'validation' })
    return saveExport(root, args.filename || 'export.txt', args.content, { encoding: args.encoding || 'utf8' })
  }

  async opChatPrompt(sessionId, args = {}) {
    const text = String(args.text ?? '').trim()
    if (!text) throw new StudioError('The message to the assistant is empty.', { kind: 'validation' })
    if (text.length > 120000) throw new StudioError('The message to the assistant is too long.', { kind: 'validation' })
    const result = await this.ctx.sessionController.prompt({
      requestId: randomUUID(), sessionId, mode: 'queue', content: [{ type: 'text', text }],
    }, new AbortController().signal)
    return { accepted: result?.accepted !== false, result: result ?? null }
  }

  setUiContext(sessionId, context) {
    if (typeof sessionId !== 'string' || !sessionId) return
    if (context && typeof context === 'object') {
      this.uiContext.set(sessionId, { ...context, updatedAt: Date.now() })
    }
  }

  getUiContext(sessionId) {
    return this.uiContext.get(sessionId) ?? null
  }

  // ---------------------------------------------------------------- generic snapshot mutations for tools

  async mutate(sessionId, { demo = false } = {}, mutateFn) {
    const usingDemo = demo === true || this.demoDocs.has(sessionId)
    const { doc, root, queueKey } = this.docFor(sessionId, usingDemo)
    return this.withQueue(queueKey, async () => {
      const draft = clone(doc.state)
      const result = await mutateFn(draft, { doc, root })
      await this.commitDraft(doc, draft, { demo: usingDemo })
      return { result, state: clone(doc.state), revision: doc.revision }
    })
  }

  // ---------------------------------------------------------------- operation dispatch

  async invoke(sessionId, operation, args = {}, signal) {
    if (typeof operation !== 'string' || !operation) throw new StudioError('An operation is required.', { kind: 'validation' })
    const safeArgs = args && typeof args === 'object' ? args : {}
    if (signal?.aborted) throw new StudioError('The operation was cancelled.', { kind: 'cancelled' })
    switch (operation) {
      case 'doc.save': return this.saveDocument(sessionId, safeArgs.state, safeArgs.baseRevision, safeArgs.demo === true)
      case 'demo.enter': return this.enterDemo(sessionId, safeArgs.lang, safeArgs.initialTab)
      case 'demo.exit': return this.exitDemo(sessionId)
      case 'sources.test': return this.opSourcesTest(sessionId, { ...safeArgs, __signal: signal })
      case 'sources.catalog': return this.opSourcesCatalog(sessionId, safeArgs)
      case 'sources.scan': return this.opSourcesScan(sessionId, safeArgs)
      case 'sources.upload': return this.opSourcesUpload(sessionId, safeArgs)
      case 'knowledge.list': return this.opKnowledgeList(sessionId, safeArgs)
      case 'knowledge.search': return this.opKnowledgeSearch(sessionId, safeArgs)
      case 'knowledge.get': return this.opKnowledgeGet(sessionId, safeArgs)
      case 'knowledge.add': return this.opKnowledgeAdd(sessionId, safeArgs)
      case 'knowledge.delete': return this.opKnowledgeDelete(sessionId, safeArgs)
      case 'sources.forget': {
        const root = this.resolveSessionRoot(sessionId)
        this.forgetSecret(root, safeArgs.sourceId)
        return { ok: true }
      }
      case 'query.run': return this.opQueryRun(sessionId, safeArgs, signal)
      case 'snapshot.save': return this.opSnapshotSave(sessionId, safeArgs)
      case 'file.export': return this.opFileExport(sessionId, safeArgs)
      case 'chat.prompt': return this.opChatPrompt(sessionId, safeArgs)
      case 'ui.context': { this.setUiContext(sessionId, safeArgs.context); return { ok: true } }
      case 'automation.run': return this.opAutomationRun(sessionId, safeArgs)
      default:
        throw new StudioError(`Unknown Data Studio operation: ${operation}`, { kind: 'not_found' })
    }
  }

  async opAutomationRun(sessionId, args = {}) {
    // Implemented in automation-runner.js; kept lazy so an unused automation
    // engine cannot break the basic Data Studio page.
    const mod = await import('./automation-runner.js')
    return mod.runAutomation(this, sessionId, args.automationId, { demo: args.demo === true })
  }
}

export { studioErrorPayload }
