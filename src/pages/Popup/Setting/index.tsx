import React, { memo, useCallback, useEffect, useState } from 'react';
import { Button, ConfigProvider, Form, InputNumber, message, Segmented, Select, Switch, Tooltip } from 'antd';
import { useForm } from 'antd/es/form/Form';
import { DeleteOutlined, ExportOutlined, ImportOutlined } from '@ant-design/icons';
import FileSaver from 'file-saver';
import PageHeader from '../PageHeader';
import type { ExtensionSurface } from '../index';
import { DEFAULT_AUTO_CLOSE_MINUTES, EventNameEnum, StorageKeyEnum } from '@/common/const';
import { FEATURE_FLAGS } from '@/common/features';
import { TabAssistantConfig, ThemeMode, ToolbarEntryMode } from '@/pages/Background/types';
import { languageOptions, TranslationKey, useI18n } from '@/common/i18n';
import { requestClearAiDecisionLog } from '@/pages/Background/aiDecisionLog';
import QuickSearchSettings from './QuickSearchSettings';
import PageTitleSettings from './PageTitleSettings';
import SettingsTabs, { settingsGuideTab, settingsPanelId, settingsTabId, settingsTabIndex, type SettingsGuideSection, type SettingsTab } from './SettingsTabs';
import { quickSearchAppearance } from '@/common/quickSearchAppearance';
import { chooseSettingsFile, importSettingsFile, openSettingsImportPage, SettingsTransferError } from '@/common/settingsTransfer';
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

const ThemeSegmented = ({ ready, ...props }: React.ComponentProps<typeof Segmented> & { ready: boolean }) => (
  ready ? <Segmented {...props} /> : <div className="settings-theme-placeholder" aria-hidden="true" />
);

const SettingsPanel: React.FC<{ tab: SettingsTab; activeTab: SettingsTab }> = ({ tab, activeTab, children }) => {
  const isActive = activeTab === tab;
  const inactiveProps = isActive ? {} : { inert: '' };
  return (
    <div
      {...inactiveProps}
      id={settingsPanelId(tab)}
      className="settings-scroll-content"
      role="tabpanel"
      aria-labelledby={settingsTabId(tab)}
      aria-hidden={!isActive}
      tabIndex={isActive ? 0 : -1}
    >
      {children}
    </div>
  );
};

interface SettingProps {
  surface: ExtensionSurface;
  activeTab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  themeMode: ThemeMode;
  onThemeModeChange: (themeMode: ThemeMode) => void;
  highlightSection?: SettingsGuideSection;
  decisionLogEnabled?: boolean;
  onDecisionLogEnabledChange: (enabled: boolean) => Promise<void>;
}

export const Setting = memo<SettingProps>(({
  surface,
  activeTab,
  onTabChange,
  themeMode,
  onThemeModeChange,
  highlightSection,
  decisionLogEnabled,
  onDecisionLogEnabledChange,
}) => {
  const [form] = useForm<TabAssistantConfig['setting']>();
  const [defaultOptions, setDefaultOptions] = useState<Array<{ value: string; label: string }>>([]);
  const { language, setLanguage, t } = useI18n();
  const autoCloseEnabled = Form.useWatch('autoCloseEnabled', form);
  const [savingDecisionLog, setSavingDecisionLog] = useState(false);
  const [clearingDecisionLog, setClearingDecisionLog] = useState(false);
  const [themeMotionEnabled, setThemeMotionEnabled] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<{ error: boolean; text: string }>();
  const isImportPage = new URLSearchParams(window.location.search).get('transfer') === 'import';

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
    const response = canUseStorage() ? await chrome.storage.sync.get(StorageKeyEnum.SETTING) : undefined;
    const settings = response?.[StorageKeyEnum.SETTING] || { theme: themeMode, remove3w: false };
    const removeKeywordList = settings.removeKeywordList || ['www.'];
    setDefaultOptions(removeKeywordList.map((value: string) => ({ value, label: value })));
    setThemeMotionEnabled(false);
    form.setFieldsValue({
      language,
      toolbarEntry: 'popup',
      autoCloseEnabled: false,
      autoCloseMinutes: DEFAULT_AUTO_CLOSE_MINUTES,
      ...settings,
      ...quickSearchAppearance(settings),
      theme: settings.theme || themeMode,
      removeKeywordList,
    });
    setSettingsLoaded(true);
  }, [form, language, themeMode]);

  useEffect(() => {
    void loadSettings().catch(error => console.error('Failed to load settings', error));
  }, [loadSettings]);

  const exportSetting = async () => {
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

  const onFinish = useCallback(async (formValue: TabAssistantConfig['setting']) => {
    try {
      if (canUseStorage()) {
        const current = await chrome.storage.sync.get(StorageKeyEnum.SETTING);
        await chrome.storage.sync.set({ [StorageKeyEnum.SETTING]: {
          ...current[StorageKeyEnum.SETTING], ...formValue,
          autoCloseMinutes: formValue.autoCloseMinutes || DEFAULT_AUTO_CLOSE_MINUTES,
        } });
      }
      if (formValue.language) setLanguage(formValue.language);
      onThemeModeChange(formValue.theme || 'system');
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        chrome.runtime.sendMessage(EventNameEnum.RELOAD_RULE, () => void chrome.runtime.lastError);
      }
      message.success(t('settingsSaved'));
    } catch { message.error(t('aiApiSaveError')); }
  }, [onThemeModeChange, setLanguage, t]);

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

      <Form form={form} layout="vertical" onFinish={onFinish} className="settings-form">
        <div className="settings-body">
          <SettingsTabs activeTab={activeTab} onChange={onTabChange} showDecisionLog={FEATURE_FLAGS.aiGrouping} />

          <div className="settings-panel-viewport">
            <div
              className="settings-panel-track"
              style={{ transform: `translate3d(${-settingsTabIndex(activeTab) * 100}%, 0, 0)` }}
            >
              <SettingsPanel tab="appearance" activeTab={activeTab}>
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
                  </div>
                </section>
              </SettingsPanel>

              <SettingsPanel tab="search" activeTab={activeTab}>
                <QuickSearchSettings highlightSection={highlightSection} />
              </SettingsPanel>

              <SettingsPanel tab="titles" activeTab={activeTab}>
                <PageTitleSettings active={activeTab === 'titles'} />
              </SettingsPanel>

              <SettingsPanel tab="groupNaming" activeTab={activeTab}>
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

              <SettingsPanel tab="autoClose" activeTab={activeTab}>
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
                      max={7 * 24 * 60}
                      precision={0}
                      disabled={!autoCloseEnabled}
                      addonAfter={t('minutesUnit')}
                    />
                  </Form.Item>
                </section>
              </SettingsPanel>

              {FEATURE_FLAGS.aiGrouping && (
                <SettingsPanel tab="decisionLog" activeTab={activeTab}>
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
        </div>

        {activeTab !== 'titles' && <div className="settings-footer">
          <span>{t('settingsSyncHint')}</span>
          <Button htmlType="submit" type="primary" disabled={!settingsLoaded || savingDecisionLog || importing}>{t('saveSettings')}</Button>
        </div>}
      </Form>
    </section>
  );
});

export default Setting;
