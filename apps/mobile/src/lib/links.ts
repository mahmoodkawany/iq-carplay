import { mapsLink } from '@iq-carplay/shared';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';

/** The phone's own dialer: the driver confirms every call, no CALL_PHONE permission. */
export function dial(number: string): void {
  const clean = number.replace(/[^\d+*#]/g, '');
  void Linking.openURL(clean ? `tel:${clean}` : 'tel:').catch(() => undefined);
}

export function openDialer(): void {
  void Linking.openURL('tel:').catch(() => undefined);
}

/** Any installed maps app (Google Maps, Waze…) via geo: — no Maps API key involved. */
export function openPlace(lat: number, lng: number, label?: string | null): void {
  void Linking.openURL(Platform.OS === 'web' ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` : mapsLink(lat, lng, label)).catch(() => undefined);
}

export function searchMaps(query: string): void {
  const q = encodeURIComponent(query.trim());
  void Linking.openURL(Platform.OS === 'web' ? `https://www.google.com/maps/search/?api=1&query=${q}` : `geo:0,0?q=${q}`).catch(() => undefined);
}

export function openMapsApp(): void {
  void Linking.openURL(Platform.OS === 'web' ? 'https://www.google.com/maps' : 'geo:0,0?q=').catch(() => undefined);
}

export function openExternal(url: string): void {
  if (!/^https?:\/\//i.test(url) && !/^(tel|geo|mailto):/i.test(url)) return;
  void Linking.openURL(url).catch(() => undefined);
}
