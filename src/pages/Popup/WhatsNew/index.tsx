import React, { useRef, useState } from 'react';
import { Button, Modal } from 'antd';
import { ArrowRightOutlined } from '@ant-design/icons';
import { CURRENT_RELEASE } from '@/common/releaseNotes';
import { useI18n, type TranslationKey } from '@/common/i18n';
import SemanticSearchLight from '@/assets/img/updates/semantic-search-180.webp';
import SemanticSearchDark from '@/assets/img/updates/semantic-search-180-dark.webp';
import PageIndexLight from '@/assets/img/updates/page-index-180.webp';
import PageIndexDark from '@/assets/img/updates/page-index-180-dark.webp';
import ConditionGroupingLight from '@/assets/img/updates/condition-grouping-180.webp';
import ConditionGroupingDark from '@/assets/img/updates/condition-grouping-180-dark.webp';
import SettingsCategoriesLight from '@/assets/img/updates/settings-categories-180.webp';
import SettingsCategoriesDark from '@/assets/img/updates/settings-categories-180-dark.webp';
import './style.less';

type FeatureId = (typeof CURRENT_RELEASE.highlights)[number]['id'];

const previews: Record<FeatureId, {
  artwork: { light: string; dark: string };
  tab: TranslationKey;
  alt: TranslationKey;
  action: TranslationKey;
}> = {
  semanticSearch: {
    artwork: { light: SemanticSearchLight, dark: SemanticSearchDark },
    tab: 'updateSemanticSearchTab',
    alt: 'updateSemanticSearchPreview',
    action: 'updateSemanticSearchSettings',
  },
  pageIndex: {
    artwork: { light: PageIndexLight, dark: PageIndexDark },
    tab: 'updatePageIndexTab',
    alt: 'updatePageIndexPreview',
    action: 'updatePageIndexSettings',
  },
  grouping: {
    artwork: { light: ConditionGroupingLight, dark: ConditionGroupingDark },
    tab: 'updateGroupingTab',
    alt: 'updateGroupingPreview',
    action: 'updateGroupingOpen',
  },
  settings: {
    artwork: { light: SettingsCategoriesLight, dark: SettingsCategoriesDark },
    tab: 'updateSettingsTab',
    alt: 'updateSettingsPreview',
    action: 'updateSettingsOpen',
  },
};

const highlights = CURRENT_RELEASE.highlights;

const WhatsNew: React.FC<{
  open: boolean;
  isDarkMode: boolean;
  saving: boolean;
  onClose: () => void;
  onSearchSettings: () => void;
  onPageIndexSettings: () => void;
  onGrouping: () => void;
  onGeneralSettings: () => void;
}> = ({ open, isDarkMode, saving, onClose, onSearchSettings, onPageIndexSettings, onGrouping, onGeneralSettings }) => {
  const { t } = useI18n();
  const [activeIndex, setActiveIndex] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const actions = { semanticSearch: onSearchSettings, pageIndex: onPageIndexSettings, grouping: onGrouping, settings: onGeneralSettings };
  const activeId = highlights[activeIndex].id;

  const selectTab = (index: number) => {
    setActiveIndex(index);
    tabRefs.current[index]?.focus();
  };

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const count = highlights.length;
    let nextIndex: number;
    switch (event.key) {
      case 'ArrowLeft': nextIndex = (activeIndex + count - 1) % count; break;
      case 'ArrowRight': nextIndex = (activeIndex + 1) % count; break;
      case 'Home': nextIndex = 0; break;
      case 'End': nextIndex = count - 1; break;
      default: return;
    }
    event.preventDefault();
    selectTab(nextIndex);
  };

  return (
    <Modal
      open={open}
      title={(
        <div className="update-notice-heading">
          <span>{t('updateNoticeReplay')}</span>
          <span className="update-notice-version">v{CURRENT_RELEASE.version}</span>
        </div>
      )}
      centered
      width={640}
      className="update-notice-modal"
      rootClassName={`update-notice-root${isDarkMode ? ' is-dark' : ''}`}
      footer={(
        <div className="update-notice-actions">
          <Button className="update-notice-dismiss" onClick={onClose} loading={saving}>{t('updateNoticeRead')}</Button>
          {activeIndex < highlights.length - 1 && (
            <Button className="update-notice-next" onClick={() => selectTab(activeIndex + 1)} disabled={saving}>
              {t('updateNextFeature')} <ArrowRightOutlined />
            </Button>
          )}
          <Button className="update-notice-primary" type="primary" onClick={actions[activeId]} disabled={saving}>
            {t(previews[activeId].action)}
          </Button>
        </div>
      )}
      maskClosable={false}
      closable={!saving}
      keyboard={!saving}
      onCancel={onClose}
      afterClose={() => setActiveIndex(0)}
    >
      <div
        className="update-notice-feature-tabs"
        role="tablist"
        aria-label={t('updateNoticeReplay')}
        style={{ '--feature-count': highlights.length, '--feature-index': activeIndex } as React.CSSProperties}
      >
        {highlights.map(({ id }, index) => (
          <button
            key={id}
            ref={element => { tabRefs.current[index] = element; }}
            id={`update-feature-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={index === activeIndex}
            aria-controls={`update-feature-panel-${id}`}
            tabIndex={index === activeIndex ? 0 : -1}
            onClick={() => selectTab(index)}
            onKeyDown={onTabKeyDown}
          >
            {t(previews[id].tab)}
          </button>
        ))}
      </div>
      <div className="update-notice-feature-panels">
        {highlights.map(({ id, title, description }, index) => {
          const active = index === activeIndex;
          const preview = previews[id];
          return (
            <section
              key={id}
              id={`update-feature-panel-${id}`}
              className="update-notice-feature-panel"
              role="tabpanel"
              aria-labelledby={`update-feature-tab-${id}`}
              aria-hidden={!active}
              tabIndex={active ? 0 : undefined}
            >
              <figure className="update-notice-artwork">
                {active && (
                  <img src={isDarkMode ? preview.artwork.dark : preview.artwork.light} alt={t(preview.alt)} decoding="async" draggable={false} />
                )}
                <figcaption aria-hidden="true">{t('updatePreviewLabel')}</figcaption>
              </figure>
              <h3>{t(title)}</h3>
              <p>{t(description)}</p>
            </section>
          );
        })}
      </div>
    </Modal>
  );
};

export default WhatsNew;
