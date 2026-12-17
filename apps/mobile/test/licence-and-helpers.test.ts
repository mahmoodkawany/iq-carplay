import { ed25519 } from '@noble/curves/ed25519.js';
import { clockStateAfterSync, evaluateOfflineLicense } from '@iq-carplay/shared';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../../packages/api/src/config';
import { issueOfflineLicense } from '../../../packages/api/src/crypto/tokens';
import { base64ToBytes, bytesToBase64Url, utf8Encode } from '../src/lib/b64';
import { hostAllowed } from '../src/lib/hosts';
import { jwsKid, verifyOfflineLicense } from '../src/lib/jws';
import { planReminders } from '../src/lib/reminders';

const DEVICE = 'a'.repeat(64);
const DAY = 86_400_000;

async function serverConfig() {
  const { privateKey, publicKey } = await generateKeyPair('EdDSA', { crv: 'Ed25519', extractable: true });
  const b64 = () => Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(32))).toString('base64');
  return loadConfig({
    IQC_ISSUER: 'iq-carplay',
    IQC_CODE_PEPPERS: `1:${b64()}`,
    IQC_DEVICE_PEPPER: b64(),
    IQC_IP_PEPPER: b64(),
    IQC_TOKEN_PEPPER: b64(),
    IQC_LICENSE_KEY_ID: 'k-2026',
    IQC_LICENSE_PRIVATE_KEY: (await exportPKCS8(privateKey)).replace(/\n/g, '\\n'),
    IQC_LICENSE_PUBLIC_KEY: await exportSPKI(publicKey),
    IQC_MASTER_KEYS: `1:${b64()}`,
  });
}

function entitlement(now: Date, endsInDays: number | null, access = true) {
  return {
    license_id: 'IQ-1A2B3C4D',
    status: (access ? 'active' : 'expired') as 'active' | 'expired',
    has_access: access,
    access_ends_at: endsInDays === null ? null : new Date(now.getTime() + endsInDays * DAY).toISOString(),
    server_time: now.toISOString(),
    plan: { features: ['tv', 'quran'] },
  };
}

describe('offline licence issued by the server, verified on the phone', () => {
  it('a licence signed with jose (server) verifies with the raw key from /license-key (phone)', async () => {
    const cfg = await serverConfig();
    const now = new Date('2026-12-17T10:00:00Z');
    const jws = await issueOfflineLicense(cfg, entitlement(now, 20), 'session-1', DEVICE, 72, now);
    const keys = [{ kid: cfg.signingKeyId, key: base64ToBytes(cfg.signingPublicKeyRaw) }];

    expect(jwsKid(jws)).toBe('k-2026');
    const r = verifyOfflineLicense(jws, keys);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.claims).toMatchObject({ typ: 'iqc_offline', aud: 'iqc-offline', sub: 'IQ-1A2B3C4D', dih: DEVICE, acc: true, st: 'active' });

    // and the phone's evaluation lets it through offline, then stops after the window
    const state = clockStateAfterSync(now.toISOString(), now.getTime(), 50_000, undefined, 3);
    const inside = evaluateOfflineLicense({ claims: r.claims, state, deviceIdHash: DEVICE, nowWallClockMs: now.getTime() + DAY, nowElapsedRealtimeMs: 50_000 + DAY, nowBootCount: 3 });
    expect(inside.decision).toBe('ok');
    const after = evaluateOfflineLicense({ claims: r.claims, state, deviceIdHash: DEVICE, nowWallClockMs: now.getTime() + 4 * DAY, nowElapsedRealtimeMs: 50_000 + 4 * DAY, nowBootCount: 3 });
    expect(after.decision).toBe('offline_window_over');
  });

  it('rejects a changed payload, another key and an unknown key id', async () => {
    const cfg = await serverConfig();
    const now = new Date('2026-12-17T10:00:00Z');
    const jws = await issueOfflineLicense(cfg, entitlement(now, 20, false), 'session-1', DEVICE, 72, now);
    const good = [{ kid: cfg.signingKeyId, key: base64ToBytes(cfg.signingPublicKeyRaw) }];

    // flip "acc":false to true without re-signing
    const [h, p, s] = jws.split('.');
    const claims = JSON.parse(Buffer.from(p!, 'base64url').toString('utf8'));
    expect(claims.acc).toBe(false);
    const forged = `${h}.${Buffer.from(JSON.stringify({ ...claims, acc: true, st: 'active' })).toString('base64url')}.${s}`;
    expect(verifyOfflineLicense(forged, good)).toEqual({ ok: false, reason: 'bad_signature' });

    // a licence signed by someone else's key
    const other = ed25519.keygen();
    const head = bytesToBase64Url(utf8Encode(JSON.stringify({ alg: 'EdDSA', kid: cfg.signingKeyId, typ: 'JWT' })));
    const body = bytesToBase64Url(utf8Encode(JSON.stringify({ ...claims, acc: true })));
    const sig = bytesToBase64Url(ed25519.sign(utf8Encode(`${head}.${body}`), other.secretKey));
    expect(verifyOfflineLicense(`${head}.${body}.${sig}`, good)).toEqual({ ok: false, reason: 'bad_signature' });

    expect(verifyOfflineLicense(jws, [{ kid: 'other', key: other.publicKey }])).toEqual({ ok: false, reason: 'unknown_key' });
    expect(verifyOfflineLicense('a.b', good)).toEqual({ ok: false, reason: 'malformed' });
  });

  it('refuses tokens that are not offline licences (alg, typ, audience)', async () => {
    const k = ed25519.keygen();
    const keys = [{ kid: 'k', key: k.publicKey }];
    const make = (header: object, payload: object) => {
      const h = bytesToBase64Url(utf8Encode(JSON.stringify(header)));
      const p = bytesToBase64Url(utf8Encode(JSON.stringify(payload)));
      return `${h}.${p}.${bytesToBase64Url(ed25519.sign(utf8Encode(`${h}.${p}`), k.secretKey))}`;
    };
    const claims = { typ: 'iqc_offline', aud: 'iqc-offline', dih: DEVICE, exp: 2e9, acc: true };
    expect(verifyOfflineLicense(make({ alg: 'EdDSA', kid: 'k' }, claims), keys).ok).toBe(true);
    expect(verifyOfflineLicense(make({ alg: 'none', kid: 'k' }, claims), keys)).toEqual({ ok: false, reason: 'malformed' });
    expect(verifyOfflineLicense(make({ alg: 'EdDSA', kid: 'k' }, { ...claims, typ: 'iqc_access' }), keys)).toEqual({ ok: false, reason: 'wrong_type' });
    expect(verifyOfflineLicense(make({ alg: 'EdDSA', kid: 'k' }, { ...claims, aud: 'something-else' }), keys)).toEqual({ ok: false, reason: 'wrong_type' });
  });
});

