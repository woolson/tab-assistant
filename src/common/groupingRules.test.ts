import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInThisContext } from 'node:vm'
import ts from 'typescript'
import type { RuleItem } from '../pages/Background/types.ts'
import type { GroupingCondition, GroupingConditions } from './groupingRules.ts'

// Node's strip-only mode cannot load the persisted TypeScript enum.
function loadModule<T>(path: URL, require?: (name: string) => unknown): T {
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  runInThisContext(`(function (exports, require) {${outputText}\n})`)(exports, require)
  return exports as T
}

const types = loadModule<typeof import('../pages/Background/types.ts')>(new URL('../pages/Background/types.ts', import.meta.url))
const { MatchTypeEnum } = types
const { addBookmarkUrlToMatchSet, createGroupingRuleMatcher, readGroupingConditions } = loadModule<typeof import('./groupingRules.ts')>(
  new URL('./groupingRules.ts', import.meta.url),
  () => types,
)

const base = { ruleId: 'news', name: '新闻网站', groupTitle: '新闻', priority: 0, sortIndex: 0 }
const conditionRule = (conditions: GroupingCondition[], conditionMode: GroupingConditions['conditionMode'] = 'all'): RuleItem => ({
  ...base, matchType: MatchTypeEnum.Condition, conditionMode, conditions,
})
const matches = (rule: RuleItem, url: string, title?: string) => createGroupingRuleMatcher([rule])(url, new URL(url), title) === rule

test('any condition groups multiple exact domains and excludes similarly named domains', () => {
  const rule = conditionRule([
    { field: 'domain', operator: 'equals', value: 'news.qq.com' },
    { field: 'domain', operator: 'equals', value: 'news.163.com' },
  ], 'any')
  assert.ok(matches(rule, 'https://NEWS.QQ.COM:8080/world'))
  assert.ok(matches(rule, 'https://news.163.com/'))
  assert.ok(!matches(rule, 'https://news.qq.com.example/'))
  assert.ok(!matches(rule, 'https://m.news.163.com/'))
})

test('all conditions can combine a domain, title, path, URL, query value and fragment', () => {
  const rule = conditionRule([
    { field: 'domain', operator: 'domainOrSubdomain', value: 'EXAMPLE.com.' },
    { field: 'title', operator: 'contains', value: 'Release notes' },
    { field: 'path', operator: 'startsWith', value: '/releases/' },
    { field: 'url', operator: 'startsWith', value: 'https://' },
    { field: 'query', parameter: 'track', operator: 'equals', value: 'Stable Channel' },
    { field: 'fragment', operator: 'regexp', value: '^v[0-9]+$' },
  ])
  const url = 'https://docs.example.com/releases/current?track=beta&track=Stable+Channel#v2'
  assert.ok(matches(rule, url, 'Latest RELEASE NOTES'))
  assert.ok(matches(rule, url.replace('docs.example.com', 'example.com'), 'RELEASE NOTES'))
  assert.ok(!matches(rule, url.replace('docs.example.com', 'myexample.com'), 'Release notes'))
  assert.ok(!matches(rule, url.replace('/releases/', '/archive/'), 'Release notes'))
  assert.ok(!matches(rule, url.replace('Stable+Channel', 'stable+channel'), 'Release notes'))
  assert.ok(!matches(rule, url.replace('#v2', '#V2'), 'Release notes'))
  assert.ok(!matches(rule, url.replace('https://', 'http://'), 'Release notes'))
  assert.ok(!matches(rule, url, 'Getting started'))
  assert.ok(!matches(rule, url))
})

test('query existence is distinct from the value of a present parameter', () => {
  const has = conditionRule([{ field: 'query', parameter: 'flag', operator: 'exists' }])
  const missing = conditionRule([{ field: 'query', parameter: 'flag', operator: 'notExists' }])
  const blank = conditionRule([{ field: 'query', parameter: 'flag', operator: 'regexp', value: '^$' }])
  assert.ok(matches(has, 'https://example.com/?flag'))
  assert.ok(matches(blank, 'https://example.com/?flag'))
  assert.ok(!matches(missing, 'https://example.com/?flag'))
  assert.ok(!matches(has, 'https://example.com/?Flag#a?flag=true'))
  assert.ok(!matches(blank, 'https://example.com/'))
  assert.ok(matches(missing, 'https://example.com/'))
})

test('negative text operators require an available title or fragment', () => {
  const rule = conditionRule([
    { field: 'title', operator: 'notContains', value: 'archive' },
    { field: 'fragment', operator: 'notContains', value: 'comment' },
  ])
  assert.ok(matches(rule, 'https://example.com/#intro', 'Documentation'))
  assert.ok(!matches(rule, 'https://example.com/#intro', 'ARCHIVE'))
  assert.ok(!matches(rule, 'https://example.com/#intro', ''))
  assert.ok(!matches(rule, 'https://example.com/', 'Documentation'))
})

