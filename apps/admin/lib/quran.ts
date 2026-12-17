import { cache } from 'react';
import {
  loadMasterKeys,
  QuranClient,
  QuranError,
  QURAN_INTEGRATION_KEY,
  resolveQuranSetup,
  type QuranSetupState,
  type StoredQuranCredentials,
} from '@iq-carplay/api';
import { createSupabaseServer } from './supabase/server';

/**
 * Admin-panel access to Quran Foundation. Keys come from Vercel env (if set)
 * or from the panel (stored encrypted; decrypted here with IQC_MASTER_KEYS).
 * The client is reused across requests while the keys stay the same, so its
 * access token is cached.
 */

export function masterKeysState(): { ok: true } | { ok: false; reason: 'missing' | 'invalid' } {
  try {
    return loadMasterKeys(process.env).length ? { ok: true } : { ok: false, reason: 'missing' };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}

/** Encrypted credentials as stored (admin must have api.read; checked by the function). */
export async function loadStoredQuran(): Promise<StoredQuranCredentials | null> {
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc('admin_get_api_credentials', { p_integration_key: QURAN_INTEGRATION_KEY });
  if (error) return null;
  return (data as StoredQuranCredentials | null) ?? null;
}

export const quranSetup = cache(async (): Promise<QuranSetupState> => {
  let masterKeys: ReturnType<typeof loadMasterKeys> = [];
  try {
    masterKeys = loadMasterKeys(process.env);
  } catch {
    return { state: 'invalid', message: 'IQC_MASTER_KEYS غير صالح' };
  }
  return resolveQuranSetup({ env: process.env, masterKeys, loadStored: loadStoredQuran });
});

let cached: { fingerprint: string; client: QuranClient } | null = null;

export async function quranClient(): Promise<QuranClient | null> {
  const s = await quranSetup();
  if (s.state !== 'ready') return null;
  const c = s.config;
  const fingerprint = [c.env, c.clientId, c.clientSecret, c.scopes.join(' ')].join('\u0000');
  if (cached?.fingerprint !== fingerprint) cached = { fingerprint, client: new QuranClient(c) };
  return cached.client;
}

/** Arabic explanation of a Quran Foundation failure, for admins. Never includes secrets. */
export function quranErrorMessage(e: unknown): string {
  if (!(e instanceof QuranError)) return 'تعذر الاتصال بـ Quran Foundation.';
  switch (e.code) {
    case 'invalid_scope':
      return 'رفض Quran Foundation الصلاحيات المطلوبة. تأكد في Developer Console أن تطبيقك يملك content.quran.read و content.audio.read (والترجمة والتفسير إن أردتها).';
    case 'auth_failed':
      return 'رفض Quran Foundation بيانات الدخول. تأكد من Client ID و Client Secret، ومن أن البيئة المختارة تطابق المفاتيح (تجريبية prelive أو إنتاج production).';
    case 'rate_limited':
      return 'تجاوزت حد الطلبات لدى Quran Foundation. حاول بعد قليل.';
    case 'timeout':
      return 'انتهت مهلة الاتصال بـ Quran Foundation. حاول مجدداً.';
    default:
      return e.status === 502
        ? 'تعذر الوصول إلى خوادم Quran Foundation. حاول بعد قليل.'
        : `تعذر الاتصال بـ Quran Foundation (${e.status}).`;
  }
}
