import { hasPageOrigin, pageIndexText, pageIndexUrl } from '../../common/pageIndex'
import { PAGE_TITLE_FRAME_CACHE, PAGE_TITLE_FRAME_LABEL, PAGE_TITLE_FRAME_START, PAGE_TITLE_FRAME_STOP, type PageTitleFrameRequest, type PageTitleFrameSubscription } from '../../common/pageTitles'
import { pageIndexTab } from './pageIndexBackfill'
import type { PageTitleCache } from './pageTitleCache'

type Sender = chrome.runtime.MessageSender & { documentId?: string; documentLifecycle?: string }
type Frame = chrome.webNavigation.GetAllFrameResultDetails & { documentId?: string; parentDocumentId?: string; documentLifecycle?: string }
type FrameMessage = Partial<PageTitleFrameSubscription> & { type?: string; documentId?: string; url?: string; label?: string; cached?: boolean }

function sendToDocument(tabId: number, documentId: string, message: object): Promise<{ ok?: boolean; applied?: boolean } | undefined> {
  const options: chrome.tabs.MessageSendOptions & { documentId: string } = { documentId }
  return new Promise(resolve => {
    chrome.tabs.sendMessage(tabId, message, options, response => resolve(chrome.runtime.lastError ? undefined : response))
  })
}

function directFrame(frame: Frame, parentDocumentId: string) {
  return frame.parentFrameId === 0 && frame.parentDocumentId === parentDocumentId && frame.documentLifecycle === 'active' && !frame.errorOccurred
}

async function frameLocation(tabId: number, documentId: string, frameIndex: number) {
  const target = { tabId, documentIds: [documentId] }
  const [frame] = await chrome.scripting.executeScript({ target, args: [frameIndex], func: index => {
    // WindowProxy identity is available across origins. Page content is read only after this match.
    if (window !== window.top && window.parent === window.top && window.parent.frames[index] === window) return location.href
  } }).catch(() => [])
  return pageIndexUrl(frame?.result)
}

function isFrameRequest(message: FrameMessage): message is FrameMessage & PageTitleFrameRequest {
  return typeof message.requestId === 'string' && /^[\w-]{1,120}$/.test(message.requestId) &&
    Number.isSafeInteger(message.index) && message.index! >= 0 && Boolean(pageIndexUrl(message.tabUrl))
}

