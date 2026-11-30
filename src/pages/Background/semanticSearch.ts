import { emptySemanticStatus, semanticErrorCode, SemanticFailure, SEMANTIC_CONFIG_KEY, SEMANTIC_CONTROL, SEMANTIC_HOST, SEMANTIC_QUERY, SEMANTIC_RUNTIME_VERSION, SEMANTIC_STATUS, type SemanticAction, type SemanticResponse, type SemanticSnapshot, type SemanticStatus } from '../../common/semanticSearch'
import { IndexedSemanticStore } from '../../common/semanticStore'
import { QUICK_SEARCH_FILTERS, type QuickSearchFilter } from '../../common/quickSearch'
import { PAGE_INDEX_CONTROL, PAGE_INDEX_LABELS, pageIndexUrl, type PageIndexLabelTarget } from '../../common/pageIndex'
import { pageIndexConfig, pageIndexEpoch, setupPageIndex } from './pageIndex'

type OffscreenApi = { createDocument(value: { url: string; reasons: string[]; justification: string }): Promise<void>; closeDocument(): Promise<void>; hasDocument?(): Promise<boolean> }
const offscreen = () => (chrome as unknown as { offscreen?: OffscreenApi }).offscreen
let enabled = false
let cached = false
let creating: Promise<void> | undefined
let initialized: Promise<void> | undefined
let sourceReader: (() => Promise<SemanticSnapshot>) | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let generation = 0
let lastStatus: SemanticStatus = emptySemanticStatus()
let controls = Promise.resolve<unknown>(undefined)
let removals = Promise.resolve<unknown>(undefined)
const indexStore = new IndexedSemanticStore()
let pausedUpdatedAt: Promise<number | undefined> | undefined

async function hasHost(): Promise<boolean> {
  const runtime = chrome.runtime as unknown as { getContexts?: (filter: object) => Promise<unknown[]> }
  if (runtime.getContexts) return (await runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [chrome.runtime.getURL('semantic-offscreen.html')] })).length > 0
  return await offscreen()?.hasDocument?.() || false
}
async function ensureHost() {
  if (!offscreen()?.createDocument) throw new SemanticFailure('permission')
  if (!creating) creating = (async () => {
    let replaced = false
    if (await hasHost()) {
      if (lastStatus.error === 'version') throw new SemanticFailure('version')
      let probe: SemanticResponse | undefined
      try { probe = await chrome.runtime.sendMessage({ type: SEMANTIC_HOST, action: 'status' }) as SemanticResponse | undefined }
      catch { /* Replace an unresponsive document as well as an outdated one. */ }
      if (probe?.runtimeVersion === SEMANTIC_RUNTIME_VERSION) return
      await offscreen()!.closeDocument(); replaced = true
    }
    try { await offscreen()!.createDocument({ url: 'semantic-offscreen.html', reasons: ['WORKERS'], justification: 'Run local semantic search in a dedicated worker without blocking the search window.' }) }
    catch { throw new SemanticFailure('host') }
    // Creating the document and registering its deferred script are separate steps.
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const response = await chrome.runtime.sendMessage({ type: SEMANTIC_HOST, action: 'status' }) as SemanticResponse | undefined
        if (response?.ok && response.status) {
          if (response.runtimeVersion !== SEMANTIC_RUNTIME_VERSION) throw new SemanticFailure('version')
          if (replaced) scheduleSemanticSync(0)
          return
        }
      } catch (error) { if (semanticErrorCode(error, 'host') === 'version') throw error /* Otherwise the listener may still be registering. */ }
      await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)))
    }
    throw new SemanticFailure('host')
  })().finally(() => { creating = undefined })
  await creating
}
async function host(value: object, allowed: () => boolean = () => true): Promise<SemanticResponse> {
  try { await ensureHost() } catch (error) { throw new SemanticFailure(semanticErrorCode(error, 'host')) }
  if (!allowed()) return { ok: false }
  let result: SemanticResponse | undefined
  try { result = await chrome.runtime.sendMessage({ type: SEMANTIC_HOST, ...value }) as SemanticResponse | undefined }
  catch { throw new SemanticFailure('host') }
  if (!result || typeof result.ok !== 'boolean') throw new SemanticFailure('host')
  if (result.runtimeVersion !== SEMANTIC_RUNTIME_VERSION) throw new SemanticFailure('version')
  if (result.status) lastStatus = result.status
  return result
}
async function readConfig() {
  const stored = await chrome.storage.local.get(SEMANTIC_CONFIG_KEY)
  enabled = stored[SEMANTIC_CONFIG_KEY]?.enabled === true
  cached = enabled || stored[SEMANTIC_CONFIG_KEY]?.cached === true
}
function initialize() { return initialized || (initialized = readConfig()) }

