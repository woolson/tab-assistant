import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_PAGE_TITLE_CACHE_HOURS, PAGE_TITLE_HOUR_MS, pageTitleConfig } from '../../common/pageTitles.ts'
import { createPageTitleCache } from './pageTitleCache.ts'

test('dynamic titles expire from capture time and keep iframe routes separate', async t => {
  const before = globalThis.chrome
  t.after(() => { globalThis.chrome = before })
  const stored: Record<string, unknown> = {}
  globalThis.chrome = { storage: { local: {
    get: async (key: string) => ({ [key]: structuredClone(stored[key]) }),
    set: async (values: object) => { Object.assign(stored, structuredClone(values)) },
  } } } as unknown as typeof chrome
  const capturedAt = 100_000
  t.mock.timers.enable({ apis: ['Date'], now: capturedAt })
  let hours = pageTitleConfig({ enabled: true, domains: ['portal.example.com'] }).cacheHours
  assert.equal(hours, DEFAULT_PAGE_TITLE_CACHE_HOURS)
  const createCache = () => createPageTitleCache(async () => hours)
  const cache = createCache()
  const top = new URL('https://portal.example.com/details/1?ref=private-query')
  const shell = new URL('https://portal.example.com/app')
  const tenants = new URL('https://frame.example.com/#/tenants')
  const traces = new URL('https://frame.example.com/#/traces')
  await Promise.all([cache.remember(top, '审批助手'), cache.remember(shell, '租户管理', tenants), cache.remember(shell, 'Trace 列表', traces)])

  const restored = createCache()
  const expiresAt = capturedAt + 24 * PAGE_TITLE_HOUR_MS
  assert.deepEqual(await restored.lookup(top), { label: '审批助手', expiresAt })
  assert.deepEqual(await restored.lookup(shell), { useFrame: true, expiresAt })
  assert.deepEqual(await restored.lookup(shell, tenants), { label: '租户管理', expiresAt })
  assert.deepEqual(await restored.lookup(shell, traces), { label: 'Trace 列表', expiresAt })
  assert.equal(await restored.lookup(top, tenants), undefined)
  assert.doesNotMatch(JSON.stringify(stored), /private-query|frame\.example\.com/)

  t.mock.timers.tick(PAGE_TITLE_HOUR_MS)
  await restored.remember(top, '审批助手')
  assert.equal((await restored.lookup(top))?.expiresAt, expiresAt, 'reusing a title does not extend its lifetime')
  hours = 1
  assert.equal(await restored.lookup(top), undefined)
  hours = 0
  assert.equal(await restored.lookup(shell, traces), undefined)
  await restored.remember(top, '禁用缓存时的标题')
  hours = 24
  assert.deepEqual(await restored.lookup(top), { label: '审批助手', expiresAt })
  t.mock.timers.tick(23 * PAGE_TITLE_HOUR_MS)
  assert.equal(await restored.lookup(top), undefined)
  assert.equal(await restored.lookup(shell, tenants), undefined)
  await restored.remember(top, '更新后的审批助手')
  assert.deepEqual(await restored.lookup(top), { label: '更新后的审批助手', expiresAt: expiresAt + 24 * PAGE_TITLE_HOUR_MS })
})