export function setupPageTitleFrames(scriptFile: string, canUpdateTitle: (url: URL) => Promise<boolean>, cache: PageTitleCache) {
  const starting = new Map<string, string>()

  async function currentTitlePage(tabId: number, url: string) {
    const tab = await chrome.tabs.get(tabId).catch(() => undefined)
    const top = pageIndexUrl(tab?.url)
    if (tab && pageIndexTab(tab) && top?.href === url && await canUpdateTitle(top)) return top
  }

  async function startFrame(tabId: number, parentDocumentId: string, request: PageTitleFrameRequest, senderUrl?: string) {
    starting.set(parentDocumentId, request.requestId)
    const isCurrent = () => starting.get(parentDocumentId) === request.requestId
    try {
      const top = await currentTitlePage(tabId, request.tabUrl)
      if (!top || pageIndexUrl(senderUrl)?.origin !== top.origin || !isCurrent()) return { ok: false }
      const frames = await chrome.webNavigation.getAllFrames({ tabId }) as Frame[] | null
      if (!frames?.some(frame => frame.frameId === 0 && frame.documentId === parentDocumentId && frame.documentLifecycle === 'active')) return { ok: false }
      const children = frames.filter(frame => frame.documentId && directFrame(frame, parentDocumentId))
      const matches = await Promise.all(children.map(async frame => {
        const source = pageIndexUrl(frame.url)
        if (!source || !await hasPageOrigin(source.origin).catch(() => false)) return
        const actual = await frameLocation(tabId, frame.documentId!, request.index)
        if (actual?.origin === source.origin) return frame.documentId
      }))
      const documents = matches.filter((id): id is string => Boolean(id))
      if (documents.length !== 1 || !isCurrent()) return { ok: false }
      const [documentId] = documents
      const target = { tabId, documentIds: [documentId] }
      await chrome.scripting.executeScript({ target, files: [scriptFile] })
      if (!await currentTitlePage(tabId, top.href) || !isCurrent()) return { ok: false }
      const subscription: PageTitleFrameSubscription = { requestId: request.requestId, index: request.index, tabUrl: top.href, parentDocumentId }
      const result = await sendToDocument(tabId, documentId, { type: PAGE_TITLE_FRAME_START, ...subscription })
      return result?.ok ? { ok: true, documentId } : { ok: false }
    } finally {
      if (isCurrent()) starting.delete(parentDocumentId)
    }
  }

  async function handle(message: FrameMessage, sender: Sender) {
    const tabId = sender.tab?.id
    const senderDocument = sender.documentId
    if (sender.id !== chrome.runtime.id || tabId === undefined || sender.tab?.incognito || !senderDocument ||
      sender.documentLifecycle !== 'active' || !isFrameRequest(message)) return { ok: false }

    const isTop = sender.frameId === 0
    const parentDocumentId = isTop ? senderDocument : message.parentDocumentId
    const fromChild = message.type === PAGE_TITLE_FRAME_LABEL || message.type === PAGE_TITLE_FRAME_CACHE
    if (!parentDocumentId || fromChild === isTop) return { ok: false }

    if (message.type === PAGE_TITLE_FRAME_START) return startFrame(tabId, parentDocumentId, message, sender.url)
    if (message.type === PAGE_TITLE_FRAME_STOP) {
      if (starting.get(parentDocumentId) === message.requestId) starting.delete(parentDocumentId)
      if (!message.documentId) return { ok: true }
      const target = { tabId, documentId: message.documentId } as chrome.webNavigation.GetFrameDetails & { documentId: string }
      const child = await chrome.webNavigation.getFrame(target) as Frame | null
      if (!child || !directFrame(child, parentDocumentId)) return { ok: false }
      await sendToDocument(tabId, message.documentId, { type: PAGE_TITLE_FRAME_STOP, requestId: message.requestId })
      return { ok: true }
    }

    const top = await currentTitlePage(tabId, message.tabUrl)
    const source = pageIndexUrl(sender.url)
    const observed = pageIndexUrl(message.url)
    if (!top || !source || !observed || source.origin !== observed.origin || !await hasPageOrigin(observed.origin)) return { ok: false }
    const target = { tabId, frameId: sender.frameId!, documentId: senderDocument }
    const child = await chrome.webNavigation.getFrame(target) as Frame | null
    if (!child || !directFrame(child, parentDocumentId) || (await frameLocation(tabId, senderDocument, message.index))?.href !== observed.href) {
      return { ok: false }
    }
    if (message.type === PAGE_TITLE_FRAME_CACHE) return { ok: true, cachedTitle: await cache.lookup(top, observed) }

    const label = pageIndexText(message.label, 80)
    const result = await sendToDocument(tabId, parentDocumentId, { type: PAGE_TITLE_FRAME_LABEL, requestId: message.requestId,
      documentId: senderDocument, tabUrl: top.href, label, ...(message.cached === true && { cached: true }) })
    if (!result?.ok) return { ok: false }
    if (label && result.applied && message.cached !== true) await cache.remember(top, label, observed)
    return { ok: true }
  }

  chrome.runtime.onMessage?.addListener((message: FrameMessage, sender, respond) => {
    if (!message || ![PAGE_TITLE_FRAME_START, PAGE_TITLE_FRAME_STOP, PAGE_TITLE_FRAME_LABEL, PAGE_TITLE_FRAME_CACHE].includes(message.type || '')) return false
    void handle(message, sender).then(respond, () => respond({ ok: false }))
    return true
  })
}
