import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, ConfigProvider, Form, InputNumber, message, Segmented, Select, Switch, Tooltip } from 'antd';
import { useForm } from 'antd/es/form/Form';
import { DeleteOutlined, ExportOutlined, ImportOutlined } from '@ant-design/icons';
import FileSaver from 'file-saver';
import PageHeader from '../PageHeader';
import type { ExtensionSurface } from '../index';
import { DEFAULT_AUTO_CLOSE_MINUTES, StorageKeyEnum } from '@/common/const';
import { FEATURE_FLAGS } from '@/common/features';
import { TabAssistantConfig, ThemeMode, ToolbarEntryMode } from '@/pages/Background/types';
import { languageOptions, TranslationKey, useI18n } from '@/common/i18n';
import { requestClearAiDecisionLog } from '@/pages/Background/aiDecisionLog';
import QuickSearchSettings from './QuickSearchSettings';
import PageTitleSettings from './PageTitleSettings';
import SettingsTabs, {
  resolveSettingsPanelEnterDirection,
  settingsGuideTab,
  settingsPanelId,
  settingsTabId,
  type SettingsGuideSection,
  type SettingsPanelEnterDirection,
  type SettingsTab,
} from './SettingsTabs';
import { quickSearchAppearance } from '@/common/quickSearchAppearance';
import { detectAutoSeasonalTheme, isSeasonalMode, normalizeSeasonalMode, type SeasonalMode } from '@/common/seasonal';
import { chooseSettingsFile, importSettingsFile, openSettingsImportPage, SettingsTransferError } from '@/common/settingsTransfer';
import { readPopupSceneCache, schedulePopupSceneCacheUpdate } from '../popupViewCache';
import {
  AUTO_CLOSE_MAX_MINUTES,
  AUTO_CLOSE_SAVE_DEBOUNCE_MS,
  isValidAutoCloseMinutes,
  normalizeAutoCloseMinutes,
  resolveImmediateSettingChange,
  settingsAutoSaver,
  type SettingPatch,
} from './autoSaveSettings';
import {
  activateTabPane,
  cacheExitedTabPane,
  createTabTransitionState,
  resolveRenderedTabPanes,
  TAB_FADE_CLEANUP_BUFFER_MS,
  TAB_FADE_DURATION_MS,
  type TabPaneStatus,
} from '../tabTransition';
import './style.less';

const canUseStorage = () => typeof chrome !== 'undefined' && Boolean(chrome.storage?.sync);
const themeOptions: Array<{ value: ThemeMode; labelKey: TranslationKey }> = [
  { value: 'system', labelKey: 'themeSystem' },
  { value: 'light', labelKey: 'themeLight' },
  { value: 'dark', labelKey: 'themeDark' },
];
const toolbarEntryOptions: Array<{ value: ToolbarEntryMode; labelKey: TranslationKey }> = [
  { value: 'popup', labelKey: 'toolbarEntryPopup' },
  { value: 'sidepanel', labelKey: 'toolbarEntrySidePanel' },
];
const seasonalModeOptions: Array<{ value: SeasonalMode; labelKey: TranslationKey }> = [
  { value: 'auto', labelKey: 'seasonalModeAuto' },
  { value: 'christmas', labelKey: 'seasonalModeChristmas' },
  { value: 'newYear', labelKey: 'seasonalModeNewYear' },
  { value: 'springFestival', labelKey: 'seasonalModeSpringFestival' },
  { value: 'lanternFestival', labelKey: 'seasonalModeLanternFestival' },
  { value: 'winter', labelKey: 'seasonalModeWinter' },
  { value: 'off', labelKey: 'seasonalModeOff' },
];
const autoSeasonalSchedules: Array<{ theme: 'christmas' | 'newYear' | 'springFestival' | 'lanternFestival'; labelKey: TranslationKey }> = [
  { theme: 'christmas', labelKey: 'seasonalAutoScheduleChristmas' },
  { theme: 'newYear', labelKey: 'seasonalAutoScheduleNewYear' },
  { theme: 'springFestival', labelKey: 'seasonalAutoScheduleSpringFestival' },
  { theme: 'lanternFestival', labelKey: 'seasonalAutoScheduleLanternFestival' },
];

const ThemeSegmented = ({ ready, ...props }: React.ComponentProps<typeof Segmented> & { ready: boolean }) => (
  ready ? <Segmented {...props} /> : <div className="settings-theme-placeholder" aria-hidden="true" />
);

