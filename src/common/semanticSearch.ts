import { cleanTaskText } from './taskText'
import { prepareQuickSearch, searchQuickSearch, type QuickSearchFilter, type QuickSearchItem } from './quickSearch'
import { PAGE_INDEX_CONTROL, pageIndexEnvironment, pageIndexIdentifiers, type PageIndexEnvironment, type PageIndexIdentifiers, type PageIndexIssue, type PageIndexSettings } from './pageIndex'

export const SEMANTIC_CONFIG_KEY = 'TA_SEMANTIC_SEARCH'
export const SEMANTIC_STATUS = 'ta:semantic-status'
export const SEMANTIC_CONTROL = 'ta:semantic-control'
export const SEMANTIC_QUERY = 'ta:semantic-query'
export const SEMANTIC_HOST = 'ta:semantic-host'
export const SEMANTIC_RUNTIME_VERSION = 7
export const SEMANTIC_DATABASE = 'tab-assistant-semantic-v1'
export const SEMANTIC_MODEL_CACHE = 'tab-assistant-semantic-model-v1'
export const SEMANTIC_MODEL = 'Xenova/multilingual-e5-small'
export const SEMANTIC_REVISION = '761b726dd34fb83930e26aab4e9ac3899aa1fa78'
export const SEMANTIC_MODEL_VERSION = `${SEMANTIC_MODEL}@${SEMANTIC_REVISION}:q8:document-v1`
export const SEMANTIC_DIMENSIONS = 384
export const SEMANTIC_MIN_SCORE = .78
export const SEMANTIC_HISTORY_LIMIT = 10_000

export type SemanticPhase = 'disabled' | 'loading' | 'indexing' | 'ready' | 'error'
export type SemanticError = 'permission' | 'host' | 'worker' | 'version' | 'download' | 'model' | 'storage' | 'source' | 'inference'
export interface SemanticStorageIssue {
  operation: 'open' | 'read' | 'write' | 'clear'
  name: string
}
export interface SemanticStatus {
  enabled: boolean
  phase: SemanticPhase
  indexed: number
  total: number
  downloaded: number
  downloadTotal: number
  revision: number
  lastUpdatedAt?: number
  error?: SemanticError
  persistence?: 'persistent' | 'session'
  storageIssue?: SemanticStorageIssue
  pagesIndexed?: number
  pageRevision?: number
}
export interface SemanticHit {
  item: QuickSearchItem
  score: number
  page?: { key: string; identifiers: PageIndexIdentifiers; environment?: PageIndexEnvironment }
}
export interface SemanticSnapshot { items: QuickSearchItem[]; authoritative: QuickSearchItem['kind'][]; startedAt?: number }
export interface SemanticResponse {
  ok: boolean
  status?: SemanticStatus
  hits?: SemanticHit[]
  pageLabels?: Record<string, string>
  runtimeVersion?: number
  pageIndex?: PageIndexSettings
  pageIndexIssue?: PageIndexIssue
}
export type SemanticAction = 'enable' | 'disable' | 'clear' | 'reindex'
export const emptySemanticStatus = (enabled = false): SemanticStatus => ({ enabled, phase: enabled ? 'loading' : 'disabled', indexed: 0, total: 0, downloaded: 0, downloadTotal: 0, revision: 0 })

/** Only fixed diagnostic codes cross extension messages; never expose URLs or page text. */
export class SemanticFailure extends Error {
  code: SemanticError
  constructor(code: SemanticError) { super(code); Object.setPrototypeOf(this, new.target.prototype); this.code = code }
}
export function semanticErrorCode(error: unknown, fallback: SemanticError): SemanticError {
  if (error instanceof SemanticFailure) return error.code
  return fallback
}
export function semanticModelError(error: unknown): SemanticError {
  const message = error instanceof Error ? error.message : ''
  return /fetch|network|offline|forbidden|unauthorized|access.*file|locate.*file|status code|http.*\b[45]\d\d\b/i.test(message) ? 'download' : 'model'
}

