import assert from 'node:assert/strict'
import test from 'node:test'
import { PAGE_INDEX_ALL_ORIGINS, PAGE_INDEX_ALL_SITES, PAGE_INDEX_CAPTURE, PAGE_INDEX_CONFIG_KEY, PAGE_INDEX_READY, pageIndexKey, type IndexedPageContent, type PageIndexConfig } from '../../common/pageIndex.ts'
import { PAGE_TITLE_CONFIG_KEY, PAGE_TITLE_CONTROL, PAGE_TITLE_REFRESH, pageTitlePatterns } from '../../common/pageTitles.ts'
import { controlPageIndex, pageIndexConfig, setupPageIndex } from './pageIndex.ts'

function event() {
  const listeners: Array<(...args: any[]) => void> = []
  return { addListener: (listener: (...args: any[]) => void) => listeners.push(listener), emit: (...args: any[]) => listeners.forEach(listener => listener(...args)) }
}

test('settings grant exact sites, and cross-origin WAP summaries require both live grants', async t => {
  const originalChrome = (globalThis as any).chrome
  const parent = 'https://wap.example.com'
  const child = 'https://frame.example.com'
  const pre = parent + '/workbench?appId=42&flowId=3&envId=7'
  const frame = child + '/pipeline?appId=42&flowId=3&envId=7'
  const browserGrants = new Set<string>()
  const local: Record<string, any> = {}
  const session: Record<string, any> = {}
  const added = event(), removed = event(), localChanged = event(), messages = event()
  const tabs = new Map([[1, { id: 1, url: pre, incognito: false, active: true }]])
  const documents = new Map([['frame-document', frame]])
  const captures: IndexedPageContent[] = []
  const configurations: Array<{ config: PageIndexConfig; purge: boolean }> = []
  const injectedTabs: number[] = []
  const refreshedTitles: number[] = []
  let script: any, titleScript: any
  let failIndex = false, failScripts = false, semanticEnabled = true
  ;(globalThis as any).chrome = {
    runtime: { id: 'test-extension', getURL: (path: string) => `chrome-extension://test-extension/${path}`, onMessage: messages },
    storage: { local: { get: async (key: string) => ({ [key]: structuredClone(local[key]) }), set: async (values: object) => {
      Object.entries(values).forEach(([key, value]) => {
        const oldValue = local[key]
        local[key] = structuredClone(value)
        localChanged.emit({ [key]: { oldValue, newValue: value } }, 'local')
      })
    } }, session: { get: async (key: string) => ({ [key]: structuredClone(session[key]) }),
      set: async (value: object) => { Object.assign(session, structuredClone(value)) },
      remove: async (key: string) => { delete session[key] },
    }, onChanged: localChanged },
    permissions: { contains: ({ origins }: { origins: string[] }, callback: (granted: boolean) => void) =>
      callback(origins.every(origin => browserGrants.has(origin) || browserGrants.has(origin.split('//')[0] + '//*/*'))),
      remove: ({ origins }: { origins: string[] }, callback: (done: boolean) => void) => {
        origins.forEach(origin => browserGrants.delete(origin))
        removed.emit({ origins }); callback(true)
      }, onAdded: added, onRemoved: removed },
    scripting: {
      getRegisteredContentScripts: async ({ ids }: { ids: string[] }) => {
        if (ids.includes('ta-page-titles')) return titleScript ? [titleScript] : []
        if (failScripts) throw new Error('native script registration error')
        return script ? [script] : []
      },
      registerContentScripts: async ([desired]: any[]) => {
        if (desired.id === 'ta-page-titles') titleScript = desired
        else script = desired
      },
      updateContentScripts: async ([desired]: any[]) => {
        if (desired.id === 'ta-page-titles') titleScript = { ...titleScript, ...desired }
        else script = desired
      },
      unregisterContentScripts: async ({ ids }: { ids: string[] }) => {
        if (ids.includes('ta-page-titles')) titleScript = undefined
        else script = undefined
      },
      executeScript: async ({ target, files }: any) => {
        if (files) injectedTabs.push(target.tabId)
        return [{ result: documents.get(target.documentIds?.[0]) }]
      },
    },
    tabs: {
      query: async () => Array.from(tabs.values()), get: async (id: number) => tabs.get(id),
      sendMessage: (id: number, message: { type: string }, _options: object, done: () => void) => {
        assert.equal(message.type, PAGE_TITLE_REFRESH)
        refreshedTitles.push(id)
        done()
      },
    },
  }
  t.after(() => { (globalThis as any).chrome = originalChrome })
  setupPageIndex({
    active: async () => semanticEnabled,
    configure: async (config, purge) => {
      configurations.push({ config, purge })
      if (failIndex) throw new Error('local index unavailable')
    },
    capture: async (record, _config, current) => { assert.equal(current(), true); captures.push(record); return true },
  })
  const send = (type: string, sender: object, value: object = {}) =>
    new Promise<any>(resolve => messages.emit({ type, visible: true, ...value }, sender, resolve))
  const titleSettings = { id: 'test-extension', url: 'chrome-extension://test-extension/sidepanel.html', frameId: 0 }
  const title = (action: string, domain?: string, requestId?: string) => send(PAGE_TITLE_CONTROL, titleSettings, { action, domain, requestId })
  const top = { id: 'test-extension', frameId: 0, url: pre, tab: tabs.get(1) }
  const inner = { ...top, frameId: 2, url: frame, documentId: 'frame-document', documentLifecycle: 'active' }
  assert.deepEqual((await controlPageIndex('status', undefined)).pageIndex, { enabled: false, origins: [], allSites: false })
  assert.equal((await send(PAGE_INDEX_READY, top)).ok, false)
  assert.equal((await controlPageIndex('add', pre)).ok, false, 'settings cannot grant a site without browser consent')
  await controlPageIndex('request-add', pre)
  browserGrants.add(parent + '/*')
  added.emit({ origins: [parent + '/*'] })
  assert.deepEqual((await controlPageIndex('status', undefined)).pageIndex?.origins, [parent])
  assert.equal(script, undefined, 'the switch is an independent opt-in')
  assert.equal((await controlPageIndex('enable', undefined)).ok, true)
  assert.deepEqual(script.matches, [parent + '/*'])
  assert.deepEqual(await send(PAGE_INDEX_READY, top), { ok: true, kind: 'wap', tabUrl: pre, backfill: false })
  assert.equal((await send(PAGE_INDEX_READY, top, { visible: false })).ok, false)
  assert.equal((await send(PAGE_INDEX_READY, { ...top, tab: { id: 1, incognito: true } })).ok, false)
  assert.equal((await send(PAGE_INDEX_READY, { ...top, id: 'external' })).ok, false)
  assert.equal((await send(PAGE_INDEX_READY, inner)).ok, false)

  browserGrants.add(child + '/*')
  added.emit({ origins: [child + '/*'] })
  assert.equal((await controlPageIndex('add', frame)).ok, true)
  assert.deepEqual(script.matches, [child + '/*', parent + '/*'])
  assert.equal(script.allFrames, true)
  assert.equal((await send(PAGE_INDEX_READY, { ...inner, url: frame.replace('appId=42', 'appId=99') })).ok, false)
  const capture = { url: frame, tabUrl: pre, summary: { entity: '营销中心', environment: '预发', status: '待部署' } }
  assert.equal((await send(PAGE_INDEX_CAPTURE, { ...inner, documentId: 'old-document' }, capture)).ok, false)
  assert.equal((await send(PAGE_INDEX_CAPTURE, inner, capture)).ok, true)
  assert.match(captures[0].document, /营销中心/)
  assert.deepEqual(captures[0].sources.map(source => source.origin), [parent, child])
  assert.deepEqual(captures[0].identifiers, { appid: '42', flowid: '3', envid: '7' })
  assert.equal(captures[0].environment, 'pre')
  assert.equal(captures[0].key.includes('appId'), false)
  assert.equal((await send(PAGE_INDEX_READY, { ...inner, url: child + '/widget/room' })).ok, false, 'an authorized widget is not the current WAP workbench')

  browserGrants.delete(child + '/*')
  removed.emit({ origins: [child + '/*'] })
  await pageIndexConfig()
  assert.deepEqual(script.matches, [parent + '/*'])
  assert.equal(configurations.at(-1)?.purge, true)
  assert.equal((await send(PAGE_INDEX_CAPTURE, inner, capture)).ok, false)
  assert.equal(captures.length, 1)

  assert.equal((await controlPageIndex('remove', parent)).ok, true)
  await pageIndexConfig()
  assert.equal(script, undefined)
  assert.deepEqual(local[PAGE_INDEX_CONFIG_KEY].grants, [])
  assert.equal(browserGrants.size, 0)

  await controlPageIndex('request-all', 'first-prompt')
  assert.equal((await controlPageIndex('finish-all', 'first-prompt')).ok, false, 'the app cannot authorize itself')
  assert.equal((await controlPageIndex('decline-all', 'first-prompt')).pageIndex?.allSites, false)
  assert.equal((await controlPageIndex('use-all', undefined)).pageIndexIssue, 'permission')
  await controlPageIndex('disable', undefined)
  PAGE_INDEX_ALL_ORIGINS.forEach(origin => browserGrants.add(origin))
  added.emit({ origins: PAGE_INDEX_ALL_ORIGINS })
  await pageIndexConfig()
  assert.deepEqual((await controlPageIndex('status', undefined)).pageIndex, {
    enabled: false, origins: [], allSites: false, browserAllSites: true,
  }, 'existing browser access is visible but does not opt the user in')
  assert.equal((await send(PAGE_INDEX_READY, top)).ok, false)
  assert.equal((await controlPageIndex('enable-title', PAGE_INDEX_ALL_SITES)).ok, false)
  assert.equal((await controlPageIndex('use-all', undefined)).pageIndex?.allSites, true, 'a current settings click reuses native access')
  assert.deepEqual(script.matches, PAGE_INDEX_ALL_ORIGINS.slice().sort())

  failIndex = true
  const indexFailure = await controlPageIndex('retry', undefined)
  assert.equal(indexFailure.pageIndexIssue, 'index')
  assert.equal(indexFailure.pageIndex?.allSites, true, 'index errors must not lose native access')
  failIndex = false
  failScripts = true
  assert.equal((await controlPageIndex('retry', undefined)).pageIndexIssue, 'capture')
  failScripts = false
  assert.equal((await controlPageIndex('retry', undefined)).ok, true)

  await controlPageIndex('remove-all', undefined)
  await pageIndexConfig()
  await controlPageIndex('request-all', 'second-prompt')
  PAGE_INDEX_ALL_ORIGINS.forEach(origin => browserGrants.add(origin))
  added.emit({ origins: PAGE_INDEX_ALL_ORIGINS })
  await pageIndexConfig()
  assert.deepEqual(script.matches, PAGE_INDEX_ALL_ORIGINS.slice().sort(), 'the browser event applies consent even if the popup closes')
  assert.equal((await controlPageIndex('finish-all', 'second-prompt')).ok, true)
  assert.deepEqual((await controlPageIndex('status', undefined)).pageIndex, { enabled: true, origins: [], allSites: true })
  const otherOrigin = 'https://another.example.com'
  const otherUrl = otherOrigin + '/article'
  tabs.set(2, { id: 2, url: otherUrl, incognito: false, active: true })
  const other = { ...top, url: otherUrl, tab: tabs.get(2) }
  assert.deepEqual(await send(PAGE_INDEX_READY, other), { ok: true, kind: 'web', tabUrl: otherUrl, backfill: false })
  assert.equal((await title('request-add', 'another.example.com', 'pre-granted')).ok, true)
  assert.deepEqual(local[PAGE_TITLE_CONFIG_KEY], { enabled: false, domains: ['another.example.com'], cacheHours: 24 })
  assert.equal((await send(PAGE_INDEX_READY, other)).title, undefined)
  assert.equal((await title('enable')).ok, true)
  assert.deepEqual(await send(PAGE_INDEX_READY, other), { ok: true, kind: 'web', tabUrl: otherUrl, backfill: false, title: true })
  assert.equal((await send(PAGE_INDEX_CAPTURE, other, { url: otherUrl, summary: { detail: '可见的短摘要' } })).ok, true)
  assert.deepEqual(captures.at(-1)?.sources, [{ origin: new URL(otherUrl).origin, id: local[PAGE_INDEX_CONFIG_KEY].grants.find((grant: any) =>
    grant.origin === PAGE_INDEX_ALL_SITES).id }])

  const routeUrl = 'https://another.example.com/details'
  const originalDocument = { ...other, documentId: 'top-document', documentLifecycle: 'active' }
  const originalTab = tabs.get(2)!
  tabs.set(2, { ...originalTab, url: routeUrl })
  documents.set('top-document', routeUrl)
  assert.equal((await send(PAGE_INDEX_READY, originalDocument, { url: otherUrl })).ok, false)
  assert.equal((await send(PAGE_INDEX_READY, other, { url: routeUrl })).ok, false)
  assert.equal((await send(PAGE_INDEX_READY, { ...originalDocument, documentId: 'old-document' }, { url: routeUrl })).ok, false)
  assert.equal((await send(PAGE_INDEX_READY, { ...originalDocument, url: parent }, { url: routeUrl })).ok, false)
  assert.deepEqual(await send(PAGE_INDEX_READY, originalDocument, { url: routeUrl }), {
    ok: true, kind: 'web', tabUrl: routeUrl, backfill: false, title: true,
  })
  assert.equal((await send(PAGE_INDEX_CAPTURE, originalDocument, { url: routeUrl, summary: { entity: '站内切换后的页面' } })).ok, true)
  assert.equal(captures.at(-1)?.key, await pageIndexKey(routeUrl))
  tabs.set(2, originalTab)

  const backgroundUrl = otherOrigin + '/dashboard'
  tabs.set(4, { id: 4, url: backgroundUrl, incognito: false, active: false })
  const background = { ...top, url: backgroundUrl, tab: tabs.get(4) }
  semanticEnabled = false
  await controlPageIndex('disable', undefined)
  assert.equal(script, undefined)
  assert.deepEqual(titleScript.matches, pageTitlePatterns('another.example.com'))
  for (const sender of [other, background]) {
    assert.deepEqual(await send(PAGE_INDEX_READY, sender, { visible: false }), {
      ok: true, kind: 'web', tabUrl: sender.url, backfill: false, index: false, title: true,
    })
  }
  assert.equal((await send(PAGE_INDEX_READY, top)).ok, false, 'browser-wide access does not enable other domains')
  assert.equal((await send(PAGE_INDEX_READY, { ...background, tab: { id: 4, incognito: true } })).ok, false)
  assert.equal((await title('disable')).ok, true)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(refreshedTitles, [2, 4])
  assert.deepEqual(local[PAGE_TITLE_CONFIG_KEY], { enabled: false, domains: ['another.example.com'], cacheHours: 24 })
  assert.equal(titleScript, undefined)
  assert.equal((await send(PAGE_INDEX_READY, other)).ok, false)
  assert.equal(browserGrants.size, PAGE_INDEX_ALL_ORIGINS.length)
  assert.equal((await title('request-add', PAGE_INDEX_ALL_SITES, 'invalid-global')).ok, false)
  assert.equal((await controlPageIndex('request-all-titles', 'old-global-action')).ok, false)
  assert.equal((await title('enable')).ok, true)
  assert.equal((await send(PAGE_INDEX_READY, background)).title, true)
  assert.equal((await title('remove', 'another.example.com')).ok, true)
  assert.equal((await send(PAGE_INDEX_READY, other)).ok, false)
  assert.deepEqual(local[PAGE_TITLE_CONFIG_KEY], { enabled: true, domains: [], cacheHours: 24 })
  await controlPageIndex('remove-all', undefined)
  assert.equal(browserGrants.size, 0)

  const domain = 'qi.ele.me'
  const consoleUrl = 'https://qi.ele.me/agents'
  tabs.set(3, { id: 3, url: consoleUrl, active: false, incognito: false })
  const titleTab = { ...top, url: consoleUrl, tab: tabs.get(3) }
  assert.equal((await title('request-add', domain, 'denied')).ok, true)
  assert.equal((await title('finish-add', domain, 'denied')).ok, false)
  assert.equal((await title('decline-add', domain, 'denied')).ok, true)
  assert.deepEqual(local[PAGE_TITLE_CONFIG_KEY].domains, [])
  await title('request-add', domain, 'first-site-prompt')
  for (const pattern of pageTitlePatterns(domain)) {
    browserGrants.add(pattern)
    added.emit({ origins: [pattern] })
  }
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(local[PAGE_TITLE_CONFIG_KEY].domains, [domain], 'native consent survives a popup closing before the callback')
  assert.equal((await title('finish-add', domain, 'first-site-prompt')).ok, true)
  assert.equal((await title('request-add', domain, 'duplicate')).ok, true)
  assert.deepEqual(local[PAGE_TITLE_CONFIG_KEY].domains, [domain])
  assert.deepEqual((await pageIndexConfig()).grants, [], 'title-only permission does not opt the website into indexing')
  assert.equal(script, undefined)
  assert.deepEqual(titleScript.matches, pageTitlePatterns(domain))
  assert.ok(injectedTabs.includes(3), 'existing tabs receive the title watcher')
  assert.deepEqual(await send(PAGE_INDEX_READY, titleTab, { visible: false }), {
    ok: true, kind: 'web', tabUrl: consoleUrl, backfill: false, index: false, title: true,
  })
  assert.equal((await send(PAGE_INDEX_READY, { ...titleTab, frameId: 1, url: consoleUrl + '/frame' })).ok, false)
  assert.equal((await send(PAGE_INDEX_CAPTURE, titleTab, { url: consoleUrl, summary: { detail: '只更新标签标题' } })).ok, false)
  const saveTitle = { url: consoleUrl, titleCache: { label: '智能体管理' } }
  const readTitle = { url: consoleUrl, titleCache: true }
  assert.equal((await send(PAGE_INDEX_READY, titleTab, { ...saveTitle, url: consoleUrl + '/stale' })).ok, true)
  assert.equal((await send(PAGE_INDEX_READY, titleTab, readTitle)).cachedTitle, undefined)
  assert.equal((await send(PAGE_INDEX_READY, titleTab, saveTitle)).ok, true)
  assert.equal((await send(PAGE_INDEX_READY, titleTab, readTitle)).cachedTitle.label, '智能体管理')
  assert.equal((await send(PAGE_TITLE_CONTROL, titleSettings, { action: 'set-cache-hours', cacheHours: -1 })).ok, false)
  assert.equal((await send(PAGE_TITLE_CONTROL, titleSettings, { action: 'set-cache-hours', cacheHours: 0 })).ok, true)
  assert.deepEqual(local[PAGE_TITLE_CONFIG_KEY], { enabled: true, domains: [domain], cacheHours: 0 })
  assert.equal((await send(PAGE_INDEX_READY, titleTab, readTitle)).cachedTitle, undefined)
  browserGrants.delete(`https://${domain}/*`)
  removed.emit({ origins: [`https://${domain}/*`] })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(local[PAGE_TITLE_CONFIG_KEY].domains, [])
  assert.equal(titleScript, undefined)
  assert.equal((await send(PAGE_INDEX_READY, titleTab, readTitle)).ok, false)
})
