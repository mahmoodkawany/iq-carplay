import { loadQuranConfig, QuranClient, QuranError, type QuranConfig } from '@iq-carplay/api';

/**
 * Server-only access to Quran Foundation for the admin panel. The client is
 * reused across requests on the same instance so the access token is cached.
 */
let cached: { key: string; client: QuranClient } | null = null;

export type QuranSetup =
  | { state: 'off' }
  | { state: 'invalid'; message: string }
  | { state: 'ready'; env: QuranConfig['env']; scopes: string[]; clientIdHint: string };

export function quranSetup(): QuranSetup {
  try {
    const cfg = loadQuranConfig(process.env);
    if (!cfg) return { state: 'off' };
    return { state: 'ready', env: cfg.env, scopes: cfg.scopes, clientIdHint: `…${cfg.clientId.slice(-4)}` };
  } catch (e) {
    return { state: 'invalid', message: (e as Error).message };
  }
}

export function quranClient(): QuranClient | null {
  const cfg = loadQuranConfig(process.env);
  if (!cfg) return null;
  const key = `${cfg.env}|${cfg.clientId}|${cfg.scopes.join(' ')}`;
  if (cached?.key !== key) cached = { key, client: new QuranClient(cfg) };
  return cached.client;
}

/** Arabic explanation of a Quran Foundation failure, for admins. Never includes secrets. */
export function quranErrorMessage(e: unknown): string {
  if (!(e instanceof QuranError)) return 'تعذر الاتصال بـ Quran Foundation.';
  switch (e.code) {
    case 'invalid_scope':
      return 'رفض Quran Foundation الصلاحيات المطلوبة. تأكد في Developer Console أن تطبيقك يملك content.quran.read و content.audio.read، أو عدّل QURAN_FOUNDATION_SCOPES في Vercel.';
    case 'auth_failed':
      return 'رفض Quran Foundation بيانات الدخول. تأكد من Client ID و Client Secret، ومن أن QURAN_FOUNDATION_ENV يطابق بيئة المفاتيح (prelive أو production).';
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
