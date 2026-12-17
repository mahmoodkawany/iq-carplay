const subtle = globalThis.crypto.subtle;

export function utf8(s: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(s) as Uint8Array<ArrayBuffer>;
}

export function toHex(bytes: ArrayBuffer | Uint8Array): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = '';
  for (const x of b) out += x.toString(16).padStart(2, '0');
  return out;
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (const x of bytes) bin += String.fromCharCode(x);
  return btoa(bin);
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}

export async function sha256Hex(message: string): Promise<string> {
  return toHex(await subtle.digest('SHA-256', utf8(message)));
}

const hmacKeyCache = new WeakMap<Uint8Array, Promise<CryptoKey>>();

function hmacKey(key: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  let k = hmacKeyCache.get(key);
  if (!k) {
    k = subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    hmacKeyCache.set(key, k);
  }
  return k;
}

/** HMAC-SHA256(key, message) as lowercase hex */
export async function hmacSha256Hex(key: Uint8Array<ArrayBuffer>, message: string): Promise<string> {
  return toHex(await subtle.sign('HMAC', await hmacKey(key), utf8(message)));
}
