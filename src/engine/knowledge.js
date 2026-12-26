/**
 * Knowledge-base ingestion and lexical retrieval primitives.
 *
 * Sources: pasted Markdown/text, local TXT/MD/HTML/PDF/DOCX files and public
 * http(s) web pages. Retrieval is local and deterministic (no model/API key):
 * BM25-style term scoring over CJK bigrams and Latin word tokens, with title /
 * heading / tag boosts and an exact-phrase bonus. Agents call these functions
 * through the `data_studio_knowledge_*` tools; nothing here is global.
 */

import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import dns from 'node:dns/promises'
import { StudioError } from './errors.js'

export const MAX_KNOWLEDGE_TEXT = 2_000_000
export const MAX_WEB_BYTES = 5 * 1024 * 1024
const MAX_URL_REDIRECTS = 3
const TEXT_EXTS = new Set(['.md', '.markdown', '.txt', '.text', '.csv', '.tsv', '.json', '.html', '.htm'])
const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u
const LATIN_WORD_RE = /[a-z0-9][a-z0-9_.%-]*/gi
const CJK_RUN_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/gu
const STOP_WORDS = new Set([
  'the', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'is', 'are', 'was', 'were', 'be', 'been', 'a', 'an', 'it', 'this', 'that', 'with', 'as', 'by', 'from', 'at', 'how', 'what', 'why',
  '的', '了', '和', '与', '及', '在', '是', '为', '对', '中', '把', '被', '就', '都', '而', '并', '等', '这', '那', '一个', '如何', '怎么', '什么', '以及', '关于', '是否', '哪些',
])

export function normalizeKnowledgeText(value) {
  return String(value ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .split('\n').map((line) => line.replace(/[ \t]+$/g, '')).join('\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
    .slice(0, MAX_KNOWLEDGE_TEXT)
}

function titleFromText(text, fallback) {
  const match = /^#{1,3}\s+(.+)$/m.exec(String(text || ''))
  if (match && match[1].trim()) return match[1].trim().slice(0, 120)
  const firstLine = String(text || '').trim().split('\n')[0]?.trim()
  return (firstLine && firstLine.length <= 80 ? firstLine : fallback).slice(0, 120)
}

function cleanTextOrThrow(text, sourceLabel) {
  const cleaned = normalizeKnowledgeText(text)
  if (!cleaned) throw new StudioError(`No readable text was found in ${sourceLabel}.`, { kind: 'validation' })
  return cleaned
}

function isPrivateIPv4(address) {
  const parts = address.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const [a, b] = parts
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0)
    || (a === 198 && (b === 18 || b === 19 || b === 51))
    || (a === 203 && b === 0)
    || a === 255
}

function isPrivateIPv6(address) {
  const value = String(address).toLowerCase().split('%')[0]
  if (value === '::' || value === '::1') return true
  if (/^(fc|fd|fe8|fe9|fea|feb|ff)/.test(value)) return true
  if (value.startsWith('2001:db8:')) return true
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(value)
  if (mapped) return isPrivateIPv4(mapped[1])
  if (value.startsWith('::ffff:')) return true
  return false
}

/** Refuse loopback/private/link-local destinations before any server-side fetch (SSRF guard). */
export async function assertSafeHttpUrl(rawUrl) {
  let parsed
  try { parsed = new URL(String(rawUrl || '').trim()) } catch { throw new StudioError('Enter a valid http(s) web URL.', { kind: 'validation' }) }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new StudioError('Only http(s) web URLs are supported.', { kind: 'validation' })
  if (parsed.username || parsed.password) throw new StudioError('URLs with embedded credentials are not allowed.', { kind: 'validation' })
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new StudioError('Localhost and private network URLs are not allowed for knowledge ingestion.', { kind: 'validation' })
  }
  const literalFamily = net.isIP(hostname)
  if (literalFamily) {
    if ((literalFamily === 4 && isPrivateIPv4(hostname)) || (literalFamily === 6 && isPrivateIPv6(hostname))) {
      throw new StudioError('Private or reserved network addresses are not allowed for web knowledge sources.', { kind: 'validation' })
    }
    return parsed
  }
  let addresses
  try { addresses = await dns.lookup(hostname, { all: true, verbatim: true }) } catch { throw new StudioError(`Could not resolve the web host: ${hostname}`, { kind: 'connection' }) }
  if (!addresses.length) throw new StudioError(`Could not resolve the web host: ${hostname}`, { kind: 'connection' })
  for (const entry of addresses) {
    const address = String(entry.address || '')
    if ((entry.family === 4 || net.isIP(address) === 4) && isPrivateIPv4(address)) throw new StudioError('Private or reserved network addresses are not allowed for web knowledge sources.', { kind: 'validation' })
    if ((entry.family === 6 || net.isIP(address) === 6) && isPrivateIPv6(address)) throw new StudioError('Private or reserved network addresses are not allowed for web knowledge sources.', { kind: 'validation' })
  }
  return parsed
}

