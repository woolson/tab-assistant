import { PAGE_INDEX_CAPTURE, PAGE_INDEX_CONFIG_KEY, PAGE_INDEX_READY, type PageIndexKind, type PageIndexSummary } from '../../common/pageIndex'
import { SEMANTIC_CONFIG_KEY } from '../../common/semanticSearch'
import { PAGE_TITLE_FRAME_LABEL, PAGE_TITLE_FRAME_START, PAGE_TITLE_FRAME_STOP, PAGE_TITLE_REFRESH, type CachedPageTitle, type PageTitleFrameRequest, type PageTitleFrameSubscription } from '../../common/pageTitles'
import { watchStablePage } from './pageChanges'
import { readPageIndexSummary } from './pageIndexSummary'
import { createPageTitleUpdater, pageTitleLabel } from './pageTitle'
import { primaryTitleFrame, sameTitleFrame, watchFrameTitle, type PageTitleFrame } from './pageTitleFrames'

type PageIndexAccess = { ok?: boolean; kind?: PageIndexKind; tabUrl?: string; backfill?: boolean; index?: boolean; title?: boolean; cachedTitle?: CachedPageTitle }
type PageIndexRuntime = { build: string; start: () => void; dispose: () => void }
type FollowedFrame = { frame: PageTitleFrame; request: PageTitleFrameRequest; kind: PageIndexKind; frameHint: boolean; documentId?: string; label?: string; cached?: boolean }
type TitleMessage = PageTitleFrameSubscription & { type?: string; documentId?: string; label?: string; cached?: boolean }
const scope = globalThis as typeof globalThis & { __taPageIndex?: PageIndexRuntime; __taDisposePageIndex?: () => void }
const visible = () => document.visibilityState === 'visible'

function requestAccess(done: (response?: PageIndexAccess) => void, titleCache?: true | { label: string }) {
  try {
    chrome.runtime.sendMessage({ type: PAGE_INDEX_READY, url: location.href, visible: visible(), titleCache }, (response?: PageIndexAccess) => {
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

  function followFrame(frame: PageTitleFrame | undefined, tabUrl: string, kind: PageIndexKind, frameHint: boolean) {
    if (followedFrame?.request.tabUrl === tabUrl && sameTitleFrame(followedFrame.frame, frame)) {
      followedFrame.frameHint = frameHint
      return followedFrame.label
    }
    clearFrame()
    if (!frame) return
    const request = { requestId: crypto.randomUUID(), index: frame.index, tabUrl }
    const pending: FollowedFrame = { frame, request, kind, frameHint }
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
    const startedUrl = location.href
    const currentRun = () => !disposed && current === generation
    requestAccess(response => {
      if (!currentRun()) return
      if (location.href !== startedUrl) { start(); return }
      if (!response?.ok || !response.kind || !response.tabUrl) { clearFrame(); title.restore(); return }
      const { kind, tabUrl, backfill, title: updateTitle, index = true } = response
      const cachedTitle = updateTitle && response.cachedTitle && response.cachedTitle.expiresAt > Date.now() ? response.cachedTitle : undefined
      const cachedLabel = cachedTitle && 'label' in cachedTitle ? cachedTitle.label : undefined
      const frameHint = Boolean(cachedTitle && 'useFrame' in cachedTitle)
      if (!updateTitle) { clearFrame(); title.restore() }
      if (cachedLabel) { clearFrame(); title.update(startedUrl, title.original(), cachedLabel, true) }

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
      let lastSavedLabel: string | undefined
      stop = watchStablePage(url => {
        if (updateTitle && (url !== startedUrl || cachedTitle && cachedTitle.expiresAt <= Date.now())) {
          return { signature: JSON.stringify([url, 'refresh']), value: undefined }
        }
        const original = title.original()
        const hintedFrame = frameHint ? primaryTitleFrame(document) : undefined
        const readTitle = updateTitle && !cachedLabel && !hintedFrame
        const summary = readTitle || index && !backfill && visible() ? readPageIndexSummary(document, kind, original) : undefined
        const label = cachedLabel || (readTitle && summary ? pageTitleLabel(document, summary, kind, original) : '')
        const frame = hintedFrame || (readTitle && summary ? frameForTitle(summary, kind, original) : undefined)
        if (frame && !frameIds.has(frame.element)) frameIds.set(frame.element, ++nextFrameId)
        return { signature: JSON.stringify([url, original, summary, label, title.revision(),
          frame && [frameIds.get(frame.element), frame.index, frame.source]]), value: { original, summary, label, frame } }
      }, (url, _signature, value) => {
        if (!value) {
          if (url !== startedUrl) { clearFrame(); title.restore() }
          start()
          return
        }
        if (index && !backfill && visible() && value.summary) send(url, value.summary)
        if (!updateTitle) return
        const sample = ++latestSample
        // Revalidate the site grant before applying a local title.
        requestAccess(access => {
          if (!currentRun() || sample !== latestSample || location.href !== url) return
          if (!access?.ok || !access.title) { clearFrame(); title.restore(); return }
          const label = followFrame(value.frame, url, kind, frameHint) || value.label
          const applied = title.update(url, value.original, label, Boolean(cachedLabel || followedFrame?.cached))
          if (applied && !value.frame && !cachedLabel && label !== lastSavedLabel) {
            lastSavedLabel = label
            requestAccess(() => {}, { label })
          }
        })
      }, true, updateTitle === true)
    }, true)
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

  const titleMessage = (message: TitleMessage, sender: chrome.runtime.MessageSender, respond: (result: { ok: boolean; applied?: boolean }) => void) => {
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
      const summary = frame.frameHint ? undefined : readPageIndexSummary(document, frame.kind, original)
      const currentFrame = summary ? frameForTitle(summary, frame.kind, original) : primaryTitleFrame(document)
      if (!sameTitleFrame(frame.frame, currentFrame)) {
        clearFrame()
        title.restore()
        start()
        return
      }
      frame.documentId = message.documentId
      frame.label = message.label
      frame.cached = message.cached
      const fallback = summary ? pageTitleLabel(document, summary, frame.kind, original) : ''
      const applied = title.update(url, original, frame.label || fallback, message.cached === true)
      respond({ ok: true, applied })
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
