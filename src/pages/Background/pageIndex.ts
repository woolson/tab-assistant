import {
  PAGE_INDEX_ALL_ORIGINS, PAGE_INDEX_ALL_SITES, PAGE_INDEX_CAPTURE, PAGE_INDEX_CONFIG_KEY, PAGE_INDEX_READY,
  pageIndexDocument, pageIndexGrantForOrigin, pageIndexIdentifiers, pageIndexKey,
  pageIndexKind, pageIndexOrigin, pageIndexPattern, pageIndexUrl, readPageIndexConfig,
  type IndexedPageContent, type PageIndexConfig, type PageIndexGrant, type PageIndexIssue, type PageIndexSettings,
} from '../../common/pageIndex'
import { SEMANTIC_CONFIG_KEY, type SemanticResponse } from '../../common/semanticSearch'
import { createPageIndexBackfill, pageIndexTab } from './pageIndexBackfill'

const SCRIPT_ID = 'ta-page-index'
const SCRIPT_FILE = 'pageIndexContent.bundle.js'
const ALL_SITES_REQUEST_KEY = 'TA_PAGE_INDEX_ALL_SITES_REQUEST'
const ALL_SITES_REQUEST_MS = 5 * 60 * 1000
type PageIndexHooks = {
  active: () => Promise<boolean>
  configure: (config: PageIndexConfig, purge: boolean) => Promise<void>
  capture: (page: IndexedPageContent, config: PageIndexConfig, current: () => boolean) => Promise<boolean>
}
type FrameSender = chrome.runtime.MessageSender & { documentId?: string; documentLifecycle?: string }
let hooks: PageIndexHooks | undefined
let settings: Promise<PageIndexConfig> | undefined
let changes = Promise.resolve<unknown>(undefined)
let epoch = 0
let cleanupRequired = false
let backfill: ReturnType<typeof createPageIndexBackfill> | undefined

function load() {
  return settings || (settings = chrome.storage.local.get(PAGE_INDEX_CONFIG_KEY)
    .then(value => readPageIndexConfig(value[PAGE_INDEX_CONFIG_KEY]))
    .catch(error => { settings = undefined; throw error }))
}

export async function pageIndexConfig() {
  await changes
  return load()
}

export function pageIndexEpoch() { return epoch }

function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const next = changes.then(operation)
  changes = next.catch(() => {})
  return next
}

function hasOrigin(origin: string): Promise<boolean> {
  const origins = origin === PAGE_INDEX_ALL_SITES ? PAGE_INDEX_ALL_ORIGINS : [pageIndexPattern(origin)]
  return new Promise((resolve, reject) => {
    if (!chrome.permissions?.contains) { resolve(false); return }
    chrome.permissions.contains({ origins }, granted =>
      chrome.runtime.lastError ? reject(new Error('permissions')) : resolve(granted))
  })
}

