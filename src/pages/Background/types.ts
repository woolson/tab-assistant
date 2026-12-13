import type { AiApiConfig } from "../../common/aiApi"
import type { QuickSearchMaterial } from '../../common/quickSearchAppearance'
import type { SeasonalMode } from '../../common/seasonal'
import type { BookmarkUrlMatchSet, GroupingConditions } from '../../common/groupingRules'
export type GroupColorEnum = chrome.tabGroups.ColorEnum
export type Language = 'zh-CN' | 'en-US'
export type ThemeMode = 'system' | 'light' | 'dark'
export type ToolbarEntryMode = 'popup' | 'sidepanel'

/** 规则信息 */
interface RuleInfo {
  key?: string | number;
  /** 规则Id */
  ruleId: string
  /** 规则名称 */
  name: string
  /** 分组名称，默认和规则保持一致 */
  groupTitle: string
  /** 老规则没有此字段时默认启用 */
  enabled?: boolean
  /** 分组优先级 */
  priority: number
  /** 分组颜色 */
  groupColor?: GroupColorEnum
  /** 分组所在排序 */
  sortIndex: number
}

export interface BookmarkRuleConfig {
  bookmarkFolderId: string
  bookmarkFolderTitle?: string
}

export type RuleItem = RuleInfo & (
  | { matchType: MatchTypeEnum.Domain | MatchTypeEnum.RegExp; matchContent: string }
  | { matchType: MatchTypeEnum.Condition } & GroupingConditions
  | { matchType: MatchTypeEnum.Bookmark } & BookmarkRuleConfig
)

export interface NameMap {
  [key: string]: string
}

/** 匹配模式 */
export enum MatchTypeEnum {
  /** 域名匹配 */
  Domain = 0,
  /** 正则匹配 */
  RegExp = 1,
  /** 条件匹配 */
  Condition = 2,
  /** 收藏夹文件夹匹配 */
  Bookmark = 3,
}

/** 标签分组 */
export interface Groups {
  [key: string]: Partial<chrome.tabGroups.TabGroup> & { tabIds: Set<number>, index: number, windowId?: number }
}

/** 配置项 */
export interface TabAssistantConfig {
  aiApi?: AiApiConfig
  /** 分组规则 */
  rules: RuleItem[]
  /** 收藏夹文件夹 URL 索引 */
  bookmarkFolders?: ReadonlyMap<string, BookmarkUrlMatchSet>
  /** 给域名设置别名 */
  domainMap?: NameMap
  /** 设置 */
  setting: {
    /**
     * 移除www.次级域名
     * @deprecated
     */
    remove3w: boolean
    /**
     * 移除域名中的关键字
     */
    removeKeywordList: string[]
    /**
     * 弹窗界面语言
     */
    language?: Language
    /**
     * 弹窗界面主题
     */
    theme?: ThemeMode
    /**
     * 节日装饰主题模式（auto: 跟随节日, christmas: 圣诞雪橇, winter: 冬日冰晶, off: 关闭）
     */
    seasonalMode?: SeasonalMode
    /**
     * 节日期间是否展示轻量节日微装饰（兼容旧字段）
     */
    seasonalDecorEnabled?: boolean
    /** 快捷搜索材质及玻璃背景参数。 */
    quickSearchMaterial?: QuickSearchMaterial
    quickSearchTransparency?: number
    quickSearchBlur?: number
    /**
     * 点击浏览器工具栏图标时打开的界面
     */
    toolbarEntry?: ToolbarEntryMode
    /**
     * 是否自动关闭长时间未访问的标签页
     */
    autoCloseEnabled?: boolean
    /**
     * 标签页闲置多少分钟后自动关闭
     */
    autoCloseMinutes?: number
    /**
     * 使用配置的 AI API 按任务分组。默认关闭。
     */
    aiAutoGroupEnabled?: boolean
    /** 记录 AI 分组决策并显示日志页面。默认关闭。 */
    decisionLogEnabled?: boolean
    /**
     * 记录新标签页是从页面上哪个元素点开的，作为分组的额外依据。
     * 需要用户额外授予网站访问权限，默认关闭。
     */
    rememberClickSource?: boolean
  }
}
