import assert from 'node:assert/strict'
import test from 'node:test'
import { readPageIndexSummary } from './pageIndexSummary.ts'
import { pageTitleLabel } from './pageTitle.ts'

test('the WAP header and current iteration section are retained while table rows are excluded', () => {
  function element(text: string, selectors: string[], region?: string) {
    return { text, selectors, parentElement: null, ownerDocument: doc, closest: (list: string) => region && list.includes(region) ? {} : null }
  }
  const doc: any = { title: 'WAP', defaultView: { getComputedStyle: () => ({}) },
    querySelector: () => undefined,
    querySelectorAll: (selectors: string) => elements.filter(node => selectors.split(',').some(selector => node.selectors.includes(selector.trim()))),
    createTreeWalker: (node: ReturnType<typeof element>) => {
      let unread = true
      return { nextNode: () => {
        if (!unread) return null
        unread = false
        return { nodeValue: node.text, parentElement: node }
      } }
    },
  }
  const elements = [
    element('其他应用的行标题', ['.app-name', 'h2'], 'table'),
    element('高校信息管理应用', ['.app-name', '.app-info-container .app-name']),
    element('待发布的迭代', ['h3']),
    element('预发', ['.ant-tabs-tab-active']),
    element('表格条目中的工作流', ['.flow-name'], 'table'),
  ]
  doc.body = { querySelectorAll: doc.querySelectorAll }
  const summary = readPageIndexSummary(doc, 'wap')
  assert.equal(summary.entity, '高校信息管理应用')
  assert.equal(summary.section, '待发布的迭代 › 预发')
  assert.equal(summary.environment, '预发')
  assert.doesNotMatch(JSON.stringify(summary), /其他应用|表格条目/)

  elements[1].selectors = ['[class^="app_app-name_"]']
  assert.equal(readPageIndexSummary(doc, 'wap').entity, '高校信息管理应用')
})

test('dynamic titles skip empty landmarks and use the current menu label for views without a heading', () => {
  type Fixture = ReturnType<typeof element>
  function find(elements: Fixture[], selectors: string) {
    return elements.filter(node => selectors.split(',').some(selector => node.selectors.includes(selector.trim())))
  }
  function element(text: string, selectors: string[], children: Fixture[] = []) {
    return {
      text, selectors, parentElement: null, ownerDocument: doc, closest: () => null,
      querySelectorAll: (query: string): Fixture[] => find(children, query),
    }
  }
  let elements: Fixture[] = []
  const doc: any = {
    title: '元启',
    defaultView: { getComputedStyle: () => ({}) },
    body: { querySelectorAll: () => [] },
    querySelector: () => null,
    querySelectorAll: (selectors: string) => find(elements, selectors),
    createTreeWalker: (node: Fixture) => {
      let unread = true
      return { nextNode: () => {
        if (!unread || !node.text) return null
        unread = false
        return { nodeValue: node.text, parentElement: node }
      } }
    },
  }
  const empty = element('', ['main'])
  const heading = element('租户管理', ['h1'])
  elements = [empty, element('租户管理', ['main'], [heading])]
  const tenant = readPageIndexSummary(doc, 'web')
  assert.equal(pageTitleLabel(doc, tenant, 'web', doc.title), '租户管理')

  const activeLabel = element('Trace 列表', ['nav button[data-menu-key][class*="_navItemActive__"] [class*="_navItemLabelText__"]'])
  elements = [empty, element('查询条件', ['main']), activeLabel]
  const trace = readPageIndexSummary(doc, 'web')
  assert.equal(pageTitleLabel(doc, trace, 'web', doc.title), 'Trace 列表')
})
