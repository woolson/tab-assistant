import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Empty,
  Input,
  message,
  Spin,
  Tooltip,
} from 'antd';
import {
  ExportOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  GlobalOutlined,
  PushpinFilled,
  PushpinOutlined,
  RightOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import PageHeader from '../PageHeader';
import './style.less';
import {
  collectBookmarkFolderKeys,
  countBookmarkViewTree,
  createDemoBookmarkTree,
  extractBookmarkViewTree,
  filterBookmarkViewTree,
  indexBookmarkViewNodes,
  normalizePinnedBookmarkIds,
  OPEN_BOOKMARK_FOLDER,
  PINNED_BOOKMARKS_STORAGE_KEY,
  requestOpenBookmarkFolder,
  resolveOpenableBookmarkUrl,
  resolvePinnedBookmarkNodes,
  togglePinnedBookmarkId,
  type BookmarkViewNode,
} from '@/common/bookmarks';
import { useI18n } from '@/common/i18n';
import { quickSearchFaviconUrl } from '@/common/quickSearch';

const canUseChromeBookmarks = () => (
  typeof chrome !== 'undefined' && Boolean(chrome.bookmarks?.getTree)
);

const canUseChromeRuntime = () => (
  typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id) && Boolean(chrome.windows?.getCurrent)
);

const canUseLocalStorage = () => (
  typeof chrome !== 'undefined' && Boolean(chrome.storage?.local)
);

const getDomain = (url?: string) => {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'file:') return 'file://';
    return parsed.host || parsed.protocol.replace(':', '');
  } catch {
    return '';
  }
};

const BookmarkFavicon: React.FC<{ url?: string }> = ({ url }) => {
  const faviconSrc = useMemo(() => {
    if (!url || typeof chrome === 'undefined' || !chrome.runtime?.getURL) return undefined;
    return quickSearchFaviconUrl(url);
  }, [url]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [faviconSrc]);

  return (
    <span className="bookmark-item-favicon">
      {faviconSrc && !failed ? (
        <img
          src={faviconSrc}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <GlobalOutlined />
      )}
    </span>
  );
};

type TreeScope = 'pinned' | 'main';

