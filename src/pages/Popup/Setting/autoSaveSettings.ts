import { quickSearchAppearance } from '../../../common/quickSearchAppearance';
import { isSeasonalMode, type SeasonalMode } from '../../../common/seasonal';
import type { TabAssistantConfig } from '@/pages/Background/types';

const SETTING_STORAGE_KEY = 'TA_SETTING';
const RELOAD_RULE_EVENT = 'TA_RELOAD_RULE';
const FALLBACK_AUTO_CLOSE_MINUTES = 30;

export type SettingValues = TabAssistantConfig['setting'];
export type SettingPatch = Partial<SettingValues>;

export const AUTO_CLOSE_MAX_MINUTES = 7 * 24 * 60;
export const AUTO_CLOSE_SAVE_DEBOUNCE_MS = 500;

export function isValidAutoCloseMinutes(value: unknown): value is number {
  return (
    typeof value === 'number'
    && Number.isInteger(value)
    && value >= 1
    && value <= AUTO_CLOSE_MAX_MINUTES
  );
}

export function normalizeAutoCloseMinutes(
  value: unknown,
  fallback = FALLBACK_AUTO_CLOSE_MINUTES,
): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(AUTO_CLOSE_MAX_MINUTES, Math.max(1, Math.round(value)));
  }
  return isValidAutoCloseMinutes(fallback) ? fallback : FALLBACK_AUTO_CLOSE_MINUTES;
}

export interface ImmediateSettingResolution {
  patch?: SettingPatch;
  reloadBackground: boolean;
  autoCloseMinutesChanged: boolean;
  autoCloseMinutesValue?: unknown;
}

export function resolveImmediateSettingChange(
  changedValues: Partial<Record<keyof SettingValues, unknown>>,
): ImmediateSettingResolution {
  const patch: SettingPatch = {};
  let hasPatch = false;
  let reloadBackground = false;

  if (
    changedValues.theme === 'system'
    || changedValues.theme === 'light'
    || changedValues.theme === 'dark'
  ) {
    patch.theme = changedValues.theme;
    hasPatch = true;
  }

  if (changedValues.language === 'zh-CN' || changedValues.language === 'en-US') {
    patch.language = changedValues.language;
    hasPatch = true;
  }

  if (changedValues.toolbarEntry === 'popup' || changedValues.toolbarEntry === 'sidepanel') {
    patch.toolbarEntry = changedValues.toolbarEntry;
    hasPatch = true;
    reloadBackground = true;
  }

  if ('seasonalMode' in changedValues) {
    const nextSeasonalMode: SeasonalMode = isSeasonalMode(changedValues.seasonalMode)
      ? changedValues.seasonalMode
      : 'auto';
    patch.seasonalMode = nextSeasonalMode;
    patch.seasonalDecorEnabled = nextSeasonalMode !== 'off';
    hasPatch = true;
  }

  if ('quickSearchMaterial' in changedValues) {
    patch.quickSearchMaterial = quickSearchAppearance({
      quickSearchMaterial: changedValues.quickSearchMaterial as SettingValues['quickSearchMaterial'],
    }).quickSearchMaterial;
    hasPatch = true;
  }

  if ('removeKeywordList' in changedValues) {
    patch.removeKeywordList = Array.isArray(changedValues.removeKeywordList)
      ? changedValues.removeKeywordList.filter((item): item is string => typeof item === 'string')
      : [];
    hasPatch = true;
    reloadBackground = true;
  }

  if ('autoCloseEnabled' in changedValues) {
    patch.autoCloseEnabled = Boolean(changedValues.autoCloseEnabled);
    hasPatch = true;
    reloadBackground = true;
  }

  const autoCloseMinutesChanged = 'autoCloseMinutes' in changedValues;

  return {
    patch: hasPatch ? patch : undefined,
    reloadBackground,
    autoCloseMinutesChanged,
    autoCloseMinutesValue: autoCloseMinutesChanged ? changedValues.autoCloseMinutes : undefined,
  };
}

