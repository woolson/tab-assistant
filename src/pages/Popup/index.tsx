import { ConfigProvider, message, theme } from 'antd';
import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { render } from 'react-dom';
import Header, { POPUP_PAGE_ORDER, PopupPageKey } from './Header';
import { SeasonalCornerStage } from '@/common/SeasonalCrystal';
import { PopupPageSkeleton } from './PopupSkeleton';
import TabOverview from './TabOverview';
import type { SettingsGuideSection, SettingsTab } from './Setting/SettingsTabs';
import { settingsAutoSaver } from './Setting/autoSaveSettings';
import {
  activateTabPane,
  cacheExitedTabPane,
  createTabTransitionState,
  removeExitedTabPane,
  resolveOrderedTabEnterDirection,
  resolveRenderedTabPanes,
  TAB_FADE_CLEANUP_BUFFER_MS,
  TAB_FADE_DURATION_MS,
  type TabEnterDirection,
} from './tabTransition';
import {
  BootPreferences,
  extractBootPreferences,
  isThemeMode,
  readCachedBootPreferences,
  resolveEffectiveTheme,
  writeCachedBootPreferences,
} from './bootPreferences';
import {
  readPopupSceneCache,
  resolveInitialPopupPage,
  resolveInitialSettingsTab,
  saveActivePopupPage,
  updatePopupSceneCache,
} from './popupViewCache';
import './index.less';
import '../../common/styles/font.less';
import '../../common/styles/tooltip.less';
import { StorageKeyEnum } from '@/common/const';
import { FEATURE_FLAGS } from '@/common/features';
import {
  applyDocumentSeasonalTheme,
  isSeasonalMode,
  normalizeSeasonalMode,
  parseSeasonalPreviewParam,
  resolveSeasonalTheme,
  type SeasonalMode,
} from '@/common/seasonal';
import { antdLocales, getBrowserLanguage, I18nProvider, Language, useI18n } from '@/common/i18n';
import { quickSearchAppearance, quickSearchGlassVariables } from '@/common/quickSearchAppearance';
import type { ThemeMode } from '@/pages/Background/types';
import { CURRENT_RELEASE } from '@/common/releaseNotes';
import { acknowledgeUpdateNotice, hasUnreadUpdate, UPDATE_NOTICE_KEY } from '@/common/updateNotice';
import WhatsNew from './WhatsNew';

export type ExtensionSurface = 'popup' | 'sidepanel';

const loadBookmarks = () => import('./Bookmarks');
const loadRules = () => import('./Rules');
const loadSetting = () => import('./Setting');
const loadDecisionLog = () => import('./DecisionLog');
const loadAbout = () => import('./About');

const Bookmarks = lazy(loadBookmarks);
const Rules = lazy(loadRules);
const Setting = lazy(loadSetting);
const DecisionLog = lazy(loadDecisionLog);
const About = lazy(loadAbout);

const resolvedPageComponents: Partial<Record<PopupPageKey, React.ComponentType<any>>> = {};

export const preloadPopupPage = async (page: PopupPageKey): Promise<void> => {
  if (page === 'tabOverview' || resolvedPageComponents[page]) return;
  try {
    switch (page) {
      case 'bookmarks':
        resolvedPageComponents.bookmarks = (await loadBookmarks()).default;
        break;
      case 'rules':
        resolvedPageComponents.rules = (await loadRules()).default;
        break;
      case 'setting':
        resolvedPageComponents.setting = (await loadSetting()).default;
        break;
      case 'logs':
        resolvedPageComponents.logs = (await loadDecisionLog()).default;
        break;
      case 'about':
        resolvedPageComponents.about = (await loadAbout()).default;
        break;
    }
  } catch {
    // Fallback to React.lazy + Suspense on error.
  }
};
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
const previewSeasonalOverride = parseSeasonalPreviewParam(new URLSearchParams(window.location.search).get('seasonal'));
const previewPageOverride: PopupPageKey | undefined = (
  previewPage === 'tabOverview'
  || previewPage === 'bookmarks'
  || previewPage === 'rules'
  || previewPage === 'setting'
  || previewPage === 'logs'
  || previewPage === 'about'
) ? previewPage : undefined;

