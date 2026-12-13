import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AUTO_CLOSE_MAX_MINUTES,
  createSettingsAutoSaver,
  isValidAutoCloseMinutes,
  normalizeAutoCloseMinutes,
  resolveImmediateSettingChange,
  type SettingPatch,
} from './autoSaveSettings';

test('resolveImmediateSettingChange distinguishes UI-only settings from background-reload settings', () => {
  const uiChange = resolveImmediateSettingChange({
    theme: 'dark',
    language: 'en-US',
    seasonalMode: 'off',
    quickSearchMaterial: 'liquid',
  });

  assert.deepEqual(uiChange, {
    patch: {
      theme: 'dark',
      language: 'en-US',
      seasonalMode: 'off',
      seasonalDecorEnabled: false,
      quickSearchMaterial: 'liquid',
    },
    reloadBackground: false,
    autoCloseMinutesChanged: false,
    autoCloseMinutesValue: undefined,
  });

  const toolbarChange = resolveImmediateSettingChange({ toolbarEntry: 'sidepanel' });
  assert.equal(toolbarChange.reloadBackground, true);
  assert.deepEqual(toolbarChange.patch, { toolbarEntry: 'sidepanel' });

  const keywordClear = resolveImmediateSettingChange({ removeKeywordList: undefined });
  assert.equal(keywordClear.reloadBackground, true);
  assert.deepEqual(keywordClear.patch, { removeKeywordList: [] });

  const autoCloseToggle = resolveImmediateSettingChange({ autoCloseEnabled: true });
  assert.equal(autoCloseToggle.reloadBackground, true);
  assert.deepEqual(autoCloseToggle.patch, { autoCloseEnabled: true });

  const minutesTyping = resolveImmediateSettingChange({ autoCloseMinutes: 15 });
  assert.equal(minutesTyping.patch, undefined);
  assert.equal(minutesTyping.reloadBackground, false);
  assert.equal(minutesTyping.autoCloseMinutesChanged, true);
  assert.equal(minutesTyping.autoCloseMinutesValue, 15);
});

test('autoCloseMinutes validation rejects empty or out-of-range typing states and normalizes on blur', () => {
  assert.equal(isValidAutoCloseMinutes(1), true);
  assert.equal(isValidAutoCloseMinutes(AUTO_CLOSE_MAX_MINUTES), true);
  assert.equal(isValidAutoCloseMinutes(0), false);
  assert.equal(isValidAutoCloseMinutes(1.5), false);
  assert.equal(isValidAutoCloseMinutes(null), false);
  assert.equal(isValidAutoCloseMinutes(AUTO_CLOSE_MAX_MINUTES + 1), false);

  assert.equal(normalizeAutoCloseMinutes(null, 45), 45);
  assert.equal(normalizeAutoCloseMinutes(undefined, 45), 45);
  assert.equal(normalizeAutoCloseMinutes(0, 45), 1);
  assert.equal(normalizeAutoCloseMinutes(AUTO_CLOSE_MAX_MINUTES + 99, 45), AUTO_CLOSE_MAX_MINUTES);
  assert.equal(normalizeAutoCloseMinutes(12.6, 45), 13);
});

test('createSettingsAutoSaver coalesces concurrent patches without losing fields or reload notifications', async () => {
  let stored: SettingPatch = {
    remove3w: false,
    removeKeywordList: ['www.'],
    quickSearchTransparency: 55,
    quickSearchBlur: 32,
  };
  const writes: SettingPatch[] = [];
  let reloadCount = 0;

  let releaseFirstRead!: () => void;
  let firstReadBlocked = true;
  const firstReadGate = new Promise<void>(resolve => {
    releaseFirstRead = resolve;
  });

  const saver = createSettingsAutoSaver({
    canUseStorage: () => true,
    readSetting: async () => {
      if (firstReadBlocked) {
        firstReadBlocked = false;
        await firstReadGate;
      }
      return { ...stored };
    },
    writeSetting: async next => {
      stored = { ...next };
      writes.push({ ...next });
    },
    notifyReload: () => {
      reloadCount += 1;
    },
  });

  const first = saver.save({ theme: 'dark' });
  const second = saver.save({ toolbarEntry: 'sidepanel' }, { reloadBackground: true });
  const third = saver.save({ language: 'en-US' });

  assert.equal(saver.hasPendingWrites(), true);
  releaseFirstRead();
  await Promise.all([first, second, third]);
  await saver.flush();

  assert.equal(saver.hasPendingWrites(), false);
  assert.equal(writes.length, 1);
  assert.equal(reloadCount, 1);
  assert.deepEqual(stored, {
    remove3w: false,
    removeKeywordList: ['www.'],
    quickSearchTransparency: 55,
    quickSearchBlur: 32,
    theme: 'dark',
    toolbarEntry: 'sidepanel',
    language: 'en-US',
  });
});

test('createSettingsAutoSaver carries reload flag across chained write batches and recovers after write failure', async () => {
  let stored: SettingPatch = { theme: 'system' };
  let reloadCount = 0;
  let shouldFailNextWrite = false;
  let onFirstWriteStarted: (() => void) | undefined;

  const saver = createSettingsAutoSaver({
    canUseStorage: () => true,
    readSetting: async () => ({ ...stored }),
    writeSetting: async next => {
      if (onFirstWriteStarted) {
        const hook = onFirstWriteStarted;
        onFirstWriteStarted = undefined;
        hook();
      }
      if (shouldFailNextWrite) {
        shouldFailNextWrite = false;
        throw new Error('quota exceeded');
      }
      stored = { ...next };
    },
    notifyReload: () => {
      reloadCount += 1;
    },
  });

  let secondSavePromise!: Promise<void>;
  onFirstWriteStarted = () => {
    // Queued while batch 1 is already inside writeSetting (batch 1 had reloadBackground=true, batch 2 has false).
    secondSavePromise = saver.save({ theme: 'light' }, { reloadBackground: false });
  };

  await saver.save({ autoCloseEnabled: true }, { reloadBackground: true });
  await secondSavePromise;

  assert.equal(reloadCount, 1);
  assert.deepEqual(stored, { theme: 'light', autoCloseEnabled: true });

  shouldFailNextWrite = true;
  await assert.rejects(saver.save({ language: 'en-US' }), /quota exceeded/);

  await saver.save({ language: 'zh-CN' });
  assert.equal(stored.language, 'zh-CN');
});
