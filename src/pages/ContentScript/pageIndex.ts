import { PAGE_INDEX_CAPTURE, PAGE_INDEX_CONFIG_KEY, PAGE_INDEX_READY, type PageIndexKind } from '../../common/pageIndex'
import { SEMANTIC_CONFIG_KEY } from '../../common/semanticSearch'
import { watchStablePage } from './pageChanges'
import { readPageIndexSummary } from './pageIndexSummary'

const scope = globalThis as typeof globalThis & { __taDisposePageIndex?: () => void }
try { scope.__taDisposePageIndex?.() } catch { /* An earlier extension context may be gone. */ }
let disposed = false
let generation = 0
let stop: (() => void) | undefined
const visible = () => document.visibilityState === 'visible'

function stopWatching() {
  generation++
  stop?.()
  stop = undefined
}

function start() {
  stopWatching()
  const current = generation
  try {
    chrome.runtime.sendMessage({ type: PAGE_INDEX_READY, visible: visible() }, (
      response?: { ok?: boolean; kind?: PageIndexKind; tabUrl?: string; backfill?: boolean },
    ) => {
      if (chrome.runtime.lastError || disposed || current !== generation || !response?.ok || !response.kind || !response.tabUrl) return
      const { kind, tabUrl, backfill } = response
      const send = (url: string, summary: ReturnType<typeof readPageIndexSummary>) => {
        try {
          chrome.runtime.sendMessage({ type: PAGE_INDEX_CAPTURE, url, tabUrl, summary, visible: visible() }, result => {
            if (chrome.runtime.lastError || disposed || current !== generation) return
            if (result?.stop) stopWatching()
            else if (result?.restart && visible()) start()
          })
        } catch { stopWatching() }
      }
      // Background tabs get a single snapshot from the idle scheduler. Watch live updates on the visible page.
      if (backfill) send(location.href, readPageIndexSummary(document, kind))
      else if (visible()) {
        stop = watchStablePage(url => {
          const value = readPageIndexSummary(document, kind)
          return { signature: JSON.stringify([url, value]), value }
        }, (url, _signature, summary) => send(url, summary), true)
      }
    })
  } catch { /* The script has outlived its extension context. */ }
}

const visibilityChanged = () => {
  if (visible()) start()
  else stopWatching()
}
const settingsChanged = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
  if (area === 'local' && (changes[PAGE_INDEX_CONFIG_KEY] || changes[SEMANTIC_CONFIG_KEY])) visibilityChanged()
}
document.addEventListener('visibilitychange', visibilityChanged)
chrome.storage.onChanged.addListener(settingsChanged)
scope.__taDisposePageIndex = () => {
  disposed = true
  stopWatching()
  document.removeEventListener('visibilitychange', visibilityChanged)
  chrome.storage.onChanged.removeListener(settingsChanged)
}
start()
