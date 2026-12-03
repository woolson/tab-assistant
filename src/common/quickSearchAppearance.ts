export type QuickSearchMaterial = 'classic' | 'frosted' | 'liquid'
export const QUICK_SEARCH_CORNER_RADIUS = 38

export interface QuickSearchAppearance {
  quickSearchMaterial: QuickSearchMaterial
  quickSearchTransparency: number
  quickSearchBlur: number
  theme: 'system' | 'light' | 'dark'
}

/** Normalize legacy settings and bound the cost/contrast of custom glass effects. */
export function quickSearchAppearance(value?: unknown): QuickSearchAppearance {
  const settings = value && typeof value === 'object' ? value as Partial<QuickSearchAppearance> : {}
  const number = (input: unknown, fallback: number, min: number, max: number) => typeof input === 'number' && Number.isFinite(input) ? Math.round(Math.min(max, Math.max(min, input))) : fallback
  const material = settings.quickSearchMaterial
  return {
    quickSearchMaterial: material === 'classic' || material === 'liquid' ? material : 'frosted',
    quickSearchTransparency: number(settings.quickSearchTransparency, 45, 20, 80),
    quickSearchBlur: number(settings.quickSearchBlur, material === 'liquid' ? 8 : 24, 8, 40),
    theme: settings.theme === 'dark' || settings.theme === 'light' ? settings.theme : 'system',
  }
}

export function quickSearchGlassVariables(appearance: QuickSearchAppearance): Record<string, string> {
  const dark = appearance.theme === 'dark'
  let opacity = dark ? .76 : .72
  let blur = dark ? 28 : 24
  if (appearance.quickSearchMaterial === 'classic') {
    opacity = 1
    blur = appearance.quickSearchBlur
  } else if (appearance.quickSearchMaterial === 'liquid') {
    // The whole lens shares one tint so the backdrop flows through the rim into the center.
    const density = 1 - appearance.quickSearchTransparency / 100
    opacity = (dark ? .63 : .56) + density * .10
    blur = 4 + Math.round(appearance.quickSearchBlur / 6)
  }
  return { '--qs-glass-opacity': opacity.toFixed(2), '--qs-glass-blur': `${blur}px`, '--qs-corner-radius': `${QUICK_SEARCH_CORNER_RADIUS}px` }
}