export interface SettingsAutoSaverDeps {
  canUseStorage?: () => boolean;
  readSetting?: () => Promise<SettingPatch | undefined>;
  writeSetting?: (next: SettingPatch) => Promise<void>;
  notifyReload?: () => void;
}

export interface SaveSettingOptions {
  reloadBackground?: boolean;
}

export interface SettingsAutoSaver {
  save: (patch: SettingPatch, options?: SaveSettingOptions) => Promise<void>;
  flush: () => Promise<void>;
  hasPendingWrites: () => boolean;
}

interface BatchCallback {
  resolve: () => void;
  reject: (error: unknown) => void;
}

const defaultCanUseStorage = () => typeof chrome !== 'undefined' && Boolean(chrome.storage?.sync);

const defaultReadSetting = async (): Promise<SettingPatch | undefined> => {
  const stored = await chrome.storage.sync.get(SETTING_STORAGE_KEY);
  const current = stored?.[SETTING_STORAGE_KEY];
  return current && typeof current === 'object' ? (current as SettingPatch) : undefined;
};

const defaultWriteSetting = async (next: SettingPatch): Promise<void> => {
  await chrome.storage.sync.set({ [SETTING_STORAGE_KEY]: next });
};

const defaultNotifyReload = () => {
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    chrome.runtime.sendMessage(RELOAD_RULE_EVENT, () => void chrome.runtime.lastError);
  }
};

export function createSettingsAutoSaver(deps: SettingsAutoSaverDeps = {}): SettingsAutoSaver {
  const canUseStorage = deps.canUseStorage ?? defaultCanUseStorage;
  const readSetting = deps.readSetting ?? defaultReadSetting;
  const writeSetting = deps.writeSetting ?? defaultWriteSetting;
  const notifyReload = deps.notifyReload ?? defaultNotifyReload;

  let pendingPatch: SettingPatch | null = null;
  let pendingReload = false;
  let pendingCallbacks: BatchCallback[] = [];
  let drainingPromise: Promise<void> | null = null;

  const drain = (): Promise<void> => {
    if (drainingPromise) return drainingPromise;
    drainingPromise = (async () => {
      try {
        while (pendingPatch !== null) {
          const batchPatch: SettingPatch = { ...pendingPatch };
          let batchReload = pendingReload;
          const batchCallbacks = pendingCallbacks.splice(0);
          pendingPatch = null;
          pendingReload = false;

          try {
            if (canUseStorage()) {
              const current = (await readSetting()) ?? {};
              if (pendingPatch !== null) {
                Object.assign(batchPatch, pendingPatch);
                batchReload = batchReload || pendingReload;
                batchCallbacks.push(...pendingCallbacks.splice(0));
                pendingPatch = null;
                pendingReload = false;
              }
              await writeSetting({ ...current, ...batchPatch });
            }

            if (batchReload) {
              if (pendingPatch !== null) {
                pendingReload = true;
              } else {
                notifyReload();
              }
            }

            batchCallbacks.forEach(cb => cb.resolve());
          } catch (error) {
            batchCallbacks.forEach(cb => cb.reject(error));
          }
        }
      } finally {
        drainingPromise = null;
      }
    })();
    return drainingPromise;
  };

  return {
    save(patch: SettingPatch, options?: SaveSettingOptions): Promise<void> {
      return new Promise<void>((resolve, reject) => {
        pendingPatch = { ...(pendingPatch ?? {}), ...patch };
        pendingReload = pendingReload || Boolean(options?.reloadBackground);
        pendingCallbacks.push({ resolve, reject });
        void drain();
      });
    },
    flush: () => drainingPromise ?? Promise.resolve(),
    hasPendingWrites: () => drainingPromise !== null || pendingPatch !== null,
  };
}

export const settingsAutoSaver = createSettingsAutoSaver();
