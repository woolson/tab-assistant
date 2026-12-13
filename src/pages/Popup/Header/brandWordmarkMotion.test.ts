import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BRAND_HANDWRITING_INTERVAL_MS,
  BRAND_WORDMARK_STROKES,
  startHandwritingReplayLoop,
} from './brandWordmarkMotion';

test('BRAND_WORDMARK_STROKES progresses monotonically and completes within a crisp iOS-hello duration', () => {
  assert.equal(BRAND_HANDWRITING_INTERVAL_MS, 5 * 60 * 1000);
  assert.ok(BRAND_WORDMARK_STROKES.length >= 12);

  let previousDelay = -1;
  let maxEndMs = 0;
  for (const stroke of BRAND_WORDMARK_STROKES) {
    assert.ok(stroke.d.startsWith('M '), 'each stroke starts with an explicit move command');
    assert.ok(!stroke.d.slice(2).includes(' M '), 'each animated stroke is a single continuous subpath');
    assert.ok(stroke.delayMs >= previousDelay, 'strokes draw in sequential writing order');
    assert.ok(stroke.durationMs > 0);
    previousDelay = stroke.delayMs;
    maxEndMs = Math.max(maxEndMs, stroke.delayMs + stroke.durationMs);
  }

  assert.ok(maxEndMs >= 1800 && maxEndMs <= 3000);
});

test('startHandwritingReplayLoop replays every 5 minutes and defers hidden replays until visible', () => {
  let currentTime = 1_000;
  let hidden = false;
  let nextTimerId = 1;
  let replayCount = 0;
  let visibilityListener: (() => void) | undefined;
  const timers = new Map<number, { dueAt: number; callback: () => void }>();

  const runTimersUpTo = (targetTime: number) => {
    currentTime = targetTime;
    for (const [id, entry] of Array.from(timers.entries())) {
      if (entry.dueAt <= currentTime) {
        timers.delete(id);
        entry.callback();
      }
    }
  };

  const stop = startHandwritingReplayLoop({
    now: () => currentTime,
    isDocumentHidden: () => hidden,
    setTimer: (callback, ms) => {
      const id = nextTimerId++;
      timers.set(id, { dueAt: currentTime + ms, callback });
      return id;
    },
    clearTimer: id => {
      timers.delete(id);
    },
    subscribeVisibilityChange: listener => {
      visibilityListener = listener;
      return () => {
        visibilityListener = undefined;
      };
    },
    onReplay: () => {
      replayCount += 1;
    },
  });

  // Does not replay before 5 minutes.
  runTimersUpTo(1_000 + BRAND_HANDWRITING_INTERVAL_MS - 1);
  assert.equal(replayCount, 0);

  // Replays right at 5 minutes when visible.
  runTimersUpTo(1_000 + BRAND_HANDWRITING_INTERVAL_MS);
  assert.equal(replayCount, 1);

  // When hidden at the next 5-minute mark, defers until document becomes visible again.
  hidden = true;
  runTimersUpTo(1_000 + BRAND_HANDWRITING_INTERVAL_MS * 2);
  assert.equal(replayCount, 1);

  hidden = false;
  currentTime += 15_000;
  visibilityListener?.();
  assert.equal(replayCount, 2);

  // Next 5-minute cycle is measured from when the deferred replay actually played.
  runTimersUpTo(currentTime + BRAND_HANDWRITING_INTERVAL_MS);
  assert.equal(replayCount, 3);

  stop();
  assert.equal(timers.size, 0);
  assert.equal(visibilityListener, undefined);
});
