import assert from 'node:assert/strict';
import test from 'node:test';
import {
  areExpandedRowKeysEqual,
  GROUP_NONE_ID,
  markActiveTabInRows,
  resolveInitialExpandedRowKeys,
  resolveSyncedExpandedRowKeys,
  shouldReloadOnTabActivation,
} from './tabOverviewSync';

test('shouldReloadOnTabActivation triggers reload when re-entering tabOverview or clicking active tab', () => {
  // Initial mount while already active: handled by initial rAF load, no duplicate activation reload
  assert.equal(shouldReloadOnTabActivation(true, true, 0, 0), false);
  // Switching away from tabOverview
  assert.equal(shouldReloadOnTabActivation(true, false, 0, 0), false);
  // Re-entering tabOverview from another tab must always reload and sync current tabs
  assert.equal(shouldReloadOnTabActivation(false, true, 0, 0), true);
  // Clicking the nav item again while already on tabOverview triggers a refresh
  assert.equal(shouldReloadOnTabActivation(true, true, 0, 1), true);
});

test('resolveSyncedExpandedRowKeys syncs real Chrome tabGroups collapsed state and expands newly created groups', () => {
  const rows = [
    { key: 'group-101', groupId: 101, collapsed: true },
    { key: 'group-102', groupId: 102, collapsed: false },
    { key: 'group-203', groupId: 203, collapsed: false },
    { key: 'group--1', groupId: GROUP_NONE_ID },
  ];

  // Previously group-101 was expanded in stale cache, group-203 is newly created, and ungrouped was collapsed by user
  const synced = resolveSyncedExpandedRowKeys({
    rows,
    previousExpandedKeys: ['group-101'],
    previousRowKeys: new Set(['group-101', 'group-102', 'group--1']),
    initialized: true,
    windowChanged: false,
    liveTabGroups: true,
  });

  // group-101 collapsed in browser -> collapsed; group-102 & new group-203 expanded in browser -> expanded;
  // group--1 user preference (collapsed) preserved
  assert.deepEqual(synced, ['group-102', 'group-203']);
});

test('resolveSyncedExpandedRowKeys expands newly appearing ungrouped row and respects pending group toggle', () => {
  const rows = [
    { key: 'group-101', groupId: 101, collapsed: false },
    { key: 'group--1', groupId: GROUP_NONE_ID },
  ];

  const pending = new Map<number, boolean>([[101, true]]);
  const synced = resolveSyncedExpandedRowKeys({
    rows,
    previousExpandedKeys: ['group-101'],
    previousRowKeys: new Set(['group-101']),
    initialized: true,
    windowChanged: false,
    liveTabGroups: true,
    pendingGroupCollapse: pending,
  });

  // group-101 has pending collapse=true so stays collapsed; newly appeared ungrouped row defaults to expanded
  assert.deepEqual(synced, ['group--1']);
});

test('resolveInitialExpandedRowKeys uses snapshot collapsed state for real groups and scene preference for ungrouped', () => {
  const snapshotRows = [
    { key: 'group-10', groupId: 10, collapsed: false },
    { key: 'group-11', groupId: 11, collapsed: true },
    { key: 'group--1', groupId: GROUP_NONE_ID },
  ];

  assert.deepEqual(
    resolveInitialExpandedRowKeys({
      snapshotRows,
      snapshotWindowId: 1,
      sceneExpandedRowKeys: ['group-11'],
      sceneWindowId: 1,
    }),
    ['group-10'],
  );

  // Different window ignores stale scene ungrouped collapse state
  assert.deepEqual(
    resolveInitialExpandedRowKeys({
      snapshotRows,
      snapshotWindowId: 2,
      sceneExpandedRowKeys: [],
      sceneWindowId: 1,
    }),
    ['group-10', 'group--1'],
  );
});

test('markActiveTabInRows updates active flag across groups and preserves identity when unchanged', () => {
  const rows = [
    {
      key: 'group-1',
      children: [
        { tabId: 1, active: true },
        { tabId: 2, active: false },
      ],
    },
    {
      key: 'group-2',
      children: [
        { tabId: 3, active: false },
      ],
    },
  ];

  assert.equal(markActiveTabInRows(rows, 1), rows);

  const updated = markActiveTabInRows(rows, 3);
  assert.notEqual(updated, rows);
  assert.equal(updated[0].children?.[0].active, false);
  assert.equal(updated[0].children?.[1].active, false);
  assert.equal(updated[1].children?.[0].active, true);
  assert.equal(areExpandedRowKeysEqual(['group-1', 'group-2'], ['group-1', 'group-2']), true);
});