function browserOrigin(pattern: string) {
  if (PAGE_INDEX_ALL_ORIGINS.includes(pattern) || pattern === '*://*/*' || pattern === '<all_urls>') return PAGE_INDEX_ALL_SITES
  if (!/^https?:\/\//i.test(pattern) || !pattern.endsWith('/*')) return
  const host = pattern.slice(0, -2)
  const url = pageIndexUrl(host)
  if (url && url.pathname === '/' && !url.search && !url.hash) return url.origin
}

async function refreshGrants(config: PageIndexConfig): Promise<PageIndexGrant[]> {
  const granted = await Promise.all(config.grants.map(async grant => await hasOrigin(grant.origin) ? grant : undefined))
  return granted.filter((grant): grant is PageIndexGrant => !!grant)
}

async function removePermission(origin: string): Promise<void> {
  const origins = origin === PAGE_INDEX_ALL_SITES ? PAGE_INDEX_ALL_ORIGINS : [pageIndexPattern(origin)]
  await new Promise<void>((resolve, reject) => {
    chrome.permissions.remove({ origins }, () =>
      chrome.runtime.lastError ? reject(new Error('permissions')) : resolve())
  })
}

function settingsView(config: PageIndexConfig): PageIndexSettings {
  return {
    enabled: config.enabled,
    allSites: config.grants.some(grant => grant.origin === PAGE_INDEX_ALL_SITES),
    origins: config.grants.filter(grant => grant.origin !== PAGE_INDEX_ALL_SITES).map(grant => grant.origin).sort(),
  }
}

async function admitAllSites(grants: PageIndexGrant[], requestId?: string) {
  const stored = await chrome.storage.session?.get(ALL_SITES_REQUEST_KEY)
  const pending = stored?.[ALL_SITES_REQUEST_KEY]
  if (!pending || pending.until <= Date.now() || (requestId && pending.id !== requestId) || !await hasOrigin(PAGE_INDEX_ALL_SITES)) return false
  addAllSitesGrant(grants)
  return true
}

function addAllSitesGrant(grants: PageIndexGrant[]) {
  if (!grants.some(grant => grant.origin === PAGE_INDEX_ALL_SITES)) grants.push({ origin: PAGE_INDEX_ALL_SITES, id: crypto.randomUUID() })
}

async function injectTab(tabId: number, url: string) {
  const injectMain = () => chrome.scripting.executeScript({ target: { tabId }, files: [SCRIPT_FILE] })
  if (pageIndexKind(url) !== 'wap') { await injectMain().catch(() => {}); return }
  // Existing pages can contain frames Chrome cannot inject into. Preserve main-frame coverage in that case.
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: [SCRIPT_FILE] })
    .catch(() => injectMain().catch(() => {}))
}

function eligibleTab(tab: chrome.tabs.Tab, config: PageIndexConfig): tab is chrome.tabs.Tab & { id: number; url: string } {
  const origin = pageIndexUrl(tab.url)?.origin
  return pageIndexTab(tab) && !!origin && !!pageIndexGrantForOrigin(config.grants, origin)
}

async function syncScripts(config: PageIndexConfig, scan: boolean) {
  if (!chrome.scripting?.getRegisteredContentScripts || !hooks) return
  const active = config.enabled && await hooks.active()
  const scope = settingsView(config)
  const matches = !active ? [] : scope.allSites ? PAGE_INDEX_ALL_ORIGINS.slice().sort() : scope.origins.map(pageIndexPattern)
  const [script] = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] })
  if (!matches.length) {
    backfill?.cancel()
    if (script) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] })
    return
  }
  const desired = { id: SCRIPT_ID, js: [SCRIPT_FILE], matches, allFrames: true, runAt: 'document_idle' as const }
  if (!script) await chrome.scripting.registerContentScripts([desired])
  else if (script.matches?.slice().sort().join() !== matches.join()) await chrome.scripting.updateContentScripts([desired])
  if (!scan) return
  const [tabs, [foreground]] = await Promise.all([
    chrome.tabs.query({}),
    chrome.tabs.query({ active: true, lastFocusedWindow: true }),
  ])
  const candidates = tabs.filter(tab => eligibleTab(tab, config))
  await backfill?.schedule(candidates.filter(tab => tab.id !== foreground?.id), config.revision)
  if (foreground && eligibleTab(foreground, config)) void injectTab(foreground.id, foreground.url).catch(() => {})
}

async function apply(config: PageIndexConfig, enabled: boolean, grants: PageIndexGrant[], scan: boolean, purge = false) {
  const changed = enabled !== config.enabled || grants.length !== config.grants.length || grants.some((grant, index) => grant.id !== config.grants[index]?.id)
  const next = changed ? { enabled, grants, revision: config.revision + 1 } : config
  if (changed) {
    epoch++
    backfill?.cancel()
    await chrome.storage.local.set({ [PAGE_INDEX_CONFIG_KEY]: next })
    settings = Promise.resolve(next)
  }
  const [index] = await Promise.allSettled([hooks?.configure(next, purge || cleanupRequired)])
  const [scripts] = await Promise.allSettled([syncScripts(next, scan || changed)])
  cleanupRequired = (purge || cleanupRequired) && index.status === 'rejected'
  const issue: PageIndexIssue | undefined = index.status === 'rejected' ? 'index' : scripts.status === 'rejected' ? 'capture' : undefined
  return { ok: !issue, pageIndex: settingsView(next), ...(issue && { pageIndexIssue: issue }) }
}

