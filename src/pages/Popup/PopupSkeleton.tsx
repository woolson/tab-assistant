import React from 'react';
import type { PopupPageKey } from './Header';

interface TabSkeletonRowSpec {
  titleWidth: string;
  domainWidth: string;
  sideTitleWidth: string;
  sideDomainWidth: string;
  current?: boolean;
}

interface TabSkeletonGroupSpec {
  titleWidth: string;
  rows: TabSkeletonRowSpec[];
}

const TAB_SKELETON_GROUPS: TabSkeletonGroupSpec[] = [
  {
    titleWidth: '74px',
    rows: [
      {
        titleWidth: '116px',
        domainWidth: '84px',
        sideTitleWidth: '46%',
        sideDomainWidth: '74%',
        current: true,
      },
      {
        titleWidth: '164px',
        domainWidth: '106px',
        sideTitleWidth: '62%',
        sideDomainWidth: '84%',
      },
      {
        titleWidth: '132px',
        domainWidth: '78px',
        sideTitleWidth: '52%',
        sideDomainWidth: '68%',
      },
    ],
  },
  {
    titleWidth: '52px',
    rows: [
      {
        titleWidth: '148px',
        domainWidth: '92px',
        sideTitleWidth: '58%',
        sideDomainWidth: '80%',
      },
      {
        titleWidth: '108px',
        domainWidth: '112px',
        sideTitleWidth: '44%',
        sideDomainWidth: '72%',
      },
      {
        titleWidth: '138px',
        domainWidth: '88px',
        sideTitleWidth: '54%',
        sideDomainWidth: '76%',
      },
    ],
  },
  {
    titleWidth: '64px',
    rows: [],
  },
  {
    titleWidth: '82px',
    rows: [],
  },
];

const BOOKMARK_SKELETON_GROUPS: TabSkeletonGroupSpec[] = [
  {
    titleWidth: '88px',
    rows: [
      {
        titleWidth: '136px',
        domainWidth: '92px',
        sideTitleWidth: '54%',
        sideDomainWidth: '76%',
      },
      {
        titleWidth: '172px',
        domainWidth: '84px',
        sideTitleWidth: '64%',
        sideDomainWidth: '82%',
      },
      {
        titleWidth: '118px',
        domainWidth: '98px',
        sideTitleWidth: '48%',
        sideDomainWidth: '70%',
      },
    ],
  },
  {
    titleWidth: '72px',
    rows: [
      {
        titleWidth: '146px',
        domainWidth: '88px',
        sideTitleWidth: '58%',
        sideDomainWidth: '78%',
      },
      {
        titleWidth: '124px',
        domainWidth: '104px',
        sideTitleWidth: '50%',
        sideDomainWidth: '74%',
      },
    ],
  },
  {
    titleWidth: '80px',
    rows: [],
  },
];

export const PopupSubtitleSkeleton: React.FC = () => (
  <span className="popup-skeleton-block is-subtle popup-skeleton-subtitle" aria-hidden="true" />
);

export const TabOverviewSkeleton: React.FC = () => (
  <>
    {TAB_SKELETON_GROUPS.map((group, groupIndex) => {
      const expanded = group.rows.length > 0;
      return (
        <article
          key={groupIndex}
          className={`tab-group is-skeleton${expanded ? ' is-expanded' : ''}`}
          aria-hidden="true"
        >
          <div className="tab-group-header">
            <span className="popup-skeleton-block tab-skeleton-dot" />
            <span
              className="popup-skeleton-block tab-skeleton-group-title"
              style={{ width: group.titleWidth }}
            />
            <span className="popup-skeleton-block is-subtle tab-skeleton-group-count" />
          </div>

          {expanded && (
            <div className="tab-group-rows">
              {group.rows.map((row, rowIndex) => (
                <div
                  key={rowIndex}
                  className={`tab-row is-skeleton${row.current ? ' is-current' : ''}`}
                >
                  <span className="popup-skeleton-block tab-skeleton-favicon" />
                  <span className="tab-copy">
                    <span className="tab-title-row">
                      {row.current && (
                        <span className="popup-skeleton-block tab-skeleton-badge" />
                      )}
                      <span
                        className="popup-skeleton-block tab-skeleton-row-title"
                        style={{
                          '--sk-title-w': row.titleWidth,
                          '--sk-side-title-w': row.sideTitleWidth,
                        } as React.CSSProperties}
                      />
                    </span>
                    <span
                      className="popup-skeleton-block is-subtle tab-skeleton-row-domain"
                      style={{
                        '--sk-domain-w': row.domainWidth,
                        '--sk-side-domain-w': row.sideDomainWidth,
                      } as React.CSSProperties}
                    />
                  </span>
                </div>
              ))}
            </div>
          )}
        </article>
      );
    })}
  </>
);

