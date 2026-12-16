import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Drawer } from 'antd';
import {
  ArrowRightOutlined,
  LinkOutlined,
} from '@ant-design/icons';
import Logo from '@/assets/img/icon.svg';
import FocusedBrowsingWordmark from '@/assets/img/focused-browsing.svg';
import PageHeader from '../PageHeader';
import { openLink } from '@/common';
import { useI18n } from '@/common/i18n';
import PackageJson from '../../../../package.json';
import AboutFeatures, { type FeatureNavigationTarget } from './AboutFeatures';
import { useAboutParallaxField } from './useAboutParallaxField';
import { CURRENT_RELEASE, RELEASE_190, RELEASE_180, RELEASE_170 } from '@/common/releaseNotes';
import ReleaseHighlights from '../WhatsNew/ReleaseHighlights';
import { readPopupSceneCache, schedulePopupSceneCacheUpdate } from '../popupViewCache';
import './style.less';

const WEB_STORE_URL = 'https://chromewebstore.google.com/detail/obdaljfdjocbdmpofhncldmfppjeemda';
const WEBSITE_URL = 'https://blog.woolson.site/tab-assistant/';
const REPOSITORY_URL = 'https://github.com/woolson/tab-assistant';
const FEEDBACK_URL = `${REPOSITORY_URL}/issues`;