/** URLs and opaque identifiers are better served by the exact local index. */
export function shouldUseSemanticSearch(query: string): boolean {
  const text = query.trim()
  return text.length >= 2 && !/^(?:https?|file|edge|chrome):/i.test(text) && !/^\d+$/.test(text) && !/^[a-z\d_-]{18,}$/i.test(text)
}

/** E5 scores are not probabilities; conservative language-specific gates suppress weak additions. */
export function semanticScoreFloor(query: string): number {
  return /[\u3400-\u9fff]/.test(query) ? .84 : SEMANTIC_MIN_SCORE
}

const TASK_INTENTS = [
  /回滚|恢复|撤销|还原|rollback|revert|restore/i,
  /发版|发布|部署|上线|deployment|deploy|release|publish/i,
  /鉴权|认证|登录验证|身份验证|authentication|authorization/i,
  /数据质量|数据校验|数据异常|data.?quality|validation/i,
  /性能|监控|请求耗时|performance|monitoring/i,
]
/** A small lexical correction keeps a near-tied business task ahead of a different task. */
export function semanticRankScore(hit: SemanticHit, query: string): number {
  const intent = TASK_INTENTS.find(pattern => pattern.test(query))
  if (!intent) return hit.score
  let path = ''
  try { const url = new URL(hit.item.url); path = decodeURIComponent(url.pathname + url.search) } catch { /* No URL signal. */ }
  return hit.score + (intent.test([hit.item.title, hit.item.group, hit.item.folder, path].filter(Boolean).join('\n')) ? .025 : 0)
}

/** Query strings can carry task identity. Remove only known tracking and credential fields. */
export function semanticUrl(value: string): string {
  try {
    const url = new URL(value)
    url.username = ''; url.password = ''
    for (const key of Array.from(url.searchParams.keys())) {
      if (/^(?:utm_.+|spm|fbclid|gclid|access_token|id_token|token|authorization|api[_-]?key|password|secret|signature)$/i.test(key)) url.searchParams.delete(key)
    }
    return decodeURIComponent(url.href)
  } catch { return value }
}

/** No page body, form data, visits, tab IDs or current-window boosts enter the embedding. */
export function semanticDocument(item: QuickSearchItem): string {
  return [
    `Title: ${cleanTaskText(item.title || '').slice(0, 200)}`,
    item.group ? `Task group: ${cleanTaskText(item.group).slice(0, 120)}` : '',
    item.folder ? `Bookmark folder: ${cleanTaskText(item.folder).slice(0, 120)}` : '',
    `URL: ${semanticUrl(item.url).slice(0, 400)}`,
  ].filter(Boolean).join('\n').slice(0, 850)
}

export function normalizedVector(value: ArrayLike<number>): Float32Array {
  if (value.length !== SEMANTIC_DIMENSIONS) throw new Error('invalid-vector')
  let sum = 0
  for (let index = 0; index < value.length; index++) {
    if (!Number.isFinite(value[index])) throw new Error('invalid-vector')
    sum += value[index] * value[index]
  }
  if (!sum) throw new Error('invalid-vector')
  const scale = Math.sqrt(sum)
  return Float32Array.from(value, component => component / scale)
}

export function semanticSimilarity(left: Float32Array, right: Float32Array): number {
  let sum = 0
  for (let index = 0; index < SEMANTIC_DIMENSIONS; index++) sum += left[index] * right[index]
  return sum
}

/** Explicit business IDs must not be replaced by another task on the same platform. */
export function matchesSemanticIdentifiers(item: QuickSearchItem, query: string, pageIdentifiers?: PageIndexIdentifiers): boolean {
  const identifiers = Array.from(query.matchAll(/\b(appId|flowId|envId|tenant|projectId|ruleId|docId)\s*[=:：]\s*([\w-]+)/gi))
  if (!identifiers.length) return true
  const params = pageIndexIdentifiers(item.url)
  return identifiers.every(([, name, value]) => {
    const field = name.toLowerCase()
    return (params[field] ?? pageIdentifiers?.[field]) === value
  })
}

