import { getLocales } from 'expo-localization';
import type { Locale } from '../i18n';
import { setApiLocale } from './api';
import { DEFAULT_CAR, normalizeCarPrefs, type CarPrefs } from './carTheme';
import { cacheGet, cacheSet } from './kv';
import { createStore } from './store';

export type ThemePref = 'system' | 'dark' | 'light';

export interface Prefs {
  locale: Locale;
  theme: ThemePref;
  /** Quran: chosen reciter (uuid), translation (uuid | 'off' | null = default), tafsir (uuid | null = default) */
  reciterId: string | null;
  translationId: string | null;
  tafsirId: string | null;
  quranFontScale: number;
  /** TV category filter */
  tvCategory: string | null;
  /** Android Auto look (theme, tabs, layout, logos) */
  car: CarPrefs;
}

function deviceLocale(): Locale {
  try {
    const tag = (getLocales()[0]?.languageTag ?? 'ar').toLowerCase();
    if (tag.startsWith('ckb') || tag.startsWith('ku')) return 'ku';
    if (tag.startsWith('en')) return 'en';
  } catch {
    // default below
  }
  return 'ar';
}

const DEFAULTS: Prefs = {
  locale: deviceLocale(),
  theme: 'dark',
  reciterId: null,
  translationId: null,
  tafsirId: null,
  quranFontScale: 1,
  tvCategory: null,
  car: DEFAULT_CAR,
};

export const prefsStore = createStore<Prefs>(DEFAULTS);
setApiLocale(DEFAULTS.locale);

const KEY = 'iqc.prefs.v1';

export async function loadPrefs(): Promise<void> {
  const saved = await cacheGet<Partial<Prefs>>(KEY);
  if (saved) prefsStore.set({ ...DEFAULTS, ...saved, car: normalizeCarPrefs(saved.car) });
  setApiLocale(prefsStore.get().locale);
}

export function setPrefs(patch: Partial<Prefs>): void {
  prefsStore.set((p) => ({ ...p, ...patch }));
  setApiLocale(prefsStore.get().locale);
  void cacheSet(KEY, prefsStore.get());
}

export function setCarPrefs(patch: Partial<CarPrefs>): void {
  setPrefs({ car: normalizeCarPrefs({ ...prefsStore.get().car, ...patch }) });
}
