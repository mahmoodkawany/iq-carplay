import { pickName, translate, type Locale } from '../i18n';
import type { CarNewsSource } from './carNews';
import type { CarPrefs } from './carTheme';
import type { Favorite } from './favorites';
import type { LicenseView } from './license';
import type { AppContent, QuranCatalog } from './types';

/**
 * What Android Auto may list and play (read by the Kotlin IqcCarService). Pure, so it is
 * unit-tested without a phone. Rules:
 *  - only items the phone itself may play right now carry stream URLs;
 *  - premium items also get a validity window (until the signed offline licence or the
 *    subscription ends, whichever is first); the car side checks it with elapsedRealtime;
 *  - video is never sent: TV channels go as audio (the car player disables video tracks).
 */
export interface CarStreamEntry {
  id: string;
  title: string;
  subtitle: string | null;
  urls: string[];
  premium: boolean;
  /** https logo for the car artwork */
  logo: string | null;
  /** heading the car groups it under (radio category, TV category) */
  group: string | null;
}

export interface CarSnapshot {
  v: 1;
  written_wall: number;
  written_elapsed: number;
  boot_count: number;
  valid_until_wall: number | null;
  valid_until_elapsed: number | null;
  locale: Locale;
  /** how the car looks (theme, tabs, layout, logos) */
  car: CarPrefs;
  labels: Record<string, string>;
  radio: CarStreamEntry[];
  tv: CarStreamEntry[];
  quran: {
    premium: boolean;
    default_reciter: string | null;
    featured: number[];
    chapters: { n: number; title: string; subtitle: string | null }[];
    reciters: { id: string; name: string; audio: Record<string, string> }[];
  };
  favorites: { kind: 'radio' | 'channel' | 'surah'; id: string; title: string }[];
  /** headlines read aloud in the car's news tab */
  news: CarNewsSource[];
}

export interface CarSnapshotInput {
  locale: Locale;
  view: LicenseView;
  content: AppContent | null;
  catalog: QuranCatalog | null;
  /** reciter id → surah number → https audio URL */
  reciterAudio: Record<string, Record<number, string>>;
  preferredReciter: string | null;
  favorites: Favorite[];
  car: CarPrefs;
  news?: CarNewsSource[];
  now: { wall: number; elapsed: number; boot: number };
}

const MAX_RECITERS = 12;

/** Remaining premium time in ms, or null when the phone itself would not grant access. */
export function premiumWindowMs(view: LicenseView): number | null {
  if (view.phase !== 'ready' || view.access !== 'ok') return null;
  if (view.serverNowMs === null || view.offlineUntilMs === null) return null;
  const end = Math.min(view.offlineUntilMs, view.accessEndsAtMs ?? Number.POSITIVE_INFINITY);
  const remaining = end - view.serverNowMs;
  return remaining > 0 ? remaining : null;
}

const locked = (x: { is_premium: boolean; locked: boolean }, view: LicenseView) => x.locked || (x.is_premium && view.access !== 'ok');
const streamUrl = (u: string | null | undefined): u is string => !!u && /^https?:\/\//i.test(u);
const unique = (list: (string | null | undefined)[]) => [...new Set(list.filter(streamUrl))];
const logoUrl = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : null);

