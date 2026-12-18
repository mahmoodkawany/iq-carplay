import { getLocales } from 'expo-localization';
import type { Locale } from '../i18n';
import { setApiLocale } from './api';
import { DEFAULT_CAR, normalizeCarPrefs, type CarPrefs } from './carTheme';
import { cityById, type AsrSchool, type PrayerMethod } from './prayer';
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
  /** travel prayer when the phone connects to the car, and the adhan at prayer times */
  faith: FaithPrefs;
}

export interface FaithPrefs {
  dua: boolean;
  adhan: boolean;
  /** today's weather read aloud when the phone connects to the car */
  weather: boolean;
  city: string | null;
  method: PrayerMethod;
  asr: AsrSchool;
}

export const DEFAULT_FAITH: FaithPrefs = { dua: false, adhan: false, weather: false, city: null, method: 'mwl', asr: 'shafi' };

export function normalizeFaith(saved: Partial<FaithPrefs> | null | undefined): FaithPrefs {
  const f = saved ?? {};
  return {
    dua: f.dua === true,
    adhan: f.adhan === true,
    weather: f.weather === true,
    city: cityById(f.city) ? f.city! : null,
    method: f.method === 'egypt' || f.method === 'jafari' ? f.method : 'mwl',
    asr: f.asr === 'hanafi' ? 'hanafi' : 'shafi',
  };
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
  faith: DEFAULT_FAITH,
};

export const prefsStore = createStore<Prefs>(DEFAULTS);
setApiLocale(DEFAULTS.locale);

const KEY = 'iqc.prefs.v1';

export async function loadPrefs(): Promise<void> {
  const saved = await cacheGet<Partial<Prefs>>(KEY);
  if (saved) prefsStore.set({ ...DEFAULTS, ...saved, car: normalizeCarPrefs(saved.car), faith: normalizeFaith(saved.faith) });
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

export function setFaithPrefs(patch: Partial<FaithPrefs>): void {
  setPrefs({ faith: normalizeFaith({ ...prefsStore.get().faith, ...patch }) });
}