async function readResponseLimited(response, limit) {
  const reader = response.body?.getReader?.()
  if (!reader) return Buffer.from(await response.arrayBuffer())
  const chunks = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > limit) {
      try { await reader.cancel() } catch { /* ignore */ }
      throw new StudioError(`Web content is larger than the ${Math.round(limit / 1024 / 1024)} MB ingestion limit.`, { kind: 'validation' })
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks, total)
}

async function extractHtmlText(html, fallbackTitle = '') {
  const { load } = await import('cheerio')
  const $ = load(String(html || ''))
  const metaTitle = $('meta[property="og:title"]').attr('content') || $('title').first().text()
  $('script,style,noscript,nav,footer,header,aside,form,svg,canvas,iframe,template').remove()
  const scope = $('article').first().length ? $('article').first() : ($('main').first().length ? $('main').first() : $('body'))
  const pieces = []
  scope.find('h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,tr').each((_index, element) => {
    const node = $(element)
    if (node.parents('li,p,pre,blockquote,tr').length) return
    const tag = String(element.tagName || '').toLowerCase()
    let text
    if (tag === 'tr') {
      const cells = node.find('th,td').map((_i, cell) => $(cell).text().replace(/\s+/g, ' ').trim()).get().filter(Boolean)
      text = cells.length ? cells.join(' | ') : ''
    } else {
      text = node.text().replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim()
    }
    if (!text) return
    if (/^h[1-6]$/.test(tag)) pieces.push('#'.repeat(Number(tag[1])) + ' ' + text)
    else if (tag === 'li') pieces.push('- ' + text)
    else if (tag === 'tr') pieces.push(text)
    else pieces.push(text)
  })
  let text = normalizeKnowledgeText(pieces.join('\n\n'))
  if (text.length < 80) text = normalizeKnowledgeText(scope.text() || $('body').text())
  return { text, title: normalizeKnowledgeText(metaTitle).slice(0, 120) || fallbackTitle }
}

async function extractPdfText(buffer) {
  const { PDFParse } = await import('pdf-parse')
  const parser = new PDFParse({ data: buffer })
  try {
    const result = await parser.getText()
    const text = normalizeKnowledgeText(result?.text || '').replace(/^-- \d+ of \d+ --\s*$/gm, '').trim()
    return { text, pages: result?.total ?? result?.pages?.length ?? null }
  } finally {
    try { await parser.destroy() } catch { /* ignore */ }
  }
}

async function extractDocxText(buffer) {
  const imported = await import('mammoth')
  const mammoth = imported.default ?? imported
  const result = await mammoth.extractRawText({ buffer })
  return { text: normalizeKnowledgeText(result?.value || '') }
}

async function extractWebSource(rawUrl, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch
  if (typeof fetchImpl !== 'function') throw new StudioError('This Host runtime does not provide web fetch support.', { kind: 'config' })
  let current = String(rawUrl || '').trim()
  for (let redirect = 0; redirect <= MAX_URL_REDIRECTS; redirect += 1) {
    const parsed = await assertSafeHttpUrl(current)
    let response
    try {
      response = await fetchImpl(parsed.href, {
        redirect: 'manual', signal: AbortSignal.timeout(15000),
        headers: { 'user-agent': 'dsh-data-studio-knowledge/1.0', accept: 'text/html,text/plain,text/markdown,application/pdf;q=0.8,*/*;q=0.1' },
      })
    } catch (error) {
      throw new StudioError(`Could not fetch the web page: ${error?.message ?? error}`, { kind: 'connection' })
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location) throw new StudioError('The web page returned a redirect without a location.', { kind: 'connection' })
      if (redirect === MAX_URL_REDIRECTS) throw new StudioError('The web page redirected too many times.', { kind: 'connection' })
      current = new URL(location, parsed).href
      continue
    }
    if (!response.ok) throw new StudioError(`Could not fetch the web page (HTTP ${response.status}).`, { kind: 'connection' })
    const contentType = String(response.headers.get('content-type') || '').toLowerCase()
    const buffer = await readResponseLimited(response, MAX_WEB_BYTES)
    if (contentType.includes('application/pdf')) {
      const parsedPdf = await extractPdfText(buffer)
      return { title: parsed.title || parsedPdf.title || '', sourceType: 'url', source: parsed.href, text: cleanTextOrThrow(parsedPdf.text, parsed.href), metadata: { contentType, finalUrl: parsed.href, pages: parsedPdf.pages } }
    }
    const decoded = buffer.toString('utf8')
    if (contentType.includes('text/html') || contentType.includes('application/xhtml') || /<html[\s>]/i.test(decoded)) {
      const extracted = await extractHtmlText(decoded)
      return { title: extracted.title || parsed.hostname, sourceType: 'url', source: parsed.href, text: cleanTextOrThrow(extracted.text, parsed.href), metadata: { contentType, finalUrl: parsed.href } }
    }
    if (contentType.startsWith('text/') || contentType.includes('json') || !contentType) {
      return { title: parsed.hostname, sourceType: 'url', source: parsed.href, text: cleanTextOrThrow(decoded, parsed.href), metadata: { contentType, finalUrl: parsed.href } }
    }
    throw new StudioError(`Unsupported web content type for knowledge ingestion: ${contentType || 'unknown'}.`, { kind: 'validation' })
  }
  throw new StudioError('Could not fetch the web page.', { kind: 'connection' })
}

