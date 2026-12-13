import assert from 'node:assert/strict';
import test from 'node:test';
import {
  activateTabPane,
  cacheExitedTabPane,
  createTabTransitionState,
  removeExitedTabPane,
  resolveOrderedTabEnterDirection,
  resolveRenderedTabPanes,
  TAB_FADE_DURATION_MS,
} from './tabTransition';

type PageKey = 'tabOverview' | 'bookmarks' | 'rules' | 'setting' | 'about';

test('initial tab starts in active state with title enter animation enabled', () => {
  assert.equal(TAB_FADE_DURATION_MS, 300);
  const initial = createTabTransitionState<PageKey>('tabOverview');

  assert.deepEqual(resolveRenderedTabPanes(initial, 'tabOverview'), [
    { key: 'tabOverview', status: 'active', animateTitle: true },
  ]);
  assert.equal(activateTabPane(initial, 'tabOverview'), initial);
});

test('switching tabs fades previous pane out then keeps it cached alive for instant re-entry', () => {
  const initial = createTabTransitionState<PageKey>('tabOverview');

  assert.deepEqual(resolveRenderedTabPanes(initial, 'bookmarks'), [
    { key: 'tabOverview', status: 'exiting', animateTitle: false },
    { key: 'bookmarks', status: 'entering', animateTitle: true },
  ]);

  const activated = activateTabPane(initial, 'bookmarks');
  assert.deepEqual(resolveRenderedTabPanes(activated, 'bookmarks'), [
    { key: 'tabOverview', status: 'exiting', animateTitle: false },
    { key: 'bookmarks', status: 'active', animateTitle: true },
  ]);

  const cached = cacheExitedTabPane(activated, 'tabOverview', 'bookmarks');
  assert.deepEqual(resolveRenderedTabPanes(cached, 'bookmarks'), [
    { key: 'tabOverview', status: 'cached', animateTitle: false },
    { key: 'bookmarks', status: 'active', animateTitle: true },
  ]);

  // Returning to a cached tab keeps its mounted instance and plays enter + title animation smoothly.
  assert.deepEqual(resolveRenderedTabPanes(cached, 'tabOverview'), [
    { key: 'tabOverview', status: 'entering', animateTitle: true },
    { key: 'bookmarks', status: 'exiting', animateTitle: false },
  ]);
});

test('reversing back to an exiting tab restores active status and replays title enter animation', () => {
  const initial = createTabTransitionState<PageKey>('tabOverview');
  const midSwitch = activateTabPane(initial, 'bookmarks');

  assert.deepEqual(resolveRenderedTabPanes(midSwitch, 'tabOverview'), [
    { key: 'tabOverview', status: 'active', animateTitle: true },
    { key: 'bookmarks', status: 'exiting', animateTitle: false },
  ]);

  // Late transitionend for the now-active tab must not cache or unmount it.
  assert.equal(cacheExitedTabPane(midSwitch, 'tabOverview', 'tabOverview'), midSwitch);
  assert.equal(removeExitedTabPane(midSwitch, 'tabOverview', 'tabOverview'), midSwitch);
});

test('reduced motion skips animations while keeping visited panes cached', () => {
  const initial = createTabTransitionState<PageKey>('tabOverview');
  const midSwitch = activateTabPane(initial, 'bookmarks');

  assert.deepEqual(resolveRenderedTabPanes(midSwitch, 'rules', true), [
    { key: 'tabOverview', status: 'cached', animateTitle: false },
    { key: 'bookmarks', status: 'cached', animateTitle: false },
    { key: 'rules', status: 'active', animateTitle: false },
  ]);

  const reducedState = activateTabPane(midSwitch, 'rules', true);
  assert.deepEqual(reducedState, {
    currentKey: 'rules',
    hasTransitioned: false,
    mountedKeys: ['tabOverview', 'bookmarks', 'rules'],
    enteredKeys: ['rules'],
  });
});

test('pre-mounted tabs start cached except initial active tab and animate cleanly when switched', () => {
  const allTabs: PageKey[] = ['tabOverview', 'bookmarks', 'rules'];
  const initial = createTabTransitionState<PageKey>('tabOverview', allTabs);

  assert.equal(initial.hasTransitioned, false);
  assert.deepEqual(resolveRenderedTabPanes(initial, 'tabOverview'), [
    { key: 'tabOverview', status: 'active', animateTitle: true },
    { key: 'bookmarks', status: 'cached', animateTitle: false },
    { key: 'rules', status: 'cached', animateTitle: false },
  ]);

  assert.deepEqual(resolveRenderedTabPanes(initial, 'rules'), [
    { key: 'tabOverview', status: 'exiting', animateTitle: false },
    { key: 'bookmarks', status: 'cached', animateTitle: false },
    { key: 'rules', status: 'entering', animateTitle: true },
  ]);

  const activated = activateTabPane(initial, 'rules');
  assert.equal(activated.hasTransitioned, true);
  assert.deepEqual(resolveRenderedTabPanes(activated, 'rules'), [
    { key: 'tabOverview', status: 'exiting', animateTitle: false },
    { key: 'bookmarks', status: 'cached', animateTitle: false },
    { key: 'rules', status: 'active', animateTitle: true },
  ]);
});

test('resolveOrderedTabEnterDirection enters from right when moving forward and from left when moving back', () => {
  const order: PageKey[] = ['tabOverview', 'bookmarks', 'rules', 'setting', 'about'];

  assert.equal(resolveOrderedTabEnterDirection(order, 'tabOverview', 'bookmarks'), 'from-right');
  assert.equal(resolveOrderedTabEnterDirection(order, 'bookmarks', 'about'), 'from-right');
  assert.equal(resolveOrderedTabEnterDirection(order, 'about', 'rules'), 'from-left');
  assert.equal(resolveOrderedTabEnterDirection(order, 'bookmarks', 'tabOverview'), 'from-left');
});
