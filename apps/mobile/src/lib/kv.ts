import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Two kinds of local storage:
 *  - secure: tokens, the offline licence, the pinned signing key and the clock state.
 *    Android Keystore-encrypted (expo-secure-store). Never synced to any backup.
 *  - cache: non-secret data that can be re-downloaded (content, Quran text, favourites, preferences).
 * The web build exists only for UI previews; it falls back to AsyncStorage (localStorage).
 */
const nativeSecure = Platform.OS !== 'web';

export async function secureGet(key: string): Promise<string | null> {
  try {
    return nativeSecure ? await SecureStore.getItemAsync(key) : await AsyncStorage.getItem(`secure:${key}`);
  } catch {
    return null;
  }
}

export async function secureSet(key: string, value: string): Promise<void> {
  if (nativeSecure) {
    await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  } else {
    await AsyncStorage.setItem(`secure:${key}`, value);
  }
}

export async function secureDelete(key: string): Promise<void> {
  try {
    if (nativeSecure) await SecureStore.deleteItemAsync(key);
    else await AsyncStorage.removeItem(`secure:${key}`);
  } catch {
    // already gone
  }
}

export async function secureGetJson<T>(key: string): Promise<T | null> {
  const raw = await secureGet(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function secureSetJson(key: string, value: unknown): Promise<void> {
  return secureSet(key, JSON.stringify(value));
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // a full cache is not fatal
  }
}

export async function cacheRemove(keys: string[]): Promise<void> {
  try {
    await AsyncStorage.multiRemove(keys);
  } catch {
    // ignore
  }
}

export async function cacheKeys(prefix: string): Promise<string[]> {
  try {
    return (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(prefix));
  } catch {
    return [];
  }
}