/**
 * Extract readable text from a pasted text, supported local file or public URL.
 * @param {{sourceType?: string, title?: string, content?: string, path?: string, url?: string}} input
 */
export async function extractKnowledgeSource(input = {}, options = {}) {
  const sourceType = String(input.sourceType || (input.url ? 'url' : input.path ? 'file' : 'text')).toLowerCase()
  if (sourceType === 'text' || sourceType === 'markdown') {
    const text = cleanTextOrThrow(input.content ?? input.text ?? '', 'the pasted text')
    return { title: String(input.title || '').trim() || titleFromText(text, '未命名知识'), sourceType: 'text', source: 'manual', text, metadata: { charCount: text.length } }
  }
  if (sourceType === 'url' || sourceType === 'web') {
    const result = await extractWebSource(input.url, options)
    return { ...result, title: String(input.title || '').trim() || result.title || '网页知识', metadata: { ...result.metadata, charCount: result.text.length } }
  }
  if (sourceType === 'file') {
    const filePath = path.resolve(String(input.path || ''))
    let stat
    try { stat = fs.statSync(filePath) } catch { throw new StudioError(`File not found: ${filePath}`, { kind: 'not_found' }) }
    if (!stat.isFile()) throw new StudioError(`Not a file: ${filePath}`, { kind: 'not_found' })
    if (stat.size > 50 * 1024 * 1024) throw new StudioError('Knowledge files larger than 50 MB are not supported.', { kind: 'validation' })
    const ext = path.extname(filePath).toLowerCase()
    const fallbackTitle = path.basename(filePath, ext) || '未命名知识'
    if (ext === '.pdf') {
      const parsed = await extractPdfText(fs.readFileSync(filePath))
      return { title: String(input.title || '').trim() || fallbackTitle, sourceType: 'file', source: 'file', text: cleanTextOrThrow(parsed.text, path.basename(filePath)), metadata: { filename: path.basename(filePath), pages: parsed.pages, charCount: parsed.text.length } }
    }
    if (ext === '.docx') {
      const parsed = await extractDocxText(fs.readFileSync(filePath))
      return { title: String(input.title || '').trim() || fallbackTitle, sourceType: 'file', source: 'file', text: cleanTextOrThrow(parsed.text, path.basename(filePath)), metadata: { filename: path.basename(filePath), charCount: parsed.text.length } }
    }
    if (!TEXT_EXTS.has(ext)) throw new StudioError(`Unsupported knowledge file type: ${ext || 'unknown'}. Use Markdown, TXT, HTML, PDF or DOCX.`, { kind: 'validation' })
    const raw = fs.readFileSync(filePath, 'utf8')
    const text = (ext === '.html' || ext === '.htm') ? (await extractHtmlText(raw, fallbackTitle)).text : raw
    const clean = cleanTextOrThrow(text, path.basename(filePath))
    const detectedTitle = titleFromText(clean, fallbackTitle)
    return { title: String(input.title || '').trim() || detectedTitle, sourceType: 'file', source: 'file', text: clean, metadata: { filename: path.basename(filePath), extension: ext, charCount: clean.length } }
  }
  throw new StudioError(`Unknown knowledge source type: ${sourceType}`, { kind: 'validation' })
}

// ---------------------------------------------------------------------------
// Chunking
// ---------------------------------------------------------------------------

