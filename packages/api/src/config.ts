import { importPKCS8, importSPKI } from 'jose';
import type { PepperKey } from './crypto/codes';
import type { MasterKey } from './crypto/vault';
import { base64ToBytes } from './crypto/encoding';

export interface PlayIntegrityConfig {
  packageName: string;
  serviceAccount: { client_email: string; private_key: string };
  /** true only if the app is distributed through Google Play */
  requireAppRecognized: boolean;
  requireDeviceIntegrity: boolean;
}

export interface ApiConfig {
  issuer: string;
  codePeppers: PepperKey[];
  devicePepper: Uint8Array<ArrayBuffer>;
  ipPepper: Uint8Array<ArrayBuffer>;
  tokenPepper: Uint8Array<ArrayBuffer>;
  signingKeyId: string;
  signingPrivateKey: CryptoKey;
  signingPublicKey: CryptoKey;
  /** Raw Ed25519 public key (32 bytes, base64url) — published for the app to verify offline licences. */
  signingPublicKeyRaw: string;
  accessTtlSeconds: number;
  refreshTtlDays: number;
  masterKeys: MasterKey[];
  trustedIpHeader: string;
  /** 0 = the device timestamp is signed but not checked for freshness */
  signatureMaxSkewSeconds: number;
  playIntegrity: PlayIntegrityConfig | null;
}

type Env = Record<string, string | undefined>;

function required(env: Env, name: string): string {
  const v = env[name];
  if (!v || !v.trim()) throw new Error(`Missing environment variable ${name}`);
  return v.trim();
}

function secretBytes(env: Env, name: string, minBytes = 32): Uint8Array<ArrayBuffer> {
  const bytes = base64ToBytes(required(env, name));
  if (bytes.length < minBytes) throw new Error(`${name} must be at least ${minBytes} bytes (base64)`);
  return bytes;
}

/** "1:<base64>,2:<base64>" */
function versionedKeys(env: Env, name: string, exactBytes?: number): { version: number; key: Uint8Array<ArrayBuffer> }[] {
  const raw = required(env, name);
  const keys = raw.split(',').map((part) => {
    const [v, b64] = part.split(':');
    const version = Number(v);
    if (!Number.isInteger(version) || version < 1 || !b64) throw new Error(`${name}: expected "1:<base64>,2:<base64>"`);
    const key = base64ToBytes(b64);
    if (exactBytes ? key.length !== exactBytes : key.length < 32) {
      throw new Error(`${name} v${version}: wrong key length`);
    }
    return { version, key };
  });
  if (new Set(keys.map((k) => k.version)).size !== keys.length) throw new Error(`${name}: duplicate versions`);
  return keys;
}

/**
 * Only the credential-encryption keys (admin panel needs these without the
 * rest of the licensing config). Empty when IQC_MASTER_KEYS is not set.
 */
export function loadMasterKeys(env: Env = process.env): { version: number; key: Uint8Array<ArrayBuffer> }[] {
  if (!env.IQC_MASTER_KEYS?.trim()) return [];
  return versionedKeys(env, 'IQC_MASTER_KEYS', 32);
}

/** An Ed25519 SPKI is a fixed 12-byte prefix followed by the 32-byte key. */
function rawEd25519FromSpkiPem(pemText: string): string {
  const der = base64ToBytes(pemText.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, ''));
  if (der.length !== 44) throw new Error('IQC_LICENSE_PUBLIC_KEY: expected an Ed25519 public key');
  return Buffer.from(der.subarray(12)).toString('base64url');
}

function pem(env: Env, name: string): string {
  return required(env, name).replace(/\\n/g, '\n');
}

function int(env: Env, name: string, def: number, min: number, max: number): number {
  const v = env[name] === undefined || env[name] === '' ? def : Number(env[name]);
  if (!Number.isInteger(v) || v < min || v > max) throw new Error(`${name} must be an integer in [${min}, ${max}]`);
  return v;
}

export async function loadConfig(env: Env = process.env): Promise<ApiConfig> {
  let playIntegrity: PlayIntegrityConfig | null = null;
  if (env.PLAY_INTEGRITY_PACKAGE_NAME && env.PLAY_INTEGRITY_SERVICE_ACCOUNT_B64) {
    const sa = JSON.parse(new TextDecoder().decode(base64ToBytes(env.PLAY_INTEGRITY_SERVICE_ACCOUNT_B64)));
    playIntegrity = {
      packageName: env.PLAY_INTEGRITY_PACKAGE_NAME,
      serviceAccount: { client_email: sa.client_email, private_key: sa.private_key },
      requireAppRecognized: env.PLAY_INTEGRITY_REQUIRE_APP_RECOGNIZED === 'true',
      requireDeviceIntegrity: env.PLAY_INTEGRITY_REQUIRE_DEVICE_INTEGRITY !== 'false',
    };
  }

  return {
    issuer: env.IQC_ISSUER?.trim() || 'iq-carplay',
    codePeppers: versionedKeys(env, 'IQC_CODE_PEPPERS'),
    devicePepper: secretBytes(env, 'IQC_DEVICE_PEPPER'),
    ipPepper: secretBytes(env, 'IQC_IP_PEPPER'),
    tokenPepper: secretBytes(env, 'IQC_TOKEN_PEPPER'),
    signingKeyId: env.IQC_LICENSE_KEY_ID?.trim() || 'iqc-1',
    signingPrivateKey: await importPKCS8(pem(env, 'IQC_LICENSE_PRIVATE_KEY'), 'EdDSA'),
    signingPublicKey: await importSPKI(pem(env, 'IQC_LICENSE_PUBLIC_KEY'), 'EdDSA'),
    signingPublicKeyRaw: rawEd25519FromSpkiPem(pem(env, 'IQC_LICENSE_PUBLIC_KEY')),
    accessTtlSeconds: int(env, 'IQC_ACCESS_TTL_SECONDS', 900, 60, 86400),
    refreshTtlDays: int(env, 'IQC_REFRESH_TTL_DAYS', 90, 1, 365),
    masterKeys: versionedKeys(env, 'IQC_MASTER_KEYS', 32),
    trustedIpHeader: (env.IQC_TRUSTED_IP_HEADER?.trim() || 'x-real-ip').toLowerCase(),
    signatureMaxSkewSeconds: int(env, 'IQC_SIGNATURE_MAX_SKEW_SECONDS', 0, 0, 31536000),
    playIntegrity,
  };
}
