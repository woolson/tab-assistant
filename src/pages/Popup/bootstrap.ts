import { FEATURE_FLAGS } from '@/common/features';
import {
  applyDocumentSeasonalTheme,
  normalizeSeasonalMode,
  parseSeasonalPreviewParam,
  resolveSeasonalTheme,
} from '@/common/seasonal';
import {
  BootPreferences,
  extractBootPreferences,
  isSupportedLanguage,
  readCachedBootPreferences,
  resolveEffectiveTheme,
  writeCachedBootPreferences,
} from './bootPreferences';
import {
  readPopupSceneCache,
  resolveInitialPopupPage,
} from './popupViewCache';

type ExtensionSurface = 'popup' | 'sidepanel';

const SETTING_STORAGE_KEY = 'TA_SETTING';
const BOOT_PREFERENCES_TIMEOUT_MS = 120;

const surface: ExtensionSurface = document.documentElement.dataset.surface === 'sidepanel'
  ? 'sidepanel'
  : 'popup';

const searchParams = new URLSearchParams(window.location.search);
if (searchParams.get('transfer') === 'import') {
  document.documentElement.dataset.transfer = 'import';
}

const previewThemeParam = searchParams.get('theme');
const previewThemeOverride = previewThemeParam === 'light' || previewThemeParam === 'dark'
  ? previewThemeParam
  : undefined;
const previewLanguageParam = searchParams.get('lang');
const previewLanguageOverride = isSupportedLanguage(previewLanguageParam)
  ? previewLanguageParam
  : undefined;
const previewSeasonalOverride = parseSeasonalPreviewParam(searchParams.get('seasonal'));

const applyDocumentBootPreferences = (preferences: BootPreferences) => {
  const systemIsDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = resolveEffectiveTheme(
    preferences.theme,
    systemIsDark,
    previewThemeOverride,
  );
  applyDocumentSeasonalTheme(resolveSeasonalTheme({
    mode: normalizeSeasonalMode(preferences),
    preview: previewSeasonalOverride,
  }));
  const initialLang = previewLanguageOverride || preferences.language;
  if (initialLang) {
    document.documentElement.lang = initialLang;
  }
};

const cachedPreferences = readCachedBootPreferences();
applyDocumentBootPreferences(cachedPreferences);

const initialScene = readPopupSceneCache();
const initialBootPage = resolveInitialPopupPage({
  surface,
  search: window.location.search,
  aiGroupingEnabled: FEATURE_FLAGS.aiGrouping,
  scene: initialScene,
});
document.documentElement.dataset.bootPage = initialBootPage;

const BOOT_NAV_INDEX: Record<string, number> = {
  tabOverview: 0,
  bookmarks: 1,
  rules: 2,
  setting: 3,
  logs: 4,
  about: 4,
};

const whenDomReady = (callback: () => void) => {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', callback, { once: true });
    return;
  }
  callback();
};

whenDomReady(() => {
  const selector = surface === 'sidepanel' ? '.sidepanel-boot-tab' : '.popup-boot-nav-item';
  const navItems = document.querySelectorAll<HTMLElement>(selector);
  if (!navItems.length) return;
  const targetIndex = Math.min(BOOT_NAV_INDEX[initialBootPage] ?? 0, navItems.length - 1);
  navItems.forEach((item, index) => {
    item.classList.toggle('is-active', index === targetIndex);
  });
});

const loadInitialBootPreferences = (): Promise<BootPreferences> => {
  if (typeof chrome === 'undefined' || !chrome.storage?.sync) {
    return Promise.resolve(cachedPreferences);
  }

  return new Promise(resolve => {
    let settled = false;
    const finish = (preferences: BootPreferences) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(preferences);
    };

    const timer = window.setTimeout(() => {
      finish(cachedPreferences);
    }, BOOT_PREFERENCES_TIMEOUT_MS);

    chrome.storage.sync.get([SETTING_STORAGE_KEY])
      .then(res => {
        const next = extractBootPreferences(res?.[SETTING_STORAGE_KEY]);
        writeCachedBootPreferences(next);
        applyDocumentBootPreferences(next);
        finish(next);
      })
      .catch(() => {
        finish(cachedPreferences);
      });
  });
};

const initialPreferencesPromise = loadInitialBootPreferences();

const loadApplication = () => {
  const mount = () => {
    Promise.all([import('./index'), initialPreferencesPromise])
      .then(async ([module, initialPreferences]) => {
        await module.preloadPopupPage(initialBootPage);
        whenDomReady(() => module.mountExtensionApp(surface, initialPreferences));
      })
      .catch(error => {
        console.error('Failed to load TabAssistant application', error);

        whenDomReady(() => {
          const status = document.querySelector<HTMLElement>('[data-popup-boot-status]');
          if (status) status.textContent = 'Failed to load';
        });
      });
  };

  if (surface === 'sidepanel') {
    mount();
    return;
  }

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      mount();
    });
  });
};

loadApplication();
