import React, { useEffect, useState } from 'react';
import { Button, Progress, Switch } from 'antd';
import { useI18n } from '@/common/i18n';
import { emptySemanticStatus, requestSemantic, SEMANTIC_CONTROL, SEMANTIC_STATUS, type SemanticAction } from '@/common/semanticSearch';
import PageIndexSettingsSection from './PageIndexSettings';

const labels = {
  'zh-CN': {
    title: '语义搜索（本机）',
    description: '用日常语言查找标签页、收藏夹和最近一万条历史记录。首次开启需下载约 136 MB 的模型文件。搜索在本机完成，可免费使用。',
    privacy: '模型、搜索查询和索引数据均在本机处理。页面内容索引可单独开启。',
    disabled: '未开启或已暂停，已完成的模型下载和索引会保留。', loading: '正在下载或加载本地模型', indexing: '正在建立语义索引', ready: '语义搜索已就绪',
    error: '本地模型或索引暂时不可用，请重试；普通搜索仍可使用。', failed: '操作未完成，请重新加载扩展后重试。', retry: '重试', rebuild: '重新索引', clear: '清空模型与索引', coverage: '已索引',
    lastUpdated: '索引最近更新', noUpdateTime: '暂无记录',
    session: '浏览器暂时无法保存索引，已切换为本次会话的内存索引。暂停或重启后需要重新建立索引。', disabledSession: '已暂停，会话索引已释放；下次开启时重新建立索引，已缓存的模型文件保留。', diagnostics: '索引诊断',
    reasons: {
      permission: '后台运行权限尚未生效，请先在扩展管理页重新加载标签助理。',
      host: '无法连接后台运行组件，请重新加载扩展后重试。',
      worker: '本地搜索组件未能启动，请重新加载扩展后重试。',
      version: '界面与后台搜索组件版本不一致，请在扩展管理页重新加载标签助理，再关闭并重新打开此界面。',
      download: '模型文件下载失败，请检查是否可以访问 Hugging Face 后重试。',
      model: '模型初始化失败，请重试；仍失败时可清空模型与索引后重新下载。',
      storage: '本机索引暂时无法读写，请重试。',
      source: '标签页、收藏或历史记录读取失败，请重新加载扩展后重试。',
      inference: '本地计算失败，请重试；仍失败时可重新索引。',
    },
  },
  'en-US': {
    title: 'Semantic search (on device)',
    description: 'Use everyday language to find tabs, bookmarks, and your latest 10,000 history entries. The first setup downloads about 136 MB of model files. Searches run on this device at no extra cost.',
    privacy: 'The model, search queries, and index are processed on this device. Page content indexing can be enabled separately.',
    disabled: 'Off or paused. Completed model files and the index are retained.', loading: 'Downloading or loading the local model', indexing: 'Building the semantic index', ready: 'Semantic search is ready',
    error: 'The local model or index is unavailable. Retry; ordinary search remains available.', failed: 'The action could not be completed. Reload the extension and retry.', retry: 'Retry', rebuild: 'Rebuild index', clear: 'Clear model and index', coverage: 'Indexed',
    lastUpdated: 'Last index update', noUpdateTime: 'No recorded time',
    session: 'The browser cannot currently save the index. An in-memory session index is used and rebuilt after pausing or restart.', disabledSession: 'Paused. The session index was released and will be rebuilt on enable; cached model files are retained.', diagnostics: 'Index diagnostics',
    reasons: {
      permission: 'The background permission is not active. Reload TabAssistant in the extension manager.',
      host: 'The background component could not be reached. Reload the extension and retry.',
      worker: 'The local search component could not start. Reload the extension and retry.',
      version: 'The interface and search components use different versions. Reload TabAssistant in the extension manager, then close and reopen this interface.',
      download: 'Model download failed. Check access to Hugging Face and retry.',
      model: 'Model initialization failed. Retry, or clear the model and index to download again.',
      storage: 'The local index cannot currently be read or written. Retry.',
      source: 'Tabs, bookmarks or history could not be read. Reload the extension and retry.',
      inference: 'Local computation failed. Retry, or rebuild the index if the problem persists.',
    },
  },
};