function hardSplitText(text, maxChars, overlap) {
  const pieces = []
  let start = 0
  const step = Math.max(120, maxChars - overlap)
  while (start < text.length) {
    const end = Math.min(text.length, start + maxChars)
    let cut = end
    if (end < text.length) {
      const floor = start + Math.floor(maxChars * 0.55)
      const slice = text.slice(floor, end)
      const punctuation = [...slice.matchAll(/[。！？!?；;.\n]/g)]
      if (punctuation.length) cut = floor + punctuation[punctuation.length - 1].index + 1
    }
    const piece = text.slice(start, cut).trim()
    if (piece) pieces.push(piece)
    if (cut >= text.length) break
    start = Math.max(cut - overlap, start + step)
  }
  return pieces
}

/**
 * Split Markdown/plain text into overlapping chunks, keeping heading context.
 * @returns {{chunkIndex:number, heading:string, content:string, charCount:number}[]}
 */
export function chunkKnowledgeText(text, options = {}) {
  const maxChars = Math.max(240, Math.min(4000, Number(options.maxChars) || 900))
  const overlap = Math.max(0, Math.min(maxChars / 2, Number(options.overlap) || 120))
  const normalized = normalizeKnowledgeText(text)
  if (!normalized) return []
  const rawSections = []
  let heading = options.defaultHeading || ''
  let buffer = []
  const flush = () => { const content = buffer.join('\n').trim(); if (content) rawSections.push({ heading: heading || options.defaultHeading || '', content }); buffer = [] }
  for (const line of normalized.split('\n')) {
    const headingMatch = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (headingMatch) { flush(); heading = headingMatch[2].trim(); continue }
    buffer.push(line)
  }
  flush()
  const chunks = []
  let chunkIndex = 0
  for (const section of rawSections) {
    const blocks = section.content.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean)
    let current = ''
    const pushCurrent = () => {
      const content = current.trim()
      if (!content) return
      chunks.push({ chunkIndex, heading: section.heading, content, charCount: content.length })
      chunkIndex += 1
      current = ''
    }
    for (const block of blocks) {
      if (block.length > maxChars) {
        pushCurrent()
        for (const piece of hardSplitText(block, maxChars, overlap)) {
          chunks.push({ chunkIndex, heading: section.heading, content: piece, charCount: piece.length })
          chunkIndex += 1
        }
        continue
      }
      const joined = current ? current + '\n\n' + block : block
      if (joined.length > maxChars && current) {
        const carry = overlap > 0 ? current.slice(-overlap) : ''
        pushCurrent()
        current = carry ? carry + '\n\n' + block : block
      } else {
        current = joined
      }
    }
    pushCurrent()
  }
  if (!chunks.length && normalized) {
    return hardSplitText(normalized, maxChars, overlap).map((content, index) => ({ chunkIndex: index, heading: heading || options.defaultHeading || '', content, charCount: content.length }))
  }
  return chunks
}

// ---------------------------------------------------------------------------
// Lexical retrieval
// ---------------------------------------------------------------------------

/** Extract weighted CJK n-grams and Latin word tokens from a search query. */
export function knowledgeQueryTerms(query) {
  const value = String(query ?? '').normalize('NFKC').toLowerCase()
  const weights = new Map()
  const add = (term, weight) => {
    const token = String(term || '').trim()
    if (!token || STOP_WORDS.has(token)) return
    weights.set(token, Math.max(weights.get(token) || 0, weight))
  }
  for (const word of value.match(LATIN_WORD_RE) || []) {
    if (word.length < 2 && !/^\d+$/.test(word)) continue
    if (word.length > 64) continue
    add(word, 1)
  }
  for (const run of value.match(CJK_RUN_RE) || []) {
    if (run.length === 1) add(run, 1)
    for (let i = 0; i < run.length; i += 1) {
      if (run.length > 1) add(run.slice(i, i + 2), 1)
      add(run[i], 0.22)
    }
  }
  return [...weights.entries()].map(([term, weight]) => ({ term, weight }))
}

function countOccurrences(haystack, needle) {
  if (!haystack || !needle) return 0
  let count = 0
  let from = 0
  while (from <= haystack.length - needle.length) {
    const found = haystack.indexOf(needle, from)
    if (found < 0) break
    count += 1
    from = found + Math.max(1, needle.length)
  }
  return count
}

