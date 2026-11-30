import React from 'react';
import {
  ArrowRightOutlined,
  CheckOutlined,
  ClockCircleOutlined,
  CloseOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  LockOutlined,
  RobotOutlined,
  SearchOutlined,
  StarOutlined,
} from '@ant-design/icons';
import { useI18n } from '@/common/i18n';
import { FEATURE_FLAGS } from '@/common/features';

const AboutFeatures: React.FC = () => {
  const { t } = useI18n();
  const features = [
    {
      key: 'rules',
      title: t('aboutFeatureRules'),
      description: t('aboutFeatureRulesDescription'),
      preview: (
        <div className="about-rule-preview">
          <div className="about-rule-conditions">
            <span><i />github.com</span>
            <span><i />{t('regExp')}</span>
          </div>
          <ArrowRightOutlined />
          <div className="about-mini-group">
            <FolderOpenOutlined />
            <span /><span />
          </div>
        </div>
      ),
    },
    {
      key: 'ai',
      title: t('aboutFeatureAi'),
      description: t('aboutFeatureAiDescription'),
      preview: (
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
    },
    {
      key: 'search',
      title: t('aboutFeatureSearch'),
      description: t('aboutFeatureSearchDescription'),
      preview: (
        <div className="about-mini-window about-search-preview">
          <div className="about-mini-search"><SearchOutlined /><span>{t('quickSearchTitle')}</span><kbd>esc</kbd></div>
          <div className="about-mini-row is-selected"><FileTextOutlined /><span>{t('navTabs')}</span><span>↵</span></div>
          <div className="about-mini-row"><StarOutlined /><span>GitHub</span></div>
        </div>
      ),
    },
    {
      key: 'manage',
      title: t('aboutFeatureManage'),
      description: t('aboutFeatureManageDescription'),
      preview: (
        <div className="about-mini-window about-manage-preview">
          <div className="about-mini-row"><span className="about-mini-checkbox"><CheckOutlined /></span><span>GitHub</span><CloseOutlined /></div>
          <div className="about-mini-row"><span className="about-mini-checkbox"><CheckOutlined /></span><span>Ant Design</span><CloseOutlined /></div>
          <div className="about-mini-batch"><span>{t('selectedTabCount', { count: 2 })}</span><span>{t('closeSelected')}</span></div>
        </div>
      ),
    },
    {
      key: 'idle',
      title: t('aboutFeatureIdle'),
      description: t('aboutFeatureIdleDescription'),
      preview: (
        <div className="about-mini-window about-idle-preview">
          <div className="about-mini-row"><ClockCircleOutlined /><span>30 {t('minutesUnit')}</span><CloseOutlined /></div>
          <div className="about-mini-row is-protected"><FileTextOutlined /><span>GitHub</span><LockOutlined /></div>
          <div className="about-mini-row is-protected"><FolderOpenOutlined /><span>{t('groupTitle')}</span><LockOutlined /></div>
        </div>
      ),
    },
  ];

  return (
    <section className="about-features" aria-labelledby="about-features-heading">
      <h2 id="about-features-heading">{t('aboutCoreFeatures')}</h2>
      <div className="about-feature-list">
        {features.filter(feature => FEATURE_FLAGS.aiGrouping || feature.key !== 'ai').map(feature => (
          <article key={feature.key} className="about-feature">
            <div className={`about-feature-visual is-${feature.key}`} aria-hidden="true">
              {feature.preview}
            </div>
            <div className="about-feature-copy">
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
};

export default AboutFeatures;