test('legacy rules retain exact hosts, URL regex semantics and priority across match types', () => {
  const domain: RuleItem = { ...base, ruleId: 'domain', matchType: MatchTypeEnum.Domain, matchContent: 'example.com:8443', priority: 3 }
  const regex: RuleItem = { ...base, ruleId: 'regex', matchType: MatchTypeEnum.RegExp, matchContent: '/News$', priority: 2 }
  const conditional = conditionRule([{ field: 'domain', operator: 'equals', value: 'example.com' }])
  const match = createGroupingRuleMatcher([conditional, regex, domain])
  const winner = (url: string) => match(url, new URL(url))
  assert.equal(winner('https://example.com:8443/News'), domain)
  assert.equal(winner('https://example.com/News'), regex)
  assert.equal(winner('https://example.com:443/news'), conditional)
  assert.equal(winner('https://sub.example.com:8443/news'), undefined)
  const tie = createGroupingRuleMatcher([conditional, { ...regex, priority: 0 }])
  assert.equal(tie('https://example.com/News', new URL('https://example.com/News')), conditional)
})

test('disabled rules of all match types yield to the next enabled rule', () => {
  const disabled: RuleItem[] = [
    { ...conditionRule([{ field: 'title', operator: 'equals', value: 'News' }]), enabled: false, priority: 3 },
    { ...base, ruleId: 'domain', matchType: MatchTypeEnum.Domain, matchContent: 'example.com', enabled: false, priority: 2 },
    { ...base, ruleId: 'regexp', matchType: MatchTypeEnum.RegExp, matchContent: '/news$', enabled: false, priority: 1 },
  ]
  const legacy: RuleItem = { ...base, ruleId: 'legacy', matchType: MatchTypeEnum.Domain, matchContent: 'example.com' }
  const url = 'https://example.com/news'
  const winner = (rules: RuleItem[]) => createGroupingRuleMatcher(rules)(url, new URL(url), 'News')

  assert.equal(winner(disabled), undefined)
  assert.equal(winner([...disabled, legacy]), legacy)
  for (const rule of disabled) {
    const enabled = { ...rule, enabled: true }
    assert.equal(winner([legacy, ...disabled, enabled]), enabled)
  }
})

test('conditions validate allowed comparisons and values before a rule can match', () => {
  const cases = [
    { condition: { field: 'domain', operator: 'startsWith', value: 'app' }, field: 'operator', code: 'format' },
    { condition: { field: 'domain', operator: 'equals', value: 'https://example.com/' }, field: 'value', code: 'domain' },
    { condition: { field: 'url', operator: 'regexp', value: '[' }, field: 'value', code: 'regexp' },
    { condition: { field: 'query', operator: 'exists', parameter: ' ' }, field: 'parameter', code: 'format' },
  ]
  for (const { condition, field, code } of cases) {
    assert.deepEqual(readGroupingConditions('all', [condition]), { error: { field: `conditions[0].${field}`, code } })
    assert.ok(!matches(conditionRule([condition as GroupingCondition]), 'https://example.com/'))
  }
  assert.deepEqual(readGroupingConditions('all', []), { error: { field: 'conditions', code: 'format' } })
})

test('bookmark folder rules match urls in their bound folder set and respect rule priority and enabled state', () => {
  const folderUrls = new Map([
    ['folder-fe', { exactUrls: new Set<string>(), pageUrls: new Set<string>() }],
  ])
  addBookmarkUrlToMatchSet(folderUrls.get('folder-fe')!, 'http://ant.design/components/tree')
  addBookmarkUrlToMatchSet(folderUrls.get('folder-fe')!, 'portal.example.com/#/console')

  const bookmarkRule: RuleItem = {
    ...base,
    ruleId: 'bm-fe',
    name: '前端常用',
    groupTitle: '前端常用',
    matchType: MatchTypeEnum.Bookmark,
    bookmarkFolderId: 'folder-fe',
    priority: 2,
  }
  const domainFallbackRule: RuleItem = {
    ...base,
    ruleId: 'domain-ant',
    matchType: MatchTypeEnum.Domain,
    matchContent: 'ant.design',
    priority: 1,
  }

  const match = createGroupingRuleMatcher([domainFallbackRule, bookmarkRule], folderUrls)
  assert.equal(match('https://ant.design/components/tree#api', new URL('https://ant.design/components/tree#api')), bookmarkRule)
  assert.equal(match('http://ant.design/components/tree', new URL('http://ant.design/components/tree')), bookmarkRule)
  assert.equal(match('https://ant.design/docs/react/introduce', new URL('https://ant.design/docs/react/introduce')), domainFallbackRule)
  assert.equal(match('https://portal.example.com/#/console', new URL('https://portal.example.com/#/console')), bookmarkRule)
  assert.equal(match('http://portal.example.com/#/console', new URL('http://portal.example.com/#/console')), bookmarkRule)
  assert.equal(match('https://portal.example.com/#/billing', new URL('https://portal.example.com/#/billing')), undefined)

  const disabledMatch = createGroupingRuleMatcher([domainFallbackRule, { ...bookmarkRule, enabled: false }], folderUrls)
  assert.equal(disabledMatch('https://ant.design/components/tree', new URL('https://ant.design/components/tree')), domainFallbackRule)
})
