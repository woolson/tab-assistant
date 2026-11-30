import { emptySemanticStatus, matchesPageEnvironment, matchesSemanticIdentifiers, normalizedVector, semanticDocument, semanticModelError, semanticRankScore, semanticScoreFloor, semanticSimilarity, shouldUseSemanticSearch, SEMANTIC_MODEL_VERSION, type SemanticHit, type SemanticSnapshot, type SemanticStatus } from './semanticSearch'
import type { QuickSearchFilter } from './quickSearch'
import type { PageIndexStore, SemanticRecord, SemanticStore } from './semanticStore'
import { semanticStorageIssue } from './semanticStore'
import { pageContentAllowed, pageIndexKey, pageIndexLabel, pageIndexUrl, readPageIndexConfig, type IndexedPageContent, type PageIndexConfig, type PageIndexLabelTarget } from './pageIndex'

export interface SemanticEmbedder {
  load(progress: (loaded: number, total: number) => void): Promise<void>
  embed(texts: string[], query: boolean): Promise<ArrayLike<number>[]>
}
type QueryJob = { query: string; filter: QuickSearchFilter; resolve: (hits: SemanticHit[]) => void; reject: (reason: Error) => void }

/** One model, a resumable disk index, and query jobs ahead of low-priority indexing batches. */
export class SemanticIndex {
  private store: SemanticStore
  private embedder: SemanticEmbedder
  private notify: (status: SemanticStatus) => void
  private records = new Map<string, SemanticRecord>()
  private pending = new Set<string>()
  private queries: QueryJob[] = []
  private queryVectors = new Map<string, Float32Array>()
  private activeKinds = new Set<string>()
  private ready: Promise<void>
  private running = false
  private modelReady = false
  private stopped = false
  private persistent = true
  private pages = new Map<string, IndexedPageContent>()
  private pageStore?: PageIndexStore
  private pendingPages = new Set<string>()
  private pageKeys = new Map<string, Promise<string | undefined>>()
  private pageConfig = readPageIndexConfig(undefined)
  private appliedPageRevision?: number
  private pageConfigWrite?: Promise<void>
  private attemptedPageRevision?: number
  private pageRevision = 0
  private sourceRevision = 0
  status: SemanticStatus = emptySemanticStatus(true)
  constructor(store: SemanticStore, embedder: SemanticEmbedder, notify: (status: SemanticStatus) => void = () => {},
    pageStore?: PageIndexStore) {
    this.store = store; this.embedder = embedder; this.notify = notify; this.pageStore = pageStore
    const metadata = Promise.all([store.read(), store.readLastUpdatedAt().catch(() => undefined)]).then(([records, lastUpdatedAt]) => {
      records.forEach(record => {
        if (record.model !== SEMANTIC_MODEL_VERSION) delete record.vector
        else if (record.vector) { try { record.vector = normalizedVector(record.vector) } catch { delete record.vector } }
        this.records.set(record.item.key, record)
      })
      if (lastUpdatedAt !== undefined) this.status.lastUpdatedAt = lastUpdatedAt
    }).catch(error => { this.useSessionIndex(error, 'read') })
    const pages = pageStore?.readPageContents().then(records => {
      for (const record of records) {
        if (record.model !== SEMANTIC_MODEL_VERSION) delete record.vector
        else if (record.vector) { try { record.vector = normalizedVector(record.vector) } catch { delete record.vector } }
        this.pages.set(record.key, record)
      }
    }).catch(error => { this.useSessionIndex(error, 'read') })
    this.ready = Promise.all([metadata, pages]).then(() => {})
  }
  private useSessionIndex(error: unknown, operation: 'read' | 'write' | 'clear') {
    this.persistent = false
    this.status = { ...this.status, persistence: 'session', storageIssue: semanticStorageIssue(error, operation) }
    this.emit()
  }
  private async persist(records: SemanticRecord[], removed: string[] = [], stampUpdate = true) {
    if (!records.length && !removed.length) return
    const lastUpdatedAt = stampUpdate ? Date.now() : undefined
    if (this.persistent) {
      try { await this.store.write(records, removed, lastUpdatedAt) } catch (error) { this.useSessionIndex(error, 'write') }
    }
    if (lastUpdatedAt !== undefined) this.status.lastUpdatedAt = lastUpdatedAt
  }
  private emit() {
    const records = Array.from(this.records.values()).filter(record => this.activeKinds.has(record.item.kind))
    this.status = { ...this.status, total: records.length, indexed: records.filter(record => record.vector).length,
      pagesIndexed: this.pageConfig.enabled ? Array.from(this.pages.values()).filter(page => page.vector).length : 0,
      pageRevision: this.pageConfig.enabled && this.pages.size ? this.pageRevision : undefined }
    this.notify({ ...this.status })
  }
  private fail(error: SemanticStatus['error']) {
    this.status = { ...this.status, phase: 'error', error }
    this.emit()
  }
  private async writePages(records: IndexedPageContent[], removed: string[] = []) {
    try { await this.pageStore?.writePageContents(records, removed) }
    catch (error) { this.useSessionIndex(error, 'write') }
  }

