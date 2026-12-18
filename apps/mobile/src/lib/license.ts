import {
  activationSigningMessage,
  clockStateAfterSync,
  evaluateOfflineLicense,
  normalizeActivationCode,
  refreshSigningMessage,
  withWallClockSeen,
  type Entitlement,
  type OfflineClockState,
  type OfflineDecision,
  type OfflineLicenseClaims,
  type SubscriptionStatus,
} from '@iq-carplay/shared';
import * as IqcDevice from '../../modules/iqc-device';
import { BUNDLED_LICENSE_KEY, BUNDLED_LICENSE_KID, KEY_ALIAS } from '../config';
import { ApiError, apiRequest, serverOffset } from './api';
import { base64ToBytes } from './b64';
import { deviceIdHash, deviceInfo, sha256Hex } from './device';
import { jwsKid, verifyOfflineLicense, type TrustedKey } from './jws';
import { cacheGet, cacheSet, secureDelete, secureGetJson, secureSetJson } from './kv';
import { createStore } from './store';
import type { SessionBundle } from './types';

/**
 * Licence manager — the phone never decides on its own that a subscription is valid:
 *  - online: the server answers with the entitlement (server time only);
 *  - offline: a short-lived licence signed by the server (Ed25519) is verified with a
 *    pinned public key and evaluated against a tamper-resistant clock.
 * Nothing here can create access without a server signature. This raises the bar; it is
 * not a claim that the system cannot be broken.
 */

interface StoredSession {
  license_id: string;
  access_token: string;
  /** device-clock ms after which the access token is treated as expired */
  access_valid_until: number;
  refresh_token: string;
  refresh_expires_at: string;
  offline_license: string;
  signed: boolean;
}

interface PinnedKey {
  kid: string;
  key: string; // base64url raw Ed25519
}

/** Phase of the app gate; `access` is what the premium sections may do. */
export type LicensePhase = 'loading' | 'unactivated' | 'ready';
export type AccessState = 'ok' | 'none' | 'verify';

export interface LicenseView {
  phase: LicensePhase;
  access: AccessState;
  decision: OfflineDecision | 'unverified' | null;
  entitlement: Entitlement | null;
  status: SubscriptionStatus | null;
  /** access end incl. grace, server ms */
  accessEndsAtMs: number | null;
  /** best estimate of the server's current time, ms */
  serverNowMs: number | null;
  /** end of the signed offline licence (server ms) — the phone may not grant access beyond it */
  offlineUntilMs: number | null;
  syncing: boolean;
  lastSyncAt: number | null;
  /** last server/network error code, for messages */
  lastError: string | null;
  /** why the device was signed out (session_revoked, license_revoked, …) */
  signedOutReason: string | null;
}

const INITIAL: LicenseView = {
  phase: 'loading',
  access: 'verify',
  decision: null,
  entitlement: null,
  status: null,
  accessEndsAtMs: null,
  serverNowMs: null,
  offlineUntilMs: null,
  syncing: false,
  lastSyncAt: null,
  lastError: null,
  signedOutReason: null,
};

export const licenseStore = createStore<LicenseView>(INITIAL);

const K_SESSION = 'iqc.session';
const K_CLOCK = 'iqc.clock';
const K_ENT = 'iqc.entitlement';
const K_KEYS = 'iqc.license_keys';
const K_LAST_SYNC = 'iqc.last_sync';
const K_LOCK = 'iqc.refresh_lock';

const SIGNED_OUT_CODES = new Set([
  'invalid_refresh_token',
  'refresh_expired',
  'session_revoked',
  'license_revoked',
  'device_mismatch',
  'signature_required',
  'invalid_signature',
]);

let session: StoredSession | null = null;
let clock: OfflineClockState | null = null;
let entitlement: Entitlement | null = null;
let pinned: PinnedKey[] = [];
let initialized: Promise<void> | null = null;
let refreshing: Promise<void> | null = null;
let cachedDeviceHash: string | null = null;

function trustedKeys(): TrustedKey[] {
  if (BUNDLED_LICENSE_KEY) {
    return [{ kid: BUNDLED_LICENSE_KID ?? jwsKid(session?.offline_license ?? '') ?? 'bundled', key: base64ToBytes(BUNDLED_LICENSE_KEY) }];
  }
  return pinned.map((p) => ({ kid: p.kid, key: base64ToBytes(p.key) }));
}

