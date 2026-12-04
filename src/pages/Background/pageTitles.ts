import { hasPageOrigin, hasPageOrigins, pageIndexUrl } from '../../common/pageIndex'
import { PAGE_TITLE_CONFIG_KEY, PAGE_TITLE_CONTROL, PAGE_TITLE_REFRESH, isPageTitleCacheHours, pageTitleDomain, pageTitleDomains, pageTitlePatterns, readPageTitleConfig, type PageTitleConfig } from '../../common/pageTitles'
import { injectWithTimeout, pageIndexTab } from './pageIndexBackfill'
import { createPageTitleCache } from './pageTitleCache'

const SCRIPT_ID = 'ta-page-titles'
const REQUESTS_KEY = 'TA_PAGE_TITLE_REQUESTS'
const REQUEST_MS = 5 * 60 * 1000
type DomainRequest = { domain: string; id: string; until: number }
type TitleMessage = { action?: unknown; domain?: unknown; requestId?: unknown; cacheHours?: unknown }

function hasDomainPermission(domain: string) {
  return hasPageOrigins(pageTitlePatterns(domain))
}

export function setupPageTitles(scriptFile: string, inject: (tabId: number) => Promise<unknown>) {
  let config = readPageTitleConfig()
  const cache = createPageTitleCache(async () => (await config).cacheHours)
  let changes = Promise.resolve<unknown>(undefined)

  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const next = changes.then(operation)
    changes = next.catch(() => {})
    return next
  }

  async function syncScripts(domains: string[]) {
    const matches = domains.flatMap(pageTitlePatterns).sort()
    const [registered] = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] })
    if (!matches.length) {
      if (registered) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] })
    } else if (!registered) {
      await chrome.scripting.registerContentScripts([{ id: SCRIPT_ID, matches, js: [scriptFile], runAt: 'document_idle' }])
    } else if (registered.matches?.slice().sort().join() !== matches.join()) {
      await chrome.scripting.updateContentScripts([{ id: SCRIPT_ID, matches }])
    }
  }

  async function updateOpenTabs(domains: string[], enabled: boolean) {
    if (!domains.length) return
    const tabs = await chrome.tabs.query({ url: domains.flatMap(pageTitlePatterns) })
    const targets = tabs.filter(tab => pageIndexTab(tab) && domains.includes(pageIndexUrl(tab.url)?.hostname || ''))
    for (let index = 0; index < targets.length; index += 4) {
      await injectWithTimeout(Promise.allSettled(targets.slice(index, index + 4).map(tab => {
        if (enabled) return inject(tab.id!)
        return new Promise<void>(resolve => {
          chrome.tabs.sendMessage(tab.id!, { type: PAGE_TITLE_REFRESH }, { frameId: 0 }, () => {
            void chrome.runtime.lastError
            resolve()
          })
        })
      })))
    }
  }

  async function apply(next: PageTitleConfig, startup = false) {
    const previous = await config
    const before = previous.enabled ? previous.domains : []
    const after = next.enabled ? next.domains : []
    await syncScripts(after)
    if (previous.enabled !== next.enabled || previous.domains.join() !== next.domains.join()) {
      try {
        await chrome.storage.local.set({ [PAGE_TITLE_CONFIG_KEY]: next })
        config = Promise.resolve(next)
      } catch (error) {
        await syncScripts(before).catch(() => {})
        throw error
      }
    }
    void updateOpenTabs(before.filter(domain => !after.includes(domain)), false).catch(() => {})
    void updateOpenTabs(startup ? after : after.filter(domain => !before.includes(domain)), true).catch(() => {})
  }

  async function requests(): Promise<DomainRequest[]> {
    return (await chrome.storage.session.get(REQUESTS_KEY))[REQUESTS_KEY] || []
  }

  function saveRequests(value: DomainRequest[]) {
    return chrome.storage.session.set({ [REQUESTS_KEY]: value })
  }

  function control({ action, domain: value, requestId, cacheHours }: TitleMessage) {
    return enqueue(async () => {
      const current = await config
      if (action === 'set-cache-hours') {
        if (!isPageTitleCacheHours(cacheHours)) return false
        if (cacheHours !== current.cacheHours) {
          const next = { ...current, cacheHours }
          await chrome.storage.local.set({ [PAGE_TITLE_CONFIG_KEY]: next })
          config = Promise.resolve(next)
          if (next.enabled) void updateOpenTabs(next.domains, false).catch(() => {})
        }
        return true
      }
      if (action === 'enable' || action === 'disable') {
        await apply({ ...current, enabled: action === 'enable' })
        return true
      }
      const domain = pageTitleDomain(value)
      if (!domain || domain !== value) return false
      const pending = await requests()
      const remaining = pending.filter(request => request.domain !== domain && request.until > Date.now())
      if (action === 'remove') {
        await saveRequests(remaining)
        await apply({ ...current, domains: current.domains.filter(host => host !== domain) })
        return true
      }
      if (typeof requestId !== 'string' || !/^[\w-]{1,120}$/.test(requestId)) return false
      if (action === 'request-add') {
        if (current.domains.includes(domain)) return true
        if (!await hasDomainPermission(domain)) {
          await saveRequests([...remaining, { domain, id: requestId, until: Date.now() + REQUEST_MS }])
          return true
        }
      } else {
        if (action === 'finish-add' && current.domains.includes(domain)) return true
        if (!pending.some(request => request.domain === domain && request.id === requestId && request.until > Date.now())) return false
        if (action === 'decline-add') { await saveRequests(remaining); return true }
        if (action !== 'finish-add' || !await hasDomainPermission(domain)) return false
      }
      await apply({ ...current, domains: pageTitleDomains([...current.domains, domain]) })
      await saveRequests(remaining)
      return true
    })
  }

  chrome.runtime.onMessage?.addListener((message, sender, respond) => {
    if (message?.type !== PAGE_TITLE_CONTROL) return false
    const page = sender.url?.split(/[?#]/, 1)[0]
    if (sender.id !== chrome.runtime.id || sender.frameId || sender.tab?.incognito ||
      !['popup.html', 'sidepanel.html'].some(path => page === chrome.runtime.getURL(path))) return false
    void control(message).then(ok => respond({ ok }), () => respond({ ok: false }))
    return true
  })

  function reconcile(startup = false) {
    void enqueue(async () => {
      const current = await config
      const pending = await requests()
      const granted: string[] = []
      const waiting: DomainRequest[] = []
      for (const request of pending) {
        if (request.until <= Date.now()) continue
        if (await hasDomainPermission(request.domain)) granted.push(request.domain)
        else waiting.push(request)
      }
      const active = await Promise.all(current.domains.map(async domain => await hasDomainPermission(domain) ? domain : undefined))
      const domains = pageTitleDomains([...granted, ...active])
      if (startup || domains.join() !== current.domains.join()) await apply({ ...current, domains }, startup)
      if (!startup && current.enabled) {
        void updateOpenTabs(domains.filter(domain => current.domains.includes(domain)), false).catch(() => {})
      }
      if (waiting.length !== pending.length) await saveRequests(waiting)
    }).catch(() => {})
  }

  chrome.permissions?.onAdded?.addListener(() => reconcile())
  chrome.permissions?.onRemoved?.addListener(() => reconcile())
  reconcile(true)

  async function canUpdateTitle(url: URL) {
    const current = await config
    return current.enabled && current.domains.includes(url.hostname) && await hasPageOrigin(url.origin)
  }
  return { canUpdateTitle, cache }
}
