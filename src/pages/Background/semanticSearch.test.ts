import assert from 'node:assert/strict'
import test from 'node:test'
import { controlSemantic, querySemantic, semanticPageLabels, semanticStatus, setupSemanticSearch } from './semanticSearch.ts'
import { emptySemanticStatus, SEMANTIC_CONFIG_KEY, SEMANTIC_HOST, SEMANTIC_RUNTIME_VERSION } from '../../common/semanticSearch.ts'
import { PAGE_INDEX_CONFIG_KEY } from '../../common/pageIndex.ts'

function event() { const listeners: Array<(...args: any[]) => void> = []; return { addListener: (listener: (...args: any[]) => void) => listeners.push(listener), emit: (...args: any[]) => listeners.forEach(listener => listener(...args)) } }
async function until(check: () => boolean | Promise<boolean>) { const start = Date.now(); while (!await check()) { if (Date.now() - start > 2000) throw new Error('Timed out'); await new Promise(resolve => setTimeout(resolve, 3)) } }

test('semantic service is opt-in, serializes controls, cleans paused sources and never restarts indexing after disable', async t => {
  const previous = (globalThis as any).chrome
  const grant = { origin: 'https://work.example', id: 'grant-1' }
  const stored: Record<string, any> = { [PAGE_INDEX_CONFIG_KEY]: { enabled: true, revision: 1, grants: [grant] } }
  const messages: any[] = []
  let exists = false, creates = 0, reads = 0, startupFailures = 2
  let granted = true, delayLabels = false
  let releaseLabels: (() => void) | undefined
  let status = emptySemanticStatus(true)
  let hostVersion: number | undefined = SEMANTIC_RUNTIME_VERSION
  const chrome = {
    runtime: { getURL: (value: string) => 'chrome-extension://test/' + value, getContexts: async () => exists ? [{}] : [], sendMessage: async (message: any) => {
      assert.equal(message.type, SEMANTIC_HOST); messages.push(message)
      if (message.action === 'status' && startupFailures > 0) { startupFailures--; throw new Error('Receiving end does not exist') }
      if (message.action === 'sync') status = { ...status, phase: 'ready', indexed: message.snapshot.items.length, total: message.snapshot.items.length, lastUpdatedAt: 1234 }
      if (message.action === 'clear') status = emptySemanticStatus()
      if (message.action === 'query') return { ok: true, status, hits: [], runtimeVersion: hostVersion }
      if (message.action === 'page-labels') {
        const result = { ok: true, pageLabels: { 'tab:1': '工作台 · 成员' }, runtimeVersion: hostVersion }
        if (delayLabels) return new Promise(resolve => { releaseLabels = () => resolve(result) })
        return result
      }
      return { ok: true, status, runtimeVersion: hostVersion }
    } },
    storage: { local: { get: async (key: string) => ({ [key]: stored[key] }), set: async (value: object) => { Object.assign(stored, value) } } },
    permissions: { contains: (_value: object, callback: (value: boolean) => void) => callback(granted), onRemoved: event() },
    offscreen: { createDocument: async () => { creates++; exists = true; hostVersion = SEMANTIC_RUNTIME_VERSION; status = emptySemanticStatus(true) }, closeDocument: async () => { exists = false } },
    tabs: { onCreated: event(), onUpdated: event(), onRemoved: event() }, tabGroups: { onUpdated: event() },
    bookmarks: { onCreated: event(), onChanged: event(), onMoved: event(), onRemoved: event() }, history: { onVisited: event(), onVisitRemoved: event() },
  }
  ;(globalThis as any).chrome = chrome
  t.after(async () => { await controlSemantic('disable'); (globalThis as any).chrome = previous })
  setupSemanticSearch(async () => { reads++; return { items: [{ key: 'tab:1', id: '1', kind: 'tab', title: '发布工作台', url: 'https://work.example/app?appId=1' }], authoritative: ['tab', 'history', 'bookmark'] } })
  assert.equal((await semanticStatus()).status?.enabled, false)
  assert.equal(creates, 0); assert.equal(reads, 0)
  assert.deepEqual((await querySemantic('我要发版', 'all')).hits, [])
  assert.equal((await controlSemantic('invalid')).ok, false)
  await controlSemantic('enable'); await until(() => messages.some(message => message.action === 'sync'))
  assert.equal(creates, 1); assert.equal(stored[SEMANTIC_CONFIG_KEY].enabled, true)
  await querySemantic('我要发版', 'all'); assert.ok(messages.some(message => message.action === 'query'))
  assert.equal((await querySemantic('x'.repeat(161), 'all')).ok, false)
  assert.equal((await querySemantic('我要发版', 'other')).ok, false)
  hostVersion = undefined; status = { ...status, phase: 'error', error: 'storage' }
  const oldSyncs = messages.filter(message => message.action === 'sync').length
  await semanticStatus()
  await until(() => messages.filter(message => message.action === 'sync').length > oldSyncs)
  assert.equal(creates, 2, 'an older host must be replaced and its data synchronized again')
  assert.equal((await semanticStatus()).status?.phase, 'ready')
  const target = { key: 'tab:1', title: 'WAP', url: 'https://work.example/app?appId=1' }
  assert.deepEqual((await semanticPageLabels([target, { ...target, url: 'chrome://settings' }])).pageLabels, { 'tab:1': '工作台 · 成员' })
  assert.deepEqual(messages.find(message => message.action === 'page-labels').targets, [target])
  delayLabels = true
  const pending = semanticPageLabels([target])
  await until(() => !!releaseLabels)
  granted = false
  chrome.permissions.onRemoved.emit({ origins: ['https://work.example/*'] })
  releaseLabels!()
  assert.deepEqual((await pending).pageLabels, {})
  const paused = await controlSemantic('disable'); assert.equal(exists, false)
  assert.equal(paused.status?.lastUpdatedAt, 1234)
  const before = messages.filter(message => message.action === 'sync').length
  chrome.history.onVisitRemoved.emit({ allHistory: true, urls: [] })
  await until(() => messages.some(message => message.action === 'remove' && message.removal.kind === 'history'))
  await until(() => !exists)
  assert.equal(messages.filter(message => message.action === 'sync').length, before, 'deleting paused history must not restart indexing')
  const cleared = await controlSemantic('clear')
  assert.equal(cleared.status?.lastUpdatedAt, undefined)
  assert.equal(stored[SEMANTIC_CONFIG_KEY].cached, false)
  assert.equal(exists, false)
  await Promise.all([controlSemantic('enable'), controlSemantic('disable')])
  await new Promise(resolve => setTimeout(resolve, 15))
  assert.equal(stored[SEMANTIC_CONFIG_KEY].enabled, false)
  assert.equal(exists, false)
  const supported = chrome.offscreen
  ;(chrome as any).offscreen = undefined
  await controlSemantic('enable')
  await until(async () => (await semanticStatus()).status?.error === 'permission')
  assert.equal((await semanticStatus()).status?.total, 0)
  await controlSemantic('disable')
  ;(chrome as any).offscreen = { ...supported, createDocument: async () => { throw new Error('Native component failed at https://private.example/') } }
  await controlSemantic('enable')
  await until(async () => (await semanticStatus()).status?.error === 'host')
  assert.doesNotMatch(JSON.stringify(await semanticStatus()), /private\.example/)
  ;(chrome as any).offscreen = supported
})
