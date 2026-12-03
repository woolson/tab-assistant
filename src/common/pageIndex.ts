import { cleanTaskText } from './taskText'

export const PAGE_INDEX_CONFIG_KEY = 'TA_PAGE_INDEX'
export const PAGE_INDEX_CONTROL = 'ta:page-index-control'
export const PAGE_INDEX_LABELS = 'ta:page-index-labels'
export const PAGE_INDEX_READY = 'ta:page-index-ready'
export const PAGE_INDEX_CAPTURE = 'ta:page-index-capture'
export const PAGE_INDEX_ALL_SITES = '*'
export const PAGE_INDEX_ALL_ORIGINS = ['https://*/*', 'http://*/*']

export interface PageIndexGrant { origin: string; id: string }
export interface PageIndexConfig { enabled: boolean; revision: number; grants: PageIndexGrant[] }
export interface PageIndexSettings { enabled: boolean; origins: string[]; allSites: boolean; browserAllSites?: boolean }
export type PageIndexIssue = 'version' | 'settings' | 'permission' | 'index' | 'capture'
export type PageIndexKind = 'web' | 'wap' | 'document' | 'quality'
export type PageIndexEnvironment = 'pre' | 'production' | 'test' | 'daily'
export type PageIndexIdentifiers = Record<string, string>
export interface PageIndexSummary {
  title?: string
  entity?: string
  section?: string
  environment?: string
  status?: string
  detail?: string
}
export interface PageIndexLabelTarget { key: string; url: string; title: string }
export interface IndexedPageContent {
  key: string
  sources: PageIndexGrant[]
  document: string
  identifiers: PageIndexIdentifiers
  environment?: PageIndexEnvironment
  frame: boolean
  updatedAt: number
  vector?: Float32Array
  model?: string
}

const MAX_INDEX_URL_LENGTH = 8192
const SUMMARY_FIELDS = [
  ['title', '标题', 80],
  ['entity', '业务对象', 64],
  ['section', '模块', 96],
  ['environment', '环境', 28],
  ['status', '状态', 42],
  ['detail', '摘要', 160],
] as const
const IDENTIFIER_NAMES = new Set(['appid', 'flowid', 'envid', 'tenant', 'projectid', 'ruleid', 'docid'])
const IDENTIFIER = /^[\w-]{1,120}$/
const ENVIRONMENTS: Array<[PageIndexEnvironment, RegExp]> = [
  ['pre', /预发|预发布|\bppe\b|\bstaging\b|\bpre(?:-production)?\b/i],
  ['production', /生产|正式|线上|\bprod(?:uction)?\b/i],
  ['test', /测试|\btest(?:ing)?\b/i],
  ['daily', /日常|\bdaily\b/i],
]

export function hasPageIndexManifest(manifest: { permissions?: string[]; optional_host_permissions?: string[] }): boolean {
  return manifest.permissions?.includes('idle') === true &&
    PAGE_INDEX_ALL_ORIGINS.every(origin => manifest.optional_host_permissions?.includes(origin))
}

export function pageIndexUrl(value: unknown): URL | undefined {
  if (typeof value !== 'string' || !value || value.length > MAX_INDEX_URL_LENGTH) return
  try {
    const url = new URL(value)
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.hostname.includes('*')) return url
  } catch { /* An unsupported page has no content identity. */ }
}

