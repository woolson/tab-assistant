import React, { useEffect, useState } from 'react';
import { Button, Input, Switch } from 'antd';
import { useI18n } from '@/common/i18n';
import { hasPageIndexManifest, PAGE_INDEX_ALL_ORIGINS, PAGE_INDEX_CONFIG_KEY, PAGE_INDEX_CONTROL, pageIndexOrigin, pageIndexPattern, requestPageOrigins, type PageIndexIssue, type PageIndexSettings } from '@/common/pageIndex';
import { requestSemantic } from '@/common/semanticSearch';

const labels = {
  'zh-CN': {
    title: '索引页面内容',
    description: '提取已授权站点的页面标题、业务字段和短摘要，在本机处理，用于补充快捷搜索。',
    paused: '开启语义搜索后开始索引页面内容。',
    sites: '已授权站点',
    address: '页面链接或域名',
    placeholder: 'https://example.com',
    scope: '完整链接按其站点授权，子域名需单独添加。',
    add: '授权站点',
    remove: '撤销',
    empty: '暂无已授权站点',
    indexed: '已索引页面',
    invalid: '请输入有效的 HTTP 或 HTTPS 链接或域名。',
    denied: '站点访问权限未授予。',
    allDenied: '全站访问权限未授予。你仍可单独添加站点。',
    failed: '未能完成页面索引操作，请重试。',
    version: '设置界面已更新。请重新加载标签助理后继续。',
    settings: '无法读取或保存页面索引设置，请重试。',
    permission: '浏览器的网站访问权限尚未生效，请重新授权。',
    index: '站点授权已保存，页面索引启动失败。',
    capture: '站点授权已保存，页面采集启动失败。',
    reload: '重新加载扩展',
    retry: '重试启动',
    askAll: '是否授权索引所有普通网页？',
    askDetail: '授权后，打开的网页会自动建立本机索引。其他已打开的标签页会在空闲时分批处理。',
    askExisting: '是否启用全站页面索引？',
    askExistingDetail: '浏览器已授予全站访问权限。启用后，打开的普通网页会自动建立本机索引。',
    allowAll: '授权所有站点',
    allowExisting: '启用全站索引',
    onlySites: '仅授权指定站点',
    allSites: '所有普通网页',
    removeAll: '撤销全站授权',
  },
  'en-US': {
    title: 'Index page content',
    description: 'Use page titles, business fields, and short summaries from authorized sites to improve Quick Search on this device.',
    paused: 'Turn on semantic search to start indexing page content.',
    sites: 'Authorized sites',
    address: 'Page link or domain',
    placeholder: 'https://example.com',
    scope: 'Links authorize their site. Add subdomains individually.',
    add: 'Authorize site',
    remove: 'Revoke',
    empty: 'No authorized sites',
    indexed: 'Pages indexed',
    invalid: 'Enter a valid HTTP or HTTPS link or domain.',
    denied: 'Site access was not granted.',
    allDenied: 'Access to all sites was not granted. You can still add individual sites.',
    failed: 'The page indexing action could not be completed. Retry.',
    version: 'The settings interface was updated. Reload TabAssistant to continue.',
    settings: 'Page indexing settings could not be read or saved. Retry.',
    permission: 'Website access is not active in the browser. Grant it again.',
    index: 'Website access was saved. The page index could not start.',
    capture: 'Website access was saved. Page collection could not start.',
    reload: 'Reload extension',
    retry: 'Retry startup',
    askAll: 'Allow indexing on all websites?',
    askDetail: 'Pages you open are indexed on this device. Other open tabs are processed in batches while your system is idle.',
    askExisting: 'Enable page indexing on all websites?',
    askExistingDetail: 'Your browser has already granted all-sites access. Pages you open will be indexed on this device.',
    allowAll: 'Allow all sites',
    allowExisting: 'Enable all-sites indexing',
    onlySites: 'Choose individual sites',
    allSites: 'All websites',
    removeAll: 'Revoke access to all sites',
  },
};

