import { sha256 } from '@noble/hashes/sha2.js';
import type { DeviceInfo } from '@iq-carplay/shared';
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import * as IqcDevice from '../../modules/iqc-device';
import { APP_VERSION, DEVICE_SALT } from '../config';
import { toHex, utf8Encode } from './b64';
import { secureGet, secureSet } from './kv';

let cachedHash: string | null = null;

/** SHA-256(salt | package | ANDROID_ID). The raw ANDROID_ID never leaves the phone. */
export async function deviceIdHash(): Promise<string> {
  if (cachedHash) return cachedHash;
  let id = Platform.OS === 'android' ? IqcDevice.androidId() || safeAndroidId() : '';
  if (!id) {
    // web preview only: a random id kept in local storage
    id = (await secureGet('iqc.preview_device')) ?? '';
    if (!id) {
      const bytes = new Uint8Array(16);
      globalThis.crypto.getRandomValues(bytes);
      id = toHex(bytes);
      await secureSet('iqc.preview_device', id);
    }
  }
  const pkg = Application.applicationId ?? 'com.iqcarplay.app';
  cachedHash = toHex(sha256(utf8Encode(`${DEVICE_SALT}|${pkg}|${id}`)));
  return cachedHash;
}

function safeAndroidId(): string {
  try {
    return Application.getAndroidId();
  } catch {
    return '';
  }
}

export function deviceInfo(idHash: string): DeviceInfo {
  const clip = (s: string | null | undefined, n: number) => (s ? s.slice(0, n) : undefined);
  return {
    id_hash: idHash,
    platform: IqcDevice.isAutomotive() ? 'android_automotive' : 'android',
    manufacturer: clip(Device.manufacturer, 80),
    model: clip(Device.modelName, 80),
    os_version: clip(Device.osVersion, 40),
    app_version: APP_VERSION,
  };
}

export function sha256Hex(s: string): string {
  return toHex(sha256(utf8Encode(s)));
}
