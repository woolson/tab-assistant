import React, { useLayoutEffect, useRef } from 'react';
import { useI18n } from '@/common/i18n';
import { FrameResizeObserver } from '../frameResizeObserver';
import { resolveOrderedTabEnterDirection, type TabEnterDirection } from '../tabTransition';

const tabs = [
  { key: 'appearance', labelKey: 'settingsGeneralTab' },
  { key: 'search', labelKey: 'quickSearchTitle' },
  { key: 'titles', labelKey: 'pageTitleTab' },
  { key: 'groupNaming', labelKey: 'settingsGroupingTab' },
  { key: 'autoClose', labelKey: 'settingsAutoCloseTab' },
  { key: 'decisionLog', labelKey: 'decisionLogSection' },
] as const;

export type SettingsTab = typeof tabs[number]['key'];
export type SettingsGuideSection = 'appearance' | 'search' | 'pageIndex' | 'titles';
export type SettingsPanelEnterDirection = TabEnterDirection;

const SETTINGS_TAB_ORDER: readonly SettingsTab[] = tabs.map(tab => tab.key);

export const settingsGuideTab = (section: SettingsGuideSection): SettingsTab => section === 'pageIndex' ? 'search' : section;
export const settingsTabIndex = (tab: SettingsTab) => tabs.findIndex(item => item.key === tab);
export const resolveSettingsPanelEnterDirection = (
  previousTab: SettingsTab,
  nextTab: SettingsTab,
): SettingsPanelEnterDirection => resolveOrderedTabEnterDirection(SETTINGS_TAB_ORDER, previousTab, nextTab);
export const settingsTabId = (tab: SettingsTab) => `settings-tab-${tab}`;
export const settingsPanelId = (tab: SettingsTab) => `settings-panel-${tab}`;

interface SettingsTabsProps {
  activeTab: SettingsTab;
  onChange: (tab: SettingsTab) => void;
  showDecisionLog: boolean;
}

const SettingsTabs: React.FC<SettingsTabsProps> = ({ activeTab, onChange, showDecisionLog }) => {
  const { language, t } = useI18n();
  const visibleTabs = showDecisionLog ? tabs : tabs.filter(tab => tab.key !== 'decisionLog');
  const tabListRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLSpanElement>(null);
  const sliderBounds = useRef<{ left: number; width: number }>();

  useLayoutEffect(() => {
    const tabList = tabListRef.current;
    const slider = sliderRef.current;
    if (!tabList || !slider) return;

    const alignSlider = () => {
      const selected = tabList.querySelector<HTMLButtonElement>('[aria-selected="true"]');
      if (!selected) return;
      const { offsetLeft: left, offsetWidth: width } = selected;
      const previous = sliderBounds.current;
      if (previous?.left === left && previous.width === width) return;

      slider.style.width = `${width}px`;
      slider.style.transform = `translate3d(${left}px, 0, 0)`;
      slider.hidden = false;
      sliderBounds.current = { left, width };
    };

    alignSlider();
    const observer = new FrameResizeObserver(alignSlider);
    observer.observe(tabList);
    tabList.querySelectorAll('[role="tab"]').forEach(tab => observer.observe(tab));
    return () => observer.disconnect();
  }, [activeTab, language, showDecisionLog]);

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
    <div ref={tabListRef} className="settings-tabs" role="tablist" aria-label={t('navSettings')} aria-orientation="horizontal" onKeyDown={onKeyDown}>
      <span ref={sliderRef} className="settings-tab-slider" aria-hidden="true" hidden />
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
