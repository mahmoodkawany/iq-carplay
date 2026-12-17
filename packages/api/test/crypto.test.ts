import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { decodeJwt, decodeProtectedHeader } from 'jose';
import {
  CODE_ALPHABET,
  formatActivationCode,
  formatActivationCodeInput,
  isValidActivationCode,
  normalizeActivationCode,
} from '@iq-carplay/shared';
import { loadConfig } from '../src/config';
import { generateActivationCode, generateCodeBatch, hashCodeAllVersions } from '../src/crypto/codes';
import { derToP1363, verifyDeviceSignature } from '../src/crypto/device-signature';
import { base64ToBytes, bytesToBase64, randomBytes } from '../src/crypto/encoding';
import { issueAccessToken, issueOfflineLicense, verifyAccessToken } from '../src/crypto/tokens';
import { credentialAad, decryptSecret, encryptSecret } from '../src/crypto/vault';
import { makeEnv, p1363ToDer, TestDevice } from './support/context';

describe('activation codes', () => {
  it('are 12 symbols from the 32-symbol alphabet (no 0/O/1/I)', () => {
    for (let i = 0; i < 2000; i++) {
      const c = generateActivationCode();
      expect(c).toMatch(/^[A-HJ-NP-Z2-9]{12}$/);
    }
    expect(CODE_ALPHABET).toHaveLength(32);
    expect(new Set(CODE_ALPHABET).size).toBe(32);
  });

  it('use every symbol roughly uniformly (CSPRNG, no modulo bias)', () => {
    const counts = new Map<string, number>();
    const N = 20000;
    for (let i = 0; i < N; i++) for (const ch of generateActivationCode()) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    const expected = (N * 12) / 32;
    // chi-square with 31 degrees of freedom: p=0.001 critical value ≈ 61.1
    let chi = 0;
    for (const ch of CODE_ALPHABET) chi += ((counts.get(ch) ?? 0) - expected) ** 2 / expected;
    expect(chi).toBeLessThan(61.1);
  });

  it('format as XXXX-XXXX-XXXX and normalise user input', () => {
    expect(formatActivationCode('ABCDEFGHJKLM')).toBe('ABCD-EFGH-JKLM');
    expect(normalizeActivationCode(' abcd-efgh jklm ')).toBe('ABCDEFGHJKLM');
    expect(isValidActivationCode('abcd-efgh-jklm')).toBe(true);
    expect(isValidActivationCode('ABCD-EFGH-JKL0')).toBe(false); // 0 not in alphabet
    expect(isValidActivationCode('ABCD-EFGH-JK')).toBe(false);
    expect(formatActivationCodeInput('abcdefg')).toBe('ABCD-EFG');
  });

  it('batches are distinct and hashed with the current pepper; old peppers still match', async () => {
    const v1 = { version: 1, key: randomBytes(32) };
    const v2 = { version: 2, key: randomBytes(32) };
    const batch = await generateCodeBatch(100, [v1, v2]);
    expect(new Set(batch.map((c) => c.code)).size).toBe(100);
    expect(batch.every((c) => c.keyVersion === 2)).toBe(true);
    const code = batch[0]!;
    expect(code.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(code.hash).not.toContain(code.code);
    const all = await hashCodeAllVersions(code.code, [v1, v2]);
    expect(all).toContain(code.hash);
    expect(new Set(all).size).toBe(2);
  });
});

describe('config', () => {
  it('accepts the output of `pnpm keys:generate` as-is', async () => {
    const out = execFileSync(process.execPath, [path.resolve(__dirname, '../../../scripts/generate-secrets.mjs')], { encoding: 'utf8' });
    const env: Record<string, string> = {};
    for (const line of out.split('\n')) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
      if (m) env[m[1]!] = m[2]!.replace(/^"|"$/g, '');
    }
    const cfg = await loadConfig(env);
    const { token } = await issueAccessToken(cfg, { sub: 's', sid: 'i', lic: 'IQ-1', dih: 'd' }, new Date());
    expect(await verifyAccessToken(cfg, token)).not.toBeNull();
    expect(env.EXPO_PUBLIC_LICENSE_PUBLIC_KEY).toMatch(/^[A-Za-z0-9_-]{43}$/); // raw 32-byte Ed25519 key for the app
  });

  it('accepts the admin panel in-browser key generator output (pasted into Vercel unquoted)', async () => {
    const { generateServerKeys, envBlock } = await import('../../../apps/admin/lib/keygen');
    const keys = await generateServerKeys();
    const env: Record<string, string> = {};
    for (const line of envBlock(keys.server).split('\n')) {
      const i = line.indexOf('=');
      env[line.slice(0, i)] = line.slice(i + 1);
    }
    const cfg = await loadConfig(env);
    const now = new Date();
    const { token } = await issueAccessToken(cfg, { sub: 's', sid: 'i', lic: 'IQ-1', dih: 'd' }, now);
    expect(await verifyAccessToken(cfg, token, now)).not.toBeNull();
    const mobile = Object.fromEntries(keys.mobile);
    expect(mobile.EXPO_PUBLIC_LICENSE_PUBLIC_KEY).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // the app's raw key is the same key the server signs with
    const spki = base64ToBytes(env.IQC_LICENSE_PUBLIC_KEY!.replace(/-----[A-Z ]+-----|\\n/g, ''));
    expect(Buffer.from(spki.subarray(-32)).toString('base64url')).toBe(mobile.EXPO_PUBLIC_LICENSE_PUBLIC_KEY);
  });

  it('rejects missing or short secrets', async () => {
    const env = await makeEnv();
    await expect(loadConfig({ ...env, IQC_DEVICE_PEPPER: bytesToBase64(randomBytes(8)) })).rejects.toThrow(/IQC_DEVICE_PEPPER/);
    await expect(loadConfig({ ...env, IQC_MASTER_KEYS: '1:' + bytesToBase64(randomBytes(16)) })).rejects.toThrow(/IQC_MASTER_KEYS/);
    const { IQC_TOKEN_PEPPER: _drop, ...withoutToken } = env;
    await expect(loadConfig(withoutToken)).rejects.toThrow(/IQC_TOKEN_PEPPER/);
  });
});

