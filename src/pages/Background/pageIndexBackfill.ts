import { getLastActiveMap } from '../../common/tabActivity'

const IDLE_SECONDS = 30
const BATCH_SIZE = 2
const BATCH_INTERVAL_MS = 1000
const INJECTION_TIMEOUT_MS = 4000
const PROGRESS_KEY = 'TA_PAGE_INDEX_BACKFILL'

type LoadedTab = chrome.tabs.Tab & { lastAccessed?: number; frozen?: boolean }
type Candidate = { id: number; url: string }
type Plan = {
  revision: number
  queue: Candidate[]
  candidateIds: Set<number>
  completed: Set<number>
  permitted: Map<number, string>
}

export function pageIndexTab(tab: chrome.tabs.Tab): tab is LoadedTab & { id: number; url: string } {
  return typeof tab.id === 'number' && !!tab.url && !tab.incognito && !tab.discarded &&
    !(tab as LoadedTab).frozen
}

function isIdle(): Promise<boolean> {
  if (!chrome.idle?.queryState) return Promise.resolve(false)
  return new Promise(resolve => chrome.idle.queryState(IDLE_SECONDS, state => resolve(state === 'idle')))
}

export async function injectWithTimeout(operation: Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      operation,
      new Promise<void>(resolve => { timer = setTimeout(resolve, INJECTION_TIMEOUT_MS) }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export function createPageIndexBackfill(inject: (tabId: number, url: string) => Promise<unknown>) {
  let current: Plan | undefined
  let running = false
  let wakeRequested = false
  let idleGeneration = 0

  function persist(plan: Plan) {
    return chrome.storage.session?.set({ [PROGRESS_KEY]: { revision: plan.revision, completed: Array.from(plan.completed) } }).catch(() => {})
  }

  async function drain(plan: Plan) {
    while (current === plan && plan.queue.length && await isIdle() && current === plan) {
      const idleAtStart = idleGeneration
      const batch = plan.queue.splice(0, BATCH_SIZE).filter(tab => !plan.completed.has(tab.id))
      if (!batch.length) continue
      const live = await Promise.all(batch.map(async candidate => {
        const tab = await chrome.tabs.get(candidate.id).catch(() => undefined)
        return tab && pageIndexTab(tab) && tab.url === candidate.url && tab.status !== 'loading' ? candidate : undefined
      }))
      if (current !== plan) return
      if (idleGeneration !== idleAtStart || !await isIdle() || idleGeneration !== idleAtStart) {
        plan.queue.unshift(...batch)
        return
      }
      if (current !== plan) return
      const ready = live.filter((tab): tab is Candidate => !!tab && !plan.completed.has(tab.id))
      ready.forEach(tab => plan.permitted.set(tab.id, tab.url))
      if (ready.length) {
        await injectWithTimeout(Promise.allSettled(ready.map(tab => inject(tab.id, tab.url))))
        // Let the injected scripts deliver their one-shot summaries before advancing the batch.
        await new Promise(resolve => setTimeout(resolve, BATCH_INTERVAL_MS))
      }
      if (current !== plan) return
      plan.permitted.clear()
      if (idleGeneration !== idleAtStart) {
        plan.queue.unshift(...batch)
        return
      }
      batch.forEach(tab => plan.completed.add(tab.id))
      await persist(plan)
    }
  }

  function wake() {
    if (running) { wakeRequested = true; return }
    const plan = current
    if (!plan?.queue.length) return
    running = true
    void drain(plan).catch(() => {}).finally(() => {
      running = false
      if (wakeRequested) { wakeRequested = false; wake() }
    })
  }

  chrome.idle?.setDetectionInterval?.(IDLE_SECONDS)
  chrome.idle?.onStateChanged?.addListener(state => {
    if (state === 'idle') wake()
    else { idleGeneration++; current?.permitted.clear() }
  })

  return {
    async schedule(tabs: chrome.tabs.Tab[], revision: number) {
      const [storedProgress, recentlyUsed] = await Promise.all([
        chrome.storage.session?.get(PROGRESS_KEY).catch(() => undefined),
        getLastActiveMap().catch(() => ({} as Record<string, number>)),
      ])
      const progress = storedProgress?.[PROGRESS_KEY]
      const completed = new Set<number>(progress?.revision === revision && Array.isArray(progress.completed) ? progress.completed : [])
      if (current?.revision === revision) current.completed.forEach(id => completed.add(id))
      const lastUsed = (tab: LoadedTab & { id: number }) => tab.lastAccessed ?? recentlyUsed[tab.id] ?? 0
      const candidates = tabs.filter(pageIndexTab)
      const candidateIds = new Set(candidates.map(tab => tab.id))
      completed.forEach(id => { if (!candidateIds.has(id)) completed.delete(id) })
      const queue = candidates.filter(tab => !completed.has(tab.id))
        .sort((left, right) => lastUsed(right) - lastUsed(left) || right.id - left.id)
        .map(tab => ({ id: tab.id, url: tab.url }))
      current = { revision, queue, candidateIds, completed, permitted: new Map() }
      wake()
    },
    cancel() { current = undefined },
    authorize(tabId: number, url: string): (() => boolean) | undefined {
      const plan = current
      const generation = idleGeneration
      if (plan?.permitted.get(tabId) === url) return () => current === plan && idleGeneration === generation
    },
    completed(tabId: number) {
      const plan = current
      if (!plan?.candidateIds.has(tabId) || plan.completed.has(tabId)) return
      plan.completed.add(tabId)
      void persist(plan)
    },
  }
}
