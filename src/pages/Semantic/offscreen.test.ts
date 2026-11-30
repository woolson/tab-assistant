import assert from 'node:assert/strict'
import test from 'node:test'
import { SEMANTIC_HOST, SEMANTIC_RUNTIME_VERSION } from '../../common/semanticSearch.ts'

test('offscreen waits for worker readiness, reports startup errors and rejects page callers', async t => {
  const original = { chrome: (globalThis as any).chrome, Worker: globalThis.Worker, window: (globalThis as any).window }
  let listener: any
  const workers: MockWorker[] = []
  class MockWorker {
    onmessage?: (event: any) => void
    onerror?: (event: any) => void
    sent: any[] = []
    terminated = false
    constructor(url: string) { assert.equal(new URL(url).searchParams.get('runtime'), String(SEMANTIC_RUNTIME_VERSION)); workers.push(this) }
    postMessage(value: any) {
      this.sent.push(value)
      this.onmessage?.({ data: { id: value.id, ok: true, status: { enabled: true, phase: 'indexing', indexed: 0, total: value.snapshot.items.length } } })
    }
    terminate() { this.terminated = true }
  }
  ;(globalThis as any).chrome = { runtime: { id: 'test', getURL: (path: string) => 'chrome-extension://test/' + path, onMessage: { addListener: (value: any) => { listener = value } } } }
  ;(globalThis as any).Worker = MockWorker
  ;(globalThis as any).window = { addEventListener: () => {} }
  t.after(() => { (globalThis as any).chrome = original.chrome; (globalThis as any).Worker = original.Worker; (globalThis as any).window = original.window })
  await import('./offscreen.ts')
  const sender = { id: 'test', url: 'chrome-extension://test/background.bundle.js' }
  const request = (value: object) => new Promise<any>(resolve => listener({ type: SEMANTIC_HOST, ...value }, sender, resolve))
  assert.equal(listener({ type: SEMANTIC_HOST, action: 'sync' }, { id: 'test', url: 'chrome-extension://test/popup.html' }, () => {}), false)
  const sync = request({ action: 'sync', snapshot: { items: [{ title: 'private metadata' }] } })
  assert.equal(workers.length, 1)
  assert.equal(workers[0].sent.length, 0, 'metadata must wait for the worker script to finish loading')
  workers[0].onmessage?.({ data: { event: 'ready', runtimeVersion: SEMANTIC_RUNTIME_VERSION } })
  assert.equal((await sync).status.total, 1)
  workers[0].onerror?.({ message: 'Failed to load script' })
  const status = await request({ action: 'status' })
  assert.equal(status.status.error, 'worker')
  assert.equal(status.status.phase, 'error')
  assert.equal(workers[0].terminated, true)
  const failed = request({ action: 'sync', snapshot: { items: [] } })
  workers[1].onerror?.({ message: 'bootstrap failed before ready' })
  assert.equal((await failed).ok, false)
  assert.equal(workers[1].sent.length, 0)
  const stale = request({ action: 'sync', snapshot: { items: [{ title: 'private metadata' }] } })
  workers[2].onmessage?.({ data: { event: 'ready' } })
  const mismatch = await stale
  assert.equal(mismatch.status.error, 'version')
  assert.equal(workers[2].sent.length, 0, 'an outdated worker must not receive current search metadata')
})
