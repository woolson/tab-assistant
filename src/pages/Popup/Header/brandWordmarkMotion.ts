export const BRAND_HANDWRITING_INTERVAL_MS = 5 * 60 * 1000;

export interface BrandStrokeSegment {
  d: string;
  delayMs: number;
  durationMs: number;
  strokeWidth?: number;
  isDot?: boolean;
}

/**
 * Sequential monoline strokes for "TabAssistant" in viewBox "0 0 242 50".
 * Designed for high legibility at compact sidebar sizes while preserving
 * natural connected handwriting flow inspired by the iOS "hello" screen.
 */
export const BRAND_WORDMARK_STROKES: readonly BrandStrokeSegment[] = [
  // 1. "T" top wave bar & vertical stem
  {
    d: 'M 5.8 12.6 C 11.2 9.6, 18.4 11.0, 25.0 10.2 C 28.0 9.8, 30.2 9.0, 31.8 8.2',
    delayMs: 40,
    durationMs: 130,
  },
  {
    d: 'M 19.6 10.4 C 18.1 20.0, 16.5 30.2, 15.2 38.0 C 14.7 40.8, 16.6 41.8, 19.8 39.6',
    delayMs: 155,
    durationMs: 145,
  },
  // 2. "a" oval bowl + stem with ligature into "b"
  {
    d: 'M 41.2 25.6 C 39.8 22.0, 34.0 21.4, 30.2 25.0 C 26.5 28.6, 26.2 37.4, 30.8 40.5 C 34.8 42.5, 39.8 38.6, 41.8 29.0',
    delayMs: 285,
    durationMs: 165,
  },
  {
    d: 'M 42.3 22.8 C 41.5 28.8, 40.8 35.0, 40.5 38.6 C 40.3 41.1, 43.4 41.3, 48.6 35.4',
    delayMs: 435,
    durationMs: 110,
  },
  // 3. "b" ascender stem + clean round bowl
  {
    d: 'M 52.0 9.6 C 50.6 19.6, 49.1 30.4, 48.0 39.6 C 49.4 31.8, 52.8 22.8, 58.6 22.6 C 64.2 22.4, 66.2 28.2, 64.5 34.8 C 63.0 40.2, 57.2 42.2, 51.2 40.2 C 49.6 39.6, 48.6 38.8, 48.1 38.0',
    delayMs: 530,
    durationMs: 245,
  },
  // 4. Capital "A" arch + crossbar
  {
    d: 'M 69.8 39.4 C 70.8 41.2, 72.0 40.8, 73.2 37.4 C 76.4 28.2, 80.5 16.2, 84.2 10.4 C 85.1 9.0, 86.3 9.1, 86.9 10.8 C 89.0 17.2, 91.0 29.4, 92.8 38.8 C 93.3 41.0, 95.2 41.3, 98.0 39.0',
    delayMs: 775,
    durationMs: 230,
  },
  {
    d: 'M 75.4 29.8 C 80.8 28.5, 87.0 28.5, 92.4 29.2',
    delayMs: 995,
    durationMs: 95,
  },
  // 5. "s" #1
  {
    d: 'M 113.0 25.0 C 111.5 22.0, 105.2 21.6, 102.5 24.6 C 100.0 27.4, 102.4 30.0, 107.4 31.5 C 112.5 33.0, 114.4 36.4, 111.4 39.6 C 108.4 42.2, 102.2 41.6, 100.0 38.6',
    delayMs: 1085,
    durationMs: 145,
  },
  // 6. "s" #2
  {
    d: 'M 131.0 25.0 C 129.5 22.0, 123.2 21.6, 120.5 24.6 C 118.0 27.4, 120.4 30.0, 125.4 31.5 C 130.5 33.0, 132.4 36.4, 129.4 39.6 C 126.4 42.2, 120.2 41.6, 118.0 38.6',
    delayMs: 1215,
    durationMs: 145,
  },
  // 7. "i" stem + dot
  {
    d: 'M 140.6 22.8 C 139.6 28.8, 138.6 34.8, 138.2 38.6 C 137.9 41.0, 140.0 41.4, 143.4 38.8',
    delayMs: 1345,
    durationMs: 95,
  },
  {
    d: 'M 141.9 15.1 L 142.1 15.7',
    delayMs: 1440,
    durationMs: 70,
    strokeWidth: 4.3,
    isDot: true,
  },
  // 8. "s" #3
  {
    d: 'M 158.8 25.0 C 157.3 22.0, 151.0 21.6, 148.3 24.6 C 145.8 27.4, 148.2 30.0, 153.2 31.5 C 158.3 33.0, 160.2 36.4, 157.2 39.6 C 154.2 42.2, 148.0 41.6, 145.8 38.6',
    delayMs: 1495,
    durationMs: 145,
  },
  // 9. "t" #1 stem + crossbar
  {
    d: 'M 170.8 13.8 C 169.4 22.6, 168.0 31.6, 167.3 38.4 C 167.0 41.0, 169.4 41.5, 173.4 39.0',
    delayMs: 1625,
    durationMs: 120,
  },
  {
    d: 'M 164.0 22.6 C 168.4 21.9, 173.0 21.8, 177.0 22.1',
    delayMs: 1735,
    durationMs: 80,
  },
  // 10. "a" #2 oval bowl + stem with ligature into "n"
  {
    d: 'M 192.8 25.6 C 191.4 22.0, 185.6 21.4, 181.8 25.0 C 178.1 28.6, 177.8 37.4, 182.4 40.5 C 186.4 42.5, 191.4 38.6, 193.4 29.0',
    delayMs: 1805,
    durationMs: 160,
  },
  {
    d: 'M 193.9 22.8 C 193.1 28.8, 192.4 35.0, 192.1 38.6 C 191.9 41.1, 194.8 41.3, 200.2 35.4',
    delayMs: 1950,
    durationMs: 105,
  },
  // 11. "n" stem + arch + ligature into final "t"
  {
    d: 'M 202.0 23.0 C 201.2 28.6, 200.4 34.8, 199.8 40.4 C 201.4 32.6, 204.8 23.0, 210.8 22.6 C 215.4 22.2, 217.2 25.8, 216.0 32.2 C 215.4 35.6, 215.0 37.6, 214.8 38.8 C 214.5 41.1, 217.6 41.3, 226.0 34.8',
    delayMs: 2040,
    durationMs: 195,
  },
  // 12. "t" #2 stem + finishing curl + crossbar
  {
    d: 'M 229.0 13.8 C 227.6 22.6, 226.2 31.6, 225.5 38.4 C 225.2 41.0, 228.0 41.6, 233.2 38.6',
    delayMs: 2220,
    durationMs: 130,
  },
  {
    d: 'M 222.2 22.6 C 227.0 21.9, 232.2 21.8, 237.0 22.1',
    delayMs: 2340,
    durationMs: 95,
  },
];

