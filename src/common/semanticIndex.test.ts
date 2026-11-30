import assert from 'node:assert/strict'
import test from 'node:test'
import { SemanticIndex, type SemanticEmbedder } from './semanticIndex.ts'
import { SEMANTIC_DIMENSIONS, SEMANTIC_MODEL_VERSION } from './semanticSearch.ts'
import type { PageIndexStore, SemanticRecord, SemanticStore } from './semanticStore.ts'
import type { QuickSearchItem } from './quickSearch.ts'
import { PAGE_INDEX_ALL_SITES, pageContentAllowed, pageIndexGrantForOrigin, pageIndexKey, type IndexedPageContent, type PageIndexConfig } from './pageIndex.ts'

const page = (id: number, title = '销售发布流水线', extra: Partial<QuickSearchItem> = {}): QuickSearchItem => ({ key: `tab:${id}`, kind: 'tab', id: String(id), title, url: `https://work.example/app?appId=${id}`, ...extra })
function vector(position = 0) { const result = new Float32Array(SEMANTIC_DIMENSIONS); result[position] = 1; return result }
class MemoryStore implements SemanticStore, PageIndexStore {
  records = new Map<string, SemanticRecord>()
  pages = new Map<string, IndexedPageContent>()
  lastUpdatedAt?: number
  async read() { return structuredClone(Array.from(this.records.values())) }
  async readLastUpdatedAt() { return this.lastUpdatedAt }
  async write(records: SemanticRecord[], removed: string[] = [], lastUpdatedAt?: number) {
    removed.forEach(key => this.records.delete(key))
    records.forEach(record => this.records.set(record.item.key, structuredClone(record)))
    if (lastUpdatedAt !== undefined) this.lastUpdatedAt = lastUpdatedAt
  }
  async clear() { this.records.clear() }
  async readPageContents() { return structuredClone(Array.from(this.pages.values())) }
  async writePageContents(pages: IndexedPageContent[], removed: string[] = []) {
    removed.forEach(key => this.pages.delete(key))
    pages.forEach(content => this.pages.set(content.key, structuredClone(content)))
  }
  async prunePageContents(grants: PageIndexConfig['grants']) {
    for (const [key, content] of this.pages) if (!pageContentAllowed(content, grants)) this.pages.delete(key)
  }
}
async function until(check: () => boolean) {
  const start = performance.now()
  while (!check()) { if (performance.now() - start > 2000) throw new Error('Timed out'); await new Promise(resolve => setTimeout(resolve, 2)) }
}
function fixture(t: any, store = new MemoryStore(), custom?: Partial<SemanticEmbedder>, pageContent = false) {
  const calls: Array<{ texts: string[]; query: boolean }> = []
  const embedder: SemanticEmbedder = {
    load: async progress => { progress(100, 100) },
    embed: async (texts, query) => { calls.push({ texts, query }); return texts.map(() => vector()) }, ...custom,
  }
  const index = new SemanticIndex(store, embedder, undefined, pageContent ? store : undefined)
  t.after(() => index.stop())
  return { index, store, calls }
}

test('content search is local, keeps environments apart, and still finds a captured page via history', async t => {
  const { index, store } = fixture(t, undefined, { embed: async (texts, query) =>
    texts.map(text => vector(query || text.startsWith('业务对象') ? 0 : 1)) }, true)
  const config = { enabled: true, revision: 1, grants: [{ origin: 'https://work.example', id: 'grant-1' }] }
  const pre = page(1, '工作台', { url: 'https://work.example/app?appId=1&envId=7' })
  const production = page(2, '工作台', { url: 'https://work.example/app?appId=1&envId=8' })
  const history = { ...pre, kind: 'history' as const, key: 'history:8', id: '8' }
  await index.configurePages(config)
  await index.sync({ items: [pre, production, history], authoritative: ['tab', 'history', 'bookmark'] })
  await until(() => index.status.phase === 'ready')
  const key = (await pageIndexKey(pre.url))!
  await index.capturePage({ key, document: '业务对象：营销中心发布流水线', sources: config.grants,
    identifiers: { appid: '1', envid: '7' }, environment: 'pre', frame: false, updatedAt: 10 }, config)
  await index.capturePage({ key: (await pageIndexKey(production.url))!, document: '业务对象：营销中心发布流水线',
    sources: config.grants, identifiers: { appid: '1', envid: '8' }, environment: 'production', frame: false, updatedAt: 10 }, config)
  await until(() => index.status.pagesIndexed === 2)
  assert.deepEqual((await index.query('营销发布预发', 'all')).map(hit => hit.item.key), [pre.key])
  assert.deepEqual((await index.query('发布 appId=1 envId=8', 'all')).map(hit => hit.item.key), [production.key])
  await index.remove({ keys: [pre.key] })
  assert.deepEqual((await index.query('营销发布预发', 'all')).map(hit => hit.item.key), [history.key])
  await index.configurePages({ ...config, enabled: false, revision: 2 })
  assert.deepEqual(await index.query('营销发布预发', 'all'), [])
  assert.equal(store.pages.size, 2, 'pause retains already authorized page data')
  await index.remove({ kind: 'history', urls: [history.url] })
  assert.equal(store.pages.has(key), false)
})

