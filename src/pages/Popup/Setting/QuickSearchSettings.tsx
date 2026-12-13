import React, { useEffect, useRef, useState } from 'react';
import { Button, Form, message, Segmented } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { QUICK_SEARCH_TOGGLE, readQuickSearchShortcut, requestQuickSearch } from '@/common/quickSearch';
import { useI18n } from '@/common/i18n';
import { quickSearchAppearance, quickSearchGlassVariables } from '@/common/quickSearchAppearance';
import { createSearchGlass, type SearchGlassController } from '@/common/glass';
import type { SettingsGuideSection } from './SettingsTabs';
import SemanticSearchSettings from './SemanticSearchSettings';

const QuickSearchSettings: React.FC<{
  active?: boolean;
  highlightSection?: SettingsGuideSection;
}> = ({ active = true, highlightSection }) => {
  const { t } = useI18n();
  const form = Form.useFormInstance();
  const material = Form.useWatch('quickSearchMaterial', form);
  const theme = Form.useWatch('theme', form);
  const appearance = quickSearchAppearance({ quickSearchMaterial: material, theme });
  const previewSurface = useRef<HTMLDivElement>(null);
  const previewGlass = useRef<SearchGlassController>();
  useEffect(() => {
    if (!active || !previewSurface.current) return;
    if (!previewGlass.current) {
      previewGlass.current = createSearchGlass(previewSurface.current, appearance);
    } else {
      previewGlass.current.update(appearance);
    }
  }, [active, material, theme]);
  useEffect(() => () => {
    previewGlass.current?.destroy();
    previewGlass.current = undefined;
  }, []);
  const [shortcut, setShortcut] = useState('');
  useEffect(() => {
    if (!active) return;
    let mounted = true;
    const load = () => { void readQuickSearchShortcut().then(value => { if (mounted) setShortcut(value); }); };
    load();
    window.addEventListener('focus', load);
    return () => { mounted = false; window.removeEventListener('focus', load); };
  }, [active]);
  const open = async () => {
    try { const response = await requestQuickSearch(QUICK_SEARCH_TOGGLE); if (!response.ok) throw new Error(); }
    catch { message.error(t('quickSearchUnavailable')); }
  };
  const configure = () => {
    if (typeof chrome === 'undefined' || !chrome.tabs?.create) return;
    const url = navigator.userAgent.includes('Edg/') ? 'edge://extensions/shortcuts' : 'chrome://extensions/shortcuts';
    void chrome.tabs.create({ url }).catch(() => message.error(t('quickSearchUnavailable')));
  };
  return <section className="settings-section quick-search-settings">
    <h2><span />{t('quickSearchTitle')}</h2>
    <p>{t('quickSearchSettingExtra')}</p>
    <div className="quick-search-material-preview" data-material={appearance.quickSearchMaterial} style={quickSearchGlassVariables(appearance) as React.CSSProperties} aria-hidden="true">
      <span className="quick-search-preview-orb is-blue" /><span className="quick-search-preview-orb is-pink" />
      <div className="quick-search-preview-glass">
        <div ref={previewSurface} className="quick-search-preview-surface" />
        <div className="quick-search-preview-input"><SearchOutlined /><span>{t('quickSearchTitle')}</span><kbd>esc</kbd></div>
        <div className="quick-search-preview-result"><span /><span /><span>↵</span></div>
      </div>
    </div>
    <div className="settings-preferences-grid">
      <Form.Item
        className="quick-search-appearance-setting"
        name="quickSearchMaterial"
        label={t('quickSearchAppearance')}
        extra={t('quickSearchAppearanceExtra')}
        getValueProps={value => ({ value: quickSearchAppearance({ quickSearchMaterial: value }).quickSearchMaterial })}
      >
        <Segmented block options={[
          { value: 'classic', label: t('quickSearchClassic') },
          { value: 'frosted', label: t('quickSearchFrosted') },
          { value: 'liquid', label: t('quickSearchLiquid') },
        ]} />
      </Form.Item>
      <Form.Item className="quick-search-shortcut-setting" label={t('quickSearchShortcut')}>
        <div className="quick-search-setting-actions" role="group" aria-label={t('quickSearchShortcut')}>
          <kbd>{shortcut || t('quickSearchUnassigned')}</kbd>
          <Button icon={<SearchOutlined />} onClick={() => void open()}>{t('quickSearchOpen')}</Button>
          <Button onClick={configure}>{t('quickSearchConfigure')}</Button>
        </div>
      </Form.Item>
    </div>
    <SemanticSearchSettings active={active} highlighted={highlightSection === 'search'} pageIndexHighlighted={highlightSection === 'pageIndex'} />
  </section>;
};

export default QuickSearchSettings;
