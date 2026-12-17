import { cacheGet, cacheSet } from './kv';
import { authedRequest } from './license';
import { play } from './player';
import { createStore } from './store';
import type { QuranCatalog, QuranChapter, QuranChapterText, QuranReciter } from './types';

/**
 * Holy Quran via the IQ CarPlay server, which talks to Quran Foundation with OAuth2.
 * The text is displayed exactly as received; nothing here edits or stores modified text.
 */
export interface CatalogState {
  data: QuranCatalog | null;
  loading: boolean;
  error: string | null;
}

export const catalogStore = createStore<CatalogState>({ data: null, loading: false, error: null });

const K_CATALOG = 'iqc.quran.catalog.v1';
const chapterMemory = new Map<string, QuranChapterText>();

/** Offline copy only (background task / Android Auto), no network. */
export async function loadCachedCatalog(): Promise<void> {
  if (catalogStore.get().data) return;
  const cached = await cacheGet<QuranCatalog>(K_CATALOG);
  if (cached) catalogStore.set((s) => ({ ...s, data: cached }));
}

export async function loadCatalog(): Promise<void> {
  if (!catalogStore.get().data) {
    const cached = await cacheGet<QuranCatalog>(K_CATALOG);
    if (cached) catalogStore.set((s) => ({ ...s, data: cached }));
  }
  catalogStore.set((s) => ({ ...s, loading: true, error: null }));
  try {
    const data = await authedRequest<QuranCatalog>('/api/v1/quran');
    catalogStore.set({ data, loading: false, error: null });
    if (data.allow_offline_cache) await cacheSet(K_CATALOG, data);
  } catch (e) {
    catalogStore.set((s) => ({ ...s, loading: false, error: (e as { code?: string }).code ?? 'unknown' }));
  }
}

export async function getChapter(n: number, translationId: string | null): Promise<QuranChapterText> {
  const key = `${n}:${translationId ?? '-'}`;
  const mem = chapterMemory.get(key);
  if (mem) return mem;
  const storageKey = `iqc.quran.ch.${key}`;
  const query = translationId ? `?translation=${encodeURIComponent(translationId)}` : '';
  try {
    const data = await authedRequest<QuranChapterText>(`/api/v1/quran/chapters/${n}${query}`);
    chapterMemory.set(key, data);
    if (catalogStore.get().data?.allow_offline_cache) await cacheSet(storageKey, data);
    return data;
  } catch (e) {
    const cached = await cacheGet<QuranChapterText>(storageKey);
    if (cached) return cached;
    throw e;
  }
}

export async function getTafsir(verseKey: string, tafsirId: string | null): Promise<{ text: string; tafsir: { name: string; author: string | null } }> {
  return authedRequest(`/api/v1/quran/tafsir?verse=${encodeURIComponent(verseKey)}&tafsir=${encodeURIComponent(tafsirId ?? 'default')}`);
}

export async function getChapterAudio(reciterId: string, chapter: number): Promise<{ url: string; duration_ms: number | null }> {
  return authedRequest(`/api/v1/quran/audio?reciter=${encodeURIComponent(reciterId)}&chapter=${chapter}`);
}

export async function searchQuran(q: string): Promise<{ surahs: QuranChapter[]; reciters: QuranReciter[] }> {
  return authedRequest(`/api/v1/quran/search?q=${encodeURIComponent(q.slice(0, 60))}`);
}

export function chapterName(locale: 'ar' | 'ku' | 'en', c: QuranChapter): string {
  if (locale === 'en') return c.name_en;
  if (locale === 'ku') return c.name_ku || c.name_ar;
  return c.name_ar;
}

export function reciterName(locale: string, r: QuranReciter): string {
  return locale === 'en' && r.name_en ? r.name_en : r.name_ar;
}

/** Full-surah recitation in the shared player (keeps playing across screens and in the background). */
export async function playSurah(c: QuranChapter, reciter: QuranReciter | null, locale: 'ar' | 'ku' | 'en'): Promise<void> {
  if (!reciter) return;
  const { url } = await getChapterAudio(reciter.id, c.number);
  await play({
    kind: 'quran',
    id: `${reciter.id}:${c.number}`,
    title: chapterName(locale, c),
    subtitle: reciterName(locale, reciter),
    urls: [url],
    live: false,
  });
}

/** The reciter to use: the listener's choice, else the admin default, else the first one. */
export function currentReciter(catalog: QuranCatalog | null, preferred: string | null): QuranReciter | null {
  const list = catalog?.reciters ?? [];
  return list.find((r) => r.id === preferred) ?? list.find((r) => r.id === catalog?.default_reciter_id) ?? list[0] ?? null;
}
