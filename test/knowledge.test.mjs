import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  assertSafeHttpUrl, chunkKnowledgeText, extractKnowledgeSource, knowledgeQueryTerms, knowledgeSnippet, rankKnowledgeChunks,
} from '../src/engine/knowledge.js'
import { KnowledgeStore } from '../src/host/knowledge-store.js'
import { registerStudioTools } from '../src/host/tools.js'
import { StudioService } from '../src/host/studio-service.js'

const pluginRoot = path.resolve(import.meta.dirname, '..')
const fixture = (name) => path.join(pluginRoot, 'test', 'fixtures', name)

test('knowledge query terms are CJK bigram aware and drop stop words', () => {
  const terms = knowledgeQueryTerms('赔付率口径 the 健康险').map((entry) => entry.term)
  assert.ok(terms.includes('赔付'))
  assert.ok(terms.includes('口径'))
  assert.ok(terms.includes('健康'))
  assert.ok(!terms.includes('the'))
  assert.ok(!terms.includes('的'))
})

test('chunker keeps Markdown heading context and bounded overlapping chunks', () => {
  const text = ['# 演示制度', '', '总则：这是第一段。'.repeat(8), '', '## 理赔回访', '', '每次回访必须记录结论。'.repeat(14), '', '## 数据隐私', '', '不得保存客户姓名和电话。'].join('\n')
  const chunks = chunkKnowledgeText(text, { maxChars: 260, overlap: 40, defaultHeading: '演示制度' })
  assert.ok(chunks.length >= 3)
  assert.ok(chunks.every((chunk) => chunk.content.length <= 300 && chunk.content.trim()))
  assert.ok(chunks.some((chunk) => chunk.heading === '理赔回访' && chunk.content.includes('回访')))
  assert.ok(chunks.some((chunk) => chunk.heading === '数据隐私' && chunk.content.includes('客户姓名')))
  assert.deepEqual(chunks.map((chunk) => chunk.chunkIndex), chunks.map((_, index) => index))
})

test('knowledge snippets centre on a matching query term', () => {
  const content = '前面是不相关的说明。'.repeat(20) + '健康险赔付率异常时应按产品线和区域复盘。' + '结尾补充。'.repeat(20)
  const snippet = knowledgeSnippet(content, '健康险赔付率', 90)
  assert.ok(snippet.includes('健康险赔付率'))
  assert.ok(snippet.startsWith('…'))
  assert.ok(snippet.length <= 92)
})

test('pasted text ingestion detects a Markdown title and normalizes whitespace', async () => {
  const result = await extractKnowledgeSource({ sourceType: 'text', content: '  # 核保规则\n\n\n\n  第一条  内容。\r\n' })
  assert.equal(result.title, '核保规则')
  assert.equal(result.sourceType, 'text')
  assert.ok(result.text.includes('第一条'))
  assert.ok(result.text.includes('内容'))
  assert.ok(!result.text.includes('\r'))
  await assert.rejects(extractKnowledgeSource({ sourceType: 'text', content: '   ' }), /No readable text/)
})

test('HTML web ingestion keeps article content and drops navigation/scripts', async () => {
  const html = `<!doctype html><html><head><title>内部赔付率指引</title></head><body>
    <nav>网站导航 不应进入</nav><article><h1>赔付率复盘</h1><p>按产品线和区域检查赔付率。</p><p>如果赔付率持续升高，应按月度追踪。</p><script>window.evil = "no"</script></article><footer>页脚不应进入</footer></body></html>`
  const fetchImpl = async () => new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
  const result = await extractKnowledgeSource({ sourceType: 'url', url: 'https://93.184.216.34/guide' }, { fetchImpl })
  assert.equal(result.title, '内部赔付率指引')
  assert.ok(result.text.includes('按产品线和区域检查赔付率'))
  assert.ok(!result.text.includes('网站导航'))
  assert.ok(!result.text.includes('window.evil'))
  assert.equal(result.metadata.finalUrl, 'https://93.184.216.34/guide')
})