test('revoking one frame grant purges both summary and pending vector without reviving it on reauthorization', async t => {
  let release: ((vectors: Float32Array[]) => void) | undefined
  const { index, store } = fixture(t, undefined, { embed: async (texts) => {
    if (texts[0].startsWith('业务对象')) return new Promise(resolve => { release = resolve })
    return texts.map(() => vector(1))
  } }, true)
  const target = page(1, '工作台')
  const config = { enabled: true, revision: 1, grants: [
    { origin: 'https://work.example', id: 'parent' }, { origin: 'https://frame.example', id: 'first-frame' },
  ] }
  await index.configurePages(config)
  await index.sync({ items: [target], authoritative: ['tab'] })
  await until(() => index.status.phase === 'ready')
  const content = { key: (await pageIndexKey(target.url))!, document: '业务对象：实际页面摘要', sources: config.grants,
    identifiers: { appid: '1' }, frame: true, updatedAt: 10 }
  await index.capturePage(content, config)
  await until(() => !!release)
  assert.equal(index.status.pagesIndexed, 0)
  assert.notEqual(index.status.pageRevision, undefined)
  const history = { ...target, key: 'history:7', url: target.url + '&utm_source=history' }
  assert.deepEqual(await index.pageLabels([target, history]), { [target.key]: '实际页面摘要', [history.key]: '实际页面摘要' })
  assert.deepEqual(await index.pageLabels([{ ...target, url: target.url.replace('appId=1', 'appId=2') }]), {})
  await index.configurePages({ ...config, revision: 2, grants: [config.grants[0]] })
  assert.deepEqual(await index.pageLabels([target, history]), {})
  assert.equal(index.status.pageRevision, undefined)
  release!([vector()])
  await until(() => index.status.phase === 'ready')
  assert.equal(store.pages.size, 0)
  await index.configurePages({ ...config, revision: 3, grants: [config.grants[0], { ...config.grants[1], id: 'new-frame' }] })
  await index.capturePage(content, config)
  assert.equal(store.pages.size, 0)
  assert.equal(store.records.size, 1, 'revocation keeps the original metadata index')
})

test('already saved page labels are available without loading the model and disappear while paused', async t => {
  const store = new MemoryStore()
  const target = page(1, '工作台')
  const key = (await pageIndexKey(target.url))!
  const config = { enabled: true, revision: 1, grants: [{ origin: 'https://work.example', id: 'grant-1' }] }
  await store.writePageContents([{ key, document: '标题：工作台\n业务对象：发布流程\n模块：成员管理', sources: config.grants,
    identifiers: {}, frame: false, updatedAt: 10 }])
  const { index } = fixture(t, store, { load: async () => { throw new Error('Model must not load for display') } }, true)
  await index.configurePages(config)
  assert.deepEqual(await index.pageLabels([target]), { [target.key]: '发布流程 · 成员管理' })
  await index.configurePages({ ...config, enabled: false, revision: 2 })
  assert.deepEqual(await index.pageLabels([target]), {})
  assert.equal(store.pages.size, 1)
})

test('all-sites content reuses unchanged vectors and can be purged without deleting individually authorized pages', async t => {
  const { index, store, calls } = fixture(t, undefined, undefined, true)
  const exact = { origin: 'https://work.example', id: 'original-grant' }
  const global = { origin: PAGE_INDEX_ALL_SITES, id: 'all-sites-grant' }
  const config = { enabled: true, revision: 1, grants: [exact, global] }
  const individual = page(1)
  const newSite = page(2, '新站点', { url: 'https://another.example/doc' })
  await index.configurePages(config)
  await index.sync({ items: [individual, newSite], authoritative: ['tab'] })
  await until(() => index.status.phase === 'ready')
  async function summary(item: QuickSearchItem) {
    return { key: (await pageIndexKey(item.url))!, document: '本机摘要 ' + item.id, frame: false, identifiers: {},
      sources: [pageIndexGrantForOrigin(config.grants, new URL(item.url).origin)!], updatedAt: 1 }
  }
  const individuallyAuthorized = await summary(individual)
  const globallyAuthorized = await summary(newSite)
  await index.capturePage(individuallyAuthorized, config)
  await index.capturePage(globallyAuthorized, config)
  await until(() => index.status.pagesIndexed === 2)
  const before = calls.filter(call => !call.query).length
  await index.capturePage({ ...globallyAuthorized, updatedAt: 2 }, config)
  assert.equal(calls.filter(call => !call.query).length, before)
  assert.deepEqual(store.pages.get(globallyAuthorized.key)?.vector, vector())
  await index.configurePages({ ...config, revision: 2, grants: [exact] })
  assert.equal(store.pages.has(globallyAuthorized.key), false)
  assert.equal(store.pages.has(individuallyAuthorized.key), true)
})

