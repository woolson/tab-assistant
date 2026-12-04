import {
  PAGE_INDEX_ALL_ORIGINS, PAGE_INDEX_ALL_SITES, PAGE_INDEX_CAPTURE, PAGE_INDEX_CONFIG_KEY, PAGE_INDEX_READY,
  hasPageOrigin, pageIndexDocument, pageIndexGrantForOrigin, pageIndexIdentifiers, pageIndexKey, pageIndexText,
  pageIndexKind, pageIndexOrigin, pageIndexPattern, pageIndexUrl, readPageIndexConfig,
  type IndexedPageContent, type PageIndexConfig, type PageIndexGrant, type PageIndexIssue, type PageIndexSettings,
} from '../../common/pageIndex'
import { SEMANTIC_CONFIG_KEY, type SemanticResponse } from '../../common/semanticSearch'
import { createPageIndexBackfill, pageIndexTab } from './pageIndexBackfill'
import { setupPageTitleFrames } from './pageTitleFrames'
import { setupPageTitles } from './pageTitles'

const SCRIPT_ID = 'ta-page-index'
const SCRIPT_FILE = 'pageIndexContent.bundle.js'
const ALL_SITES_REQUEST_KEY = 'TA_PAGE_INDEX_ALL_SITES_REQUEST'
const siteRequestKey = (origin: string) => `TA_PAGE_INDEX_SITE_REQUEST:${origin}`
const REQUEST_MS = 5 * 60 * 1000
type PageIndexHooks = {
  active: () => Promise<boolean>
  configure: (config: PageIndexConfig, purge: boolean) => Promise<void>
  capture: (page: IndexedPageContent, config: PageIndexConfig, current: () => boolean) => Promise<boolean>
}
type FrameSender = chrome.runtime.MessageSender & { documentId?: string; documentLifecycle?: string }
type IndexableTab = chrome.tabs.Tab & { id: number; url: string }
type AllSitesRequest = { id: string; until: number }
let hooks: PageIndexHooks | undefined
let settings: Promise<PageIndexConfig> | undefined
let changes = Promise.resolve<unknown>(undefined)
let epoch = 0
let cleanupRequired = false
let backfill: ReturnType<typeof createPageIndexBackfill> | undefined
let pageTitleAccess: ReturnType<typeof setupPageTitles> | undefined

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

function browserOrigin(pattern: string) {
  if (PAGE_INDEX_ALL_ORIGINS.includes(pattern) || pattern === '*://*/*' || pattern === '<all_urls>') return PAGE_INDEX_ALL_SITES
  if (!/^https?:\/\//i.test(pattern) || !pattern.endsWith('/*')) return
  const host = pattern.slice(0, -2)
  const url = pageIndexUrl(host)
  if (url && url.pathname === '/' && !url.search && !url.hash) return url.origin
}

async function refreshGrants(config: PageIndexConfig): Promise<PageIndexGrant[]> {
  const granted = await Promise.all(config.grants.map(async grant => await hasPageOrigin(grant.origin) ? grant : undefined))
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
  const allSites = config.grants.some(grant => grant.origin === PAGE_INDEX_ALL_SITES)
  return {
    enabled: config.enabled,
    allSites,
    origins: config.grants.filter(grant => grant.origin !== PAGE_INDEX_ALL_SITES).map(grant => grant.origin).sort(),
  }
}

async function readAllSitesRequest(): Promise<AllSitesRequest | undefined> {
  const stored = await chrome.storage.session?.get(ALL_SITES_REQUEST_KEY)
  const request = stored?.[ALL_SITES_REQUEST_KEY]
  return request?.forTitles ? undefined : request
}

async function admitAllSites(grants: PageIndexGrant[], pending: AllSitesRequest | undefined) {
  if (!pending || pending.until <= Date.now() || !await hasPageOrigin(PAGE_INDEX_ALL_SITES)) return false
  addAllSitesGrant(grants)
  return true
}

function addAllSitesGrant(grants: PageIndexGrant[]) {
  if (!grants.some(grant => grant.origin === PAGE_INDEX_ALL_SITES)) grants.push({ origin: PAGE_INDEX_ALL_SITES, id: crypto.randomUUID() })
}

const injectMain = (tabId: number) => chrome.scripting.executeScript({ target: { tabId }, files: [SCRIPT_FILE] })

async function injectTab(tabId: number, url: string) {
  if (pageIndexKind(url) !== 'wap') { await injectMain(tabId).catch(() => {}); return }
  // Existing pages can contain frames Chrome cannot inject into. Preserve main-frame coverage in that case.
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: [SCRIPT_FILE] })
    .catch(() => injectMain(tabId).catch(() => {}))
}