export function controlPageIndex(action: unknown, originValue: unknown): Promise<SemanticResponse> {
  if (!['status', 'enable', 'disable', 'add', 'remove', 'request-all', 'finish-all', 'decline-all', 'use-all', 'remove-all', 'retry'].includes(action as string)) {
    return Promise.resolve({ ok: false })
  }
  if (action !== 'status') epoch++
  return enqueue(async () => {
    const config = await load()
    const grants = await refreshGrants(config)
    const grantRevoked = grants.length < config.grants.length
    if (action === 'use-all') {
      // This action is sent only on an explicit settings click. Browser access alone never enables indexing.
      if (!await hasOrigin(PAGE_INDEX_ALL_SITES)) return { ok: false, pageIndexIssue: 'permission' as const }
      addAllSitesGrant(grants)
      const result = await apply(config, true, grants, true, grantRevoked)
      await chrome.storage.session?.remove?.(ALL_SITES_REQUEST_KEY)
      return result
    }
    if (action === 'retry') return apply(config, config.enabled, grants, true, grantRevoked)
    if (action === 'disable' || action === 'remove-all') await chrome.storage.session?.remove?.(ALL_SITES_REQUEST_KEY)
    if (action === 'request-all' || action === 'finish-all' || action === 'decline-all') {
      if (typeof originValue !== 'string' || !/^[\w-]{1,120}$/.test(originValue)) return { ok: false }
      if (action === 'request-all') {
        await chrome.storage.session.set({ [ALL_SITES_REQUEST_KEY]: { id: originValue, until: Date.now() + ALL_SITES_REQUEST_MS } })
        return apply(config, true, grants, !config.enabled, grantRevoked)
      }
      const stored = await chrome.storage.session.get(ALL_SITES_REQUEST_KEY)
      const pending = stored[ALL_SITES_REQUEST_KEY]
      if (action === 'decline-all') {
        if (pending?.id === originValue) await chrome.storage.session.remove(ALL_SITES_REQUEST_KEY)
        return apply(config, config.enabled, grants, false, grantRevoked)
      }
      if (!config.enabled) return { ok: false, pageIndex: settingsView(config), pageIndexIssue: 'settings' as const }
      const alreadyAllowed = grants.some(grant => grant.origin === PAGE_INDEX_ALL_SITES)
      if (!alreadyAllowed && !await admitAllSites(grants, originValue)) {
        return { ok: false, pageIndex: settingsView(config), pageIndexIssue: 'permission' as const }
      }
      const result = await apply(config, true, grants, !alreadyAllowed, grantRevoked)
      if (pending?.id === originValue) await chrome.storage.session.remove(ALL_SITES_REQUEST_KEY)
      return result
    }
    if (action === 'remove-all') {
      const result = await apply(config, config.enabled, grants.filter(grant => grant.origin !== PAGE_INDEX_ALL_SITES), false, true)
      try { await removePermission(PAGE_INDEX_ALL_SITES) } catch { return { ...result, ok: false } }
      return result
    }
    const origin = pageIndexOrigin(originValue)
    if (action === 'add' || action === 'remove') {
      if (!origin) return { ok: false }
      if (action === 'add') {
        if (!await hasOrigin(origin)) return { ok: false }
        if (!grants.some(grant => grant.origin === origin)) grants.push({ origin, id: crypto.randomUUID() })
      } else {
        const result = await apply(config, config.enabled, grants.filter(grant => grant.origin !== origin), false, true)
        try { await removePermission(origin) } catch { return { ...result, ok: false } }
        return result
      }
    }
    const enabled = action === 'enable' || action !== 'disable' && config.enabled
    if (action === 'status' && !grantRevoked && !cleanupRequired) {
      const pageIndex = settingsView(config)
      if (!pageIndex.allSites && await hasOrigin(PAGE_INDEX_ALL_SITES)) pageIndex.browserAllSites = true
      return { ok: true, pageIndex }
    }
    return apply(config, enabled, grants, action === 'add' || action === 'enable', grants.length < config.grants.length)
  })
}

