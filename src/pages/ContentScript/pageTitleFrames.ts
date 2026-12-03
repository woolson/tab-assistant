import { pageIndexKind } from '../../common/pageIndex'
import { PAGE_TITLE_FRAME_LABEL, type PageTitleFrameSubscription } from '../../common/pageTitles'
import { watchStablePage } from './pageChanges'
import { PAGE_INDEX_CONTENT_ROOTS, PAGE_INDEX_LOADING_TEXT, pageIndexElementVisible, readPageIndexSummary } from './pageIndexSummary'
import { pageTitleLabel } from './pageTitle'

export interface PageTitleFrame { element: HTMLIFrameElement; index: number; source: string }

export function primaryTitleFrame(doc: Document): PageTitleFrame | undefined {
  const view = doc.defaultView
  if (!view) return
  let best: HTMLIFrameElement | undefined
  let bestArea = 0
  let inContent = false
  for (const element of Array.from(doc.querySelectorAll('iframe'))) {
    if (!element.contentWindow || !pageIndexElementVisible(element) || element.closest('aside, nav, footer, [role="navigation"]')) continue
    const rect = element.getBoundingClientRect()
    const width = Math.min(rect.right, view.innerWidth) - Math.max(rect.left, 0)
    const height = Math.min(rect.bottom, view.innerHeight) - Math.max(rect.top, 0)
    if (width < 120 || height < 80) continue
    const content = Boolean(element.closest(PAGE_INDEX_CONTENT_ROOTS))
    if (content === inContent ? width * height <= bestArea : !content) continue
    best = element
    bestArea = width * height
    inContent = content
  }
  if (!best) return
  for (let index = 0; index < view.length; index++) {
    if (view.frames[index] === best.contentWindow) return { element: best, index, source: best.getAttribute('src') || '' }
  }
}

export function sameTitleFrame(left: PageTitleFrame, right: PageTitleFrame | undefined): boolean {
  return left.element === right?.element && left.index === right.index && left.source === right.source
}

export function watchFrameTitle(subscription: PageTitleFrameSubscription, disconnect: () => void): () => void {
  let lastView: { url: string; label: string } | undefined
  return watchStablePage(url => {
    const kind = pageIndexKind(url)
    const { detail: _detail, ...summary } = readPageIndexSummary(document, kind)
    const native = summary.title && !PAGE_INDEX_LOADING_TEXT.test(summary.title) ? summary.title : ''
    const context = pageTitleLabel(document, summary, kind, '') || native
    const label = lastView && lastView.url !== url && lastView.label === context ? '' : context
    return { signature: JSON.stringify([url, label]), value: label }
  }, (url, _signature, label) => {
    if (label) lastView = { url, label }
    try {
      chrome.runtime.sendMessage({ ...subscription, type: PAGE_TITLE_FRAME_LABEL, url, label }, response => {
        if ((chrome.runtime.lastError || response?.ok !== true) && location.href === url) disconnect()
      })
    } catch { disconnect() }
  }, true)
}