const LazyTabPane: React.FC<{ pageKey: PopupPageKey; children: React.ReactNode }> = ({ pageKey, children }) => (
  <Suspense fallback={<PopupPageSkeleton pageKey={pageKey} />}>
    {children}
  </Suspense>
);

const App: React.FC<{ surface: ExtensionSurface; initialPreferences?: BootPreferences }> = ({
  surface,
  initialPreferences,
}) => {
  const mediaQuery = useMemo(() => window.matchMedia('(prefers-color-scheme: dark)'), []);
  const [systemIsDark, setSystemIsDark] = useState(() => mediaQuery.matches);
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => (
    initialPreferences?.theme || readCachedBootPreferences().theme || 'system'
  ));
  const [language, setLanguageState] = useState<Language>(() => (
    previewLanguageOverride
    || initialPreferences?.language
    || readCachedBootPreferences().language
    || getBrowserLanguage()
  ));
  const [seasonalMode, setSeasonalModeState] = useState<SeasonalMode>(() => (
    normalizeSeasonalMode(initialPreferences ?? readCachedBootPreferences())
  ));
  const isDarkMode = resolveEffectiveTheme(themeMode, systemIsDark, previewThemeOverride) === 'dark';
  const prevIsDarkModeRef = useRef(isDarkMode);

  const setThemeMode = useCallback((nextThemeMode: ThemeMode) => {
    setThemeModeState(nextThemeMode);
    writeCachedBootPreferences({ theme: nextThemeMode });
  }, []);

  const setSeasonalMode = useCallback((nextMode: SeasonalMode) => {
    setSeasonalModeState(nextMode);
    writeCachedBootPreferences({ seasonalMode: nextMode, seasonalDecorEnabled: nextMode !== 'off' });
  }, []);

  const setLanguage = useCallback((nextLanguage: Language) => {
    setLanguageState(nextLanguage);
    if (!previewLanguageOverride) {
      writeCachedBootPreferences({ language: nextLanguage });
    }
  }, []);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.sync) return;

    chrome.storage.sync.get([StorageKeyEnum.SETTING]).then(res => {
      const nextPreferences = extractBootPreferences(res?.[StorageKeyEnum.SETTING]);
      writeCachedBootPreferences(nextPreferences);
      if (!previewLanguageOverride && nextPreferences.language) {
        setLanguageState(nextPreferences.language);
      }
      if (nextPreferences.theme) {
        setThemeModeState(nextPreferences.theme);
      }
      setSeasonalModeState(normalizeSeasonalMode(nextPreferences));
    });
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useLayoutEffect(() => {
    applyDocumentSeasonalTheme(resolveSeasonalTheme({
      mode: seasonalMode,
      preview: previewSeasonalOverride,
    }));
  }, [seasonalMode]);

  useLayoutEffect(() => {
    const resolvedTheme = isDarkMode ? 'dark' : 'light';
    const glass = quickSearchGlassVariables(quickSearchAppearance({ quickSearchMaterial: 'frosted', theme: resolvedTheme }));
    const themeChanged = prevIsDarkModeRef.current !== isDarkMode;
    prevIsDarkModeRef.current = isDarkMode;

    if (themeChanged) {
      document.documentElement.dataset.themeSwitching = 'true';
    }
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.style.setProperty('--ta-tooltip-opacity', glass['--qs-glass-opacity']);
    document.documentElement.style.setProperty('--ta-tooltip-blur', glass['--qs-glass-blur']);

    if (!themeChanged) return undefined;
    void document.documentElement.offsetHeight;
    const frameId = window.requestAnimationFrame(() => {
      delete document.documentElement.dataset.themeSwitching;
    });
    return () => {
      window.cancelAnimationFrame(frameId);
      delete document.documentElement.dataset.themeSwitching;
    };
  }, [isDarkMode]);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;

    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string,
    ) => {
      if (areaName !== 'sync' || settingsAutoSaver.hasPendingWrites()) return;
      const nextSettings = changes[StorageKeyEnum.SETTING]?.newValue;
      if (!nextSettings) return;

      if (nextSettings.language === 'zh-CN' || nextSettings.language === 'en-US') {
        setLanguage(nextSettings.language);
      }
      if (isThemeMode(nextSettings.theme)) setThemeMode(nextSettings.theme);
      if (isSeasonalMode(nextSettings.seasonalMode) || typeof nextSettings.seasonalDecorEnabled === 'boolean') {
        setSeasonalMode(normalizeSeasonalMode(nextSettings));
      }
    };

    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => chrome.storage.onChanged.removeListener(handleStorageChange);
  }, [setLanguage, setSeasonalMode, setThemeMode]);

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
        seasonalMode={seasonalMode}
        onSeasonalModeChange={setSeasonalMode}
      />
    </I18nProvider>
  )
}

