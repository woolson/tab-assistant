import { pageIndexOrigin, pageIndexPattern } from './pageIndex'

export const PAGE_TITLE_CONFIG_KEY = 'TA_PAGE_TITLE_CONFIG'
export const PAGE_TITLE_CONTROL = 'ta:page-title-control'
export const PAGE_TITLE_REFRESH = 'ta:page-title-refresh'
export const PAGE_TITLE_FRAME_START = 'ta:page-title-frame-start'
export const PAGE_TITLE_FRAME_STOP = 'ta:page-title-frame-stop'
export const PAGE_TITLE_FRAME_LABEL = 'ta:page-title-frame-label'

export interface PageTitleFrameRequest { requestId: string; index: number; tabUrl: string }
export interface PageTitleFrameSubscription extends PageTitleFrameRequest { parentDocumentId: string }
export type PageTitleAction = 'enable' | 'disable' | 'request-add' | 'finish-add' | 'decline-add' | 'remove'
export interface PageTitleConfig { enabled: boolean; domains: string[] }

export function pageTitleDomain(value: unknown): string | undefined {
  const origin = pageIndexOrigin(value)
  return origin ? new URL(origin).hostname : undefined
}

export function pageTitleDomains(values: unknown): string[] {
  if (!Array.isArray(values)) return []
  return Array.from(new Set(values.map(pageTitleDomain).filter((domain): domain is string => Boolean(domain)))).sort()
}

export function pageTitlePatterns(domain: string): string[] {
  return [pageIndexPattern(`http://${domain}`), pageIndexPattern(`https://${domain}`)]
}

export function pageTitleConfig(value: unknown): PageTitleConfig {
  const stored = value as Partial<PageTitleConfig> | undefined;
  return { enabled: stored?.enabled === true, domains: pageTitleDomains(stored?.domains) }
}

export async function readPageTitleConfig(): Promise<PageTitleConfig> {
  return pageTitleConfig((await chrome.storage.local.get(PAGE_TITLE_CONFIG_KEY))[PAGE_TITLE_CONFIG_KEY])
}

export function requestPageTitle(action: PageTitleAction, domain?: string, requestId?: string): Promise<boolean> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(false), 12_000)
    try {
      chrome.runtime.sendMessage({ type: PAGE_TITLE_CONTROL, action, domain, requestId }, response => {
        clearTimeout(timer)
        resolve(!chrome.runtime.lastError && response?.ok === true)
      })
    } catch { clearTimeout(timer); resolve(false) }
  })
}
