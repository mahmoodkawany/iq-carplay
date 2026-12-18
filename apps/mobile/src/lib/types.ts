import type { Entitlement, SubscriptionStatus, TokenBundle } from '@iq-carplay/shared';

/** Shapes returned by the IQ CarPlay server (apps/admin/app/api/v1). */

export interface Lockable {
  is_premium: boolean;
  locked: boolean;
}

export interface Section extends Lockable {
  id: string;
  key: string;
  type: string;
  title_ar: string;
  title_ku: string | null;
  title_en: string | null;
  icon: string;
  color: string | null;
  image_url: string | null;
  config: Record<string, unknown> | null;
  min_app_version: number;
}

export interface ChannelCategory {
  id: string;
  slug: string;
  name_ar: string;
  name_ku: string | null;
  name_en: string | null;
}

export interface Channel extends Lockable {
  id: string;
  name_ar: string;
  name_ku: string | null;
  name_en: string | null;
  logo_url: string | null;
  category_id: string | null;
  stream_type: string;
  stream_url: string | null;
  backup_url: string | null;
  audio_url: string | null;
}

export interface YouTubeItem extends Lockable {
  id: string;
  kind: 'video' | 'channel' | 'playlist' | string;
  youtube_id: string | null;
  url: string | null;
  title: string;
  description: string | null;
  thumbnail_url: string | null;
  category: string | null;
}

export interface Website extends Lockable {
  id: string;
  name: string;
  description: string | null;
  url: string | null;
  logo_url: string | null;
  open_mode: 'webview' | 'external' | string;
  allowed_hosts: string[] | null;
}

export interface RadioStation extends Lockable {
  id: string;
  name_ar: string;
  name_ku: string | null;
  name_en: string | null;
  logo_url: string | null;
  category: string | null;
  stream_url: string | null;
  backup_url: string | null;
}

export interface MapPlace {
  id: string;
  name: string;
  category: string;
  latitude: number;
  longitude: number;
  address: string | null;
  phone: string | null;
  governorate: string | null;
}

export interface ServiceContact {
  id: string;
  name_ar: string;
  name_ku: string | null;
  name_en: string | null;
  phone: string;
  category: string;
  is_emergency: boolean;
  governorate: string | null;
}

export interface AppVersionInfo {
  version_name: string;
  version_code: number;
  min_supported_code: number;
  is_mandatory: boolean;
  download_url: string | null;
  release_notes: string | null;
}

export interface AppContent {
  ok: true;
  has_access: boolean;
  status: SubscriptionStatus;
  sections: Section[];
  channel_categories: ChannelCategory[];
  channels: Channel[];
  youtube: YouTubeItem[];
  websites: Website[];
  radio: RadioStation[];
  maps: MapPlace[];
  service_contacts: ServiceContact[];
  settings: Record<string, unknown>;
  app_version: AppVersionInfo | null;
  server_time: string;
}

export interface SessionBundle extends TokenBundle {
  ok: true;
  entitlement: Entitlement;
  event?: string;
}

export interface SupportInfo {
  ok: true;
  support: {
    support_phone: string | null;
    whatsapp_number: string | null;
    whatsapp_message: string;
    support_email: string | null;
    working_hours: string | null;
    website_url: string | null;
    privacy_policy_url: string | null;
    expired_title: string;
    expired_body: string;
    activation_help_text: string;
    /** recordings the admin uploaded (older servers omit them) */
    travel_dua_audio_url?: string | null;
    adhan_audio_url?: string | null;
    adhan_fajr_audio_url?: string | null;
  };
  whatsapp_text: string;
  whatsapp_link: string | null;
}

export interface InboxItem {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  link_url: string | null;
  category: string;
  published_at: string;
}

export interface QuranChapter {
  number: number;
  name_ar: string;
  name_en: string;
  name_ku: string | null;
  verses: number;
  place: string;
}

export interface QuranReciter {
  id: string;
  name_ar: string;
  name_en: string | null;
  style: string | null;
}

export interface QuranResource {
  id: string;
  /** name with the language appended (for older app versions) */
  name: string;
  /** name alone (servers from Dec 2026) */
  title?: string;
  author: string | null;
  language: string;
  language_label?: string;
  is_default: boolean;
}

export interface QuranCatalog {
  ok: true;
  chapters: QuranChapter[];
  featured: number[];
  reciters: QuranReciter[];
  default_reciter_id: string | null;
  translations: QuranResource[];
  tafsirs: QuranResource[];
  allow_offline_cache: boolean;
  source: string;
}

export interface QuranChapterText {
  ok: true;
  chapter: number;
  translation: { id: string; name: string; language: string } | null;
  verses: { key: string; text: string; translation?: string | null }[];
  source: string;
}