const PopupApp: React.FC<{
  surface: ExtensionSurface;
  isDarkMode: boolean;
  themeMode: ThemeMode;
  setThemeMode: (themeMode: ThemeMode) => void;
  seasonalMode: SeasonalMode;
  onSeasonalModeChange: (mode: SeasonalMode) => void;
}> = ({ surface, isDarkMode, themeMode, setThemeMode, seasonalMode, onSeasonalModeChange }) => {
  const { language, t } = useI18n();
  const initialScene = useMemo(() => readPopupSceneCache(), []);
  const hasUrlPageOverride = settingsImportPage || Boolean(previewPageOverride);
  const [activeKey, setActiveKey] = useState<PopupPageKey>(() => resolveInitialPopupPage({
    surface,
    search: window.location.search,
    aiGroupingEnabled: FEATURE_FLAGS.aiGrouping,
    scene: initialScene,
  }));
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(() => resolveInitialSettingsTab());
  const [tabOverviewRefreshTick, setTabOverviewRefreshTick] = useState(0);
  const [showWhatsNew, setShowWhatsNew] = useState(previewUpdateNotice);
  const [savingUpdateNotice, setSavingUpdateNotice] = useState(false);
  const [highlightSetting, setHighlightSetting] = useState<SettingsGuideSection>();
  const [decisionLogEnabled, setDecisionLogEnabled] = useState<boolean | undefined>(() => (
    FEATURE_FLAGS.aiGrouping ? initialScene.decisionLogEnabled : false
  ));
  const visibleKey = activeKey === 'logs' && (!FEATURE_FLAGS.aiGrouping || decisionLogEnabled !== true) ? 'tabOverview' : activeKey;
  const reducedMotionQuery = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), []);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => reducedMotionQuery.matches);
  const [tabTransition, setTabTransition] = useState(() => createTabTransitionState<PopupPageKey>(visibleKey));
  const contentRef = useRef<HTMLElement>(null);
  const exitTimersRef = useRef<Map<PopupPageKey, number>>(new Map());
  const visibleKeyRef = useRef(visibleKey);
  visibleKeyRef.current = visibleKey;
  const previousVisibleKeyRef = useRef<PopupPageKey>(visibleKey);
  const titleEnterDirectionRef = useRef<TabEnterDirection>('from-left');
  if (previousVisibleKeyRef.current !== visibleKey) {
    titleEnterDirectionRef.current = resolveOrderedTabEnterDirection(
      POPUP_PAGE_ORDER,
      previousVisibleKeyRef.current,
      visibleKey,
    );
    previousVisibleKeyRef.current = visibleKey;
  }
  const titleEnterDirection = titleEnterDirectionRef.current;

  useEffect(() => {
    const updateReducedMotion = (event: MediaQueryListEvent) => setPrefersReducedMotion(event.matches);
    reducedMotionQuery.addEventListener('change', updateReducedMotion);
    return () => reducedMotionQuery.removeEventListener('change', updateReducedMotion);
  }, [reducedMotionQuery]);

  useEffect(() => () => {
    exitTimersRef.current.forEach(timer => window.clearTimeout(timer));
    exitTimersRef.current.clear();
  }, []);

  const finishTabExit = useCallback((exitedKey: PopupPageKey) => {
    const timer = exitTimersRef.current.get(exitedKey);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      exitTimersRef.current.delete(exitedKey);
    }
    setTabTransition(prev => cacheExitedTabPane(prev, exitedKey, visibleKeyRef.current));
    if (exitedKey === 'setting' && visibleKeyRef.current !== 'setting') {
      setSettingsTab(resolveInitialSettingsTab());
    }
  }, []);

  const renderedPanes = resolveRenderedTabPanes(tabTransition, visibleKey, prefersReducedMotion);
  const hasSwitchedPopupTab = !prefersReducedMotion
    && (tabTransition.hasTransitioned || tabTransition.currentKey !== visibleKey);

  useLayoutEffect(() => {
    if (prefersReducedMotion) {
      exitTimersRef.current.forEach(timer => window.clearTimeout(timer));
      exitTimersRef.current.clear();
      setTabTransition(prev => activateTabPane(prev, visibleKey, true));
      return;
    }

    const activeTimer = exitTimersRef.current.get(visibleKey);
    if (activeTimer !== undefined) {
      window.clearTimeout(activeTimer);
      exitTimersRef.current.delete(visibleKey);
    }

    if (!tabTransition.enteredKeys.includes(visibleKey)) {
      const enteringNode = contentRef.current?.querySelector<HTMLElement>(`[data-tab-pane="${visibleKey}"]`);
      if (enteringNode) {
        void window.getComputedStyle(enteringNode).opacity;
      }
      setTabTransition(prev => activateTabPane(prev, visibleKey, false));
    } else if (tabTransition.currentKey !== visibleKey) {
      setTabTransition(prev => activateTabPane(prev, visibleKey, false));
    }

    renderedPanes.forEach(pane => {
      if (pane.status !== 'exiting' || exitTimersRef.current.has(pane.key)) return;
      const timer = window.setTimeout(() => {
        finishTabExit(pane.key);
      }, TAB_FADE_DURATION_MS + TAB_FADE_CLEANUP_BUFFER_MS);
      exitTimersRef.current.set(pane.key, timer);
    });
  }, [finishTabExit, prefersReducedMotion, renderedPanes, tabTransition.currentKey, tabTransition.enteredKeys, visibleKey]);

  useEffect(() => {
    if (!FEATURE_FLAGS.aiGrouping || typeof chrome === 'undefined' || !chrome.storage?.sync) {
      setDecisionLogEnabled(false);
      updatePopupSceneCache(prev => ({ ...prev, decisionLogEnabled: false }));
      return;
    }
    let changed = false;
    let cancelled = false;
    const syncDecisionLogState = (enabled: boolean) => {
      setDecisionLogEnabled(enabled);
      updatePopupSceneCache(prev => ({ ...prev, decisionLogEnabled: enabled }));
    };
    const onChanged = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area !== 'sync' || !changes[StorageKeyEnum.SETTING]) return;
      changed = true;
      syncDecisionLogState(changes[StorageKeyEnum.SETTING].newValue?.decisionLogEnabled === true);
    };
    chrome.storage.onChanged.addListener(onChanged);
    void chrome.storage.sync.get(StorageKeyEnum.SETTING).then(stored => {
      if (!cancelled && !changed) syncDecisionLogState(stored[StorageKeyEnum.SETTING]?.decisionLogEnabled === true);
    }).catch(() => { if (!cancelled && !changed) syncDecisionLogState(false); });
    return () => { cancelled = true; chrome.storage.onChanged.removeListener(onChanged); };
  }, []);

  useEffect(() => {
    if (decisionLogEnabled === false) {
      if (activeKey === 'logs') {
        setActiveKey('tabOverview');
        if (!hasUrlPageOverride) {
          saveActivePopupPage(surface, 'tabOverview');
        }
      }
      setTabTransition(prev => removeExitedTabPane(prev, 'logs', visibleKeyRef.current));
    }
  }, [activeKey, decisionLogEnabled, hasUrlPageOverride, surface]);

  const changeDecisionLogging = async (enabled: boolean) => {
    await settingsAutoSaver.save({ decisionLogEnabled: enabled });
    setDecisionLogEnabled(enabled);
    updatePopupSceneCache(prev => ({ ...prev, decisionLogEnabled: enabled }));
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

  const goToPageFromNotice = async (page: PopupPageKey) => {
    if (!await closeWhatsNew()) return;
    setHighlightSetting(undefined);
    if (page === 'setting' && visibleKey !== 'setting') {
      setSettingsTab(resolveInitialSettingsTab());
    }
    setActiveKey(page);
    if (!hasUrlPageOverride) {
      saveActivePopupPage(surface, page);
    }
  };

  const changePage = (page: PopupPageKey) => {
    if (page === 'tabOverview' && visibleKey === 'tabOverview') {
      setTabOverviewRefreshTick(prev => prev + 1);
    }
    if (page === 'setting' && visibleKey !== 'setting') {
      setSettingsTab(resolveInitialSettingsTab());
    }
    setActiveKey(page);
    if (!hasUrlPageOverride) {
      saveActivePopupPage(surface, page);
    }
    if (page !== 'setting') setHighlightSetting(undefined);
  };

  const changeSettingsTab = (tab: SettingsTab) => {
    setSettingsTab(tab);
    setHighlightSetting(undefined);
  };

  const navigateFromAboutFeature = (target: { page: PopupPageKey; settingsTab?: SettingsTab }) => {
    setHighlightSetting(undefined);
    if (target.settingsTab) {
      setSettingsTab(target.settingsTab);
    } else if (target.page === 'setting') {
      setSettingsTab(resolveInitialSettingsTab());
    }
    void preloadPopupPage(target.page);
    setActiveKey(target.page);
    if (!hasUrlPageOverride) {
      saveActivePopupPage(surface, target.page);
    }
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
            onPreload={page => { void preloadPopupPage(page); }}
            surface={surface}
            showDecisionLog={FEATURE_FLAGS.aiGrouping && decisionLogEnabled === true}
          />

          <main ref={contentRef} className="popup-content">
            {renderedPanes.map(({ key: pageKey, status, animateTitle }) => {
              const isExiting = status === 'exiting';
              const isInactive = isExiting || status === 'cached';
              const isPaneActive = !isInactive;
              const inactiveProps = isInactive ? ({ inert: '' } as Record<string, string>) : {};
              const ResolvedBookmarks = resolvedPageComponents.bookmarks || Bookmarks;
              const ResolvedRules = resolvedPageComponents.rules || Rules;
              const ResolvedSetting = resolvedPageComponents.setting || Setting;
              const ResolvedDecisionLog = resolvedPageComponents.logs || DecisionLog;
              const ResolvedAbout = resolvedPageComponents.about || About;

              return (
                <div
                  {...inactiveProps}
                  key={pageKey}
                  data-tab-pane={pageKey}
                  data-animate-pane={animateTitle && hasSwitchedPopupTab ? titleEnterDirection : undefined}
                  data-animate-title={animateTitle && !hasSwitchedPopupTab ? titleEnterDirection : undefined}
                  className={`popup-tab-pane is-${status}`}
                  aria-hidden={isInactive || undefined}
                  onTransitionEnd={event => {
                    if (
                      isExiting
                      && event.target === event.currentTarget
                      && event.propertyName === 'opacity'
                    ) {
                      finishTabExit(pageKey);
                    }
                  }}
                >
                  {pageKey === 'tabOverview' && (
                    <TabOverview
                      surface={surface}
                      active={isPaneActive}
                      refreshTick={tabOverviewRefreshTick}
                    />
                  )}
                  {pageKey === 'bookmarks' && (
                    resolvedPageComponents.bookmarks
                      ? <ResolvedBookmarks surface={surface} isDarkMode={isDarkMode} active={isPaneActive} />
                      : <LazyTabPane pageKey="bookmarks"><Bookmarks surface={surface} isDarkMode={isDarkMode} active={isPaneActive} /></LazyTabPane>
                  )}
                  {pageKey === 'rules' && (
                    resolvedPageComponents.rules
                      ? <ResolvedRules isDarkMode={isDarkMode} />
                      : <LazyTabPane pageKey="rules"><Rules isDarkMode={isDarkMode} /></LazyTabPane>
                  )}
                  {pageKey === 'setting' && (
                    resolvedPageComponents.setting ? (
                      <ResolvedSetting
                        surface={surface}
                        active={isPaneActive}
                        activeTab={settingsTab}
                        onTabChange={changeSettingsTab}
                        themeMode={themeMode}
                        onThemeModeChange={setThemeMode}
                        seasonalMode={seasonalMode}
                        onSeasonalModeChange={onSeasonalModeChange}
                        highlightSection={highlightSetting}
                        decisionLogEnabled={decisionLogEnabled}
                        onDecisionLogEnabledChange={changeDecisionLogging}
                      />
                    ) : (
                      <LazyTabPane pageKey="setting">
                        <Setting
                          surface={surface}
                          active={isPaneActive}
                          activeTab={settingsTab}
                          onTabChange={changeSettingsTab}
                          themeMode={themeMode}
                          onThemeModeChange={setThemeMode}
                          seasonalMode={seasonalMode}
                          onSeasonalModeChange={onSeasonalModeChange}
                          highlightSection={highlightSetting}
                          decisionLogEnabled={decisionLogEnabled}
                          onDecisionLogEnabledChange={changeDecisionLogging}
                        />
                      </LazyTabPane>
                    )
                  )}
                  {pageKey === 'logs' && (
                    resolvedPageComponents.logs
                      ? <ResolvedDecisionLog />
                      : <LazyTabPane pageKey="logs"><DecisionLog /></LazyTabPane>
                  )}
                  {pageKey === 'about' && (
                    resolvedPageComponents.about ? (
                      <ResolvedAbout
                        active={isPaneActive}
                        isDarkMode={isDarkMode}
                        onShowWhatsNew={() => setShowWhatsNew(true)}
                        onNavigateFeature={navigateFromAboutFeature}
                      />
                    ) : (
                      <LazyTabPane pageKey="about">
                        <About
                          active={isPaneActive}
                          isDarkMode={isDarkMode}
                          onShowWhatsNew={() => setShowWhatsNew(true)}
                          onNavigateFeature={navigateFromAboutFeature}
                        />
                      </LazyTabPane>
                    )
                  )}
                </div>
              );
            })}
          </main>
          {surface === 'sidepanel' && <SeasonalCornerStage variant="sidepanel" />}
        </div>

        <WhatsNew
          open={showWhatsNew}
          isDarkMode={isDarkMode}
          saving={savingUpdateNotice}
          onClose={() => { void closeWhatsNew(); }}
          onOpenRules={() => { void goToPageFromNotice('rules'); }}
          onOpenBookmarks={() => { void goToPageFromNotice('bookmarks'); }}
        />
      </ConfigProvider>
    </div>
  )
}

export const mountExtensionApp = (surface: ExtensionSurface, initialPreferences?: BootPreferences) => {
  render(
    <App surface={surface} initialPreferences={initialPreferences} />,
    window.document.querySelector('#app-container'),
  );
};

if (module.hot) module.hot.accept();
