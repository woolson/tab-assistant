<p align="right">English · <a href="./README.zh-CN.md">简体中文</a></p>

<div align="center">
  <img src="./src/assets/img/icon-128.png" width="80" height="80" alt="TabAssistant">
  <h1>TabAssistant</h1>
  <p><strong>Bring browser tabs back into order</strong></p>
  <p>An open-source Chrome and Edge extension built for focused browsing.</p>
  <p>
    <a href="https://blog.woolson.site/tab-assistant/">Official website</a> ·
    <a href="https://chromewebstore.google.com/detail/obdaljfdjocbdmpofhncldmfppjeemda">Install for Chrome / Edge</a> ·
    <a href="https://github.com/woolson/tab-assistant/issues">Feedback</a>
  </p>
</div>

<p align="center">
  <a href="https://blog.woolson.site/tab-assistant/"><img src="./docs/tabassistant-preview.png" width="690" alt="TabAssistant interface demo with grouped tabs and a frosted quick-search panel"></a>
</p>

TabAssistant automatically organizes new tabs and puts open tabs, bookmarks and browsing history within reach of a single shortcut. Each browser window keeps its own groups.

## Features

| Feature | What you can do |
| --- | --- |
| **Rule-based grouping** | Match by domain, regular expression, combined conditions, or imported bookmark folders (syncing automatically as bookmarks change). Enable rules individually or drag them to set their priority. |
| **Bookmarks panel** | Browse and search your bookmark tree in the popup or side panel, pin favorite folders or bookmarks above a divider, and open all direct bookmarks in a folder as a named tab group in one click. |
| **On-device semantic search** | After enabling it, use everyday language to find tabs, bookmarks, and pages from your latest 10,000 history entries. |
| **Quick search** | Search tabs across windows, bookmarks and history from a keyboard-driven palette. Choose Classic, Frosted or Liquid Glass. |
| **Dynamic titles** | Give tabs more descriptive titles from the content of sites you enable. Titles are cached on this device for 24 hours by default. |
| **Tab management** | Use the toolbar popup or side panel to expand and collapse groups, close tabs in bulk and restore recently closed pages. |
| **Idle cleanup** | Enable auto-close after a time you choose. Lock an important tab or group to protect it. Auto-close is off by default. |

## Getting started

1. Install TabAssistant from the [Chrome Web Store](https://chromewebstore.google.com/detail/obdaljfdjocbdmpofhncldmfppjeemda). Microsoft Edge can install it from the same listing.
2. Open the extension and add a grouping rule under **Groups**. Choose a theme and language under **Settings → General**.
3. Press **⌘ + ⇧ + K** on macOS or **Alt + Shift + K** on Windows/Linux to open quick search. Use **↑ / ↓** to select, **Enter** to open a local result, and **⌘ / Ctrl + Enter** to send the query to your browser's default search engine. See **Settings → Quick search** for the shortcut actually assigned by your browser.

Use **Import** and **Export** at the top of **Settings** to move rules and preferences between devices as JSON.

After an update, a badge appears on the toolbar icon. The next time you open the popup or side panel, you’ll see what's new. Dismiss it to clear the reminder, or revisit it under **About → What's new**. [Read the 1.10.0 release notes](./releases/tab-assistant-1.10.0-notes.md).

## On-device semantic search

Under **Settings → Quick search → Semantic search (on device)**, enable natural-language matching alongside immediate keyword results. The first setup downloads about **136 MB** of model files. Searches run on your device.

Search indexes titles, group names, URLs, and bookmark folder paths from open non-private tabs, bookmarks, and the latest 10,000 history entries. Settings shows indexing progress and the last update time. When you select a result, scroll, or hold ⌘, new semantic matches appear at the end of the list. Ordinary search remains available if the model cannot load.

Pause with the switch, use **Rebuild index** to refresh vectors, or **Clear model and index** to remove the local IndexedDB and model cache. Neither index data nor this device's opt-in is included in settings exports or browser sync. Deleted sources are removed from the index, including while paused. Older history outside the semantic index still uses browser keyword search. Opaque titles/IDs remain limited by their available metadata.

If the browser cannot open or write the semantic index, search continues with an in-memory session index and Settings shows the reason. The index is rebuilt after browser restart or pausing and enabling again; cached model files can still be reused.

## Privacy

Rule-based grouping and matching against tabs, bookmarks and history run on the device. The browser can sync supported rules and settings through its own sync service.

See the [privacy policy](./docs/PRIVACY.md) for details on browsing data, model downloads, and device permissions.

## Develop locally

```bash
npm ci
npm run build
npm test
```

In the browser's extension manager, turn on Developer mode and load the unpacked `build` directory. Run `npm start` for development.

The extension uses React, TypeScript, Ant Design and Chrome Extension Manifest V3. The [website source](./docs/index.html) is a standalone HTML file. Open it directly for a local preview.

[Extension guide](./docs/extension-guide.md) · [MIT License](./LICENSE)
