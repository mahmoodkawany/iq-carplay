import { describe, expect, it } from 'vitest';
import { DEFAULT_CAR } from '../src/lib/carTheme';
import { buildCarSnapshot, carSnapshotKey, premiumWindowMs, type CarSnapshotInput } from '../src/lib/carSnapshot';
import type { LicenseView } from '../src/lib/license';
import type { AppContent, QuranCatalog } from '../src/lib/types';

const H = 3_600_000;
const SERVER_NOW = Date.parse('2026-12-18T09:00:00Z');

function view(access: LicenseView['access'], over: Partial<LicenseView> = {}): LicenseView {
  return {
    phase: 'ready', access, decision: access === 'ok' ? 'ok' : 'no_access', entitlement: null, status: access === 'ok' ? 'active' : 'expired',
    accessEndsAtMs: SERVER_NOW + 10 * 24 * H, serverNowMs: SERVER_NOW, offlineUntilMs: SERVER_NOW + 72 * H,
    syncing: false, lastSyncAt: null, lastError: null, signedOutReason: null, ...over,
  };
}

const lockable = (premium: boolean, locked = false) => ({ is_premium: premium, locked });

function content(locked = false): AppContent {
  return {
    ok: true, has_access: !locked, status: locked ? 'expired' : 'active',
    sections: [{ id: 's', key: 'quran', type: 'quran', title_ar: 'القرآن', title_ku: null, title_en: null, icon: 'book-open', color: null, image_url: null, config: null, min_app_version: 1, ...lockable(true, locked) }],
    channel_categories: [],
    channels: [
      { id: 'rudaw', name_ar: 'روداو', name_ku: 'ڕووداو', name_en: 'Rudaw', logo_url: null, category_id: null, stream_type: 'hls', stream_url: locked ? null : 'https://live.rudaw.net/hls/rudaw-tv/stream_1080p.m3u8', backup_url: null, audio_url: null, ...lockable(true, locked) },
    ],
    youtube: [{ id: 'y', kind: 'video', youtube_id: 'x', url: 'https://youtube.com', title: 'y', description: null, thumbnail_url: null, category: null, ...lockable(true, locked) }],
    websites: [{ id: 'w', name: 'w', description: null, url: 'https://x.iq', logo_url: null, open_mode: 'webview', allowed_hosts: null, ...lockable(true, locked) }],
    radio: [
      { id: 'free', name_ar: 'إذاعة القرآن', name_ku: null, name_en: 'Quran radio', logo_url: null, category: 'ديني', stream_url: 'https://r.example/q.mp3', backup_url: 'https://r.example/q2.mp3', ...lockable(false) },
      { id: 'paid', name_ar: 'راديو', name_ku: null, name_en: 'Radio', logo_url: null, category: null, stream_url: locked ? null : 'https://r.example/p.mp3', backup_url: null, ...lockable(true, locked) },
      { id: 'bad', name_ar: 'سيئ', name_ku: null, name_en: null, logo_url: null, category: null, stream_url: 'javascript:alert(1)', backup_url: null, ...lockable(false) },
    ],
    maps: [], service_contacts: [], settings: {}, app_version: null, server_time: new Date(SERVER_NOW).toISOString(),
  };
}

const catalog: QuranCatalog = {
  ok: true,
  chapters: [
    { number: 1, name_ar: 'الفاتحة', name_en: 'Al-Fatihah', name_ku: 'فاتیحە', verses: 7, place: 'makkah' },
    { number: 36, name_ar: 'يس', name_en: 'Ya-Sin', name_ku: null, verses: 83, place: 'makkah' },
  ],
  featured: [36, 999], reciters: [{ id: 'rc1', name_ar: 'العفاسي', name_en: 'Alafasy', style: null }], default_reciter_id: 'rc1',
  translations: [], tafsirs: [], allow_offline_cache: true, source: 'qf',
};

function input(over: Partial<CarSnapshotInput> = {}): CarSnapshotInput {
  return {
    locale: 'ar', view: view('ok'), content: content(), catalog,
    reciterAudio: { rc1: { 1: 'https://cdn.example/1.mp3', 36: 'https://cdn.example/36.mp3', 2: 'http://insecure/2.mp3' } },
    preferredReciter: null,
    favorites: [{ kind: 'radio', id: 'free', title: 'إذاعة القرآن' }, { kind: 'website', id: 'w', title: 'w' }, { kind: 'surah', id: '36', title: 'يس' }],
    car: DEFAULT_CAR,
    now: { wall: 1_000_000, elapsed: 50_000, boot: 4 },
    ...over,
  };
}

