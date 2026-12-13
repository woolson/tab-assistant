import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  ConfigProvider,
  Drawer,
  Dropdown,
  Form,
  Input,
  message,
  Popconfirm,
  Radio,
  Segmented,
  Select,
  Space,
  Switch,
  Tooltip,
  TreeSelect,
} from 'antd';
import type { ThemeConfig } from 'antd';
import { useForm } from 'antd/lib/form/Form';
import { v4 as uuid } from 'uuid';
import {
  AppstoreOutlined,
  DownOutlined,
  FolderOutlined,
  RobotOutlined,
  DeleteOutlined,
  EditOutlined,
  HolderOutlined,
  InfoCircleOutlined,
  LinkOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { DndContext } from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import type { SyntheticListenerMap } from '@dnd-kit/core/dist/hooks/utilities';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import PageHeader from '../PageHeader';
import AiSettings from './AiSettings';
import AiRegroupAllButton from './AiRegroupAllButton';
import ConditionFields, { defaultGroupingCondition, describeGroupingCondition } from './ConditionFields';
import BookmarkImportDrawer from './BookmarkImportDrawer';
import SavedTabGroupRules from './SavedTabGroupRules';
import {
  readPopupSceneCache,
  readRulesSnapshot,
  schedulePopupSceneCacheUpdate,
  writeRulesSnapshot,
} from '../popupViewCache';
import './style.less';
import { reloadConfig } from '@/common';
import {
  createDemoBookmarkTree,
  extractBookmarkFolderTree,
  indexBookmarkFolders,
  type BookmarkFolderNode,
} from '@/common/bookmarks';
import { StorageKeyEnum } from '@/common/const';
import { FEATURE_FLAGS } from '@/common/features';
import { isGroupingRuleEnabled, isGroupingTitle, orderGroupingRules, readGroupingConditions, type GroupingConditions } from '@/common/groupingRules';
import { MatchTypeEnum, RuleItem } from '@/pages/Background/types';
import { useI18n } from '@/common/i18n';

const COLOR_KEYS = ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan'] as const;
const IMPORT_COLOR_CYCLE: Array<typeof COLOR_KEYS[number]> = [
  'blue', 'green', 'cyan', 'purple', 'yellow', 'pink', 'red', 'grey',
];

const MATCH_MODES = {
  [MatchTypeEnum.Domain]: { className: 'domain', label: 'domain' },
  [MatchTypeEnum.RegExp]: { className: 'regexp', label: 'regExp' },
  [MatchTypeEnum.Condition]: { className: 'condition', label: 'groupingConditionMatch' },
  [MatchTypeEnum.Bookmark]: { className: 'bookmark', label: 'bookmarkFolder' },
} as const;

interface RuleEditorValues extends GroupingConditions {
  groupTitle: string;
  groupColor: RuleItem['groupColor'];
  matchType: MatchTypeEnum;
  matchContent: string;
  bookmarkFolderId?: string;
}

const DARK_RULE_EDITOR_THEME: ThemeConfig = {
  token: {
    colorBgElevated: '#151f2d',
    colorBgContainer: '#101722',
    colorBorder: '#30415a',
    colorSplit: '#263345',
    colorLink: '#8ab4ff',
    colorLinkHover: '#b1ccff',
  },
  components: {
    Radio: { colorPrimary: '#8ab4ff', buttonCheckedBg: '#19283e' },
  },
};

const COLOR_VALUES: Record<string, string> = {
  grey: '#8a94a4',
  blue: '#2167f3',
  red: '#ef5b5b',
  yellow: '#f7a51c',
  green: '#16b886',
  pink: '#e54f9f',
  purple: '#8c45ed',
  cyan: '#16b8ca',
  orange: '#f58b27',
};

interface RowContextProps {
  setActivatorNodeRef?: (element: HTMLElement | null) => void;
  listeners?: SyntheticListenerMap;
}

const RowContext = React.createContext<RowContextProps>({});

const canUseStorage = () => typeof chrome !== 'undefined' && Boolean(chrome.storage?.sync);

const normalizeRules = (rules: RuleItem[]) => orderGroupingRules(rules).map((rule, index) => ({
  ...rule,
  ruleId: rule.ruleId || uuid(),
  priority: rule.priority ?? 0,
  sortIndex: index,
}));

function withStoredRules<Result>(task: (rules: RuleItem[]) => Promise<Result>) {
  const readAndUpdate = async () => {
    const stored = await chrome.storage.sync.get(StorageKeyEnum.RULES);
    return task(stored[StorageKeyEnum.RULES] || []);
  };
  return navigator.locks ? navigator.locks.request(StorageKeyEnum.RULES, readAndUpdate) : readAndUpdate();
}

const createDemoRules = (): RuleItem[] => [
  {
    ruleId: 'demo-github',
    name: 'GitHub',
    groupTitle: 'GitHub',
    priority: 0,
    groupColor: 'blue',
    matchType: MatchTypeEnum.Domain,
    matchContent: 'github.com',
    sortIndex: 0,
  },
  {
    ruleId: 'demo-antd',
    name: 'Ant Design',
    groupTitle: 'Ant Design',
    priority: 0,
    groupColor: 'cyan',
    matchType: MatchTypeEnum.Domain,
    matchContent: 'ant-design.antgroup.com',
    sortIndex: 1,
  },
  {
    ruleId: 'demo-docs',
    name: '开发文档',
    groupTitle: '开发文档',
    priority: 0,
    groupColor: 'green',
    matchType: MatchTypeEnum.RegExp,
    matchContent: '(developer.chrome.com|developer.mozilla.org)',
    sortIndex: 2,
  },
  {
    ruleId: 'demo-files',
    name: '本地文件',
    groupTitle: '本地文件',
    priority: 0,
    groupColor: 'purple',
    matchType: MatchTypeEnum.Domain,
    matchContent: 'file://',
    sortIndex: 3,
  },
];

const DragHandle: React.FC = () => {
  const { setActivatorNodeRef, listeners } = useContext(RowContext);
  return (
    <Button
      type="text"
      className="rule-drag-handle"
      icon={<HolderOutlined />}
      ref={setActivatorNodeRef}
      {...listeners}
      aria-label="Drag"
    />
  );
};

const SortableRuleRow: React.FC<{
  rule: RuleItem;
  folderMap: ReadonlyMap<string, BookmarkFolderNode>;
  bookmarksLoaded: boolean;
  updatingEnabled: boolean;
  onToggle: (ruleId: string, enabled: boolean) => void;
  onEdit: (rule: RuleItem) => void;
  onDelete: (ruleId: string) => void;
}> = ({ rule, folderMap, bookmarksLoaded, updatingEnabled, onToggle, onEdit, onDelete }) => {
  const { t } = useI18n();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: rule.ruleId });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    ...(isDragging ? { position: 'relative', zIndex: 10 } : {}),
    '--rule-color': COLOR_VALUES[rule.groupColor || 'grey'],
  } as React.CSSProperties;

  const contextValue = useMemo(
    () => ({ setActivatorNodeRef, listeners }),
    [setActivatorNodeRef, listeners],
  );
  const mode = MATCH_MODES[rule.matchType] ?? MATCH_MODES[MatchTypeEnum.Domain];
  const groupTitle = rule.groupTitle || rule.name;
  const conditionMode = rule.matchType === MatchTypeEnum.Condition
    ? t(rule.conditionMode === 'any' ? 'groupingConditionAny' : 'groupingConditionAll')
    : '';
  const conditions = rule.matchType === MatchTypeEnum.Condition && Array.isArray(rule.conditions) ? rule.conditions : [];
  const conditionCount = conditions.length === 1
    ? t('groupingConditionSingle')
    : t('groupingConditionCount', { count: conditions.length });
  const conditionDetails = conditions.map(condition => describeGroupingCondition(condition, t)).filter(Boolean);
  const bookmarkFolder = rule.matchType === MatchTypeEnum.Bookmark
    ? folderMap.get(rule.bookmarkFolderId)
    : undefined;
  const bookmarkMissing = rule.matchType === MatchTypeEnum.Bookmark && bookmarksLoaded && !bookmarkFolder;
  const bookmarkMatchLabel = rule.matchType === MatchTypeEnum.Bookmark
    ? (bookmarkFolder
      ? bookmarkFolder.path
      : bookmarkMissing
        ? t('bookmarkFolderMissing', { name: rule.bookmarkFolderTitle || rule.bookmarkFolderId })
        : (rule.bookmarkFolderTitle || rule.bookmarkFolderId))
    : '';

  return (
    <RowContext.Provider value={contextValue}>
      <div
        ref={setNodeRef}
        style={style}
        className={`rule-row${isDragging ? ' is-dragging' : ''}`}
        {...attributes}
      >
        <DragHandle />
        <strong className="rule-name" title={groupTitle}>{groupTitle}</strong>
        <span className={`rule-mode rule-mode-${mode.className}`}>{t(mode.label)}</span>
        {rule.matchType === MatchTypeEnum.Condition ? (
          <span className="rule-match rule-match-condition" title={[conditionMode, ...conditionDetails].join('\n')}>
            {conditionMode} · {conditionCount}
          </span>
        ) : rule.matchType === MatchTypeEnum.Bookmark ? (
          <span
            className={`rule-match rule-match-bookmark${bookmarkMissing ? ' is-missing' : ''}`}
            title={bookmarkMatchLabel}
          >
            {bookmarkMatchLabel}
          </span>
        ) : (
          <code className="rule-match" title={rule.matchContent}>{rule.matchContent}</code>
        )}
        <Tooltip title={t(rule.groupColor || 'grey')}>
          <span className="rule-color-dot" aria-label={t(rule.groupColor || 'grey')} />
        </Tooltip>
        <Switch
          className="rule-enabled"
          size="small"
          aria-label={t('groupingRuleToggle', { name: groupTitle })}
          checked={isGroupingRuleEnabled(rule)}
          loading={updatingEnabled}
          onChange={enabled => onToggle(rule.ruleId, enabled)}
        />
        <Space className="rule-actions" size={2}>
          <Button
            type="text"
            icon={<EditOutlined />}
            aria-label={t('edit')}
            onClick={() => onEdit(rule)}
          />
          <Popconfirm
            placement="left"
            title={t('deleteRuleConfirm')}
            onConfirm={() => onDelete(rule.ruleId)}
          >
            <Button type="text" danger icon={<DeleteOutlined />} aria-label={t('delete')} />
          </Popconfirm>
        </Space>
      </div>
    </RowContext.Provider>
  );
};