function eligibleTab(tab: chrome.tabs.Tab, config: PageIndexConfig): tab is IndexableTab {
  const origin = pageIndexUrl(tab.url)?.origin
  return pageIndexTab(tab) && !!origin && !!pageIndexGrantForOrigin(config.grants, origin)
}

async function syncScripts(config: PageIndexConfig, scan: boolean) {
  if (!chrome.scripting?.getRegisteredContentScripts || !hooks) return
  const active = config.enabled && await hooks.active()
  const scope = settingsView(config)
  const matches = !active ? [] : (scope.allSites ? PAGE_INDEX_ALL_ORIGINS.slice() : scope.origins.map(pageIndexPattern)).sort()
  const [script] = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] })
  if (!active) backfill?.cancel()
  if (!matches.length) {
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
  const candidates = tabs.filter((tab): tab is IndexableTab => eligibleTab(tab, config))
  await backfill?.schedule(candidates.filter(tab => tab.id !== foreground?.id), config.revision)
  const current = candidates.find(tab => tab.id === foreground?.id)
  if (current) void injectTab(current.id, current.url)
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
  if (typeof action !== 'string') return Promise.resolve({ ok: false })
  const allSitesPrompt = ['request-all', 'finish-all', 'decline-all'].includes(action)
  if (!allSitesPrompt && !['status', 'enable', 'disable', 'request-add', 'decline-add', 'add', 'remove', 'use-all', 'remove-all', 'retry'].includes(action)) {
    return Promise.resolve({ ok: false })
  }
  if (action !== 'status') epoch++
  return enqueue(async () => {
    const config = await load()
    const grants = await refreshGrants(config)
    const grantRevoked = grants.length < config.grants.length
    if (action === 'use-all') {
      // This action is sent only on an explicit settings click. Browser access alone never enables indexing.
      if (!await hasPageOrigin(PAGE_INDEX_ALL_SITES)) return { ok: false, pageIndexIssue: 'permission' as const }
      addAllSitesGrant(grants)
      const result = await apply(config, true, grants, true, grantRevoked)
      await chrome.storage.session?.remove?.(ALL_SITES_REQUEST_KEY)
      return result
    }
    if (action === 'retry') return apply(config, config.enabled, grants, true, grantRevoked)
    if (action === 'remove-all' || action === 'disable') {
      await chrome.storage.session?.remove?.(ALL_SITES_REQUEST_KEY)
    }
    if (allSitesPrompt) {
      if (typeof originValue !== 'string' || !/^[\w-]{1,120}$/.test(originValue)) return { ok: false }
      if (action === 'request-all') {
        const pending = { id: originValue, until: Date.now() + REQUEST_MS }
        await chrome.storage.session.set({ [ALL_SITES_REQUEST_KEY]: pending })
        return apply(config, true, grants, !config.enabled, grantRevoked)
      }
      const pending = await readAllSitesRequest()
      const request = pending?.id === originValue ? pending : undefined
      if (action === 'decline-all') {
        if (request) await chrome.storage.session.remove(ALL_SITES_REQUEST_KEY)
        return apply(config, config.enabled, grants, false, grantRevoked)
      }
      if (!config.enabled) return { ok: false, pageIndex: settingsView(config), pageIndexIssue: 'settings' as const }
      const alreadyAllowed = grants.some(grant => grant.origin === PAGE_INDEX_ALL_SITES)
      if (!alreadyAllowed && !await admitAllSites(grants, request)) {
        return { ok: false, pageIndex: settingsView(config), pageIndexIssue: 'permission' as const }
      }
      const result = await apply(config, true, grants, !alreadyAllowed, grantRevoked)
      if (request) await chrome.storage.session.remove(ALL_SITES_REQUEST_KEY)
      return result
    }
    if (action === 'remove-all') {
      const result = await apply(config, config.enabled, grants.filter(grant => grant.origin !== PAGE_INDEX_ALL_SITES), false, true)
      try { await removePermission(PAGE_INDEX_ALL_SITES) } catch { return { ...result, ok: false } }
      return result
    }
    if (['request-add', 'decline-add', 'add', 'remove'].includes(action)) {
      const origin = pageIndexOrigin(originValue)
      if (!origin) return { ok: false }
      const key = siteRequestKey(origin)
      if (action === 'decline-add' || action === 'remove') await chrome.storage.session.remove(key)
      if (action === 'decline-add') return { ok: true, pageIndex: settingsView(config) }
      if (action === 'remove') {
        const result = await apply(config, config.enabled, grants.filter(grant => grant.origin !== origin), false, true)
        try { await removePermission(origin) } catch { return { ...result, ok: false } }
        return result
      }
      if (!await hasPageOrigin(origin)) {
        if (action !== 'request-add') return { ok: false }
        await chrome.storage.session.set({ [key]: Date.now() + REQUEST_MS })
        return { ok: true, pageIndex: settingsView(config) }
      }
      const added = !grants.some(grant => grant.origin === origin)
      if (added) grants.push({ origin, id: crypto.randomUUID() })
      await chrome.storage.session.remove(key)
      return apply(config, config.enabled, grants, added, grantRevoked)
    }
    const enabled = action === 'enable' || action !== 'disable' && config.enabled
    if (action === 'status' && !grantRevoked && !cleanupRequired) {
      const pageIndex = settingsView(config)
      if (!pageIndex.allSites && await hasPageOrigin(PAGE_INDEX_ALL_SITES)) pageIndex.browserAllSites = true
      return { ok: true, pageIndex }
    }
    return apply(config, enabled, grants, action === 'enable', grants.length < config.grants.length)
  })
}

