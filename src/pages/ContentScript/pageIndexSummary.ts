import { pageIndexEnvironment, pageIndexText, type PageIndexKind, type PageIndexSummary } from '../../common/pageIndex'

const PRIVATE_REGIONS = [
  'script', 'style', 'template', 'noscript', 'form', 'input', 'select', 'textarea',
  '[contenteditable]:not([contenteditable="false"]):not([aria-readonly="true"])',
  '[hidden]', '[inert]', '[aria-hidden="true"]', '[role="dialog"]', '[role="log"]',
  '.comments', '#comments', '[data-sensitive]', '[data-private]',
].join(',')
const DATA_REGIONS = 'table, [role="grid"], [role="table"], pre, code, nav, aside, footer, [role="navigation"], [role="menu"], [role="menubar"], .ant-menu, .next-menu, .semi-navigation'
const HIDDEN_REGIONS = '[hidden], [inert], [aria-hidden="true"]'
const PROSE_REGIONS = `${PRIVATE_REGIONS}, ${DATA_REGIONS}, header, button, [role="button"], [role="tab"], [role="status"], [aria-busy="true"]`
const CONTENT_ROOTS = 'main, [role="main"], article, [role="document"], .ant-layout-content, .next-shell-main, .next-shell-content, .semi-layout-content'
const LOADING_TEXT = /^(?:\s*(?:(?:正在|数据)?加载中|请稍候|loading|please wait|暂无数据|no data)[\s.…。!！]*)$/i

function visible(element: Element | null, excluded = PRIVATE_REGIONS): boolean {
  if (!element || element.closest(excluded)) return false
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = node.ownerDocument.defaultView?.getComputedStyle(node)
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse' || style?.opacity === '0') return false
  }
  return true
}

export { CONTENT_ROOTS as PAGE_INDEX_CONTENT_ROOTS, visible as pageIndexElementVisible, LOADING_TEXT as PAGE_INDEX_LOADING_TEXT }

function fieldText(element: Element | null, max = 96, excluded = PRIVATE_REGIONS, maxNodes = 32): string {
  if (!element || !visible(element, excluded)) return ''
  const walker = element.ownerDocument.createTreeWalker(element, 4)
  const parts: string[] = []
  let length = 0
  for (let index = 0; index < maxNodes && length < max; index++) {
    const node = walker.nextNode()
    if (!node) break
    if (!visible(node.parentElement, excluded)) continue
    const text = pageIndexText(node.nodeValue, max - length)
    if (text && !LOADING_TEXT.test(text)) { parts.push(text); length += text.length + 1 }
  }
  return parts.join(' ')
}

function first(root: ParentNode, selectors: string, max?: number, skipData = false): string {
  for (const node of Array.from(root.querySelectorAll(selectors)).slice(0, 16)) {
    if (skipData && node.closest(DATA_REGIONS)) continue
    const text = fieldText(node, max)
    if (text) return text
  }
  return ''
}

function namedFields(root: ParentNode): Map<string, Element> {
  const fields = new Map<string, Element>()
  const labels = root.querySelectorAll('dt, .ant-descriptions-item-label, .next-description-label, [data-field-label]')
  for (const node of Array.from(labels).slice(0, 40)) {
    if (node.closest(DATA_REGIONS) && !node.closest('.ant-descriptions, .next-description, [data-page-details]')) continue
    const label = fieldText(node, 24).replace(/[：:\s]+$/, '').toLowerCase()
    const value = node.nextElementSibling
    if (label && value && visible(value) && !fields.has(label)) fields.set(label, value)
  }
  return fields
}