const SettingsPanel: React.FC<{
  tab: SettingsTab;
  status: TabPaneStatus;
  animateDirection?: SettingsPanelEnterDirection;
  ready: boolean;
  initialScrollTop?: number;
  onExitComplete: (tab: SettingsTab) => void;
}> = ({ tab, status, animateDirection, ready, initialScrollTop, onExitComplete, children }) => {
  const isExiting = status === 'exiting';
  const isInactive = isExiting || status === 'cached';
  const inactiveProps = isInactive ? ({ inert: '' } as Record<string, string>) : {};
  const panelRef = useRef<HTMLDivElement>(null);
  const scrollRestoredRef = useRef(false);

  useLayoutEffect(() => {
    if (!ready || scrollRestoredRef.current || !panelRef.current) return;
    scrollRestoredRef.current = true;
    if (initialScrollTop) {
      panelRef.current.scrollTop = initialScrollTop;
    }
  }, [initialScrollTop, ready]);

  return (
    <div
      {...inactiveProps}
      ref={panelRef}
      id={settingsPanelId(tab)}
      data-settings-panel={tab}
      data-animate-panel={animateDirection}
      className={`settings-scroll-content is-${status}`}
      role="tabpanel"
      aria-labelledby={settingsTabId(tab)}
      aria-hidden={isInactive}
      tabIndex={isInactive ? -1 : 0}
      onTransitionEnd={event => {
        if (
          isExiting
          && event.target === event.currentTarget
          && event.propertyName === 'opacity'
        ) {
          onExitComplete(tab);
        }
      }}
      onScroll={event => {
        if (!scrollRestoredRef.current) return;
        const nextScrollTop = event.currentTarget.scrollTop;
        schedulePopupSceneCacheUpdate(prev => ({
          ...prev,
          setting: {
            ...prev.setting,
            scrollTopByTab: {
              ...prev.setting?.scrollTopByTab,
              [tab]: nextScrollTop,
            },
          },
        }));
      }}
    >
      {children}
    </div>
  );
};

interface SettingProps {
  surface: ExtensionSurface;
  active?: boolean;
  activeTab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  themeMode: ThemeMode;
  onThemeModeChange: (themeMode: ThemeMode) => void;
  seasonalMode?: SeasonalMode;
  onSeasonalModeChange?: (mode: SeasonalMode) => void;
  highlightSection?: SettingsGuideSection;
  decisionLogEnabled?: boolean;
  onDecisionLogEnabledChange: (enabled: boolean) => Promise<void>;
}

