import * as Application from 'expo-application';
import type { LicenseView } from './license';
import type { Section } from './types';

/** Section type → screen. Generic types share one screen keyed by the section key. */
export function routeFor(section: Section): string | null {
  switch (section.type) {
    case 'youtube':
      return '/youtube';
    case 'live_tv':
      return '/tv';
    case 'quran':
      return '/quran';
    case 'maps':
      return '/maps';
    case 'websites':
      return '/web';
    case 'contacts':
      return '/contacts';
    case 'radio':
      return '/radio';
    case 'music':
      return '/music';
    case 'carbook':
      return '/carbook';
    case 'notifications':
      return '/notifications';
    case 'favorites':
      return '/favorites';
    case 'my_subscription':
      return '/subscription';
    case 'settings':
      return '/settings';
    case 'webview':
    case 'video':
    case 'hls':
    case 'audio':
    case 'external_link':
      return `/section/${encodeURIComponent(section.key)}`;
    default:
      return null;
  }
}

/** Locked by the server, or premium while the phone itself sees no valid licence (offline, expired). */
export function isLocked(section: { is_premium: boolean; locked: boolean }, view: LicenseView): boolean {
  return section.locked || (section.is_premium && view.access !== 'ok');
}

export function appVersionCode(): number {
  const n = Number(Application.nativeBuildVersion);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

const free = (key: string, type: string, icon: string, color: string, ar: string, ku: string, en: string): Section => ({
  id: `local-${key}`,
  key,
  type,
  title_ar: ar,
  title_ku: ku,
  title_en: en,
  icon,
  color,
  image_url: null,
  config: {},
  min_app_version: 1,
  is_premium: false,
  locked: false,
});

/**
 * Before the first content download (or with no internet on first launch) the phone still
 * gets the sections that must never be blocked.
 */
export const FALLBACK_SECTIONS: Section[] = [
  free('maps', 'maps', 'map', '#34A853', 'الخرائط', 'نەخشە', 'Maps'),
  free('contacts', 'contacts', 'phone', '#9B51E0', 'جهات الاتصال', 'پەیوەندییەکان', 'Contacts'),
  free('notifications', 'notifications', 'bell', '#F2C94C', 'الإشعارات', 'ئاگادارکردنەوەکان', 'Notifications'),
  free('favorites', 'favorites', 'heart', '#EB5757', 'المفضلة', 'دڵخوازەکان', 'Favorites'),
  free('carbook', 'carbook', 'car-wrench', '#00A86B', 'دفتر السيارة', 'دەفتەری ئۆتۆمبێل', 'Car logbook'),
  free('my_subscription', 'my_subscription', 'badge-check', '#2D9CDB', 'اشتراكي', 'بەشداریکردنم', 'My subscription'),
];