export function readPageIndexSummary(doc: Document, kind: PageIndexKind, nativeTitle = doc.title): PageIndexSummary {
  if (Array.from(doc.querySelectorAll('input[type="password"], input[autocomplete="one-time-code"]'))
    .some(input => visible(input, HIDDEN_REGIONS))) return {}
  const root = Array.from(doc.querySelectorAll(CONTENT_ROOTS)).slice(0, 16).find(node => fieldText(node, 32)) || doc.body
  if (!root) return {}
  const title = pageIndexText(nativeTitle, 80)
  const heading = first(root, 'h1, [role="heading"][aria-level="1"], .ant-page-header-heading-title, .next-page-header-title', 80, true) ||
    first(root, 'h2, h3, [role="heading"]', 80, true)
  const breadcrumb = first(doc, '.ant-breadcrumb, .next-breadcrumb, [data-page-breadcrumb]') ||
    first(doc, '[aria-current="page"], .ant-menu-item-selected, .next-menu-item-selected, .semi-navigation-item-selected') ||
    first(doc, 'nav button[data-menu-key][class*="_navItemActive__"] [class*="_navItemLabelText__"]', 48)
  const selected = first(root, '[role="tab"][aria-selected="true"], .ant-tabs-tab-active, .next-tabs-tab.active', 32)
  const section = Array.from(new Set([breadcrumb, heading, selected].filter(Boolean))).join(' › ')

  if (kind === 'wap' || kind === 'quality') {
    const fields = namedFields(root)
    const read = (selectors: string, ...labels: string[]) =>
      first(root, selectors, undefined, true) || labels.map(label => fieldText(fields.get(label) || null)).find(Boolean) || ''
    const app = kind === 'wap' && first(doc, '.app-info-container .app-name, [class^="app_app-name_"], [class*=" app_app-name_"]', 64, true) ||
      read('[data-app-name], [data-application-name], .app-name, .application-name', '应用', '应用名', '应用名称', 'application', 'app name')
    const flow = read('[data-flow-name], [data-workflow-name], .flow-name, .workflow-name', '流水线', '流水线名称', '工作流', '工作流名称', 'pipeline', 'workflow')
    const project = kind === 'quality' ? read('[data-project-name], .project-name', '项目', '项目名称', 'project') : ''
    const rule = kind === 'quality' ? read('[data-rule-name], .rule-name', '规则', '规则名称', 'rule') : ''
    const object = kind === 'quality' ? read('[data-table-name], .table-name', '表名', '校验对象', '数据表', 'table') : ''
    const environment = read('[data-environment-name], [data-env-name], .environment-name, .env-name',
      '环境', '环境名称', '发布环境', '部署环境', '当前环境', 'environment') || (pageIndexEnvironment(selected) ? selected : '')
    const status = read('[data-flow-status], [data-rule-status], .workflow-status, .rule-status, .ant-page-header .ant-badge-status-text',
      '状态', '执行状态', '发布状态', '规则状态', 'status')
    const detail = kind === 'wap' ? read('[data-flow-description], .flow-description', '流程说明', '流水线描述') :
      read('[data-rule-description], .rule-description', '规则说明', '规则描述', '校验类型')
    return { title, entity: [app, flow, project, rule, object].filter(Boolean).join(' / '), section, environment, status, detail }
  }

  const paragraphSelector = kind === 'document' ? 'p, [data-block-type="paragraph"]' : 'p'
  const entity = first(root, '[data-agent-name], [data-app-name], [data-application-name], [data-page-title], .agent-name, .app-name, .page-title', 64, true)
  const paragraphs = Array.from(root.querySelectorAll(paragraphSelector)).slice(0, 24)
    .map(node => fieldText(node, 110, PROSE_REGIONS)).filter(Boolean).slice(0, 2)
  const prose = paragraphs.length ? paragraphs : [fieldText(root, 140, PROSE_REGIONS, 160)]
  const description = kind === 'web' ? pageIndexText(doc.querySelector('meta[name="description"], meta[property="og:description"]')?.getAttribute('content'), 100) : ''
  return { title, ...(entity ? { entity } : {}), section, detail: Array.from(new Set([...prose, description].filter(Boolean))).join(' ') }
}