  async configurePages(config: PageIndexConfig, retry = false) {
    await this.ready
    if (!this.pageStore || this.stopped || config.revision < this.pageConfig.revision || config.revision === this.appliedPageRevision) return
    if (config.revision === this.attemptedPageRevision) {
      if (this.pageConfigWrite) return this.pageConfigWrite
      if (!retry) return
    }
    this.attemptedPageRevision = config.revision
    this.pageConfig = config
    this.pendingPages.clear()
    for (const [key, page] of Array.from(this.pages)) {
      if (!pageContentAllowed(page, config.grants)) this.pages.delete(key)
      else if (config.enabled && !page.vector) this.pendingPages.add(key)
    }
    this.status.revision++
    this.pageRevision++
    this.emit()
    const write = this.pageStore.prunePageContents(config.grants).then(() => {
      if (config === this.pageConfig) this.appliedPageRevision = config.revision
    }).catch(error => {
      this.useSessionIndex(error, 'write')
      throw error
    }).finally(() => {
      if (this.pageConfigWrite === write) this.pageConfigWrite = undefined
      if (this.pendingPages.size && this.modelReady) void this.run()
    })
    this.pageConfigWrite = write
    await write
  }

  async capturePage(page: IndexedPageContent, config: PageIndexConfig) {
    await this.ready
    if (!this.pageStore || this.stopped || config.revision < this.pageConfig.revision) return
    if (config.revision !== this.appliedPageRevision) {
      // Permission checks are also enforced in memory if persistence is unavailable.
      try { await this.configurePages(config) } catch { /* Storage status is reported separately. */ }
    }
    if (!this.pageConfig.enabled || config.revision !== this.pageConfig.revision || !pageContentAllowed(page, this.pageConfig.grants)) return
    const previous = this.pages.get(page.key)
    if (previous && (previous.updatedAt > page.updatedAt || previous.frame && !page.frame)) return
    if (previous && previous.document === page.document && previous.frame === page.frame &&
      JSON.stringify([previous.sources, previous.identifiers]) === JSON.stringify([page.sources, page.identifiers])) return
    const record = { ...page, model: SEMANTIC_MODEL_VERSION, vector: previous?.document === page.document ? previous.vector : undefined }
    this.pages.set(page.key, record)
    if (!record.vector) this.pendingPages.add(record.key)
    this.pageRevision++
    await this.writePages([record])
    this.status.revision++
    this.emit()
    void this.run()
  }

  private cachedPageKey(url: string): Promise<string | undefined> {
    let key = this.pageKeys.get(url)
    if (!key) {
      key = pageIndexKey(url)
      this.pageKeys.set(url, key)
    }
    return key
  }

  async pageLabels(targets: PageIndexLabelTarget[]): Promise<Record<string, string>> {
    await this.ready
    const labels: Record<string, string> = {}
    if (this.stopped || !this.pageConfig.enabled || !this.pages.size) return labels
    const keys = await Promise.all(targets.map(target => this.cachedPageKey(target.url)))
    if (this.stopped || !this.pageConfig.enabled) return labels
    targets.forEach((target, index) => {
      const page = this.pages.get(keys[index] || '')
      if (!page || !pageContentAllowed(page, this.pageConfig.grants)) return
      const label = pageIndexLabel(page.document, target.title)
      if (label) labels[target.key] = label
    })
    return labels
  }

  private async pageLinks(records: SemanticRecord[]): Promise<Map<string, string>> {
    const links = new Map<string, string>()
    if (!this.pages.size) return links
    const origins = new Set(Array.from(this.pages.values(), page => page.sources[0]?.origin))
    await Promise.all(records.map(async ({ item }) => {
      const origin = pageIndexUrl(item.url)?.origin
      if (!origin || !origins.has(origin)) return
      const key = await this.cachedPageKey(item.url)
      if (key) links.set(item.key, key)
    }))
    return links
  }