const Bookmarks: React.FC<{ surface?: 'popup' | 'sidepanel' }> = ({ surface = 'popup' }) => {
  const { t } = useI18n();
  const [tree, setTree] = useState<BookmarkViewNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [pinnedLoaded, setPinnedLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [openingFolderId, setOpeningFolderId] = useState<string>();
  const initializedRef = useRef(false);

  const reloadBookmarks = useCallback(async () => {
    setLoading(true);
    try {
      const rawNodes = canUseChromeBookmarks()
        ? await chrome.bookmarks.getTree()
        : createDemoBookmarkTree();
      const viewTree = extractBookmarkViewTree(rawNodes, t('unnamedFolder'));
      setTree(viewTree);
      setExpandedIds(prev => {
        const validMainKeys = new Set(collectBookmarkFolderKeys(viewTree));
        if (!initializedRef.current) {
          initializedRef.current = true;
          return viewTree
            .filter(node => node.kind === 'folder')
            .map(node => node.id);
        }
        return prev.filter(id => (
          id.startsWith('pinned:')
            ? validMainKeys.has(id.slice('pinned:'.length))
            : validMainKeys.has(id)
        ));
      });
    } catch (error) {
      console.error('Failed to load bookmarks', error);
      setTree([]);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!canUseLocalStorage()) {
      setPinnedLoaded(true);
      return;
    }

    let disposed = false;
    let changed = false;

    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !changes[PINNED_BOOKMARKS_STORAGE_KEY]) return;
      changed = true;
      setPinnedIds(normalizePinnedBookmarkIds(changes[PINNED_BOOKMARKS_STORAGE_KEY].newValue));
    };

    chrome.storage.onChanged?.addListener(onChanged);
    void chrome.storage.local.get(PINNED_BOOKMARKS_STORAGE_KEY)
      .then(stored => {
        if (!disposed && !changed) {
          setPinnedIds(normalizePinnedBookmarkIds(stored[PINNED_BOOKMARKS_STORAGE_KEY]));
        }
      })
      .catch(error => console.error('Failed to load pinned bookmarks', error))
      .finally(() => {
        if (!disposed) setPinnedLoaded(true);
      });

    return () => {
      disposed = true;
      chrome.storage.onChanged?.removeListener(onChanged);
    };
  }, []);

  useEffect(() => {
    if (!pinnedLoaded || loading || !tree.length || !pinnedIds.length) return;
    const nodeMap = indexBookmarkViewNodes(tree);
    const validIds = pinnedIds.filter(id => nodeMap.has(id));
    if (validIds.length === pinnedIds.length) return;
    setPinnedIds(validIds);
    if (canUseLocalStorage()) {
      void chrome.storage.local.set({ [PINNED_BOOKMARKS_STORAGE_KEY]: validIds }).catch(() => {});
    }
  }, [loading, pinnedIds, pinnedLoaded, tree]);

  useEffect(() => {
    void reloadBookmarks();
    if (!canUseChromeBookmarks()) return;

    let timer: number | undefined;
    const scheduleReload = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        void reloadBookmarks();
      }, 100);
    };

    const events = [
      chrome.bookmarks.onCreated,
      chrome.bookmarks.onRemoved,
      chrome.bookmarks.onChanged,
      chrome.bookmarks.onMoved,
      chrome.bookmarks.onChildrenReordered,
      chrome.bookmarks.onImportEnded,
    ].filter(Boolean);

    events.forEach(event => event.addListener(scheduleReload));
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      events.forEach(event => event.removeListener(scheduleReload));
    };
  }, [reloadBookmarks]);

  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const pinnedNodes = useMemo(
    () => resolvePinnedBookmarkNodes(tree, pinnedIds),
    [tree, pinnedIds],
  );

  const summary = useMemo(() => countBookmarkViewTree(tree), [tree]);
  const allFolderKeys = useMemo(() => {
    const mainKeys = collectBookmarkFolderKeys(tree);
    const pinnedKeys = collectBookmarkFolderKeys(pinnedNodes).map(key => `pinned:${key}`);
    return Array.from(new Set([...mainKeys, ...pinnedKeys]));
  }, [pinnedNodes, tree]);
  const expandedSet = useMemo(() => new Set(expandedIds), [expandedIds]);
  const allFoldersExpanded = allFolderKeys.length > 0 && allFolderKeys.every(id => expandedSet.has(id));

  const visiblePinnedNodes = useMemo(
    () => filterBookmarkViewTree(pinnedNodes, query),
    [pinnedNodes, query],
  );
  const visibleTree = useMemo(
    () => filterBookmarkViewTree(tree, query),
    [tree, query],
  );
  const isSearching = Boolean(query.trim());

  const toggleFolder = useCallback((expandKey: string) => {
    setExpandedIds(prev => (
      prev.includes(expandKey)
        ? prev.filter(id => id !== expandKey)
        : [...prev, expandKey]
    ));
  }, []);

  const toggleAllFolders = useCallback(() => {
    setExpandedIds(allFoldersExpanded ? [] : allFolderKeys);
  }, [allFolderKeys, allFoldersExpanded]);

  const handleTogglePin = useCallback((nodeId: string) => {
    setPinnedIds(prev => {
      const next = togglePinnedBookmarkId(prev, nodeId);
      if (canUseLocalStorage()) {
        void chrome.storage.local.set({ [PINNED_BOOKMARKS_STORAGE_KEY]: next }).catch(error => {
          console.error('Failed to persist pinned bookmarks', error);
        });
      }
      return next;
    });
  }, []);

  const handleOpenBookmark = useCallback(async (node: BookmarkViewNode) => {
    const targetUrl = resolveOpenableBookmarkUrl(node.url);
    if (!targetUrl) {
      message.error(t('bookmarkOpenError'));
      return;
    }
    if (!canUseChromeRuntime() || !chrome.tabs?.create) {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    try {
      const currentWindow = await chrome.windows.getCurrent();
      await chrome.tabs.create({
        windowId: currentWindow.id,
        url: targetUrl,
        active: true,
      });
    } catch {
      message.error(t('bookmarkOpenError'));
    }
  }, [t]);

  const handleOpenFolder = useCallback(async (folder: BookmarkViewNode) => {
    if (openingFolderId !== undefined) return;
    if (!folder.directBookmarkCount) {
      message.warning(t('openFolderTabsEmpty'));
      return;
    }

    if (!canUseChromeRuntime()) {
      message.success(t('openFolderTabsSuccess', { name: folder.title, count: folder.directBookmarkCount }));
      return;
    }

    setOpeningFolderId(folder.id);
    try {
      const currentWindow = await chrome.windows.getCurrent();
      if (currentWindow.id === undefined) throw new Error('Current window unavailable');
      const result = await requestOpenBookmarkFolder({
        type: OPEN_BOOKMARK_FOLDER,
        folderId: folder.id,
        windowId: currentWindow.id,
      });
      if (!result.ok) {
        if (result.error === 'empty') message.warning(t('openFolderTabsEmpty'));
        else if (result.error === 'missing') message.error(t('openFolderTabsMissing'));
        else message.error(t('openFolderTabsError'));
      } else if (result.skipped) {
        message.warning(t('openFolderTabsPartial', { count: result.count, skipped: result.skipped }));
      } else {
        message.success(t('openFolderTabsSuccess', { name: folder.title, count: result.count }));
      }
    } catch {
      message.error(t('openFolderTabsError'));
    } finally {
      setOpeningFolderId(undefined);
    }
  }, [openingFolderId, t]);

  const renderPinButton = (node: BookmarkViewNode) => {
    const isPinned = pinnedSet.has(node.id);
    const label = t(isPinned ? 'unpinBookmarkItem' : 'pinBookmarkItem');
    return (
      <Tooltip title={label}>
        <Button
          type="text"
          size="small"
          className={`bookmark-pin-button${isPinned ? ' is-pinned' : ''}`}
          icon={isPinned ? <PushpinFilled /> : <PushpinOutlined />}
          aria-label={label}
          aria-pressed={isPinned}
          onKeyDown={event => event.stopPropagation()}
          onClick={event => {
            event.stopPropagation();
            handleTogglePin(node.id);
          }}
        />
      </Tooltip>
    );
  };

  const renderTreeNode = (node: BookmarkViewNode, depth: number, scope: TreeScope): React.ReactNode => {
    const nodeKey = `${scope}-${node.id}`;

    if (node.kind === 'bookmark') {
      return (
        <div
          key={nodeKey}
          className={`bookmark-item-row${depth === 0 ? ' is-root' : ''}`}
          role="button"
          tabIndex={0}
          onClick={() => { void handleOpenBookmark(node); }}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              void handleOpenBookmark(node);
            }
          }}
        >
          <BookmarkFavicon url={node.url} />
          <span className="bookmark-item-copy">
            <span className="bookmark-item-title" title={node.title}>{node.title}</span>
            {node.url && (
              <Tooltip title={node.url} placement="topLeft">
                <span className="bookmark-item-domain">
                  {surface === 'sidepanel' ? node.url : getDomain(node.url)}
                </span>
              </Tooltip>
            )}
          </span>
          {renderPinButton(node)}
        </div>
      );
    }

    const expandKey = scope === 'pinned' ? `pinned:${node.id}` : node.id;
    const isExpanded = isSearching || expandedSet.has(expandKey);
    const hasChildren = Boolean(node.children?.length);
    const canOpenFolder = node.directBookmarkCount > 0;

    return (
      <div
        key={nodeKey}
        className={`bookmark-folder${depth === 0 ? ' is-root' : ' is-nested'}${isExpanded ? ' is-expanded' : ''}`}
      >
        <div
          className="bookmark-folder-header"
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          onClick={() => toggleFolder(expandKey)}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              toggleFolder(expandKey);
            }
          }}
        >
          <span className="bookmark-folder-icon" aria-hidden="true">
            {isExpanded ? <FolderOpenOutlined /> : <FolderOutlined />}
          </span>
          <strong className="bookmark-folder-title" title={node.title}>{node.title}</strong>
          <span className="bookmark-folder-count">{node.totalBookmarkCount}</span>
          <span className="bookmark-folder-spacer" />

          {canOpenFolder && (
            <Tooltip title={t('openFolderTabsTooltip', { count: node.directBookmarkCount })}>
              <Button
                type="text"
                size="small"
                className={`bookmark-folder-open-button${openingFolderId === node.id ? ' is-loading' : ''}`}
                icon={<ExportOutlined />}
                loading={openingFolderId === node.id}
                disabled={openingFolderId !== undefined && openingFolderId !== node.id}
                aria-label={t('openFolderTabsTooltip', { count: node.directBookmarkCount })}
                onKeyDown={event => event.stopPropagation()}
                onClick={event => {
                  event.stopPropagation();
                  void handleOpenFolder(node);
                }}
              />
            </Tooltip>
          )}

          {renderPinButton(node)}

          {hasChildren && (
            <span className="bookmark-folder-toggle-icon" aria-hidden="true">
              <RightOutlined />
            </span>
          )}
        </div>

        {hasChildren && isExpanded && (
          <div className="bookmark-folder-children">
            {node.children?.map(child => renderTreeNode(child, depth + 1, scope))}
          </div>
        )}
      </div>
    );
  };

  const actions = (
    <>
      <Input
        className="bookmark-search"
        prefix={<SearchOutlined />}
        placeholder={t('searchBookmarks')}
        value={query}
        onChange={event => setQuery(event.target.value)}
        allowClear
      />
      <Button onClick={toggleAllFolders} disabled={!allFolderKeys.length}>
        {allFoldersExpanded ? t('collapseAll') : t('expandAll')}
      </Button>
    </>
  );

  const hasVisibleContent = visiblePinnedNodes.length > 0 || visibleTree.length > 0;

  return (
    <section className="popup-screen bookmarks-overview">
      <PageHeader
        title={t('bookmarksPageTitle')}
        subtitle={t('bookmarksSummary', { folders: summary.folders, bookmarks: summary.bookmarks })}
        actions={actions}
      />

      <div className="bookmarks-overview-list screen-scroll" aria-busy={loading}>
        {loading && !tree.length && (
          <div className="bookmarks-overview-loading">
            <Spin size="small" />
          </div>
        )}

        {!hasVisibleContent && !loading && (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={isSearching ? t('noMatchingBookmarks') : t('noBookmarks')}
          />
        )}

        {visiblePinnedNodes.length > 0 && (
          <div className="bookmarks-pinned-section" aria-label={t('pinnedBookmarksSection')}>
            {visiblePinnedNodes.map(node => renderTreeNode(node, 0, 'pinned'))}
          </div>
        )}

        {visiblePinnedNodes.length > 0 && visibleTree.length > 0 && (
          <div className="bookmarks-pinned-divider" role="separator" aria-orientation="horizontal" />
        )}

        {visibleTree.map(node => renderTreeNode(node, 0, 'main'))}
      </div>
    </section>
  );
};

export default Bookmarks;
