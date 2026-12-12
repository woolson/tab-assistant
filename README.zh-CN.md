<p align="right"><a href="./README.md">English</a> · 简体中文</p>

<div align="center">
  <img src="./src/assets/img/icon-128.png" width="80" height="80" alt="TabAssistant">
  <h1>TabAssistant</h1>
  <p><strong>让浏览器标签页回到秩序</strong></p>
  <p>为专注浏览而生，适用于 Chrome 和 Microsoft Edge 的开源扩展。</p>
  <p>
    <a href="https://blog.woolson.site/tab-assistant/">官方网站</a> ·
    <a href="https://chromewebstore.google.com/detail/obdaljfdjocbdmpofhncldmfppjeemda">Chrome / Edge 安装</a> ·
    <a href="https://github.com/woolson/tab-assistant/issues">问题反馈</a>
  </p>
</div>

<p align="center">
  <a href="https://blog.woolson.site/tab-assistant/"><img src="./docs/tabassistant-preview.png" width="690" alt="TabAssistant 界面演示，展示标签分组和毛玻璃快捷搜索面板"></a>
</p>

TabAssistant 自动整理新打开的标签页，也能用一个快捷键找回已打开的页面、收藏夹和历史记录。每个窗口保留自己的标签分组。

## 功能

| 功能 | 可以做什么 |
| --- | --- |
| **按规则自动分组** | 用域名、正则、组合条件或导入的收藏夹文件夹自动匹配页面（书签增删自动同步），自定分组名称和颜色，支持单独启停与拖拽调整优先级。 |
| **收藏夹面板** | 在弹窗或侧边栏树形浏览与搜索收藏夹，将常用文件夹或书签置顶到分割线上方，支持一键打开文件夹内书签并建立同名标签组。 |
| **本机语义搜索** | 开启后，可以用日常语言从标签页、收藏夹和最近一万条历史记录中找回页面。 |
| **快捷搜索** | 跨窗口搜索标签页、收藏夹和历史记录，用键盘选择和打开结果。支持经典、毛玻璃和液态玻璃外观。 |
| **动态标题** | 从已开启域名的网页内容生成容易辨认的标签页标题，默认在本机缓存 24 小时。 |
| **批量管理** | 在弹窗或侧边栏集中展开、折叠分组，批量关闭标签页，恢复刚关闭的页面。 |
| **闲置清理** | 可以设定闲置多久后自动关闭，并加锁保护重要标签页或整个分组。默认关闭。 |

## 开始使用

1. 从 [Chrome 应用商店](https://chromewebstore.google.com/detail/obdaljfdjocbdmpofhncldmfppjeemda)安装。Microsoft Edge 也可以从同一页面安装。
2. 打开扩展，在「分组」中添加分组规则。主题和界面语言可在「设置 → 常规」切换。
3. macOS 按 **⌘ + ⇧ + K**，Windows/Linux 按 **Alt + Shift + K** 打开快捷搜索。用 **↑ / ↓** 选择，按 **Enter** 打开本地结果，按 **⌘ / Ctrl + Enter** 用浏览器的默认搜索引擎搜索。实际绑定可以在「设置 → 快捷搜索」中查看。

在「设置」右上角使用「导入」「导出」，即可通过 JSON 文件迁移规则和设置。

扩展升级后，工具栏图标会显示「新」角标，首次打开弹窗或侧边栏时会弹出更新亮点。关闭介绍后清除提醒，之后可从「关于 → 本次更新亮点」再次查看。[查看 1.10.0 更新亮点](./releases/tab-assistant-1.10.0-notes.md)

## 本机语义搜索

在 **设置 → 快捷搜索 → 语义搜索（本机）** 开启自然语言匹配。关键词结果立即显示，语义结果随后补充。首次开启需下载约 **136 MB** 的模型文件，搜索在本机运行。

索引使用非无痕标签页、收藏夹和最近一万条历史记录中的标题、分组名、网址及收藏夹路径。设置会显示索引进度和最近更新时间。选择结果、滚动或按住 ⌘ 时，随后到达的语义结果会追加到列表末尾。模型加载失败时仍可使用普通搜索。

关闭开关可暂停，已完成的模型文件与索引保留。可用“重新索引”刷新向量，或用“清空模型与索引”删除本机 IndexedDB 与模型缓存。索引及本机开启状态不参与浏览器同步或规则 JSON 导出；删除的来源记录会同步清理，暂停时也适用。超出语义索引的历史仍可用浏览器关键词查询；只有模糊标题或业务 ID 的页面，其召回效果仍受已有元数据限制。

如果浏览器暂时无法打开或写入语义索引，扩展会使用本次会话的内存索引继续搜索，并在设置中显示原因。此时重启浏览器或暂停后重新开启会重新建立索引；已缓存的模型文件仍可复用。

## 权限与隐私

规则分组，以及对标签页、收藏夹和历史记录的搜索匹配，都在浏览器本机运行。规则和部分设置可以通过浏览器的同步功能在设备之间同步。

浏览数据、模型下载和设备权限的处理方式见[隐私政策](./docs/PRIVACY.md)。

## 本地开发

```bash
npm ci
npm run build
npm test
```

在浏览器扩展管理页启用开发者模式，选择「加载已解压的扩展」，加载 `build` 目录。运行 `npm start` 启动开发服务。

扩展基于 React、TypeScript、Ant Design 和 Chrome Extension Manifest V3。[官网源码](./docs/index.html)是独立 HTML 文件，可直接打开预览。

[扩展使用指南（英文）](./docs/extension-guide.md) · [MIT License](./LICENSE)
