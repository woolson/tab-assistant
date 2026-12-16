import type React from 'react';

export const GROUP_NONE_ID = -1;

export interface SyncableGroupRow {
  key: string;
  groupId?: number;
  collapsed?: boolean;
}

export interface SyncableTabChild {
  tabId?: number;
  active?: boolean;
}

export interface SyncableTabGroupRow<Child extends SyncableTabChild = SyncableTabChild> extends SyncableGroupRow {
  children?: Child[];
}

export interface ResolveInitialExpandedRowKeysOptions {
  snapshotRows?: readonly SyncableGroupRow[];
  snapshotWindowId?: number;
  sceneExpandedRowKeys?: readonly string[];
  sceneWindowId?: number;
}

export interface ResolveSyncedExpandedRowKeysOptions {
  rows: readonly SyncableGroupRow[];
  previousExpandedKeys: readonly React.Key[];
  previousRowKeys?: ReadonlySet<string>;
  initialized: boolean;
  windowChanged: boolean;
  liveTabGroups: boolean;
  pendingGroupCollapse?: ReadonlyMap<number, boolean>;
}

const isRealTabGroup = (groupId?: number): groupId is number => (
  typeof groupId === 'number' && groupId !== GROUP_NONE_ID
);

export function areExpandedRowKeysEqual(
  previousKeys: readonly React.Key[],
  nextKeys: readonly string[],
): boolean {
  if (previousKeys.length !== nextKeys.length) return false;
  for (let index = 0; index < nextKeys.length; index += 1) {
    if (String(previousKeys[index]) !== nextKeys[index]) return false;
  }
  return true;
}

export function resolveInitialExpandedRowKeys({
  snapshotRows,
  snapshotWindowId,
  sceneExpandedRowKeys,
  sceneWindowId,
}: ResolveInitialExpandedRowKeysOptions): string[] {
  if (!snapshotRows?.length) {
    return sceneExpandedRowKeys ? [...sceneExpandedRowKeys] : [];
  }

  const sameWindowScene = Boolean(
    sceneExpandedRowKeys
    && (
      sceneWindowId === undefined
      || snapshotWindowId === undefined
      || sceneWindowId === snapshotWindowId
    ),
  );
  const sceneKeySet = sameWindowScene ? new Set(sceneExpandedRowKeys) : undefined;

  return snapshotRows
    .filter(row => {
      if (isRealTabGroup(row.groupId)) {
        return !row.collapsed;
      }
      if (sceneKeySet) {
        return sceneKeySet.has(row.key);
      }
      return !row.collapsed;
    })
    .map(row => row.key);
}

export function resolveSyncedExpandedRowKeys({
  rows,
  previousExpandedKeys,
  previousRowKeys,
  initialized,
  windowChanged,
  liveTabGroups,
  pendingGroupCollapse,
}: ResolveSyncedExpandedRowKeysOptions): string[] {
  if (!initialized || windowChanged) {
    return rows.filter(row => !row.collapsed).map(row => row.key);
  }

  const previousExpandedSet = new Set(previousExpandedKeys.map(String));

  if (!liveTabGroups) {
    return rows
      .filter(row => {
        if (previousRowKeys && !previousRowKeys.has(row.key)) {
          return !row.collapsed;
        }
        return previousExpandedSet.has(row.key);
      })
      .map(row => row.key);
  }

  return rows
    .filter(row => {
      if (isRealTabGroup(row.groupId)) {
        const pendingCollapsed = pendingGroupCollapse?.get(row.groupId);
        return pendingCollapsed !== undefined ? !pendingCollapsed : !row.collapsed;
      }
      if (previousRowKeys && !previousRowKeys.has(row.key)) {
        return !row.collapsed;
      }
      return previousExpandedSet.has(row.key);
    })
    .map(row => row.key);
}

export function shouldReloadOnTabActivation(
  wasActive: boolean,
  isActive: boolean,
  previousRefreshTick = 0,
  nextRefreshTick = 0,
): boolean {
  if (!isActive) return false;
  if (!wasActive) return true;
  return previousRefreshTick !== nextRefreshTick;
}

export function markActiveTabInRows<
  Child extends SyncableTabChild,
  Row extends SyncableTabGroupRow<Child>,
>(rows: Row[], activeTabId: number): Row[] {
  let changed = false;
  const nextRows = rows.map(group => {
    if (!group.children?.length) return group;
    let groupChanged = false;
    const nextChildren = group.children.map(tab => {
      const nextActive = tab.tabId === activeTabId;
      if (Boolean(tab.active) === nextActive) return tab;
      groupChanged = true;
      return {
        ...tab,
        active: nextActive,
      };
    });
    if (!groupChanged) return group;
    changed = true;
    return {
      ...group,
      children: nextChildren,
    };
  });

  return changed ? nextRows : rows;
}
