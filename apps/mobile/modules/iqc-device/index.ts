import { requireOptionalNativeModule } from 'expo';

/**
 * JS side of the Kotlin module (modules/iqc-device/android). In a development
 * build and in release APKs the native module is always present; the fallbacks
 * only exist so the UI can be previewed on the web and are never used to
 * activate a real device (activation without a Keystore key is refused by the app).
 */
interface IqcDeviceNative {
  elapsedRealtime(): number;
  bootCount(): number;
  androidId(): string;
  isAutomotive(): boolean;
  ensureKey(alias: string): Promise<string>;
  sign(alias: string, message: string): Promise<string>;
  deleteKey(alias: string): Promise<void>;
  isHardwareBacked(alias: string): boolean;
  setCarCatalog(json: string): Promise<void>;
  clearCarCatalog(): Promise<void>;
  musicPermission(): string;
  listSongs(): Promise<string>;
  musicChanged(): void;
  carUxRestricted(): boolean | null;
  setFaith(json: string): Promise<void>;
  previewFaith(kind: string): void;
  stopFaithAudio(): void;
  ttsArabic(): Promise<boolean>;
  previewWeather(): Promise<string | null>;
  lastCrash(): string | null;
  clearCrash(): void;
  showCrash(text: string): void;
}

const native = requireOptionalNativeModule<IqcDeviceNative>('IqcDevice');

export const hasNativeDevice = native !== null;

const start = Date.now();

export function elapsedRealtime(): number {
  return native ? native.elapsedRealtime() : Date.now() - start;
}

export function bootCount(): number {
  return native ? native.bootCount() : -1;
}

export function androidId(): string {
  return native ? native.androidId() : '';
}

export function isAutomotive(): boolean {
  return native ? native.isAutomotive() : false;
}

export async function ensureKey(alias: string): Promise<string | null> {
  return native ? native.ensureKey(alias) : null;
}

export async function sign(alias: string, message: string): Promise<string | null> {
  return native ? native.sign(alias, message) : null;
}

export async function deleteKey(alias: string): Promise<void> {
  if (native) await native.deleteKey(alias);
}

export function isHardwareBacked(alias: string): boolean {
  return native ? native.isHardwareBacked(alias) : false;
}

/** Android Auto catalogue (no-op where the native module is absent, e.g. the web preview). */
export async function setCarCatalog(json: string): Promise<void> {
  if (native) await native.setCarCatalog(json);
}

export async function clearCarCatalog(): Promise<void> {
  if (native) await native.clearCarCatalog();
}

/** Opens the native crash screen with this text (Android only); returns false where unavailable. */
export function showCrash(text: string): boolean {
  if (!native) return false;
  native.showCrash(text);
  return true;
}

export function lastCrash(): string | null {
  return native ? native.lastCrash() : null;
}

export function clearCrash(): void {
  if (native) native.clearCrash();
}

/** A song stored on the phone (MediaStore). */
export interface PhoneSong {
  id: string;
  title: string;
  artist: string | null;
  album: string | null;
  albumId: string;
  durationMs: number;
  /** content:// URI the player can open */
  uri: string;
  /** album cover (content://), drawn tile when the album has none */
  art: string;
}

/** Android permission for the phone's music, or null where there is no native module. */
export function musicPermission(): string | null {
  return native ? native.musicPermission() : null;
}

export async function listSongs(): Promise<PhoneSong[]> {
  if (!native) return [];
  try {
    return JSON.parse(await native.listSongs()) as PhoneSong[];
  } catch {
    return [];
  }
}

export function musicChanged(): void {
  if (native) native.musicChanged();
}

/**
 * On a car's own screen (Android Automotive OS): true while driving restrictions are active.
 * null on phones and where the native module is absent.
 */
export function carUxRestricted(): boolean | null {
  return native ? native.carUxRestricted() : null;
}

/** Travel prayer and adhan: settings, recordings and the alarm schedule (see src/lib/faith.ts). */
export async function setFaith(json: string): Promise<void> {
  if (native) await native.setFaith(json);
}

/** Plays the travel prayer or the adhan now, to check the sound. */
export function previewFaith(kind: 'dua' | 'adhan'): void {
  if (native) native.previewFaith(kind);
}

export function stopFaithAudio(): void {
  if (native) native.stopFaithAudio();
}

/** Whether the phone can read Arabic aloud (needed for the spoken news in the car). */
export async function ttsArabic(): Promise<boolean | null> {
  if (!native) return null;
  try {
    return await native.ttsArabic();
  } catch {
    return false;
  }
}

/** Reads today's weather aloud now (Settings › listen); returns the sentence, or null when unavailable. */
export async function previewWeather(): Promise<string | null> {
  if (!native) return null;
  try {
    return await native.previewWeather();
  } catch {
    return null;
  }
}
