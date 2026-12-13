import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { unstable_batchedUpdates } from 'react-dom';
import {
  Button,
  ConfigProvider,
  Empty,
  Form,
  Input,
  message,
  Modal,
  Tooltip,
  TreeSelect,
} from 'antd';
import type { InputRef, ThemeConfig } from 'antd';
import {
  DeleteOutlined,
  ExclamationCircleFilled,
  ExportOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  GlobalOutlined,
  HolderOutlined,
  PushpinFilled,
  PushpinOutlined,
  RightOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import PageHeader from '../PageHeader';
import { BookmarksSkeleton, PopupSubtitleSkeleton } from '../PopupSkeleton';
import {
  readBookmarksSnapshot,
  readPopupSceneCache,
  schedulePopupSceneCacheUpdate,
  writeBookmarksSnapshot,
} from '../popupViewCache';
import './style.less';
import {
  collectBookmarkFolderKeys,
  countBookmarkViewTree,
  createDemoBookmarkTree,
  createFolderInBookmarkTree,
  extractBookmarkViewTree,
  extractWritableBookmarkFolders,
  filterBookmarkViewTree,
  indexBookmarkViewNodes,
  isBookmarkNodeModifiable,
  moveNodeInBookmarkTree,
  normalizePinnedBookmarkIds,
  OPEN_BOOKMARK_FOLDER,
  PINNED_BOOKMARKS_STORAGE_KEY,
  planBookmarkTreeMove,
  removeNodeInBookmarkTree,
  reorderPinnedBookmarkIds,
  requestOpenBookmarkFolder,
  resolveOpenableBookmarkUrl,
  resolvePinnedBookmarkNodes,
  togglePinnedBookmarkId,
  type BookmarkDropPosition,
  type BookmarkFolderNode,
  type BookmarkViewNode,
} from '@/common/bookmarks';
import { useI18n } from '@/common/i18n';
import { quickSearchFaviconUrl } from '@/common/quickSearch';

const DARK_BOOKMARK_MODAL_THEME: ThemeConfig = {
  token: {
    colorBgElevated: '#151f2d',
    colorBgContainer: '#101722',
    colorBorder: '#30415a',
    colorSplit: '#263345',
  },
};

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

interface FolderTreeOption {
  title: string;
  value: string;
  key: string;
  label: string;
  selectable?: boolean;
  children?: FolderTreeOption[];
}

const buildFolderTreeSelectOptions = (nodes: BookmarkFolderNode[]): FolderTreeOption[] => (
  nodes.map(node => ({
    title: node.title,
    value: node.id,
    key: node.id,
    label: node.path,
    selectable: node.selectable !== false,
    children: node.children.length ? buildFolderTreeSelectOptions(node.children) : undefined,
  }))
);

const findFirstSelectableFolderId = (nodes: BookmarkFolderNode[]): string => {
  for (const node of nodes) {
    if (node.selectable !== false) return node.id;
    const childId = findFirstSelectableFolderId(node.children);
    if (childId) return childId;
  }
  return '';
};

const isWorkspaceProtectedError = (error: unknown): boolean => (
  /workspace/i.test(String((error as { message?: string })?.message || error || ''))
);

const FOLDER_COLLAPSE_TRANSITION = 'height 200ms cubic-bezier(0.22, 1, 0.36, 1)';

const sumDirectAnimatingChildDelta = (container: HTMLElement): number => {
  let delta = 0;
  const descendants = container.querySelectorAll<HTMLElement>('[data-target-height]');
  descendants.forEach(element => {
    let parent = element.parentElement;
    while (parent && parent !== container) {
      if (parent.hasAttribute('data-target-height')) {
        return;
      }
      parent = parent.parentElement;
    }
    const target = Number(element.dataset.targetHeight);
    if (Number.isFinite(target)) {
      delta += target - element.offsetHeight;
    }
  });
  return delta;
};

const CollapsibleFolderBody: React.FC<{
  isExpanded: boolean;
  instant?: boolean;
  children: React.ReactNode;
}> = ({ isExpanded, instant = false, children }) => {
  const everExpandedRef = useRef(isExpanded);
  if (isExpanded && !everExpandedRef.current) {
    everExpandedRef.current = true;
  }

  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(false);
  const prevExpandedRef = useRef(isExpanded);
  const timerRef = useRef<number | undefined>();

  const clearTimer = useCallback(() => {
    if (timerRef.current !== undefined) {
      window.clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
  }, []);

  const finishTransition = useCallback(() => {
    clearTimer();
    const outer = outerRef.current;
    if (!outer) return;
    delete outer.dataset.targetHeight;
    outer.classList.remove('is-animating');
    outer.style.transition = '';
    if (prevExpandedRef.current) {
      outer.style.display = '';
      outer.style.height = 'auto';
    } else {
      outer.style.height = '0px';
      outer.style.display = 'none';
    }
  }, [clearTimer]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    if (!outer) return;

    if (!mountedRef.current) {
      mountedRef.current = true;
      prevExpandedRef.current = isExpanded;
      outer.classList.toggle('is-collapsed', !isExpanded);
      outer.style.display = isExpanded ? '' : 'none';
      outer.style.height = isExpanded ? 'auto' : '0px';
      return;
    }

    if (prevExpandedRef.current === isExpanded) {
      return;
    }
    prevExpandedRef.current = isExpanded;
    clearTimer();

    const skipAnimation = instant || Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (skipAnimation) {
      delete outer.dataset.targetHeight;
      outer.classList.remove('is-animating');
      outer.classList.toggle('is-collapsed', !isExpanded);
      outer.style.transition = '';
      outer.style.display = isExpanded ? '' : 'none';
      outer.style.height = isExpanded ? 'auto' : '0px';
      return;
    }

    const listEl = outer.closest<HTMLElement>('.bookmarks-overview-list');

    if (isExpanded) {
      const wasAnimating = outer.classList.contains('is-animating');
      const startHeight = wasAnimating ? outer.offsetHeight : 0;
      outer.classList.remove('is-collapsed');
      outer.style.display = '';

      if (listEl) {
        const listBottom = listEl.getBoundingClientRect().bottom;
        const outerTop = outer.getBoundingClientRect().top;
        if (outerTop > listBottom + 40) {
          delete outer.dataset.targetHeight;
          outer.classList.remove('is-animating');
          outer.style.transition = '';
          outer.style.height = 'auto';
          return;
        }
      }

      const inner = innerRef.current;
      const fullHeight = inner ? Math.max(0, inner.offsetHeight + sumDirectAnimatingChildDelta(inner)) : 0;
      if (fullHeight <= 0) {
        delete outer.dataset.targetHeight;
        outer.classList.remove('is-animating');
        outer.style.transition = '';
        outer.style.height = 'auto';
        return;
      }

      const viewportCap = Math.max(360, (listEl?.clientHeight || 540) + 40);
      const targetHeight = Math.min(fullHeight, viewportCap);

      outer.dataset.targetHeight = String(targetHeight);
      outer.classList.add('is-animating');
      outer.style.transition = 'none';
      outer.style.height = `${startHeight}px`;
      void outer.offsetHeight;
      outer.style.transition = FOLDER_COLLAPSE_TRANSITION;
      outer.style.height = `${targetHeight}px`;

      timerRef.current = window.setTimeout(finishTransition, 230);
    } else {
      let startHeight = outer.offsetHeight;
      if (listEl && startHeight > 0) {
        const listRect = listEl.getBoundingClientRect();
        const outerRect = outer.getBoundingClientRect();
        const visibleBottom = listRect.bottom - outerRect.top;
        if (visibleBottom <= 0) {
          startHeight = 0;
        } else {
          startHeight = Math.min(startHeight, Math.ceil(visibleBottom + 24));
        }
      }

      outer.classList.add('is-collapsed');

      if (startHeight <= 0) {
        delete outer.dataset.targetHeight;
        outer.classList.remove('is-animating');
        outer.style.transition = '';
        outer.style.height = '0px';
        outer.style.display = 'none';
        return;
      }

      outer.dataset.targetHeight = '0';
      outer.classList.add('is-animating');
      outer.style.transition = 'none';
      outer.style.height = `${startHeight}px`;
      void outer.offsetHeight;
      outer.style.transition = FOLDER_COLLAPSE_TRANSITION;
      outer.style.height = '0px';

      timerRef.current = window.setTimeout(finishTransition, 230);
    }
  }, [clearTimer, finishTransition, instant, isExpanded]);

  return (
    <div
      ref={outerRef}
      className="bookmark-folder-content"
      aria-hidden={!isExpanded}
      onTransitionEnd={event => {
        if (event.target === event.currentTarget && event.propertyName === 'height') {
          finishTransition();
        }
      }}
    >
      {everExpandedRef.current && (
        <div ref={innerRef} className="bookmark-folder-children">
          {children}
        </div>
      )}
    </div>
  );
};

const BookmarkFavicon: React.FC<{ url?: string }> = React.memo(({ url }) => {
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
});

type TreeScope = 'pinned' | 'main';

interface DragSourceState {
  scope: TreeScope;
  depth: number;
  id: string;
  kind: 'folder' | 'bookmark';
}

interface DropIndicatorState {
  scope: TreeScope;
  targetId: string;
  position: BookmarkDropPosition;
}

interface TreeNodeHandlers {
  t: ReturnType<typeof useI18n>['t'];
  toggleFolder: (expandKey: string) => void;
  togglePin: (nodeId: string) => void;
  openBookmark: (node: BookmarkViewNode) => void;
  openFolder: (folder: BookmarkViewNode) => void;
  openCreateFolder: (preferredParentId?: string) => void;
  requestDelete: (node: BookmarkViewNode) => void;
  onDragStart: (
    event: React.DragEvent<HTMLElement>,
    node: BookmarkViewNode,
    depth: number,
    scope: TreeScope,
  ) => void;
  onDragOver: (
    event: React.DragEvent<HTMLElement>,
    node: BookmarkViewNode,
    depth: number,
    scope: TreeScope,
    isExpanded: boolean,
  ) => void;
  onDrop: (
    event: React.DragEvent<HTMLElement>,
    node: BookmarkViewNode,
    depth: number,
    scope: TreeScope,
    isExpanded: boolean,
  ) => void;
  onDragEnd: () => void;
}

const BookmarkDragGrip: React.FC<{
  scope: TreeScope;
  isDraggingTree: boolean;
  t: TreeNodeHandlers['t'];
}> = ({ scope, isDraggingTree, t }) => {
  const label = t(scope === 'pinned' ? 'dragToReorderPinnedBookmark' : 'dragToReorderBookmark');
  return (
    <Tooltip
      title={label}
      placement="topLeft"
      mouseEnterDelay={0.35}
      destroyTooltipOnHide
      open={isDraggingTree ? false : undefined}
    >
      <span
        className="bookmark-drag-grip"
        aria-hidden="true"
        onClick={event => event.stopPropagation()}
      >
        <HolderOutlined />
      </span>
    </Tooltip>
  );
};

const BookmarkPinActionButton: React.FC<{
  nodeId: string;
  isPinned: boolean;
  handlers: TreeNodeHandlers;
}> = ({ nodeId, isPinned, handlers }) => {
  const label = handlers.t(isPinned ? 'unpinBookmarkItem' : 'pinBookmarkItem');
  return (
    <Tooltip title={label} mouseEnterDelay={0.35} destroyTooltipOnHide>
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
          handlers.togglePin(nodeId);
        }}
      />
    </Tooltip>
  );
};

