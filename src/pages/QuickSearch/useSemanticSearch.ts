import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { emptySemanticStatus, hybridQuickSearch, protectSearchOrder, requestSemantic, shouldUseSemanticSearch, SEMANTIC_CONFIG_KEY, SEMANTIC_QUERY, SEMANTIC_STATUS, type SemanticHit } from '../../common/semanticSearch';
import { prepareQuickSearch, searchQuickSearch, type QuickSearchFilter, type QuickSearchItem } from '../../common/quickSearch';
import { PAGE_INDEX_CONFIG_KEY, PAGE_INDEX_LABELS, type PageIndexLabelTarget } from '../../common/pageIndex';

const NO_HITS: SemanticHit[] = [];

function usePageLabels(results: QuickSearchItem[], pageRevision: number | undefined, settingsVersion: number) {
  const [response, setResponse] = useState<{ settingsVersion: number; labels: Map<string, PageIndexLabelTarget & { label: string }> }>();
  const targetsKey = useMemo(() => JSON.stringify(results.map(({ key, url, title }) => ({ key, url, title }))), [results]);

  useEffect(() => {
    if (pageRevision === undefined) { setResponse(undefined); return; }
    if (targetsKey === '[]') return;
    let current = true;
    const targets = JSON.parse(targetsKey) as PageIndexLabelTarget[];
    void requestSemantic(PAGE_INDEX_LABELS, { targets }).then(result => {
      if (!current || !result.ok) return;
      const labels = new Map<string, PageIndexLabelTarget & { label: string }>();
      targets.forEach(target => {
        const label = result.pageLabels?.[target.key];
        if (label) labels.set(target.key, { ...target, label });
      });
      setResponse({ settingsVersion, labels });
    });
    return () => { current = false; };
  }, [pageRevision, settingsVersion, targetsKey]);

  const labels = pageRevision !== undefined && response?.settingsVersion === settingsVersion ? response.labels : undefined;
  return (item: QuickSearchItem) => {
    const match = labels?.get(item.key);
    return match?.url === item.url && match.title === item.title ? match.label : undefined;
  };
}

export function useSemanticSearch(items: QuickSearchItem[], query: string, filter: QuickSearchFilter) {
  const [status, setStatus] = useState(emptySemanticStatus());
  const [response, setResponse] = useState<{ context: string; hits: SemanticHit[] }>();
  const [searching, setSearching] = useState(false);
  const [lockedVersion, render] = useState(0);
  const [pageSettingsVersion, refreshPageSettings] = useState(0);
  const context = JSON.stringify([query, filter, status.enabled, pageSettingsVersion]);
  const protection = useRef<{ context: string; items: QuickSearchItem[] }>();
  const committed = useRef<{ context: string; items: QuickSearchItem[] }>({ context, items: [] });

  useEffect(() => {
    const changed = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area === 'local' && (changes[PAGE_INDEX_CONFIG_KEY] || changes[SEMANTIC_CONFIG_KEY])) refreshPageSettings(version => version + 1);
    };
    chrome.storage.onChanged?.addListener(changed);
    return () => chrome.storage.onChanged?.removeListener(changed);
  }, []);

  useEffect(() => {
    let current = true, pending = false;
    const load = async () => {
      if (pending) return;
      pending = true;
      const result = await requestSemantic(SEMANTIC_STATUS);
      if (current && result.ok && result.status) setStatus(previous => JSON.stringify(previous) === JSON.stringify(result.status) ? previous : result.status!);
      pending = false;
    };
    void load();
    const timer = setInterval(() => void load(), 1000);
    return () => { current = false; clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!shouldUseSemanticSearch(query) || !status.enabled || !status.indexed || status.phase === 'loading' || status.phase === 'error') { setSearching(false); return; }
    let current = true;
    setSearching(true);
    const timer = setTimeout(() => {
      void requestSemantic(SEMANTIC_QUERY, { query: query.trim(), filter }).then(result => {
        if (current) { setResponse({ context, hits: result.ok ? result.hits || [] : [] }); setSearching(false); }
      });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [query, filter, context, status.enabled, status.phase, status.revision, status.indexed]);

  const hits = status.enabled && response?.context === context ? response.hits : NO_HITS;
  const prepared = useMemo(() => prepareQuickSearch(items), [items]);
  const lexical = useMemo(() => searchQuickSearch(prepared, query, filter), [prepared, query, filter]);
  const next = useMemo(() => hybridQuickSearch(items, query, filter, hits, 80, lexical), [items, query, filter, hits, lexical]);
  const results = useMemo(() => protection.current?.context === context ? protectSearchOrder(protection.current.items, next, items.filter(item => filter === 'all' || item.kind === filter)) : next, [context, next, items, filter, lockedVersion]);
  const pageLabel = usePageLabels(results, status.enabled ? status.pageRevision : undefined, pageSettingsVersion);
  useLayoutEffect(() => {
    committed.current = { context, items: results };
    if (protection.current?.context === context) protection.current.items = results;
  });
  const lock = useCallback(() => {
    const visible = committed.current;
    if (protection.current?.context === visible.context) return;
    protection.current = { context: visible.context, items: visible.items };
    render(value => value + 1);
  }, []);
  return { results, status, searching, lock, pageLabel };
}
