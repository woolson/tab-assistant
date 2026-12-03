import { PAGE_INDEX_CAPTURE, PAGE_INDEX_CONFIG_KEY, PAGE_INDEX_READY, type PageIndexKind, type PageIndexSummary } from '../../common/pageIndex'
import { SEMANTIC_CONFIG_KEY } from '../../common/semanticSearch'
import { PAGE_TITLE_FRAME_LABEL, PAGE_TITLE_FRAME_START, PAGE_TITLE_FRAME_STOP, PAGE_TITLE_REFRESH, type PageTitleFrameRequest, type PageTitleFrameSubscription } from '../../common/pageTitles'
import { watchStablePage } from './pageChanges'
import { readPageIndexSummary } from './pageIndexSummary'
import { createPageTitleUpdater, pageTitleLabel } from './pageTitle'
import { primaryTitleFrame, sameTitleFrame, watchFrameTitle, type PageTitleFrame } from './pageTitleFrames'

type PageIndexAccess = { ok?: boolean; kind?: PageIndexKind; tabUrl?: string; backfill?: boolean; index?: boolean; title?: boolean }
type PageIndexRuntime = { build: string; start: () => void; dispose: () => void }
type FollowedFrame = { frame: PageTitleFrame; request: PageTitleFrameRequest; kind: PageIndexKind; documentId?: string; label?: string }
type TitleMessage = PageTitleFrameSubscription & { type?: string; documentId?: string; label?: string }
const scope = globalThis as typeof globalThis & { __taPageIndex?: PageIndexRuntime; __taDisposePageIndex?: () => void }
const visible = () => document.visibilityState === 'visible'

function requestAccess(done: (response?: PageIndexAccess) => void) {
  try {
    chrome.runtime.sendMessage({ type: PAGE_INDEX_READY, url: location.href, visible: visible() }, (response?: PageIndexAccess) => {
      done(chrome.runtime.lastError ? undefined : response)
    })
  } catch { done() }
}