const BookmarkDeleteActionButton: React.FC<{
  node: BookmarkViewNode;
  handlers: TreeNodeHandlers;
}> = ({ node, handlers }) => {
  if (!isBookmarkNodeModifiable(node)) return null;
  const label = handlers.t(node.kind === 'folder' ? 'deleteBookmarkFolder' : 'deleteBookmarkItem');
  return (
    <Tooltip title={label} mouseEnterDelay={0.35} destroyTooltipOnHide>
      <Button
        type="text"
        size="small"
        className="bookmark-action-button is-danger"
        icon={<DeleteOutlined />}
        aria-label={label}
        onKeyDown={event => event.stopPropagation()}
        onClick={event => {
          event.stopPropagation();
          handlers.requestDelete(node);
        }}
      />
    </Tooltip>
  );
};

const BookmarkLeafRow: React.FC<{
  node: BookmarkViewNode;
  depth: number;
  scope: TreeScope;
  surface: 'popup' | 'sidepanel';
  isPinned: boolean;
  draggable: boolean;
  isDraggingSelf: boolean;
  isDraggingTree: boolean;
  dropPosition: BookmarkDropPosition | null;
  handlers: TreeNodeHandlers;
}> = React.memo(({
  node,
  depth,
  scope,
  surface,
  isPinned,
  draggable,
  isDraggingSelf,
  isDraggingTree,
  dropPosition,
  handlers,
}) => {
  const [interactive, setInteractive] = useState(false);
  const activateInteractive = useCallback(() => {
    setInteractive(prev => (prev ? prev : true));
  }, []);
  const dropClassName = dropPosition ? ` is-drop-${dropPosition}` : '';
  const domainText = useMemo(
    () => (node.url ? (surface === 'sidepanel' ? node.url : getDomain(node.url)) : ''),
    [node.url, surface],
  );

  const modifiable = isBookmarkNodeModifiable(node);
  const actionCount = 1 + (modifiable ? 1 : 0);
  const actionsPlaceholderStyle = useMemo<React.CSSProperties>(
    () => ({ width: actionCount * 26 + (actionCount - 1) * 2, height: 26 }),
    [actionCount],
  );

  return (
    <div
      className={`bookmark-item-row${depth === 0 ? ' is-root' : ''}${draggable ? ' is-draggable' : ''}${isDraggingSelf ? ' is-dragging' : ''}${dropClassName}`}
      role="button"
      tabIndex={0}
      draggable={draggable}
      onPointerEnter={interactive ? undefined : activateInteractive}
      onFocus={interactive ? undefined : activateInteractive}
      onDragStart={event => handlers.onDragStart(event, node, depth, scope)}
      onDragOver={event => handlers.onDragOver(event, node, depth, scope, false)}
      onDrop={event => handlers.onDrop(event, node, depth, scope, false)}
      onDragEnd={handlers.onDragEnd}
      onClick={() => handlers.openBookmark(node)}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handlers.openBookmark(node);
        }
      }}
    >
      {interactive && draggable && (
        <BookmarkDragGrip scope={scope} isDraggingTree={isDraggingTree} t={handlers.t} />
      )}
      <BookmarkFavicon url={node.url} />
      <span className="bookmark-item-copy">
        <span className="bookmark-item-title" title={node.title}>{node.title}</span>
        {node.url && (
          <span className="bookmark-item-domain" title={node.url}>{domainText}</span>
        )}
      </span>
      <span className="bookmark-row-actions" style={interactive ? undefined : actionsPlaceholderStyle}>
        {interactive && (
          <>
            <BookmarkPinActionButton nodeId={node.id} isPinned={isPinned} handlers={handlers} />
            <BookmarkDeleteActionButton node={node} handlers={handlers} />
          </>
        )}
      </span>
    </div>
  );
});

