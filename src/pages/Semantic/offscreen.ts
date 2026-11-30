import { emptySemanticStatus, SEMANTIC_DATABASE, SEMANTIC_HOST, SEMANTIC_MODEL_CACHE, SEMANTIC_RUNTIME_VERSION } from '../../common/semanticSearch'

let worker: Worker | undefined
let readiness: Promise<boolean> | undefined
let finishStarting: ((ready: boolean) => void) | undefined
let serial = 0
let status = emptySemanticStatus(true)
const waiting = new Map<number, (value: object) => void>()

function terminate() {
  worker?.terminate(); worker = undefined
  finishStarting?.(false); finishStarting = undefined; readiness = undefined
  waiting.forEach(resolve => resolve({ ok: false })); waiting.clear()
}
function ready(): Promise<boolean> {
  if (!worker) {
    try { worker = new Worker(chrome.runtime.getURL(`semanticWorker.bundle.js?runtime=${SEMANTIC_RUNTIME_VERSION}`)) }
    catch { status = { ...status, phase: 'error', error: 'worker' }; return Promise.resolve(false) }
    const current = worker
    readiness = new Promise(resolve => {
      const timer = setTimeout(() => {
        status = { ...status, phase: 'error', error: 'worker' }; terminate()
      }, 10_000)
      finishStarting = result => { clearTimeout(timer); resolve(result) }
    })
    current.onmessage = event => {
      if (worker !== current) return
      if (event.data.event === 'ready') {
        if (event.data.runtimeVersion !== SEMANTIC_RUNTIME_VERSION) { status = { ...status, phase: 'error', error: 'version' }; terminate(); return }
        finishStarting?.(true); finishStarting = undefined; return
      }
      if (event.data.event === 'status') { status = event.data.status; return }
      waiting.get(event.data.id)?.(event.data)
      waiting.delete(event.data.id)
    }
    current.onerror = () => { status = { ...status, phase: 'error', error: 'worker' }; terminate() }
  }
  return readiness!
}
async function request(value: object): Promise<any> {
  if (!await ready() || !worker) return { ok: false, status }
  const id = ++serial
  return new Promise(resolve => {
    const timer = setTimeout(() => { waiting.delete(id); resolve({ ok: false, status }) }, 20_000)
    waiting.set(id, response => { clearTimeout(timer); resolve(response) })
    worker!.postMessage({ id, assetBase: chrome.runtime.getURL('/'), ...value })
  })
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== SEMANTIC_HOST || sender.id !== chrome.runtime.id || sender.tab || sender.url && sender.url !== chrome.runtime.getURL('background.bundle.js')) return false
  void (async () => {
    if (message.action === 'status') return { ok: true, status }
    if (message.action === 'clear') {
      terminate()
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase(SEMANTIC_DATABASE)
        const timer = setTimeout(() => reject(new Error('storage')), 5000)
        request.onsuccess = () => { clearTimeout(timer); resolve() }
        request.onerror = () => { clearTimeout(timer); reject(new Error('storage')) }
      })
      await caches.delete(SEMANTIC_MODEL_CACHE)
      status = emptySemanticStatus(false)
      return { ok: true, status }
    }
    return request(message)
  })().then(value => respond({ ...value, runtimeVersion: SEMANTIC_RUNTIME_VERSION }), () => respond({ ok: false, runtimeVersion: SEMANTIC_RUNTIME_VERSION }))
  return true
})

window.addEventListener('unload', terminate)
