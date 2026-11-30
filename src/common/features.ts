/**
 * 临时功能开关：保留配置与实现，恢复时统一开启入口和后台行为。
 * AI 关闭的发行版不声明 webNavigation 和网页内容访问权限，恢复时需同步 manifest。
 */
export const FEATURE_FLAGS = {
  aiGrouping: false,
  savedTabGroups: false,
}
