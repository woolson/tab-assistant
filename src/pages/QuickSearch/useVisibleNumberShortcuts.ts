import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';
import { quickSearchVisibleNumberIndices, type QuickSearchItem } from '../../common/quickSearch';

export function useVisibleNumberShortcuts(viewport: RefObject<HTMLDivElement>, list: RefObject<HTMLDivElement>, results: QuickSearchItem[], loading: boolean, active: number) {
  const [indices, setIndices] = useState<number[]>([]);
  const refresh = useCallback(() => {
    const container = viewport.current, rows = list.current;
    let next: number[] = [];
    if (container && rows && !rows.hidden) {
      const top = container.getBoundingClientRect().top + container.clientTop;
      const icons = Array.from(rows.querySelectorAll<HTMLElement>('[role="option"] .quick-search-result-icon'));
      next = quickSearchVisibleNumberIndices(icons.map(icon => icon.getBoundingClientRect()), top, top + container.clientHeight);
    }
    setIndices(previous => previous.length === next.length && previous.every((value, index) => value === next[index]) ? previous : next);
    return next;
  }, [viewport, list]);

  // This runs after keyboard selection has aligned the scroll position.
  useLayoutEffect(() => { refresh(); }, [results, loading, active, refresh]);
  useLayoutEffect(() => {
    const container = viewport.current, rows = list.current;
    if (!container || !rows) return;
    container.addEventListener('scroll', refresh, { passive: true });
    const observer = new ResizeObserver(refresh);
    observer.observe(container);
    observer.observe(rows);
    return () => {
      container.removeEventListener('scroll', refresh);
      observer.disconnect();
    };
  }, [viewport, list, refresh]);

  return { indices, refresh };
}