async function documentMatchesUrl(tabId: number, documentId: string, url: string) {
  const target = { tabId, documentIds: [documentId] }
  const [frame] = await chrome.scripting.executeScript({ target, func: () => location.href }).catch(() => [])
  return frame?.result === url
}

async function captureGrants(config: PageIndexConfig, origins: string[]) {
  const grants = Array.from(new Set(origins), origin => pageIndexGrantForOrigin(config.grants, origin))
  if (!grants.every((grant): grant is PageIndexGrant => !!grant)) return
  const all = config.grants.find(grant => grant.origin === PAGE_INDEX_ALL_SITES)
  const requiredOrigins = new Set(grants.map(grant => grant.id === all?.id ? PAGE_INDEX_ALL_SITES : grant.origin))
  if ((await Promise.all(Array.from(requiredOrigins, hasPageOrigin))).every(Boolean)) return grants
}

async function access(sender: FrameSender, visible: boolean, observedUrl?: string) {
  if (!hooks || sender.id !== chrome.runtime.id || sender.tab?.id === undefined || sender.tab.incognito || !sender.url ||
    sender.documentLifecycle && sender.documentLifecycle !== 'active') return
  const frame = Boolean(sender.frameId)
  if (frame && sender.tab.url && pageIndexKind(sender.tab.url) !== 'wap') return
  const source = pageIndexUrl(sender.url)
  const tab = await chrome.tabs.get(sender.tab.id).catch(() => undefined)
  const top = pageIndexUrl(tab?.url)
  if (!source || !top || !tab || tab.incognito) return
  const kind = pageIndexKind(top.href)
  if (frame ? kind !== 'wap' : source.origin !== top.origin) return
  // Chromium can keep the original sender URL after a same-document navigation.
  const verifyTopDocument = !frame && source.href !== top.href
  if (verifyTopDocument && pageIndexUrl(observedUrl)?.href !== top.href) return
  const config = await pageIndexConfig()
  const title = !frame && pageIndexTab(tab) && await pageTitleAccess?.canUpdateTitle(top)
  const indexing = config.enabled && await hooks.active()
  const shouldBeForeground = indexing && tab.active && visible
  const foreground = shouldBeForeground && (typeof tab.windowId !== 'number' || !chrome.windows?.get ||
    (await chrome.windows.get(tab.windowId).catch(() => undefined))?.focused === true)
  const background = indexing && !foreground ? backfill?.authorize(sender.tab.id, tab.url || '') : undefined
  const grants = foreground || background ? await captureGrants(config, [top.origin, source.origin]) : undefined
  if (!grants && !title) return
  if (verifyTopDocument && (!sender.documentId || !await documentMatchesUrl(sender.tab.id, sender.documentId, top.href))) return
  const identifiers = pageIndexIdentifiers(top.href)
  const frameIdentifiers = frame ? pageIndexIdentifiers(source.href) : {}
  if (frame && pageIndexKind(source.href) !== 'wap' && (!identifiers.appid || frameIdentifiers.appid !== identifiers.appid)) return
  if (Object.keys(frameIdentifiers).some(key => identifiers[key] !== undefined && identifiers[key] !== frameIdentifiers[key])) return
  return { config, grants, source: frame ? source : top, top, frame, kind, background: grants ? background : undefined, title, identifiers: { ...identifiers, ...frameIdentifiers } }
}

