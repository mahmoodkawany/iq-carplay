import { apiRequest } from './api';
import { cacheGet, cacheSet } from './kv';
import { accessToken } from './license';
import { createStore } from './store';
import type { SupportInfo } from './types';

/** Support texts and the WhatsApp link. With a session the message includes the licence id and subscriber number — never a code. */
export const supportStore = createStore<SupportInfo | null>(null);
const KEY = 'iqc.support.v1';

export async function loadSupport(): Promise<void> {
  if (!supportStore.get()) {
    const cached = await cacheGet<SupportInfo>(KEY);
    if (cached) supportStore.set(cached);
  }
  try {
    const token = await accessToken().catch(() => null);
    const info = await apiRequest<SupportInfo>('/api/v1/support', { token, timeoutMs: 10_000 });
    supportStore.set(info);
    await cacheSet(KEY, info);
  } catch {
    // keep the cached copy
  }
}
