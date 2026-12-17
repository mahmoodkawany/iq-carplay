import { SignJWT, importPKCS8 } from 'jose';
import type { PlayIntegrityConfig } from '../config';

/**
 * Google Play Integrity — server-side decoding of a STANDARD request token.
 *
 * The app requests a token with requestHash = SHA-256 hex of the canonical
 * activation message; the server recomputes that hash and compares.
 *
 * Requirements (outside this code): the app must exist in Play Console with
 * the Integrity API linked to a Google Cloud project, and a service account
 * with access to that project. If the APK is distributed outside Google Play,
 * keep requireAppRecognized = false (the verdict will be UNRECOGNIZED_VERSION).
 *
 * NOTE: written against Google's documented REST API; not yet exercised
 * against live Google endpoints in this repository's tests.
 */

export interface IntegrityVerdict {
  ok: boolean;
  reason?: string;
  summary: {
    app?: string;
    device?: string[];
    licensing?: string;
    package?: string;
    timestamp_ms?: number;
  };
}

let cachedToken: { value: string; exp: number } | null = null;

async function googleAccessToken(cfg: PlayIntegrityConfig, fetchFn: typeof fetch): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.exp - 60 > now) return cachedToken.value;

  const key = await importPKCS8(cfg.serviceAccount.private_key, 'RS256');
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/playintegrity' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(cfg.serviceAccount.client_email)
    .setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!res.ok) throw new Error(`google oauth failed: ${res.status}`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: json.access_token, exp: now + json.expires_in };
  return json.access_token;
}

export async function verifyPlayIntegrity(
  cfg: PlayIntegrityConfig,
  integrityToken: string,
  expectedRequestHash: string,
  fetchFn: typeof fetch = fetch,
): Promise<IntegrityVerdict> {
  try {
    const accessToken = await googleAccessToken(cfg, fetchFn);
    const res = await fetchFn(
      `https://playintegrity.googleapis.com/v1/${encodeURIComponent(cfg.packageName)}:decodeIntegrityToken`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ integrity_token: integrityToken }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) return { ok: false, reason: `decode_failed_${res.status}`, summary: {} };

    const body = (await res.json()) as {
      tokenPayloadExternal?: {
        requestDetails?: { requestPackageName?: string; requestHash?: string; timestampMillis?: string };
        appIntegrity?: { appRecognitionVerdict?: string; packageName?: string };
        deviceIntegrity?: { deviceRecognitionVerdict?: string[] };
        accountDetails?: { appLicensingVerdict?: string };
      };
    };
    const p = body.tokenPayloadExternal ?? {};
    const summary: IntegrityVerdict['summary'] = {
      app: p.appIntegrity?.appRecognitionVerdict,
      device: p.deviceIntegrity?.deviceRecognitionVerdict ?? [],
      licensing: p.accountDetails?.appLicensingVerdict,
      package: p.requestDetails?.requestPackageName,
      timestamp_ms: p.requestDetails?.timestampMillis ? Number(p.requestDetails.timestampMillis) : undefined,
    };

    if (p.requestDetails?.requestPackageName !== cfg.packageName) {
      return { ok: false, reason: 'package_mismatch', summary };
    }
    if (p.requestDetails?.requestHash !== expectedRequestHash) {
      return { ok: false, reason: 'request_hash_mismatch', summary };
    }
    if (summary.timestamp_ms && Math.abs(Date.now() - summary.timestamp_ms) > 10 * 60 * 1000) {
      return { ok: false, reason: 'stale_token', summary };
    }
    if (cfg.requireAppRecognized && summary.app !== 'PLAY_RECOGNIZED') {
      return { ok: false, reason: 'app_not_recognized', summary };
    }
    if (cfg.requireDeviceIntegrity && !summary.device?.includes('MEETS_DEVICE_INTEGRITY')) {
      return { ok: false, reason: 'device_integrity', summary };
    }
    return { ok: true, summary };
  } catch (err) {
    return { ok: false, reason: `error:${(err as Error).message}`.slice(0, 120), summary: {} };
  }
}
