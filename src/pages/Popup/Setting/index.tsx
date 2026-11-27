import React, { memo, useCallback, useEffect, useState } from 'react';
import { Button, Form, InputNumber, message, Segmented, Select, Switch } from 'antd';
import { useForm } from 'antd/es/form/Form';
import { DeleteOutlined } from '@ant-design/icons';
import PageHeader from '../PageHeader';
import { DEFAULT_AUTO_CLOSE_MINUTES, EventNameEnum, StorageKeyEnum } from '@/common/const';
import { TabAssistantConfig, ThemeMode, ToolbarEntryMode } from '@/pages/Background/types';
import { languageOptions, TranslationKey, useI18n } from '@/common/i18n';
import { requestClearAiDecisionLog } from '@/pages/Background/aiDecisionLog';
import QuickSearchSettings from './QuickSearchSettings';
import SettingsTabs, { settingsPanelId, settingsTabId, type SettingsTab } from './SettingsTabs';
import { quickSearchAppearance } from '@/common/quickSearchAppearance';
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

const SettingsPanel: React.FC<{ tab: SettingsTab; activeTab: SettingsTab }> = ({ tab, activeTab, children }) => (
  <div
    id={settingsPanelId(tab)}
    className="settings-scroll-content"
    role="tabpanel"
    aria-labelledby={settingsTabId(tab)}
    hidden={activeTab !== tab}
    tabIndex={activeTab === tab ? 0 : -1}
  >
    {children}
  </div>
);

interface SettingProps {
  activeTab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  themeMode: ThemeMode;
  onThemeModeChange: (themeMode: ThemeMode) => void;
  highlightToolbarEntry?: boolean;
  decisionLogEnabled?: boolean;
  onDecisionLogEnabledChange: (enabled: boolean) => Promise<void>;
}

export const Setting = memo<SettingProps>(({
  activeTab,
  onTabChange,
  themeMode,
  onThemeModeChange,
  highlightToolbarEntry = false,
  decisionLogEnabled,
  onDecisionLogEnabledChange,
}) => {
  const [form] = useForm<TabAssistantConfig['setting']>();
  const [defaultOptions, setDefaultOptions] = useState<Array<{ value: string; label: string }>>([]);
  const { language, setLanguage, t } = useI18n();
  const autoCloseEnabled = Form.useWatch('autoCloseEnabled', form);
  const [savingDecisionLog, setSavingDecisionLog] = useState(false);
  const [clearingDecisionLog, setClearingDecisionLog] = useState(false);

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
    if (!highlightToolbarEntry || activeTab !== 'appearance') return;

    const frameId = window.requestAnimationFrame(() => {
      document.querySelector('.toolbar-entry-setting')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [activeTab, highlightToolbarEntry]);

  useEffect(() => {
    const loadSettings = async () => {
      if (!canUseStorage()) {
        const previewSettings = {
          ...quickSearchAppearance(),
          language,
          theme: themeMode,
          toolbarEntry: 'popup' as const,
          remove3w: false,
          removeKeywordList: ['www.'],
          autoCloseEnabled: false,
          autoCloseMinutes: DEFAULT_AUTO_CLOSE_MINUTES,
        };
        form.setFieldsValue(previewSettings);
        setDefaultOptions([{ value: 'www.', label: 'www.' }]);
        return;
      }

      const response = await chrome.storage.sync.get([StorageKeyEnum.SETTING]);
      const settings = response?.[StorageKeyEnum.SETTING] || {};
      const removeKeywordList = settings.removeKeywordList || ['www.'];
      setDefaultOptions(removeKeywordList.map((value: string) => ({ value, label: value })));
      form.setFieldsValue({
        language,
        toolbarEntry: 'popup',
        autoCloseEnabled: false,
        autoCloseMinutes: DEFAULT_AUTO_CLOSE_MINUTES,
        ...settings,
        ...quickSearchAppearance(settings),
        removeKeywordList,
      });
    };

    loadSettings();
  }, [form, language, themeMode]);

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
      <PageHeader title={t('tabSettings')} />

      <Form form={form} layout="vertical" onFinish={onFinish} className="settings-form">
        <div className="settings-body">
          <SettingsTabs activeTab={activeTab} onChange={onTabChange} showDecisionLog />

          <SettingsPanel tab="appearance" activeTab={activeTab}>
            <section className="settings-section">
              <h2><span />{t('languageSection')}</h2>

              <div className="settings-preferences-grid">
                <Form.Item
                  label={t('themeSetting')}
                  name="theme"
                  extra={t('themeSettingExtra')}
                >
                  <Segmented
                    block
                    options={themeOptions.map(option => ({
                      value: option.value,
                      label: t(option.labelKey),
                    }))}
                  />
                </Form.Item>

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
                  className={`toolbar-entry-setting${highlightToolbarEntry ? ' is-guide-target' : ''}`}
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
            <QuickSearchSettings />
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
            <section className="settings-section">
              <h2><span />{t('autoCloseSection')}</h2>

              <Form.Item
                className="auto-close-enable-setting"
                label={t('autoCloseEnableSetting')}
                name="autoCloseEnabled"
                valuePropName="checked"
                extra={t('autoCloseEnableSettingExtra')}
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
        </div>

        <div className="settings-footer">
          <span>{t('settingsSyncHint')}</span>
          <Button htmlType="submit" type="primary" disabled={savingDecisionLog}>{t('saveSettings')}</Button>
        </div>
      </Form>
    </section>
  );
});

export default Setting;
