import { apiErrorMessage, type Entitlement, type Locale } from '@iq-carplay/shared';
import type { DbEntitlement } from '../repo/types';

const STATUS: Record<string, number> = {
  invalid_request: 400,
  invalid_code_format: 400,
  invalid_code: 422,
  code_expired: 422,
  code_revoked: 422,
  trial_not_eligible: 422,
  trial_disabled: 422,
  renewal_requires_license: 422,
  code_not_for_this_license: 422,
  subscriber_archived: 422,
  device_limit_reached: 403,
  device_blocked: 403,
  license_suspended: 403,
  license_revoked: 403,
  signature_required: 403,
  invalid_signature: 403,
  integrity_failed: 403,
  forbidden: 403,
  rate_limited: 429,
  unauthorized: 401,
  session_revoked: 401,
  invalid_refresh_token: 401,
  refresh_expired: 401,
  not_found: 404,
  conflict: 409,
  invalid_state: 409,
  server_error: 500,
  service_unavailable: 503,
};

const NO_STORE = { 'cache-control': 'no-store' };

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...NO_STORE, ...headers },
  });
}

export function apiError(
  code: string,
  locale: Locale,
  extra: { retry_after_seconds?: number; license_id?: string; max_devices?: number; message?: string } = {},
): Response {
  const status = STATUS[code] ?? 500;
  const { message, ...rest } = extra;
  const headers: Record<string, string> = {};
  if (code === 'rate_limited' && extra.retry_after_seconds) headers['retry-after'] = String(extra.retry_after_seconds);
  return json({ ok: false, error: code, message: message ?? apiErrorMessage(code, locale), ...rest }, status, headers);
}

export function localeOf(req: Request): Locale {
  const explicit = req.headers.get('x-iqc-locale');
  const tag = (explicit ?? req.headers.get('accept-language') ?? 'ar').split(',')[0]!.trim().toLowerCase();
  if (tag.startsWith('ku') || tag.startsWith('ckb')) return 'ku';
  if (tag.startsWith('en')) return 'en';
  return 'ar';
}

/** Reads a JSON body with a size cap. Returns undefined when it is not valid JSON. */
export async function readJson(req: Request, maxBytes = 16 * 1024): Promise<unknown> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > maxBytes) return undefined;
  const text = await req.text();
  if (text.length > maxBytes) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function bearerToken(req: Request): string | null {
  const h = req.headers.get('authorization');
  if (!h) return null;
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  return m ? m[1]!.trim() : null;
}

/** Client IP from the header the hosting platform guarantees (e.g. x-real-ip on Vercel). */
export function clientIp(req: Request, trustedHeader: string): string | null {
  const v = req.headers.get(trustedHeader);
  if (!v) return null;
  const first = v.split(',')[0]!.trim();
  return first.length > 0 && first.length <= 64 ? first : null;
}

/** Strips internal ids before sending an entitlement to the app. */
export function publicEntitlement(e: DbEntitlement): Entitlement {
  return {
    license_id: e.license_id,
    subscriber_ref: e.subscriber_ref,
    subscriber_name: e.subscriber_name,
    subscriber_phone: e.subscriber_phone,
    status: e.status,
    has_access: e.has_access,
    in_grace: e.in_grace,
    is_trial: e.is_trial,
    starts_at: e.starts_at,
    ends_at: e.ends_at,
    access_ends_at: e.access_ends_at,
    server_time: e.server_time,
    max_devices: e.max_devices,
    plan: e.plan,
  };
}
