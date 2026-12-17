import { ed25519 } from '@noble/curves/ed25519.js';
import type { OfflineLicenseClaims } from '@iq-carplay/shared';
import { base64ToBytes, utf8Decode, utf8Encode } from './b64';

export const OFFLINE_AUDIENCE = 'iqc-offline';

export interface TrustedKey {
  kid: string;
  /** raw 32-byte Ed25519 public key */
  key: Uint8Array;
}

export type JwsCheck =
  | { ok: true; claims: OfflineLicenseClaims; kid: string }
  | { ok: false; reason: 'malformed' | 'unknown_key' | 'bad_signature' | 'wrong_type' };

export function jwsKid(jws: string): string | null {
  try {
    const header = JSON.parse(utf8Decode(base64ToBytes(jws.split('.')[0] ?? ''))) as { kid?: unknown };
    return typeof header.kid === 'string' ? header.kid : null;
  } catch {
    return null;
  }
}

/**
 * Verifies the offline licence the server signed (EdDSA / Ed25519) and returns its claims.
 * Only a key from `keys` is trusted; the token's own header never supplies a key.
 * Time checks are NOT done here: they need the tamper-resistant clock (evaluateOfflineLicense).
 */
export function verifyOfflineLicense(jws: string, keys: TrustedKey[]): JwsCheck {
  const parts = jws.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed' };
  let header: { alg?: unknown; kid?: unknown };
  let payload: Record<string, unknown>;
  let signature: Uint8Array;
  try {
    header = JSON.parse(utf8Decode(base64ToBytes(parts[0]!)));
    payload = JSON.parse(utf8Decode(base64ToBytes(parts[1]!)));
    signature = base64ToBytes(parts[2]!);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (header.alg !== 'EdDSA' || signature.length !== 64) return { ok: false, reason: 'malformed' };
  const trusted = keys.find((k) => k.kid === header.kid) ?? (keys.length === 1 && header.kid === undefined ? keys[0] : undefined);
  if (!trusted) return { ok: false, reason: 'unknown_key' };

  let valid = false;
  try {
    valid = ed25519.verify(signature, utf8Encode(`${parts[0]}.${parts[1]}`), trusted.key, { zip215: false });
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: 'bad_signature' };

  const aud = payload.aud;
  const audOk = aud === OFFLINE_AUDIENCE || (Array.isArray(aud) && aud.includes(OFFLINE_AUDIENCE));
  if (
    payload.typ !== 'iqc_offline' || !audOk ||
    typeof payload.dih !== 'string' || typeof payload.exp !== 'number' || typeof payload.acc !== 'boolean'
  ) {
    return { ok: false, reason: 'wrong_type' };
  }
  return { ok: true, claims: payload as unknown as OfflineLicenseClaims, kid: trusted.kid };
}