async function access(sender: FrameSender, visible: boolean) {
  if (!hooks || sender.id !== chrome.runtime.id || sender.tab?.id === undefined || sender.tab.incognito || !sender.url ||
    sender.documentLifecycle && sender.documentLifecycle !== 'active') return
  const frame = Boolean(sender.frameId)
  if (frame && sender.tab.url && pageIndexKind(sender.tab.url) !== 'wap' || !await hooks.active()) return
  const config = await pageIndexConfig()
  if (!config.enabled) return
  const source = pageIndexUrl(sender.url)
  const tab = await chrome.tabs.get(sender.tab.id).catch(() => undefined)
  const top = pageIndexUrl(tab?.url)
  if (!source || !top || !tab || tab.incognito) return
  const shouldBeForeground = tab.active && visible
  const foreground = shouldBeForeground && (typeof tab.windowId !== 'number' || !chrome.windows?.get ||
    (await chrome.windows.get(tab.windowId).catch(() => undefined))?.focused === true)
  const background = foreground ? undefined : backfill?.authorize(sender.tab.id, tab.url || '')
  if (!foreground && !background) return
  const kind = pageIndexKind(top.href)
  if (frame ? kind !== 'wap' : source.href !== top.href) return
  const origins = Array.from(new Set([top.origin, source.origin]))
  const grants = origins.map(origin => pageIndexGrantForOrigin(config.grants, origin))
  if (!grants.every((grant): grant is PageIndexGrant => !!grant)) return
  const all = config.grants.find(grant => grant.origin === PAGE_INDEX_ALL_SITES)
  const requiredOrigins = new Set(grants.map(grant => grant.id === all?.id ? PAGE_INDEX_ALL_SITES : grant.origin))
  if (!(await Promise.all(Array.from(requiredOrigins, hasOrigin))).every(Boolean)) return
  const identifiers = pageIndexIdentifiers(top.href)
  const frameIdentifiers = frame ? pageIndexIdentifiers(source.href) : {}
  if (frame && pageIndexKind(source.href) !== 'wap' && (!identifiers.appid || frameIdentifiers.appid !== identifiers.appid)) return
  if (Object.keys(frameIdentifiers).some(key => identifiers[key] !== undefined && identifiers[key] !== frameIdentifiers[key])) return
  return { config, grants, source, top, frame, kind, background, identifiers: { ...identifiers, ...frameIdentifiers } }
}

