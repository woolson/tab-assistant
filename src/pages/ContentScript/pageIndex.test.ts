import assert from 'node:assert/strict'
import test from 'node:test'
import { PAGE_INDEX_CAPTURE, PAGE_INDEX_READY } from '../../common/pageIndex.ts'
import { PAGE_TITLE_REFRESH } from '../../common/pageTitles.ts'

test('an authorized background tab follows late component content and SPA routes in its native title', async t => {
  const globals = ['document', 'window', 'location', 'Element', 'MutationObserver', 'chrome', '__webpack_hash__', '__taPageIndex']
  const originals = Object.fromEntries(globals.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))
  const navigation = new EventTarget()
  const window = Object.assign(new EventTarget(), { navigation })
  const location = { href: 'https://qi.ele.me/agents/1' }
  const messages: string[] = []
  let isAuthorized = true
  let notifyMutation: (records: Array<{ target: Element }>) => void
  let notifyTitle: (message: { type: string }, sender: { id: string }) => void
  const siteDescription = '元启是用于管理智能体的工作台'
  const doc = Object.assign(new EventTarget(), {
    title: '元启', visibilityState: 'hidden',
    defaultView: { getComputedStyle: () => ({}) },
    querySelector: (selector: string) => selector.startsWith('meta') ? { getAttribute: () => siteDescription } : null,
    querySelectorAll: (selector: string) => selector.startsWith('main,') ? [hiddenRoot, root] : [],
    createTreeWalker(element: Element) {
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
    querySelectorAll() { return [] }
  }
  const hiddenRoot = new Element('旧页面的内容', null, '[hidden]')
  const root = new Element()
  root.nodes = [new Element('加载中…', root)]
  const chrome = {
    runtime: { id: 'test-extension', onMessage: {
      addListener(callback: typeof notifyTitle) { notifyTitle = callback },
      removeListener() {},
    }, sendMessage: ({ type, url }: { type: string; url?: string }, done: (result: unknown) => void) => {
      messages.push(type)
      assert.equal(type, PAGE_INDEX_READY)
      assert.equal(url, location.href)
      done(isAuthorized ? { ok: true, kind: 'web', tabUrl: location.href, index: false, title: true } : { ok: false })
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
})
