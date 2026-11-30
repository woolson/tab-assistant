import { ConfigProvider, message, Spin, theme } from 'antd';
import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { render } from 'react-dom';
import Header, { PopupPageKey } from './Header';
import { settingsGuideTab, type SettingsGuideSection, type SettingsTab } from './Setting/SettingsTabs';
import './index.less';
import '../../common/styles/font.less';
import '../../common/styles/tooltip.less';
import { StorageKeyEnum } from '@/common/const';
import { FEATURE_FLAGS } from '@/common/features';
import { antdLocales, getBrowserLanguage, I18nProvider, Language, useI18n } from '@/common/i18n';
import { quickSearchAppearance, quickSearchGlassVariables } from '@/common/quickSearchAppearance';
import type { ThemeMode } from '@/pages/Background/types';
import { CURRENT_RELEASE } from '@/common/releaseNotes';
import { acknowledgeUpdateNotice, hasUnreadUpdate, UPDATE_NOTICE_KEY } from '@/common/updateNotice';
import WhatsNew from './WhatsNew';

export type ExtensionSurface = 'popup' | 'sidepanel';

const TabOverview = lazy(() => import('./TabOverview'));
const Rules = lazy(() => import('./Rules'));
const Setting = lazy(() => import('./Setting'));
const DecisionLog = lazy(() => import('./DecisionLog'));
const About = lazy(() => import('./About'));
const previewTheme = new URLSearchParams(window.location.search).get('theme');
const previewThemeOverride = previewTheme === 'light' || previewTheme === 'dark'
  ? previewTheme
  : undefined;
const previewLanguage = new URLSearchParams(window.location.search).get('lang');
const previewLanguageOverride = previewLanguage === 'zh-CN' || previewLanguage === 'en-US'
  ? previewLanguage
  : undefined;
const previewPage = new URLSearchParams(window.location.search).get('page');
const settingsImportPage = new URLSearchParams(window.location.search).get('transfer') === 'import';
const previewUpdateNotice = new URLSearchParams(window.location.search).get('guide') === 'update';
const previewPageOverride: PopupPageKey | undefined = (
  previewPage === 'tabOverview'
  || previewPage === 'rules'
  || previewPage === 'setting'
  || previewPage === 'logs'
  || previewPage === 'about'
) ? previewPage : undefined;

const isThemeMode = (value: unknown): value is ThemeMode => (
  value === 'system' || value === 'light' || value === 'dark'
);

const LazyTabPane: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Suspense fallback={<div className="popup-tab-loading"><Spin size="small" /></div>}>
    {children}
  </Suspense>
);

const App: React.FC<{ surface: ExtensionSurface }> = ({ surface }) => {
  const mediaQuery = useMemo(() => window.matchMedia('(prefers-color-scheme: dark)'), []);
  const [systemIsDark, setSystemIsDark] = useState(() => mediaQuery.matches);
  const [themeMode, setThemeMode] = useState<ThemeMode>('system');
  const [language, setLanguage] = useState<Language>(() => previewLanguageOverride || getBrowserLanguage());
  const isDarkMode = previewThemeOverride
    ? previewThemeOverride === 'dark'
    : themeMode === 'system'
      ? systemIsDark
      : themeMode === 'dark';

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.sync) return;

    chrome.storage.sync.get([StorageKeyEnum.SETTING]).then(res => {
      const storedSettings = res?.[StorageKeyEnum.SETTING];
      const storedLanguage = storedSettings?.language;
      if (storedLanguage === 'zh-CN' || storedLanguage === 'en-US') {
        setLanguage(storedLanguage);
      }
      if (isThemeMode(storedSettings?.theme)) {
        setThemeMode(storedSettings.theme);
      }
    });
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    const resolvedTheme = isDarkMode ? 'dark' : 'light';
    const glass = quickSearchGlassVariables(quickSearchAppearance({ quickSearchMaterial: 'frosted', theme: resolvedTheme }));
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.style.setProperty('--ta-tooltip-opacity', glass['--qs-glass-opacity']);
    document.documentElement.style.setProperty('--ta-tooltip-blur', glass['--qs-glass-blur']);
  }, [isDarkMode]);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;

    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string,
    ) => {
      if (areaName !== 'sync') return;
      const nextSettings = changes[StorageKeyEnum.SETTING]?.newValue;
      if (!nextSettings) return;

      if (nextSettings.language === 'zh-CN' || nextSettings.language === 'en-US') {
        setLanguage(nextSettings.language);
      }
      if (isThemeMode(nextSettings.theme)) setThemeMode(nextSettings.theme);
    };

    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => chrome.storage.onChanged.removeListener(handleStorageChange);
  }, []);

  useEffect(() => {
    const updateSystemTheme = (event: MediaQueryListEvent) => setSystemIsDark(event.matches);
    mediaQuery.addEventListener('change', updateSystemTheme);
    return () => mediaQuery.removeEventListener('change', updateSystemTheme);
  }, [mediaQuery]);

  return (
    <I18nProvider language={language} setLanguage={setLanguage}>
      <PopupApp
        surface={surface}
        isDarkMode={isDarkMode}
        themeMode={themeMode}
        setThemeMode={setThemeMode}
      />
    </I18nProvider>
  )
}

