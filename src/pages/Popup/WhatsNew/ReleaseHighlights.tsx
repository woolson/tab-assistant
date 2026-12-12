import React from 'react';
import { AppstoreOutlined, BgColorsOutlined, ClockCircleOutlined, FileSearchOutlined, FolderOutlined, FontSizeOutlined, PushpinOutlined, SearchOutlined, SettingOutlined } from '@ant-design/icons';
import type { ReleaseHighlight } from '@/common/releaseNotes';
import { useI18n } from '@/common/i18n';
import './style.less';

const icons = {
  bookmarkGrouping: <FolderOutlined />,
  bookmarksTab: <PushpinOutlined />,
  pageTitles: <FontSizeOutlined />,
  liquidGlass: <BgColorsOutlined />,
  semanticSearch: <SearchOutlined />,
  pageIndex: <FileSearchOutlined />,
  grouping: <AppstoreOutlined />,
  settings: <SettingOutlined />,
  autoClose: <ClockCircleOutlined />,
  search: <SearchOutlined />,
  appearance: <BgColorsOutlined />,
};

const ReleaseHighlights: React.FC<{ highlights: readonly ReleaseHighlight[] }> = ({ highlights }) => {
  const { t } = useI18n();
  return (
    <ul className="release-highlights">
      {highlights.map(feature => (
        <li key={feature.id}>
          <span className={`release-highlight-icon is-${feature.id}`} aria-hidden="true">{icons[feature.id]}</span>
          <div>
            <h3>{t(feature.title)}</h3>
            <p>{t(feature.description)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
};

export default ReleaseHighlights;
