/**
 * Activation code format (shared by app, admin and server).
 *
 * 12 random symbols from uppercase English letters and digits, displayed as
 * XXXX-XXXX-XXXX (dashes are formatting only).
 *
 * The alphabet leaves out the look-alike characters 0/O and 1/I so codes are
 * easy to read out over the phone or WhatsApp. 32 symbols × 12 positions =
 * 2^60 possible codes. Because 32 divides 256 exactly, each random byte maps
 * to a symbol with no modulo bias.
 *
 * Codes are GENERATED ONLY ON THE SERVER (packages/api). This file only
 * formats and validates — it contains no secret and no generator.
 */

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' as const;
export const CODE_LENGTH = 12;
export const CODE_GROUP = 4;

const VALID = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

/**
 * Uppercases and strips spaces / dashes / dots / underscores.
 * Look-alikes (O, 0, I, 1) are NOT silently mapped: they are not in the
 * alphabet, so they make the code invalid instead of matching a wrong code.
 */
export function normalizeActivationCode(input: string): string {
  return input
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[\s\-_.]/g, '');
}

export function isValidActivationCode(input: string): boolean {
  return VALID.test(normalizeActivationCode(input));
}

/** ABCDEFGHJKLM -> ABCD-EFGH-JKLM */
export function formatActivationCode(input: string): string {
  const n = normalizeActivationCode(input);
  const groups: string[] = [];
  for (let i = 0; i < n.length; i += CODE_GROUP) groups.push(n.slice(i, i + CODE_GROUP));
  return groups.join('-');
}

/** Formats while typing in the activation field (keeps partial input). */
export function formatActivationCodeInput(input: string): string {
  const n = normalizeActivationCode(input)
    .replace(new RegExp(`[^${CODE_ALPHABET}]`, 'g'), '')
    .slice(0, CODE_LENGTH);
  return formatActivationCode(n);
}

/** Last 4 symbols, stored as a hint so support can recognise a code. */
export function activationCodeHint(normalized: string): string {
  return normalized.slice(-4);
}

/** ••••-••••-AB12 */
export function maskActivationCode(hint: string): string {
  return `••••-••••-${hint}`;
}
