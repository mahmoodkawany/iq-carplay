import type { Locale } from '../i18n';

/**
 * Android Auto look, chosen in Settings › Car. The car side (Kotlin CarTheme / CarArt)
 * draws the artwork with the same colours; this copy is only for the on-phone preview.
 */
export type CarThemeName = 'vivid' | 'midnight' | 'graphite' | 'emerald' | 'sunset' | 'ocean';
export type CarTab = 'home' | 'quran' | 'radio' | 'tv' | 'music' | 'news' | 'favorites' | 'recent';

export interface CarPrefs {
  theme: CarThemeName;
  /** up to four, in order */
  tabs: CarTab[];
  /** stations, surahs and albums as tiles (grid) or rows (list) */
  layout: 'grid' | 'list';
  /** station and channel logos instead of drawn tiles */
  logos: boolean;
  /** websites, YouTube and live TV on the car's own screen — only while parked, stopped when driving */
  parkedVideo: boolean;
}

export const CAR_TABS: CarTab[] = ['home', 'quran', 'radio', 'tv', 'music', 'news', 'favorites', 'recent'];
export const DEFAULT_CAR: CarPrefs = { theme: 'vivid', tabs: ['home', 'quran', 'radio', 'music'], layout: 'grid', logos: true, parkedVideo: false };
export const MAX_CAR_TABS = 4;

export const CAR_THEMES: { id: CarThemeName; name: Record<Locale, string> }[] = [
  { id: 'vivid', name: { ar: 'ألوان Apple', ku: 'ڕەنگاوڕەنگ', en: 'Vivid' } },
  { id: 'midnight', name: { ar: 'منتصف الليل', ku: 'نیوەشەو', en: 'Midnight' } },
  { id: 'graphite', name: { ar: 'جرافيت', ku: 'گرافیت', en: 'Graphite' } },
  { id: 'emerald', name: { ar: 'زمرّدي وذهبي', ku: 'زمرووتی و زێڕین', en: 'Emerald & gold' } },
  { id: 'sunset', name: { ar: 'غروب', ku: 'ئاوابوون', en: 'Sunset' } },
  { id: 'ocean', name: { ar: 'محيط', ku: 'زەریا', en: 'Ocean' } },
];

type Pair = [string, string];

const VIVID: Record<string, Pair> = {
  quran: ['#2FD37A', '#067A55'],
  radio: ['#FFB340', '#FF3B5C'],
  tv: ['#40A9FF', '#4B3FD8'],
  music: ['#FF6482', '#E0103A'],
  favorites: ['#FFE14D', '#FF8A00'],
  recent: ['#C774F5', '#5E4AE3'],
  home: ['#6EDCFF', '#0A6CFF'],
  news: ['#FF9F45', '#D9480F'],
  dua: ['#34D9C3', '#0E7C86'],
};

const MONO: Record<Exclude<CarThemeName, 'vivid'>, { pair: Pair; glyph: string }> = {
  midnight: { pair: ['#27407A', '#0B1430'], glyph: '#FFFFFF' },
  graphite: { pair: ['#4A4A4F', '#161618'], glyph: '#FFFFFF' },
  emerald: { pair: ['#0F7A5A', '#052E22'], glyph: '#F3D27A' },
  sunset: { pair: ['#FF8A3D', '#C2185B'], glyph: '#FFFFFF' },
  ocean: { pair: ['#22B8F0', '#1238A8'], glyph: '#FFFFFF' },
};

const ORDER = ['quran', 'radio', 'tv', 'music', 'favorites', 'recent', 'home', 'news', 'dua'];

function rotateHue(hex: string, degrees: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (((h * 60 + degrees) % 360) + 360) % 360;
  const s = max === 0 ? 0 : d / max;
  const v = max;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v1: number) => Math.round((v1 + m) * 255).toString(16).padStart(2, '0');
  return `#${to(r1)}${to(g1)}${to(b1)}`.toUpperCase();
}

/** Tile colours (gradient start, end) and glyph colour for a service in a theme. */
export function carColors(theme: CarThemeName, key: string): { start: string; end: string; glyph: string } {
  if (theme === 'vivid') {
    const [start, end] = VIVID[key] ?? VIVID.home!;
    return { start, end, glyph: '#FFFFFF' };
  }
  const m = MONO[theme];
  const offset = ((Math.max(0, ORDER.indexOf(key)) % 7) - 3) * 9;
  return { start: rotateHue(m.pair[0], offset), end: rotateHue(m.pair[1], offset), glyph: m.glyph };
}

export function normalizeCarPrefs(saved: Partial<CarPrefs> | undefined | null): CarPrefs {
  const theme = CAR_THEMES.some((x) => x.id === saved?.theme) ? (saved!.theme as CarThemeName) : DEFAULT_CAR.theme;
  const tabs = (saved?.tabs ?? []).filter((x, i, all) => CAR_TABS.includes(x) && all.indexOf(x) === i).slice(0, MAX_CAR_TABS);
  return {
    theme,
    tabs: tabs.length ? tabs : DEFAULT_CAR.tabs,
    layout: saved?.layout === 'list' ? 'list' : 'grid',
    logos: saved?.logos !== false,
    parkedVideo: saved?.parkedVideo === true,
  };
}
