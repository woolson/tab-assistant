export type SeasonalTheme =
  | 'christmas'
  | 'newYear'
  | 'springFestival'
  | 'lanternFestival'
  | 'winter';

export type SeasonalMode = 'auto' | SeasonalTheme | 'off';
export type SeasonalPreviewOverride = SeasonalTheme | 'off';

const SEASONAL_THEMES: ReadonlySet<string> = new Set<SeasonalTheme>([
  'christmas',
  'newYear',
  'springFestival',
  'lanternFestival',
  'winter',
]);

export const isSeasonalTheme = (value: unknown): value is SeasonalTheme => (
  typeof value === 'string' && SEASONAL_THEMES.has(value)
);

export const isSeasonalMode = (value: unknown): value is SeasonalMode => (
  value === 'auto' || value === 'off' || isSeasonalTheme(value)
);

/**
 * Normalize stored settings, preserving compatibility with boolean `seasonalDecorEnabled`.
 */
export function normalizeSeasonalMode(storedSettings?: unknown): SeasonalMode {
  const record = storedSettings && typeof storedSettings === 'object'
    ? (storedSettings as Record<string, unknown>)
    : undefined;
  const mode = record?.seasonalMode;
  if (isSeasonalMode(mode)) {
    return mode;
  }
  if (record?.seasonalDecorEnabled === false) {
    return 'off';
  }
  return 'auto';
}

let chineseLunarFormatter: Intl.DateTimeFormat | undefined;

function getLunarFormatter(): Intl.DateTimeFormat | undefined {
  if (chineseLunarFormatter) return chineseLunarFormatter;
  try {
    chineseLunarFormatter = new Intl.DateTimeFormat('en-u-ca-chinese', {
      month: 'numeric',
      day: 'numeric',
    });
    return chineseLunarFormatter;
  } catch {
    return undefined;
  }
}

export interface ChineseLunarMonthDay {
  month: number;
  day: number;
  isLeapMonth: boolean;
}

/**
 * Extract Chinese lunar month and day using built-in ICU calendar (`en-u-ca-chinese`).
 * Leap months produce values such as `6bis` and are flagged via `isLeapMonth: true`.
 */
export function getChineseLunarMonthDay(date: Date): ChineseLunarMonthDay | undefined {
  const formatter = getLunarFormatter();
  if (!formatter) return undefined;
  try {
    const parts = formatter.formatToParts(date);
    const rawMonth = parts.find(part => part.type === 'month')?.value;
    const rawDay = parts.find(part => part.type === 'day')?.value;
    if (!rawMonth || !rawDay) return undefined;
    const isLeapMonth = !/^\d+$/.test(rawMonth);
    const month = Number.parseInt(rawMonth, 10);
    const day = Number.parseInt(rawDay, 10);
    if (!Number.isFinite(month) || !Number.isFinite(day)) return undefined;
    return { month, day, isLeapMonth };
  } catch {
    return undefined;
  }
}

/**
 * Automatic holiday calendar (local date):
 * - Christmas (`christmas`):         Dec 10 – Dec 26
 * - New Year (`newYear`):            Dec 27 – Jan 5
 * - Lunar New Year (`springFestival`): Lunar Dec 28 – Lunar Jan 7
 * - Lantern Festival (`lanternFestival`): Lunar Jan 13 – Lunar Jan 16
 */
export function detectAutoSeasonalTheme(now: Date = new Date()): SeasonalTheme | undefined {
  const month = now.getMonth(); // 0-indexed: 11 = Dec, 0 = Jan
  const day = now.getDate();

  if (month === 11 && day >= 10 && day <= 26) {
    return 'christmas';
  }
  if ((month === 11 && day >= 27) || (month === 0 && day <= 5)) {
    return 'newYear';
  }

  const lunar = getChineseLunarMonthDay(now);
  if (lunar && !lunar.isLeapMonth) {
    if ((lunar.month === 12 && lunar.day >= 28) || (lunar.month === 1 && lunar.day >= 1 && lunar.day <= 7)) {
      return 'springFestival';
    }
    if (lunar.month === 1 && lunar.day >= 13 && lunar.day <= 16) {
      return 'lanternFestival';
    }
  }

  return undefined;
}

export function isWinterHolidaySeason(now: Date = new Date()): boolean {
  return detectAutoSeasonalTheme(now) !== undefined;
}

export function parseSeasonalPreviewParam(value: string | null | undefined): SeasonalPreviewOverride | undefined {
  if (isSeasonalTheme(value)) return value;
  if (value === 'off' || value === 'none' || value === 'false' || value === '0') return 'off';
  return undefined;
}

export function resolveSeasonalTheme(options: {
  mode?: SeasonalMode;
  enabled?: boolean;
  now?: Date;
  preview?: SeasonalPreviewOverride;
} = {}): SeasonalTheme | undefined {
  const { mode, enabled, now, preview } = options;
  if (preview === 'off') return undefined;
  if (isSeasonalTheme(preview)) return preview;

  const effectiveMode: SeasonalMode = mode ?? (enabled === false ? 'off' : 'auto');
  if (effectiveMode === 'off') return undefined;
  if (isSeasonalTheme(effectiveMode)) return effectiveMode;
  return detectAutoSeasonalTheme(now);
}

export function applyDocumentSeasonalTheme(
  theme: SeasonalTheme | undefined,
  root: Pick<HTMLElement, 'dataset'> | undefined = typeof document !== 'undefined' ? document.documentElement : undefined,
): void {
  if (!root) return;
  if (theme) {
    root.dataset.seasonal = theme;
  } else {
    delete root.dataset.seasonal;
  }
}