export default function SemanticSearchSettings({
  active = true,
  highlighted,
  pageIndexHighlighted,
}: {
  active?: boolean;
  highlighted?: boolean;
  pageIndexHighlighted?: boolean;
}) {
  const { language } = useI18n();
  const t = labels[language];
  const [status, setStatus] = useState(emptySemanticStatus());
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const isProgressing = status.phase === 'loading' || status.phase === 'indexing';
  useEffect(() => {
    if (!active || busy) return;
    let current = true, pending = false;
    const load = async () => {
      if (pending || (typeof document !== 'undefined' && document.hidden)) return;
      pending = true;
      try {
        const result = await requestSemantic(SEMANTIC_STATUS);
        if (current) { if (result.ok && result.status) setStatus(result.status); setLoaded(true); }
      } finally {
        pending = false;
      }
    };
    void load();
    if (!isProgressing) {
      return () => { current = false; };
    }
    const timer = setInterval(() => void load(), 1000);
    return () => { current = false; clearInterval(timer); };
  }, [active, busy, isProgressing]);
  const control = async (action: SemanticAction) => {
    setBusy(true); setError(false);
    const result = await requestSemantic(SEMANTIC_CONTROL, { action });
    if (result.ok && result.status) setStatus(result.status); else setError(true);
    setBusy(false);
  };
  const percent = status.phase === 'loading' ? status.downloadTotal ? status.downloaded / status.downloadTotal * 100 : 0 : status.total ? status.indexed / status.total * 100 : 0;
  const lastUpdated = status.lastUpdatedAt === undefined ? undefined : new Date(status.lastUpdatedAt);
  return <section
    className={`semantic-search-setting${highlighted ? ' is-guide-target' : ''}`}
    aria-busy={!loaded || busy}
    aria-labelledby="semantic-search-setting-title"
    tabIndex={highlighted ? -1 : undefined}
  >
    <div className="semantic-search-setting-header"><strong id="semantic-search-setting-title">{t.title}</strong><Switch aria-label={t.title} checked={status.enabled} loading={busy} disabled={!loaded} onChange={value => void control(value ? 'enable' : 'disable')} /></div>
    <p>{t.description}</p><p>{t.privacy}</p>
    <div className="semantic-search-setting-status" role="status">
      {error ? t.failed : status.phase === 'error' ? t.error : status.phase === 'disabled' && status.persistence === 'session' ? t.disabledSession : t[status.phase]}
      {status.enabled && status.phase === 'loading' && status.downloaded > 0 && <span> · {(status.downloaded / 1_000_000).toFixed(1)} MB</span>}
      {status.enabled && status.phase !== 'loading' && (status.total > 0 || status.phase === 'ready') && <span> · {t.coverage} {status.indexed.toLocaleString()} / {status.total.toLocaleString()}</span>}
    </div>
    {status.phase === 'error' && status.error && <p role="alert">{t.reasons[status.error]} <code>E-SEMANTIC-{status.error.toUpperCase()}</code></p>}
    {status.enabled && status.persistence === 'session' && <p role="status">{t.session}</p>}
    {status.storageIssue && <details><summary>{t.diagnostics}</summary><code>{status.storageIssue.operation} / {status.storageIssue.name}</code></details>}
    {status.enabled && status.phase !== 'error' && <Progress percent={Math.min(100, Math.round(percent))} size="small" status={status.phase === 'ready' ? 'success' : 'active'} />}
    <div className="semantic-search-setting-actions">
      {status.phase === 'error' && <Button onClick={() => void control('enable')} disabled={busy}>{t.retry}</Button>}
      <Button onClick={() => void control('reindex')} disabled={busy || !status.enabled || status.phase === 'loading'}>{t.rebuild}</Button>
      <Button onClick={() => void control('clear')} disabled={busy || !loaded}>{t.clear}</Button>
    </div>
    {loaded && <p>
      {t.lastUpdated}{' '}
      {lastUpdated ? <time dateTime={lastUpdated.toISOString()}>{lastUpdated.toLocaleString(language, { dateStyle: 'medium', timeStyle: 'medium' })}</time> : t.noUpdateTime}
    </p>}
    <PageIndexSettingsSection semanticEnabled={status.enabled} indexed={status.pagesIndexed || 0} highlighted={pageIndexHighlighted} />
  </section>;
}
