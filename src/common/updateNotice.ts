export const UPDATE_NOTICE_KEY = 'TA_UPDATE_NOTICE'

export type UpdateNotice = {
  version: string
  previousVersion: string
  read: boolean
}

const isVersion = (value: unknown): value is string => (
  typeof value === 'string' && /^\d+(?:\.\d+){0,3}$/.test(value)
)

export function compareVersions(left: string, right: string): number {
  const a = left.split('.').map(Number)
  const b = right.split('.').map(Number)
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] || 0) - (b[index] || 0)
    if (difference) return difference
  }
  return 0
}

export function readUpdateNotice(value: unknown): UpdateNotice | undefined {
  if (!value || typeof value !== 'object') return
  const notice = value as Partial<UpdateNotice>
  if (!isVersion(notice.version) || !isVersion(notice.previousVersion) || typeof notice.read !== 'boolean') return
  return { version: notice.version, previousVersion: notice.previousVersion, read: notice.read }
}

export function isExtensionUpgrade(details: chrome.runtime.InstalledDetails, version: string): boolean {
  return details.reason === 'update'
    && isVersion(details.previousVersion)
    && isVersion(version)
    && compareVersions(version, details.previousVersion) > 0
}

export function hasUnreadUpdate(value: unknown, version: string): boolean {
  const notice = readUpdateNotice(value)
  return notice?.version === version && !notice.read
}

/** 关闭介绍后才标记已读；弹窗直接消失或加载失败仍保留提醒。 */
export async function acknowledgeUpdateNotice(version: string): Promise<void> {
  const stored = await chrome.storage.local.get(UPDATE_NOTICE_KEY)
  const notice = readUpdateNotice(stored[UPDATE_NOTICE_KEY])
  if (!notice || notice.version !== version || notice.read) return
  await chrome.storage.local.set({ [UPDATE_NOTICE_KEY]: { ...notice, read: true } })
}