async function receive(message: { type: string; visible?: boolean; url?: string; tabUrl?: string; summary?: unknown }, sender: FrameSender) {
  const observedAt = Date.now()
  const currentEpoch = epoch
  const page = await access(sender, message.visible === true)
  if (!page) return { ok: false, stop: true }
  if (currentEpoch !== epoch || !hooks || page.background && !page.background()) return { ok: false }
  if (message.type === PAGE_INDEX_READY) return { ok: true, kind: page.kind, tabUrl: page.top.href, backfill: !!page.background }
  if (pageIndexUrl(message.url)?.href !== page.source.href || page.frame && message.tabUrl !== page.top.href) return { ok: false, restart: true }
  const evidence = pageIndexDocument(message.summary, page.kind)
  if (!evidence) { backfill?.completed(sender.tab!.id!); return { ok: true } }
  if (page.frame) {
    if (!sender.documentId) return { ok: false }
    const target = { tabId: sender.tab!.id!, documentIds: [sender.documentId] }
    const frames = await chrome.scripting.executeScript({ target, func: () => location.href }).catch(() => [])
    if (frames[0]?.result !== page.source.href) return { ok: false, restart: true }
  }
  const key = await pageIndexKey(page.top.href)
  const tab = await chrome.tabs.get(sender.tab!.id!).catch(() => undefined)
  const current = () => currentEpoch === epoch && (!page.background || page.background())
  if (!key || !current() || pageIndexUrl(tab?.url)?.href !== page.top.href) return { ok: false, restart: true }
  const record = { ...evidence, key, sources: page.grants, identifiers: page.identifiers, frame: page.frame, updatedAt: observedAt }
  const ok = await hooks.capture(record, page.config, current)
  if (ok && current()) backfill?.completed(sender.tab!.id!)
  return { ok }
}

export function setupPageIndex(callbacks: PageIndexHooks) {
  hooks = callbacks
  backfill = createPageIndexBackfill(injectTab)
  chrome.runtime.onMessage?.addListener((message, sender, respond) => {
    if (message?.type !== PAGE_INDEX_READY && message?.type !== PAGE_INDEX_CAPTURE) return false
    void receive(message, sender).then(respond, () => respond({ ok: false }))
    return true
  })
  function reconcile(added: string[] = [], removed: string[] = [], startup = false) {
    epoch++
    void enqueue(async () => {
      const config = await load()
      const grants = await refreshGrants({ ...config, grants: config.grants.filter(grant => !removed.includes(grant.origin)) })
      for (const origin of added) {
        if (origin === PAGE_INDEX_ALL_SITES) continue
        if (!grants.some(grant => grant.origin === origin) && await hasOrigin(origin)) grants.push({ origin, id: crypto.randomUUID() })
      }
      const allAccepted = config.enabled && (startup || added.includes(PAGE_INDEX_ALL_SITES)) && await admitAllSites(grants)
      if (config.revision || grants.length) await apply(config, config.enabled, grants, startup || added.length > 0, startup || removed.length > 0 || grants.length < config.grants.length)
      if (allAccepted) await chrome.storage.session?.remove(ALL_SITES_REQUEST_KEY)
    }).catch(() => {})
  }
  const exactOrigins = (patterns?: string[]) => (patterns || []).map(browserOrigin).filter((origin): origin is string => Boolean(origin))
  chrome.permissions?.onAdded?.addListener(event => reconcile(exactOrigins(event.origins)))
  chrome.permissions?.onRemoved?.addListener(event => reconcile([], exactOrigins(event.origins)))
  chrome.storage.onChanged?.addListener((changed, area) => {
    if (area !== 'local' || !changed[SEMANTIC_CONFIG_KEY] ||
      changed[SEMANTIC_CONFIG_KEY].oldValue?.enabled === changed[SEMANTIC_CONFIG_KEY].newValue?.enabled) return
    backfill?.cancel()
    void enqueue(async () => syncScripts(await load(), true)).catch(() => {})
  })
  function captureActivated(tabId: number) {
    void (async () => {
      const config = await pageIndexConfig()
      if (!config.enabled || !await callbacks.active()) return
      const tab = await chrome.tabs.get(tabId)
      if (tab.active && eligibleTab(tab, config)) await injectTab(tabId, tab.url)
    })().catch(() => {})
  }
  chrome.tabs.onActivated?.addListener(({ tabId }) => captureActivated(tabId))
  chrome.windows?.onFocusChanged?.addListener(windowId => {
    if (windowId < 0) return
    void chrome.tabs.query({ active: true, windowId }).then(([tab]) => {
      if (tab?.id !== undefined) captureActivated(tab.id)
    }).catch(() => {})
  })
  reconcile([], [], true)
}
