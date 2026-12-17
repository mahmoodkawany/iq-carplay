/**
 * Canonical messages signed by the device's Android Keystore key (EC P-256,
 * SHA256withECDSA). The app and the server build them with these SAME
 * functions, so there is no ambiguity about field order or encoding.
 *
 * Fields never contain "|" (hex / base64 / digits only).
 */

export type SignedPurpose = 'activate' | 'renew' | 'refresh';

/** activation / renewal: binds the Keystore public key to the device id hash */
export function activationSigningMessage(
  purpose: 'activate' | 'renew',
  timestamp: number,
  deviceIdHash: string,
  publicKeyB64: string,
): string {
  return `IQC1|${purpose}|${timestamp}|${deviceIdHash}|${publicKeyB64}`;
}

/** refresh: proves possession of the Keystore key for this refresh token */
export function refreshSigningMessage(
  timestamp: number,
  deviceIdHash: string,
  refreshTokenSha256Hex: string,
): string {
  return `IQC1|refresh|${timestamp}|${deviceIdHash}|${refreshTokenSha256Hex}`;
}