export function buildCarSnapshot(input: CarSnapshotInput): CarSnapshot {
  const { locale, view, content, catalog } = input;
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key);
  const window = premiumWindowMs(view);

  const radio: CarStreamEntry[] = (content?.radio ?? [])
    .filter((r) => !locked(r, view))
    .map((r) => ({
      id: r.id,
      title: pickName(locale, r),
      subtitle: r.category,
      urls: unique([r.stream_url, r.backup_url]),
      premium: r.is_premium,
      logo: logoUrl(r.logo_url),
      group: r.category?.trim() || null,
    }))
    .filter((r) => r.urls.length > 0);

  const tv: CarStreamEntry[] = (content?.channels ?? [])
    .filter((c) => !locked(c, view))
    .map((c) => {
      const category = content?.channel_categories?.find((k) => k.id === c.category_id);
      return {
        id: c.id,
        title: pickName(locale, c),
        subtitle: null,
        urls: unique([c.audio_url, c.stream_url, c.backup_url]),
        premium: c.is_premium,
        logo: logoUrl(c.logo_url),
        group: category ? pickName(locale, category) : null,
      };
    })
    .filter((c) => c.urls.length > 0);

  const quranSection = content?.sections.find((s) => s.type === 'quran') ?? null;
  const quranOpen = !!quranSection && !locked(quranSection, view) && !!catalog;
  const reciters = quranOpen
    ? catalog!.reciters.slice(0, MAX_RECITERS).map((r) => {
        const audio: Record<string, string> = {};
        for (const [n, url] of Object.entries(input.reciterAudio[r.id] ?? {})) {
          if (/^https:\/\//i.test(url) && Number(n) >= 1 && Number(n) <= 114) audio[n] = url;
        }
        return { id: r.id, name: locale === 'en' && r.name_en ? r.name_en : r.name_ar, audio };
      })
    : [];

  const favorites = input.favorites
    .filter((f): f is Favorite & { kind: 'radio' | 'channel' | 'surah' } => f.kind === 'radio' || f.kind === 'channel' || f.kind === 'surah')
    .map((f) => ({ kind: f.kind, id: f.id, title: f.title }));

  return {
    v: 1,
    written_wall: input.now.wall,
    written_elapsed: input.now.elapsed,
    boot_count: input.now.boot,
    valid_until_wall: window === null ? null : input.now.wall + window,
    valid_until_elapsed: window === null ? null : input.now.elapsed + window,
    locale,
    car: input.car,
    labels: {
      radio: t('radio.title'),
      quran: t('quran.title'),
      tv: t('car.tv'),
      favorites: t('favorites.title'),
      featured: t('quran.featured'),
      all_surahs: t('car.all_surahs'),
      reciters: t('quran.reciters'),
      locked: t('car.locked'),
      locked_body: t('car.locked_body'),
      live: t('radio.live'),
      home: t('car.home'),
      services: t('car.services'),
      continue: t('car.continue'),
      recent: t('car.recent'),
      browse: t('car.browse'),
      other: t('car.other'),
      music: t('music.title'),
      songs: t('music.songs'),
      albums: t('music.albums'),
      artists: t('music.artists'),
      shuffle: t('music.shuffle'),
      unknown_artist: t('music.unknown_artist'),
      no_music: t('music.none'),
      music_permission: t('music.permission'),
      music_permission_body: t('music.permission_body'),
      news: t('car.news'),
      news_intro: t('car.news_intro'),
      news_outro: t('car.news_outro'),
      news_none: t('car.news_none'),
      tts_missing: t('car.tts_missing'),
      dua: t('faith.dua'),
      weather: t('car.weather'),
    },
    radio,
    tv,
    quran: {
      premium: quranSection?.is_premium ?? true,
      default_reciter: reciters.find((r) => r.id === input.preferredReciter)?.id ?? catalog?.default_reciter_id ?? null,
      featured: quranOpen ? catalog!.featured.filter((n) => n >= 1 && n <= 114) : [],
      chapters: quranOpen
        ? catalog!.chapters.map((c) => ({
            n: c.number,
            title: locale === 'en' ? c.name_en : locale === 'ku' ? c.name_ku || c.name_ar : c.name_ar,
            // other spellings, so voice search finds a surah in any of the three languages
            subtitle: [c.name_ar, c.name_en, c.name_ku].filter(Boolean).join(' '),
          }))
        : [],
      reciters,
    },
    favorites,
    news: (input.news ?? []).slice(0, 12).map((n) => ({ ...n, items: n.items.slice(0, 8) })),
  };
}

/**
 * Identity of a snapshot for "did anything change?": ignores when it was written and rounds
 * the validity window to the minute, so the car is not refreshed every time the app re-checks.
 */
export function carSnapshotKey(s: CarSnapshot): string {
  const minute = (x: number | null) => (x === null ? null : Math.round(x / 60_000));
  const { written_wall, written_elapsed, valid_until_elapsed, valid_until_wall, ...rest } = s;
  void written_wall;
  void written_elapsed;
  return JSON.stringify({ ...rest, w: minute(valid_until_wall), e: minute(valid_until_elapsed) });
}