function install(): PageIndexRuntime {
  const title = createPageTitleUpdater(document)
  let disposed = false
  let generation = 0
  let stop: (() => void) | undefined
  let followedFrame: FollowedFrame | undefined
  let childWatch: { requestId: string; stop: () => void } | undefined
  const frameIds = new WeakMap<HTMLIFrameElement, number>()
  let nextFrameId = 0

  function stopWatching() {
    generation++
    stop?.()
    stop = undefined
  }

  function stopFrame(frame: FollowedFrame) {
    if (!frame.documentId) return
    try {
      chrome.runtime.sendMessage({ ...frame.request, type: PAGE_TITLE_FRAME_STOP, documentId: frame.documentId }, () => { void chrome.runtime.lastError })
    } catch { /* The extension or document may have been replaced. */ }
  }

  function clearFrame() {
    if (followedFrame) stopFrame(followedFrame)
    followedFrame = undefined
  }

  function frameForTitle(summary: PageIndexSummary, kind: PageIndexKind, original: string) {
    if (summary.title === undefined || pageTitleLabel(document, { ...summary, detail: '' }, kind, original)) return
    return primaryTitleFrame(document)
  }

  function followFrame(frame: PageTitleFrame | undefined, tabUrl: string, kind: PageIndexKind) {
    if (followedFrame?.request.tabUrl === tabUrl && sameTitleFrame(followedFrame.frame, frame)) return followedFrame.label
    clearFrame()
    if (!frame) return
    const request = { requestId: crypto.randomUUID(), index: frame.index, tabUrl }
    const pending: FollowedFrame = { frame, request, kind }
    followedFrame = pending
    try {
      chrome.runtime.sendMessage({ ...request, type: PAGE_TITLE_FRAME_START }, response => {
        if (chrome.runtime.lastError || !response?.ok || typeof response.documentId !== 'string') return
        pending.documentId = response.documentId
        if (followedFrame !== pending) stopFrame(pending)
      })
    } catch { /* A navigation may have invalidated the extension's context. */ }
  }

  function start() {
    stopWatching()
    const current = generation
    const currentRun = () => !disposed && current === generation
    requestAccess(response => {
      if (!currentRun()) return
      if (!response?.ok || !response.kind || !response.tabUrl) { clearFrame(); title.restore(); return }
      const { kind, tabUrl, backfill, title: updateTitle, index = true } = response
      if (!updateTitle) { clearFrame(); title.restore() }

      const send = (url: string, summary: PageIndexSummary) => {
        try {
          chrome.runtime.sendMessage({ type: PAGE_INDEX_CAPTURE, url, tabUrl, summary, visible: visible() }, result => {
            if (chrome.runtime.lastError || !currentRun()) return
            if (result?.stop) { stopWatching(); title.restore() }
            else if (result?.restart && visible()) start()
          })
        } catch { stopWatching(); title.restore() }
      }

      if (index && backfill) send(location.href, readPageIndexSummary(document, kind, title.original()))
      if (!updateTitle && (!index || backfill || !visible())) return

      let latestSample = 0
      stop = watchStablePage(url => {
        const original = title.original()
        const summary = readPageIndexSummary(document, kind, original)
        const label = updateTitle ? pageTitleLabel(document, summary, kind, original) : ''
        const frame = updateTitle ? frameForTitle(summary, kind, original) : undefined
        if (frame && !frameIds.has(frame.element)) frameIds.set(frame.element, ++nextFrameId)
        return { signature: JSON.stringify([url, original, summary, label, title.revision(),
          frame && [frameIds.get(frame.element), frame.index, frame.source]]), value: { original, summary, label, frame } }
      }, (url, _signature, value) => {
        if (index && !backfill && visible()) send(url, value.summary)
        if (!updateTitle) return
        const sample = ++latestSample
        // Revalidate the site grant before applying a local title.
        requestAccess(access => {
          if (!currentRun() || sample !== latestSample || location.href !== url) return
          if (access?.ok && access.title) title.update(url, value.original, followFrame(value.frame, url, kind) || value.label)
          else { clearFrame(); title.restore() }
        })
      }, true, updateTitle === true)
    })
  }

  const settingsChanged = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
    if (area === 'local' && (changes[PAGE_INDEX_CONFIG_KEY] || changes[SEMANTIC_CONFIG_KEY])) start()
  }
  function stopChildWatch(requestId?: string) {
    if (childWatch && (!requestId || childWatch.requestId === requestId)) {
      childWatch.stop()
      childWatch = undefined
    }
  }

  const titleMessage = (message: TitleMessage, sender: chrome.runtime.MessageSender, respond: (result: { ok: boolean }) => void) => {
    if (sender.id !== chrome.runtime.id) return
    if (message?.type === PAGE_TITLE_REFRESH) {
      if (followedFrame) { clearFrame(); title.restore() }
      start()
    } else if (message?.type === PAGE_TITLE_FRAME_START && window !== window.top && window.parent === window.top &&
      window.parent.frames[message.index] === window) {
      stopChildWatch()
      childWatch = { requestId: message.requestId, stop: watchFrameTitle(message, () => stopChildWatch(message.requestId)) }
      respond({ ok: true })
    } else if (message?.type === PAGE_TITLE_FRAME_STOP) {
      stopChildWatch(message.requestId)
      respond({ ok: true })
    } else if (message?.type === PAGE_TITLE_FRAME_LABEL) {
      const frame = followedFrame
      const url = location.href
      if (!frame || frame.request.requestId !== message.requestId || url !== message.tabUrl || url !== frame.request.tabUrl ||
        !message.documentId || frame.documentId && frame.documentId !== message.documentId) return
      const original = title.original()
      const summary = readPageIndexSummary(document, frame.kind, original)
      if (!sameTitleFrame(frame.frame, frameForTitle(summary, frame.kind, original))) return
      frame.documentId = message.documentId
      frame.label = message.label
      title.update(url, original, frame.label || pageTitleLabel(document, summary, frame.kind, original))
      respond({ ok: true })
    }
  }
  const frameLoaded = (event: Event) => {
    if (!followedFrame || event.target !== followedFrame.frame.element) return
    clearFrame()
    title.restore()
    start()
  }
  document.addEventListener('visibilitychange', start)
  document.addEventListener('load', frameLoaded, true)
  chrome.storage.onChanged.addListener(settingsChanged)
  chrome.runtime.onMessage?.addListener(titleMessage)
  return {
    build: __webpack_hash__, start,
    dispose() {
      disposed = true
      stopWatching()
      clearFrame()
      stopChildWatch()
      title.restore()
      document.removeEventListener('visibilitychange', start)
      document.removeEventListener('load', frameLoaded, true)
      chrome.storage.onChanged.removeListener(settingsChanged)
      chrome.runtime.onMessage?.removeListener(titleMessage)
    },
  }
}

let runtime = scope.__taPageIndex
if (!runtime || runtime.build !== __webpack_hash__) {
  try {
    runtime?.dispose()
    scope.__taDisposePageIndex?.()
  } catch { /* An earlier extension context may be gone. */ }
  delete scope.__taDisposePageIndex
  runtime = install()
  scope.__taPageIndex = runtime
}
runtime.start()
