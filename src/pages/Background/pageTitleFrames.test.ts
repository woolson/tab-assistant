import assert from 'node:assert/strict'
import test from 'node:test'
import { PAGE_TITLE_FRAME_CACHE, PAGE_TITLE_FRAME_LABEL, PAGE_TITLE_FRAME_START, PAGE_TITLE_FRAME_STOP } from '../../common/pageTitles.ts'
import { createPageTitleCache } from './pageTitleCache.ts'
import { setupPageTitleFrames } from './pageTitleFrames.ts'

test('iframe titles use the selected authorized document and discard stale navigations', async t => {
  const previous = globalThis.chrome
  t.after(() => { globalThis.chrome = previous })
  const parent = 'https://portal.example.test/app'
  const child = 'https://workbench.example.test/list'
  const denied = 'https://other.example.test/widget'
  const tab = { id: 8, url: parent, incognito: false }
  const grants = new Set(['https://portal.example.test/*', 'https://workbench.example.test/*'])
  const activeFrame = (frameId: number, documentId: string, url: string, parentFrameId: number, parentDocumentId?: string) => ({
    frameId, documentId, url, parentFrameId, parentDocumentId, documentLifecycle: 'active', errorOccurred: false,
  })
  const root = activeFrame(0, 'top', parent, -1)
  const sibling = activeFrame(4, 'sibling', child, 0, 'top')
  const selected = activeFrame(6, 'selected', child, 0, 'top')
  const hidden = activeFrame(7, 'denied', denied, 0, 'top')
  const nested = activeFrame(9, 'nested', child, 6, 'selected')
  const frames = [root, sibling, selected, hidden, nested]
  const indexByDocument: Record<string, number> = { sibling: 0, selected: 1, denied: 2 }
  let receive: (message: object, sender: object, respond: (result: any) => void) => void
  let beforeEnumeration: (() => Promise<void>) | undefined
  let enabled = true
  const probes: string[] = [], injections: string[] = []
  const relays: Array<{ documentId: string; message: any }> = []
  const local: Record<string, unknown> = {}
  globalThis.chrome = {
    runtime: { id: 'test-extension', onMessage: { addListener: (listener: typeof receive) => { receive = listener } } },
    storage: { local: {
      get: async (key: string) => ({ [key]: structuredClone(local[key]) }),
      set: async (values: object) => { Object.assign(local, structuredClone(values)) },
    } },
    tabs: {
      get: async () => tab,
      sendMessage: (_tabId: number, message: object, options: { documentId: string }, done: (response: object) => void) => {
        relays.push({ documentId: options.documentId, message })
        done({ ok: true, applied: true })
      },
    },
    permissions: { contains: ({ origins }: { origins: string[] }, done: (granted: boolean) => void) => done(origins.every(origin => grants.has(origin))) },
    webNavigation: {
      getAllFrames: async () => { await beforeEnumeration?.(); return frames },
      getFrame: async ({ documentId }: { documentId: string }) => frames.find(frame => frame.documentId === documentId),
    },
    scripting: { executeScript: async ({ target, files, args }: { target: { documentIds: string[] }; files?: string[]; args?: number[] }) => {
      const [id] = target.documentIds
      if (files) { injections.push(id); return [] }
      probes.push(id)
      return [{ result: args?.[0] === indexByDocument[id] ? frames.find(frame => frame.documentId === id)?.url : undefined }]
    } },
  } as unknown as typeof chrome
  setupPageTitleFrames('pageIndexContent.bundle.js', async url => enabled && url.origin === new URL(parent).origin, createPageTitleCache(async () => 24))
  const send = (type: string, frame: typeof root, fields: object = {}) => new Promise<any>(resolve => receive({
    type, requestId: 'pick-a-frame', index: 1, tabUrl: parent, ...fields,
  }, { id: 'test-extension', tab, ...frame }, resolve))

  assert.deepEqual(await send(PAGE_TITLE_FRAME_START, root), { ok: true, documentId: 'selected' })
  assert.deepEqual(injections, ['selected'])
  assert.deepEqual(probes, ['sibling', 'selected'])
  assert.equal(relays[0].documentId, 'selected')
  assert.equal(relays[0].message.parentDocumentId, 'top')

  const label = { parentDocumentId: 'top', url: child, label: '租户管理' }
  assert.deepEqual(await send(PAGE_TITLE_FRAME_LABEL, sibling, label), { ok: false })
  assert.deepEqual(await send(PAGE_TITLE_FRAME_LABEL, nested, label), { ok: false })
  assert.deepEqual(await send(PAGE_TITLE_FRAME_LABEL, selected, label), { ok: true })
  assert.deepEqual(relays.at(-1), { documentId: 'top', message: { type: PAGE_TITLE_FRAME_LABEL,
    requestId: 'pick-a-frame', documentId: 'selected', tabUrl: parent, label: '租户管理' } })
  assert.deepEqual(await send(PAGE_TITLE_FRAME_CACHE, sibling, label), { ok: false })
  assert.equal((await send(PAGE_TITLE_FRAME_CACHE, selected, label)).cachedTitle?.label, '租户管理')

  const detail = 'https://workbench.example.test/detail'
  const staleSender = { ...selected }
  selected.url = detail
  assert.deepEqual(await send(PAGE_TITLE_FRAME_LABEL, staleSender, label), { ok: false })
  assert.equal((await send(PAGE_TITLE_FRAME_CACHE, staleSender, { ...label, url: detail })).cachedTitle, undefined)
  assert.deepEqual(await send(PAGE_TITLE_FRAME_LABEL, staleSender, { ...label, url: detail }), { ok: true })
  assert.deepEqual(await send(PAGE_TITLE_FRAME_LABEL, selected, { ...label, url: detail, tabUrl: `${parent}/other` }), { ok: false })

  let enumerationStarted!: () => void, finishEnumeration!: () => void
  const enumerating = new Promise<void>(resolve => { enumerationStarted = resolve })
  beforeEnumeration = () => new Promise<void>(resolve => {
    beforeEnumeration = undefined
    finishEnumeration = resolve
    enumerationStarted()
  })
  const older = send(PAGE_TITLE_FRAME_START, root, { requestId: 'older' })
  await enumerating
  const newer = await send(PAGE_TITLE_FRAME_START, root, { requestId: 'newer' })
  finishEnumeration()
  assert.deepEqual(newer, { ok: true, documentId: 'selected' })
  assert.deepEqual(await older, { ok: false })
  assert.equal(relays.at(-1)?.message.requestId, 'newer')

  grants.delete('https://workbench.example.test/*')
  assert.deepEqual(await send(PAGE_TITLE_FRAME_LABEL, selected, { ...label, url: detail }), { ok: false })
  assert.deepEqual(await send(PAGE_TITLE_FRAME_CACHE, selected, { ...label, url: detail }), { ok: false })
  assert.deepEqual(await send(PAGE_TITLE_FRAME_START, root), { ok: false })
  enabled = false
  assert.deepEqual(await send(PAGE_TITLE_FRAME_STOP, root, { documentId: 'selected' }), { ok: true })
  assert.equal(relays.at(-1)?.message.type, PAGE_TITLE_FRAME_STOP)
})