const PopupApp: React.FC<{
  surface: ExtensionSurface;
  isDarkMode: boolean;
  themeMode: ThemeMode;
  setThemeMode: (themeMode: ThemeMode) => void;
}> = ({ surface, isDarkMode, themeMode, setThemeMode }) => {
  const { language, t } = useI18n();
  const [activeKey, setActiveKey] = useState<PopupPageKey>(settingsImportPage ? 'setting' : previewPageOverride || 'tabOverview');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('appearance');
  const [showWhatsNew, setShowWhatsNew] = useState(previewUpdateNotice);
  const [savingUpdateNotice, setSavingUpdateNotice] = useState(false);
  const [highlightSetting, setHighlightSetting] = useState<SettingsGuideSection>();
  const [decisionLogEnabled, setDecisionLogEnabled] = useState<boolean>();
  const visibleKey = activeKey === 'logs' && (!FEATURE_FLAGS.aiGrouping || decisionLogEnabled !== true) ? 'tabOverview' : activeKey;

  useEffect(() => {
    if (!FEATURE_FLAGS.aiGrouping || typeof chrome === 'undefined' || !chrome.storage?.sync) {
      setDecisionLogEnabled(false);
      return;
    }
    let changed = false;
    let cancelled = false;
    const onChanged = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area !== 'sync' || !changes[StorageKeyEnum.SETTING]) return;
      changed = true;
      setDecisionLogEnabled(changes[StorageKeyEnum.SETTING].newValue?.decisionLogEnabled === true);
    };
    chrome.storage.onChanged.addListener(onChanged);
    void chrome.storage.sync.get(StorageKeyEnum.SETTING).then(stored => {
      if (!cancelled && !changed) setDecisionLogEnabled(stored[StorageKeyEnum.SETTING]?.decisionLogEnabled === true);
    }).catch(() => { if (!cancelled && !changed) setDecisionLogEnabled(false); });
    return () => { cancelled = true; chrome.storage.onChanged.removeListener(onChanged); };
  }, []);

  useEffect(() => {
    if (activeKey === 'logs' && decisionLogEnabled === false) setActiveKey('tabOverview');
  }, [activeKey, decisionLogEnabled]);

  const changeDecisionLogging = async (enabled: boolean) => {
    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
      const current = await chrome.storage.sync.get(StorageKeyEnum.SETTING);
      await chrome.storage.sync.set({ [StorageKeyEnum.SETTING]: {
        ...current[StorageKeyEnum.SETTING], decisionLogEnabled: enabled,
      } });
    }
    setDecisionLogEnabled(enabled);
  };

  useEffect(() => {
    if (previewUpdateNotice) return;
    if (settingsImportPage) return;
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;

    let cancelled = false;
    let changed = false;
    const onChanged = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area !== 'local' || !changes[UPDATE_NOTICE_KEY]) return;
      changed = true;
      const unread = hasUnreadUpdate(changes[UPDATE_NOTICE_KEY].newValue, CURRENT_RELEASE.version);
      setShowWhatsNew(unread);
    };
    chrome.storage.onChanged.addListener(onChanged);

    chrome.storage.local.get(UPDATE_NOTICE_KEY)
      .then(storage => {
        if (cancelled || changed) return;
        setShowWhatsNew(hasUnreadUpdate(storage[UPDATE_NOTICE_KEY], CURRENT_RELEASE.version));
      })
      .catch(error => console.error('Failed to load update introduction state', error));
    return () => {
      cancelled = true;
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, [surface]);

  const closeWhatsNew = async (): Promise<boolean> => {
    if (savingUpdateNotice) return false;
    setSavingUpdateNotice(true);
    try {
      if (!previewUpdateNotice && typeof chrome !== 'undefined' && chrome.storage?.local) {
        await acknowledgeUpdateNotice(CURRENT_RELEASE.version);
      }
      setShowWhatsNew(false);
      return true;
    } catch {
      message.error(t('updateNoticeDismissError'));
      return false;
    } finally {
      setSavingUpdateNotice(false);
    }
  };

  const goToSettingsSection = async (section: SettingsGuideSection) => {
    if (!await closeWhatsNew()) return;
    setSettingsTab(settingsGuideTab(section));
    setHighlightSetting(section);
    setActiveKey('setting');
  };

  const changePage = (page: PopupPageKey) => {
    setActiveKey(page);
    if (page !== 'setting') setHighlightSetting(undefined);
  };

  const changeSettingsTab = (tab: SettingsTab) => {
    setSettingsTab(tab);
    setHighlightSetting(undefined);
  };

  const goToGrouping = async () => {
    if (await closeWhatsNew()) changePage('rules');
  };

  return (
    <div className={`popup-app surface-${surface}${isDarkMode ? ' is-dark' : ''}`}>
      <ConfigProvider
        locale={antdLocales[language]}
        theme={{
          algorithm: isDarkMode ? theme.darkAlgorithm : theme.defaultAlgorithm,
          token: {
            colorPrimary: '#2167f3',
            colorInfo: '#2167f3',
            lineWidth: 0.5,
            borderRadius: 10,
            controlHeight: 38,
            fontSize: 14,
          },
          components: {
            Button: {
              borderRadius: 20,
              borderRadiusSM: 12,
              borderRadiusLG: 24,
              ...(isDarkMode ? {
                defaultBg: '#162235',
                defaultColor: '#d8e2f0',
                defaultBorderColor: '#34445a',
                defaultHoverBg: '#1c2b41',
                defaultHoverColor: '#fff',
                defaultHoverBorderColor: '#4c6486',
                defaultActiveBg: '#203650',
                defaultActiveColor: '#fff',
                defaultActiveBorderColor: '#7eb0ff',
                colorBgContainerDisabled: '#172131',
                colorTextDisabled: '#6f7d92',
                borderColorDisabled: '#2a384c',
                defaultShadow: 'none',
              } : {}),
            },
            Checkbox: { borderRadiusSM: 12 },
            InputNumber: isDarkMode ? {
              colorBgContainer: '#151f2d',
              colorBorder: '#30415a',
              colorText: '#dbe5f4',
              colorTextPlaceholder: '#6f7d92',
              addonBg: '#1c2b41',
              hoverBg: '#162235',
              hoverBorderColor: '#4c6486',
              activeBg: '#162235',
              activeBorderColor: '#7eb0ff',
              activeShadow: '0 0 0 2px rgba(126, 176, 255, 0.12)',
              handleBg: '#1c2b41',
              handleActiveBg: '#253c5d',
              handleBorderColor: '#30415a',
              handleHoverColor: '#8db8ff',
              colorBgContainerDisabled: '#172131',
              colorTextDisabled: '#6f7d92',
            } : {},
            Radio: { borderRadius: 20 },
            Segmented: {
              itemHoverBg: isDarkMode ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.035)',
              itemActiveBg: isDarkMode ? 'rgba(255, 255, 255, 0.10)' : 'rgba(0, 0, 0, 0.06)',
            },
            Switch: {
              colorTextQuaternary: isDarkMode ? 'rgba(255, 255, 255, 0.18)' : 'rgba(0, 0, 0, 0.18)',
              colorTextTertiary: isDarkMode ? 'rgba(255, 255, 255, 0.24)' : 'rgba(0, 0, 0, 0.24)',
            },
            Tooltip: {
              colorBgSpotlight: 'var(--ta-tooltip-background)',
              colorTextLightSolid: 'var(--ta-tooltip-text)',
              boxShadowSecondary: 'var(--ta-tooltip-shadow)',
            },
          },
        }}
      >
        <div className="popup-frame">
          <Header
            activeKey={visibleKey}
            onChange={changePage}
            surface={surface}
            showDecisionLog={FEATURE_FLAGS.aiGrouping && decisionLogEnabled === true}
          />

          <main className="popup-content">
            {visibleKey === 'tabOverview' && (
              <LazyTabPane><TabOverview surface={surface} /></LazyTabPane>
            )}
            {visibleKey === 'rules' && <LazyTabPane><Rules isDarkMode={isDarkMode} /></LazyTabPane>}
            {visibleKey === 'setting' && (
              <LazyTabPane>
                <Setting
                  surface={surface}
                  activeTab={settingsTab}
                  onTabChange={changeSettingsTab}
                  themeMode={themeMode}
                  onThemeModeChange={setThemeMode}
                  highlightSection={highlightSetting}
                  decisionLogEnabled={decisionLogEnabled}
                  onDecisionLogEnabledChange={changeDecisionLogging}
                />
              </LazyTabPane>
            )}
            {visibleKey === 'logs' && <LazyTabPane><DecisionLog /></LazyTabPane>}
            {visibleKey === 'about' && (
              <LazyTabPane><About isDarkMode={isDarkMode} onShowWhatsNew={() => setShowWhatsNew(true)} /></LazyTabPane>
            )}
          </main>
        </div>

        <WhatsNew
          open={showWhatsNew}
          isDarkMode={isDarkMode}
          saving={savingUpdateNotice}
          onClose={() => { void closeWhatsNew(); }}
          onSearchSettings={() => { void goToSettingsSection('search'); }}
          onPageIndexSettings={() => { void goToSettingsSection('pageIndex'); }}
          onGrouping={() => { void goToGrouping(); }}
          onGeneralSettings={() => { void goToSettingsSection('appearance'); }}
        />
      </ConfigProvider>
    </div>
  )
}

export const mountExtensionApp = (surface: ExtensionSurface) => {
  render(<App surface={surface} />, window.document.querySelector('#app-container'));
};

if (module.hot) module.hot.accept();
