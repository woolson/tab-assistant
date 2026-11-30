import React, { useEffect, useState } from 'react';
import { Button, message, Popconfirm } from 'antd';
import { DeleteOutlined, FolderOpenOutlined } from '@ant-design/icons';
import { useI18n } from '@/common/i18n';
import {
  getSavedTabGroups,
  OPEN_TAB_GROUP_RULE,
  readSavedTabGroups,
  requestSavedTabGroup,
  SAVED_TAB_GROUPS_KEY,
  updateSavedTabGroups,
  type SavedTabGroup,
} from '@/common/savedTabGroups';

const SavedTabGroupRules: React.FC<{ colors: Record<string, string> }> = ({ colors }) => {
  const { t } = useI18n();
  const [rules, setRules] = useState<SavedTabGroup[]>([]);
  const [openingId, setOpeningId] = useState<string>();

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local || !chrome.storage.onChanged) return;
    let disposed = false;
    let changed = false;
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !changes[SAVED_TAB_GROUPS_KEY]) return;
      changed = true;
      setRules(readSavedTabGroups(changes[SAVED_TAB_GROUPS_KEY].newValue));
    };
    chrome.storage.onChanged.addListener(onChange);
    void getSavedTabGroups().then(saved => {
      if (!disposed && !changed) setRules(saved);
    }).catch(error => {
      console.error('Failed to read saved tab groups', error);
    });
    return () => {
      disposed = true;
      chrome.storage.onChanged.removeListener(onChange);
    };
  }, []);

  const open = async (ruleId: string) => {
    if (openingId !== undefined) return;
    setOpeningId(ruleId);
    try {
      const window = await chrome.windows.getCurrent();
      if (window.id === undefined) throw new Error('Current window unavailable');
      const result = await requestSavedTabGroup({ type: OPEN_TAB_GROUP_RULE, ruleId, windowId: window.id });
      if (result.ok) message.success(t('savedTabGroupOpened'));
      else message.error(t(result.error === 'missing' ? 'savedTabGroupMissing' : 'savedTabGroupOpenError'));
    } catch {
      message.error(t('savedTabGroupOpenError'));
    } finally {
      setOpeningId(undefined);
    }
  };

  const remove = async (ruleId: string) => {
    try {
      await updateSavedTabGroups(current => current.filter(rule => rule.id !== ruleId));
    } catch {
      message.error(t('savedTabGroupDeleteError'));
    }
  };

  if (!rules.length) return null;
  return (
    <section className="saved-group-rules" aria-labelledby="saved-group-rules-heading">
      <h2 id="saved-group-rules-heading">{t('savedTabGroupRules')}</h2>
      <ul className="saved-group-rules-list screen-scroll">
        {rules.map(rule => {
          const name = rule.title || t('savedTabGroupUntitled');
          const count = rule.urls.length;
          return (
            <li className="saved-group-rule" key={rule.id} style={{ '--rule-color': colors[rule.color] } as React.CSSProperties}>
              <span className="rule-color-dot" aria-hidden="true" />
              <div className="saved-group-rule-name">
                <strong title={name}>{name}</strong>
                <span>{count === 1 ? t('savedTabGroupSingle') : t('savedTabGroupCount', { count })}</span>
              </div>
              <Button
                size="small"
                icon={<FolderOpenOutlined />}
                aria-label={t('savedTabGroupOpenNamed', { name })}
                loading={openingId === rule.id}
                disabled={openingId !== undefined && openingId !== rule.id}
                onClick={() => void open(rule.id)}
              >
                {t('savedTabGroupOpen')}
              </Button>
              <Popconfirm title={t('savedTabGroupDeleteConfirm')} placement="left" onConfirm={() => remove(rule.id)}>
                <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label={t('savedTabGroupDelete')} />
              </Popconfirm>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default SavedTabGroupRules;
