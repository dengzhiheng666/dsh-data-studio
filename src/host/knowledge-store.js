/**
 * Workspace-scoped knowledge store backed by SQLite (node:sqlite).
 *
 * Real workspaces use `.kungfu-studio/knowledge.sqlite`; the built-in demo is a
 * separate in-memory SQLite database seeded from assets, so demo edits never
 * touch real knowledge or data sources. All lifecycle is owned by the plugin
 * Host service and disposed with it.
 */

import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { StudioError } from '../engine/errors.js'
import { chunkKnowledgeText, extractKnowledgeSource, knowledgeQueryTerms, rankKnowledgeChunks } from '../engine/knowledge.js'

const DEMO_KNOWLEDGE_DIR = path.resolve(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), '../../assets/demo/knowledge')

function nowIso() { return new Date().toISOString() }

function normalizeTags(tags) {
  const raw = Array.isArray(tags) ? tags : String(tags || '').split(/[,，;；]/g)
  return [...new Set(raw.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 24))].map((tag) => tag.slice(0, 60))
}

function safeJson(value, fallback) {
  try { return JSON.parse(value) } catch { return fallback }
}

function documentSummary(row) {
  return {
    id: row.id,
    title: row.title,
    sourceType: row.source_type,
    source: row.source,
    collection: row.collection,
    tags: safeJson(row.tags, []),
    charCount: row.char_count,
    chunkCount: row.chunk_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    metadata: safeJson(row.metadata, {}),
  }
}

