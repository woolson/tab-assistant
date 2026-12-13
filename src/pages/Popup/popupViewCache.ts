import type { PopupPageKey } from './Header';
import type { SettingsTab } from './Setting/SettingsTabs';

export const POPUP_SCENE_STORAGE_KEY = 'TA_POPUP_SCENE_CACHE';
export const POPUP_SNAPSHOT_STORAGE_KEY = 'TA_POPUP_SNAPSHOT_CACHE';
const MAX_SNAPSHOT_JSON_LENGTH = 512 * 1024;
const MAX_INLINE_DATA_URL_LENGTH = 2048;

export type PopupSurface = 'popup' | 'sidepanel';

const VALID_PAGES: ReadonlySet<PopupPageKey> = new Set<PopupPageKey>([
  'tabOverview',
  'bookmarks',
  'rules',
  'setting',
  'logs',
  'about',
]);

export const isPopupPageKey = (value: unknown): value is PopupPageKey => (
  typeof value === 'string' && VALID_PAGES.has(value as PopupPageKey)
);

export interface TabOverviewSceneState {
  windowId?: number;
  expandedRowKeys?: string[];
  query?: string;
  scrollTop?: number;
}

export interface BookmarksSceneState {
  expandedIds?: string[];
  query?: string;
  scrollTop?: number;
}

export interface ScrollSceneState {
  scrollTop?: number;
}

export interface SettingSceneState {
  scrollTopByTab?: Partial<Record<SettingsTab, number>>;
}

export interface PopupSceneCache {
  activePageBySurface?: Partial<Record<PopupSurface, PopupPageKey>>;
  decisionLogEnabled?: boolean;
  tabOverview?: TabOverviewSceneState;
  bookmarks?: BookmarksSceneState;
  rules?: ScrollSceneState;
  setting?: SettingSceneState;
  logs?: ScrollSceneState;
  about?: ScrollSceneState;
}

export interface TabOverviewSnapshot<Row = unknown> {
  windowId?: number;
  rows: Row[];
  autoCloseEnabled?: boolean;
  updatedAt: number;
}

export interface BookmarksSnapshot<ViewNode = unknown, FolderNode = unknown> {
  tree: ViewNode[];
  writableFolders: FolderNode[];
  pinnedIds: string[];
  updatedAt: number;
}

export interface RulesSnapshot<Rule = unknown, FolderNode = unknown> {
  rules: Rule[];
  aiMode: boolean;
  bookmarkFolders: FolderNode[];
  updatedAt: number;
}

interface PopupSnapshotStore {
  tabOverview?: TabOverviewSnapshot;
  bookmarks?: BookmarksSnapshot;
  rules?: RulesSnapshot;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const SCENE_PERSIST_DEBOUNCE_MS = 220;
const SNAPSHOT_PERSIST_DEBOUNCE_MS = 240;

const getDefaultStorage = (): StorageLike | undefined => {
  if (typeof window === 'undefined') return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
};

let defaultSceneCache: PopupSceneCache | undefined;
let scenePersistTimer: ReturnType<typeof setTimeout> | undefined;
let hasPendingScenePersist = false;

let defaultSnapshotCache: PopupSnapshotStore | undefined;
let snapshotPersistTimer: ReturnType<typeof setTimeout> | undefined;
let hasPendingSnapshotPersist = false;

function isDefaultBrowserStorage(storage: Pick<Storage, 'getItem'> | undefined): boolean {
  const defaultStorage = getDefaultStorage();
  return Boolean(defaultStorage && storage === defaultStorage);
}

function parseSceneCacheFromStorage(storage: Pick<Storage, 'getItem'> | undefined): PopupSceneCache {
  if (!storage) return {};
  try {
    const raw = storage.getItem(POPUP_SCENE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as PopupSceneCache) : {};
  } catch {
    return {};
  }
}

function persistDefaultSceneNow(): void {
  if (scenePersistTimer !== undefined) {
    clearTimeout(scenePersistTimer);
    scenePersistTimer = undefined;
  }
  if (!hasPendingScenePersist || !defaultSceneCache) return;
  hasPendingScenePersist = false;
  const storage = getDefaultStorage();
  if (!storage) return;
  try {
    storage.setItem(POPUP_SCENE_STORAGE_KEY, JSON.stringify(defaultSceneCache));
  } catch {
    // Ignore quota or restricted storage failures.
  }
}

function persistDefaultSnapshotsNow(): void {
  if (snapshotPersistTimer !== undefined) {
    clearTimeout(snapshotPersistTimer);
    snapshotPersistTimer = undefined;
  }
  if (!hasPendingSnapshotPersist || !defaultSnapshotCache) return;
  hasPendingSnapshotPersist = false;
  const storage = getDefaultStorage();
  if (!storage) return;
  try {
    storage.setItem(POPUP_SNAPSHOT_STORAGE_KEY, JSON.stringify(defaultSnapshotCache));
  } catch {
    // Ignore quota or serialization failures.
  }
}

export function flushPopupSceneCache(): void {
  persistDefaultSceneNow();
  persistDefaultSnapshotsNow();
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPopupSceneCache);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flushPopupSceneCache();
      }
    });
  }
}