// ---------------------------------------------------------------------------
// evaluation
// ---------------------------------------------------------------------------

function evaluate(patch: Partial<LicenseView> = {}): void {
  const prev = licenseStore.get();
  if (!session) {
    licenseStore.set({ ...INITIAL, phase: 'unactivated', signedOutReason: prev.signedOutReason, lastError: prev.lastError, ...patch });
    return;
  }

  let access: AccessState = 'verify';
  let decision: LicenseView['decision'] = 'unverified';
  let claims: OfflineLicenseClaims | null = null;
  let serverNowMs: number | null = null;

  const check = verifyOfflineLicense(session.offline_license, trustedKeys());
  if (check.ok && clock && cachedDeviceHash) {
    claims = check.claims;
    const now = Date.now();
    const r = evaluateOfflineLicense({
      claims,
      state: clock,
      deviceIdHash: cachedDeviceHash,
      nowWallClockMs: now,
      nowElapsedRealtimeMs: IqcDevice.elapsedRealtime(),
      nowBootCount: IqcDevice.bootCount(),
    });
    decision = r.decision;
    serverNowMs = r.estimatedServerNowMs;
    access = r.allowed ? 'ok' : r.decision === 'no_access' || r.decision === 'expired' ? 'none' : 'verify';
    if (r.decision !== 'clock_tampered') {
      const seen = withWallClockSeen(clock, now);
      if (seen !== clock) {
        clock = seen;
        void secureSetJson(K_CLOCK, clock);
      }
    }
  }

  const endsSec = claims?.ends ?? null;
  licenseStore.set({
    ...prev,
    phase: 'ready',
    access,
    decision,
    entitlement,
    status: claims?.st ?? entitlement?.status ?? null,
    accessEndsAtMs: endsSec !== null ? endsSec * 1000 : entitlement?.access_ends_at ? Date.parse(entitlement.access_ends_at) : null,
    serverNowMs,
    offlineUntilMs: claims ? claims.exp * 1000 : null,
    signedOutReason: null,
    ...patch,
  });
}

// ---------------------------------------------------------------------------
// persistence
// ---------------------------------------------------------------------------

async function saveBundle(bundle: SessionBundle, signed: boolean): Promise<void> {
  const serverNow = Date.parse(bundle.entitlement.server_time);
  const now = Date.now();
  const accessTtl = Math.max(0, Date.parse(bundle.access_expires_at) - serverNow);
  session = {
    license_id: bundle.entitlement.license_id,
    access_token: bundle.access_token,
    access_valid_until: now + accessTtl - 60_000,
    refresh_token: bundle.refresh_token,
    refresh_expires_at: bundle.refresh_expires_at,
    offline_license: bundle.offline_license,
    signed,
  };
  entitlement = bundle.entitlement;
  clock = clockStateAfterSync(bundle.entitlement.server_time, now, IqcDevice.elapsedRealtime(), clock ?? undefined, IqcDevice.bootCount());
  // the new refresh token must be stored before anything else can fail
  await secureSetJson(K_SESSION, session);
  await Promise.all([secureSetJson(K_CLOCK, clock), secureSetJson(K_ENT, entitlement), cacheSet(K_LAST_SYNC, now)]);
}

async function clearSession(reason: string | null): Promise<void> {
  session = null;
  entitlement = null;
  clock = null;
  await Promise.all([secureDelete(K_SESSION), secureDelete(K_CLOCK), secureDelete(K_ENT)]);
  evaluate({ signedOutReason: reason });
}

// ---------------------------------------------------------------------------
// signing key for offline licences (pinned)
// ---------------------------------------------------------------------------

async function ensureLicenseKey(kid: string | null): Promise<void> {
  if (BUNDLED_LICENSE_KEY) return;
  if (kid && pinned.some((p) => p.kid === kid)) return;
  const res = await apiRequest<{ kid: string; alg: string; crv: string; public_key: string }>('/api/v1/license-key', { timeoutMs: 10_000 });
  if (res.alg !== 'EdDSA' || res.crv !== 'Ed25519' || base64ToBytes(res.public_key).length !== 32) {
    throw new ApiError('bad_response', 'bad licence key', 200);
  }
  if (!pinned.some((p) => p.kid === res.kid)) {
    // keep at most two keys so a rotation does not break licences issued minutes earlier
    pinned = [{ kid: res.kid, key: res.public_key }, ...pinned].slice(0, 2);
    await secureSetJson(K_KEYS, pinned);
  }
}

