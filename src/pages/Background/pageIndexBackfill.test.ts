import assert from 'node:assert/strict'
import test from 'node:test'
import { TAB_LAST_ACTIVE_KEY } from '../../common/tabActivity.ts'
import { createPageIndexBackfill } from './pageIndexBackfill.ts'

test('idle backfill uses recent activity, caps each batch, and pauses when the user returns', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const originalChrome = (globalThis as any).chrome
  const tab = (id: number, extra = {}) => ({ id, url: `https://example.test/${id}`, status: 'complete', ...extra })
  const tabs = [tab(1, { lastAccessed: 200 }), tab(2), tab(3, { lastAccessed: 900 }), tab(4, { discarded: true }),
    tab(5, { incognito: true }), tab(6, { lastAccessed: 800 }), tab(7, { frozen: true })]
  const storage: Record<string, any> = {}
  let idleState = 'active'
  let stateChanged: (state: string) => void
  ;(globalThis as any).chrome = {
    idle: {
      setDetectionInterval: (seconds: number) => assert.equal(seconds, 30),
      queryState: (_seconds: number, callback: (state: string) => void) => callback(idleState),
      onStateChanged: { addListener: (listener: (state: string) => void) => { stateChanged = listener } },
    },
    storage: {
      local: { get: async () => ({ [TAB_LAST_ACTIVE_KEY]: { 2: 950 } }) },
      session: { get: async (key: string) => ({ [key]: storage[key] }), set: async (value: object) => { Object.assign(storage, value) } },
    },
    tabs: { get: async (id: number) => tabs.find(tab => tab.id === id) },
  }
  t.after(() => { (globalThis as any).chrome = originalChrome })
  const injections: number[] = []
  const scheduler = createPageIndexBackfill(async id => { injections.push(id) })
  const settle = () => new Promise(resolve => setImmediate(resolve))
  const change = (state: string) => { idleState = state; stateChanged!(state) }
  await scheduler.schedule(tabs as any, 1)
  await settle()
  assert.deepEqual(injections, [])
  change('idle')
  await settle()
  assert.deepEqual(injections, [2, 3])
  assert.equal(scheduler.authorize(2, 'https://example.test/other'), undefined)
  const stillIdle = scheduler.authorize(2, tabs[1].url)!
  assert.equal(stillIdle(), true)
  scheduler.completed(2)
  scheduler.completed(3)
  change('active')
  assert.equal(stillIdle(), false)
  t.mock.timers.tick(1000)
  await settle()
  assert.deepEqual(injections, [2, 3])

  change('idle')
  await settle()
  assert.deepEqual(injections, [2, 3, 6, 1])
  t.mock.timers.tick(1000)
  await settle()
  await scheduler.schedule(tabs as any, 1)
  await settle()
  assert.deepEqual(injections, [2, 3, 6, 1], 'completed pages should not be backfilled on the next wake-up')
})