export const About: React.FC<{
  active?: boolean;
  isDarkMode: boolean;
  onShowWhatsNew: () => void;
  onNavigateFeature?: (target: FeatureNavigationTarget) => void;
}> = ({ active = true, isDarkMode, onShowWhatsNew, onNavigateFeature }) => {
  const { t, language } = useI18n();
  const [showChangeLog, setShowChangeLog] = useState(false);
  const initialScrollTop = useMemo(() => readPopupSceneCache().about?.scrollTop, []);
  const screenRef = useRef<HTMLElement>(null);
  const parallaxField = useAboutParallaxField(screenRef, active);

  useLayoutEffect(() => {
    if (screenRef.current && initialScrollTop) {
      screenRef.current.scrollTop = initialScrollTop;
    }
  }, [initialScrollTop]);

  return (
    <section
      ref={screenRef}
      className="popup-screen about-screen"
      onPointerEnter={parallaxField.onPointerEnter}
      onPointerMove={parallaxField.onPointerMove}
      onPointerLeave={parallaxField.onPointerLeave}
      onScroll={event => {
        parallaxField.onScroll();
        const nextScrollTop = event.currentTarget.scrollTop;
        schedulePopupSceneCacheUpdate(prev => ({
          ...prev,
          about: { scrollTop: nextScrollTop },
        }));
      }}
    >
      <PageHeader title={t('aboutPageTitle')} />

      <div className="about-layout" data-parallax-card="hero">
        <div className="about-brand-panel">
          <h2 className="about-tagline">
            {language === 'zh-CN' ? (
              <img
                className="about-tagline-art"
                src={FocusedBrowsingWordmark}
                alt={t('focusedBrowsing')}
              />
            ) : t('focusedBrowsing')}
          </h2>
          <div className="about-brand-identity">
            <img src={Logo} alt="" className="about-logo" />
            <p>{t('appTitle')}</p>
          </div>
        </div>

        <aside className="about-release-panel">
          <span className="about-release-label">{t('currentVersion')}</span>
          <strong>v{PackageJson.version}</strong>
          <time dateTime={CURRENT_RELEASE.date}>{CURRENT_RELEASE.date}</time>

          <div className="about-release-actions">
            <Button type="link" className="about-changelog-link" onClick={onShowWhatsNew}>
              {t('updateNoticeReplay')} <ArrowRightOutlined />
            </Button>
            <Button
              type="link"
              className="about-changelog-link"
              onClick={() => setShowChangeLog(true)}
            >
              {t('viewChangelog')} <ArrowRightOutlined />
            </Button>
          </div>
        </aside>

        <div className="about-link-list">
          <button type="button" onClick={() => openLink(WEBSITE_URL)}>
            <span>{t('officialWebsite')}</span>
            <LinkOutlined />
          </button>
          <button type="button" onClick={() => openLink(REPOSITORY_URL)}>
            <span>{t('author').replace('：', '').replace(': ', '')}</span>
            <span className="about-author-name">Woolson Lee</span>
            <LinkOutlined />
          </button>
          <button type="button" onClick={() => openLink(FEEDBACK_URL)}>
            <span>{t('feedback')}</span>
            <LinkOutlined />
          </button>
          <button type="button" onClick={() => openLink(WEB_STORE_URL)}>
            <span>{t('chromeWebStore')}</span>
            <LinkOutlined />
          </button>
        </div>
      </div>

      <AboutFeatures isDarkMode={isDarkMode} onNavigate={onNavigateFeature} />

      <Drawer
        rootClassName={`changelog-drawer${isDarkMode ? ' is-dark' : ''}`}
        title={t('changelog')}
        open={showChangeLog}
        width="60%"
        onClose={() => setShowChangeLog(false)}
      >
        <div className="release-timeline">
          <section className="release-entry is-current">
            <span className="release-node" />
            <div className="release-heading">
              <div>
                <h3>v{CURRENT_RELEASE.version}</h3>
                <time dateTime={CURRENT_RELEASE.date}>{CURRENT_RELEASE.date}</time>
              </div>
              <span className="release-badge release-badge-current">{t('currentVersionBadge')}</span>
            </div>
            <ReleaseHighlights highlights={CURRENT_RELEASE.highlights} />
            <h4>{t('bugFixes').replace('：', '').replace(':', '')}</h4>
            <ul>
              <li><strong>{t('changelog11011Title')}</strong> {t('changelog11011')}</li>
            </ul>
          </section>

          {[RELEASE_190, RELEASE_180, RELEASE_170].map(release => (
            <section className="release-entry" key={release.version}>
              <span className="release-node" />
              <div className="release-heading">
                <div>
                  <h3>v{release.version}</h3>
                  <time dateTime={release.date}>{release.date}</time>
                </div>
              </div>
              <ReleaseHighlights highlights={release.highlights} />
              {release.version === RELEASE_170.version && <>
                <h4>{t('etc').replace('：', '').replace(':', '')}</h4>
                <ul>
                  <li><strong>{t('changelog1707Title')}</strong> {t('changelog1707')}</li>
                  <li><strong>{t('changelog1708Title')}</strong> {t('changelog1708')}</li>
                </ul>
              </>}
            </section>
          ))}

          <section className="release-entry">
            <span className="release-node" />
            <div className="release-heading">
              <div>
                <h3>v1.6.0</h3>
                <time>2026-10-11</time>
              </div>
              <span className="release-badge">{t('newFeature').replace('：', '').replace(':', '')}</span>
            </div>
            <h4>{t('newFeature').replace('：', '').replace(':', '')}</h4>
            <ul>
              <li><strong>{t('changelog1601Title')}</strong> {t('changelog1601')}</li>
            </ul>
            <h4>{t('etc').replace('：', '').replace(':', '')}</h4>
            <ul>
              <li><strong>{t('changelog1602Title')}</strong> {t('changelog1602')}</li>
            </ul>
          </section>

          <section className="release-entry">
            <span className="release-node" />
            <div className="release-heading">
              <div>
                <h3>v1.5.1</h3>
                <time>2026-08-14</time>
              </div>
              <span className="release-badge">{t('bugFixes').replace('：', '').replace(':', '')}</span>
            </div>
            <h4>{t('bugFixes').replace('：', '').replace(':', '')}</h4>
            <ul>
              <li><strong>{t('changelog1511Title')}</strong> {t('changelog1511')}</li>
            </ul>
            <h4>{t('etc').replace('：', '').replace(':', '')}</h4>
            <ul>
              <li><strong>{t('changelog1512Title')}</strong> {t('changelog1512')}</li>
            </ul>
          </section>

          <section className="release-entry">
            <span className="release-node" />
            <div className="release-heading">
              <div>
                <h3>v1.5.0</h3>
                <time>2026-08-01</time>
              </div>
              <span className="release-badge">{t('newFeature').replace('：', '').replace(':', '')}</span>
            </div>
            <h4>{t('newFeature').replace('：', '').replace(':', '')}</h4>
            <ul>
              <li><strong>{t('changelog1501Title')}</strong> {t('changelog1501')}</li>
              <li><strong>{t('changelog1502Title')}</strong> {t('changelog1502')}</li>
            </ul>
            <h4>{t('etc').replace('：', '').replace(':', '')}</h4>
            <ul>
              <li><strong>{t('changelog1503Title')}</strong> {t('changelog1503')}</li>
            </ul>
          </section>

          <section className="release-entry">
            <span className="release-node" />
            <div className="release-heading">
              <div>
                <h3>v1.4.3</h3>
                <time>2026-07-30</time>
              </div>
              <span className="release-badge">{t('etc').replace('：', '').replace(':', '')}</span>
            </div>
            <h4>{t('etc').replace('：', '').replace(':', '')}</h4>
            <ul>
              <li><strong>{t('changelog1431Title')}</strong> {t('changelog1431')}</li>
            </ul>
          </section>

          <section className="release-entry">
            <span className="release-node" />
            <div className="release-heading">
              <div>
                <h3>v1.4.2</h3>
                <time>2026-07-29</time>
              </div>
              <span className="release-badge">{t('etc').replace('：', '').replace(':', '')}</span>
            </div>
            <h4>{t('newFeature').replace('：', '').replace(':', '')}</h4>
            <ul>
              <li><strong>{t('changelog1411Title')}</strong> {t('changelog1411')}</li>
              <li><strong>{t('changelog1412Title')}</strong> {t('changelog1412')}</li>
            </ul>
            <h4>{t('etc').replace('：', '').replace(':', '')}</h4>
            <ul>
              <li><strong>{t('changelog1413Title')}</strong> {t('changelog1413')}</li>
            </ul>
          </section>

          <section className="release-entry">
            <span className="release-node" />
            <div className="release-heading">
              <div>
                <h3>v1.3.3</h3>
                <time>2026-07-26</time>
              </div>
              <span className="release-badge">{t('bugFixes').replace('：', '').replace(':', '')}</span>
            </div>
            <h4>{t('bugFixes').replace('：', '').replace(':', '')}</h4>
            <ul>
              <li><strong>{t('changelog1331Title')}</strong> {t('changelog1331')}</li>
              <li><strong>{t('changelog1332Title')}</strong> {t('changelog1332')}</li>
            </ul>
          </section>

          <section className="release-entry">
            <span className="release-node" />
            <div className="release-heading">
              <div>
                <h3>v1.3.2</h3>
                <time>2026-07-25</time>
              </div>
              <span className="release-badge">{t('newFeature').replace('：', '')}</span>
            </div>
            <ul>
              <li><strong>{t('changelog1321Title')}</strong> {t('changelog1321')}</li>
            </ul>
          </section>

          <section className="release-entry">
            <span className="release-node" />
            <div className="release-heading">
              <div>
                <h3>v1.3.1</h3>
                <time>2026-05-11</time>
              </div>
              <span className="release-badge">{t('newFeature').replace('：', '')}</span>
            </div>
            <ul>
              <li><strong>{t('changelog1301Title')}</strong> {t('changelog1301')}</li>
              <li><strong>{t('changelog1302Title')}</strong> {t('changelog1302')}</li>
              <li><strong>{t('changelog1303Title')}</strong> {t('changelog1303')}</li>
            </ul>
          </section>

          <section className="release-entry release-entry-compact">
            <span className="release-node" />
            <div className="release-heading">
              <div>
                <h3>v1.2.0</h3>
                <time>2024-11-25</time>
              </div>
            </div>
          </section>
        </div>

        <Button
          type="link"
          className="full-changelog-link"
          onClick={() => openLink(WEB_STORE_URL)}
        >
          {t('fullChangelog')} <ArrowRightOutlined />
        </Button>
      </Drawer>
    </section>
  );
};

export default About;
