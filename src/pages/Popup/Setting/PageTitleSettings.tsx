import React, { useEffect, useState } from 'react';
import { Button, InputNumber, message, Switch } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useI18n } from '@/common/i18n';
import { pageIndexUrl, requestPageOrigins } from '@/common/pageIndex';
import { PAGE_TITLE_CONFIG_KEY, isPageTitleCacheHours, pageTitleConfig, pageTitlePatterns, readPageTitleConfig, requestPageTitle, type PageTitleConfig } from '@/common/pageTitles';

export default function PageTitleSettings({ active }: { active: boolean }) {
  const { t } = useI18n();
  const [config, setConfig] = useState<PageTitleConfig>();
  const [cacheHours, setCacheHours] = useState<number | null>(null);
  const [currentDomain, setCurrentDomain] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!active || typeof chrome === 'undefined' || !chrome.storage?.local || !chrome.tabs?.query) return;
    let disposed = false;
    let configChanged = false;
    let tabQuery = 0;
    const updateDomain = () => {
      const currentQuery = ++tabQuery;
      void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
        if (!disposed && currentQuery === tabQuery) setCurrentDomain(tab && !tab.incognito ? pageIndexUrl(tab.url)?.hostname : undefined);
      }).catch(() => {});
    };
    const updated = (_tabId: number, change: chrome.tabs.TabChangeInfo, tab: chrome.tabs.Tab) => {
      if (tab.active && change.url) updateDomain();
    };
    const storageChanged = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area !== 'local' || !changes[PAGE_TITLE_CONFIG_KEY]) return;
      configChanged = true;
      setConfig(pageTitleConfig(changes[PAGE_TITLE_CONFIG_KEY].newValue));
    };
    chrome.storage.onChanged.addListener(storageChanged);
    chrome.tabs.onActivated.addListener(updateDomain);
    chrome.tabs.onUpdated.addListener(updated);
    updateDomain();
    void readPageTitleConfig().then(value => {
      if (!disposed && !configChanged) setConfig(value);
    }).catch(() => { if (!disposed) message.error(t('pageTitleFailed')); });
    return () => {
      disposed = true;
      chrome.storage.onChanged.removeListener(storageChanged);
      chrome.tabs.onActivated.removeListener(updateDomain);
      chrome.tabs.onUpdated.removeListener(updated);
    };
  }, [active, t]);

  useEffect(() => { setCacheHours(config?.cacheHours ?? null); }, [config?.cacheHours]);

  async function update(action: 'enable' | 'disable' | 'remove', domain?: string) {
    setBusy(true);
    try {
      if (!await requestPageTitle(action, { domain })) message.error(t('pageTitleFailed'));
    } finally { setBusy(false); }
  }

  async function saveCacheHours() {
    if (!config || busy || cacheHours === config.cacheHours) return;
    if (!isPageTitleCacheHours(cacheHours)) { setCacheHours(config.cacheHours); return; }
    setBusy(true);
    try {
      if (!await requestPageTitle('set-cache-hours', { cacheHours })) {
        setCacheHours(config.cacheHours);
        message.error(t('pageTitleFailed'));
      }
    } finally { setBusy(false); }
  }

  async function addCurrentDomain() {
    if (!currentDomain || busy || config?.domains.includes(currentDomain)) return;
    setBusy(true);
    try {
      const id = crypto.randomUUID();
      // The permission prompt can close the popup, so send the intent before opening it.
      const request = { domain: currentDomain, requestId: id };
      const preparation = requestPageTitle('request-add', request);
      const permission = requestPageOrigins(pageTitlePatterns(currentDomain)).catch(() => undefined);
      const [, granted] = await Promise.all([preparation, permission]);
      if (!granted) {
        await requestPageTitle('decline-add', request);
        message.error(t(granted === false ? 'pageTitleDenied' : 'pageTitleFailed'));
      } else if (!await requestPageTitle('finish-add', request)) message.error(t('pageTitleFailed'));
    } catch {
      message.error(t('pageTitleFailed'));
    } finally { setBusy(false); }
  }

  const label = t('pageTitleEnable');
  return (
    <section className="settings-section page-title-settings" aria-labelledby="page-title-heading" aria-busy={busy}>
      <div className="page-title-settings-header">
        <h2 id="page-title-heading"><span />{label}</h2>
        <Switch aria-label={label} checked={config?.enabled === true} disabled={!config || busy}
          onChange={enabled => void update(enabled ? 'enable' : 'disable')} />
      </div>
      <p>{t('pageTitleDescription')}</p>
      <div className="page-title-cache-setting">
        <div>
          <label htmlFor="page-title-cache-hours">{t('pageTitleCacheDuration')}</label>
          <p id="page-title-cache-help">{t('pageTitleCacheHelp')}</p>
        </div>
        <InputNumber id="page-title-cache-hours" aria-describedby="page-title-cache-help" min={0} precision={0}
          addonAfter={t('pageTitleCacheHours')} value={cacheHours} disabled={!config || busy} onChange={setCacheHours}
          onBlur={() => void saveCacheHours()} onPressEnter={event => { event.preventDefault(); void saveCacheHours(); }} />
      </div>
      <strong>{t('pageTitleDomains')}</strong>
      {config?.domains.length ? (
        <ul className="page-title-domains" aria-label={t('pageTitleDomains')}>
          {config.domains.map(domain => (
            <li key={domain}>
              <span title={domain}>{domain}</span>
              <Button size="small" type="link" disabled={busy} aria-label={t('pageTitleRemoveNamed', { domain })}
                onClick={() => void update('remove', domain)}>{t('pageTitleRemove')}</Button>
            </li>
          ))}
        </ul>
      ) : config && <p>{t('pageTitleNoDomains')}</p>}
      <div className="page-title-add">
        <Button icon={<PlusOutlined />} disabled={!config || busy || !currentDomain || config.domains.includes(currentDomain)}
          onClick={() => void addCurrentDomain()}>{t('pageTitleAddCurrent')}</Button>
        {currentDomain && <span title={currentDomain}>{currentDomain}</span>}
      </div>
    </section>
  );
}