  private async removeUnreferencedPages(eligible: (page: IndexedPageContent) => boolean) {
    if (!this.pages.size) return
    const revision = this.sourceRevision
    const links = await this.pageLinks(Array.from(this.records.values()))
    if (revision !== this.sourceRevision) return
    const remaining = new Set(Array.from(links.values()))
    const removed: string[] = []
    for (const [key, page] of Array.from(this.pages)) {
      if (remaining.has(key) || !eligible(page)) continue
      this.pages.delete(key); this.pendingPages.delete(key); removed.push(key)
    }
    if (removed.length) {
      this.pageRevision++
      await this.writePages([], removed)
    }
  }

  async sync(snapshot: SemanticSnapshot) {
    await this.ready
    if (this.stopped) return
    this.sourceRevision++
    this.activeKinds = new Set(snapshot.authoritative)
    const incoming = new Set(snapshot.items.map(item => item.key))
    const removed: string[] = []
    for (const [key, record] of Array.from(this.records)) if (this.activeKinds.has(record.item.kind) && !incoming.has(key)) {
      this.records.delete(key); this.pending.delete(key); removed.push(key)
    }
    const changed: SemanticRecord[] = []
    for (const item of snapshot.items) {
      if (!this.activeKinds.has(item.kind)) continue
      const document = semanticDocument(item)
      const previous = this.records.get(item.key)
      const record: SemanticRecord = { item, document, model: SEMANTIC_MODEL_VERSION,
        ...(previous?.document === document && previous.vector ? { vector: previous.vector } : {}),
      }
      this.records.set(item.key, record)
      if (!record.vector) this.pending.add(item.key)
      if (!previous || previous.document !== document || JSON.stringify(previous.item) !== JSON.stringify(item)) changed.push(record)
    }
    if (this.pageKeys.size) {
      const urls = new Set(Array.from(this.records.values(), record => record.item.url))
      for (const url of Array.from(this.pageKeys.keys())) if (!urls.has(url)) this.pageKeys.delete(url)
    }
    await this.persist(changed, removed, removed.length > 0 || changed.some(record => record.vector))
    if (this.activeKinds.size === 3 && snapshot.startedAt !== undefined) {
      const startedAt = snapshot.startedAt
      await this.removeUnreferencedPages(page => page.updatedAt < startedAt)
    }
    this.status.revision++
    this.emit()
    void this.run()
  }
  async remove(value: { kind?: string; keys?: string[]; urls?: string[] }) {
    await this.ready
    this.sourceRevision++
    const removed: string[] = []
    const affected: SemanticRecord[] = []
    for (const [key, record] of Array.from(this.records)) {
      if (value.kind && record.item.kind !== value.kind) continue
      if (value.keys ? !value.keys.includes(key) : value.urls ? !value.urls.includes(record.item.url) : !value.kind) continue
      this.records.delete(key); this.pending.delete(key); removed.push(key); affected.push(record)
    }
    await this.persist([], removed)
    if (value.kind === 'history' && this.pages.size) {
      const cutoff = Date.now()
      const keys = new Set(Array.from((await this.pageLinks(affected)).values()))
      for (const url of value.urls || []) {
        const key = await pageIndexKey(url)
        if (key) keys.add(key)
      }
      await this.removeUnreferencedPages(page => page.updatedAt <= cutoff && (keys.has(page.key) || !value.urls?.length))
    }
    this.status.revision++
    this.emit()
  }
  async reindex() {
    await this.ready
    if (this.persistent) { try { await this.store.clear() } catch (error) { this.useSessionIndex(error, 'clear') } }
    this.records.forEach((record, key) => { delete record.vector; this.pending.add(key) })
    this.pages.forEach((page, key) => { delete page.vector; if (this.pageConfig.enabled) this.pendingPages.add(key) })
    await this.writePages(Array.from(this.pages.values()))
    this.status.revision++
    this.emit(); void this.run()
  }
  async query(query: string, filter: QuickSearchFilter): Promise<SemanticHit[]> {
    await this.ready
    const text = query.trim().slice(0, 160)
    if (!shouldUseSemanticSearch(text) || !this.modelReady || this.stopped || this.status.phase === 'error') return []
    return new Promise((resolve, reject) => { this.queries.push({ query: text, filter, resolve, reject }); void this.run() })
  }
  stop() {
    this.stopped = true
    this.queries.splice(0).forEach(job => job.resolve([]))
  }
  private async run() {
    if (this.running || this.stopped || this.status.phase === 'error') return
    this.running = true
    try {
      if (!this.modelReady) {
        this.status.phase = 'loading'; this.emit()
        try {
          await this.embedder.load((downloaded, downloadTotal) => { this.status = { ...this.status, downloaded, downloadTotal }; this.emit() })
          this.modelReady = true
        } catch (error) { this.fail(semanticModelError(error)); return }
      }
      while (!this.stopped && (this.pending.size || this.pendingPages.size || this.queries.length)) {
        const query = this.queries.shift()
        if (query) {
          try {
            let vector = this.queryVectors.get(query.query)
            if (!vector) {
              vector = normalizedVector((await this.embedder.embed([query.query], true))[0])
              this.queryVectors.set(query.query, vector)
              if (this.queryVectors.size > 32) this.queryVectors.delete(this.queryVectors.keys().next().value as string)
            }
            if (this.stopped) { query.resolve([]); continue }
            const hits: SemanticHit[] = []
            const pageHits = new Map<string, SemanticHit>()
            const candidates = Array.from(this.records.values()).filter(({ item }) =>
              this.activeKinds.has(item.kind) && (query.filter === 'all' || item.kind === query.filter))
            const links = this.pageConfig.enabled ? await this.pageLinks(candidates) : new Map<string, string>()
            for (const record of candidates) {
              if (this.records.get(record.item.key) !== record) continue
              const linked = this.pageConfig.enabled ? this.pages.get(links.get(record.item.key) || '') : undefined
              const page = linked && pageContentAllowed(linked, this.pageConfig.grants) ? linked : undefined
              if (!matchesSemanticIdentifiers(record.item, query.query, page?.identifiers) || !matchesPageEnvironment(page?.environment, query.query)) continue
              const metadataScore = record.vector ? semanticSimilarity(vector, record.vector) : -1
              const contentScore = page?.vector ? semanticSimilarity(vector, page.vector) : -1
              const score = Math.max(metadataScore, contentScore)
              if (score < semanticScoreFloor(query.query)) continue
              const hit: SemanticHit = { item: record.item, score, ...(page ? { page: { key: page.key, identifiers: page.identifiers, environment: page.environment } } : {}) }
              if (page && contentScore >= metadataScore) {
                const previous = pageHits.get(page.key)
                if (!previous || record.item.kind === 'tab' && (previous.item.kind !== 'tab' || record.item.active && !previous.item.active) ||
                  record.item.kind === 'bookmark' && previous.item.kind === 'history') pageHits.set(page.key, hit)
              } else hits.push(hit)
            }
            query.resolve(hits.concat(Array.from(pageHits.values())).sort((left, right) => semanticRankScore(right, query.query) - semanticRankScore(left, query.query)).slice(0, 80))
          } catch { query.reject(new Error('inference')) }
          continue
        }
        this.status.phase = 'indexing'; this.emit()
        if (this.pendingPages.size) {
          const batch = Array.from(this.pendingPages).slice(0, 4).map(key => this.pages.get(key)).filter((page): page is IndexedPageContent => !!page)
          batch.forEach(page => this.pendingPages.delete(page.key))
          const vectors = await this.embedder.embed(batch.map(page => page.document), false)
          if (this.stopped) break
          const saved = batch.filter(page => this.pageConfig.enabled && this.pages.get(page.key) === page && pageContentAllowed(page, this.pageConfig.grants))
          saved.forEach(page => { page.vector = normalizedVector(vectors[batch.indexOf(page)]) })
          await this.writePages(saved)
          this.status.revision++
          this.emit()
          await new Promise(resolve => setTimeout(resolve, 0))
          continue
        }
        const batch = Array.from(this.pending).slice(0, 4).map(key => this.records.get(key)).filter((record): record is SemanticRecord => !!record)
        batch.forEach(record => this.pending.delete(record.item.key))
        if (!batch.length) { this.pending.clear(); break }
        const vectors = await this.embedder.embed(batch.map(record => record.document), false)
        if (this.stopped) break
        const saved: SemanticRecord[] = []
        batch.forEach((record, index) => {
          const current = this.records.get(record.item.key)
          // A navigation, deletion or newer snapshot may have superseded this in-flight batch.
          if (!current || current.document !== record.document) return
          current.vector = normalizedVector(vectors[index]); saved.push(current)
        })
        await this.persist(saved)
        this.status.revision++
        this.emit()
        await new Promise(resolve => setTimeout(resolve, 0))
      }
      if (!this.stopped) { this.status.phase = 'ready'; this.emit() }
    } catch { this.fail('inference'); this.queries.splice(0).forEach(job => job.reject(new Error('inference'))) }
    finally {
      this.running = false
      if (!this.stopped && !this.status.error && (this.pending.size || this.pendingPages.size || this.queries.length)) void this.run()
    }
  }
}
