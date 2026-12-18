import * as Application from 'expo-application';
import { Platform } from 'react-native';
import type { CarThemeName } from './carTheme';

/**
 * The car's own artwork (drawn by the native CarArtProvider) for previews on the phone,
 * so Settings › Car shows exactly what Android Auto will show. Null off Android.
 */
export function carTileUri(theme: CarThemeName, key: string): string | null {
  const app = Application.applicationId;
  if (Platform.OS !== 'android' || !app) return null;
  return `content://${app}.iqcart/svc/${theme}/${encodeURIComponent(key)}`;
}
