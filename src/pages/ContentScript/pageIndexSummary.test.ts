import assert from 'node:assert/strict'
import test from 'node:test'
import { readPageIndexSummary } from './pageIndexSummary.ts'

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
