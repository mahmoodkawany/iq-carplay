import { cacheGet, cacheSet } from './kv';
import { authedRequest } from './license';
import { showNewsNotification } from './notify';
import { createStore } from './store';
import type { InboxItem } from './types';

/** In-app notification inbox (polled — there is no push provider). */
export interface InboxState {
  items: InboxItem[];
  seen: string[];
  loading: boolean;
  error: string | null;
}

export const inboxStore = createStore<InboxState>({ items: [], seen: [], loading: false, error: null });

const K_ITEMS = 'iqc.inbox.items';
const K_SEEN = 'iqc.inbox.seen';
const K_ALERTED = 'iqc.inbox.alerted';

export async function loadInbox(): Promise<void> {
  const [items, seen] = await Promise.all([cacheGet<InboxItem[]>(K_ITEMS), cacheGet<string[]>(K_SEEN)]);
  inboxStore.set((s) => ({ ...s, items: items ?? s.items, seen: seen ?? s.seen }));
}

/** Fetches the inbox; new items (published in the last 2 days) also raise a phone notification once. */
export async function refreshInbox(opts: { alert?: boolean } = {}): Promise<void> {
  inboxStore.set((s) => ({ ...s, loading: true }));
  try {
    const res = await authedRequest<{ items: InboxItem[] }>('/api/v1/notifications?limit=50');
    const items = res.items ?? [];
    await cacheSet(K_ITEMS, items);
    inboxStore.set((s) => ({ ...s, items, loading: false, error: null }));

    const alerted = new Set((await cacheGet<string[]>(K_ALERTED)) ?? []);
    const firstRun = alerted.size === 0;
    const fresh = items.filter((i) => !alerted.has(i.id));
    if (opts.alert && !firstRun) {
      const recent = fresh.filter((i) => Date.now() - Date.parse(i.published_at) < 2 * 86_400_000).slice(0, 3);
      for (const i of recent) await showNewsNotification(i);
    }
    // on the very first run everything already published counts as delivered (no burst of old news)
    await cacheSet(K_ALERTED, [...new Set([...alerted, ...items.map((i) => i.id)])].slice(-300));
  } catch (e) {
    inboxStore.set((s) => ({ ...s, loading: false, error: (e as { code?: string }).code ?? 'unknown' }));
  }
}

export function unreadCount(s: InboxState): number {
  const seen = new Set(s.seen);
  return s.items.filter((i) => !seen.has(i.id)).length;
}

export async function markAllSeen(): Promise<void> {
  const seen = [...new Set([...inboxStore.get().seen, ...inboxStore.get().items.map((i) => i.id)])].slice(-300);
  inboxStore.set((s) => ({ ...s, seen }));
  await cacheSet(K_SEEN, seen);
}
