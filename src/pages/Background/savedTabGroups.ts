import { getSavedTabGroups, savedTabUrl, updateSavedTabGroups, type SavedTabGroup } from '../../common/savedTabGroups'
import { groupTabsAutomatically } from './groupingPreferences'
import { Logger } from './helpers'

const SAVED_GROUP_LINKS_KEY = 'TA_OPEN_SAVED_GROUP_LINKS'

/** Group IDs are valid for the current browser session. */
export class SavedTabGroups {
  private readonly links = new Map<number, string>()
  private loadTask?: Promise<void>
  private writeTask = Promise.resolve()

  load() {
    this.loadTask ??= chrome.storage.session.get(SAVED_GROUP_LINKS_KEY).then(stored => {
      for (const [key, ruleId] of Object.entries(stored[SAVED_GROUP_LINKS_KEY] || {})) {
        const groupId = Number(key)
        if (Number.isSafeInteger(groupId) && groupId >= 0 && typeof ruleId === 'string') this.links.set(groupId, ruleId)
      }
    }).catch(error => Logger.log('读取已打开的保存分组失败', error))
    return this.loadTask
  }

  has(groupId?: number) {
    return groupId !== undefined && this.links.has(groupId)
  }

  forget(groupId: number) {
    if (this.links.delete(groupId)) void this.writeLinks()
  }

  async save(groupId: number) {
    const group = await chrome.tabGroups.get(groupId)
    const tabs = await chrome.tabs.query({ groupId, windowId: group.windowId })
    const urls = tabs.sort((left, right) => left.index - right.index)
      .map(tab => savedTabUrl(tab.pendingUrl) ?? savedTabUrl(tab.url))
      .filter((url): url is string => Boolean(url))
    if (!urls.length) return undefined

    const alreadySaved = this.links.get(groupId)
    const snapshot: SavedTabGroup = {
      id: alreadySaved ?? crypto.randomUUID(),
      title: group.title ?? '',
      color: group.color,
      urls,
    }
    await updateSavedTabGroups(rules => [snapshot, ...rules.filter(rule => rule.id !== snapshot.id)])
    await this.link(groupId, snapshot.id)
    return { count: urls.length, skipped: tabs.length - urls.length }
  }

  async open(ruleId: string, windowId: number) {
    const rule = (await getSavedTabGroups()).find(group => group.id === ruleId)
    if (!rule) return undefined

    const index = (await chrome.tabs.query({ windowId })).length
    const tabIds: number[] = []
    let groupId: number
    try {
      for (const url of rule.urls) {
        const tab = await chrome.tabs.create({ windowId, url, active: false, index: index + tabIds.length })
        if (tab.id === undefined) throw new Error('Could not identify the opened tab')
        tabIds.push(tab.id)
      }
      groupId = await groupTabsAutomatically({ tabIds, createProperties: { windowId } })
      // Chromium supports orange too; the bundled Chrome types predate it.
      await chrome.tabGroups.update(groupId, { title: rule.title, color: rule.color as chrome.tabGroups.ColorEnum })
    } catch (error) {
      await Promise.allSettled(tabIds.map(id => chrome.tabs.remove(id)))
      throw error
    }

    await this.link(groupId, rule.id)
    await chrome.tabs.update(tabIds[0], { active: true }).catch(error => Logger.log('无法切换到保存的分组', groupId, error))
    return { groupId, tabIds }
  }

  private link(groupId: number, ruleId: string) {
    this.links.set(groupId, ruleId)
    return this.writeLinks()
  }

  private writeLinks() {
    const snapshot = Object.fromEntries(this.links)
    this.writeTask = this.writeTask.then(() => chrome.storage.session.set({ [SAVED_GROUP_LINKS_KEY]: snapshot }))
      .catch(error => Logger.log('保存打开的分组记录失败', error))
    return this.writeTask
  }
}
