import { ApiError } from './api';
import { cacheGet, cacheSet } from './kv';
import { authedRequest } from './license';
import { createStore } from './store';
import type { AppContent } from './types';

/** Sections and items from the admin panel, cached for offline use (URLs of locked items are never sent). */
export interface ContentState {
  data: AppContent | null;
  loading: boolean;
  error: string | null;
  fetchedAt: number | null;
  fromCache: boolean;
}

export const contentStore = createStore<ContentState>({ data: null, loading: false, error: null, fetchedAt: null, fromCache: false });

const KEY = 'iqc.content.v1';
let inflight: Promise<void> | null = null;

export async function loadCachedContent(): Promise<void> {
  if (contentStore.get().data) return;
  const cached = await cacheGet<{ data: AppContent; at: number }>(KEY);
  if (cached?.data && !contentStore.get().data) {
    contentStore.set((s) => ({ ...s, data: cached.data, fetchedAt: cached.at, fromCache: true }));
  }
}

export function refreshContent(opts: { maxAgeMs?: number } = {}): Promise<void> {
  const s = contentStore.get();
  if (opts.maxAgeMs && s.fetchedAt && !s.fromCache && Date.now() - s.fetchedAt < opts.maxAgeMs) return Promise.resolve();
  if (inflight) return inflight;
  contentStore.set((x) => ({ ...x, loading: true, error: null }));
  inflight = (async () => {
    try {
      const data = await authedRequest<AppContent>('/api/v1/content');
      const at = Date.now();
      contentStore.set({ data, loading: false, error: null, fetchedAt: at, fromCache: false });
      await cacheSet(KEY, { data, at });
    } catch (e) {
      contentStore.set((x) => ({ ...x, loading: false, error: e instanceof ApiError ? e.code : 'unknown' }));
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export async function clearContentCache(): Promise<void> {
  await cacheSet(KEY, null);
}
