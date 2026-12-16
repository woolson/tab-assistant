/** 每次发布在这里维护实际开放的功能，升级介绍与关于页共用。 */
export const CURRENT_RELEASE = {
  version: '1.10.1',
  date: '2026-12-16',
  highlights: [
    { id: 'bookmarkGrouping', title: 'updateBookmarkGroupingTitle', description: 'updateBookmarkGroupingDescription' },
    { id: 'bookmarksTab', title: 'updateBookmarksTitle', description: 'updateBookmarksDescription' },
  ] as const,
}

export const RELEASE_190 = {
  version: '1.9.0',
  date: '2026-12-05',
  highlights: [
    { id: 'pageTitles', title: 'updatePageTitlesTitle', description: 'updatePageTitlesDescription' },
    { id: 'liquidGlass', title: 'updateLiquidGlassTitle', description: 'updateLiquidGlassDescription' },
    { id: 'pageIndex', title: 'updateEnhancedIndexTitle', description: 'updateEnhancedIndexDescription' },
  ] as const,
}

export const RELEASE_180 = {
  version: '1.8.0',
  date: '2026-11-27',
  highlights: [
    { id: 'semanticSearch', title: 'updateSemanticSearchTitle', description: 'updateSemanticSearchDescription' },
    { id: 'pageIndex', title: 'updatePageIndexTitle', description: 'updatePageIndexDescription' },
    { id: 'grouping', title: 'updateGroupingTitle', description: 'updateGroupingDescription' },
    { id: 'settings', title: 'updateSettingsTitle', description: 'updateSettingsDescription' },
  ] as const,
}

export const RELEASE_170 = {
  version: '1.7.0',
  date: '2026-11-22',
  highlights: [
    { id: 'search', title: 'changelog1704Title', description: 'updateSearchDescription' },
    { id: 'autoClose', title: 'updateAutoCloseTitle', description: 'updateAutoCloseDescription' },
    { id: 'appearance', title: 'updateAppearanceTitle', description: 'updateAppearanceDescription' },
  ] as const,
}

export type ReleaseHighlight = (
  | typeof CURRENT_RELEASE.highlights
  | typeof RELEASE_190.highlights
  | typeof RELEASE_180.highlights
  | typeof RELEASE_170.highlights
)[number]
