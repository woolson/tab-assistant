import React from 'react';
import {
  AppstoreOutlined,
  ArrowRightOutlined,
  BranchesOutlined,
  BulbOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  RobotOutlined,
  SearchOutlined,
  StarOutlined,
} from '@ant-design/icons';
import BookmarksLight from '@/assets/img/about/bookmarks.webp';
import BookmarksDark from '@/assets/img/about/bookmarks-dark.webp';
import RulesLight from '@/assets/img/about/rules.webp';
import RulesDark from '@/assets/img/about/rules-dark.webp';
import SearchLight from '@/assets/img/about/search.webp';
import SearchDark from '@/assets/img/about/search-dark.webp';
import ManageLight from '@/assets/img/about/manage.webp';
import ManageDark from '@/assets/img/about/manage-dark.webp';
import IdleLight from '@/assets/img/about/idle.webp';
import IdleDark from '@/assets/img/about/idle-dark.webp';
import TitlesLight from '@/assets/img/about/titles.webp';
import TitlesDark from '@/assets/img/about/titles-dark.webp';
import { useI18n } from '@/common/i18n';
import { FEATURE_FLAGS } from '@/common/features';
import type { PopupPageKey } from '../Header';
import type { SettingsTab } from '../Setting/SettingsTabs';

export interface FeatureNavigationTarget {
  page: PopupPageKey;
  settingsTab?: SettingsTab;
}

type CoreFeatureKey = 'bookmarks' | 'rules' | 'search' | 'manage' | 'idle' | 'titles' | 'ai';

interface FeatureArtworkPair {
  light: string;
  dark: string;
}

interface CoreFeatureItem {
  key: CoreFeatureKey;
  icon: React.ReactNode;
  title: string;
  description: string;
  tags: string[];
  target: FeatureNavigationTarget;
  artwork?: FeatureArtworkPair;
  fallbackPreview?: React.ReactNode;
}

const FeatureCardShell: React.FC<{
  featureKey: CoreFeatureKey;
  onClick?: () => void;
  children: React.ReactNode;
}> = ({ featureKey, onClick, children }) => {
  const className = `about-feature-card${onClick ? ' is-interactive' : ''} is-${featureKey}`;

  if (!onClick) {
    return (
      <article className={className} data-parallax-card={featureKey}>
        {children}
      </article>
    );
  }

  return (
    <button
      type="button"
      className={className}
      data-parallax-card={featureKey}
      onClick={onClick}
    >
      {children}
    </button>
  );
};

