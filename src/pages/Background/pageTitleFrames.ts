import { hasPageOrigin, pageIndexText, pageIndexUrl } from '../../common/pageIndex'
import { PAGE_TITLE_FRAME_LABEL, PAGE_TITLE_FRAME_START, PAGE_TITLE_FRAME_STOP, type PageTitleFrameRequest, type PageTitleFrameSubscription } from '../../common/pageTitles'
import { pageIndexTab } from './pageIndexBackfill'

type Sender = chrome.runtime.MessageSender & { documentId?: string; documentLifecycle?: string }
type Frame = chrome.webNavigation.GetAllFrameResultDetails & { documentId?: string; parentDocumentId?: string; documentLifecycle?: string }
type FrameMessage = Partial<PageTitleFrameSubscription> & { type?: string; documentId?: string; url?: string; label?: string }

function sendToDocument(tabId: number, documentId: string, message: object): Promise<{ ok?: boolean } | undefined> {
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

export function setupPageTitleFrames(scriptFile: string, canUpdateTitle: (url: URL) => Promise<boolean>) {
  async function handle(message: FrameMessage, sender: Sender) {
    const tabId = sender.tab?.id
    const senderDocument = sender.documentId
    if (sender.id !== chrome.runtime.id || tabId === undefined || sender.tab?.incognito || !senderDocument ||
      sender.documentLifecycle !== 'active' || !isFrameRequest(message)) return { ok: false }

    const isTop = sender.frameId === 0
    const parentDocumentId = isTop ? senderDocument : message.parentDocumentId
    if (!parentDocumentId || isTop === (message.type === PAGE_TITLE_FRAME_LABEL)) return { ok: false }

    if (message.type === PAGE_TITLE_FRAME_STOP) {
      if (!message.documentId) return { ok: false }
      const target = { tabId, documentId: message.documentId } as chrome.webNavigation.GetFrameDetails & { documentId: string }
      const child = await chrome.webNavigation.getFrame(target) as Frame | null
      if (!child || !directFrame(child, parentDocumentId)) return { ok: false }
      await sendToDocument(tabId, message.documentId, { type: PAGE_TITLE_FRAME_STOP, requestId: message.requestId })
      return { ok: true }
    }

    const tab = await chrome.tabs.get(tabId).catch(() => undefined)
    const top = pageIndexUrl(tab?.url)
    if (!tab || !pageIndexTab(tab) || !top || top.href !== message.tabUrl || !await canUpdateTitle(top)) return { ok: false }

    if (message.type === PAGE_TITLE_FRAME_LABEL) {
      const source = pageIndexUrl(sender.url)
      const observed = pageIndexUrl(message.url)
      if (!source || !observed || source.origin !== observed.origin || !await hasPageOrigin(observed.origin)) return { ok: false }
      const target = { tabId, frameId: sender.frameId!, documentId: senderDocument }
      const child = await chrome.webNavigation.getFrame(target) as Frame | null
      if (!child || !directFrame(child, parentDocumentId) || (await frameLocation(tabId, senderDocument, message.index))?.href !== observed.href) {
        return { ok: false }
      }
      const result = await sendToDocument(tabId, parentDocumentId, { type: PAGE_TITLE_FRAME_LABEL, requestId: message.requestId,
        documentId: senderDocument, tabUrl: top.href, label: pageIndexText(message.label, 80) })
      return { ok: result?.ok === true }
    }

    if (pageIndexUrl(sender.url)?.origin !== top.origin) return { ok: false }
    const frames = await chrome.webNavigation.getAllFrames({ tabId }) as Frame[] | null
    if (!frames?.some(frame => frame.frameId === 0 && frame.documentId === parentDocumentId && frame.documentLifecycle === 'active')) return { ok: false }
    const children = frames.filter(frame => frame.documentId && directFrame(frame, parentDocumentId))
    const matches = await Promise.all(children.map(async frame => {
      const source = pageIndexUrl(frame.url)
      if (!source || !await hasPageOrigin(source.origin)) return
      const actual = await frameLocation(tabId, frame.documentId!, message.index)
      if (actual?.origin === source.origin) return frame.documentId
    }))
    const documentId = matches.find(Boolean)
    if (!documentId) return { ok: false }
    const target = { tabId, documentIds: [documentId] }
    await chrome.scripting.executeScript({ target, files: [scriptFile] })
    const subscription: PageTitleFrameSubscription = { requestId: message.requestId, index: message.index, tabUrl: top.href, parentDocumentId }
    const result = await sendToDocument(tabId, documentId, { type: PAGE_TITLE_FRAME_START, ...subscription })
    return result?.ok ? { ok: true, documentId } : { ok: false }
  }

  chrome.runtime.onMessage?.addListener((message: FrameMessage, sender, respond) => {
    if (!message || ![PAGE_TITLE_FRAME_START, PAGE_TITLE_FRAME_STOP, PAGE_TITLE_FRAME_LABEL].includes(message.type || '')) return false
    void handle(message, sender).then(respond, () => respond({ ok: false }))
    return true
  })
}