// ---------------------------------------------------------------------------
// public API
// ---------------------------------------------------------------------------

export function initLicense(): Promise<void> {
  if (!initialized) {
    initialized = (async () => {
      let last: number | null = null;
      try {
        const [s, c, e, k, l] = await Promise.all([
          secureGetJson<StoredSession>(K_SESSION),
          secureGetJson<OfflineClockState>(K_CLOCK),
          secureGetJson<Entitlement>(K_ENT),
          secureGetJson<PinnedKey[]>(K_KEYS),
          cacheGet<number>(K_LAST_SYNC),
        ]);
        session = s;
        clock = c;
        entitlement = e;
        pinned = Array.isArray(k) ? k : [];
        last = l;
        cachedDeviceHash = await deviceIdHash();
      } catch {
        // never leave the gate on a blank screen: without a readable session the phone asks for a code
        session = null;
      }
      evaluate({ lastSyncAt: last ?? null });
    })();
  }
  return initialized;
}

/** Re-evaluates the offline licence (call when the app returns to the foreground or every minute). */
export function reevaluate(): void {
  if (licenseStore.get().phase !== 'loading') evaluate();
}

function serverAlignedNow(): number {
  return Math.round(Date.now() + (serverOffset() ?? 0));
}

async function proofFor(purpose: 'activate' | 'renew', idHash: string) {
  const publicKey = await IqcDevice.ensureKey(KEY_ALIAS);
  if (!publicKey) return { signed: false as const };
  if (serverOffset() === null) {
    try {
      await apiRequest('/api/v1/health', { timeoutMs: 8_000 });
    } catch {
      // the request below reports the network error
    }
  }
  const timestamp = serverAlignedNow();
  const signature = await IqcDevice.sign(KEY_ALIAS, activationSigningMessage(purpose, timestamp, idHash, publicKey));
  return { signed: true as const, public_key: publicKey, timestamp, signature: signature ?? undefined };
}

export async function activate(rawCode: string): Promise<SessionBundle['event']> {
  await initLicense();
  const idHash = await deviceIdHash();
  const proof = await proofFor('activate', idHash);
  const { signed, ...proofBody } = proof;
  const bundle = await apiRequest<SessionBundle>('/api/v1/activate', {
    body: { code: normalizeActivationCode(rawCode), device: deviceInfo(idHash), ...proofBody },
    timeoutMs: 20_000,
  });
  await ensureLicenseKey(jwsKid(bundle.offline_license)).catch(() => undefined);
  await saveBundle(bundle, signed);
  evaluate({ lastSyncAt: Date.now(), lastError: null, signedOutReason: null });
  return bundle.event;
}

/** Renewal code entered on an already activated device (keeps the same licence). */
export async function renew(rawCode: string): Promise<SessionBundle['event']> {
  await initLicense();
  const idHash = await deviceIdHash();
  const proof = await proofFor('renew', idHash);
  const { signed, ...proofBody } = proof;
  const send = async () =>
    apiRequest<SessionBundle>('/api/v1/license/renew', {
      body: { code: normalizeActivationCode(rawCode), device: deviceInfo(idHash), ...proofBody },
      token: await accessToken(),
      timeoutMs: 20_000,
    });
  let bundle: SessionBundle;
  try {
    bundle = await send();
  } catch (e) {
    if (e instanceof ApiError && e.code === 'unauthorized') {
      await sync({ force: true });
      bundle = await send();
    } else {
      throw e;
    }
  }
  await ensureLicenseKey(jwsKid(bundle.offline_license)).catch(() => undefined);
  await saveBundle(bundle, signed || Boolean(session?.signed));
  evaluate({ lastSyncAt: Date.now(), lastError: null });
  return bundle.event;
}

/** Cross-context guard: the background task and the app must not rotate the refresh token at the same time. */
async function takeRefreshLock(background: boolean): Promise<boolean> {
  const held = await cacheGet<number>(K_LOCK);
  if (held && Date.now() - held < 45_000) {
    if (background) return false;
    await new Promise((r) => setTimeout(r, 1_500));
  }
  await cacheSet(K_LOCK, Date.now());
  return true;
}

