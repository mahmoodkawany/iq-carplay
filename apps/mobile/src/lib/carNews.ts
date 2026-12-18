import { Platform } from 'react-native';
import { cacheGet, cacheSet } from './kv';
import { authedRequest, licenseStore } from './license';
import { createStore } from './store';

/**
 * Headlines for the car's spoken news (Android Auto reads them with the phone's text-to-speech).
 * Kept with the car catalogue so the car can read them without the app open.
 */
export interface CarNewsSource {
  id: string;
  title: string;
  logo: string | null;
  items: string[];
}

interface Saved {
  at: number;
  list: CarNewsSource[];
}

const KEY = 'iqc.car.news.v1';
const MIN_AGE = 15 * 60_000;

export const carNewsStore = createStore<CarNewsSource[]>([]);
let fetchedAt = 0;

export async function loadCarNews(): Promise<void> {
  const saved = await cacheGet<Saved>(KEY);
  if (saved && Array.isArray(saved.list)) {
    carNewsStore.set(saved.list);
    fetchedAt = saved.at ?? 0;
  }
}

export async function refreshCarNews(force = false): Promise<void> {
  if (Platform.OS !== 'android') return;
  if (licenseStore.get().phase !== 'ready') return;
  if (!force && Date.now() - fetchedAt < MIN_AGE) return;
  try {
    const res = await authedRequest<{ sources: { id: string; name: string; logo_url: string | null; items: { title: string }[] }[] }>('/api/v1/news');
    const list: CarNewsSource[] = (res.sources ?? [])
      .map((s) => ({
        id: String(s.id),
        title: String(s.name),
        logo: s.logo_url && /^https:\/\//i.test(s.logo_url) ? s.logo_url : null,
        items: (s.items ?? []).map((i) => String(i.title).trim()).filter((x) => x.length > 0).slice(0, 8),
      }))
      .filter((s) => s.items.length > 0);
    fetchedAt = Date.now();
    carNewsStore.set(list);
    await cacheSet(KEY, { at: fetchedAt, list } satisfies Saved);
  } catch {
    // keep the last headlines; the next refresh tries again
  }
}
