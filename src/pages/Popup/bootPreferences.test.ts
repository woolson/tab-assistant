import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOOT_PREFERENCES_STORAGE_KEY,
  extractBootPreferences,
  readCachedBootPreferences,
  resolveEffectiveTheme,
  writeCachedBootPreferences,
} from './bootPreferences';

function createMemoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

test('resolveEffectiveTheme keeps explicit light mode even when browser is dark', () => {
  assert.equal(resolveEffectiveTheme('light', true), 'light');
  assert.equal(resolveEffectiveTheme('dark', false), 'dark');
  assert.equal(resolveEffectiveTheme('system', true), 'dark');
  assert.equal(resolveEffectiveTheme('system', false), 'light');
  assert.equal(resolveEffectiveTheme(undefined, true), 'dark');
  assert.equal(resolveEffectiveTheme('dark', true, 'light'), 'light');
});

test('extractBootPreferences normalizes missing or invalid theme back to system', () => {
  assert.deepEqual(extractBootPreferences({ theme: 'light', language: 'zh-CN' }), {
    theme: 'light',
    language: 'zh-CN',
  });
  assert.deepEqual(extractBootPreferences({ theme: 'dark', seasonalDecorEnabled: false }), {
    theme: 'dark',
    seasonalDecorEnabled: false,
  });
  assert.deepEqual(extractBootPreferences({ theme: 'dark', seasonalMode: 'christmas' }), {
    theme: 'dark',
    seasonalMode: 'christmas',
  });
  assert.deepEqual(extractBootPreferences({ theme: 'invalid', language: 'fr' }), {
    theme: 'system',
  });
  assert.deepEqual(extractBootPreferences(undefined), {
    theme: 'system',
  });
});

test('writeCachedBootPreferences merges and persists valid preferences safely', () => {
  const storage = createMemoryStorage();

  writeCachedBootPreferences({ theme: 'light' }, storage);
  assert.deepEqual(readCachedBootPreferences(storage), { theme: 'light' });

  writeCachedBootPreferences({ language: 'en-US' }, storage);
  assert.deepEqual(readCachedBootPreferences(storage), {
    theme: 'light',
    language: 'en-US',
  });

  storage.setItem(BOOT_PREFERENCES_STORAGE_KEY, '{broken-json');
  assert.deepEqual(readCachedBootPreferences(storage), {});
});