const BookmarkFolderHeader: React.FC<{
  node: BookmarkViewNode;
  depth: number;
  scope: TreeScope;
  expandKey: string;
  isExpanded: boolean;
  hasChildren: boolean;
  isPinned: boolean;
  draggable: boolean;
  isDraggingTree: boolean;
  dropPosition: BookmarkDropPosition | null;
  isOpening: boolean;
  openDisabled: boolean;
  handlers: TreeNodeHandlers;
}> = React.memo(({
  node,
  depth,
  scope,
  expandKey,
  isExpanded,
  hasChildren,
  isPinned,
  draggable,
  isDraggingTree,
  dropPosition,
  isOpening,
  openDisabled,
  handlers,
}) => {
  const [interactive, setInteractive] = useState(false);
  const activateInteractive = useCallback(() => {
    setInteractive(prev => (prev ? prev : true));
  }, []);
  const showControls = interactive || isOpening;
  const dropClassName = dropPosition ? ` is-drop-${dropPosition}` : '';
  const canOpenFolder = node.directBookmarkCount > 0;
  const canCreateSubfolder = !node.unmodifiable;
  const modifiable = isBookmarkNodeModifiable(node);
  const actionCount = (canOpenFolder ? 1 : 0) + (canCreateSubfolder ? 1 : 0) + 1 + (modifiable ? 1 : 0);
  const actionsPlaceholderStyle = useMemo<React.CSSProperties>(
    () => ({ width: actionCount * 26 + (actionCount - 1) * 2, height: 26 }),
    [actionCount],
  );
  const { t } = handlers;

  return (
    <div
      className={`bookmark-folder-header${draggable ? ' is-draggable' : ''}${dropClassName}`}
      role="button"
      tabIndex={0}
      aria-expanded={isExpanded}
      draggable={draggable}
      onPointerEnter={interactive ? undefined : activateInteractive}
      onFocus={interactive ? undefined : activateInteractive}
      onDragStart={event => handlers.onDragStart(event, node, depth, scope)}
      onDragOver={event => handlers.onDragOver(event, node, depth, scope, isExpanded)}
      onDrop={event => handlers.onDrop(event, node, depth, scope, isExpanded)}
      onDragEnd={handlers.onDragEnd}
      onClick={() => handlers.toggleFolder(expandKey)}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handlers.toggleFolder(expandKey);
        }
      }}
    >
      {showControls && draggable && (
        <BookmarkDragGrip scope={scope} isDraggingTree={isDraggingTree} t={t} />
      )}
      <span className="bookmark-folder-icon" aria-hidden="true">
        {isExpanded ? <FolderOpenOutlined /> : <FolderOutlined />}
      </span>
      <strong className="bookmark-folder-title" title={node.title}>{node.title}</strong>
      <span className="bookmark-folder-count">{node.totalBookmarkCount}</span>
      <span className="bookmark-folder-spacer" />

      <span className="bookmark-row-actions" style={showControls ? undefined : actionsPlaceholderStyle}>
        {showControls && (
          <>
            {canOpenFolder && (
              <Tooltip title={t('openFolderTabsTooltip', { count: node.directBookmarkCount })} mouseEnterDelay={0.35} destroyTooltipOnHide>
                <Button
                  type="text"
                  size="small"
                  className={`bookmark-folder-open-button${isOpening ? ' is-loading' : ''}`}
                  icon={<ExportOutlined />}
                  loading={isOpening}
                  disabled={openDisabled}
                  aria-label={t('openFolderTabsTooltip', { count: node.directBookmarkCount })}
                  onKeyDown={event => event.stopPropagation()}
                  onClick={event => {
                    event.stopPropagation();
                    handlers.openFolder(node);
                  }}
                />
              </Tooltip>
            )}

            {canCreateSubfolder && (
              <Tooltip title={t('newBookmarkSubfolder')} mouseEnterDelay={0.35} destroyTooltipOnHide>
                <Button
                  type="text"
                  size="small"
                  className="bookmark-action-button"
                  icon={<FolderAddOutlined />}
                  aria-label={t('newBookmarkSubfolder')}
                  onKeyDown={event => event.stopPropagation()}
                  onClick={event => {
                    event.stopPropagation();
                    handlers.openCreateFolder(node.id);
                  }}
                />
              </Tooltip>
            )}

            <BookmarkPinActionButton nodeId={node.id} isPinned={isPinned} handlers={handlers} />
            <BookmarkDeleteActionButton node={node} handlers={handlers} />
          </>
        )}
      </span>

      {hasChildren && (
        <span className="bookmark-folder-toggle-icon" aria-hidden="true">
          <RightOutlined />
        </span>
      )}
    </div>
  );
});