/** Accept a URL or hostname. Chrome host grants apply to the origin, even for a pasted deep link. */
export function pageIndexOrigin(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const input = value.trim()
  if (!input || /^[/?#]|\s|\\/.test(input)) return
  const absolute = /^[\w+.-]+:\/\//.test(input) ? input : `https://${input}`
  if (!/^https?:\/\/[^/?#]/i.test(absolute)) return
  return pageIndexUrl(absolute)?.origin
}

export function pageIndexPattern(origin: string): string { return `${origin}/*` }

export function hasPageOrigin(origin: string): Promise<boolean> {
  return hasPageOrigins(origin === PAGE_INDEX_ALL_SITES ? PAGE_INDEX_ALL_ORIGINS : [pageIndexPattern(origin)])
}

export function hasPageOrigins(origins: string[]): Promise<boolean> {
  return new Promise((resolve, reject) => {
    if (!chrome.permissions?.contains) { resolve(false); return }
    chrome.permissions.contains({ origins }, granted =>
      chrome.runtime.lastError ? reject(new Error('permissions')) : resolve(granted))
  })
}

export function requestPageOrigins(origins: string[]): Promise<boolean> {
  return new Promise((resolve, reject) => {
    chrome.permissions.request({ origins }, granted =>
      chrome.runtime.lastError ? reject(new Error('permissions')) : resolve(granted))
  })
}

export function readPageIndexConfig(value: unknown): PageIndexConfig {
  const stored = value as Partial<PageIndexConfig> | null
  const grants: PageIndexGrant[] = []
  const seen = new Set<string>()
  const storedGrants = stored?.grants
  for (const grant of Array.isArray(storedGrants) ? storedGrants : []) {
    if (!grant || typeof grant.id !== 'string' || !IDENTIFIER.test(grant.id) || seen.has(grant.origin) ||
      grant.origin !== PAGE_INDEX_ALL_SITES && pageIndexUrl(grant.origin)?.origin !== grant.origin) continue
    seen.add(grant.origin)
    grants.push({ origin: grant.origin, id: grant.id })
  }
  const revision = stored?.revision
  return { enabled: stored?.enabled === true, revision: typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 0 ? revision : 0,
    grants }
}

export function pageIndexGrantForOrigin(grants: PageIndexGrant[], origin: string): PageIndexGrant | undefined {
  const exact = grants.find(grant => grant.origin === origin)
  const global = grants.find(grant => grant.origin === PAGE_INDEX_ALL_SITES)
  return exact || (global && { origin, id: global.id })
}

export function pageContentAllowed(page: IndexedPageContent, grants: PageIndexGrant[]): boolean {
  return Array.isArray(page.sources) && page.sources.length > 0 &&
    page.sources.every(source => source && grants.some(grant => grant.id === source.id &&
      (grant.origin === source.origin || grant.origin === PAGE_INDEX_ALL_SITES && pageIndexUrl(source.origin)?.origin === source.origin)))
}

/** Keep full route identity, including SPA fragments, without persisting its raw query values. */
export async function pageIndexKey(value: string): Promise<string | undefined> {
  const url = pageIndexUrl(value)
  if (!url) return
  for (const key of Array.from(url.searchParams.keys())) {
    if (/^(?:utm_.+|spm|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key)
  }
  url.searchParams.sort()
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url.href))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function pageIndexIdentifiers(value: string): PageIndexIdentifiers {
  const url = pageIndexUrl(value)
  if (!url) return {}
  const routeQuery = url.hash.indexOf('?')
  const lists = [url.searchParams]
  if (routeQuery !== -1) lists.push(new URLSearchParams(url.hash.slice(routeQuery + 1)))
  const result: PageIndexIdentifiers = {}
  for (const list of lists) for (const [name, id] of Array.from(list.entries())) {
    const field = name.toLowerCase()
    if (!IDENTIFIER_NAMES.has(field) || !IDENTIFIER.test(id)) continue
    // A conflicting top-level and hash-route value is ambiguous, never a match for either ID.
    result[field] = result[field] !== undefined && result[field] !== id ? '' : id
  }
  return result
}

export function pageIndexKind(value: string): PageIndexKind {
  const url = pageIndexUrl(value)
  if (!url) return 'web'
  if (/(?:^|[.-])(?:alidocs|docs\.dingtalk)(?:[.-]|$)/i.test(url.hostname)) return 'document'
  if (/(?:^|[.-])(?:dq-max|dqmax)(?:[.-]|$)/i.test(url.hostname)) return 'quality'
  const ids = pageIndexIdentifiers(value)
  return /(?:^|[.-])wap(?:[.-]|$)/i.test(url.hostname) || Boolean(ids.appid && ids.flowid) ? 'wap' : 'web'
}

export function pageIndexEnvironment(value: string): PageIndexEnvironment | undefined {
  const name = value.replace(/预生产|\bpre-production\b/gi, '预发')
  const matches = ENVIRONMENTS.filter(([, matcher]) => matcher.test(name))
  return matches.length === 1 ? matches[0][0] : undefined
}

/** Normalize before hashing or embedding. This also excludes common credential formats from visible text. */
export function pageIndexText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return cleanTaskText(value.slice(0, max * 4))
    .replace(/\bhttps?:\/\/[^\s<>"']+/gi, '')
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, '')
    .replace(/\b(?:Bearer\s+[\w./+=-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/gi, '')
    .replace(/(?:密码|口令|验证码|authorization|cookie|password|secret|(?:access[_-]?)?token|api[_-]?key)\s*[:：=]\s*[^\s，；,;]+/gi, '')
    .replace(/\s+/g, ' ').trim().slice(0, max)
}

export function pageIndexDocument(value: unknown, kind: PageIndexKind): { document: string; environment?: PageIndexEnvironment } | undefined {
  if (!value || typeof value !== 'object') return
  const summary = value as PageIndexSummary
  const fields = SUMMARY_FIELDS.map(([field, label, max]) => [label, pageIndexText(summary[field], max)])
  if (!fields.slice(1).some(([, text]) => text)) return
  if (kind === 'wap' && !fields.slice(1, 5).some(([, text]) => text)) return
  return {
    document: fields.filter(([, text]) => text).map(([label, text]) => `${label}：${text}`).join('\n'),
    environment: kind === 'wap' || kind === 'quality' ? pageIndexEnvironment(fields[3][1]) : undefined,
  }
}

export function pageIndexLabel(document: string, title: string): string {
  const summary: PageIndexSummary = {}
  const lines = document.split('\n')
  for (const [field, label, max] of SUMMARY_FIELDS) {
    const prefix = `${label}：`
    const line = lines.find(text => text.startsWith(prefix))
    if (line) summary[field] = pageIndexText(line.slice(prefix.length), max)
  }

  const identity = (text = '') => cleanTaskText(text).normalize('NFKC').toLowerCase()
  const seen = new Set(['', identity(title), identity(summary.title)])
  const parts: string[] = []
  const add = (value = '') => {
    const key = identity(value)
    if (seen.has(key)) return
    seen.add(key)
    parts.push(value)
  }
  add(summary.entity)
  const qualifiers = [summary.environment, summary.status]
  const qualifierKeys = new Set(qualifiers.map(identity))
  const sections = (summary.section || '').split(' › ').filter(section => !seen.has(identity(section)) && !qualifierKeys.has(identity(section)))
  sections.slice(-2).forEach(add)
  qualifiers.forEach(add)
  if (parts.length) return parts.join(' · ')

  const detail = summary.detail || ''
  if (seen.has(identity(detail))) return ''
  const characters = Array.from(detail)
  return characters.length > 80 ? `${characters.slice(0, 79).join('').trimEnd()}…` : detail
}