/**
 * Online check: rotates the refresh token and receives a fresh entitlement and offline licence.
 * Network failures keep the offline evaluation.
 */
export function sync(opts: { force?: boolean; background?: boolean } = {}): Promise<void> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    await initLicense();
    if (!session) return;
    if (!opts.force && !opts.background) {
      const last = licenseStore.get().lastSyncAt;
      if (last && Date.now() - last < 60_000 && licenseStore.get().access !== 'verify') return;
    }
    if (!(await takeRefreshLock(Boolean(opts.background)))) return;
    licenseStore.set((v) => ({ ...v, syncing: true }));
    try {
      await refreshOnce(true);
      await ensureLicenseKey(jwsKid(session?.offline_license ?? '')).catch(() => undefined);
      evaluate({ lastSyncAt: Date.now(), lastError: null, syncing: false });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'unknown';
      if (SIGNED_OUT_CODES.has(code)) {
        await clearSession(code);
      } else {
        evaluate({ lastError: code, syncing: false });
      }
    } finally {
      await cacheSet(K_LOCK, 0);
      licenseStore.set((v) => (v.syncing ? { ...v, syncing: false } : v));
    }
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function refreshOnce(allowRaceRetry: boolean): Promise<void> {
  if (!session) throw new ApiError('invalid_refresh_token', 'no session', 401);
  const used = session.refresh_token;
  const idHash = await deviceIdHash();
  const body: Record<string, unknown> = { refresh_token: used, device: { id_hash: idHash, app_version: deviceInfo(idHash).app_version } };
  const timestamp = serverAlignedNow();
  const signature = await IqcDevice.sign(KEY_ALIAS, refreshSigningMessage(timestamp, idHash, sha256Hex(used))).catch(() => null);
  if (signature) {
    body.timestamp = timestamp;
    body.signature = signature;
  }
  try {
    const bundle = await apiRequest<SessionBundle>('/api/v1/auth/refresh', { body, timeoutMs: 15_000 });
    await saveBundle(bundle, Boolean(signature) || session.signed);
  } catch (e) {
    // another context (background task) may have rotated the token meanwhile
    if (allowRaceRetry && e instanceof ApiError && e.code === 'invalid_refresh_token') {
      const stored = await secureGetJson<StoredSession>(K_SESSION);
      if (stored && stored.refresh_token !== used) {
        session = stored;
        return refreshOnce(false);
      }
    }
    throw e;
  }
}

/** A valid access token (refreshing when needed), or null when signed out. */
export async function accessToken(): Promise<string | null> {
  await initLicense();
  if (!session) return null;
  if (Date.now() < session.access_valid_until) return session.access_token;
  await sync({ force: true });
  return session && Date.now() < session.access_valid_until ? session.access_token : null;
}

/** Request with the device's access token; retries once after a refresh when the token was rejected. */
export async function authedRequest<T>(path: string, opts: { method?: 'GET' | 'POST'; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const token = await accessToken();
  if (!token) throw new ApiError(licenseStore.get().lastError ?? 'unauthorized', 'unauthorized', 401);
  try {
    return await apiRequest<T>(path, { ...opts, token });
  } catch (e) {
    if (e instanceof ApiError && e.code === 'unauthorized' && session) {
      session = { ...session, access_valid_until: 0 };
      const fresh = await accessToken();
      if (fresh) return apiRequest<T>(path, { ...opts, token: fresh });
    }
    throw e;
  }
}

/** Signs this phone out (the licence itself stays with the subscriber). */
export async function signOut(): Promise<void> {
  const token = session && Date.now() < session.access_valid_until ? session.access_token : null;
  if (token) await apiRequest('/api/v1/auth/logout', { method: 'POST', body: {}, token, timeoutMs: 8_000 }).catch(() => undefined);
  await clearSession(null);
}

export function currentLicenseId(): string | null {
  return session?.license_id ?? entitlement?.license_id ?? null;
}

/** Days left (rounded up) before the subscription end — for display only, never for access. */
export function daysLeft(view: LicenseView): number | null {
  const ends = view.entitlement?.ends_at ? Date.parse(view.entitlement.ends_at) : view.accessEndsAtMs;
  const now = view.serverNowMs ?? Date.now() + (serverOffset() ?? 0);
  if (ends === null || !Number.isFinite(ends)) return null;
  return Math.max(0, Math.ceil((ends - now) / 86_400_000));
}