async function disabledStatus(): Promise<SemanticResponse> {
  const status = { ...lastStatus, enabled: false, phase: 'disabled' as const }
  if (!cached || status.persistence === 'session') return { ok: true, status: { ...status, lastUpdatedAt: undefined } }
  const read = pausedUpdatedAt || (pausedUpdatedAt = indexStore.readLastUpdatedAt().catch(() => undefined))
  const lastUpdatedAt = await read
  return { ok: true, status: { ...status, lastUpdatedAt: lastUpdatedAt ?? status.lastUpdatedAt } }
}

export async function semanticStatus(): Promise<SemanticResponse> {
  await initialize()
  if (!enabled) return disabledStatus()
  try {
    if (!await hasHost()) {
      if (lastStatus.phase === 'error') return { ok: true, status: { ...lastStatus, enabled: true } }
      scheduleSemanticSync(0); return { ok: true, status: { ...emptySemanticStatus(true), lastUpdatedAt: lastStatus.lastUpdatedAt } }
    }
    return await host({ action: 'status' })
  } catch (error) {
    lastStatus = { ...lastStatus, enabled: true, phase: 'error', error: semanticErrorCode(error, 'host') }
    return { ok: true, status: lastStatus }
  }
}

export function controlSemantic(action: unknown): Promise<SemanticResponse> {
  const run = controls.then(() => executeControl(action))
  controls = run.catch(() => {})
  return run
}
async function executeControl(action: unknown): Promise<SemanticResponse> {
  await initialize()
  if (!['enable', 'disable', 'clear', 'reindex'].includes(action as string)) return { ok: false }
  const command = action as SemanticAction
  if (command === 'disable' || command === 'clear') {
    enabled = false; generation++
    if (timer) clearTimeout(timer)
    await chrome.storage.local.set({ [SEMANTIC_CONFIG_KEY]: { enabled: false, cached } })
    try {
      if (creating) await creating.catch(() => {})
      if (command === 'clear') {
        const result = await host({ action: 'clear' }); if (!result.ok) return result
        cached = false; lastStatus = emptySemanticStatus()
        await chrome.storage.local.set({ [SEMANTIC_CONFIG_KEY]: { enabled: false, cached: false } })
      }
    } finally { if (await hasHost()) await offscreen()?.closeDocument() }
    pausedUpdatedAt = undefined
    if (lastStatus.persistence === 'session') delete lastStatus.lastUpdatedAt
    return disabledStatus()
  }
  enabled = true
  cached = true
  await chrome.storage.local.set({ [SEMANTIC_CONFIG_KEY]: { enabled: true, cached: true } })
  if (command === 'reindex') await host({ action: 'reindex' })
  else if ((await semanticStatus()).status?.phase === 'error' && await hasHost()) await offscreen()?.closeDocument()
  lastStatus = { ...emptySemanticStatus(true), lastUpdatedAt: lastStatus.lastUpdatedAt }
  scheduleSemanticSync(0)
  return { ok: true, status: lastStatus }
}

export async function querySemantic(query: unknown, filter: unknown): Promise<SemanticResponse> {
  await initialize()
  if (!enabled) return { ok: true, hits: [], status: emptySemanticStatus() }
  if (typeof query !== 'string' || query.length > 160 || !query.trim() || !QUICK_SEARCH_FILTERS.includes(filter as QuickSearchFilter)) return { ok: false }
  try {
    const pageConfig = await pageIndexConfig()
    const epoch = pageIndexEpoch()
    const result = await host({ action: 'query', query: query.trim(), filter, pageConfig }, () => enabled)
    if (!enabled || epoch !== pageIndexEpoch()) return { ...result, hits: [] }
    return result
  } catch { return { ok: false } }
}

