import React, { useLayoutEffect, useRef } from 'react';
import { message } from 'antd';
import { QUICK_SEARCH_TOGGLE, requestQuickSearch } from '@/common/quickSearch';
import Logo from '@/assets/img/icon.svg';
import {
  SeasonalBrandAccents,
  SeasonalCornerStage,
} from '@/common/SeasonalCrystal';
import { useI18n } from '@/common/i18n';
import { FrameResizeObserver } from '../frameResizeObserver';
import BrandWordmark from './BrandWordmark';
import NavigationIcon from './NavigationIcon';

export type PopupPageKey = 'tabOverview' | 'bookmarks' | 'rules' | 'setting' | 'logs' | 'about';

export const POPUP_PAGE_ORDER: readonly PopupPageKey[] = [
  'tabOverview',
  'bookmarks',
  'rules',
  'setting',
  'logs',
  'about',
];

interface HeaderProps {
  activeKey: PopupPageKey;
  onChange: (key: PopupPageKey) => void;
  onPreload?: (key: PopupPageKey) => void;
  surface?: 'popup' | 'sidepanel';
  showDecisionLog?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  activeKey,
  onChange,
  onPreload,
  surface = 'popup',
  showDecisionLog = false,
}) => {
  const { language, t } = useI18n();
  const navigationRef = useRef<HTMLElement>(null);
  const selectionRef = useRef<HTMLSpanElement>(null);
  const selectionBounds = useRef<{ left: number; top: number; width: number; height: number }>();

  useLayoutEffect(() => {
    const navigation = navigationRef.current;
    const selection = selectionRef.current;
    if (!navigation || !selection) return;

    const alignSelection = (animate: boolean) => {
      const button = navigation.querySelector<HTMLButtonElement>('button[aria-current="page"]');
      if (!button) return;
      const next = { left: button.offsetLeft, top: button.offsetTop, width: button.offsetWidth, height: button.offsetHeight };
      const previous = selectionBounds.current;
      if (previous && previous.left === next.left && previous.top === next.top && previous.width === next.width && previous.height === next.height) return;

      selection.dataset.animate = String(animate && Boolean(previous));
      selection.style.transform = `translate3d(${next.left}px, ${next.top}px, 0)`;
      selection.style.width = `${next.width}px`;
      selection.style.height = `${next.height}px`;
      selection.hidden = false;
      selectionBounds.current = next;
    };

    alignSelection(true);
    const observer = new FrameResizeObserver(() => alignSelection(false));
    observer.observe(navigation, { box: 'border-box' });
    navigation.querySelectorAll('button').forEach(button => observer.observe(button, { box: 'border-box' }));
    return () => observer.disconnect();
  }, [activeKey, showDecisionLog, surface, language]);

  const quickSearch = () => {
    void requestQuickSearch(QUICK_SEARCH_TOGGLE).then(response => {
      if (!response.ok) message.error(t('quickSearchUnavailable'));
    }).catch(() => message.error(t('quickSearchUnavailable')));
  };
  const items = [
    { key: 'tabOverview' as const, label: t('navTabs') },
    { key: 'bookmarks' as const, label: t('navBookmarks') },
    { key: 'rules' as const, label: t('navRules') },
    { key: 'setting' as const, label: t('navSettings') },
    ...(showDecisionLog ? [{ key: 'logs' as const, label: t('navLogs') }] : []),
    { key: 'about' as const, label: t('navAbout') },
  ];

  const navigation = (
    <nav ref={navigationRef} className="popup-navigation" aria-label={t('appTitle')}>
      <span ref={selectionRef} className="popup-navigation-selection" aria-hidden="true" hidden>
        {surface === 'popup' && <span key={activeKey} className="popup-navigation-selection-wash" />}
      </span>
      {items.map(item => (
        <button
          key={item.key}
          type="button"
          className={`popup-navigation-item${activeKey === item.key ? ' is-active' : ''}`}
          onClick={() => onChange(item.key)}
          onMouseEnter={() => onPreload?.(item.key)}
          onFocus={() => onPreload?.(item.key)}
          aria-current={activeKey === item.key ? 'page' : undefined}
        >
          <span className="popup-navigation-icon" aria-hidden="true"><NavigationIcon name={item.key} /></span>
          <span className="popup-navigation-label">{item.label}</span>
        </button>
      ))}
    </nav>
  );

  if (surface === 'sidepanel') {
    return (
      <header className="sidepanel-header">
        <div className="sidepanel-header-main">
          <div className="sidepanel-brand">
            <span className="sidepanel-brand-logo-wrap">
              <img src={Logo} alt="" className="sidepanel-brand-logo" />
              <SeasonalBrandAccents />
            </span>
            <BrandWordmark className="sidepanel-brand-name" />
          </div>
          <button type="button" className="sidepanel-quick-search" onClick={quickSearch} title={t('quickSearchTitle')} aria-label={t('quickSearchTitle')}>
            <NavigationIcon name="search" />
          </button>
        </div>

        {navigation}
      </header>
    );
  }

  return (
    <aside
      className="popup-sidebar"
      aria-label={t('appTitle')}
    >
      <div className="popup-brand">
        <span className="popup-brand-logo-wrap">
          <img src={Logo} alt="" className="popup-brand-logo" />
          <SeasonalBrandAccents />
        </span>
        <BrandWordmark className="popup-brand-name" />
      </div>

      {navigation}
      <SeasonalCornerStage variant="sidebar" />
    </aside>
  );
}

export default Header
