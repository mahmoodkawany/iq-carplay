import { CODE_ALPHABET, CODE_LENGTH, activationCodeHint, formatActivationCode } from '@iq-carplay/shared';
import { hmacSha256Hex, randomBytes } from './encoding';

export interface PepperKey {
  version: number;
  key: Uint8Array<ArrayBuffer>;
}

/**
 * Generates one activation code with the platform CSPRNG
 * (crypto.getRandomValues). The alphabet has exactly 32 symbols, so
 * `byte & 31` is uniform (no modulo bias). Server-side only.
 */
export function generateActivationCode(): string {
  if (CODE_ALPHABET.length !== 32) throw new Error('alphabet must have 32 symbols');
  const bytes = randomBytes(CODE_LENGTH);
  let code = '';
  for (const b of bytes) code += CODE_ALPHABET[b & 31];
  return code;
}

export interface GeneratedCode {
  code: string; // normalised, 12 symbols
  display: string; // XXXX-XXXX-XXXX
  hint: string; // last 4
  hash: string; // HMAC with the current pepper
  keyVersion: number;
}

/** Generates `count` distinct codes and their HMACs with the CURRENT pepper. */
export async function generateCodeBatch(count: number, peppers: PepperKey[]): Promise<GeneratedCode[]> {
  const current = currentPepper(peppers);
  const seen = new Set<string>();
  const out: GeneratedCode[] = [];
  while (out.length < count) {
    const code = generateActivationCode();
    if (seen.has(code)) continue;
    seen.add(code);
    out.push({
      code,
      display: formatActivationCode(code),
      hint: activationCodeHint(code),
      hash: await hmacSha256Hex(current.key, code),
      keyVersion: current.version,
    });
  }
  return out;
}

/**
 * HMACs of a normalised code under EVERY configured pepper version, so codes
 * created before a pepper rotation still validate.
 */
export async function hashCodeAllVersions(normalized: string, peppers: PepperKey[]): Promise<string[]> {
  return Promise.all(peppers.map((p) => hmacSha256Hex(p.key, normalized)));
}

export function currentPepper(peppers: PepperKey[]): PepperKey {
  const sorted = [...peppers].sort((a, b) => b.version - a.version);
  const first = sorted[0];
  if (!first) throw new Error('no code pepper configured');
  return first;
}