test('index changes incrementally and cached vectors survive a fresh engine', async t => {
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  const { index, store, calls } = fixture(t)
  await index.sync({ items: [page(1)], authoritative: ['tab'] }); await until(() => index.status.phase === 'ready')
  assert.equal(calls.filter(call => !call.query).length, 1)
  assert.equal(index.status.lastUpdatedAt, 1000)
  now = 2000
  await index.sync({ items: [page(1)], authoritative: ['tab'] }); await until(() => index.status.phase === 'ready')
  assert.equal(index.status.lastUpdatedAt, 1000, 'identical snapshots must not change the update time')
  await index.sync({ items: [page(1, undefined, { lastAccessed: 100, currentWindow: true })], authoritative: ['tab'] }); await until(() => index.status.phase === 'ready')
  assert.equal(calls.filter(call => !call.query).length, 1, 'visit-only changes must not re-embed')
  assert.equal(index.status.lastUpdatedAt, 2000)
  now = 3000
  await index.sync({ items: [page(1, '回滚指南')], authoritative: ['tab'] }); await until(() => index.status.phase === 'ready')
  assert.equal(calls.filter(call => !call.query).length, 2)
  assert.equal(store.lastUpdatedAt, 3000)
  now = 4000
  const second = fixture(t, store)
  await second.index.sync({ items: [page(1, '回滚指南')], authoritative: ['tab'] }); await until(() => second.index.status.phase === 'ready')
  assert.equal(second.calls.filter(call => !call.query).length, 0, 'persisted embeddings must be reused')
  assert.equal((await second.index.query('怎么恢复版本', 'all'))[0].item.id, '1')
  assert.equal(second.index.status.lastUpdatedAt, 3000, 'a restart and search must preserve the saved update time')
})

test('a delete during inference cannot resurrect an indexed history record', async t => {
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  let release: ((value: Float32Array[]) => void) | undefined
  const { index, store } = fixture(t, undefined, { embed: async () => new Promise(resolve => { release = resolve }) })
  await index.sync({ items: [page(1, '历史页面', { kind: 'history', key: 'history:1' })], authoritative: ['history'] })
  await until(() => !!release)
  assert.equal(index.status.lastUpdatedAt, undefined, 'queued documents have no successful update yet')
  now = 2000
  await index.remove({ kind: 'history', urls: ['https://work.example/app?appId=1'] })
  assert.equal(store.lastUpdatedAt, 2000, 'deletions record the time even when no documents are left')
  now = 3000
  release!([vector()]); await until(() => index.status.phase === 'ready')
  assert.equal(index.status.indexed, 0)
  assert.equal(store.records.size, 0)
  assert.equal(index.status.lastUpdatedAt, 2000, 'discarded vectors must not advance the update time')
})

test('a title changed during inference is embedded again, never assigned the old vector', async t => {
  let release: ((value: Float32Array[]) => void) | undefined, first = true
  const { index, store } = fixture(t, undefined, { embed: async texts => {
    if (first) { first = false; return new Promise(resolve => { release = resolve }) }
    return texts.map(() => vector(1))
  } })
  await index.sync({ items: [page(1, 'Old title')], authoritative: ['tab'] }); await until(() => !!release)
  await index.sync({ items: [page(1, 'New title')], authoritative: ['tab'] })
  release!([vector(0)]); await until(() => index.status.phase === 'ready')
  assert.equal(store.records.get('tab:1')!.vector![1], 1)
  assert.match(store.records.get('tab:1')!.document, /New title/)
})

test('unavailable sources are retained on disk but excluded from semantic results', async t => {
  const { index, store } = fixture(t)
  const saved = page(2, '收藏', { key: 'bookmark:2', kind: 'bookmark' })
  await index.sync({ items: [page(1), saved], authoritative: ['tab', 'bookmark'] }); await until(() => index.status.phase === 'ready')
  await index.sync({ items: [page(1)], authoritative: ['tab'] }); await until(() => index.status.phase === 'ready')
  assert.ok(store.records.has(saved.key))
  assert.deepEqual((await index.query('销售发布', 'all')).map(hit => hit.item.kind), ['tab'])
  await index.sync({ items: [page(1)], authoritative: ['tab', 'bookmark'] }); await until(() => index.status.phase === 'ready')
  assert.equal(store.records.has(saved.key), false, 'an authoritative empty source must prune old data')
})

