import { base64ToBytes, utf8 } from './encoding';

/**
 * Verifies an ECDSA P-256 / SHA-256 signature made with an Android Keystore key.
 * - publicKeyB64: base64 X.509 SubjectPublicKeyInfo (KeyPair.public.encoded)
 * - signatureB64: base64 DER signature (Android default) or raw 64-byte r||s
 */
export async function verifyDeviceSignature(
  publicKeyB64: string,
  message: string,
  signatureB64: string,
): Promise<boolean> {
  try {
    const key = await globalThis.crypto.subtle.importKey(
      'spki',
      base64ToBytes(publicKeyB64),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const raw = base64ToBytes(signatureB64);
    const sig = raw.length === 64 ? raw : derToP1363(raw, 32);
    if (!sig) return false;
    return await globalThis.crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      sig,
      utf8(message),
    );
  } catch {
    return false;
  }
}

/** Converts an ASN.1 DER ECDSA signature to IEEE P1363 (r||s). Returns null if malformed. */
export function derToP1363(der: Uint8Array, size: number): Uint8Array<ArrayBuffer> | null {
  let i = 0;
  if (der[i++] !== 0x30) return null;
  let seqLen = der[i++]!;
  if (seqLen & 0x80) {
    const n = seqLen & 0x7f;
    if (n !== 1) return null;
    seqLen = der[i++]!;
  }
  if (seqLen !== der.length - i) return null;

  const readInt = (): Uint8Array | null => {
    if (der[i++] !== 0x02) return null;
    const len = der[i++]!;
    if (len < 1 || i + len > der.length) return null;
    let v = der.subarray(i, i + len);
    i += len;
    while (v.length > 1 && v[0] === 0) v = v.subarray(1); // strip sign padding
    if (v.length > size) return null;
    return v;
  };

  const r = readInt();
  const s = readInt();
  if (!r || !s || i !== der.length) return null;
  const out = new Uint8Array(size * 2);
  out.set(r, size - r.length);
  out.set(s, size * 2 - s.length);
  return out;
}