export const Setting = memo<SettingProps>(({
  surface,
  active = true,
  activeTab,
  onTabChange,
  themeMode,
  onThemeModeChange,
  seasonalMode = 'auto',
  onSeasonalModeChange,
  highlightSection,
  decisionLogEnabled,
  onDecisionLogEnabledChange,
}) => {
  const [form] = useForm<TabAssistantConfig['setting']>();
  const [defaultOptions, setDefaultOptions] = useState<Array<{ value: string; label: string }>>([]);
  const { language, setLanguage, t } = useI18n();
  const autoCloseEnabled = Form.useWatch('autoCloseEnabled', form);
  const watchedSeasonalMode = Form.useWatch('seasonalMode', form);
  const currentSeasonalMode: SeasonalMode = isSeasonalMode(watchedSeasonalMode) ? watchedSeasonalMode : seasonalMode;
  const activeAutoSeasonalTheme = useMemo(() => detectAutoSeasonalTheme(), []);
  const [savingDecisionLog, setSavingDecisionLog] = useState(false);
  const [clearingDecisionLog, setClearingDecisionLog] = useState(false);
  const [themeMotionEnabled, setThemeMotionEnabled] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<{ error: boolean; text: string }>();
  const initialScrollTopByTab = useMemo(() => readPopupSceneCache().setting?.scrollTopByTab, []);
  const isImportPage = new URLSearchParams(window.location.search).get('transfer') === 'import';
  const savedAutoCloseMinutesRef = useRef<number>(DEFAULT_AUTO_CLOSE_MINUTES);
  const pendingAutoCloseMinutesRef = useRef<number>();
  const autoCloseMinutesTimerRef = useRef<number>();
  const fallbackDefaultsRef = useRef({ language, seasonalMode, themeMode });
  fallbackDefaultsRef.current = { language, seasonalMode, themeMode };

  const clearAutoCloseMinutesTimer = useCallback(() => {
    if (autoCloseMinutesTimerRef.current !== undefined) {
      window.clearTimeout(autoCloseMinutesTimerRef.current);
      autoCloseMinutesTimerRef.current = undefined;
    }
  }, []);

  const persistSettingPatch = useCallback((patch: SettingPatch, reloadBackground = false) => {
    void settingsAutoSaver.save(patch, { reloadBackground }).catch(() => {
      message.error(t('aiApiSaveError'));
    });
  }, [t]);

  useEffect(() => () => {
    clearAutoCloseMinutesTimer();
    const pendingMinutes = pendingAutoCloseMinutesRef.current;
    if (pendingMinutes !== undefined && pendingMinutes !== savedAutoCloseMinutesRef.current) {
      savedAutoCloseMinutesRef.current = pendingMinutes;
      pendingAutoCloseMinutesRef.current = undefined;
      void settingsAutoSaver.save({ autoCloseMinutes: pendingMinutes }, { reloadBackground: true });
    }
  }, [clearAutoCloseMinutesTimer]);
  const reducedMotionQuery = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), []);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => reducedMotionQuery.matches);
  const [tabTransition, setTabTransition] = useState(() => (
    createTabTransitionState<SettingsTab>(activeTab)
  ));
  const panelViewportRef = useRef<HTMLDivElement>(null);
  const exitTimersRef = useRef<Map<SettingsTab, number>>(new Map());
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const wasActiveRef = useRef(active);
  const justActivatedPage = !wasActiveRef.current && active;
  wasActiveRef.current = active;
  const previousTabRef = useRef<SettingsTab>(activeTab);
  const enterDirectionRef = useRef<SettingsPanelEnterDirection>('from-right');
  if (previousTabRef.current !== activeTab) {
    enterDirectionRef.current = resolveSettingsPanelEnterDirection(previousTabRef.current, activeTab);
    previousTabRef.current = activeTab;
  }
  const enterDirection = enterDirectionRef.current;

  useEffect(() => {
    const updateReducedMotion = (event: MediaQueryListEvent) => setPrefersReducedMotion(event.matches);
    reducedMotionQuery.addEventListener('change', updateReducedMotion);
    return () => reducedMotionQuery.removeEventListener('change', updateReducedMotion);
  }, [reducedMotionQuery]);

  useEffect(() => () => {
    exitTimersRef.current.forEach(timer => window.clearTimeout(timer));
    exitTimersRef.current.clear();
  }, []);

  const finishPanelExit = useCallback((exitedTab: SettingsTab) => {
    const timer = exitTimersRef.current.get(exitedTab);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      exitTimersRef.current.delete(exitedTab);
    }
    setTabTransition(prev => cacheExitedTabPane(prev, exitedTab, activeTabRef.current));
  }, []);

  const renderedPanels = useMemo(
    () => resolveRenderedTabPanes(tabTransition, activeTab, prefersReducedMotion),
    [activeTab, prefersReducedMotion, tabTransition],
  );
  const shouldAnimateTabSwitch = !prefersReducedMotion
    && active
    && !justActivatedPage
    && (tabTransition.hasTransitioned || tabTransition.currentKey !== activeTab);
  const panelStateByTab = useMemo(
    () => new Map(renderedPanels.map(pane => [pane.key, pane] as const)),
    [renderedPanels],
  );

  useLayoutEffect(() => {
    if (prefersReducedMotion || !active || justActivatedPage) {
      exitTimersRef.current.forEach(timer => window.clearTimeout(timer));
      exitTimersRef.current.clear();
      setTabTransition(prev => activateTabPane(prev, activeTab, true));
      return;
    }

    const activeTimer = exitTimersRef.current.get(activeTab);
    if (activeTimer !== undefined) {
      window.clearTimeout(activeTimer);
      exitTimersRef.current.delete(activeTab);
    }

    if (!tabTransition.enteredKeys.includes(activeTab)) {
      const enteringNode = panelViewportRef.current?.querySelector<HTMLElement>(`[data-settings-panel="${activeTab}"]`);
      if (enteringNode) {
        void window.getComputedStyle(enteringNode).opacity;
      }
      setTabTransition(prev => activateTabPane(prev, activeTab, false));
    } else if (tabTransition.currentKey !== activeTab) {
      setTabTransition(prev => activateTabPane(prev, activeTab, false));
    }

    renderedPanels.forEach(pane => {
      if (pane.status !== 'exiting' || exitTimersRef.current.has(pane.key)) return;
      const timer = window.setTimeout(() => {
        finishPanelExit(pane.key);
      }, TAB_FADE_DURATION_MS + TAB_FADE_CLEANUP_BUFFER_MS);
      exitTimersRef.current.set(pane.key, timer);
    });
  }, [active, activeTab, finishPanelExit, justActivatedPage, prefersReducedMotion, renderedPanels, tabTransition.currentKey, tabTransition.enteredKeys]);

  const resolvePanelProps = (tab: SettingsTab) => {
    const pane = panelStateByTab.get(tab);
    const status: TabPaneStatus = pane?.status ?? (tab === activeTab ? 'active' : 'cached');
    return {
      status,
      animateDirection: pane?.animateTitle && shouldAnimateTabSwitch ? enterDirection : undefined,
      onExitComplete: finishPanelExit,
    };
  };

  const toggleDecisionLog = async (enabled: boolean) => {
    setSavingDecisionLog(true);
    try { await onDecisionLogEnabledChange(enabled); }
    catch { message.error(t('aiApiSaveError')); }
    finally { setSavingDecisionLog(false); }
  };

  const clearDecisionLog = async () => {
    setClearingDecisionLog(true);
    try { await requestClearAiDecisionLog(); message.success(t('decisionLogCleared')); }
    catch { message.error(t('decisionLogClearError')); }
    finally { setClearingDecisionLog(false); }
  };

  useEffect(() => {
    if (!highlightSection || settingsGuideTab(highlightSection) !== activeTab || !settingsLoaded) return;

    const frameId = window.requestAnimationFrame(() => {
      const panel = document.getElementById(settingsPanelId(activeTab));
      const target = panel?.querySelector<HTMLElement>('.is-guide-target');
      if (!panel || !target) return;
      panel.scrollTo({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        top: panel.scrollTop + target.getBoundingClientRect().top - panel.getBoundingClientRect().top,
      });
      target.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [activeTab, highlightSection, settingsLoaded]);

  const loadSettings = useCallback(async () => {
    const defaults = fallbackDefaultsRef.current;
    const response = canUseStorage() ? await chrome.storage.sync.get(StorageKeyEnum.SETTING) : undefined;
    const settings = response?.[StorageKeyEnum.SETTING] || { theme: defaults.themeMode, remove3w: false };
    const removeKeywordList = settings.removeKeywordList || ['www.'];
    const loadedAutoCloseMinutes = normalizeAutoCloseMinutes(
      settings.autoCloseMinutes,
      DEFAULT_AUTO_CLOSE_MINUTES,
    );
    clearAutoCloseMinutesTimer();
    pendingAutoCloseMinutesRef.current = undefined;
    savedAutoCloseMinutesRef.current = loadedAutoCloseMinutes;
    setDefaultOptions(removeKeywordList.map((value: string) => ({ value, label: value })));
    setThemeMotionEnabled(false);
    form.setFieldsValue({
      language: defaults.language,
      toolbarEntry: 'popup',
      autoCloseEnabled: false,
      ...settings,
      ...quickSearchAppearance(settings),
      autoCloseMinutes: loadedAutoCloseMinutes,
      theme: settings.theme || defaults.themeMode,
      seasonalMode: settings.seasonalMode ? normalizeSeasonalMode(settings) : defaults.seasonalMode,
      removeKeywordList,
    });
    setSettingsLoaded(true);
  }, [clearAutoCloseMinutesTimer, form]);

  useEffect(() => {
    void loadSettings().catch(error => console.error('Failed to load settings', error));
  }, [loadSettings]);

  const commitAutoCloseMinutes = useCallback(() => {
    if (!settingsLoaded || importing) return;
    clearAutoCloseMinutesTimer();
    pendingAutoCloseMinutesRef.current = undefined;
    const raw = form.getFieldValue('autoCloseMinutes');
    const normalized = normalizeAutoCloseMinutes(raw, savedAutoCloseMinutesRef.current);
    if (raw !== normalized) {
      form.setFieldsValue({ autoCloseMinutes: normalized });
    }
    if (normalized !== savedAutoCloseMinutesRef.current) {
      savedAutoCloseMinutesRef.current = normalized;
      persistSettingPatch({ autoCloseMinutes: normalized }, true);
    }
  }, [clearAutoCloseMinutesTimer, form, importing, persistSettingPatch, settingsLoaded]);

  const exportSetting = async () => {
    commitAutoCloseMinutes();
    await settingsAutoSaver.flush();
    const storage = canUseStorage()
      ? await chrome.storage.sync.get([StorageKeyEnum.RULES, StorageKeyEnum.SETTING])
      : {};
    const blob = new Blob([JSON.stringify(storage, null, 2)], { type: 'application/json' });
    FileSaver.saveAs(blob, 'tab-assistant-setting.json');
    message.success(t('settingsSaved'));
  };

  const importSetting = async () => {
    if (importing) return;
    setImporting(true);
    setImportStatus(undefined);
    let refreshSettings = false;
    try {
      if (await openSettingsImportPage(surface, window.location.search)) return;
      const file = await chooseSettingsFile();
      if (!file) return;
      const data = await importSettingsFile(file);
      refreshSettings = Boolean(data.TA_SETTING);
      const importedLanguage = data.TA_SETTING?.language;
      const importedTheme = data.TA_SETTING?.theme;
      if (importedLanguage) setLanguage(importedLanguage);
      if (importedTheme === 'system' || importedTheme === 'light' || importedTheme === 'dark') onThemeModeChange(importedTheme);
      if (isSeasonalMode(data.TA_SETTING?.seasonalMode) || typeof data.TA_SETTING?.seasonalDecorEnabled === 'boolean') {
        onSeasonalModeChange?.(normalizeSeasonalMode(data.TA_SETTING));
      }
      const text = t('settingsImportSuccess');
      setImportStatus({ error: false, text });
      message.success(text);
    } catch (error) {
      let text = t('settingsImportFailed');
      if (error instanceof SettingsTransferError) {
        if (error.code === 'format' || error.code === 'regexp') text = t('settingsImportInvalidField', { field: error.field });
        else if (error.code === 'json') text = t('settingsImportInvalidJson');
        else if (error.code === 'size') text = t('settingsImportTooLarge');
        else if (error.code === 'read') text = t('settingsImportReadFailed');
        else if (error.code === 'save') text = t('settingsImportSaveFailed');
        else if (error.code === 'apply') {
          text = t('settingsImportApplyFailed');
          refreshSettings = true;
        }
      }
      setImportStatus({ error: true, text });
      message.error(text);
    } finally {
      if (refreshSettings) await loadSettings().catch(error => console.error('Failed to refresh imported settings', error));
      setImporting(false);
    }
  };

  const handleValuesChange = useCallback((
    changedValues: Partial<Record<keyof TabAssistantConfig['setting'], unknown>>,
  ) => {
    if (!settingsLoaded || importing) return;

    const {
      patch,
      reloadBackground,
      autoCloseMinutesChanged,
      autoCloseMinutesValue,
    } = resolveImmediateSettingChange(changedValues);

    if (patch) {
      if (patch.language) setLanguage(patch.language);
      if (patch.theme) onThemeModeChange(patch.theme);
      if (patch.seasonalMode) onSeasonalModeChange?.(patch.seasonalMode);
      if (patch.removeKeywordList) {
        setDefaultOptions(patch.removeKeywordList.map(value => ({ value, label: value })));
      }
      persistSettingPatch(patch, reloadBackground);
    }

    if (autoCloseMinutesChanged) {
      clearAutoCloseMinutesTimer();
      if (
        isValidAutoCloseMinutes(autoCloseMinutesValue)
        && autoCloseMinutesValue !== savedAutoCloseMinutesRef.current
      ) {
        pendingAutoCloseMinutesRef.current = autoCloseMinutesValue;
        autoCloseMinutesTimerRef.current = window.setTimeout(() => {
          autoCloseMinutesTimerRef.current = undefined;
          pendingAutoCloseMinutesRef.current = undefined;
          if (autoCloseMinutesValue !== savedAutoCloseMinutesRef.current) {
            savedAutoCloseMinutesRef.current = autoCloseMinutesValue;
            persistSettingPatch({ autoCloseMinutes: autoCloseMinutesValue }, true);
          }
        }, AUTO_CLOSE_SAVE_DEBOUNCE_MS);
      } else {
        pendingAutoCloseMinutesRef.current = undefined;
      }
    }
  }, [
    clearAutoCloseMinutesTimer,
    importing,
    onSeasonalModeChange,
    onThemeModeChange,
    persistSettingPatch,
    setLanguage,
    settingsLoaded,
  ]);

  return (
    <section className="popup-screen tab-assistant-setting">
      <PageHeader
        title={t('tabSettings')}
        actions={(
          <>
            <Tooltip title={t(surface === 'popup' && !isImportPage ? 'settingsImportOpenPageHint' : 'importRulesSettings')}>
              <Button icon={<ImportOutlined />} aria-label={t('importRulesSettings')} loading={importing} onClick={() => void importSetting()}>
                {t('importSettings')}
              </Button>
            </Tooltip>
            <Tooltip title={t('exportRulesSettings')}>
              <Button icon={<ExportOutlined />} aria-label={t('exportRulesSettings')} disabled={importing} onClick={() => void exportSetting()}>
                {t('exportSettings')}
              </Button>
            </Tooltip>
          </>
        )}
      />

      {importStatus ? (
        <p className={`settings-transfer-status${importStatus.error ? ' is-error' : ''}`} role={importStatus.error ? 'alert' : 'status'}>{importStatus.text}</p>
      ) : isImportPage && <p className="settings-transfer-hint">{t('settingsImportPageHint')}</p>}

      <Form form={form} layout="vertical" onValuesChange={handleValuesChange} className="settings-form">
        <div className="settings-body">
          <SettingsTabs activeTab={activeTab} onChange={onTabChange} showDecisionLog={FEATURE_FLAGS.aiGrouping} />

          <div ref={panelViewportRef} className="settings-panel-viewport">
            {panelStateByTab.has('appearance') && (
              <SettingsPanel tab="appearance" {...resolvePanelProps('appearance')} ready={settingsLoaded} initialScrollTop={initialScrollTopByTab?.appearance}>
                <section
                  className={`settings-section appearance-setting${highlightSection === 'appearance' ? ' is-guide-target' : ''}`}
                  tabIndex={-1}
                  aria-labelledby="appearance-setting-heading"
                >
                  <h2 id="appearance-setting-heading"><span />{t('languageSection')}</h2>

                  <div className="settings-preferences-grid">
                    <ConfigProvider theme={{ token: { motion: themeMotionEnabled } }}>
                      <Form.Item
                        label={t('themeSetting')}
                        name="theme"
                        extra={t('themeSettingExtra')}
                      >
                        <ThemeSegmented
                          ready={settingsLoaded}
                          block
                          onChange={() => setThemeMotionEnabled(true)}
                          options={themeOptions.map(option => ({
                            value: option.value,
                            label: t(option.labelKey),
                          }))}
                        />
                      </Form.Item>
                    </ConfigProvider>

                    <Form.Item
                      label={t('languageSetting')}
                      name="language"
                      extra={t('languageSettingExtra')}
                    >
                      <Segmented
                        block
                        options={languageOptions.map(option => ({
                          value: option.value,
                          label: t(option.labelKey),
                        }))}
                      />
                    </Form.Item>

                    <Form.Item
                      className="toolbar-entry-setting"
                      label={t('toolbarEntrySetting')}
                      name="toolbarEntry"
                      extra={t('toolbarEntrySettingExtra')}
                    >
                      <Segmented
                        block
                        options={toolbarEntryOptions.map(option => ({
                          value: option.value,
                          label: t(option.labelKey),
                        }))}
                      />
                    </Form.Item>

                    <Form.Item
                      className="seasonal-theme-setting"
                      label={t('seasonalThemeSetting')}
                      name="seasonalMode"
                      extra={(
                        <>
                          <span>{t('seasonalThemeSettingExtra')}</span>
                          {currentSeasonalMode === 'auto' && (
                            <span className="seasonal-auto-schedule">
                              {autoSeasonalSchedules.map(item => (
                                <span
                                  key={item.theme}
                                  className={`seasonal-auto-schedule-item is-${item.theme}${activeAutoSeasonalTheme === item.theme ? ' is-current' : ''}`}
                                >
                                  {t(item.labelKey)}
                                </span>
                              ))}
                            </span>
                          )}
                        </>
                      )}
                    >
                      <Select
                        popupClassName="seasonal-theme-select-dropdown"
                        options={seasonalModeOptions.map(option => ({
                          value: option.value,
                          label: (
                            <span className="seasonal-select-option-label">
                              <span className={`seasonal-select-dot is-${option.value}`} aria-hidden="true" />
                              <span>{t(option.labelKey)}</span>
                            </span>
                          ),
                        }))}
                      />
                    </Form.Item>
                  </div>
                </section>
              </SettingsPanel>
            )}

            {panelStateByTab.has('search') && (
              <SettingsPanel tab="search" {...resolvePanelProps('search')} ready={settingsLoaded} initialScrollTop={initialScrollTopByTab?.search}>
                <QuickSearchSettings active={active && activeTab === 'search'} highlightSection={highlightSection} />
              </SettingsPanel>
            )}

            {panelStateByTab.has('titles') && (
              <SettingsPanel tab="titles" {...resolvePanelProps('titles')} ready={settingsLoaded} initialScrollTop={initialScrollTopByTab?.titles}>
                <PageTitleSettings active={active && activeTab === 'titles'} />
              </SettingsPanel>
            )}

            {panelStateByTab.has('groupNaming') && (
              <SettingsPanel tab="groupNaming" {...resolvePanelProps('groupNaming')} ready={settingsLoaded} initialScrollTop={initialScrollTopByTab?.groupNaming}>
                <section className="settings-section">
                  <h2><span />{t('groupNamingSection')}</h2>

                  <Form.Item
                    label={t('groupNameIgnoreWords')}
                    name="removeKeywordList"
                    extra={t('groupNameIgnoreWordsExtra')}
                  >
                    <Select
                      allowClear
                      open={false}
                      mode="tags"
                      placeholder={t('ignoreWordsPlaceholder')}
                      options={defaultOptions}
                    />
                  </Form.Item>
                </section>
              </SettingsPanel>
            )}

            {panelStateByTab.has('autoClose') && (
              <SettingsPanel tab="autoClose" {...resolvePanelProps('autoClose')} ready={settingsLoaded} initialScrollTop={initialScrollTopByTab?.autoClose}>
                <section className="settings-section auto-close-setting" aria-labelledby="auto-close-setting-heading">
                  <h2 id="auto-close-setting-heading"><span />{t('autoCloseSection')}</h2>

                  <Form.Item
                    className="auto-close-enable-setting"
                    label={t('autoCloseEnableSetting')}
                    name="autoCloseEnabled"
                    valuePropName="checked"
                    extra={<>{t('autoCloseEnableSettingExtra')}<br />{t('autoCloseLockSettingExtra')}</>}
                  >
                    <Switch />
                  </Form.Item>

                  <Form.Item
                    label={t('autoCloseTimeoutSetting')}
                    name="autoCloseMinutes"
                    extra={t('autoCloseTimeoutSettingExtra')}
                  >
                    <InputNumber
                      min={1}
                      max={AUTO_CLOSE_MAX_MINUTES}
                      precision={0}
                      disabled={!autoCloseEnabled}
                      addonAfter={t('minutesUnit')}
                      onBlur={commitAutoCloseMinutes}
                      onPressEnter={event => {
                        event.preventDefault();
                        commitAutoCloseMinutes();
                      }}
                    />
                  </Form.Item>
                </section>
              </SettingsPanel>
            )}

            {FEATURE_FLAGS.aiGrouping && panelStateByTab.has('decisionLog') && (
              <SettingsPanel tab="decisionLog" {...resolvePanelProps('decisionLog')} ready={settingsLoaded} initialScrollTop={initialScrollTopByTab?.decisionLog}>
                <section className="settings-section decision-log-setting">
                  <h2><span />{t('decisionLogSection')}</h2>
                  <Form.Item label={t('decisionLogEnableSetting')} extra={t('decisionLogEnableSettingExtra')}>
                    <div className="decision-log-controls">
                      <Switch
                        aria-label={t('decisionLogEnableSetting')}
                        checked={decisionLogEnabled === true}
                        disabled={decisionLogEnabled === undefined || savingDecisionLog}
                        loading={savingDecisionLog}
                        onChange={enabled => void toggleDecisionLog(enabled)}
                      />
                      <Button icon={<DeleteOutlined />} loading={clearingDecisionLog} onClick={() => void clearDecisionLog()}>
                        {t('decisionLogClearExisting')}
                      </Button>
                    </div>
                  </Form.Item>
                </section>
              </SettingsPanel>
            )}
          </div>
        </div>
      </Form>
    </section>
  );
});

export default Setting;
