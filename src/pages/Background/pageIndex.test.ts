import assert from 'node:assert/strict'
import test from 'node:test'
import { PAGE_INDEX_ALL_ORIGINS, PAGE_INDEX_ALL_SITES, PAGE_INDEX_CAPTURE, PAGE_INDEX_CONFIG_KEY, PAGE_INDEX_READY, type IndexedPageContent, type PageIndexConfig } from '../../common/pageIndex.ts'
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
  let script: any
  let failIndex = false, failScripts = false
  ;(globalThis as any).chrome = {
    runtime: { id: 'test-extension', onMessage: messages },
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
      getRegisteredContentScripts: async () => {
        if (failScripts) throw new Error('native script registration error')
        return script ? [script] : []
      },
      registerContentScripts: async ([desired]: any[]) => { script = desired },
      updateContentScripts: async ([desired]: any[]) => { script = desired },
      unregisterContentScripts: async () => { script = undefined },
      executeScript: async ({ target }: any) => [{ result: documents.get(target.documentIds?.[0]) }],
    },
    tabs: { query: async () => Array.from(tabs.values()), get: async (id: number) => tabs.get(id) },
  }
  t.after(() => { (globalThis as any).chrome = originalChrome })
  setupPageIndex({
    active: async () => true,
    configure: async (config, purge) => {
      configurations.push({ config, purge })
      if (failIndex) throw new Error('local index unavailable')
    },
    capture: async (record, _config, current) => { assert.equal(current(), true); captures.push(record); return true },
  })
  const send = (type: string, sender: object, value: object = {}) =>
    new Promise<any>(resolve => messages.emit({ type, visible: true, ...value }, sender, resolve))
  const top = { id: 'test-extension', frameId: 0, url: pre, tab: tabs.get(1) }
  const inner = { ...top, frameId: 2, url: frame, documentId: 'frame-document', documentLifecycle: 'active' }
  assert.deepEqual((await controlPageIndex('status', undefined)).pageIndex, { enabled: false, origins: [], allSites: false })
  assert.equal((await send(PAGE_INDEX_READY, top)).ok, false)
  assert.equal((await controlPageIndex('add', pre)).ok, false, 'settings cannot grant a site without browser consent')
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
  const otherUrl = 'https://another.example.com/article'
  tabs.set(2, { id: 2, url: otherUrl, incognito: false, active: true })
  const other = { ...top, url: otherUrl, tab: tabs.get(2) }
  assert.deepEqual(await send(PAGE_INDEX_READY, other), { ok: true, kind: 'web', tabUrl: otherUrl, backfill: false })
  assert.equal((await send(PAGE_INDEX_CAPTURE, other, { url: otherUrl, summary: { detail: '可见的短摘要' } })).ok, true)
  assert.deepEqual(captures.at(-1)?.sources, [{ origin: new URL(otherUrl).origin, id: local[PAGE_INDEX_CONFIG_KEY].grants.find((grant: any) =>
    grant.origin === PAGE_INDEX_ALL_SITES).id }])
  assert.equal((await controlPageIndex('remove-all', undefined)).pageIndex?.allSites, false)
  await pageIndexConfig()
  assert.equal((await send(PAGE_INDEX_READY, other)).ok, false)
  assert.equal(browserGrants.size, 0)
})