describe('Android Auto catalogue', () => {
  it('carries the car look, station logos and category headings', () => {
    const car = { theme: 'emerald' as const, tabs: ['music' as const, 'home' as const], layout: 'list' as const, logos: false, parkedVideo: false };
    const s = buildCarSnapshot(input({ car }));
    expect(s.car).toEqual(car);
    expect(s.locale).toBe('ar');
    expect(s.radio.find((r) => r.id === 'free')).toMatchObject({ group: 'ديني', logo: null });
    expect(s.labels.music).toBe('موسيقاي');
    expect(s.labels.continue).toBe('تابع الاستماع');
  });

  it('with access: radio, TV as audio, Quran with https recitations, favourites; never video pages or websites', () => {
    const s = buildCarSnapshot(input());
    expect(s.radio.map((r) => r.id)).toEqual(['free', 'paid']);
    expect(s.radio[0]).toMatchObject({ urls: ['https://r.example/q.mp3', 'https://r.example/q2.mp3'], premium: false, title: 'إذاعة القرآن' });
    expect(s.tv).toEqual([{ id: 'rudaw', title: 'روداو', subtitle: null, urls: ['https://live.rudaw.net/hls/rudaw-tv/stream_1080p.m3u8'], premium: true, logo: null, group: null }]);
    expect(s.quran.reciters).toEqual([{ id: 'rc1', name: 'العفاسي', audio: { 1: 'https://cdn.example/1.mp3', 36: 'https://cdn.example/36.mp3' } }]);
    expect(s.quran.featured).toEqual([36]);
    expect(s.quran.chapters[0]).toMatchObject({ n: 1, title: 'الفاتحة' });
    expect(s.favorites.map((f) => f.kind)).toEqual(['radio', 'surah']);
    expect(JSON.stringify(s)).not.toMatch(/youtube|x\.iq|javascript/);
  });

  it('validity window: until the signed offline licence or the subscription ends, whichever is first', () => {
    expect(premiumWindowMs(view('ok'))).toBe(72 * H);
    expect(premiumWindowMs(view('ok', { accessEndsAtMs: SERVER_NOW + 5 * H }))).toBe(5 * H);
    expect(premiumWindowMs(view('ok', { offlineUntilMs: SERVER_NOW - 1 }))).toBeNull();
    expect(premiumWindowMs(view('verify'))).toBeNull();
    expect(premiumWindowMs(view('ok', { serverNowMs: null }))).toBeNull();
    const s = buildCarSnapshot(input());
    expect(s).toMatchObject({ valid_until_wall: 1_000_000 + 72 * H, valid_until_elapsed: 50_000 + 72 * H, boot_count: 4 });
  });

  it('after expiry: only free radio reaches the car, with no validity window', () => {
    const s = buildCarSnapshot(input({ view: view('none'), content: content(true) }));
    expect(s.radio.map((r) => r.id)).toEqual(['free']);
    expect(s.tv).toEqual([]);
    expect(s.quran.reciters).toEqual([]);
    expect(s.quran.chapters).toEqual([]);
    expect(s).toMatchObject({ valid_until_wall: null, valid_until_elapsed: null });
  });

  it('offline with an unverifiable licence behaves like no access, even with cached URLs', () => {
    const s = buildCarSnapshot(input({ view: view('verify') }));
    expect(s.radio.map((r) => r.id)).toEqual(['free']);
    expect(s.tv).toEqual([]);
    expect(s.valid_until_elapsed).toBeNull();
  });

  it('labels follow the app language; Kurdish names fall back to Arabic', () => {
    const ku = buildCarSnapshot(input({ locale: 'ku' }));
    expect(ku.labels).toMatchObject({ radio: 'ڕادیۆ', quran: 'قورئانی پیرۆز', locked: 'بەشداریکردن بەسەرچوو' });
    expect(ku.quran.chapters.map((c) => c.title)).toEqual(['فاتیحە', 'يس']);
    const en = buildCarSnapshot(input({ locale: 'en' }));
    expect(en.quran.reciters[0]!.name).toBe('Alafasy');
    expect(en.radio[0]!.title).toBe('Quran radio');
  });

  it('change detection ignores the write time and re-checks within the same minute', () => {
    const a = buildCarSnapshot(input());
    const b = buildCarSnapshot(input({ now: { wall: 1_000_000 + 20_000, elapsed: 50_000 + 20_000, boot: 4 }, view: view('ok', { serverNowMs: SERVER_NOW + 20_000 }) }));
    expect(carSnapshotKey(a)).toBe(carSnapshotKey(b));
    const c = buildCarSnapshot(input({ favorites: [] }));
    expect(carSnapshotKey(c)).not.toBe(carSnapshotKey(a));
  });
});

describe('car look preferences', () => {
  it('keeps video and browsing on the car screen off unless turned on, and at most 4 known tabs', async () => {
    const { normalizeCarPrefs } = await import('../src/lib/carTheme');
    expect(normalizeCarPrefs(undefined)).toMatchObject({ theme: 'vivid', parkedVideo: false, layout: 'grid', logos: true });
    expect(normalizeCarPrefs({ parkedVideo: true }).parkedVideo).toBe(true);
    expect(normalizeCarPrefs({ tabs: ['music', 'music', 'bogus' as never, 'home', 'radio', 'tv', 'quran'] }).tabs).toEqual(['music', 'home', 'radio', 'tv']);
    expect(normalizeCarPrefs({ theme: 'neon' as never }).theme).toBe('vivid');
  });
});
