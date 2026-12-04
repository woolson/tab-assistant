import assert from 'node:assert/strict'
import test from 'node:test'
import { PAGE_INDEX_CAPTURE, PAGE_INDEX_READY } from '../../common/pageIndex.ts'
import { PAGE_TITLE_FRAME_CACHE, PAGE_TITLE_FRAME_LABEL, PAGE_TITLE_FRAME_START, PAGE_TITLE_FRAME_STOP, PAGE_TITLE_REFRESH, type CachedPageTitle, type PageTitleFrameRequest } from '../../common/pageTitles.ts'
import { watchFrameTitle } from './pageTitleFrames.ts'

test('native titles follow SPA routes and visible iframes, reusing a fresh title without reading body content', async t => {
  const globals = ['document', 'window', 'location', 'Element', 'MutationObserver', 'chrome', '__webpack_hash__', '__taPageIndex']
  const originals = Object.fromEntries(globals.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))
  const navigation = new EventTarget()
  const window = Object.assign(new EventTarget(), { navigation })
  const location = { href: 'https://qi.ele.me/agents/1' }
  const messages: string[] = []
  const cache = new Map<string, CachedPageTitle>()
  const savedLabels: string[] = []
  const childLabels: Array<{ label?: string; cached?: boolean }> = []
  let bodyReads = 0
  let isAuthorized = true
  let notifyMutation: (records: Array<{ target: Element }>) => void
  let notifyTitle: (message: object, sender: { id: string }, respond?: (result: { ok: boolean }) => void) => void
  let stopChild: (() => void) | undefined
  let frames: Frame[] = []
  const frameWindows = [{}, {}, {}]
  const frameRequests: PageTitleFrameRequest[] = []
  const stoppedFrames: string[] = []
  const siteDescription = '元启是用于管理智能体的工作台'
  const doc = Object.assign(new EventTarget(), {
    title: '元启', visibilityState: 'hidden',
    defaultView: { getComputedStyle: () => ({}), frames: frameWindows, length: frameWindows.length, innerWidth: 1000, innerHeight: 800 },
    querySelector: (selector: string) => selector.startsWith('meta') ? { getAttribute: () => siteDescription } : null,
    querySelectorAll: (selector: string) => selector === 'iframe' ? frames : selector.startsWith('main,') ? [hiddenRoot, root] : [],
    createTreeWalker(element: Element) {
      bodyReads++
      const nodes = element.nodes ?? [element]
      let index = 0
      return { nextNode: () => {
        const node = nodes[index++]
        return node ? { nodeValue: node.text, parentElement: node } : null
      } }
    },
  })
  class Element {
    readonly ownerDocument = doc
    nodes?: Element[]
    text: string
    parentElement: Element | null
    private region?: string
    constructor(text = '', parentElement: Element | null = null, region?: string) {
      this.text = text
      this.parentElement = parentElement
      this.region = region
    }
    closest(selectors: string): Element | null {
      if (this.region && selectors.split(',').map(selector => selector.trim()).includes(this.region)) return this
      return this.parentElement?.closest(selectors) ?? null
    }
    querySelectorAll(_selectors: string): Element[] { return [] }
  }
  class Frame extends Element {
    readonly tagName = 'IFRAME'
    readonly contentWindow: object
    private width: number
    private height: number
    constructor(contentWindow: object, width: number, height: number, region?: string) {
      super('', null, region)
      this.contentWindow = contentWindow
      this.width = width
      this.height = height
    }
    getAttribute() { return 'https://workbench.example.test/list' }
    getBoundingClientRect() { return { top: 0, left: 0, right: this.width, bottom: this.height } }
  }
  const hiddenRoot = new Element('旧页面的内容', null, '[hidden]')
  const root = new Element()
  Object.assign(doc, { body: root })
  root.nodes = [new Element('加载中…', root)]
  const chrome = {
    runtime: { id: 'test-extension', onMessage: {
      addListener(callback: typeof notifyTitle) { notifyTitle = callback },
      removeListener() {},
    }, sendMessage: (payload: PageTitleFrameRequest & {
      type: string; url?: string; titleCache?: true | { label: string }; label?: string; cached?: boolean;
    }, done: (result: unknown) => void) => {
      const { type, url } = payload
      messages.push(type)
      if (type === PAGE_TITLE_FRAME_START) {
        frameRequests.push(payload)
        done({ ok: true, documentId: `frame-${frameRequests.length}` })
        return
      }
      if (type === PAGE_TITLE_FRAME_STOP) {
        stoppedFrames.push(payload.requestId)
        done({ ok: true })
        return
      }
      if (type === PAGE_TITLE_FRAME_CACHE) {
        const cachedTitle = url && cache.get(url)
        done({ ok: true, cachedTitle: cachedTitle && cachedTitle.expiresAt > Date.now() ? cachedTitle : undefined })
        return
      }
      if (type === PAGE_TITLE_FRAME_LABEL) {
        childLabels.push({ label: payload.label, cached: payload.cached })
        done({ ok: true })
        return
      }
      assert.equal(type, PAGE_INDEX_READY)
      assert.equal(url, location.href)
      if (payload.titleCache && payload.titleCache !== true) savedLabels.push(payload.titleCache.label)
      const cachedTitle = payload.titleCache === true && cache.get(location.href)
      done(isAuthorized ? { ok: true, kind: 'web', tabUrl: location.href, index: false, title: true,
        cachedTitle: cachedTitle && cachedTitle.expiresAt > Date.now() ? cachedTitle : undefined } : { ok: false })
    } },
    storage: { onChanged: {
      addListener() {},
      removeListener() {},
    } },
  }
  Object.assign(globalThis, { document: doc, window, location, Element, chrome, __webpack_hash__: 'title-test', MutationObserver: class {
    constructor(callback: typeof notifyMutation) { notifyMutation = callback }
    observe() {}
    disconnect() {}
  } })
  t.after(() => {
    stopChild?.()
    ;(globalThis as any).__taPageIndex?.dispose()
    for (const [name, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete (globalThis as any)[name]
    }
  })
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100_000 })
  await import('./pageIndex.ts')
  const advance = (seconds: number) => { for (let i = 0; i < seconds; i++) t.mock.timers.tick(1000) }

  advance(5)
  assert.equal(doc.title, '元启', 'loading text and the shared description keep the native title')
  root.nodes = [new Element('采购合同检索助手', root), new Element('私密字段', root, '[data-private]')]
  notifyMutation([{ target: root }])
  advance(7)
  assert.equal(doc.title, '采购合同检索助手 · 元启')

  doc.title = '元启'
  notifyMutation([{ target: root }])
  advance(7)
  assert.equal(doc.title, '采购合同检索助手 · 元启', 'a native reset to the generic title is detected too')

  location.href = 'https://qi.ele.me/agents/2'
  navigation.dispatchEvent(new Event('currententrychange'))
  advance(7)
  assert.equal(doc.title, '元启', 'the previous view does not label the new route while it is rendering')
  root.nodes = [new Element('审批管理助手', root)]
  notifyMutation([{ target: root }])
  advance(7)
  assert.equal(doc.title, '审批管理助手 · 元启')
  assert.equal(messages.includes(PAGE_INDEX_CAPTURE), false)

  isAuthorized = false
  notifyTitle({ type: PAGE_TITLE_REFRESH }, { id: 'untrusted-extension' })
  assert.equal(doc.title, '审批管理助手 · 元启')
  notifyTitle({ type: PAGE_TITLE_REFRESH }, { id: 'test-extension' })
  assert.equal(doc.title, '元启')

  isAuthorized = true
  root.nodes = []
  frames = [new Frame(frameWindows[0], 880, 700, '[hidden]'), new Frame(frameWindows[1], 680, 550), new Frame(frameWindows[2], 130, 110)]
  notifyTitle({ type: PAGE_TITLE_REFRESH }, { id: 'test-extension' })
  advance(5)
  assert.deepEqual(frameRequests.map(request => request.index), [1])
  const first = frameRequests[0]
  const report = (requestId: string, documentId: string, label: string) => notifyTitle({
    type: PAGE_TITLE_FRAME_LABEL, requestId, documentId, label, tabUrl: location.href,
  }, { id: 'test-extension' }, () => {})
  report(first.requestId, 'wrong-frame', '隐藏区标题')
  assert.equal(doc.title, '元启')
  report(first.requestId, 'frame-1', '租户管理')
  assert.equal(doc.title, '租户管理 · 元启')
  report(first.requestId, 'frame-1', 'Trace 列表')
  assert.equal(doc.title, 'Trace 列表 · 元启')

  frames = [new Frame(frameWindows[2], 730, 550)]
  notifyMutation([{ target: root }])
  advance(7)
  assert.equal(doc.title, '元启')
  assert.deepEqual(stoppedFrames, [first.requestId])
  assert.deepEqual(frameRequests.map(request => request.index), [1, 2])
  report(first.requestId, 'frame-1', '旧框架的审批中心')
  assert.equal(doc.title, '元启')
  const second = frameRequests[1]
  report(second.requestId, 'frame-2', 'Session 列表')
  assert.equal(doc.title, 'Session 列表 · 元启')

  const heading = new Element('项目首页')
  root.nodes = [heading]
  root.querySelectorAll = selectors => selectors.startsWith('h1,') ? [heading] : []
  notifyMutation([{ target: root }])
  advance(7)
  assert.equal(doc.title, '项目首页 · 元启')
  assert.deepEqual(stoppedFrames, [first.requestId, second.requestId])
  assert.equal(messages.includes(PAGE_INDEX_CAPTURE), false)

  const refresh = () => notifyTitle({ type: PAGE_TITLE_REFRESH }, { id: 'test-extension' })
  const readsBeforeHit = bodyReads
  const writesBeforeHit = savedLabels.length
  cache.set(location.href, { label: '上次识别的审批助手', expiresAt: Date.now() + 9_000 })
  refresh()
  assert.equal(doc.title, '上次识别的审批助手 · 元启')
  advance(6)
  assert.equal(bodyReads, readsBeforeHit, 'a cached top-level title does not read the page body')
  assert.equal(savedLabels.length, writesBeforeHit)
  advance(4)
  notifyMutation([{ target: root }])
  advance(9)
  assert.equal(doc.title, '项目首页 · 元启')
  assert.equal(savedLabels.at(-1), '项目首页')

  root.nodes = []
  root.querySelectorAll = () => []
  cache.set(location.href, { useFrame: true, expiresAt: Date.now() + 24_000 })
  const readsBeforeFrame = bodyReads
  refresh()
  advance(5)
  const cachedFrame = frameRequests.at(-1)!
  assert.notEqual(cachedFrame.requestId, second.requestId)
  report(cachedFrame.requestId, 'frame-3', '会话管理')
  assert.equal(doc.title, '会话管理 · 元启')
  assert.equal(bodyReads, readsBeforeFrame, 'a cached iframe shell only checks which iframe is visible')

  ;(globalThis as any).__taPageIndex.dispose()
  location.href = 'https://workbench.example.test/list#/trace'
  cache.set(location.href, { label: '上次的 Trace 列表', expiresAt: Date.now() + 9_000 })
  stopChild = watchFrameTitle({ ...cachedFrame, parentDocumentId: 'top' }, () => assert.fail('authorized iframe disconnected'))
  assert.deepEqual(childLabels.at(-1), { label: '上次的 Trace 列表', cached: true })
  advance(5)
  assert.equal(bodyReads, readsBeforeFrame, 'a cached iframe title skips reading the child body too')
  location.href = 'https://workbench.example.test/list#/session'
  const sessionHeading = new Element('当前会话管理')
  root.nodes = [sessionHeading]
  root.querySelectorAll = selectors => selectors.startsWith('h1,') ? [sessionHeading] : []
  navigation.dispatchEvent(new Event('currententrychange'))
  advance(8)
  assert.deepEqual(childLabels.at(-1), { label: '当前会话管理', cached: false })
})
