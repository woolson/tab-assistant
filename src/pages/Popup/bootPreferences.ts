import type { Language } from '@/common/i18n';
import { isSeasonalMode, type SeasonalMode } from '../../common/seasonal';
import type { ThemeMode } from '@/pages/Background/types';

export const BOOT_PREFERENCES_STORAGE_KEY = 'TA_BOOT_PREFERENCES';

export interface BootPreferences {
  theme?: ThemeMode;
  language?: Language;
  seasonalMode?: SeasonalMode;
  seasonalDecorEnabled?: boolean;
}

export const isThemeMode = (value: unknown): value is ThemeMode => (
  value === 'system' || value === 'light' || value === 'dark'
);

export const isSupportedLanguage = (value: unknown): value is Language => (
  value === 'zh-CN' || value === 'en-US'
);

export function extractBootPreferences(storedSettings: unknown): BootPreferences {
  const record = storedSettings && typeof storedSettings === 'object'
    ? (storedSettings as Record<string, unknown>)
    : undefined;

  const themeValue = record?.theme;
  const languageValue = record?.language;
  const seasonalModeValue = record?.seasonalMode;
  const seasonalValue = record?.seasonalDecorEnabled;

  return {
    theme: isThemeMode(themeValue) ? themeValue : 'system',
    ...(isSupportedLanguage(languageValue) ? { language: languageValue } : {}),
    ...(isSeasonalMode(seasonalModeValue) ? { seasonalMode: seasonalModeValue } : {}),
    ...(typeof seasonalValue === 'boolean' ? { seasonalDecorEnabled: seasonalValue } : {}),
  };
}

export function readCachedBootPreferences(
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): BootPreferences {
  if (!storage) return {};
  try {
    const raw = storage.getItem(BOOT_PREFERENCES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    return {
      ...(isThemeMode(parsed.theme) ? { theme: parsed.theme } : {}),
      ...(isSupportedLanguage(parsed.language) ? { language: parsed.language } : {}),
      ...(isSeasonalMode(parsed.seasonalMode) ? { seasonalMode: parsed.seasonalMode } : {}),
      ...(typeof parsed.seasonalDecorEnabled === 'boolean' ? { seasonalDecorEnabled: parsed.seasonalDecorEnabled } : {}),
    };
  } catch {
    return {};
  }
}

export function writeCachedBootPreferences(
  next: BootPreferences,
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): void {
  if (!storage) return;
  try {
    const previous = readCachedBootPreferences(storage);
    const merged: BootPreferences = {
      ...previous,
      ...(isThemeMode(next.theme) ? { theme: next.theme } : {}),
      ...(isSupportedLanguage(next.language) ? { language: next.language } : {}),
      ...(isSeasonalMode(next.seasonalMode) ? { seasonalMode: next.seasonalMode } : {}),
      ...(typeof next.seasonalDecorEnabled === 'boolean' ? { seasonalDecorEnabled: next.seasonalDecorEnabled } : {}),
    };
    storage.setItem(BOOT_PREFERENCES_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota or restricted context errors.
  }
}

export function resolveEffectiveTheme(
  themeMode: ThemeMode | undefined,
  systemIsDark: boolean,
  previewOverride?: 'light' | 'dark',
): 'light' | 'dark' {
  if (previewOverride === 'light' || previewOverride === 'dark') {
    return previewOverride;
  }
  if (themeMode === 'light' || themeMode === 'dark') {
    return themeMode;
  }
  return systemIsDark ? 'dark' : 'light';
}
