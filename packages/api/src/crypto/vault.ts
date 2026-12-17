import { base64ToBytes, bytesToBase64, randomBytes, utf8 } from './encoding';

/**
 * AES-256-GCM encryption for API credentials (api_credentials table).
 * The master key lives ONLY in server env (IQC_MASTER_KEYS), never in the
 * database, so a database dump alone does not reveal any secret.
 * Versioned keys allow rotation: new secrets use the highest version.
 */

export interface MasterKey {
  version: number;
  key: Uint8Array<ArrayBuffer>; // 32 bytes
}

export interface EncryptedSecret {
  ciphertext: string; // base64 (includes GCM tag)
  iv: string; // base64, 12 bytes
  keyVersion: number;
}

async function importAesKey(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  if (raw.length !== 32) throw new Error('master key must be 32 bytes');
  return globalThis.crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Additional authenticated data binds a ciphertext to its row (integration + kind). */
export function credentialAad(integrationId: string, kind: string): string {
  return `iqc-credential:${integrationId}:${kind}`;
}

export async function encryptSecret(
  keys: MasterKey[],
  plaintext: string,
  aad: string,
): Promise<EncryptedSecret> {
  const current = [...keys].sort((a, b) => b.version - a.version)[0];
  if (!current) throw new Error('no master key configured');
  const iv = randomBytes(12);
  const ct = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8(aad) },
    await importAesKey(current.key),
    utf8(plaintext),
  );
  return { ciphertext: bytesToBase64(new Uint8Array(ct)), iv: bytesToBase64(iv), keyVersion: current.version };
}

export async function decryptSecret(keys: MasterKey[], secret: EncryptedSecret, aad: string): Promise<string> {
  const key = keys.find((k) => k.version === secret.keyVersion);
  if (!key) throw new Error(`master key version ${secret.keyVersion} not available`);
  const pt = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(secret.iv), additionalData: utf8(aad) },
    await importAesKey(key.key),
    base64ToBytes(secret.ciphertext),
  );
  return new TextDecoder().decode(pt);
}

/** Last 4 characters shown in the panel after saving ("••••abcd"). */
export function secretHint(plaintext: string): string {
  return plaintext.length <= 8 ? '' : plaintext.slice(-4);
}
