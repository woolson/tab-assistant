import { pageIndexKey, pageIndexText } from '../../common/pageIndex'
import { PAGE_TITLE_HOUR_MS, type CachedPageTitle, type PageTitleCacheValue } from '../../common/pageTitles'

const STORAGE_KEY = 'TA_PAGE_TITLE_CACHE'
const MAX_ENTRIES = 2048
type Entry = PageTitleCacheValue & { capturedAt: number }
type Entries = Record<string, Entry>

async function routeKey(top: URL, frame?: URL) {
  const [topKey, frameKey] = await Promise.all([pageIndexKey(top.href), frame && pageIndexKey(frame.href)])
  if (topKey && (!frame || frameKey)) return { topKey, key: frameKey ? `${topKey}:${frameKey}` : topKey }
}

function expiresAt(entry: Entry, cacheHours: number) {
  return Math.min(Number.MAX_SAFE_INTEGER, entry.capturedAt + cacheHours * PAGE_TITLE_HOUR_MS)
}

export function createPageTitleCache(getHours: () => Promise<number>) {
  let entries: Promise<Entries> | undefined
  let writes = Promise.resolve()

  function read(): Promise<Entries> {
    return entries ??= chrome.storage.local.get(STORAGE_KEY).then<Entries>(stored => stored[STORAGE_KEY] || {}).catch(() => ({}))
  }

  async function lookup(top: URL, frame?: URL): Promise<CachedPageTitle | undefined> {
    try {
      const hours = await getHours()
      if (!hours) return
      const route = await routeKey(top, frame)
      const entry = route && (await read())[route.key]
      if (!entry || expiresAt(entry, hours) <= Date.now()) return
      const until = expiresAt(entry, hours)
      if ('label' in entry && entry.label) return { label: entry.label, expiresAt: until }
      if (!frame && 'useFrame' in entry && entry.useFrame) return { useFrame: true, expiresAt: until }
    } catch { /* Cache availability must not affect titles. */ }
  }

  async function remember(top: URL, value: string, frame?: URL): Promise<void> {
    const label = pageIndexText(value, 80)
    if (!label || !await getHours().catch(() => 0)) return
    const route = await routeKey(top, frame).catch(() => undefined)
    if (!route) return

    const write = writes.then(async () => {
      const hours = await getHours()
      if (!hours) return
      const now = Date.now()
      const stored = await read()
      const existing = stored[route.key]
      const current = existing && expiresAt(existing, hours) > now
      const unchanged = current && 'label' in existing && existing.label === label
      const parent = stored[route.topKey]
      const needsFrameMarker = frame && (!parent || !('useFrame' in parent) || expiresAt(parent, hours) <= now)
      if (unchanged && !needsFrameMarker) return

      const next = { ...stored }
      if (!unchanged) next[route.key] = { label, capturedAt: now }
      if (needsFrameMarker) next[route.topKey] = { useFrame: true, capturedAt: now }
      const retained = Object.fromEntries(Object.entries(next).filter(([, entry]) => expiresAt(entry, hours) > now)
        .sort((left, right) => right[1].capturedAt - left[1].capturedAt).slice(0, MAX_ENTRIES))
      await chrome.storage.local.set({ [STORAGE_KEY]: retained })
      entries = Promise.resolve(retained)
    })
    writes = write.catch(() => {})
    await writes
  }

  return { lookup, remember }
}

export type PageTitleCache = ReturnType<typeof createPageTitleCache>
