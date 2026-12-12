import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { CURRENT_RELEASE, RELEASE_190, RELEASE_180, RELEASE_170 } from '../../common/releaseNotes.ts'
import { acknowledgeUpdateNotice, hasUnreadUpdate, UPDATE_NOTICE_KEY } from '../../common/updateNotice.ts'
import { setupUpdateNotice } from './updateNotice.ts'

function event() {
  const listeners = new Set<(...args: any[]) => void>()
  return {
    listeners,
    addListener: (listener: (...args: any[]) => void) => { listeners.add(listener) },
    removeListener: (listener: (...args: any[]) => void) => { listeners.delete(listener) },
    emit: (...args: any[]) => { for (const listener of [...listeners]) listener(...args) },
  }
}

function browser(version = CURRENT_RELEASE.version, initial: Record<string, unknown> = {}, language = 'zh-CN') {
  const local = structuredClone(initial)
  const badge = { text: '', title: '', color: '' }
  const onChanged = event()
  const onInstalled = event()
  const api = {
    runtime: { onInstalled, getManifest: () => ({ version }) },
    i18n: { getUILanguage: () => language },
    storage: {
      onChanged,
      local: {
        get: async (key: string) => ({ [key]: structuredClone(local[key]) }),
        set: async (values: Record<string, unknown>) => {
          const changes: Record<string, unknown> = {}
          for (const [key, value] of Object.entries(values)) {
            changes[key] = { oldValue: structuredClone(local[key]), newValue: structuredClone(value) }
            local[key] = structuredClone(value)
          }
          onChanged.emit(changes, 'local')
        },
      },
    },
    action: {
      setBadgeText: async ({ text }: { text: string }) => { badge.text = text },
      setBadgeBackgroundColor: async ({ color }: { color: string }) => { badge.color = color },
      setTitle: async ({ title }: { title: string }) => { badge.title = title },
    },
  }
  return { api: api as unknown as typeof chrome, local, badge, onInstalled, onChanged }
}

async function waitFor(predicate: () => boolean) {
  for (let attempt = 0; attempt < 100 && !predicate(); attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 1))
  }
  assert.ok(predicate(), 'upgrade state did not settle')
}

test('the release introduction matches the packaged version and includes only available features', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'))
  assert.equal(CURRENT_RELEASE.version, pkg.version)
  assert.deepEqual(CURRENT_RELEASE.highlights.map(feature => feature.id), ['bookmarkGrouping', 'bookmarksTab'])
})

test('fresh installs, browser updates, same-version reloads and downgrades never announce an upgrade', async () => {
  const b = browser()
  await setupUpdateNotice(b.api).ready
  for (const details of [
    { reason: 'install' },
    { reason: 'chrome_update', previousVersion: '1.5.1' },
    { reason: 'update', previousVersion: CURRENT_RELEASE.version.replace(/\.0$/, '') },
    { reason: 'update', previousVersion: CURRENT_RELEASE.version },
    { reason: 'update', previousVersion: '99.0.0' },
    { reason: 'update', previousVersion: 'broken' },
    { reason: 'update' },
  ]) b.onInstalled.emit(details)
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.equal(b.local[UPDATE_NOTICE_KEY], undefined)
  assert.equal(b.badge.text, '')
})

test('upgrading from the previous release replaces its saved notice without changing other local settings', async () => {
  const b = browser(CURRENT_RELEASE.version, {
    [UPDATE_NOTICE_KEY]: { version: RELEASE_190.version, previousVersion: RELEASE_180.version, read: false },
    TA_SIDE_PANEL_GUIDE_PENDING: true,
    otherSetting: { enabled: true },
  })
  await setupUpdateNotice(b.api).ready
  assert.equal(b.badge.text, '')
  b.onInstalled.emit({ reason: 'update', previousVersion: RELEASE_190.version })
  await waitFor(() => b.badge.text === '新')
  assert.deepEqual(b.local[UPDATE_NOTICE_KEY], { version: CURRENT_RELEASE.version, previousVersion: RELEASE_190.version, read: false })
  assert.equal(b.local.TA_SIDE_PANEL_GUIDE_PENDING, true)
  assert.deepEqual(b.local.otherSetting, { enabled: true })
  assert.ok(b.badge.title.includes(CURRENT_RELEASE.version))
  assert.equal(hasUnreadUpdate(b.local[UPDATE_NOTICE_KEY], CURRENT_RELEASE.version), true)
})

