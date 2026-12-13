export const TAB_FADE_DURATION_MS = 300;
export const TAB_FADE_CLEANUP_BUFFER_MS = 40;

export type TabPaneStatus = 'entering' | 'active' | 'exiting' | 'cached';
export type TabEnterDirection = 'from-right' | 'from-left';

export function resolveOrderedTabEnterDirection<Key extends string>(
  order: readonly Key[],
  previousKey: Key,
  nextKey: Key,
): TabEnterDirection {
  return order.indexOf(nextKey) >= order.indexOf(previousKey) ? 'from-right' : 'from-left';
}

export interface TabTransitionState<Key extends string> {
  currentKey: Key;
  hasTransitioned: boolean;
  mountedKeys: Key[];
  enteredKeys: Key[];
}

export interface RenderedTabPane<Key extends string> {
  key: Key;
  status: TabPaneStatus;
  animateTitle: boolean;
}

export function createTabTransitionState<Key extends string>(
  initialKey: Key,
  initialMountedKeys?: readonly Key[],
): TabTransitionState<Key> {
  const mountedKeys = initialMountedKeys?.length
    ? (initialMountedKeys.includes(initialKey)
      ? [...initialMountedKeys]
      : [...initialMountedKeys, initialKey])
    : [initialKey];

  return {
    currentKey: initialKey,
    hasTransitioned: false,
    mountedKeys,
    enteredKeys: [initialKey],
  };
}

export function resolveRenderedTabPanes<Key extends string>(
  state: TabTransitionState<Key>,
  activeKey: Key,
  reducedMotion = false,
): RenderedTabPane<Key>[] {
  const keys = state.mountedKeys.includes(activeKey)
    ? state.mountedKeys
    : [...state.mountedKeys, activeKey];

  if (reducedMotion) {
    return keys.map(key => ({
      key,
      status: key === activeKey ? 'active' : 'cached',
      animateTitle: false,
    }));
  }

  return keys.map(key => {
    if (key !== activeKey) {
      return {
        key,
        status: state.enteredKeys.includes(key) ? 'exiting' : 'cached',
        animateTitle: false,
      };
    }
    return {
      key,
      status: state.enteredKeys.includes(key) ? 'active' : 'entering',
      animateTitle: true,
    };
  });
}

export function activateTabPane<Key extends string>(
  state: TabTransitionState<Key>,
  activeKey: Key,
  reducedMotion = false,
): TabTransitionState<Key> {
  const hasMounted = state.mountedKeys.includes(activeKey);

  if (reducedMotion) {
    if (
      state.currentKey === activeKey
      && !state.hasTransitioned
      && hasMounted
      && state.enteredKeys.length === 1
      && state.enteredKeys[0] === activeKey
    ) {
      return state;
    }
    return {
      currentKey: activeKey,
      hasTransitioned: false,
      mountedKeys: hasMounted ? state.mountedKeys : [...state.mountedKeys, activeKey],
      enteredKeys: [activeKey],
    };
  }

  const hasTransitioned = state.hasTransitioned || state.currentKey !== activeKey;
  const hasEntered = state.enteredKeys.includes(activeKey);
  if (
    state.currentKey === activeKey
    && state.hasTransitioned === hasTransitioned
    && hasMounted
    && hasEntered
  ) {
    return state;
  }

  return {
    currentKey: activeKey,
    hasTransitioned,
    mountedKeys: hasMounted ? state.mountedKeys : [...state.mountedKeys, activeKey],
    enteredKeys: hasEntered ? state.enteredKeys : [...state.enteredKeys, activeKey],
  };
}

export function cacheExitedTabPane<Key extends string>(
  state: TabTransitionState<Key>,
  exitedKey: Key,
  activeKey: Key,
): TabTransitionState<Key> {
  if (exitedKey === activeKey || !state.enteredKeys.includes(exitedKey)) {
    return state;
  }

  return {
    ...state,
    enteredKeys: state.enteredKeys.filter(key => key !== exitedKey),
  };
}

export function removeExitedTabPane<Key extends string>(
  state: TabTransitionState<Key>,
  exitedKey: Key,
  activeKey: Key,
): TabTransitionState<Key> {
  if (exitedKey === activeKey) {
    return state;
  }
  if (!state.mountedKeys.includes(exitedKey) && !state.enteredKeys.includes(exitedKey)) {
    return state;
  }

  return {
    ...state,
    mountedKeys: state.mountedKeys.filter(key => key !== exitedKey),
    enteredKeys: state.enteredKeys.filter(key => key !== exitedKey),
  };
}