test('interactive queries run before the next background indexing batch', async t => {
  let release: ((value: Float32Array[]) => void) | undefined
  const calls: boolean[] = []
  const { index } = fixture(t, undefined, { embed: async (texts, query) => {
    calls.push(query)
    if (calls.length === 1) return new Promise(resolve => { release = resolve })
    return texts.map(() => vector())
  } })
  await index.sync({ items: Array.from({ length: 8 }, (_, i) => page(i)), authoritative: ['tab'] }); await until(() => !!release)
  const result = index.query('我要发版', 'all')
  await new Promise(resolve => setTimeout(resolve, 0)); release!([vector(), vector(), vector(), vector()])
  assert.ok((await result).length > 0)
  await until(() => index.status.phase === 'ready')
  assert.deepEqual(calls, [false, true, false])
})

test('model failure reports an error and leaves ordinary-search callers unblocked', async t => {
  const { index } = fixture(t, undefined, { load: async () => { throw new Error('offline') } })
  await index.sync({ items: [page(1)], authoritative: ['tab'] }); await until(() => index.status.phase === 'error')
  assert.equal(index.status.error, 'download')
  assert.equal(index.status.lastUpdatedAt, undefined)
  assert.deepEqual(await index.query('test', 'all'), [])
})

test('rebuilding invalidates vectors but retains documents, and type/ID filters apply to queries', async t => {
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  const { index, store, calls } = fixture(t)
  await index.sync({ items: [page(1), page(2)], authoritative: ['tab'] }); await until(() => index.status.phase === 'ready')
  assert.deepEqual((await index.query('appId=2', 'all')).map(hit => hit.item.id), ['2'])
  assert.deepEqual(await index.query('销售发布', 'history'), [])
  const count = calls.filter(call => !call.query).length
  now = 2000
  await index.reindex(); await until(() => index.status.phase === 'ready')
  assert.equal(calls.filter(call => !call.query).length, count + 1)
  assert.equal(store.records.get('tab:1')!.model, SEMANTIC_MODEL_VERSION)
  assert.equal(index.status.lastUpdatedAt, 2000)
})

test('query embeddings are reused in memory while updated index records are searched again', async t => {
  const { index, calls } = fixture(t)
  await index.sync({ items: [page(1)], authoritative: ['tab'] }); await until(() => index.status.phase === 'ready')
  await index.query('我要发版', 'all')
  await index.sync({ items: [page(1), page(2)], authoritative: ['tab'] }); await until(() => index.status.phase === 'ready')
  assert.equal((await index.query('我要发版', 'all')).length, 2)
  assert.equal(calls.filter(call => call.query).length, 1)
})

test('denied index storage still builds a searchable session index and never resurrects deleted pages', async t => {
  const store = new MemoryStore()
  store.read = async () => { throw new DOMException('private url must not appear in diagnostics', 'SecurityError') }
  store.write = async () => { throw new Error('must not keep retrying unavailable storage') }
  const { index } = fixture(t, store)
  await index.sync({ items: [page(1), page(2)], authoritative: ['tab'] }); await until(() => index.status.phase === 'ready')
  assert.equal(index.status.persistence, 'session')
  assert.ok(index.status.lastUpdatedAt)
  assert.equal(store.lastUpdatedAt, undefined)
  assert.deepEqual(index.status.storageIssue, { operation: 'read', name: 'SecurityError' })
  assert.equal(index.status.error, undefined)
  assert.equal((await index.query('我要发版', 'all')).length, 2)
  await index.remove({ keys: ['tab:1'] })
  assert.deepEqual((await index.query('我要发版', 'all')).map(hit => hit.item.id), ['2'])
  assert.doesNotMatch(JSON.stringify(index.status), /private url/)
})

test('a quota failure while saving vectors keeps the completed vectors available for querying', async t => {
  const store = new MemoryStore(), write = store.write.bind(store)
  store.write = async (records, removed, lastUpdatedAt) => {
    if (records.some(record => record.vector)) throw new DOMException('full', 'QuotaExceededError')
    return write(records, removed, lastUpdatedAt)
  }
  const { index } = fixture(t, store)
  await index.sync({ items: [page(1)], authoritative: ['tab'] }); await until(() => index.status.phase === 'ready')
  assert.equal(index.status.indexed, 1)
  assert.deepEqual(index.status.storageIssue, { operation: 'write', name: 'QuotaExceededError' })
  assert.equal((await index.query('我要发版', 'all')).length, 1)
  await index.reindex(); await until(() => index.status.phase === 'ready')
  assert.equal((await index.query('我要发版', 'all')).length, 1)
})
