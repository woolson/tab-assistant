import assert from 'node:assert/strict'
import test from 'node:test'
import { hasPageIndexManifest, PAGE_INDEX_ALL_ORIGINS, pageIndexDocument, pageIndexIdentifiers, pageIndexKey, pageIndexLabel, pageIndexOrigin, pageIndexPattern, readPageIndexConfig } from './pageIndex.ts'

test('a loaded manifest without idle access cannot use the updated page indexing flow', () => {
  const oldManifest = { permissions: ['storage', 'scripting'], optional_host_permissions: PAGE_INDEX_ALL_ORIGINS }
  assert.equal(hasPageIndexManifest(oldManifest), false)
  assert.equal(hasPageIndexManifest({ ...oldManifest, permissions: [...oldManifest.permissions, 'idle'] }), true)
})

test('authorization normalizes a deep link to its exact HTTP(S) site', () => {
  assert.equal(pageIndexOrigin(' WAP.Example.com/app?appId=123#flow '), 'https://wap.example.com')
  assert.equal(pageIndexPattern(pageIndexOrigin('http://localhost:5173/page')!), 'http://localhost:5173/*')
  for (const value of ['https://*.example.com', 'https://name:password@example.com', 'file:///private/a', 'chrome://extensions', '//example.com']) {
    assert.equal(pageIndexOrigin(value), undefined, value)
  }
})

test('legacy global title settings are ignored while loading page index grants', () => {
  const stored = { enabled: true, revision: 4, grants: [{ origin: '*', id: 'all-sites' }] }
  assert.deepEqual(readPageIndexConfig(stored), stored)
  assert.deepEqual(readPageIndexConfig({ ...stored, allSiteTitles: true, titleOrigins: ['https://qi.ele.me'] }), stored)
})

test('page identities keep routes, IDs and environments distinct while ignoring tracking parameters', async () => {
  const first = 'https://wap.example.com/workbench?appId=123&flowId=7#/publish?envId=2'
  const duplicate = 'https://wap.example.com/workbench?flowId=7&utm_source=search&appId=123#/publish?envId=2'
  const identity = await pageIndexKey(first)
  assert.match(identity!, /^[0-9a-f]{64}$/)
  assert.equal(identity, await pageIndexKey(duplicate))
  assert.notEqual(identity, await pageIndexKey(first.replace('envId=2', 'envId=3')))
  assert.notEqual(identity, await pageIndexKey(first.replace('/publish', '/rollback')))
  assert.deepEqual(pageIndexIdentifiers(first), { appid: '123', flowid: '7', envid: '2' })
  assert.equal(pageIndexIdentifiers(first + '&envId=3').envid, '')
})

test('business summaries include approved fields and strip common credential text', () => {
  const summary = { title: '发布工作台', entity: '全渠道营销中心', environment: 'Pre-production', section: '集成工作流',
    detail: '等待审批 token=abc123 alice@example.com https://private.example/token', formValue: 'private form', rows: 'private row' }
  const page = pageIndexDocument(summary, 'wap')!
  assert.equal(page.environment, 'pre')
  assert.match(page.document, /全渠道营销中心[\s\S]*集成工作流[\s\S]*等待审批/)
  assert.doesNotMatch(page.document, /abc123|private|alice@example/)
  assert.equal(pageIndexDocument({ title: 'WAP' }, 'wap'), undefined)
})

test('a quick search label reuses indexed fields and removes repeated title and environment text', () => {
  const document = pageIndexDocument({ title: 'WAP', entity: 'gx-workspace 1.9.0', section: 'WAP › 应用详情 › 成员管理' }, 'wap')!.document
  assert.equal(pageIndexLabel(document, 'WAP'), 'gx-workspace 1.9.0 · 应用详情 · 成员管理')
  const release = '标题：发布工作台\n业务对象：营销中心\n模块：发布工作台 › 迭代列表 › 预发\n环境：预发\n状态：待审批'
  assert.equal(pageIndexLabel(release, '发布工作台'), '营销中心 · 迭代列表 · 预发 · 待审批')
  assert.equal(pageIndexLabel('标题：指南\n模块：指南\n摘要：服务限流的配置步骤。', '指南'), '服务限流的配置步骤。')
  assert.equal(pageIndexLabel('标题：WAP\n模块：Wap\n摘要：WAP', 'WAP'), '')
  assert.equal(Array.from(pageIndexLabel(`摘要：${'长'.repeat(100)}`, '普通页面')).length, 80)
})
