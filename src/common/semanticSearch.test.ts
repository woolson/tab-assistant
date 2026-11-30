import assert from 'node:assert/strict'
import test from 'node:test'
import { hybridQuickSearch, matchesSemanticIdentifiers, normalizedVector, protectSearchOrder, requestSemantic, semanticDocument, semanticUrl, shouldUseSemanticSearch, emptySemanticStatus, SEMANTIC_DIMENSIONS, SEMANTIC_RUNTIME_VERSION, SEMANTIC_STATUS } from './semanticSearch.ts'
import type { QuickSearchItem } from './quickSearch.ts'
import { PAGE_INDEX_CONTROL } from './pageIndex.ts'

const item = (id: number, title: string, extra: Partial<QuickSearchItem> = {}): QuickSearchItem => ({ key: `tab:${id}`, kind: 'tab', id: String(id), title, url: `https://work.example/app?appId=${id}`, ...extra })

test('a current interface identifies an outdated background instead of repeating an obsolete storage error', async t => {
  const previous = (globalThis as any).chrome
  let response: any = { ok: true, status: { ...emptySemanticStatus(true), phase: 'error', error: 'storage' } }
  ;(globalThis as any).chrome = { runtime: { sendMessage: (_message: unknown, reply: (value: unknown) => void) => reply(response) } }
  t.after(() => { (globalThis as any).chrome = previous })
  assert.equal((await requestSemantic(SEMANTIC_STATUS)).status?.error, 'version')
  response = { ok: true, status: { ...emptySemanticStatus(true), phase: 'ready' }, runtimeVersion: SEMANTIC_RUNTIME_VERSION }
  assert.equal((await requestSemantic(SEMANTIC_STATUS)).status?.phase, 'ready')
  response = { ok: true, status: emptySemanticStatus() }
  assert.equal((await requestSemantic(SEMANTIC_STATUS)).status?.enabled, false)
  response = { ok: true, pageIndex: { enabled: false, allSites: false, origins: [] }, runtimeVersion: SEMANTIC_RUNTIME_VERSION - 1 }
  assert.deepEqual(await requestSemantic(PAGE_INDEX_CONTROL, { action: 'status' }), { ok: false, pageIndexIssue: 'version' })
  response.runtimeVersion = SEMANTIC_RUNTIME_VERSION
  assert.deepEqual(await requestSemantic(PAGE_INDEX_CONTROL, { action: 'status' }), response)
})

test('semantic documents retain task IDs, strip credentials/tracking and ignore visit-only changes', () => {
  const page = item(12364, '\u200b发布流水线', { group: '销售服务发版', url: 'https://work.example/app?appId=12364&flowId=7&token=secret&spm=tracking&utm_source=mail' })
  const document = semanticDocument(page)
  assert.match(document, /appId=12364&flowId=7/)
  assert.match(document, /销售服务发版/)
  assert.doesNotMatch(document, /secret|tracking|utm_source|\u200b/)
  assert.equal(document, semanticDocument({ ...page, active: true, currentWindow: true, lastAccessed: 999 }))
  assert.notEqual(document, semanticDocument({ ...page, url: page.url.replace('12364', '999') }))
  assert.ok(document.length <= 850)
  assert.doesNotMatch(semanticUrl('https://user:password@work.example/?api_key=secret&envId=7'), /password|secret|api_key/)
})

test('semantic hits cannot override an explicitly requested business identifier', () => {
  assert.equal(matchesSemanticIdentifiers(item(12364, '发布页面'), '找发布页面 appId=12364'), true)
  assert.equal(matchesSemanticIdentifiers(item(2, '发布页面'), '找发布页面 appId=12364'), false)
  assert.equal(matchesSemanticIdentifiers(item(12364, '发布页面'), 'appId=12364 flowId=7'), false)
})

test('hybrid search adds semantic-only matches, pins exact titles and obeys type filters', () => {
  const exact = item(1, '回滚手册')
  const related = item(2, '版本恢复操作指南')
  const saved = item(3, '部署恢复', { kind: 'bookmark', key: 'bookmark:3' })
  const hits = [{ item: related, score: .91 }, { item: saved, score: .9 }, { item: exact, score: .84 }]
  assert.equal(hybridQuickSearch([exact, related, saved], '回滚手册', 'all', hits)[0].key, exact.key)
  assert.ok(hybridQuickSearch([exact, related, saved], '发布失败如何恢复', 'all', hits).some(value => value.key === related.key))
  assert.deepEqual(hybridQuickSearch([exact, related, saved], '发布失败如何恢复', 'bookmark', hits).map(value => value.key), [saved.key])
  assert.deepEqual(hybridQuickSearch([related], '发布失败如何恢复', 'all', [{ item: related, score: .1 }]), [])
  assert.deepEqual(hybridQuickSearch([related], '发布失败如何恢复', 'all', [{ item: related, score: NaN }]), [])
  assert.deepEqual(hybridQuickSearch([exact, related], '', 'all', hits).map(value => value.key), [exact.key, related.key])
})

test('hybrid metadata uses the current tab/window snapshot instead of stale index fields', () => {
  const page = item(1, '发布工作台', { currentWindow: true, active: true })
  const hits = [{ item: { ...page, currentWindow: false, active: false }, score: .9 }]
  assert.equal(hybridQuickSearch([page], '我要发版', 'all', hits)[0].currentWindow, true)
})

test('near-tied publication results favor the requested operation rather than an unrelated sales dashboard', () => {
  const release = item(1, '销售发布流水线'), report = item(2, '销售日报数据看板')
  const hits = [{ item: report, score: .872 }, { item: release, score: .866 }]
  assert.equal(hybridQuickSearch([release, report], '我要给销售服务发版', 'all', hits)[0].key, release.key)
  assert.deepEqual(hybridQuickSearch([release], '我要给销售服务发版', 'all', [{ item: report, score: .99 }]), [])
  assert.deepEqual(hybridQuickSearch([release], '外星文明的蘑菇种植技术', 'all', [{ item: release, score: .832 }]), [])
  assert.equal(shouldUseSemanticSearch('zzzzrandomnomatch123'), false)
  assert.equal(shouldUseSemanticSearch('https://work.example/app?appId=1'), false)
  assert.equal(shouldUseSemanticSearch('API authentication'), true)
})

test('interaction protection keeps existing numeric targets, appends new hits and removes deleted sources', () => {
  const a = item(1, 'A'), b = item(2, 'B'), c = item(3, 'C')
  const protectedRows = protectSearchOrder([a, b], [c, b, a], [a, b, c])
  assert.deepEqual(protectedRows.map(value => value.key), [a.key, b.key, c.key])
  assert.deepEqual(protectSearchOrder(protectedRows, [c, a], [a, c]).map(value => value.key), [a.key, c.key])
  assert.equal(protectSearchOrder([a], [{ ...a, title: 'Updated' }], [a])[0].title, 'Updated')
})

test('embedding vectors are validated before persistence or scoring', () => {
  const vector = new Float32Array(SEMANTIC_DIMENSIONS); vector[0] = 3; vector[1] = 4
  const normalized = normalizedVector(vector)
  assert.ok(Math.abs(normalized[0] - .6) < .0001)
  assert.throws(() => normalizedVector([1, 2]), /invalid-vector/)
  assert.throws(() => normalizedVector(new Float32Array(SEMANTIC_DIMENSIONS)), /invalid-vector/)
  vector[10] = NaN
  assert.throws(() => normalizedVector(vector), /invalid-vector/)
})
