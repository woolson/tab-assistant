export const AUTO_CLOSE_LOCKS_KEY = 'TA_AUTO_CLOSE_LOCKS'

export type AutoCloseLockTarget = 'tab' | 'group'
export type AutoCloseLocks = Record<AutoCloseLockTarget, Record<number, true>>

export const EMPTY_AUTO_CLOSE_LOCKS: AutoCloseLocks = { tab: {}, group: {} }

export async function getAutoCloseLocks(): Promise<AutoCloseLocks> {
  const storage = await chrome.storage.session.get(AUTO_CLOSE_LOCKS_KEY)
  return storage[AUTO_CLOSE_LOCKS_KEY] ?? EMPTY_AUTO_CLOSE_LOCKS
}

/** 协调扩展界面的状态写入、后台清理和自动关闭前的最终检查。 */
export async function withAutoCloseLocks(task: (locks: AutoCloseLocks) => Promise<void>): Promise<void> {
  return navigator.locks.request(AUTO_CLOSE_LOCKS_KEY, async () => task(await getAutoCloseLocks()))
}

export function setAutoCloseLock(target: AutoCloseLockTarget, id: number, locked: boolean): Promise<void> {
  return withAutoCloseLocks(async locks => {
    if (Boolean(locks[target][id]) === locked) return

    const next = { ...locks[target] }
    if (locked) {
      if (target === 'tab') await chrome.tabs.get(id)
      else await chrome.tabGroups.get(id)
      next[id] = true
    } else {
      delete next[id]
    }
    await chrome.storage.session.set({ [AUTO_CLOSE_LOCKS_KEY]: { ...locks, [target]: next } })
  })
}