const Bookmarks: React.FC<{
  surface?: 'popup' | 'sidepanel';
  isDarkMode?: boolean;
  active?: boolean;
}> = ({ surface = 'popup', isDarkMode = false, active = true }) => {
  const { t } = useI18n();
  const initialSnapshot = useMemo(() => readBookmarksSnapshot<BookmarkViewNode, BookmarkFolderNode>(), []);
  const initialScene = useMemo(() => readPopupSceneCache().bookmarks, []);
  const hasInitialSnapshot = Boolean(initialSnapshot?.tree.length);
  const [tree, setTree] = useState<BookmarkViewNode[]>(() => initialSnapshot?.tree || []);
  const [writableFolders, setWritableFolders] = useState<BookmarkFolderNode[]>(() => initialSnapshot?.writableFolders || []);
  const [loading, setLoading] = useState(() => !hasInitialSnapshot);
  const [expandedIds, setExpandedIds] = useState<string[]>(() => {
    if (initialScene?.expandedIds) {
      return initialScene.expandedIds;
    }
    if (hasInitialSnapshot) {
      return initialSnapshot!.tree
        .filter(node => node.kind === 'folder')
        .map(node => node.id);
    }
    return [];
  });
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => initialSnapshot?.pinnedIds || []);
  const [pinnedLoaded, setPinnedLoaded] = useState(() => Boolean(initialSnapshot));
  const [query, setQuery] = useState(() => initialScene?.query || '');
  const [openingFolderId, setOpeningFolderId] = useState<string>();

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [createForm] = Form.useForm<{ parentId: string; title: string }>();
  const folderNameInputRef = useRef<InputRef>(null);

  const [deleteTarget, setDeleteTarget] = useState<BookmarkViewNode | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [dragSource, setDragSource] = useState<DragSourceState | null>(null);
  const [dropIndicator, setDropIndicator] = useState<DropIndicatorState | null>(null);
  const dragSourceRef = useRef<DragSourceState | null>(null);
  const dropIndicatorRef = useRef<DropIndicatorState | null>(null);
  const dragPlanCacheRef = useRef<{
    sourceId: string;
    targetId: string;
    position: BookmarkDropPosition;
    valid: boolean;
  } | null>(null);
  const autoExpandTimerRef = useRef<number | undefined>();
  const autoExpandTargetRef = useRef<string | undefined>();
  const justDraggedRef = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;
  const dirtyWhileInactiveRef = useRef(false);

  const initializedRef = useRef(Boolean(initialScene?.expandedIds || hasInitialSnapshot));
  const listRef = useRef<HTMLDivElement>(null);
  const scrollRestoredRef = useRef(false);
  const demoRawTreeRef = useRef<chrome.bookmarks.BookmarkTreeNode[] | undefined>();

  const updateDropIndicator = useCallback((next: DropIndicatorState | null) => {
    const prev = dropIndicatorRef.current;
    if (
      prev?.scope === next?.scope
      && prev?.targetId === next?.targetId
      && prev?.position === next?.position
    ) {
      return;
    }
    dropIndicatorRef.current = next;
    setDropIndicator(next);
  }, []);

  const clearAutoExpandTimer = useCallback(() => {
    if (autoExpandTimerRef.current !== undefined) {
      window.clearTimeout(autoExpandTimerRef.current);
      autoExpandTimerRef.current = undefined;
    }
    autoExpandTargetRef.current = undefined;
  }, []);

  const clearDragState = useCallback(() => {
    clearAutoExpandTimer();
    dragSourceRef.current = null;
    dragPlanCacheRef.current = null;
    setDragSource(null);
    updateDropIndicator(null);
  }, [clearAutoExpandTimer, updateDropIndicator]);

  useEffect(() => () => clearAutoExpandTimer(), [clearAutoExpandTimer]);

  const reloadBookmarks = useCallback(async () => {
    setLoading(true);
    try {
      let rawNodes: chrome.bookmarks.BookmarkTreeNode[];
      if (canUseChromeBookmarks()) {
        rawNodes = await chrome.bookmarks.getTree();
      } else {
        if (!demoRawTreeRef.current) {
          demoRawTreeRef.current = createDemoBookmarkTree();
        }
        rawNodes = demoRawTreeRef.current;
      }

      const untitledLabel = t('unnamedFolder');
      const viewTree = extractBookmarkViewTree(rawNodes, untitledLabel);
      const nextWritableFolders = extractWritableBookmarkFolders(rawNodes, untitledLabel);
      unstable_batchedUpdates(() => {
        setTree(viewTree);
        setWritableFolders(nextWritableFolders);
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
        setLoading(false);
      });
    } catch (error) {
      console.error('Failed to load bookmarks', error);
      unstable_batchedUpdates(() => {
        setTree([]);
        setWritableFolders([]);
        setLoading(false);
      });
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
    if (!pinnedLoaded || loading || !pinnedIds.length) return;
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
      if (!activeRef.current || (typeof document !== 'undefined' && document.hidden)) {
        dirtyWhileInactiveRef.current = true;
        return;
      }
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        dirtyWhileInactiveRef.current = false;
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

  useEffect(() => {
    if (active && dirtyWhileInactiveRef.current) {
      dirtyWhileInactiveRef.current = false;
      void reloadBookmarks();
    }
  }, [active, reloadBookmarks]);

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

  const folderTreeOptions = useMemo(
    () => buildFolderTreeSelectOptions(writableFolders),
    [writableFolders],
  );

  const visiblePinnedNodes = useMemo(
    () => filterBookmarkViewTree(pinnedNodes, query),
    [pinnedNodes, query],
  );
  const visibleTree = useMemo(
    () => filterBookmarkViewTree(tree, query),
    [tree, query],
  );
  const isSearching = Boolean(query.trim());
  const prevIsSearchingRef = useRef(isSearching);
  const instantCollapse = isSearching || prevIsSearchingRef.current;
  useEffect(() => {
    prevIsSearchingRef.current = isSearching;
  }, [isSearching]);

  const treeRef = useRef(tree);
  treeRef.current = tree;
  const writableFoldersRef = useRef(writableFolders);
  writableFoldersRef.current = writableFolders;
  const pinnedIdsRef = useRef(pinnedIds);
  pinnedIdsRef.current = pinnedIds;
  const pinnedSetRef = useRef(pinnedSet);
  pinnedSetRef.current = pinnedSet;
  const isSearchingRef = useRef(isSearching);
  isSearchingRef.current = isSearching;
  const openingFolderIdRef = useRef(openingFolderId);
  openingFolderIdRef.current = openingFolderId;

  const persistPinnedIds = useCallback((next: string[]) => {
    setPinnedIds(next);
    if (canUseLocalStorage()) {
      void chrome.storage.local.set({ [PINNED_BOOKMARKS_STORAGE_KEY]: next }).catch(error => {
        console.error('Failed to persist pinned bookmarks', error);
      });
    }
  }, []);

  const ensureFoldersExpanded = useCallback((folderIds: string[]) => {
    const valid = folderIds.filter(Boolean);
    if (!valid.length) return;
    setExpandedIds(prev => {
      const currentPinned = pinnedSetRef.current;
      const next = new Set(prev);
      for (const id of valid) {
        next.add(id);
        if (currentPinned.has(id)) {
          next.add(`pinned:${id}`);
        }
      }
      return Array.from(next);
    });
  }, []);

  const toggleFolder = useCallback((expandKey: string) => {
    if (justDraggedRef.current) return;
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
    if (justDraggedRef.current) return;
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
    if (openingFolderIdRef.current !== undefined) return;
    if (!folder.directBookmarkCount) {
      message.warning(t('openFolderTabsEmpty'));
      return;
    }

    if (!canUseChromeRuntime()) {
      message.success(t('openFolderTabsSuccess', { name: folder.title, count: folder.directBookmarkCount }));
      return;
    }

    openingFolderIdRef.current = folder.id;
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
      openingFolderIdRef.current = undefined;
      setOpeningFolderId(undefined);
    }
  }, [t]);

  const openCreateFolderModal = useCallback((preferredParentId?: string) => {
    const defaultParentId = preferredParentId || findFirstSelectableFolderId(writableFoldersRef.current);
    createForm.setFieldsValue({
      parentId: defaultParentId,
      title: '',
    });
    setCreateModalOpen(true);
  }, [createForm]);

  const closeCreateFolderModal = useCallback(() => {
    if (creatingFolder) return;
    setCreateModalOpen(false);
    createForm.resetFields();
  }, [createForm, creatingFolder]);

  const handleCreateFolder = useCallback(async () => {
    let values: { parentId: string; title: string };
    try {
      values = await createForm.validateFields();
    } catch {
      return;
    }
    const trimmedTitle = values.title.trim();
    if (!trimmedTitle || !values.parentId) return;

    setCreatingFolder(true);
    try {
      let createdId: string | undefined;
      if (canUseChromeBookmarks() && chrome.bookmarks?.create) {
        const created = await chrome.bookmarks.create({
          parentId: values.parentId,
          title: trimmedTitle,
        });
        createdId = created.id;
      } else {
        createdId = `demo-folder-${Date.now()}`;
        demoRawTreeRef.current = createFolderInBookmarkTree(
          demoRawTreeRef.current || createDemoBookmarkTree(),
          values.parentId,
          trimmedTitle,
          createdId,
        );
      }

      setCreateModalOpen(false);
      createForm.resetFields();
      await reloadBookmarks();
      ensureFoldersExpanded([values.parentId, ...(createdId ? [createdId] : [])]);
      message.success(t('createBookmarkFolderSuccess', { name: trimmedTitle }));
    } catch (error) {
      console.error('Failed to create bookmark folder', error);
      message.error(t(isWorkspaceProtectedError(error) ? 'bookmarkWorkspaceProtectedError' : 'createBookmarkFolderError'));
    } finally {
      setCreatingFolder(false);
    }
  }, [createForm, ensureFoldersExpanded, reloadBookmarks, t]);

  const closeDeleteModal = useCallback(() => {
    if (deleting) return;
    setDeleteTarget(null);
  }, [deleting]);

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      if (canUseChromeBookmarks()) {
        if (deleteTarget.kind === 'folder') {
          await chrome.bookmarks.removeTree(deleteTarget.id);
        } else {
          await chrome.bookmarks.remove(deleteTarget.id);
        }
      } else {
        demoRawTreeRef.current = removeNodeInBookmarkTree(
          demoRawTreeRef.current || createDemoBookmarkTree(),
          deleteTarget.id,
        );
      }

      const deletedTitle = deleteTarget.title;
      setDeleteTarget(null);
      await reloadBookmarks();
      message.success(t('deleteBookmarkSuccess', { name: deletedTitle }));
    } catch (error) {
      console.error('Failed to delete bookmark node', error);
      message.error(t(isWorkspaceProtectedError(error) ? 'bookmarkWorkspaceProtectedError' : 'deleteBookmarkError'));
    } finally {
      setDeleting(false);
    }
  }, [deleteTarget, deleting, reloadBookmarks, t]);

  const canDragTreeNode = useCallback((node: BookmarkViewNode, depth: number, scope: TreeScope): boolean => {
    if (isSearching) return false;
    if (scope === 'pinned') return depth === 0;
    return isBookmarkNodeModifiable(node);
  }, [isSearching]);

  const resolveDropPositionOnElement = (
    event: React.DragEvent<HTMLElement>,
    node: BookmarkViewNode,
    scope: TreeScope,
    isExpanded: boolean,
  ): BookmarkDropPosition => {
    const rect = event.currentTarget.getBoundingClientRect();
    const height = Math.max(rect.height, 1);
    const ratio = (event.clientY - rect.top) / height;

    if (scope === 'pinned' || node.kind === 'bookmark') {
      return ratio < 0.5 ? 'before' : 'after';
    }
    if (node.isRootFolder) {
      return 'inside';
    }
    if (isExpanded && Boolean(node.children?.length)) {
      return ratio < 0.28 ? 'before' : 'inside';
    }
    if (ratio < 0.28) return 'before';
    if (ratio > 0.72) return 'after';
    return 'inside';
  };

  const handleRowDragStart = useCallback((
    event: React.DragEvent<HTMLElement>,
    node: BookmarkViewNode,
    depth: number,
    scope: TreeScope,
  ) => {
    const allowed = !isSearchingRef.current
      && (scope === 'pinned' ? depth === 0 : isBookmarkNodeModifiable(node));
    if (!allowed) {
      event.preventDefault();
      return;
    }
    const originTarget = event.target as HTMLElement | null;
    if (originTarget?.closest('button')) {
      event.preventDefault();
      return;
    }

    event.stopPropagation();
    justDraggedRef.current = true;
    const nextSource: DragSourceState = {
      scope,
      depth,
      id: node.id,
      kind: node.kind,
    };
    dragSourceRef.current = nextSource;
    setDragSource(nextSource);
    event.dataTransfer.effectAllowed = 'move';
    try {
      event.dataTransfer.setData('text/plain', node.id);
    } catch {
      // Ignore restricted dataTransfer environments.
    }
  }, []);

  const handleRowDragEnd = useCallback(() => {
    clearDragState();
    window.setTimeout(() => {
      justDraggedRef.current = false;
    }, 80);
  }, [clearDragState]);

  const handleRowDragOver = useCallback((
    event: React.DragEvent<HTMLElement>,
    node: BookmarkViewNode,
    depth: number,
    scope: TreeScope,
    isExpanded: boolean,
  ) => {
    const source = dragSourceRef.current;
    if (!source || isSearchingRef.current || source.scope !== scope) return;

    event.stopPropagation();

    if (scope === 'pinned') {
      if (depth !== 0 || source.id === node.id) {
        updateDropIndicator(null);
        return;
      }
      const currentPinnedIds = pinnedIdsRef.current;
      const position = resolveDropPositionOnElement(event, node, scope, isExpanded) as 'before' | 'after';
      const nextOrder = reorderPinnedBookmarkIds(currentPinnedIds, source.id, node.id, position);
      const unchanged = nextOrder.length === currentPinnedIds.length
        && nextOrder.every((id, index) => id === currentPinnedIds[index]);
      if (unchanged) {
        updateDropIndicator(null);
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      updateDropIndicator({ scope, targetId: node.id, position });
      return;
    }

    const candidatePosition = resolveDropPositionOnElement(event, node, scope, isExpanded);
    const cachedPlan = dragPlanCacheRef.current;
    let planValid: boolean;
    if (
      cachedPlan
      && cachedPlan.sourceId === source.id
      && cachedPlan.targetId === node.id
      && cachedPlan.position === candidatePosition
    ) {
      planValid = cachedPlan.valid;
    } else {
      planValid = Boolean(planBookmarkTreeMove(treeRef.current, source.id, node.id, candidatePosition));
      dragPlanCacheRef.current = {
        sourceId: source.id,
        targetId: node.id,
        position: candidatePosition,
        valid: planValid,
      };
    }

    if (!planValid) {
      clearAutoExpandTimer();
      updateDropIndicator(null);
      return;
    }

    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    updateDropIndicator({ scope, targetId: node.id, position: candidatePosition });

    if (
      candidatePosition === 'inside'
      && node.kind === 'folder'
      && Boolean(node.children?.length)
      && !isExpanded
    ) {
      if (autoExpandTargetRef.current !== node.id) {
        clearAutoExpandTimer();
        autoExpandTargetRef.current = node.id;
        autoExpandTimerRef.current = window.setTimeout(() => {
          autoExpandTimerRef.current = undefined;
          autoExpandTargetRef.current = undefined;
          ensureFoldersExpanded([node.id]);
        }, 550);
      }
    } else {
      clearAutoExpandTimer();
    }
  }, [clearAutoExpandTimer, ensureFoldersExpanded, updateDropIndicator]);

  const handleRowDrop = useCallback(async (
    event: React.DragEvent<HTMLElement>,
    node: BookmarkViewNode,
    depth: number,
    scope: TreeScope,
    isExpanded: boolean,
  ) => {
    const source = dragSourceRef.current;
    if (!source || isSearchingRef.current || source.scope !== scope) return;

    event.preventDefault();
    event.stopPropagation();

    const position = dropIndicatorRef.current?.scope === scope && dropIndicatorRef.current?.targetId === node.id
      ? dropIndicatorRef.current.position
      : resolveDropPositionOnElement(event, node, scope, isExpanded);

    clearDragState();

    if (scope === 'pinned') {
      if (depth !== 0 || (position !== 'before' && position !== 'after')) return;
      const nextOrder = reorderPinnedBookmarkIds(pinnedIdsRef.current, source.id, node.id, position);
      persistPinnedIds(nextOrder);
      return;
    }

    const plan = planBookmarkTreeMove(treeRef.current, source.id, node.id, position);
    if (!plan) return;

    try {
      if (canUseChromeBookmarks() && chrome.bookmarks?.move) {
        await chrome.bookmarks.move(source.id, plan);
      } else {
        demoRawTreeRef.current = moveNodeInBookmarkTree(
          demoRawTreeRef.current || createDemoBookmarkTree(),
          source.id,
          plan,
        );
      }
      await reloadBookmarks();
      if (position === 'inside') {
        ensureFoldersExpanded([plan.parentId]);
      }
    } catch (error) {
      console.error('Failed to move bookmark node', error);
      message.error(t(isWorkspaceProtectedError(error) ? 'bookmarkWorkspaceProtectedError' : 'moveBookmarkError'));
    }
  }, [clearDragState, ensureFoldersExpanded, persistPinnedIds, reloadBookmarks, t]);

  const handleRequestDelete = useCallback((node: BookmarkViewNode) => {
    setDeleteTarget(node);
  }, []);

  const handleOpenBookmarkSync = useCallback((node: BookmarkViewNode) => {
    void handleOpenBookmark(node);
  }, [handleOpenBookmark]);

  const handleOpenFolderSync = useCallback((folder: BookmarkViewNode) => {
    void handleOpenFolder(folder);
  }, [handleOpenFolder]);

  const handleRowDropSync = useCallback((
    event: React.DragEvent<HTMLElement>,
    node: BookmarkViewNode,
    depth: number,
    scope: TreeScope,
    isExpanded: boolean,
  ) => {
    void handleRowDrop(event, node, depth, scope, isExpanded);
  }, [handleRowDrop]);

  const treeHandlers = useMemo<TreeNodeHandlers>(() => ({
    t,
    toggleFolder,
    togglePin: handleTogglePin,
    openBookmark: handleOpenBookmarkSync,
    openFolder: handleOpenFolderSync,
    openCreateFolder: openCreateFolderModal,
    requestDelete: handleRequestDelete,
    onDragStart: handleRowDragStart,
    onDragOver: handleRowDragOver,
    onDrop: handleRowDropSync,
    onDragEnd: handleRowDragEnd,
  }), [
    handleOpenBookmarkSync,
    handleOpenFolderSync,
    handleRequestDelete,
    handleRowDragEnd,
    handleRowDragOver,
    handleRowDragStart,
    handleRowDropSync,
    handleTogglePin,
    openCreateFolderModal,
    t,
    toggleFolder,
  ]);

  const isDraggingTree = Boolean(dragSource);

  const renderTreeNode = (node: BookmarkViewNode, depth: number, scope: TreeScope): React.ReactNode => {
    const nodeKey = `${scope}-${node.id}`;
    const draggable = canDragTreeNode(node, depth, scope);
    const isDraggingSelf = dragSource?.scope === scope && dragSource.id === node.id
      && (scope === 'main' || depth === 0);
    const dropPosition = dropIndicator && dropIndicator.scope === scope && dropIndicator.targetId === node.id
      ? dropIndicator.position
      : null;
    const isPinned = pinnedSet.has(node.id);

    if (node.kind === 'bookmark') {
      return (
        <BookmarkLeafRow
          key={nodeKey}
          node={node}
          depth={depth}
          scope={scope}
          surface={surface}
          isPinned={isPinned}
          draggable={draggable}
          isDraggingSelf={isDraggingSelf}
          isDraggingTree={isDraggingTree}
          dropPosition={dropPosition}
          handlers={treeHandlers}
        />
      );
    }

    const expandKey = scope === 'pinned' ? `pinned:${node.id}` : node.id;
    const isExpanded = isSearching || expandedSet.has(expandKey);
    const hasChildren = Boolean(node.children?.length);

    return (
      <div
        key={nodeKey}
        className={`bookmark-folder${depth === 0 ? ' is-root' : ' is-nested'}${hasChildren ? ' has-children' : ''}${isExpanded ? ' is-expanded' : ''}${isDraggingSelf ? ' is-dragging' : ''}`}
      >
        <BookmarkFolderHeader
          node={node}
          depth={depth}
          scope={scope}
          expandKey={expandKey}
          isExpanded={isExpanded}
          hasChildren={hasChildren}
          isPinned={isPinned}
          draggable={draggable}
          isDraggingTree={isDraggingTree}
          dropPosition={dropPosition}
          isOpening={openingFolderId === node.id}
          openDisabled={openingFolderId !== undefined && openingFolderId !== node.id}
          handlers={treeHandlers}
        />

        {hasChildren && (
          <CollapsibleFolderBody isExpanded={isExpanded} instant={instantCollapse}>
            {node.children?.map(child => renderTreeNode(child, depth + 1, scope))}
          </CollapsibleFolderBody>
        )}
      </div>
    );
  };

  const deleteConfirmDescription = useMemo(() => {
    if (!deleteTarget) return '';
    if (deleteTarget.kind === 'bookmark') {
      return t('deleteBookmarkItemConfirm', { name: deleteTarget.title });
    }
    if (deleteTarget.totalBookmarkCount > 0) {
      return t('deleteBookmarkFolderWithItemsConfirm', {
        name: deleteTarget.title,
        count: deleteTarget.totalBookmarkCount,
      });
    }
    if ((deleteTarget.children?.length ?? 0) > 0) {
      return t('deleteBookmarkFolderWithSubfoldersConfirm', { name: deleteTarget.title });
    }
    return t('deleteBookmarkFolderEmptyConfirm', { name: deleteTarget.title });
  }, [deleteTarget, t]);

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
      <div className="bookmark-header-buttons">
        {surface === 'sidepanel' ? (
          <Tooltip title={t('newBookmarkFolder')}>
            <Button
              icon={<FolderAddOutlined />}
              aria-label={t('newBookmarkFolder')}
              disabled={!writableFolders.length}
              onClick={() => openCreateFolderModal()}
            />
          </Tooltip>
        ) : (
          <Button
            icon={<FolderAddOutlined />}
            disabled={!writableFolders.length}
            onClick={() => openCreateFolderModal()}
          >
            {t('newBookmarkFolder')}
          </Button>
        )}
        <Button onClick={toggleAllFolders} disabled={!allFolderKeys.length}>
          {allFoldersExpanded ? t('collapseAll') : t('expandAll')}
        </Button>
      </div>
    </>
  );

  const hasVisibleContent = visiblePinnedNodes.length > 0 || visibleTree.length > 0;
  const isInitialLoading = loading && !tree.length;

  useEffect(() => {
    if (loading || !pinnedLoaded) return;
    const timer = window.setTimeout(() => {
      writeBookmarksSnapshot({
        tree,
        writableFolders,
        pinnedIds,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [loading, pinnedIds, pinnedLoaded, tree, writableFolders]);

  useEffect(() => {
    if (!initializedRef.current) return;
    schedulePopupSceneCacheUpdate(prev => ({
      ...prev,
      bookmarks: {
        ...prev.bookmarks,
        expandedIds,
        query,
      },
    }));
  }, [expandedIds, query]);

  useLayoutEffect(() => {
    if (isInitialLoading || scrollRestoredRef.current || !listRef.current) return;
    scrollRestoredRef.current = true;
    if (initialScene?.scrollTop) {
      listRef.current.scrollTop = initialScene.scrollTop;
    }
  }, [initialScene, isInitialLoading]);

  return (
    <section className={`popup-screen bookmarks-overview${dragSource ? ' is-dragging-tree' : ''}`}>
      <PageHeader
        title={t('bookmarksPageTitle')}
        subtitle={isInitialLoading
          ? <PopupSubtitleSkeleton />
          : t('bookmarksSummary', { folders: summary.folders, bookmarks: summary.bookmarks })}
        actions={actions}
      />

      <div
        ref={listRef}
        className="bookmarks-overview-list screen-scroll"
        aria-busy={loading}
        onScroll={event => {
          if (!scrollRestoredRef.current) return;
          const nextScrollTop = event.currentTarget.scrollTop;
          schedulePopupSceneCacheUpdate(prev => ({
            ...prev,
            bookmarks: {
              ...prev.bookmarks,
              scrollTop: nextScrollTop,
            },
          }));
        }}
        onDragLeave={event => {
          if (event.currentTarget === event.target) {
            updateDropIndicator(null);
          }
        }}
      >
        {isInitialLoading && <BookmarksSkeleton />}

        {!hasVisibleContent && !loading && (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={isSearching ? t('noMatchingBookmarks') : t('noBookmarks')}
          />
        )}

        {visiblePinnedNodes.length > 0 && (
          <section className="bookmarks-section is-pinned" aria-label={t('pinnedBookmarksSection')}>
            <header className="bookmarks-section-header">
              <PushpinFilled className="bookmarks-section-icon is-pinned" aria-hidden="true" />
              <h2 className="bookmarks-section-title">{t('pinnedBookmarksSection')}</h2>
              <span className="bookmarks-section-count">{visiblePinnedNodes.length}</span>
            </header>
            <div className="bookmarks-section-list">
              {visiblePinnedNodes.map(node => renderTreeNode(node, 0, 'pinned'))}
            </div>
          </section>
        )}

        {visibleTree.length > 0 && (
          <section className="bookmarks-section is-all" aria-label={t('allBookmarksSection')}>
            <header className="bookmarks-section-header">
              <FolderOutlined className="bookmarks-section-icon" aria-hidden="true" />
              <h2 className="bookmarks-section-title">{t('allBookmarksSection')}</h2>
            </header>
            <div className="bookmarks-section-list">
              {visibleTree.map(node => renderTreeNode(node, 0, 'main'))}
            </div>
          </section>
        )}
      </div>

      <ConfigProvider theme={isDarkMode ? DARK_BOOKMARK_MODAL_THEME : undefined}>
        <Modal
          rootClassName="bookmark-modal"
          open={createModalOpen}
          centered
          width={380}
          title={t('createBookmarkFolderTitle')}
          okText={t('createBookmarkFolderConfirm')}
          cancelText={t('cancel')}
          confirmLoading={creatingFolder}
          closable={!creatingFolder}
          maskClosable={!creatingFolder}
          keyboard={!creatingFolder}
          onOk={() => { void handleCreateFolder(); }}
          onCancel={closeCreateFolderModal}
          afterOpenChange={open => {
            if (open) {
              window.setTimeout(() => folderNameInputRef.current?.focus(), 30);
            }
          }}
        >
          <Form form={createForm} layout="vertical" className="bookmark-create-folder-form">
            <Form.Item
              name="parentId"
              label={t('bookmarkParentFolderLabel')}
              rules={[{ required: true, message: t('bookmarkParentFolderRequired') }]}
            >
              <TreeSelect
                showSearch
                treeDefaultExpandAll
                treeNodeFilterProp="label"
                treeData={folderTreeOptions}
                placeholder={t('bookmarkFolderPlaceholder')}
              />
            </Form.Item>
            <Form.Item
              name="title"
              label={t('bookmarkFolderNameLabel')}
              rules={[{ required: true, whitespace: true, message: t('bookmarkFolderNameRequired') }]}
            >
              <Input
                ref={folderNameInputRef}
                maxLength={80}
                allowClear
                placeholder={t('bookmarkFolderNamePlaceholder')}
                onPressEnter={event => {
                  event.preventDefault();
                  void handleCreateFolder();
                }}
              />
            </Form.Item>
          </Form>
        </Modal>

        <Modal
          rootClassName="bookmark-modal bookmark-delete-confirm-modal"
          open={Boolean(deleteTarget)}
          centered
          width={368}
          title={(
            <span className="bookmark-confirm-title">
              <ExclamationCircleFilled className="bookmark-confirm-warning-icon" />
              <span>
                {t(deleteTarget?.kind === 'folder'
                  ? 'deleteBookmarkFolderConfirmTitle'
                  : 'deleteBookmarkItemConfirmTitle')}
              </span>
            </span>
          )}
          okText={t('delete')}
          cancelText={t('cancel')}
          okButtonProps={{ danger: true, loading: deleting }}
          cancelButtonProps={{ disabled: deleting }}
          closable={!deleting}
          maskClosable={!deleting}
          keyboard={!deleting}
          onOk={() => { void handleConfirmDelete(); }}
          onCancel={closeDeleteModal}
        >
          <p className="bookmark-confirm-description">{deleteConfirmDescription}</p>
        </Modal>
      </ConfigProvider>
    </section>
  );
};

export default Bookmarks;
