/**
 * IQC_* secret generation with WebCrypto (browser or Node 20+). Output format
 * matches scripts/generate-secrets.mjs and is accepted by packages/api loadConfig.
 */
const b64 = (bytes: ArrayBuffer | Uint8Array) => {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s);
};
const rand = (n: number) => b64(crypto.getRandomValues(new Uint8Array(n)));
const pem = (label: string, der: ArrayBuffer) => {
  const body = b64(der).match(/.{1,64}/g)!.join('\\n');
  return `-----BEGIN ${label}-----\\n${body}\\n-----END ${label}-----`;
};

export type GeneratedKeys = { server: [string, string][]; mobile: [string, string][] };

export async function generateServerKeys(): Promise<GeneratedKeys> {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const rawB64Url = b64(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const keyId = `iqc-${new Date().toISOString().slice(0, 10)}`;
  return {
    server: [
      ['IQC_CODE_PEPPERS', `1:${rand(32)}`],
      ['IQC_DEVICE_PEPPER', rand(32)],
      ['IQC_IP_PEPPER', rand(32)],
      ['IQC_TOKEN_PEPPER', rand(32)],
      ['IQC_MASTER_KEYS', `1:${rand(32)}`],
      ['IQC_LICENSE_KEY_ID', keyId],
      ['IQC_LICENSE_PRIVATE_KEY', pem('PRIVATE KEY', pkcs8)],
      ['IQC_LICENSE_PUBLIC_KEY', pem('PUBLIC KEY', spki)],
    ],
    mobile: [
      ['EXPO_PUBLIC_LICENSE_PUBLIC_KEY', rawB64Url],
      ['EXPO_PUBLIC_LICENSE_KEY_ID', keyId],
    ],
  };
}

// Unquoted on purpose: the PEM keeps literal "\n" sequences, which the server turns into newlines.
export const envBlock = (rows: [string, string][]) => rows.map(([k, v]) => `${k}=${v}`).join('\n');