describe('tokens', () => {
  it('access tokens are EdDSA, verify, and reject tampering / expiry / wrong key', async () => {
    const cfg = await loadConfig(await makeEnv());
    const now = new Date();
    const { token } = await issueAccessToken(cfg, { sub: 'lic-uuid', sid: 'sid', lic: 'IQ-00000000', dih: 'a'.repeat(64) }, now);
    expect(decodeProtectedHeader(token).alg).toBe('EdDSA');
    expect(await verifyAccessToken(cfg, token, now)).toMatchObject({ sub: 'lic-uuid', sid: 'sid' });

    const [h, p, s] = token.split('.');
    const forged = JSON.parse(Buffer.from(p!, 'base64url').toString());
    forged.sub = 'someone-else';
    const tampered = `${h}.${Buffer.from(JSON.stringify(forged)).toString('base64url')}.${s}`;
    expect(await verifyAccessToken(cfg, tampered, now)).toBeNull();

    expect(await verifyAccessToken(cfg, token, new Date(now.getTime() + 16 * 60_000))).toBeNull();

    const other = await loadConfig(await makeEnv());
    expect(await verifyAccessToken(other, token, now)).toBeNull();
  });

  it('offline licence expiry is capped at the end of access', async () => {
    const cfg = await loadConfig(await makeEnv());
    const now = new Date('2026-01-01T00:00:00Z');
    const ends = new Date('2026-01-02T00:00:00Z');
    const jws = await issueOfflineLicense(
      cfg,
      { license_id: 'IQ-1', status: 'active', has_access: true, access_ends_at: ends.toISOString(),
        server_time: now.toISOString(), plan: { features: ['live_tv'] } },
      'sid', 'b'.repeat(64), 72, now,
    );
    const c = decodeJwt(jws);
    expect(c.exp).toBe(ends.getTime() / 1000); // 24h < 72h
    expect(c.aud).toBe('iqc-offline');
    expect(c).toMatchObject({ typ: 'iqc_offline', acc: true, dih: 'b'.repeat(64), feat: ['live_tv'] });
  });
});

describe('Android Keystore signatures', () => {
  it('verifies DER signatures (Android format) and raw r||s, rejects wrong message/key', async () => {
    const d = await TestDevice.withKeystoreKey();
    const msg = 'IQC1|activate|123|abc|key';
    const der = await d.sign(msg);
    expect(await verifyDeviceSignature(d.publicKeyB64!, msg, der)).toBe(true);
    const raw = derToP1363(base64ToBytes(der), 32)!;
    expect(await verifyDeviceSignature(d.publicKeyB64!, msg, bytesToBase64(raw))).toBe(true);
    expect(await verifyDeviceSignature(d.publicKeyB64!, msg + 'x', der)).toBe(false);
    const other = await TestDevice.withKeystoreKey();
    expect(await verifyDeviceSignature(other.publicKeyB64!, msg, der)).toBe(false);
    expect(await verifyDeviceSignature(d.publicKeyB64!, msg, 'AAAA')).toBe(false);
  });

  it('DER conversion round-trips including high-bit and short integers', () => {
    const sig = new Uint8Array(64);
    sig[0] = 0x80; // r needs a 0x00 sign byte in DER
    sig[63] = 1; // s is a 1-byte integer
    expect(Array.from(derToP1363(p1363ToDer(sig), 32)!)).toEqual(Array.from(sig));
    expect(derToP1363(Uint8Array.from([0x31, 0]), 32)).toBeNull();
  });
});

describe('credential vault (AES-256-GCM)', () => {
  it('encrypts with the newest master key, decrypts, and detects tampering / wrong row', async () => {
    const keys = [
      { version: 1, key: randomBytes(32) },
      { version: 2, key: randomBytes(32) },
    ];
    const aad = credentialAad('integration-1', 'client_secret');
    const enc = await encryptSecret(keys, 'super-secret-value', aad);
    expect(enc.keyVersion).toBe(2);
    expect(enc.ciphertext).not.toContain('super-secret');
    expect(await decryptSecret(keys, enc, aad)).toBe('super-secret-value');
    await expect(decryptSecret(keys, enc, credentialAad('integration-2', 'client_secret'))).rejects.toThrow();
    const bad = { ...enc, ciphertext: bytesToBase64(base64ToBytes(enc.ciphertext).map((b, i) => (i === 0 ? b ^ 1 : b))) };
    await expect(decryptSecret(keys, bad, aad)).rejects.toThrow();
    await expect(decryptSecret([keys[0]!], enc, aad)).rejects.toThrow(/version 2/);
  });
});
