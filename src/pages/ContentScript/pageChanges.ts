import { collectPageContent, pageContentSignature } from '../../common/pageContent'

/** Observe only a bounded summary; messages contain a digest, never page text. */
export function watchPageContentChanges(notify: (url: string, signature: string) => void): () => void {
  return watchStablePage(url => ({ signature: pageContentSignature(url, document.title, collectPageContent()), value: undefined }),
    (url, signature) => notify(url, signature))
}

export function watchStablePage<T>(read: (url: string) => { signature: string; value: T },
  notify: (url: string, signature: string, value: T) => void, includeInitial = false): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastSent = 0
  let candidate: string | undefined
  let previous = includeInitial ? undefined : read(location.href).signature
  const schedule = () => {
    if (stopped || timer) return
    timer = setTimeout(() => {
      timer = undefined
      if (stopped) return
      const url = location.href
      const { signature, value } = read(url)
      if (signature === previous) { candidate = undefined; return }
      // Require two stable samples so a streaming update can settle without
      // unrelated DOM changes continually resetting the timer.
      if (signature !== candidate) { candidate = signature; schedule(); return }
      candidate = undefined
      previous = signature
      lastSent = Date.now()
      notify(url, signature, value)
    }, Math.max(1000, 5000 - (Date.now() - lastSent)))
  }
  const observer = new MutationObserver(records => {
    if (records.some(record => {
      const element = record.target instanceof Element ? record.target : record.target.parentElement
      return !element?.closest('nav, aside, footer, form, input, textarea, [contenteditable]:not([contenteditable="false"]):not([aria-readonly="true"]), [role="navigation"], .comments, #comments')
    })) schedule()
  })
  observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['content', 'hidden', 'aria-hidden', 'aria-selected', 'aria-current', 'class', 'style'] })
  window.addEventListener('popstate', schedule)
  window.addEventListener('hashchange', schedule)
  const navigation = (window as Window & { navigation?: EventTarget }).navigation
  if (includeInitial) {
    navigation?.addEventListener('navigatesuccess', schedule)
    window.addEventListener('pageshow', schedule)
    schedule()
  }
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
    observer.disconnect()
    window.removeEventListener('popstate', schedule)
    window.removeEventListener('hashchange', schedule)
    if (includeInitial) {
      navigation?.removeEventListener('navigatesuccess', schedule)
      window.removeEventListener('pageshow', schedule)
    }
  }
}