export const BookmarksSkeleton: React.FC = () => (
  <div className="bookmarks-section is-skeleton" aria-hidden="true">
    <div className="bookmarks-section-header">
      <span className="popup-skeleton-block is-subtle popup-skeleton-section-icon" />
      <span className="popup-skeleton-block is-subtle popup-skeleton-section-title" />
    </div>
    <div className="bookmarks-section-list">
      {BOOKMARK_SKELETON_GROUPS.map((folder, folderIndex) => {
        const expanded = folder.rows.length > 0;
        return (
          <div
            key={folderIndex}
            className={`bookmark-folder is-root is-skeleton${expanded ? ' is-expanded' : ''}`}
          >
            <div className="bookmark-folder-header">
              <span className="popup-skeleton-block popup-skeleton-folder-icon" />
              <span
                className="popup-skeleton-block tab-skeleton-group-title"
                style={{ width: folder.titleWidth }}
              />
              <span className="popup-skeleton-block is-subtle tab-skeleton-group-count" />
            </div>
            {expanded && (
              <div className="bookmark-folder-children">
                {folder.rows.map((row, rowIndex) => (
                  <div key={rowIndex} className="bookmark-item-row is-skeleton">
                    <span className="popup-skeleton-block tab-skeleton-favicon" />
                    <span className="bookmark-item-copy">
                      <span
                        className="popup-skeleton-block tab-skeleton-row-title"
                        style={{
                          '--sk-title-w': row.titleWidth,
                          '--sk-side-title-w': row.sideTitleWidth,
                        } as React.CSSProperties}
                      />
                      <span
                        className="popup-skeleton-block is-subtle tab-skeleton-row-domain"
                        style={{
                          '--sk-domain-w': row.domainWidth,
                          '--sk-side-domain-w': row.sideDomainWidth,
                        } as React.CSSProperties}
                      />
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  </div>
);

export const PopupPageSkeleton: React.FC<{ pageKey?: PopupPageKey }> = ({ pageKey = 'tabOverview' }) => (
  <section className="popup-screen tab-overview popup-page-skeleton" aria-hidden="true">
    <div className="popup-skeleton-header">
      <div className="popup-skeleton-header-copy">
        <span className="popup-skeleton-block popup-skeleton-heading" />
        <span className="popup-skeleton-block is-subtle popup-skeleton-subtitle" />
      </div>
      <div className="popup-skeleton-header-actions">
        <span className="popup-skeleton-input-shell">
          <span className="popup-skeleton-block is-subtle popup-skeleton-input-icon" />
          <span className="popup-skeleton-block is-subtle popup-skeleton-input-text" />
        </span>
        <span className="popup-skeleton-btn-shell">
          <span className="popup-skeleton-block is-subtle popup-skeleton-btn-text" />
        </span>
        <span className="popup-skeleton-btn-shell is-primary">
          <span className="popup-skeleton-block popup-skeleton-btn-text" />
        </span>
      </div>
    </div>

    <div className="tab-overview-list screen-scroll">
      {pageKey === 'bookmarks' ? <BookmarksSkeleton /> : <TabOverviewSkeleton />}
    </div>
  </section>
);