test('unread notices survive worker restarts and use an English badge for an English browser', async () => {
  const state = { [UPDATE_NOTICE_KEY]: { version: CURRENT_RELEASE.version, previousVersion: RELEASE_170.version, read: false } }
  const b = browser(CURRENT_RELEASE.version, state, 'en-US')
  await setupUpdateNotice(b.api).ready
  assert.equal(b.badge.text, 'NEW')
  assert.deepEqual(b.local, state)
})

test('dismissing clears the badge across views and the same version stays read after a restart or duplicate event', async t => {
  const b = browser(CURRENT_RELEASE.version, { [UPDATE_NOTICE_KEY]: { version: CURRENT_RELEASE.version, previousVersion: RELEASE_170.version, read: false } })
  const previousChrome = (globalThis as any).chrome
  ;(globalThis as any).chrome = b.api
  t.after(() => { (globalThis as any).chrome = previousChrome })
  await setupUpdateNotice(b.api).ready
  let readChanges = 0
  b.onChanged.addListener(changes => { if (changes[UPDATE_NOTICE_KEY]?.newValue?.read) readChanges += 1 })
  await acknowledgeUpdateNotice(CURRENT_RELEASE.version)
  await waitFor(() => b.badge.text === '')
  assert.equal(hasUnreadUpdate(b.local[UPDATE_NOTICE_KEY], CURRENT_RELEASE.version), false)
  assert.equal(readChanges, 1)
  assert.equal(b.badge.title, 'TabAssistant')

  const restarted = browser(CURRENT_RELEASE.version, b.local)
  await setupUpdateNotice(restarted.api).ready
  restarted.onInstalled.emit({ reason: 'update', previousVersion: RELEASE_170.version })
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.equal((restarted.local[UPDATE_NOTICE_KEY] as any).read, true)
  assert.equal(restarted.badge.text, '')

  const [major, minor, patch] = CURRENT_RELEASE.version.split('.').map(Number)
  const nextVersion = `${major}.${minor}.${patch + 1}`
  const nextRelease = browser(nextVersion, b.local)
  await setupUpdateNotice(nextRelease.api).ready
  nextRelease.onInstalled.emit({ reason: 'update', previousVersion: CURRENT_RELEASE.version })
  await waitFor(() => nextRelease.badge.text === '新')
  assert.equal(hasUnreadUpdate(nextRelease.local[UPDATE_NOTICE_KEY], nextVersion), true)
})

test('an outdated view cannot acknowledge another version and malformed state cannot show a badge', async t => {
  const b = browser('1.7.0', { [UPDATE_NOTICE_KEY]: { version: '1.8.0', previousVersion: '1.7.0', read: false } })
  const previousChrome = (globalThis as any).chrome
  ;(globalThis as any).chrome = b.api
  t.after(() => { (globalThis as any).chrome = previousChrome })
  await setupUpdateNotice(b.api).ready
  await acknowledgeUpdateNotice('1.7.0')
  assert.equal((b.local[UPDATE_NOTICE_KEY] as any).read, false)
  assert.equal(b.badge.text, '')
  for (const value of [true, {}, { version: '1.7.0', previousVersion: '1.5.1' }, { version: '1.7.0', previousVersion: 'broken', read: false }]) {
    assert.equal(hasUnreadUpdate(value, '1.7.0'), false)
  }
})

test('an upgrade arriving during badge restoration is handled after the initial read without losing the notice', async () => {
  const b = browser()
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const originalGet = b.api.storage.local.get
  let firstRead = true
  ;(b.api.storage.local as any).get = async (key: string) => {
    if (firstRead) { firstRead = false; await gate }
    return originalGet(key)
  }
  const worker = setupUpdateNotice(b.api)
  b.onInstalled.emit({ reason: 'update', previousVersion: '1.5.1' })
  release()
  await worker.ready
  await waitFor(() => b.badge.text === '新')
  assert.equal(hasUnreadUpdate(b.local[UPDATE_NOTICE_KEY], CURRENT_RELEASE.version), true)
})