export async function semanticPageLabels(value: unknown): Promise<SemanticResponse> {
  if (!Array.isArray(value) || value.length > 80) return { ok: false }
  const empty: SemanticResponse = { ok: true, pageLabels: {} }
  const targets = value.flatMap((target): PageIndexLabelTarget[] => {
    if (typeof target?.key !== 'string' || !/^(tab|bookmark|history):[\w-]{1,120}$/.test(target.key) ||
      !pageIndexUrl(target.url) || typeof target.title !== 'string') return []
    return [{ key: target.key, url: target.url, title: target.title.slice(0, 512) }]
  })
  if (!targets.length) return empty
  await initialize()
  if (!enabled) return empty
  try {
    const epoch = pageIndexEpoch()
    const current = () => enabled && epoch === pageIndexEpoch()
    const pageConfig = await pageIndexConfig()
    if (!current() || !pageConfig.enabled || !pageConfig.grants.length) return empty
    const result = await host({ action: 'page-labels', pageConfig, targets }, current)
    return current() ? result : empty
  } catch { return { ok: false } }
}

export function scheduleSemanticSync(delay = 400) {
  if (!enabled || !sourceReader) return
  const version = ++generation
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    void (async () => {
      let snapshot: SemanticSnapshot
      const startedAt = Date.now()
      try { snapshot = { ...await sourceReader!(), startedAt } } catch { throw new SemanticFailure('source') }
      const pageConfig = await pageIndexConfig()
      if (!enabled || version !== generation) return
      const result = await host({ action: 'sync', snapshot, pageConfig }, () => enabled && version === generation)
      if (!result.ok && !result.status && enabled && version === generation) throw new SemanticFailure('host')
    })().catch(error => {
      if (enabled && version === generation) lastStatus = { ...lastStatus, enabled: true, phase: 'error', error: semanticErrorCode(error, 'host') }
    })
  }, delay)
}

function removeSemantic(removal: { kind?: string; keys?: string[]; urls?: string[] }) {
  generation++
  removals = removals.catch(() => {}).then(async () => {
    await initialize()
    if (!cached) return
    try { await host({ action: 'remove', removal }) }
    finally {
      if (!enabled) {
        pausedUpdatedAt = undefined
        if (await hasHost()) await offscreen()?.closeDocument()
      }
    }
  }).catch(() => {})
  scheduleSemanticSync()
}

export function setupSemanticSearch(read: () => Promise<SemanticSnapshot>) {
  sourceReader = read
  setupPageIndex({
    active: async () => { await initialize(); return enabled },
    configure: async (pageConfig, purge) => {
      await initialize()
      if (enabled || await hasHost()) {
        const result = await host({ action: 'page-config', pageConfig })
        if (!result.ok) throw new SemanticFailure('storage')
      } else if (purge) await indexStore.prunePageContents(pageConfig.grants)
    },
    capture: async (page, pageConfig, current) => {
      if (!enabled || !current()) return false
      return (await host({ action: 'capture-page', page, pageConfig }, () => enabled && current())).ok
    },
  })
  void initialize().then(() => scheduleSemanticSync(0))
  const changed = () => scheduleSemanticSync()
  chrome.tabs.onCreated?.addListener(changed)
  chrome.tabs.onUpdated?.addListener((_id, info) => { if (info.title !== undefined || info.url || info.groupId !== undefined) changed() })
  chrome.tabs.onRemoved?.addListener(id => removeSemantic({ keys: [`tab:${id}`] }))
  chrome.tabGroups.onUpdated?.addListener(changed)
  chrome.bookmarks?.onCreated?.addListener(changed)
  chrome.bookmarks?.onChanged?.addListener(changed)
  chrome.bookmarks?.onMoved?.addListener(changed)
  chrome.bookmarks?.onRemoved?.addListener((id, info) => {
    const keys = [`bookmark:${id}`]
    const visit = (node: chrome.bookmarks.BookmarkTreeNode) => { keys.push(`bookmark:${node.id}`); node.children?.forEach(visit) }
    info.node?.children?.forEach(visit)
    removeSemantic({ keys })
  })
  chrome.history?.onVisited?.addListener(changed)
  chrome.history?.onVisitRemoved?.addListener(info => removeSemantic(info.allHistory ? { kind: 'history' } : { kind: 'history', urls: info.urls || [] }))
}

export const SEMANTIC_MESSAGES = [SEMANTIC_CONTROL, SEMANTIC_QUERY, SEMANTIC_STATUS, PAGE_INDEX_CONTROL, PAGE_INDEX_LABELS]