export function readPopupSceneCache(storage: Pick<Storage, 'getItem'> | undefined = getDefaultStorage()): PopupSceneCache {
  if (isDefaultBrowserStorage(storage)) {
    if (!defaultSceneCache) {
      defaultSceneCache = parseSceneCacheFromStorage(storage);
    }
    return defaultSceneCache;
  }
  return parseSceneCacheFromStorage(storage);
}

export function updatePopupSceneCache(
  updater: (previous: PopupSceneCache) => PopupSceneCache,
  storage: StorageLike | undefined = getDefaultStorage(),
): PopupSceneCache {
  const usingDefault = isDefaultBrowserStorage(storage);
  const previous = readPopupSceneCache(storage);
  const next = updater(previous);

  if (usingDefault) {
    defaultSceneCache = next;
    hasPendingScenePersist = true;
    persistDefaultSceneNow();
    return next;
  }

  if (storage) {
    try {
      storage.setItem(POPUP_SCENE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota or restricted storage failures.
    }
  }
  return next;
}

/**
 * High-frequency scene cache update (e.g. scroll handlers).
 * Updates the in-memory scene immediately with zero JSON/localStorage overhead per frame,
 * then coalesces disk persistence after scrolling settles or when the popup closes.
 */
export function schedulePopupSceneCacheUpdate(
  updater: (previous: PopupSceneCache) => PopupSceneCache,
  delayMs = SCENE_PERSIST_DEBOUNCE_MS,
): PopupSceneCache {
  const storage = getDefaultStorage();
  const previous = readPopupSceneCache(storage);
  const next = updater(previous);
  defaultSceneCache = next;

  if (!storage) return next;
  hasPendingScenePersist = true;
  if (scenePersistTimer !== undefined) {
    clearTimeout(scenePersistTimer);
  }
  scenePersistTimer = setTimeout(() => {
    scenePersistTimer = undefined;
    persistDefaultSceneNow();
  }, delayMs);
  return next;
}

export function saveActivePopupPage(
  surface: PopupSurface,
  page: PopupPageKey,
  storage?: StorageLike,
): void {
  updatePopupSceneCache(prev => ({
    ...prev,
    activePageBySurface: {
      ...prev.activePageBySurface,
      [surface]: page,
    },
  }), storage);
}

export function resolveInitialPopupPage(options: {
  surface: PopupSurface;
  search?: string;
  aiGroupingEnabled?: boolean;
  scene?: PopupSceneCache;
}): PopupPageKey {
  const params = new URLSearchParams(options.search || '');
  if (params.get('transfer') === 'import') {
    return 'setting';
  }
  const previewPage = params.get('page');
  if (isPopupPageKey(previewPage)) {
    return previewPage;
  }

  const remembered = options.scene?.activePageBySurface?.[options.surface];
  if (!isPopupPageKey(remembered)) {
    return 'tabOverview';
  }
  if (remembered === 'logs' && (!options.aiGroupingEnabled || options.scene?.decisionLogEnabled !== true)) {
    return 'tabOverview';
  }
  return remembered;
}

export function resolveInitialSettingsTab(
  _scene?: PopupSceneCache,
  _aiGroupingEnabled = true,
): SettingsTab {
  return 'appearance';
}

function parseSnapshotStoreFromStorage(storage: Pick<Storage, 'getItem'> | undefined): PopupSnapshotStore {
  if (!storage) return {};
  try {
    const raw = storage.getItem(POPUP_SNAPSHOT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as PopupSnapshotStore) : {};
  } catch {
    return {};
  }
}

function readSnapshotStore(storage: Pick<Storage, 'getItem'> | undefined = getDefaultStorage()): PopupSnapshotStore {
  if (isDefaultBrowserStorage(storage)) {
    if (!defaultSnapshotCache) {
      defaultSnapshotCache = parseSnapshotStoreFromStorage(storage);
    }
    return defaultSnapshotCache;
  }
  return parseSnapshotStoreFromStorage(storage);
}

function writeSnapshotEntry<Key extends keyof PopupSnapshotStore>(
  key: Key,
  value: PopupSnapshotStore[Key],
  storage: StorageLike | undefined = getDefaultStorage(),
): void {
  if (!storage) return;
  if (isDefaultBrowserStorage(storage)) {
    const current = readSnapshotStore(storage);
    defaultSnapshotCache = {
      ...current,
      [key]: value,
    };
    hasPendingSnapshotPersist = true;
    if (snapshotPersistTimer !== undefined) {
      clearTimeout(snapshotPersistTimer);
    }
    snapshotPersistTimer = setTimeout(() => {
      snapshotPersistTimer = undefined;
      if (!defaultSnapshotCache) return;
      try {
        const serializedEntry = JSON.stringify(defaultSnapshotCache[key]);
        if (serializedEntry && serializedEntry.length > MAX_SNAPSHOT_JSON_LENGTH) {
          const rest = { ...defaultSnapshotCache };
          delete rest[key];
          defaultSnapshotCache = rest;
        }
      } catch {
        return;
      }
      persistDefaultSnapshotsNow();
    }, SNAPSHOT_PERSIST_DEBOUNCE_MS);
    return;
  }

  try {
    const entryJson = JSON.stringify(value);
    if (entryJson.length > MAX_SNAPSHOT_JSON_LENGTH) return;
    const current = readSnapshotStore(storage);
    storage.setItem(POPUP_SNAPSHOT_STORAGE_KEY, JSON.stringify({
      ...current,
      [key]: value,
    }));
  } catch {
    // Ignore quota or serialization failures.
  }
}

interface SnapshotRowLike {
  favIconUrl?: string;
  children?: SnapshotRowLike[];
}

export function sanitizeTabRowsForSnapshot<Row extends SnapshotRowLike>(rows: Row[]): Row[] {
  return rows.map(row => {
    const favIconUrl = typeof row.favIconUrl === 'string'
      && row.favIconUrl.startsWith('data:')
      && row.favIconUrl.length > MAX_INLINE_DATA_URL_LENGTH
      ? undefined
      : row.favIconUrl;

    return {
      ...row,
      favIconUrl,
      ...(Array.isArray(row.children) ? { children: sanitizeTabRowsForSnapshot(row.children) } : {}),
    };
  });
}

export function readTabOverviewSnapshot<Row = unknown>(
  storage?: Pick<Storage, 'getItem'>,
): TabOverviewSnapshot<Row> | undefined {
  const snapshot = readSnapshotStore(storage).tabOverview;
  if (!snapshot || !Array.isArray(snapshot.rows)) return undefined;
  return snapshot as TabOverviewSnapshot<Row>;
}

export function writeTabOverviewSnapshot<Row extends SnapshotRowLike>(
  snapshot: Omit<TabOverviewSnapshot<Row>, 'updatedAt'>,
  storage?: StorageLike,
): void {
  writeSnapshotEntry('tabOverview', {
    ...snapshot,
    rows: sanitizeTabRowsForSnapshot(snapshot.rows),
    updatedAt: Date.now(),
  }, storage);
}

export function readBookmarksSnapshot<ViewNode = unknown, FolderNode = unknown>(
  storage?: Pick<Storage, 'getItem'>,
): BookmarksSnapshot<ViewNode, FolderNode> | undefined {
  const snapshot = readSnapshotStore(storage).bookmarks;
  if (!snapshot || !Array.isArray(snapshot.tree) || !Array.isArray(snapshot.writableFolders)) {
    return undefined;
  }
  return snapshot as BookmarksSnapshot<ViewNode, FolderNode>;
}

export function writeBookmarksSnapshot<ViewNode = unknown, FolderNode = unknown>(
  snapshot: Omit<BookmarksSnapshot<ViewNode, FolderNode>, 'updatedAt'>,
  storage?: StorageLike,
): void {
  writeSnapshotEntry('bookmarks', {
    ...snapshot,
    updatedAt: Date.now(),
  }, storage);
}

export function readRulesSnapshot<Rule = unknown, FolderNode = unknown>(
  storage?: Pick<Storage, 'getItem'>,
): RulesSnapshot<Rule, FolderNode> | undefined {
  const snapshot = readSnapshotStore(storage).rules;
  if (!snapshot || !Array.isArray(snapshot.rules)) return undefined;
  return snapshot as RulesSnapshot<Rule, FolderNode>;
}

export function writeRulesSnapshot<Rule = unknown, FolderNode = unknown>(
  snapshot: Omit<RulesSnapshot<Rule, FolderNode>, 'updatedAt'>,
  storage?: StorageLike,
): void {
  writeSnapshotEntry('rules', {
    ...snapshot,
    updatedAt: Date.now(),
  }, storage);
}