describe('expiry reminders 7 / 3 / 1 / 0 days', () => {
  it('uses the server end date and converts to the phone clock', () => {
    const serverNow = Date.parse('2026-12-01T09:00:00Z');
    const deviceNow = serverNow - 2 * 3_600_000; // phone clock 2 h behind
    const ends = serverNow + 10 * DAY;
    const plan = planReminders(ends, serverNow, deviceNow);
    expect(plan.map((r) => r.days)).toEqual([7, 3, 1, 0]);
    expect(plan[3]!.atMs).toBe(ends - 2 * 3_600_000);
    expect(plan[0]!.atMs).toBe(ends - 7 * DAY - 2 * 3_600_000);
  });

  it('skips reminders that are already in the past and handles no end date', () => {
    const now = Date.parse('2026-12-01T09:00:00Z');
    expect(planReminders(now + 2 * DAY, now, now).map((r) => r.days)).toEqual([1, 0]);
    expect(planReminders(null, now, now)).toEqual([]);
    expect(planReminders(now - DAY, now, now)).toEqual([]);
  });
});

describe('helpers', () => {
  it('base64url round-trips binary data', () => {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(65));
    expect([...base64ToBytes(bytesToBase64Url(bytes))]).toEqual([...bytes]);
    expect(() => base64ToBytes('!!!')).toThrow();
  });

  it('in-app browser only stays on the allowed hosts over https', () => {
    const allowed = ['example.com', '*.news.iq'];
    expect(hostAllowed('https://example.com/a', allowed)).toBe(true);
    expect(hostAllowed('https://m.example.com/a', allowed)).toBe(true);
    expect(hostAllowed('https://www.news.iq', allowed)).toBe(true);
    expect(hostAllowed('http://example.com', allowed)).toBe(false);
    expect(hostAllowed('https://example.com.evil.net', allowed)).toBe(false);
    expect(hostAllowed('https://notexample.com', allowed)).toBe(false);
    expect(hostAllowed('javascript:alert(1)', allowed)).toBe(false);
  });
});

describe('UTF-8 without TextEncoder/TextDecoder (Hermes)', () => {
  it('matches the platform encoder for Arabic, Kurdish, Latin and emoji', async () => {
    const { utf8Decode, utf8Encode } = await import('../src/lib/b64');
    for (const s of ['IQ CarPlay', 'كلشي تحتاجه بطريقك', 'ئاگادارکردنەوەکان ڕۆژ', '{"sub":"IQ-1A2B","n":"محمود"}', 'drive 🚗 ok', '']) {
      expect([...utf8Encode(s)]).toEqual([...new TextEncoder().encode(s)]);
      expect(utf8Decode(new TextEncoder().encode(s))).toBe(s);
    }
  });
});