test('web ingestion refuses localhost, private IPs and non-http schemes', async () => {
  for (const url of ['http://localhost:3000/a', 'http://127.0.0.1/a', 'http://10.1.2.3/a', 'http://169.254.169.254/latest/meta-data', 'http://192.168.1.4/a', 'file:///C:/Windows/win.ini']) {
    await assert.rejects(assertSafeHttpUrl(url), /not allowed|Only http|valid http/i, url)
  }
})

test('real PDF and DOCX files are extracted to readable text', async () => {
  const pdf = await extractKnowledgeSource({ sourceType: 'file', path: fixture('knowledge-sample.pdf') })
  assert.ok(pdf.text.includes('Knowledge ingestion verification'))
  assert.ok(pdf.text.includes('High severity claims escalate within 48 hours'))
  assert.ok(!pdf.text.includes('-- 1 of 1 --'))
  assert.equal(pdf.metadata.pages, 1)
  const docx = await extractKnowledgeSource({ sourceType: 'file', path: fixture('knowledge-sample.docx') })
  assert.ok(docx.text.includes('Underwriting teams should review high-severity health claims monthly'))
  assert.ok(docx.text.includes('Claims triage'))
  assert.equal(docx.title, 'knowledge-sample')
})

test('KnowledgeStore ranks relevant chunks and persists across reopen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kds-knowledge-'))
  const filePath = path.join(dir, 'knowledge.sqlite')
  let store = new KnowledgeStore({ filePath })
  try {
    const added = store.addDocument({
      title: '健康险赔付率复盘手册',
      content: '# 健康险复盘\n\n健康险赔付率显著高于组合时，需要优先复盘核保和理赔。\n\n## 续保管理\n\n续保率下降时，应分级联系到期客户并记录服务反馈。',
      tags: ['健康险', '赔付率', '续保率'],
    })
    assert.equal(added.chunkCount, 2)
    assert.equal(store.list().totalDocuments, 1)
    const health = store.search('健康险 赔付率', { limit: 3 })
    assert.ok(health.results.length >= 1)
    assert.equal(health.results[0].title, '健康险赔付率复盘手册')
    assert.ok(health.results[0].content.includes('赔付率'))
    assert.ok(health.results[0].snippet.includes('赔付率'))
    assert.ok(health.results[0].score > 0)
    assert.equal(health.totalChunks, 2)
    assert.equal(store.search('续保', { tags: ['健康险'] }).results.length >= 1, true)
    assert.equal(store.search('续保', { tags: ['不存在的标签'] }).results.length, 0)
    assert.equal(store.search('xyzzy-unrelated-token').results.length, 0)
    store.dispose()
    store = new KnowledgeStore({ filePath })
    assert.equal(store.list().totalDocuments, 1)
    assert.equal(store.search('续保率').results[0].title, '健康险赔付率复盘手册')
    assert.equal(store.deleteDocument(added.id).deleted, true)
    assert.equal(store.list().totalDocuments, 0)
    assert.throws(() => store.getDocument(added.id), /not found/i)
  } finally {
    store.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('KnowledgeStore ingests files and supports chunk lookup', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kds-knowledge-file-'))
  const store = new KnowledgeStore({ filePath: path.join(dir, 'knowledge.sqlite') })
  try {
    const doc = await store.ingest({ sourceType: 'file', path: fixture('knowledge-sample.pdf'), title: 'PDF 测试', tags: ['健康险', '理赔'] })
    assert.equal(doc.title, 'PDF 测试')
    assert.equal(doc.sourceType, 'file')
    assert.equal(doc.metadata.filename, 'knowledge-sample.pdf')
    assert.ok(doc.chunkCount >= 1)
    const hit = store.search('claims escalate').results[0]
    assert.equal(hit.documentId, doc.id)
    const chunk = store.getChunk(hit.chunkId)
    assert.equal(chunk.title, 'PDF 测试')
    assert.deepEqual(chunk.tags, ['健康险', '理赔'])
    assert.ok(chunk.content.includes('claims'))
  } finally {
    store.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('demo knowledge has 8 insurance documents and the baseline report citations resolve', () => {
  for (const lang of ['zh', 'en']) {
    const store = new KnowledgeStore({ demo: true, lang })
    try {
      const list = store.list()
      assert.equal(list.demo, true)
      assert.equal(list.totalDocuments, 8)
      assert.ok(list.totalChunks >= 24)
      const top = store.search(lang === 'zh' ? '赔付率口径' : 'loss ratio definition', { limit: 3 }).results[0]
      assert.equal(top.documentId, 'demo-kdoc-metrics')
      const state = JSON.parse(fs.readFileSync(path.join(pluginRoot, 'assets', 'demo', lang, 'state.json'), 'utf8'))
      const analysis = state.analyses[0]
      const citations = analysis.citations
      assert.equal(analysis.reportTheme, 'ivory')
      assert.equal(analysis.queryId, 'demo-q0')
      assert.equal(analysis.sections.length, 6)
      assert.equal(analysis.attachments.length, 3)
      assert.ok(analysis.sections.every((section) => section.title?.trim() && section.content?.trim().length > 100))
      assert.equal(citations.length, 23)
      assert.equal(new Set(citations.map((citation) => citation.chunkId)).size, 23)
      assert.deepEqual(citations.map((citation) => citation.number), Array.from({ length: 23 }, (_, index) => index + 1))
      assert.deepEqual(citations.slice(0, 5).map((citation) => citation.id), ['demo-cite-1', 'demo-cite-2', 'demo-cite-3', 'demo-cite-4', 'demo-cite-5'])
      const markers = new Set(analysis.sections.flatMap((section) => [...section.content.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1]))))
      const knownNumbers = new Set(citations.map((citation) => citation.number))
      for (const marker of markers) assert.ok(knownNumbers.has(marker), `unknown citation marker [${marker}]`)
      for (const citation of citations) {
        assert.ok(markers.has(citation.number), `citation [${citation.number}] is used in the report`)
        const chunk = store.getChunk(citation.chunkId)
        assert.ok(chunk)
        assert.equal(chunk.title, citation.title)
        assert.ok(citation.snippet.length > 20)
      }
      assert.ok(markers.size === 23)
    } finally { store.dispose() }
  }
})

test('rankKnowledgeChunks is deterministic and respects limit', () => {
  const chunks = Array.from({ length: 8 }, (_, index) => ({
    chunkId: `c${index}`, documentId: 'd', title: '经营手册', sourceType: 'demo', source: 'demo', heading: '续保管理', collection: '手册',
    tags: index % 2 ? ['续保率'] : ['赔付率'], content: index % 2 ? '为降低续保率波动，应提前联系客户。' : '赔付率上升时先做产品线拆分。',
  }))
  const a = rankKnowledgeChunks(chunks, '续保率 客户', { limit: 3 })
  const b = rankKnowledgeChunks(chunks, '续保率 客户', { limit: 3 })
  assert.equal(a.length, 3)
  assert.deepEqual(a.map((hit) => hit.chunkId), b.map((hit) => hit.chunkId))
  assert.ok(a.every((hit) => hit.content.includes('续保')))
})

test('function-calling tools are registered within the plugin context and forward to the knowledge service', async () => {
  const tools = new Map()
  const calls = []
  const ctx = {
    effect(effect) { effect(); return () => {} },
    tools: { register(tool) { tools.set(tool.name, tool); return () => {} } },
  }
  const service = {
    async opKnowledgeList(sessionId, args) { calls.push(['list', sessionId, args]); return { documents: [] } },
    async opKnowledgeSearch(sessionId, args) { calls.push(['search', sessionId, args]); return { results: [{ chunkId: 'demo-kdoc-metrics:0' }] } },
    async opKnowledgeGet(sessionId, args) { calls.push(['get', sessionId, args]); return { chunkId: 'demo-kdoc-metrics:0' } },
    async opKnowledgeAdd(sessionId, args) { calls.push(['add', sessionId, args]); return { document: { id: 'new' } } },
    async opKnowledgeDelete(sessionId, args) { calls.push(['delete', sessionId, args]); return { deleted: true } },
  }
  registerStudioTools(ctx, service)
  for (const name of ['data_studio_knowledge_list', 'data_studio_knowledge_search', 'data_studio_knowledge_get', 'data_studio_knowledge_add', 'data_studio_knowledge_delete']) assert.ok(tools.has(name), name)
  const exec = { agent: { id: 'knowledge-test-session' } }
  await tools.get('data_studio_knowledge_list').execute({}, exec)
  await tools.get('data_studio_knowledge_search').execute({ query: '赔付率口径', limit: 3, tags: ['指标口径'] }, exec)
  await tools.get('data_studio_knowledge_get').execute({ chunkId: 'demo-kdoc-metrics:0' }, exec)
  await tools.get('data_studio_knowledge_add').execute({ title: '测试', content: '内容' }, exec)
  await tools.get('data_studio_knowledge_delete').execute({ documentId: 'x' }, exec)
  assert.deepEqual(calls.map((call) => call[0]), ['list', 'search', 'get', 'add', 'delete'])
  assert.ok(calls.every((call) => call[1] === 'knowledge-test-session'))
  assert.deepEqual(calls[1][2], { query: '赔付率口径', limit: 3, collection: undefined, tags: ['指标口径'] })
  await assert.rejects(tools.get('data_studio_knowledge_search').execute({ query: 'x' }, {}), /active conversation/)
})

test('Host knowledge RPCs persist per workspace, enforce path/URL guards and isolate demo knowledge', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kds-knowledge-service-'))
  const sessionId = 'knowledge-service-test'
  const ctx = {
    sessions: { get: (id) => id === sessionId ? { header: { cwd: root } } : undefined },
    workingDirectory: { get: () => root },
    sessionController: { prompt: async () => ({ accepted: true }) },
    logger: { warn: () => {} },
  }
  const service = new StudioService(ctx, {})
  try {
    const empty = await service.invoke(sessionId, 'knowledge.list', {})
    assert.equal(empty.totalDocuments, 0)
    const added = await service.invoke(sessionId, 'knowledge.add', {
      title: '续保操作指引', tags: ['续保率'], content: '# 续保\n\n续保率下降时先核对统计期间，再按渠道回访客户并记录服务反馈。',
    })
    assert.equal(added.ok, true)
    assert.ok(fs.existsSync(path.join(root, '.kungfu-studio', 'knowledge.sqlite')))
    const hit = await service.invoke(sessionId, 'knowledge.search', { query: '续保率 回访', limit: 3 })
    assert.equal(hit.results[0].title, '续保操作指引')
    assert.equal((await service.invoke(sessionId, 'knowledge.get', { chunkId: hit.results[0].chunkId })).title, '续保操作指引')

    fs.writeFileSync(path.join(root, 'guide.md'), '# 渠道费用手册\n\n数字渠道费用较低，但需关注客户服务质量与投诉。')
    const fileDoc = await service.invoke(sessionId, 'knowledge.add', { path: 'guide.md' })
    assert.equal(fileDoc.document.sourceType, 'file')
    assert.equal(fileDoc.document.title, '渠道费用手册')
    assert.equal((await service.invoke(sessionId, 'knowledge.list', {})).totalDocuments, 2)
    await assert.rejects(service.invoke(sessionId, 'knowledge.add', { path: '../outside.md' }), /inside this conversation workspace/)
    await assert.rejects(service.invoke(sessionId, 'knowledge.add', { url: 'http://127.0.0.1/private' }), /not allowed|Private/)

    await service.enterDemo(sessionId, 'zh')
    const demoList = await service.invoke(sessionId, 'knowledge.list', {})
    assert.equal(demoList.demo, true)
    assert.equal(demoList.totalDocuments, 8)
    await service.invoke(sessionId, 'knowledge.add', { title: '演示临时知识', content: '仅存入演示内存知识库。' })
    assert.equal((await service.invoke(sessionId, 'knowledge.list', {})).totalDocuments, 9)
    await service.exitDemo(sessionId)
    assert.equal((await service.invoke(sessionId, 'knowledge.list', {})).totalDocuments, 2)

    assert.equal((await service.invoke(sessionId, 'knowledge.delete', { documentId: added.document.id })).deleted, true)
    assert.equal((await service.invoke(sessionId, 'knowledge.list', {})).totalDocuments, 1)
  } finally {
    service.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  }
})
