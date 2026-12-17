#!/usr/bin/env node
// Generates every secret IQ CarPlay's server needs, ready to paste into
// Vercel / .env.local. Run once per environment:  pnpm keys:generate
//
// Prints:
//   - server secrets (peppers, Ed25519 licence signing key, AES master key)
//   - EXPO_PUBLIC_LICENSE_PUBLIC_KEY for the mobile app (public — safe in the APK)
//
// Keep the output private. Never commit it.

import { generateKeyPairSync, randomBytes } from 'node:crypto';

const b64 = (n) => randomBytes(n).toString('base64');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const rawPublic = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64url');
const keyId = `iqc-${new Date().toISOString().slice(0, 10)}`;

const oneLine = (pem) => pem.trim().replace(/\n/g, '\\n');

console.log(`# ---- IQ CarPlay server secrets (generated ${new Date().toISOString()}) ----
IQC_CODE_PEPPERS=1:${b64(32)}
IQC_DEVICE_PEPPER=${b64(32)}
IQC_IP_PEPPER=${b64(32)}
IQC_TOKEN_PEPPER=${b64(32)}
IQC_MASTER_KEYS=1:${b64(32)}
IQC_LICENSE_KEY_ID=${keyId}
IQC_LICENSE_PRIVATE_KEY="${oneLine(privPem)}"
IQC_LICENSE_PUBLIC_KEY="${oneLine(pubPem)}"

# ---- Mobile app (public, goes into apps/mobile/.env) ----
EXPO_PUBLIC_LICENSE_PUBLIC_KEY=${rawPublic}
EXPO_PUBLIC_LICENSE_KEY_ID=${keyId}
`);