async function receive(message: { type: string; visible?: boolean; url?: string; tabUrl?: string; summary?: unknown; titleCache?: true | { label?: unknown } }, sender: FrameSender) {
  const observedAt = Date.now()
  const currentEpoch = epoch
  const page = await access(sender, message.visible === true, message.url)
  if (!page) return { ok: false, stop: true }
  const canIndex = currentEpoch === epoch && (!page.background || page.background())
  if (message.type === PAGE_INDEX_READY) {
    const index = !!page.grants && canIndex
    if (!index && !page.title) return { ok: false }
    const cache = page.title && pageIndexUrl(message.url)?.href === page.top.href ? pageTitleAccess?.cache : undefined
    const cachedTitle = message.titleCache === true ? await cache?.lookup(page.top) : undefined
    if (message.titleCache && message.titleCache !== true) {
      const label = pageIndexText(message.titleCache.label, 80)
      if (label) await cache?.remember(page.top, label)
    }
    return { ok: true, kind: page.kind, tabUrl: page.top.href, backfill: index && !!page.background,
      ...(page.title ? { title: true } : {}), ...(cachedTitle ? { cachedTitle } : {}), ...(!index ? { index: false } : {}) }
  }
  if (!canIndex || !hooks || !page.grants) return { ok: false }
  if (pageIndexUrl(message.url)?.href !== page.source.href || page.frame && message.tabUrl !== page.top.href) return { ok: false, restart: true }
  const evidence = pageIndexDocument(message.summary, page.kind)
  if (!evidence) { backfill?.completed(sender.tab!.id!); return { ok: true } }
  if (page.frame) {
    if (!sender.documentId) return { ok: false }
    if (!await documentMatchesUrl(sender.tab!.id!, sender.documentId, page.source.href)) return { ok: false, restart: true }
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
  pageTitleAccess = setupPageTitles(SCRIPT_FILE, injectMain)
  setupPageTitleFrames(SCRIPT_FILE, pageTitleAccess.canUpdateTitle, pageTitleAccess.cache)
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
        const key = siteRequestKey(origin)
        const until = (await chrome.storage.session.get(key))[key]
        if (typeof until !== 'number') continue
        await chrome.storage.session.remove(key)
        if (until > Date.now() && !grants.some(grant => grant.origin === origin) && await hasPageOrigin(origin)) grants.push({ origin, id: crypto.randomUUID() })
      }
      const pending = startup || added.includes(PAGE_INDEX_ALL_SITES) ? await readAllSitesRequest() : undefined
      const allAccepted = config.enabled && await admitAllSites(grants, pending)
      if (config.revision || grants.length) {
        await apply(config, config.enabled, grants, startup || added.length > 0, startup || removed.length > 0 || grants.length < config.grants.length)
      } else if (startup) await syncScripts(config, false)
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
      const tab = await chrome.tabs.get(tabId)
      if (tab.active && eligibleTab(tab, config) && config.enabled && await callbacks.active()) {
        await injectTab(tabId, tab.url)
      }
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
