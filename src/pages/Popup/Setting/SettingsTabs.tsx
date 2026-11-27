import React from 'react';
import { useI18n } from '@/common/i18n';

const tabs = [
  { key: 'appearance', labelKey: 'settingsGeneralTab' },
  { key: 'search', labelKey: 'quickSearchTitle' },
  { key: 'groupNaming', labelKey: 'settingsGroupingTab' },
  { key: 'autoClose', labelKey: 'settingsAutoCloseTab' },
  { key: 'decisionLog', labelKey: 'decisionLogSection' },
] as const;

export type SettingsTab = typeof tabs[number]['key'];

export const settingsTabId = (tab: SettingsTab) => `settings-tab-${tab}`;
export const settingsPanelId = (tab: SettingsTab) => `settings-panel-${tab}`;

interface SettingsTabsProps {
  activeTab: SettingsTab;
  onChange: (tab: SettingsTab) => void;
  showDecisionLog: boolean;
}

const SettingsTabs: React.FC<SettingsTabsProps> = ({ activeTab, onChange, showDecisionLog }) => {
  const { t } = useI18n();
  const visibleTabs = showDecisionLog ? tabs : tabs.filter(tab => tab.key !== 'decisionLog');

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const current = visibleTabs.findIndex(tab => tab.key === activeTab);
    const last = visibleTabs.length - 1;
    let next: number;

    switch (event.key) {
      case 'ArrowLeft': next = (current + last) % visibleTabs.length; break;
      case 'ArrowRight': next = (current + 1) % visibleTabs.length; break;
      case 'Home': next = 0; break;
      case 'End': next = last; break;
      default: return;
    }

    event.preventDefault();
    const tab = visibleTabs[next].key;
    onChange(tab);
    event.currentTarget.querySelector<HTMLButtonElement>(`#${settingsTabId(tab)}`)?.focus();
  };

  return (
    <div className="settings-tabs" role="tablist" aria-label={t('navSettings')} aria-orientation="horizontal" onKeyDown={onKeyDown}>
      {visibleTabs.map(({ key, labelKey }) => (
        <button
          key={key}
          id={settingsTabId(key)}
          className="settings-tab"
          type="button"
          role="tab"
          aria-selected={activeTab === key}
          aria-controls={settingsPanelId(key)}
          tabIndex={activeTab === key ? 0 : -1}
          onClick={() => onChange(key)}
        >
          {t(labelKey)}
        </button>
      ))}
    </div>
  );
};

export default SettingsTabs;