export interface HandwritingReplayLoopDeps {
  intervalMs?: number;
  now?: () => number;
  isDocumentHidden?: () => boolean;
  setTimer?: (callback: () => void, ms: number) => number;
  clearTimer?: (id: number) => void;
  subscribeVisibilityChange?: (listener: () => void) => () => void;
  onReplay: () => void;
}

/**
 * Schedules a recurring handwriting replay every `intervalMs` (default 5 minutes).
 * If the document is hidden when the interval elapses, defers the replay until
 * the surface becomes visible again, then schedules the next 5-minute cycle.
 */
export function startHandwritingReplayLoop(deps: HandwritingReplayLoopDeps): () => void {
  const intervalMs = deps.intervalMs ?? BRAND_HANDWRITING_INTERVAL_MS;
  const now = deps.now ?? Date.now;
  const isHidden = deps.isDocumentHidden ?? (() => typeof document !== 'undefined' && document.hidden);
  const setTimer = deps.setTimer ?? ((cb, ms) => window.setTimeout(cb, ms));
  const clearTimer = deps.clearTimer ?? (id => window.clearTimeout(id));
  const subscribeVisibility = deps.subscribeVisibilityChange ?? (listener => {
    if (typeof document === 'undefined') return () => {};
    document.addEventListener('visibilitychange', listener);
    return () => document.removeEventListener('visibilitychange', listener);
  });

  let disposed = false;
  let pendingWhileHidden = false;
  let lastPlayedAt = now();
  let timerId: number | undefined;

  const scheduleNext = (delayMs: number) => {
    if (disposed) return;
    if (timerId !== undefined) {
      clearTimer(timerId);
    }
    timerId = setTimer(() => {
      timerId = undefined;
      if (disposed) return;
      if (isHidden()) {
        pendingWhileHidden = true;
        return;
      }
      lastPlayedAt = now();
      deps.onReplay();
      scheduleNext(intervalMs);
    }, Math.max(0, delayMs));
  };

  const unsubscribeVisibility = subscribeVisibility(() => {
    if (disposed || isHidden()) return;
    if (pendingWhileHidden || now() - lastPlayedAt >= intervalMs) {
      pendingWhileHidden = false;
      lastPlayedAt = now();
      deps.onReplay();
      scheduleNext(intervalMs);
    }
  });

  scheduleNext(intervalMs);

  return () => {
    disposed = true;
    if (timerId !== undefined) {
      clearTimer(timerId);
      timerId = undefined;
    }
    unsubscribeVisibility();
  };
}
