import { message } from "antd"
import { EventNameEnum } from "./const"

/** 重载规则；传 null 时静默重载。 */
export function reloadConfig(successMessage: string | null = '规则更新成功', failureMessage?: string) {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    if (successMessage) message.success(successMessage)
    return
  }

  try {
    chrome.runtime.sendMessage(EventNameEnum.RELOAD_RULE, response => {
      if (!chrome.runtime.lastError && response === EventNameEnum.RELOAD_SUCC) {
        if (successMessage) message.success(successMessage)
      } else if (failureMessage) {
        message.error(failureMessage)
      }
    })
  } catch {
    if (failureMessage) message.error(failureMessage)
  }
}

/** 打开链接 */
export const openLink = (url: string) => {
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    chrome.tabs.create({ url })
    return
  }

  window.open(url, '_blank', 'noopener,noreferrer')
}
