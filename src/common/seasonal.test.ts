import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDocumentSeasonalTheme,
  detectAutoSeasonalTheme,
  getChineseLunarMonthDay,
  isSeasonalMode,
  isWinterHolidaySeason,
  normalizeSeasonalMode,
  parseSeasonalPreviewParam,
  resolveSeasonalTheme,
} from './seasonal';

test('detectAutoSeasonalTheme maps Christmas, New Year, Lunar New Year and Lantern Festival accurately', () => {
  // Christmas: Dec 10 – Dec 26
  assert.equal(detectAutoSeasonalTheme(new Date(2026, 11, 9, 23, 59)), undefined);
  assert.equal(detectAutoSeasonalTheme(new Date(2026, 11, 10, 0, 0)), 'christmas');
  assert.equal(detectAutoSeasonalTheme(new Date(2026, 11, 25, 12, 0)), 'christmas');
  assert.equal(detectAutoSeasonalTheme(new Date(2026, 11, 26, 23, 59)), 'christmas');

  // New Year's Day window: Dec 27 – Jan 5
  assert.equal(detectAutoSeasonalTheme(new Date(2026, 11, 27, 0, 0)), 'newYear');
  assert.equal(detectAutoSeasonalTheme(new Date(2026, 11, 31, 23, 59)), 'newYear');
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 0, 1, 0, 0)), 'newYear');
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 0, 5, 23, 59)), 'newYear');
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 0, 6, 12, 0)), undefined);

  // 2027 Lunar New Year (Spring Festival is Feb 7, 2027; Lunar Dec 28 = Feb 4, Lunar Jan 7 = Feb 13)
  assert.deepEqual(getChineseLunarMonthDay(new Date(2027, 1, 4, 12, 0)), {
    month: 12,
    day: 28,
    isLeapMonth: false,
  });
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 1, 3, 12, 0)), undefined);
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 1, 4, 12, 0)), 'springFestival');
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 1, 6, 20, 0)), 'springFestival'); // Lunar New Year's Eve (Dec 30)
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 1, 7, 9, 0)), 'springFestival');  // Lunar Jan 1
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 1, 13, 18, 0)), 'springFestival'); // Lunar Jan 7
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 1, 14, 12, 0)), undefined);       // Lunar Jan 8

  // 2027 Lantern Festival (Lunar Jan 15 = Feb 21, 2027; window Lunar Jan 13–16 = Feb 19–22)
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 1, 18, 12, 0)), undefined);
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 1, 19, 12, 0)), 'lanternFestival');
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 1, 21, 20, 0)), 'lanternFestival');
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 1, 22, 20, 0)), 'lanternFestival');
  assert.equal(detectAutoSeasonalTheme(new Date(2027, 1, 23, 12, 0)), undefined);

  assert.equal(isWinterHolidaySeason(new Date(2026, 11, 24)), true);
  assert.equal(isWinterHolidaySeason(new Date(2026, 6, 15)), false);
});

test('normalizeSeasonalMode handles all explicit holiday modes and legacy boolean fallback', () => {
  for (const mode of ['auto', 'christmas', 'newYear', 'springFestival', 'lanternFestival', 'winter', 'off']) {
    assert.equal(isSeasonalMode(mode), true);
  }
  assert.equal(isSeasonalMode('unknown'), false);
  assert.equal(normalizeSeasonalMode(undefined), 'auto');
  assert.equal(normalizeSeasonalMode({ seasonalDecorEnabled: false }), 'off');
  assert.equal(normalizeSeasonalMode({ seasonalMode: 'springFestival' }), 'springFestival');
  assert.equal(normalizeSeasonalMode({ seasonalMode: 'lanternFestival' }), 'lanternFestival');
  assert.equal(normalizeSeasonalMode({ seasonalMode: 'newYear' }), 'newYear');
});

test('resolveSeasonalTheme supports auto, manual holiday switching, off and preview overrides', () => {
  const summerDate = new Date(2026, 5, 20, 12, 0);
  const newYearDate = new Date(2027, 0, 1, 12, 0);

  assert.equal(resolveSeasonalTheme({ mode: 'auto', now: newYearDate }), 'newYear');
  assert.equal(resolveSeasonalTheme({ mode: 'auto', now: summerDate }), undefined);
  assert.equal(resolveSeasonalTheme({ mode: 'newYear', now: summerDate }), 'newYear');
  assert.equal(resolveSeasonalTheme({ mode: 'springFestival', now: summerDate }), 'springFestival');
  assert.equal(resolveSeasonalTheme({ mode: 'lanternFestival', now: summerDate }), 'lanternFestival');
  assert.equal(resolveSeasonalTheme({ mode: 'winter', now: newYearDate }), 'winter');
  assert.equal(resolveSeasonalTheme({ mode: 'off', now: newYearDate }), undefined);
  assert.equal(resolveSeasonalTheme({ mode: 'off', now: summerDate, preview: 'lanternFestival' }), 'lanternFestival');
});

test('parseSeasonalPreviewParam and applyDocumentSeasonalTheme manage all holiday theme attributes', () => {
  assert.equal(parseSeasonalPreviewParam('newYear'), 'newYear');
  assert.equal(parseSeasonalPreviewParam('springFestival'), 'springFestival');
  assert.equal(parseSeasonalPreviewParam('lanternFestival'), 'lanternFestival');
  assert.equal(parseSeasonalPreviewParam('off'), 'off');

  const root = { dataset: {} as DOMStringMap };
  applyDocumentSeasonalTheme('springFestival', root);
  assert.equal(root.dataset.seasonal, 'springFestival');
  applyDocumentSeasonalTheme(undefined, root);
  assert.equal('seasonal' in root.dataset, false);
});