export function knowledgeSnippet(content, query, maxChars = 260) {
  const text = String(content || '')
  const terms = knowledgeQueryTerms(query).map((entry) => entry.term).sort((a, b) => b.length - a.length)
  const lower = text.toLowerCase()
  let at = -1
  for (const term of terms) {
    if (!CJK_RE.test(term) && term.length < 2) continue
    const found = lower.indexOf(term)
    if (found >= 0) { at = found; break }
  }
  if (at < 0) at = 0
  let start = Math.max(0, at - Math.floor(maxChars * 0.28))
  let end = Math.min(text.length, start + maxChars)
  if (end - start < maxChars) start = Math.max(0, end - maxChars)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < text.length ? '…' : ''
  return prefix + text.slice(start, end).replace(/\s+/g, ' ').trim() + suffix
}

/**
 * Search a list of chunks ({chunkId, documentId, title, sourceType, source, heading, content, tags, collection}).
 * Returns ranked hits with citations-ready metadata. Deterministic; no external calls.
 */
export function rankKnowledgeChunks(chunks, query, options = {}) {
  const limit = Math.max(1, Math.min(20, Number(options.limit) || 5))
  const terms = knowledgeQueryTerms(query)
  if (!terms.length || !chunks.length) return []
  const normalizedQuery = String(query || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
  const compactQuery = normalizedQuery.replace(/\s+/g, '')
  const documents = chunks.map((chunk) => {
    const title = String(chunk.title || '').toLowerCase()
    const heading = String(chunk.heading || '').toLowerCase()
    const tags = (Array.isArray(chunk.tags) ? chunk.tags.join(' ') : String(chunk.tags || '')).toLowerCase()
    const content = String(chunk.content || '')
    const lower = content.toLowerCase()
    const haystack = `${title}\n${heading}\n${tags}\n${lower}`
    return { chunk, title, heading, tags, content, lower, haystack, length: Math.max(1, content.length) }
  })
  const averageLength = documents.reduce((sum, doc) => sum + doc.length, 0) / documents.length || 1
  const queryWeights = new Map(terms.map((entry) => [entry.term, entry.weight]))
  const totalWeight = terms.reduce((sum, entry) => sum + entry.weight, 0) || 1
  const dfMap = new Map(terms.map((entry) => [entry.term, 0]))
  for (const doc of documents) {
    for (const { term } of terms) if (doc.haystack.includes(term)) dfMap.set(term, (dfMap.get(term) || 0) + 1)
  }
  const scored = []
  for (const doc of documents) {
    let score = 0
    let matchedWeight = 0
    for (const { term, weight } of terms) {
      const contentCount = countOccurrences(doc.lower, term)
      const titleCount = countOccurrences(doc.title, term)
      const headingCount = countOccurrences(doc.heading, term)
      const tagCount = countOccurrences(doc.tags, term)
      if (!contentCount && !titleCount && !headingCount && !tagCount) continue
      matchedWeight += weight
      const weightedTf = contentCount + headingCount * 2.2 + titleCount * 3.2 + tagCount * 1.7
      const df = dfMap.get(term) || 1
      const idf = Math.log(1 + (documents.length - df + 0.5) / (df + 0.5))
      const k1 = 1.35
      const b = 0.7
      const bm25 = (weightedTf * (k1 + 1)) / (weightedTf + k1 * (1 - b + b * (doc.length / averageLength)))
      score += weight * idf * bm25
    }
    if (!score) continue
    const coverage = matchedWeight / totalWeight
    score += coverage * 0.75
    if (compactQuery.length >= 2 && (compactQuery.includes(doc.title.replace(/\s+/g, '')) && doc.title.length > 1)) score += 0.35
    if (compactQuery.length >= 2 && doc.lower.includes(compactQuery)) score += 0.7
    if (compactQuery.length >= 3 && doc.lower.includes(compactQuery)) score += 0.25
    scored.push({ doc, score: Number(score.toFixed(4)), coverage })
  }
  scored.sort((a, b) => b.score - a.score || a.doc.chunk.chunkIndex - b.doc.chunk.chunkIndex)
  return scored.slice(0, limit).map(({ doc, score }) => ({
    chunkId: doc.chunk.chunkId,
    documentId: doc.chunk.documentId,
    title: doc.chunk.title,
    sourceType: doc.chunk.sourceType,
    source: doc.chunk.source,
    collection: doc.chunk.collection,
    tags: doc.chunk.tags || [],
    heading: doc.chunk.heading || '',
    chunkIndex: doc.chunk.chunkIndex,
    snippet: knowledgeSnippet(doc.content, query),
    content: doc.content,
    score,
  }))
}

export default { extractKnowledgeSource, chunkKnowledgeText, knowledgeQueryTerms, rankKnowledgeChunks, knowledgeSnippet, assertSafeHttpUrl }