const AboutFeatures: React.FC<{
  isDarkMode: boolean;
  onNavigate?: (target: FeatureNavigationTarget) => void;
}> = ({ isDarkMode, onNavigate }) => {
  const { t } = useI18n();

  const features: CoreFeatureItem[] = [
    {
      key: 'bookmarks',
      icon: <FolderOpenOutlined />,
      title: t('aboutFeatureBookmarks'),
      description: t('aboutFeatureBookmarksDescription'),
      tags: [t('aboutTagTreePin'), t('aboutTagDragSort'), t('aboutTagOpenGroup')],
      target: { page: 'bookmarks' },
      artwork: {
        light: BookmarksLight,
        dark: BookmarksDark,
      },
    },
    {
      key: 'rules',
      icon: <BranchesOutlined />,
      title: t('aboutFeatureRules'),
      description: t('aboutFeatureRulesDescription'),
      tags: [t('aboutTagDomainRegex'), t('aboutTagBookmarkSync'), t('aboutTagMultiCondition')],
      target: { page: 'rules' },
      artwork: {
        light: RulesLight,
        dark: RulesDark,
      },
    },
    ...(FEATURE_FLAGS.aiGrouping ? [{
      key: 'ai' as const,
      icon: <RobotOutlined />,
      title: t('aboutFeatureAi'),
      description: t('aboutFeatureAiDescription'),
      tags: [t('groupingModeAi'), t('aboutTagAiTask')],
      target: { page: 'rules' as const },
      fallbackPreview: (
        <div className="about-ai-preview">
          <div className="about-ai-pages">
            <span><FileTextOutlined /></span>
            <span><StarOutlined /></span>
            <span><SearchOutlined /></span>
          </div>
          <div className="about-ai-connection" />
          <div className="about-ai-group"><RobotOutlined /><span>{t('groupingModeAi')}</span></div>
        </div>
      ),
    }] : []),
    {
      key: 'search',
      icon: <SearchOutlined />,
      title: t('aboutFeatureSearch'),
      description: t('aboutFeatureSearchDescription'),
      tags: [t('aboutTagCrossWindow'), t('aboutTagLocalSemantic'), t('aboutTagGlassTheme')],
      target: { page: 'setting', settingsTab: 'search' },
      artwork: {
        light: SearchLight,
        dark: SearchDark,
      },
    },
    {
      key: 'manage',
      icon: <AppstoreOutlined />,
      title: t('aboutFeatureManage'),
      description: t('aboutFeatureManageDescription'),
      tags: [t('aboutTagGroupOverview'), t('aboutTagBulkClose'), t('aboutTagUndoRestore')],
      target: { page: 'tabOverview' },
      artwork: {
        light: ManageLight,
        dark: ManageDark,
      },
    },
    {
      key: 'idle',
      icon: <ClockCircleOutlined />,
      title: t('aboutFeatureIdle'),
      description: t('aboutFeatureIdleDescription'),
      tags: [t('aboutTagIdleTimer'), t('aboutTagTabLock'), t('aboutTagGroupLock')],
      target: { page: 'setting', settingsTab: 'autoClose' },
      artwork: {
        light: IdleLight,
        dark: IdleDark,
      },
    },
    {
      key: 'titles',
      icon: <BulbOutlined />,
      title: t('aboutFeatureTitles'),
      description: t('aboutFeatureTitlesDescription'),
      tags: [t('aboutTagSmartTitle'), t('aboutTagContentIndex'), t('aboutTagLocalCache')],
      target: { page: 'setting', settingsTab: 'titles' },
      artwork: {
        light: TitlesLight,
        dark: TitlesDark,
      },
    },
  ];

  return (
    <section className="about-features" aria-labelledby="about-features-heading">
      <header className="about-features-header">
        <div className="about-features-heading-copy">
          <h2 id="about-features-heading">{t('aboutCoreFeatures')}</h2>
          <p>{t('aboutCoreFeaturesSubtitle')}</p>
        </div>
        <span className="about-features-badge">
          <i aria-hidden="true" />
          {t('aboutLocalBadge')}
        </span>
      </header>

      <div className="about-feature-grid">
        {features.map(feature => (
          <FeatureCardShell
            key={feature.key}
            featureKey={feature.key}
            onClick={onNavigate ? () => onNavigate(feature.target) : undefined}
          >
            <div
              className={`about-feature-visual is-${feature.key}${feature.artwork ? ' has-artwork' : ''}`}
              aria-hidden="true"
            >
              {feature.artwork ? (
                <>
                  <img
                    className="about-feature-artwork"
                    src={isDarkMode ? feature.artwork.dark : feature.artwork.light}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                  />
                  <span className="about-feature-visual-sheen" />
                </>
              ) : feature.fallbackPreview}
            </div>
            <div className="about-feature-body">
              <div className="about-feature-title-row">
                <span className={`about-feature-icon is-${feature.key}`} aria-hidden="true">
                  {feature.icon}
                </span>
                <h3>{feature.title}</h3>
                {onNavigate && (
                  <ArrowRightOutlined className="about-feature-go" aria-hidden="true" />
                )}
              </div>
              <p className="about-feature-desc">{feature.description}</p>
              <div className="about-feature-tags" aria-hidden="true">
                {feature.tags.map(tag => (
                  <span key={tag} className="about-feature-tag">{tag}</span>
                ))}
              </div>
            </div>
          </FeatureCardShell>
        ))}
      </div>
    </section>
  );
};

export default AboutFeatures;
