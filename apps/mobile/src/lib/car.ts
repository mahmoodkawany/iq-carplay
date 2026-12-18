import { Platform } from 'react-native';
import * as IqcDevice from '../../modules/iqc-device';
import { carNewsStore } from './carNews';
import { buildCarSnapshot, carSnapshotKey } from './carSnapshot';
import { contentStore } from './content';
import { favoritesStore } from './favorites';
import { cacheGet, cacheSet } from './kv';
import { authedRequest, licenseStore } from './license';
import { prefsStore } from './prefs';
import { catalogStore, loadCatalog } from './quran';

/**
 * Keeps the Android Auto catalogue (native IqcCarService) in step with the app:
 * written whenever the licence, content, Quran catalogue, favourites or language change,
 * and cleared when the phone is signed out.
 */
const AUDIO_KEY = 'iqc.car.audio.v1';
const AUDIO_MAX_AGE = 3 * 86_400_000;
const MAX_RECITERS = 12;

type AudioCache = Record<string, { at: number; items: Record<number, string> }>;

let lastKey = '';
let timer: ReturnType<typeof setTimeout> | null = null;
let writing: Promise<void> | null = null;

async function audioCache(): Promise<AudioCache> {
  return (await cacheGet<AudioCache>(AUDIO_KEY)) ?? {};
}

export async function writeCarCatalog(): Promise<void> {
  if (Platform.OS !== 'android') return;
  if (writing) return writing;
  writing = (async () => {
    const view = licenseStore.get();
    if (view.phase === 'unactivated') {
      if (lastKey !== 'cleared') {
        await IqcDevice.clearCarCatalog().catch(() => undefined);
        lastKey = 'cleared';
      }
      return;
    }
    if (view.phase !== 'ready') return;
    // never replace a good car catalogue with an empty one before content has loaded
    if (!contentStore.get().data) return;
    const cache = await audioCache();
    const reciterAudio: Record<string, Record<number, string>> = {};
    for (const [id, entry] of Object.entries(cache)) reciterAudio[id] = entry.items;
    const snapshot = buildCarSnapshot({
      locale: prefsStore.get().locale,
      view,
      content: contentStore.get().data,
      catalog: catalogStore.get().data,
      reciterAudio,
      preferredReciter: prefsStore.get().reciterId,
      favorites: favoritesStore.get(),
      car: prefsStore.get().car,
      news: carNewsStore.get(),
      now: { wall: Date.now(), elapsed: IqcDevice.elapsedRealtime(), boot: IqcDevice.bootCount() },
    });
    const key = carSnapshotKey(snapshot);
    if (key === lastKey) return;
    try {
      await IqcDevice.setCarCatalog(JSON.stringify(snapshot));
      lastKey = key;
    } catch {
      lastKey = '';
    }
  })().finally(() => {
    writing = null;
  });
  return writing;
}

/** Watches the stores and rewrites the car catalogue shortly after any change. */
export function startCarSync(): () => void {
  if (Platform.OS !== 'android') return () => undefined;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void writeCarCatalog(), 800);
  };
  const stores = [licenseStore, contentStore, catalogStore, favoritesStore, prefsStore, carNewsStore] as const;
  const unsubscribe = stores.map((s) => s.subscribe(schedule));
  schedule();
  return () => {
    unsubscribe.forEach((u) => u());
    if (timer) clearTimeout(timer);
  };
}

/**
 * Online, with access: makes sure the Quran catalogue and every reciter's surah URLs are
 * stored, so the car can play recitations without the phone app being open.
 */
export async function prefetchCarAudio(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const view = licenseStore.get();
  if (view.phase !== 'ready' || view.access !== 'ok') return;
  const quranSection = contentStore.get().data?.sections.find((s) => s.type === 'quran');
  if (!quranSection || quranSection.locked) return;
  if (!catalogStore.get().data) await loadCatalog();
  const catalog = catalogStore.get().data;
  if (!catalog) return;

  const cache = await audioCache();
  const wanted = catalog.reciters.slice(0, MAX_RECITERS);
  let changed = false;
  for (const r of wanted) {
    const hit = cache[r.id];
    if (hit && Date.now() - hit.at < AUDIO_MAX_AGE && Object.keys(hit.items).length > 0) continue;
    try {
      const res = await authedRequest<{ items: { chapter: number; url: string }[] }>(`/api/v1/quran/audio/all?reciter=${encodeURIComponent(r.id)}`);
      const items: Record<number, string> = {};
      for (const it of res.items ?? []) {
        if (Number.isInteger(it.chapter) && it.chapter >= 1 && it.chapter <= 114 && /^https:\/\//i.test(it.url)) items[it.chapter] = it.url;
      }
      cache[r.id] = { at: Date.now(), items };
      changed = true;
    } catch {
      // keep what we have; the next online refresh tries again
    }
  }
  // forget reciters the admin removed
  for (const id of Object.keys(cache)) {
    if (!wanted.some((r) => r.id === id)) {
      delete cache[id];
      changed = true;
    }
  }
  if (changed) await cacheSet(AUDIO_KEY, cache);
  await writeCarCatalog();
}
