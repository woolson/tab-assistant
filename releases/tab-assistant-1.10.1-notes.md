# TabAssistant 1.10.1 更新说明

## 问题修复

- **标签页 Tab 实时刷新与状态同步。** 修复从其他 Tab 重新切回「标签页」Tab（或再次点击当前「标签页」导航项、窗口恢复可见）时未立即刷新同步当前标签页数据的问题；同时将真实 Chrome 标签组的展开/折叠状态与浏览器实时对齐，确保新建标签组与当前活动标签页始终准确同步展示。

## 1.10 系列核心亮点

- **从收藏夹导入自动分组。** 在「分组 → 新建规则」点击下拉菜单选择「收藏夹导入」，可从纯文件夹树中多选收藏夹文件夹，按文件夹名称批量创建分组规则。访问所选文件夹（含子文件夹）内的书签页面时自动归入对应分组，兼容 `http` / `https` 与无协议前缀链接，书签增删改移实时同步。
- **收藏夹面板、置顶与一键开组。** 主导航栏提供独立的「收藏夹」Tab（弹窗与侧边栏均支持），可树形浏览和搜索收藏夹。支持将常用文件夹或单条书签置顶到分割线上方；悬停任意包含书签的文件夹并点击打开图标，即可将该文件夹当前层级的书签一键全部打开并建立同名标签组。
- **界面与交互细节优化。** 设置页全面升级为即改即生效；侧边栏、设置子标签与快捷搜索筛选切换均采用双向少量位移 + 淡入过渡；品牌标识 `TabAssistant` 焕新为清晰手写体并带类 iOS `hello` 书写动效。

---

## What's new in 1.10.1

### Bug fixes

- **Immediate Tabs view refresh & group state sync.** Re-entering the **Tabs** tab from another view (or clicking the active **Tabs** navigation item / restoring panel visibility) now immediately refreshes and synchronizes current tab data, active-tab indicators, and real Chrome tab-group expansion states—including newly created groups.

### 1.10 Highlights

- **Create grouping rules from bookmark folders.** Under **Groups → New rule → Import from bookmarks**, select one or more folders from a folder-only tree to batch-create grouping rules named after each folder. Visiting pages saved in a bound folder (including subfolders and `http`/`https` variants) places tabs into that group automatically, staying in sync when bookmarks change.
- **Bookmarks tab, pinning, and one-click groups.** Browse and search your bookmark tree in both the popup and side panel. Pin favorite folders or individual bookmarks above the divider, or hover a folder and click the open icon to launch all direct bookmarks in a named tab group.
- **UI and motion polish.** Settings apply immediately as you adjust them, paired with directional slide-and-fade transitions and an iOS "hello"-style handwritten `TabAssistant` brand wordmark.
