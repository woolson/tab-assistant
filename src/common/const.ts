export enum EventNameEnum {
  /** 重新加载规则 */
  RELOAD_RULE = "TA_RELOAD_RULE",
  /** 重新加载规则成功 */
  RELOAD_SUCC = "TA_RELOAD_SUCC"
}

export enum StorageKeyEnum {
  /** 规则 */
  RULES = 'TAB_ASSISTANT_RULES',
  /** 设置 */
  SETTING = 'TA_SETTING',
}

/** 自动关闭闲置标签页的默认闲置时长（分钟） */
export const DEFAULT_AUTO_CLOSE_MINUTES = 30
