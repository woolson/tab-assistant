import React, { useEffect, useMemo, useState } from 'react';
import { Button, Drawer, Empty, Input, Tree } from 'antd';
import type { DataNode } from 'antd/es/tree';
import { FolderOutlined, SearchOutlined } from '@ant-design/icons';
import {
  filterBookmarkFolderTree,
  indexBookmarkFolders,
  type BookmarkFolderNode,
} from '@/common/bookmarks';
import { useI18n } from '@/common/i18n';

interface BookmarkImportDrawerProps {
  open: boolean;
  saving?: boolean;
  folders: BookmarkFolderNode[];
  existingFolderIds: ReadonlySet<string>;
  onCancel: () => void;
  onImport: (selectedFolders: BookmarkFolderNode[]) => Promise<void> | void;
}

function collectAllFolderIds(nodes: BookmarkFolderNode[]): string[] {
  const ids: string[] = [];
  const visit = (items: BookmarkFolderNode[]) => {
    for (const item of items) {
      ids.push(item.id);
      if (item.children.length) visit(item.children);
    }
  };
  visit(nodes);
  return ids;
}

const BookmarkImportDrawer: React.FC<BookmarkImportDrawerProps> = ({
  open,
  saving = false,
  folders,
  existingFolderIds,
  onCancel,
  onImport,
}) => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [expandedKeys, setExpandedKeys] = useState<React.Key[]>([]);

  const folderMap = useMemo(() => indexBookmarkFolders(folders), [folders]);
  const visibleFolders = useMemo(
    () => filterBookmarkFolderTree(folders, query),
    [folders, query],
  );

  useEffect(() => {
    if (!open) {
      setQuery('');
      setCheckedIds([]);
      return;
    }
    setExpandedKeys(collectAllFolderIds(folders));
  }, [open, folders]);

  useEffect(() => {
    if (!open || !query.trim()) return;
    setExpandedKeys(collectAllFolderIds(visibleFolders));
  }, [open, query, visibleFolders]);

  const toggleFolderId = (id: string) => {
    if (existingFolderIds.has(id)) return;
    setCheckedIds(prev => (
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    ));
  };

  const treeData = useMemo((): DataNode[] => {
    const toTreeNode = (folder: BookmarkFolderNode): DataNode => {
      const alreadyAdded = existingFolderIds.has(folder.id);
      return {
        key: folder.id,
        disableCheckbox: alreadyAdded,
        selectable: !alreadyAdded,
        title: (
          <div className={`bookmark-import-node${alreadyAdded ? ' is-imported' : ''}`}>
            <FolderOutlined className="bookmark-import-node-icon" />
            <span className="bookmark-import-node-title" title={folder.path}>
              {folder.title}
            </span>
            {alreadyAdded && (
              <span className="bookmark-import-node-badge">
                {t('bookmarkImportAlreadyAdded')}
              </span>
            )}
            <span
              className="bookmark-import-node-count"
              title={t('bookmarkFolderBookmarkCount', { count: folder.totalBookmarkCount })}
            >
              {folder.totalBookmarkCount}
            </span>
          </div>
        ),
        children: folder.children.map(toTreeNode),
      };
    };

    return visibleFolders.map(toTreeNode);
  }, [existingFolderIds, t, visibleFolders]);

  const selectedFolders = useMemo(() => {
    const orderedIds = collectAllFolderIds(folders);
    const checkedSet = new Set(checkedIds);
    return orderedIds
      .filter(id => checkedSet.has(id) && !existingFolderIds.has(id))
      .map(id => folderMap.get(id))
      .filter((node): node is BookmarkFolderNode => Boolean(node));
  }, [checkedIds, existingFolderIds, folderMap, folders]);

  const handleConfirm = async () => {
    if (!selectedFolders.length || saving) return;
    await onImport(selectedFolders);
  };

  return (
    <Drawer
      rootClassName="rule-editor-drawer bookmark-import-drawer"
      width="min(440px, 100%)"
      open={open}
      onClose={onCancel}
      closable={!saving}
      maskClosable={!saving}
      keyboard={!saving}
      title={(
        <div className="drawer-heading">
          <strong>{t('bookmarkImportTitle')}</strong>
          <span>{t('bookmarkImportDescription')}</span>
        </div>
      )}
      footer={(
        <div className="bookmark-import-footer">
          <span className="bookmark-import-selected-count">
            {t('bookmarkImportSelectedCount', { count: selectedFolders.length })}
          </span>
          <div className="drawer-footer-actions">
            <Button onClick={onCancel} disabled={saving}>{t('cancel')}</Button>
            <Button
              type="primary"
              loading={saving}
              disabled={!selectedFolders.length}
              onClick={() => { void handleConfirm(); }}
            >
              {t('bookmarkImportConfirm')}
            </Button>
          </div>
        </div>
      )}
    >
      <div className="bookmark-import-body">
        <Input
          className="bookmark-import-search"
          prefix={<SearchOutlined />}
          placeholder={t('bookmarkImportSearchPlaceholder')}
          value={query}
          onChange={event => setQuery(event.target.value)}
          allowClear
        />

        <div className="bookmark-import-tree-wrap screen-scroll">
          {treeData.length > 0 ? (
            <Tree
              checkable
              checkStrictly
              blockNode
              selectedKeys={[]}
              expandedKeys={expandedKeys}
              onExpand={keys => setExpandedKeys(keys)}
              checkedKeys={{ checked: checkedIds, halfChecked: [] }}
              onCheck={checked => {
                const next = Array.isArray(checked)
                  ? checked
                  : checked.checked;
                setCheckedIds(
                  next
                    .map(String)
                    .filter(id => !existingFolderIds.has(id)),
                );
              }}
              onSelect={(_, info) => {
                toggleFolderId(String(info.node.key));
              }}
              treeData={treeData}
            />
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={query.trim() ? t('noMatchingBookmarks') : t('bookmarkImportEmpty')}
            />
          )}
        </div>
      </div>
    </Drawer>
  );
};

export default BookmarkImportDrawer;
