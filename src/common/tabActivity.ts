export const TAB_LAST_ACTIVE_KEY = 'TA_TAB_LAST_ACTIVE'
export type LastActiveMap = Record<string, number>

export async function getLastActiveMap(): Promise<LastActiveMap> {
  const storage = await chrome.storage.local.get(TAB_LAST_ACTIVE_KEY)
  return storage[TAB_LAST_ACTIVE_KEY] || {}
}

export async function setLastActiveMap(map: LastActiveMap) {
  await chrome.storage.local.set({ [TAB_LAST_ACTIVE_KEY]: map })
}