export class KnowledgeStore {
  constructor({ filePath = ':memory:', demo = false, lang = 'zh' } = {}) {
    this.demo = demo
    this.lang = lang
    this.filePath = filePath
    this.db = new DatabaseSync(filePath)
    try {
      if (filePath !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL')
      this.db.exec('PRAGMA foreign_keys = ON')
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS knowledge_documents (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          source_type TEXT NOT NULL DEFAULT 'text',
          source TEXT NOT NULL DEFAULT '',
          collection TEXT NOT NULL DEFAULT '默认知识库',
          tags TEXT NOT NULL DEFAULT '[]',
          content TEXT NOT NULL,
          char_count INTEGER NOT NULL DEFAULT 0,
          chunk_count INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          metadata TEXT NOT NULL DEFAULT '{}'
        );
        CREATE TABLE IF NOT EXISTS knowledge_chunks (
          id TEXT PRIMARY KEY,
          document_id TEXT NOT NULL,
          chunk_index INTEGER NOT NULL,
          heading TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL,
          char_count INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY(document_id) REFERENCES knowledge_documents(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_document ON knowledge_chunks(document_id);
      `)
    } catch (error) {
      try { this.db.close() } catch { /* ignore */ }
      throw error
    }
    if (demo) this.seedDemo(lang)
  }

  dispose() {
    try { this.db.close() } catch { /* already closed */ }
  }

  seedDemo(lang) {
    const chosen = lang === 'en' ? 'en' : 'zh'
    const file = path.join(DEMO_KNOWLEDGE_DIR, `${chosen}.json`)
    if (!fs.existsSync(file)) return
    const payload = JSON.parse(fs.readFileSync(file, 'utf8'))
    const docs = Array.isArray(payload?.documents) ? payload.documents : []
    for (const doc of docs) {
      this.addDocument({
        id: doc.id, title: doc.title, content: doc.content,
        sourceType: 'demo', source: doc.source || 'Data Studio 演示知识库',
        collection: doc.collection || payload.name || '保险经营知识 · 演示',
        tags: doc.tags, metadata: { ...(doc.metadata || {}), demo: true, lang: chosen, version: payload.version || '1.0' },
        createdAt: doc.createdAt || '2025-01-01T00:00:00.000Z', updatedAt: doc.updatedAt || '2025-01-01T00:00:00.000Z',
      }, { skipExisting: true })
    }
  }

  addDocument(input, options = {}) {
    const title = String(input.title || '').trim().slice(0, 200) || '未命名知识'
    const content = String(input.content || '').trim()
    if (!content) throw new StudioError('Knowledge content is empty.', { kind: 'validation' })
    const chunks = chunkKnowledgeText(content, { maxChars: 900, overlap: 120, defaultHeading: title })
    if (!chunks.length) throw new StudioError('Could not split this document into readable knowledge chunks.', { kind: 'validation' })
    const id = String(input.id || `kdoc_${randomUUID().slice(0, 12)}`)
    if (this.db.prepare('SELECT id FROM knowledge_documents WHERE id = ?').get(id)) {
      if (options.skipExisting) return null
      throw new StudioError('A knowledge document with this id already exists.', { kind: 'validation' })
    }
    const tags = normalizeTags(input.tags)
    const collection = String(input.collection || '默认知识库').trim().slice(0, 80) || '默认知识库'
    const createdAt = input.createdAt || nowIso()
    const updatedAt = input.updatedAt || nowIso()
    const sourceType = String(input.sourceType || 'text').slice(0, 30)
    const source = String(input.source || '').slice(0, 2000)
    const metadata = input.metadata && typeof input.metadata === 'object' ? input.metadata : {}
    let charCount = content.length
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare(`INSERT INTO knowledge_documents
        (id, title, source_type, source, collection, tags, content, char_count, chunk_count, created_at, updated_at, metadata)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, title, sourceType, source, collection, JSON.stringify(tags), content, charCount, chunks.length, createdAt, updatedAt, JSON.stringify(metadata),
      )
      const insertChunk = this.db.prepare('INSERT INTO knowledge_chunks (id, document_id, chunk_index, heading, content, char_count) VALUES (?, ?, ?, ?, ?, ?)')
      for (const chunk of chunks) insertChunk.run(`${id}:${chunk.chunkIndex}`, id, chunk.chunkIndex, chunk.heading || '', chunk.content, chunk.charCount)
      this.db.exec('COMMIT')
    } catch (error) {
      try { this.db.exec('ROLLBACK') } catch { /* ignore */ }
      throw error
    }
    return this.getDocument(id)
  }

  list() {
    const rows = this.db.prepare(`SELECT id, title, source_type, source, collection, tags, char_count, chunk_count, created_at, updated_at, metadata
      FROM knowledge_documents ORDER BY updated_at DESC, title ASC`).all()
    const documents = rows.map(documentSummary)
    const collectionMap = new Map()
    for (const doc of documents) collectionMap.set(doc.collection, (collectionMap.get(doc.collection) || 0) + 1)
    return {
      documents,
      totalDocuments: documents.length,
      totalChunks: documents.reduce((sum, doc) => sum + (doc.chunkCount || 0), 0),
      collections: [...collectionMap.entries()].map(([name, count]) => ({ name, count })),
      demo: this.demo,
      engine: 'SQLite',
      lang: this.lang,
    }
  }

  getDocument(documentId) {
    const row = this.db.prepare(`SELECT id, title, source_type, source, collection, tags, content, char_count, chunk_count, created_at, updated_at, metadata
      FROM knowledge_documents WHERE id = ?`).get(String(documentId || ''))
    if (!row) throw new StudioError('Knowledge document not found.', { kind: 'not_found' })
    const chunks = this.db.prepare('SELECT id AS chunkId, chunk_index AS chunkIndex, heading, content, char_count AS charCount FROM knowledge_chunks WHERE document_id = ? ORDER BY chunk_index').all(row.id)
    return { ...documentSummary(row), content: row.content, chunks }
  }

  getChunk(chunkId) {
    const row = this.db.prepare(`SELECT c.id AS chunkId, c.chunk_index AS chunkIndex, c.heading, c.content, c.char_count AS charCount,
      d.id AS documentId, d.title, d.source_type AS sourceType, d.source, d.collection, d.tags
      FROM knowledge_chunks c JOIN knowledge_documents d ON d.id = c.document_id WHERE c.id = ?`).get(String(chunkId || ''))
    if (!row) throw new StudioError('Knowledge chunk not found.', { kind: 'not_found' })
    return { ...row, tags: safeJson(row.tags, []) }
  }

  deleteDocument(documentId) {
    const result = this.db.prepare('DELETE FROM knowledge_documents WHERE id = ?').run(String(documentId || ''))
    if (!Number(result.changes)) throw new StudioError('Knowledge document not found.', { kind: 'not_found' })
    return { deleted: true, id: documentId }
  }

  search(query, options = {}) {
    const text = String(query || '').trim()
    const limit = Math.max(1, Math.min(20, Number(options.limit) || 5))
    if (!text) return { query: '', results: [], totalChunks: this.list().totalChunks, terms: [], elapsedMs: 0 }
    const started = Date.now()
    let rows = this.db.prepare(`SELECT c.id AS chunkId, c.document_id AS documentId, c.chunk_index AS chunkIndex, c.heading, c.content,
      d.title, d.source_type AS sourceType, d.source, d.collection, d.tags
      FROM knowledge_chunks c JOIN knowledge_documents d ON d.id = c.document_id`).all()
    if (options.collection) rows = rows.filter((row) => row.collection === options.collection)
    const wantedTags = normalizeTags(options.tags)
    if (wantedTags.length) rows = rows.filter((row) => wantedTags.every((tag) => safeJson(row.tags, []).includes(tag)))
    const chunks = rows.map((row) => ({ ...row, tags: safeJson(row.tags, []) }))
    const results = rankKnowledgeChunks(chunks, text, { limit })
    return {
      query: text,
      results,
      totalChunks: chunks.length,
      terms: knowledgeQueryTerms(text).map((entry) => entry.term),
      elapsedMs: Date.now() - started,
      retrieval: 'lexical-hybrid',
    }
  }

  async ingest(input = {}, options = {}) {
    const extracted = await extractKnowledgeSource(input, options)
    const saved = this.addDocument({
      title: String(input.title || '').trim() || extracted.title,
      content: extracted.text,
      sourceType: extracted.sourceType,
      source: extracted.sourceType === 'file'
        ? (extracted.metadata?.filename || String(input.path || ''))
        : extracted.source,
      collection: input.collection,
      tags: input.tags,
      metadata: { ...extracted.metadata, originalSource: extracted.sourceType === 'file' ? String(input.path || '') : undefined },
    })
    return saved
  }
}

export default KnowledgeStore
