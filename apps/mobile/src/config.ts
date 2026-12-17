import Constants from 'expo-constants';

/**
 * Public build-time values only. Nothing secret is ever bundled in the APK:
 * activation codes are checked on the server, tokens are signed on the server.
 */
const extra = (Constants.expoConfig?.extra ?? {}) as { apiUrl?: string };

export const API_URL = (process.env.EXPO_PUBLIC_API_URL || extra.apiUrl || 'https://iq-carplay.vercel.app').replace(/\/+$/, '');

/** Raw Ed25519 public key (base64url) that signs offline licences. When set, it is the only trusted key. */
export const BUNDLED_LICENSE_KEY = process.env.EXPO_PUBLIC_LICENSE_PUBLIC_KEY?.trim() || null;
export const BUNDLED_LICENSE_KID = process.env.EXPO_PUBLIC_LICENSE_KEY_ID?.trim() || null;

/** Android Keystore alias of this install's signing key. */
export const KEY_ALIAS = 'iqc-device-key-v1';

/** Mixed into the ANDROID_ID before hashing, so the raw id never leaves the phone. */
export const DEVICE_SALT = 'iq-carplay/device-id/v1';

export const APP_VERSION = Constants.expoConfig?.version ?? '1.0.0';