const Rules: React.FC<{ isDarkMode: boolean }> = ({ isDarkMode }) => {
  const { t } = useI18n();
  const initialSnapshot = useMemo(() => readRulesSnapshot<RuleItem, BookmarkFolderNode>(), []);
  const initialScene = useMemo(() => readPopupSceneCache().rules, []);
  const hasInitialSnapshot = Boolean(initialSnapshot);
  const [dataSource, setDataSource] = useState<RuleItem[]>(() => initialSnapshot?.rules || []);
  const [updatingRuleIds, setUpdatingRuleIds] = useState<string[]>([]);
  const [editData, setEditData] = useState<RuleItem | null>();
  const [bookmarkImportOpen, setBookmarkImportOpen] = useState(false);
  const [importingBookmarks, setImportingBookmarks] = useState(false);
  const [bookmarkFolders, setBookmarkFolders] = useState<BookmarkFolderNode[]>(() => initialSnapshot?.bookmarkFolders || []);
  const [bookmarksLoaded, setBookmarksLoaded] = useState(() => Boolean(initialSnapshot?.bookmarkFolders));
  const [form] = useForm<RuleEditorValues>();
  const matchType = Form.useWatch('matchType', { form, preserve: true });
  const [savingRule, setSavingRule] = useState(false);
  const [savedAiMode, setAiMode] = useState(() => initialSnapshot?.aiMode === true);
  const aiMode = FEATURE_FLAGS.aiGrouping && savedAiMode;
  const [modeLoading, setModeLoading] = useState(() => !hasInitialSnapshot);
  const [modeSaving, setModeSaving] = useState(false);
  const [rulesLoaded, setRulesLoaded] = useState(() => hasInitialSnapshot);
  const listRef = useRef<HTMLDivElement>(null);
  const scrollRestoredRef = useRef(false);

  const colorOptions = useMemo(
    () => COLOR_KEYS.map(value => ({
      value,
      label: (
        <span className="rule-color-option">
          <span style={{ background: COLOR_VALUES[value] }} />
          {t(value)}
        </span>
      ),
    })),
    [t],
  );

  const folderMap = useMemo(() => indexBookmarkFolders(bookmarkFolders), [bookmarkFolders]);

  const existingBookmarkFolderIds = useMemo(() => {
    const ids = new Set<string>();
    dataSource.forEach(rule => {
      if (rule.matchType === MatchTypeEnum.Bookmark && rule.bookmarkFolderId) {
        ids.add(rule.bookmarkFolderId);
      }
    });
    return ids;
  }, [dataSource]);

  const folderTreeSelectData = useMemo(() => {
    type FolderSelectOption = {
      value: string;
      title: string;
      label: string;
      children?: FolderSelectOption[];
    };
    const buildOption = (node: BookmarkFolderNode): FolderSelectOption => ({
      value: node.id,
      title: node.title,
      label: node.path,
      children: node.children.length ? node.children.map(buildOption) : undefined,
    });
    return bookmarkFolders.map(buildOption);
  }, [bookmarkFolders]);

  const reloadBookmarkFolders = useCallback(async () => {
    try {
      const rawTree = typeof chrome !== 'undefined' && chrome.bookmarks?.getTree
        ? await chrome.bookmarks.getTree()
        : createDemoBookmarkTree();
      setBookmarkFolders(extractBookmarkFolderTree(rawTree, t('unnamedFolder')));
    } catch {
      setBookmarkFolders([]);
    } finally {
      setBookmarksLoaded(true);
    }
  }, [t]);

  const notifyRuleUpdate = useCallback(() => {
    if (typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id)) {
      reloadConfig(t('ruleUpdateSuccess'), t('groupingRuleApplyError'));
    } else {
      message.success(t('ruleUpdateSuccess'));
    }
  }, [t]);

  const reloadRules = useCallback(async () => {
    if (!canUseStorage()) {
      setDataSource(createDemoRules());
      setRulesLoaded(true);
      return;
    }

    await withStoredRules(async stored => {
      const rules = normalizeRules(stored);
      setDataSource(rules);
      setRulesLoaded(true);
      if (stored.some(rule => !rule.ruleId || rule.priority === undefined)) {
        await chrome.storage.sync.set({ [StorageKeyEnum.RULES]: rules });
      }
    });
  }, []);

  const persistRules = useCallback(async (update: (rules: RuleItem[]) => RuleItem[] | undefined) => {
    const save = async (stored?: RuleItem[]) => {
      const rules = update(stored ? normalizeRules(stored) : dataSource);
      if (!rules) return false;
      if (stored) await chrome.storage.sync.set({ [StorageKeyEnum.RULES]: rules });
      setDataSource(rules);
      return true;
    };
    try {
      const saved = canUseStorage() ? await withStoredRules(save) : await save();
      if (saved) notifyRuleUpdate();
      return saved;
    } catch {
      message.error(t('groupingRuleSaveError'));
      return false;
    }
  }, [dataSource, notifyRuleUpdate, t]);

  const handleDelete = useCallback((ruleId: string) => {
    void persistRules(rules => rules.filter(rule => rule.ruleId !== ruleId)
      .map((rule, index) => ({ ...rule, sortIndex: index })));
  }, [persistRules]);

  const handleToggle = useCallback(async (ruleId: string, enabled: boolean) => {
    setUpdatingRuleIds(ids => [...ids, ruleId]);
    try {
      await persistRules(rules => rules.map(rule => rule.ruleId === ruleId ? { ...rule, enabled } : rule));
    } finally {
      setUpdatingRuleIds(ids => ids.filter(id => id !== ruleId));
    }
  }, [persistRules]);

  const openEditor = useCallback((rule?: RuleItem) => {
    const savedConditions = rule?.matchType === MatchTypeEnum.Condition ? rule.conditions : undefined;
    setEditData(rule ?? null);
    form.setFieldsValue({
      groupTitle: rule?.groupTitle || rule?.name,
      matchType: rule?.matchType ?? MatchTypeEnum.Domain,
      groupColor: rule?.groupColor ?? 'blue',
      matchContent: rule && (rule.matchType === MatchTypeEnum.Domain || rule.matchType === MatchTypeEnum.RegExp)
        ? rule.matchContent
        : undefined,
      bookmarkFolderId: rule?.matchType === MatchTypeEnum.Bookmark ? rule.bookmarkFolderId : undefined,
      conditionMode: rule?.matchType === MatchTypeEnum.Condition && rule.conditionMode === 'any' ? 'any' : 'all',
      conditions: Array.isArray(savedConditions) && savedConditions.length
        ? savedConditions.map(condition => ({ ...condition }))
        : [{ ...defaultGroupingCondition }],
    });
  }, [form]);

  const closeEditor = useCallback(() => {
    setEditData(undefined);
    form.resetFields();
  }, [form]);

  const getCurrentTabUrl = useCallback(async () => {
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
      form.setFieldsValue({ matchContent: 'example.com' });
      return;
    }

    const currentTabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!currentTabs.length || !currentTabs[0].url) return;
    const url = new URL(currentTabs[0].url);
    form.setFieldsValue({
      matchContent: `${form.getFieldValue('matchContent') || ''}${url.host}`,
    });
  }, [form]);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;

    void persistRules(rules => {
      const activeIndex = rules.findIndex(rule => rule.ruleId === active.id);
      const overIndex = rules.findIndex(rule => rule.ruleId === over.id);
      if (activeIndex < 0 || overIndex < 0) return;
      return arrayMove(rules, activeIndex, overIndex)
        .map((rule, index) => ({ ...rule, sortIndex: index, priority: rules.length - index }));
    });
  };

  const onFormOk = async () => {
    if (savingRule) return;
    setSavingRule(true);
    try {
      const values = await form.validateFields().catch(() => undefined);
      if (!values) return;
      const groupTitle = values.groupTitle.trim();
      const saved = await persistRules(rules => {
        const existing = editData ? rules.find(rule => rule.ruleId === editData.ruleId) : undefined;
        if (editData && !existing) return;
        const lastRule = rules[rules.length - 1];
        const base = {
          name: existing?.name && existing.groupTitle && existing.name !== existing.groupTitle ? existing.name : groupTitle,
          groupTitle,
          groupColor: values.groupColor,
          sortIndex: existing?.sortIndex ?? rules.length,
          ruleId: existing?.ruleId || uuid(),
          priority: existing?.priority ?? Math.min(0, lastRule?.priority ?? 0),
          enabled: existing?.enabled ?? true,
        };
        let nextRule: RuleItem;
        if (values.matchType === MatchTypeEnum.Condition) {
          const conditionSettings = readGroupingConditions(values.conditionMode, values.conditions);
          if ('error' in conditionSettings) return;
          nextRule = { ...base, matchType: values.matchType, ...conditionSettings };
        } else if (values.matchType === MatchTypeEnum.Bookmark) {
          const folderId = values.bookmarkFolderId?.trim();
          if (!folderId) return;
          const selectedFolder = folderMap.get(folderId);
          const previousTitle = existing?.matchType === MatchTypeEnum.Bookmark ? existing.bookmarkFolderTitle : undefined;
          nextRule = {
            ...base,
            matchType: MatchTypeEnum.Bookmark,
            bookmarkFolderId: folderId,
            bookmarkFolderTitle: selectedFolder?.path || previousTitle || groupTitle,
          };
        } else {
          nextRule = { ...base, matchType: values.matchType, matchContent: values.matchContent };
        }
        return existing ? rules.map(rule => rule.ruleId === existing.ruleId ? nextRule : rule) : [...rules, nextRule];
      });
      if (saved) closeEditor();
    } finally {
      setSavingRule(false);
    }
  };

  const handleImportBookmarkFolders = useCallback(async (selectedFolders: BookmarkFolderNode[]) => {
    if (!selectedFolders.length || importingBookmarks) return;
    setImportingBookmarks(true);
    try {
      let importedCount = 0;
      const saved = await persistRules(rules => {
        const existingIds = new Set(
          rules
            .filter((rule): rule is Extract<RuleItem, { matchType: MatchTypeEnum.Bookmark }> => rule.matchType === MatchTypeEnum.Bookmark)
            .map(rule => rule.bookmarkFolderId),
        );
        const foldersToCreate = selectedFolders.filter(folder => !existingIds.has(folder.id));
        if (!foldersToCreate.length) return undefined;
        importedCount = foldersToCreate.length;
        const lastPriority = rules.length ? Math.min(0, rules[rules.length - 1].priority ?? 0) : 0;
        const createdRules: RuleItem[] = foldersToCreate.map((folder, index) => {
          const candidateTitle = folder.title.trim();
          const groupTitle = candidateTitle && isGroupingTitle(candidateTitle)
            ? candidateTitle
            : t('unnamedFolder');
          return {
            ruleId: uuid(),
            name: groupTitle,
            groupTitle,
            groupColor: IMPORT_COLOR_CYCLE[(rules.length + index) % IMPORT_COLOR_CYCLE.length],
            sortIndex: rules.length + index,
            priority: lastPriority - index,
            enabled: true,
            matchType: MatchTypeEnum.Bookmark,
            bookmarkFolderId: folder.id,
            bookmarkFolderTitle: folder.path,
          };
        });
        return [...rules, ...createdRules];
      });
      if (saved) {
        setBookmarkImportOpen(false);
        if (importedCount > 0) {
          message.success(t('bookmarkImportSuccess', { count: importedCount }));
        }
      }
    } finally {
      setImportingBookmarks(false);
    }
  }, [importingBookmarks, persistRules, t]);

  useEffect(() => {
    void reloadBookmarkFolders();
    if (typeof chrome === 'undefined' || !chrome.bookmarks) return;
    const events = [
      chrome.bookmarks.onCreated,
      chrome.bookmarks.onRemoved,
      chrome.bookmarks.onChanged,
      chrome.bookmarks.onMoved,
      chrome.bookmarks.onChildrenReordered,
      chrome.bookmarks.onImportEnded,
    ].filter(Boolean);
    const refresh = () => { void reloadBookmarkFolders(); };
    events.forEach(event => event.addListener(refresh));
    return () => {
      events.forEach(event => event.removeListener(refresh));
    };
  }, [reloadBookmarkFolders]);

  useEffect(() => {
    void reloadRules();
    if (!canUseStorage()) return;
    const onChange = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area === 'sync' && changes[StorageKeyEnum.RULES]) {
        setDataSource(normalizeRules(changes[StorageKeyEnum.RULES].newValue || []));
      }
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [reloadRules]);

  useEffect(() => {
    let cancelled = false;
    if (!FEATURE_FLAGS.aiGrouping || !canUseStorage()) { setModeLoading(false); return; }
    void chrome.storage.sync.get(StorageKeyEnum.SETTING)
      .then(result => { if (!cancelled) setAiMode(Boolean(result[StorageKeyEnum.SETTING]?.aiAutoGroupEnabled)); })
      .catch(() => { if (!cancelled) message.error(t('aiApiLoadError')); })
      .finally(() => { if (!cancelled) setModeLoading(false); });
    const onChange = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area === 'sync' && changes[StorageKeyEnum.SETTING]) {
        setAiMode(Boolean(changes[StorageKeyEnum.SETTING].newValue?.aiAutoGroupEnabled));
      }
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => { cancelled = true; chrome.storage.onChanged.removeListener(onChange); };
  }, []);

  const changeMode = async (enabled: boolean) => {
    if (!FEATURE_FLAGS.aiGrouping) return;
    const previous = aiMode;
    setAiMode(enabled);
    setModeSaving(true);
    if (enabled) closeEditor();
    try {
      if (canUseStorage()) {
        const current = await chrome.storage.sync.get(StorageKeyEnum.SETTING);
        await chrome.storage.sync.set({ [StorageKeyEnum.SETTING]: {
          ...current[StorageKeyEnum.SETTING], aiAutoGroupEnabled: enabled,
        } });
      }
      reloadConfig(null);
    } catch {
      setAiMode(previous);
      message.error(t('aiApiSaveError'));
    } finally { setModeSaving(false); }
  };

  const actions = (
    <>
      <Button icon={<ReloadOutlined />} onClick={() => {
        reloadRules();
        notifyRuleUpdate();
      }}>
        {t('refreshRules')}
      </Button>
      <Dropdown
        trigger={['click']}
        placement="bottomRight"
        menu={{
          items: [
            {
              key: 'manual',
              icon: <EditOutlined />,
              label: t('createRuleManual'),
            },
            {
              key: 'bookmark',
              icon: <FolderOutlined />,
              label: t('createRuleBookmarkImport'),
            },
          ],
          onClick: ({ key }) => {
            if (key === 'bookmark') setBookmarkImportOpen(true);
            else openEditor();
          },
        }}
      >
        <Button type="primary" icon={<PlusOutlined />} className="new-rule-dropdown-trigger">
          <span>{t('newRule')}</span>
          <DownOutlined className="new-rule-dropdown-caret" />
        </Button>
      </Dropdown>
    </>
  );

  useEffect(() => {
    if (!rulesLoaded || modeLoading || !bookmarksLoaded) return;
    writeRulesSnapshot({
      rules: dataSource,
      aiMode: savedAiMode,
      bookmarkFolders,
    });
  }, [bookmarkFolders, bookmarksLoaded, dataSource, modeLoading, rulesLoaded, savedAiMode]);

  useLayoutEffect(() => {
    if (!rulesLoaded || scrollRestoredRef.current || !listRef.current) return;
    scrollRestoredRef.current = true;
    if (initialScene?.scrollTop) {
      listRef.current.scrollTop = initialScene.scrollTop;
    }
  }, [initialScene, rulesLoaded]);

  return (
    <section className={`popup-screen rules-screen grouping-mode-${aiMode ? 'ai' : 'custom'}`} aria-busy={modeLoading}>
      <PageHeader title={t('tabRules')} subtitle={t(FEATURE_FLAGS.aiGrouping ? 'rulesDescription' : 'groupingModeCustomDescription')} actions={aiMode ? <AiRegroupAllButton active={!modeLoading && !modeSaving} /> : actions} />
      {FEATURE_FLAGS.savedTabGroups && <SavedTabGroupRules colors={COLOR_VALUES} />}

      {FEATURE_FLAGS.aiGrouping && <div className="grouping-mode-bar">
        <div className="grouping-mode-copy">
          <span className="grouping-mode-icon" aria-hidden="true">{aiMode ? <RobotOutlined /> : <AppstoreOutlined />}</span>
          <div className="grouping-mode-details">
            <div className="grouping-mode-description" data-active={!aiMode} aria-hidden={aiMode}>
              <strong>{t('groupingModeCustom')}</strong>
              <p>{t('groupingModeCustomDescription')}</p>
            </div>
            <div className="grouping-mode-description" data-active={aiMode} aria-hidden={!aiMode}>
              <strong>{t('groupingModeAi')}</strong>
              <p>{t('groupingModeAiDescription')}</p>
            </div>
          </div>
        </div>
        <div className="grouping-mode-control">
          <Segmented
            block
            value={aiMode ? 'ai' : 'custom'}
            disabled={modeLoading || modeSaving}
            aria-label={t('groupingModeSwitch')}
            options={[
              { value: 'custom', label: t('groupingModeCustom') },
              { value: 'ai', label: t('groupingModeAi') },
            ]}
            onChange={value => void changeMode(value === 'ai')}
          />
        </div>
      </div>}

      <div className="rules-custom-pane" hidden={aiMode}>
        <div className="rules-list">
          <div className="rules-list-header">
            <span />
            <span>{t('groupingTargetName')}</span>
            <span>{t('matchMode')}</span>
            <span>{t('matchContent')}</span>
            <span>{t('groupColor')}</span>
            <span>{t('groupingRuleEnabled')}</span>
            <span>{t('actions')}</span>
          </div>

          <DndContext onDragEnd={onDragEnd} modifiers={[restrictToVerticalAxis]}>
            <SortableContext
              items={dataSource.map(item => item.ruleId)}
              strategy={verticalListSortingStrategy}
            >
              <div
                ref={listRef}
                className="rules-list-body screen-scroll"
                onScroll={event => {
                  if (!scrollRestoredRef.current) return;
                  const nextScrollTop = event.currentTarget.scrollTop;
                  schedulePopupSceneCacheUpdate(prev => ({
                    ...prev,
                    rules: {
                      ...prev.rules,
                      scrollTop: nextScrollTop,
                    },
                  }));
                }}
              >
                {dataSource.map(rule => (
                  <SortableRuleRow
                    key={rule.ruleId}
                    rule={rule}
                    folderMap={folderMap}
                    bookmarksLoaded={bookmarksLoaded}
                    updatingEnabled={updatingRuleIds.includes(rule.ruleId)}
                    onToggle={handleToggle}
                    onEdit={openEditor}
                    onDelete={handleDelete}
                  />
                ))}
                {!dataSource.length && <div className="rules-empty">{t('noRules')}</div>}
              </div>
            </SortableContext>
          </DndContext>
        </div>

        <div className="rules-hint">
          <InfoCircleOutlined />
          <span>{t('rulePriorityHint')}</span>
        </div>

      </div>
      {FEATURE_FLAGS.aiGrouping && <div className="rules-ai-pane" hidden={!aiMode}>
        <AiSettings active={aiMode} />
      </div>}

      <ConfigProvider theme={isDarkMode ? DARK_RULE_EDITOR_THEME : undefined}>
        <Drawer
          rootClassName="rule-editor-drawer"
          width="min(440px, 100%)"
          open={editData !== undefined}
          onClose={closeEditor}
          closable={!savingRule}
          maskClosable={!savingRule}
          keyboard={!savingRule}
          title={(
            <div className="drawer-heading">
              <strong>{editData?.ruleId ? t('editRule') : t('newRule')}</strong>
              <span>{t('ruleEditorDescription')}</span>
            </div>
          )}
          footer={(
            <div className="drawer-footer-actions">
              <Button onClick={closeEditor} disabled={savingRule}>{t('cancel')}</Button>
              <Button type="primary" loading={savingRule} onClick={onFormOk}>{t('saveRule')}</Button>
            </div>
          )}
        >
          <Form form={form} layout="vertical" className="rule-editor-form">
            <Form.Item
              label={t('groupingTargetName')}
              name="groupTitle"
              rules={[
                { required: true, whitespace: true, message: t('groupingTargetRequired') },
                {
                  validator: async (_, value?: string) => {
                    const title = value?.trim();
                    if (title && !isGroupingTitle(title)) throw new Error(t('groupingTargetInvalid'));
                  },
                },
              ]}
            >
              <Input placeholder={t('groupTitlePlaceholder')} allowClear />
            </Form.Item>

            <Form.Item
              label={t('groupColor')}
              name="groupColor"
              rules={[{ required: true, message: t('groupColorRequired') }]}
            >
              <Select options={colorOptions} placeholder={t('groupColorPlaceholder')} />
            </Form.Item>

            {editData?.matchType === MatchTypeEnum.Bookmark ? (
              <Form.Item name="matchType" hidden>
                <Input />
              </Form.Item>
            ) : (
              <Form.Item
                label={t('matchMode')}
                name="matchType"
                rules={[{ required: true, message: t('matchModeRequired') }]}
              >
                <Radio.Group className="rule-match-mode" optionType="button" buttonStyle="outline">
                  <Radio.Button value={MatchTypeEnum.Domain}>{t('matchByDomain')}</Radio.Button>
                  <Radio.Button value={MatchTypeEnum.RegExp}>{t('regExp')}</Radio.Button>
                  <Radio.Button value={MatchTypeEnum.Condition}>{t('groupingConditionMatch')}</Radio.Button>
                </Radio.Group>
              </Form.Item>
            )}

            {matchType === MatchTypeEnum.Bookmark ? (
              <Form.Item
                className="rule-content-item"
                label={t('bookmarkFolderLabel')}
                name="bookmarkFolderId"
                rules={[{ required: true, message: t('bookmarkFolderRequired') }]}
                extra={t('bookmarkRuleMatchTip')}
              >
                <TreeSelect
                  showSearch
                  treeDefaultExpandAll
                  treeNodeFilterProp="label"
                  placeholder={t('bookmarkFolderPlaceholder')}
                  treeData={folderTreeSelectData}
                  onChange={value => {
                    const selected = folderMap.get(String(value));
                    if (selected && !form.getFieldValue('groupTitle')?.trim()) {
                      form.setFieldsValue({ groupTitle: selected.title });
                    }
                  }}
                />
              </Form.Item>
            ) : matchType === MatchTypeEnum.Condition ? <ConditionFields /> : <Form.Item
              className="rule-content-item"
              label={(
                <span className="rule-content-label">
                  <span>{t('matchContent')}</span>
                  <Button type="link" icon={<LinkOutlined />} onClick={getCurrentTabUrl}>
                    {t('insertCurrentDomain')}
                  </Button>
                </span>
              )}
              name="matchContent"
              rules={[
                { required: true, whitespace: true, message: t('matchContentRequired') },
                {
                  validator: async (_, value?: string) => {
                    if (matchType !== MatchTypeEnum.RegExp || !value) return;
                    try { new RegExp(value); } catch { throw new Error(t('groupingConditionRegExpInvalid')); }
                  },
                },
              ]}
              extra={matchType === MatchTypeEnum.RegExp ? t('regExpMatchTip') : undefined}
            >
              <Input.TextArea
                autoSize={{ minRows: 3, maxRows: 5 }}
                placeholder={t('inputPlaceholder')}
                allowClear
              />
            </Form.Item>}
          </Form>
        </Drawer>

        <BookmarkImportDrawer
          open={bookmarkImportOpen}
          saving={importingBookmarks}
          folders={bookmarkFolders}
          existingFolderIds={existingBookmarkFolderIds}
          onCancel={() => setBookmarkImportOpen(false)}
          onImport={handleImportBookmarkFolders}
        />
      </ConfigProvider>
    </section>
  );
};

export default Rules;