export default function PageIndexSettingsSection({ semanticEnabled, indexed, highlighted }: { semanticEnabled: boolean; indexed: number; highlighted?: boolean }) {
  const { language } = useI18n();
  const t = labels[language];
  const [config, setConfig] = useState<PageIndexSettings>();
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<'invalid' | 'denied' | 'allDenied' | 'failed' | PageIndexIssue>();
  const [manifestReady] = useState(() => {
    try { return hasPageIndexManifest(chrome.runtime.getManifest()); }
    catch { return false; }
  });
  const reloadRequired = !manifestReady || error === 'version';
  const allSitesLabel = config?.browserAllSites ? t.allowExisting : t.allowAll;

  useEffect(() => {
    if (busy || reloadRequired) return;
    let active = true;
    const load = async () => {
      const result = await requestSemantic(PAGE_INDEX_CONTROL, { action: 'status' });
      if (!active) return;
      if (result.pageIndex) setConfig(result.pageIndex);
      if (!result.ok) setError(result.pageIndexIssue || 'failed');
    };
    const changed = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area === 'local' && changes[PAGE_INDEX_CONFIG_KEY]) void load();
    };
    void load();
    window.addEventListener('focus', load);
    chrome.storage.onChanged?.addListener(changed);
    return () => {
      active = false;
      window.removeEventListener('focus', load);
      chrome.storage.onChanged?.removeListener(changed);
    };
  }, [busy, reloadRequired]);

  async function control(action: 'enable' | 'disable' | 'add' | 'remove' | 'remove-all' | 'use-all' | 'retry', origin?: string) {
    setError(undefined);
    setBusy(true);
    try {
      if (action === 'add' && origin) {
        const preparation = requestSemantic(PAGE_INDEX_CONTROL, { action: 'request-add', origin });
        const permission = requestPageOrigins([pageIndexPattern(origin)]).catch(() => false);
        const [, granted] = await Promise.all([preparation, permission]);
        if (!granted) {
          await requestSemantic(PAGE_INDEX_CONTROL, { action: 'decline-add', origin });
          setError('denied'); return;
        }
      }
      const result = await requestSemantic(PAGE_INDEX_CONTROL, { action, origin });
      if (result.pageIndex) setConfig(result.pageIndex);
      if (!result.ok) setError(result.pageIndexIssue || 'failed');
      else if (action === 'add') setAddress('');
    } catch { setError('failed'); }
    finally { setBusy(false); }
  }

  async function allowAll() {
    setError(undefined);
    setAsking(false);
    if (config?.browserAllSites) { await control('use-all'); return; }
    setBusy(true);
    try {
      const requestId = crypto.randomUUID();
      // Save the explicit choice in the background before opening the browser prompt, which may dismiss this popup.
      const preparation = requestSemantic(PAGE_INDEX_CONTROL, { action: 'request-all', origin: requestId });
      const permission = requestPageOrigins(PAGE_INDEX_ALL_ORIGINS).catch(() => undefined);
      const [prepared, granted] = await Promise.all([preparation, permission]);
      const result = await requestSemantic(PAGE_INDEX_CONTROL, { action: granted ? 'finish-all' : 'decline-all', origin: requestId });
      if (result.pageIndex || prepared.pageIndex) setConfig(result.pageIndex || prepared.pageIndex);
      if (!result.ok || granted === undefined) setError(result.pageIndexIssue || (granted === undefined ? 'permission' : 'failed'));
      else if (!granted) setError('allDenied');
    } catch { setError('failed'); }
    finally { setBusy(false); }
  }

  function changeEnabled(enabled: boolean) {
    setError(undefined);
    if (enabled && !config?.allSites) setAsking(true);
    else {
      setAsking(false);
      if (config?.enabled !== enabled) void control(enabled ? 'enable' : 'disable');
    }
  }

  function add() {
    if (busy || !address.trim()) return;
    const origin = pageIndexOrigin(address);
    if (!origin) { setError('invalid'); return; }
    void control('add', origin);
  }

  const sectionProps = {
    className: `page-index-setting${highlighted ? ' is-guide-target' : ''}`,
    'aria-labelledby': 'page-index-title',
    tabIndex: highlighted ? -1 : undefined,
  };

  if (reloadRequired) return <section {...sectionProps}>
    <strong id="page-index-title">{t.title}</strong>
    <p role="alert" className="page-index-error">{t.version}</p>
    <Button onClick={() => chrome.runtime?.reload?.()}>{t.reload}</Button>
  </section>;

  return <section {...sectionProps} aria-busy={busy}>
    <div className="semantic-search-setting-header">
      <strong id="page-index-title">{t.title}</strong>
      <Switch aria-label={t.title} checked={config?.enabled === true || asking} disabled={!config || busy} onChange={changeEnabled} />
    </div>
    <p>{t.description}</p>
    {config?.enabled && !semanticEnabled && <p role="status">{t.paused}</p>}
    {asking && <div className="page-index-consent" role="group" aria-labelledby="page-index-consent-title">
      <strong id="page-index-consent-title">{config?.browserAllSites ? t.askExisting : t.askAll}</strong>
      <p>{config?.browserAllSites ? t.askExistingDetail : t.askDetail}</p>
      <div className="page-index-consent-actions">
        <Button type="primary" onClick={() => void allowAll()}>{allSitesLabel}</Button>
        <Button onClick={() => { setAsking(false); if (!config?.enabled) void control('enable'); }}>{t.onlySites}</Button>
      </div>
    </div>}
    {config?.enabled && !config.allSites && !asking && <div className="semantic-search-setting-actions">
      <Button size="small" disabled={busy} onClick={() => setAsking(true)}>{allSitesLabel}</Button>
    </div>}
    <div className="page-index-address">
      <Input aria-label={t.address} aria-describedby="page-index-scope" placeholder={t.placeholder} disabled={!config || busy}
        value={address} onChange={event => setAddress(event.target.value)} onPressEnter={event => {
          event.preventDefault();
          if (!event.nativeEvent.isComposing) add();
        }} />
      <Button disabled={!config || busy || !address.trim()} onClick={add}>{t.add}</Button>
    </div>
    <p id="page-index-scope">{t.scope}</p>
    {error && <p role="alert" className="page-index-error">{t[error]}</p>}
    {(error === 'index' || error === 'capture') &&
      <Button size="small" disabled={busy} onClick={() => void control('retry')}>{t.retry}</Button>}
    <div className="semantic-search-setting-header page-index-list-header">
      <strong>{t.sites}</strong>
      {config?.enabled && semanticEnabled && <span>{t.indexed} {indexed.toLocaleString(language)}</span>}
    </div>
    {config && (config.allSites || config.origins.length > 0 ? <ul className="page-index-sites" aria-label={t.sites}>
      {config.allSites ? <li>
        <span>{t.allSites}</span>
        <Button type="link" size="small" disabled={busy} onClick={() => void control('remove-all')}>{t.removeAll}</Button>
      </li> : config.origins.map(origin => <li key={origin}>
        <span title={origin}>{origin}</span>
        <Button type="link" size="small" disabled={busy} aria-label={`${t.remove} ${origin}`}
          onClick={() => void control('remove', origin)}>{t.remove}</Button>
      </li>)}
    </ul> : <p>{t.empty}</p>)}
  </section>;
}
