export const SAVED_TAB_GROUPS_KEY = 'TA_SAVED_TAB_GROUPS'
export const SAVE_TAB_GROUP_RULE = 'ta:save-tab-group-rule'
export const OPEN_TAB_GROUP_RULE = 'ta:open-tab-group-rule'

const colors = ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'] as const
type SavedGroupColor = typeof colors[number]

export interface SavedTabGroup {
  id: string
  title: string
  color: SavedGroupColor
  urls: string[]
}

export type SavedTabGroupRequest =
  | { type: typeof SAVE_TAB_GROUP_RULE; groupId: number }
  | { type: typeof OPEN_TAB_GROUP_RULE; ruleId: string; windowId: number }

export type SavedTabGroupResult =
  | { ok: true; count: number; skipped?: number }
  | { ok: false; error?: 'empty' | 'missing' }

export function savedTabUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return
  try {
    const address = new URL(value)
    if (['https:', 'http:', 'file:'].includes(address.protocol)) return address.href
  } catch { /* Tabs without a restorable address are skipped. */ }
}

export function readSavedTabGroups(value: unknown): SavedTabGroup[] {
  if (!Array.isArray(value)) return []
  return value.filter(group => group
    && typeof group.id === 'string' && group.id
    && typeof group.title === 'string' && colors.includes(group.color)
    && Array.isArray(group.urls) && group.urls.length && group.urls.every(savedTabUrl))
}

export async function getSavedTabGroups() {
  const stored = await chrome.storage.local.get(SAVED_TAB_GROUPS_KEY)
  return readSavedTabGroups(stored[SAVED_TAB_GROUPS_KEY])
}

export function updateSavedTabGroups(update: (current: SavedTabGroup[]) => SavedTabGroup[]) {
  const save = async () => {
    const groups = update(await getSavedTabGroups())
    await chrome.storage.local.set({ [SAVED_TAB_GROUPS_KEY]: groups })
    return groups
  }
  return navigator.locks ? navigator.locks.request(SAVED_TAB_GROUPS_KEY, save) : save()
}

export function requestSavedTabGroup(request: SavedTabGroupRequest): Promise<SavedTabGroupResult> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(request, (response: SavedTabGroupResult | undefined) => {
      if (chrome.runtime.lastError || !response) {
        reject(new Error('Saved tab group request failed'))
        return
      }
      resolve(response)
    })
  })
}