export function matchesPageEnvironment(environment: PageIndexEnvironment | undefined, query: string): boolean {
  if (!environment) return true
  const requested = pageIndexEnvironment(query)
  return !requested || requested === environment
}

/** Rank fusion preserves exact matches, then combines independent lexical/semantic ranks. */
export function hybridQuickSearch(items: QuickSearchItem[], query: string, filter: QuickSearchFilter, hits: SemanticHit[], limit = 80, lexicalResults?: QuickSearchItem[]): QuickSearchItem[] {
  const lexical = lexicalResults || searchQuickSearch(prepareQuickSearch(items), query, filter, limit)
  if (!shouldUseSemanticSearch(query) || !hits.length) return lexical
  const current = new Map(items.map(item => [item.key, item]))
  const scores = new Map<string, { item: QuickSearchItem; score: number; exact: boolean }>()
  const needle = cleanTaskText(query).toLowerCase().trim()
  lexical.forEach((item, rank) => scores.set(item.key, { item, score: 1 / (30 + rank), exact: cleanTaskText(item.title).toLowerCase() === needle || item.url.toLowerCase() === needle }))
  hits.filter(hit => current.get(hit.item.key)?.url === hit.item.url && Number.isFinite(hit.score) && hit.score >= semanticScoreFloor(query) &&
    (filter === 'all' || hit.item.kind === filter) && matchesSemanticIdentifiers(hit.item, query, hit.page?.identifiers) && matchesPageEnvironment(hit.page?.environment, query))
    .sort((left, right) => semanticRankScore(right, query) - semanticRankScore(left, query))
    .slice(0, limit).forEach((hit, rank) => {
      const item = current.get(hit.item.key) || hit.item
      const previous = scores.get(item.key)
      scores.set(item.key, { item, score: (previous?.score || 0) + .8 / (30 + rank), exact: previous?.exact || false })
    })
  return Array.from(scores.values()).sort((left, right) => Number(right.exact) - Number(left.exact) || right.score - left.score || (right.item.lastAccessed || 0) - (left.item.lastAccessed || 0)).slice(0, limit).map(entry => entry.item)
}

/** Once a person interacts, new matches append without replacing a visible numeric target. */
export function protectSearchOrder(previous: QuickSearchItem[], next: QuickSearchItem[], available: QuickSearchItem[], limit = 80): QuickSearchItem[] {
  const latest = new Map([...available, ...next].map(item => [item.key, item]))
  const kept = previous.filter(item => latest.has(item.key)).map(item => latest.get(item.key)!)
  const seen = new Set(kept.map(item => item.key))
  return kept.concat(next.filter(item => !seen.has(item.key))).slice(0, limit)
}

export function requestSemantic(type: string, value: object = {}): Promise<SemanticResponse> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve({ ok: false }), 12_000)
    try {
      chrome.runtime.sendMessage({ type, ...value }, (response: SemanticResponse) => {
        clearTimeout(timer)
        if (chrome.runtime.lastError || !response || typeof response.ok !== 'boolean') { resolve({ ok: false }); return }
        if (type === PAGE_INDEX_CONTROL && response.runtimeVersion !== SEMANTIC_RUNTIME_VERSION) {
          resolve({ ok: false, pageIndexIssue: typeof response.runtimeVersion === 'number' ? 'version' : 'settings' }); return
        }
        if (response?.status?.enabled && response.runtimeVersion !== SEMANTIC_RUNTIME_VERSION) {
          resolve({ ok: true, status: { ...emptySemanticStatus(true), phase: 'error', error: 'version' } }); return
        }
        resolve(response)
      })
    } catch { clearTimeout(timer); resolve({ ok: false }) }
  })
}
