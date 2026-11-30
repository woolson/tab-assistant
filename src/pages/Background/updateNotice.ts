import { hasUnreadUpdate, isExtensionUpgrade, readUpdateNotice, UPDATE_NOTICE_KEY } from '../../common/updateNotice'

/** 独立于分组初始化注册，Worker 唤醒或配置读取缓慢都不丢失升级提醒。 */
export function setupUpdateNotice(api: typeof chrome = chrome) {
  const version = api.runtime.getManifest().version
  let queue = Promise.resolve()

  const syncBadge = async () => {
    const stored = await api.storage.local.get(UPDATE_NOTICE_KEY)
    const unread = hasUnreadUpdate(stored[UPDATE_NOTICE_KEY], version)
    const chinese = api.i18n?.getUILanguage().startsWith('zh') !== false
    if (unread) await api.action.setBadgeBackgroundColor({ color: '#2167f3' })
    await api.action.setBadgeText({ text: unread ? (chinese ? '新' : 'NEW') : '' })
    await api.action.setTitle({
      title: unread
        ? (chinese ? `TabAssistant · 已更新至 v${version}，点击查看新功能` : `TabAssistant · Updated to v${version}. See what's new.`)
        : 'TabAssistant',
    })
  }

  const enqueue = (task: () => Promise<void>) => {
    queue = queue.then(task).catch(error => console.error('Failed to update release notice', error))
    return queue
  }

  api.runtime.onInstalled.addListener(details => {
    if (!isExtensionUpgrade(details, version)) return
    void enqueue(async () => {
      const stored = await api.storage.local.get(UPDATE_NOTICE_KEY)
      const notice = readUpdateNotice(stored[UPDATE_NOTICE_KEY])
      // 解压扩展重载或重复事件不能重新弹出已经读过的同一版本。
      if (notice?.version !== version) {
        await api.storage.local.set({
          [UPDATE_NOTICE_KEY]: { version, previousVersion: details.previousVersion, read: false },
        })
      }
      await syncBadge()
    })
  })

  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[UPDATE_NOTICE_KEY]) void enqueue(syncBadge)
  })

  return { ready: enqueue(syncBadge) }
}
