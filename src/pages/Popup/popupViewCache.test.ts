import assert from 'node:assert/strict';
import test from 'node:test';
import {
  flushPopupSceneCache,
  POPUP_SCENE_STORAGE_KEY,
  readBookmarksSnapshot,
  readPopupSceneCache,
  readRulesSnapshot,
  readTabOverviewSnapshot,
  resolveInitialPopupPage,
  resolveInitialSettingsTab,
  sanitizeTabRowsForSnapshot,
  saveActivePopupPage,
  schedulePopupSceneCacheUpdate,
  updatePopupSceneCache,
  writeBookmarksSnapshot,
  writeRulesSnapshot,
  writeTabOverviewSnapshot,
} from './popupViewCache';

function createMemoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

test('remembers last active popup and sidepanel tabs independently and respects URL overrides', () => {
  const storage = createMemoryStorage();
  saveActivePopupPage('popup', 'bookmarks', storage);
  saveActivePopupPage('sidepanel', 'rules', storage);

  const scene = readPopupSceneCache(storage);
  assert.equal(resolveInitialPopupPage({ surface: 'popup', scene }), 'bookmarks');
  assert.equal(resolveInitialPopupPage({ surface: 'sidepanel', scene }), 'rules');
  assert.equal(resolveInitialPopupPage({ surface: 'popup', search: '?page=about', scene }), 'about');
  assert.equal(resolveInitialPopupPage({ surface: 'popup', search: '?transfer=import', scene }), 'setting');
});

test('guards remembered decision log tab when decision logging is disabled', () => {
  const storage = createMemoryStorage();
  saveActivePopupPage('popup', 'logs', storage);

  assert.equal(
    resolveInitialPopupPage({
      surface: 'popup',
      aiGroupingEnabled: true,
      scene: readPopupSceneCache(storage),
    }),
    'tabOverview',
  );

  updatePopupSceneCache(prev => ({ ...prev, decisionLogEnabled: true }), storage);
  assert.equal(
    resolveInitialPopupPage({
      surface: 'popup',
      aiGroupingEnabled: true,
      scene: readPopupSceneCache(storage),
    }),
    'logs',
  );
});

test('defaults settings sub-tab to appearance while preserving per-tab scroll and expansion scene', () => {
  const storage = createMemoryStorage();
  updatePopupSceneCache(prev => ({
    ...prev,
    setting: {
      scrollTopByTab: { autoClose: 168 },
    },
    bookmarks: {
      expandedIds: ['1', '2'],
      query: 'docs',
      scrollTop: 240,
    },
  }), storage);

  const scene = readPopupSceneCache(storage);
  assert.equal(resolveInitialSettingsTab(), 'appearance');
  assert.deepEqual(scene.bookmarks, {
    expandedIds: ['1', '2'],
    query: 'docs',
    scrollTop: 240,
  });
  assert.equal(scene.setting?.scrollTopByTab?.autoClose, 168);
});

test('stores SWR view snapshots and strips oversized inline data-url favicons', () => {
  const storage = createMemoryStorage();
  const hugeDataUrl = `data:image/png;base64,${'a'.repeat(4096)}`;
  const normalUrl = 'https://github.com/favicon.ico';

  const sanitized = sanitizeTabRowsForSnapshot([
    {
      key: 'group-1',
      children: [
        { key: 'tab-1', favIconUrl: hugeDataUrl },
        { key: 'tab-2', favIconUrl: normalUrl },
      ],
    },
  ]);
  assert.equal(sanitized[0].children?.[0].favIconUrl, undefined);
  assert.equal(sanitized[0].children?.[1].favIconUrl, normalUrl);

  writeTabOverviewSnapshot({
    windowId: 7,
    rows: sanitized,
    autoCloseEnabled: true,
  }, storage);
  const tabSnap = readTabOverviewSnapshot(storage);
  assert.equal(tabSnap?.windowId, 7);
  assert.equal(tabSnap?.autoCloseEnabled, true);
  assert.equal(tabSnap?.rows.length, 1);

  writeBookmarksSnapshot({
    tree: [{ id: '1' }],
    writableFolders: [{ id: '1' }],
    pinnedIds: ['1'],
  }, storage);
  assert.equal(readBookmarksSnapshot(storage)?.pinnedIds[0], '1');

  writeRulesSnapshot({
    rules: [{ ruleId: 'r1' }],
    aiMode: false,
    bookmarkFolders: [],
  }, storage);
  assert.equal(readRulesSnapshot(storage)?.rules.length, 1);
});

test('schedulePopupSceneCacheUpdate coalesces rapid scroll updates in memory before persisting on flush', () => {
  const storage = createMemoryStorage();
  let setItemCalls = 0;
  const trackedStorage = {
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: string) => {
      setItemCalls += 1;
      storage.setItem(key, value);
    },
  };

  const previousWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: trackedStorage,
  };

  try {
    schedulePopupSceneCacheUpdate(prev => ({ ...prev, about: { scrollTop: 40 } }), 5000);
    schedulePopupSceneCacheUpdate(prev => ({ ...prev, about: { scrollTop: 120 } }), 5000);
    schedulePopupSceneCacheUpdate(prev => ({ ...prev, about: { scrollTop: 280 } }), 5000);

    // Rapid updates mutate the in-memory scene immediately without hitting localStorage per frame.
    assert.equal(readPopupSceneCache().about?.scrollTop, 280);
    assert.equal(setItemCalls, 0);

    flushPopupSceneCache();
    assert.equal(setItemCalls, 1);
    const persisted = JSON.parse(storage.getItem(POPUP_SCENE_STORAGE_KEY) || '{}');
    assert.equal(persisted.about?.scrollTop, 280);
  } finally {
    flushPopupSceneCache();
    if (previousWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = previousWindow;
    }
  }
});
