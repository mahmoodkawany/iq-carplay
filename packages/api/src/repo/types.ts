import type { CodeKind, Locale, PlanSummary, SubscriptionStatus } from '@iq-carplay/shared';

/** Entitlement as returned by public.license_entitlement() */
export interface DbEntitlement {
  license_uuid: string;
  license_id: string;
  subscriber_id: string;
  subscriber_ref: number;
  subscriber_name: string | null;
  subscriber_phone: string | null;
  status: SubscriptionStatus;
  has_access: boolean;
  in_grace: boolean;
  is_trial: boolean;
  starts_at: string | null;
  ends_at: string | null;
  access_ends_at: string | null;
  server_time: string;
  max_devices: number;
  plan: PlanSummary;
}

export interface DbError {
  ok: false;
  error: string;
  retry_after_seconds?: number;
  license_id?: string;
  max_devices?: number;
}

export type DbEntitlementResult =
  | ({ ok: true; session_id: string; event?: 'activated' | 'renewed' | 'reinstalled' | 'device_added' } & DbEntitlement)
  | DbError;

export interface RedeemParams {
  codeHashes: string[];
  deviceHash: string;
  deviceInfo: Record<string, string | undefined>;
  publicKey: string | null;
  refreshTokenHash: string;
  refreshExpiresAt: Date;
  ipHash: string | null;
  sessionLicenseId: string | null;
  integrity: Record<string, unknown> | null;
}

export interface RefreshParams {
  refreshTokenHash: string;
  newRefreshTokenHash: string;
  newRefreshExpiresAt: Date;
  deviceHash: string;
  ipHash: string | null;
  appVersion: string | null;
}

export interface SessionLookup {
  session_id: string;
  status: 'active' | 'replaced' | 'revoked';
  public_key: string | null;
  device_hash: string;
  is_previous: boolean | null;
}

export interface SecuritySettings {
  requireDeviceSignature: boolean;
  requirePlayIntegrity: boolean;
  offlineLicenseHours: number;
  licenseCheckHours: number;
}

export interface PublicSupportSettings {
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
  show_call_button: boolean;
  show_renew_button: boolean;
  renewal_price_iqd: number | null;
  trial_enabled: boolean;
  trial_days: number;
  license_check_hours: number;
  /** recordings uploaded by the admin: travel prayer played when the phone connects to the car, adhan */
  travel_dua_audio_url: string | null;
  adhan_audio_url: string | null;
  adhan_fajr_audio_url: string | null;
}

/** A website whose RSS headlines are read aloud in the car. */
export interface NewsFeedSource {
  id: string;
  name: string;
  logo_url: string | null;
  rss_url: string;
  is_premium: boolean;
}

export interface InsertCodesParams {
  items: { id: string; hash: string; hint: string }[];
  kind: CodeKind;
  planId: string;
  durationDays: number | null;
  maxDevices: number | null;
  subscriberId: string | null;
  unusedValidDays: number | null;
  keyVersion: number;
  note: string | null;
}

export interface CreateSubscriberParams {
  fullName: string;
  phone: string;
  email: string | null;
  governorate: string | null;
  notes: string | null;
  planId: string | null;
  maxDevices: number | null;
}

/** Raised by admin repository calls; status is the HTTP status to return. */
export class RepoError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }

  /** Maps a PostgreSQL SQLSTATE raised by our admin functions to HTTP. */
  static fromSqlState(sqlState: string | undefined, message: string): RepoError {
    switch (sqlState) {
      case '42501':
        return new RepoError(403, 'forbidden', message);
      case 'P0002':
        return new RepoError(404, 'not_found', message);
      case '22023':
      case '23514':
      case '22P02':
        return new RepoError(400, 'invalid_request', message);
      case '23505':
        return new RepoError(409, 'conflict', message);
      case '55000':
        return new RepoError(409, 'invalid_state', message);
      default:
        return new RepoError(500, 'server_error', message);
    }
  }
}

export interface AdminRepository {
  isActiveAdmin(): Promise<boolean>;
  hasPermission(permission: string): Promise<boolean>;
  insertCodes(p: InsertCodesParams): Promise<{ batch_id: string; ids: string[] }>;
  createSubscriber(p: CreateSubscriberParams): Promise<string>;
  lookupCode(codeHashes: string[]): Promise<Record<string, unknown> | null>;
  markCodesExported(ids: string[]): Promise<number>;
}

/** Quran section settings as the app needs them (reciters only when enabled). */
export interface AppNotification {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  link_url: string | null;
  category: string;
  published_at: string;
}

export type AppNotificationsResult =
  | { ok: true; items: AppNotification[]; server_time: string }
  | { ok: false; error: 'session_revoked' };

/** A Quran Foundation translation or tafsir the admin enabled for the app. */
export interface QuranResource {
  id: string;
  kind: 'translation' | 'tafsir';
  external_id: number;
  name: string;
  author_name: string | null;
  language: string;
  is_default: boolean;
}

export interface QuranAppSettings {
  is_enabled: boolean;
  default_reciter_id: string | null;
  featured_surahs: number[];
  cache_ttl_seconds: number;
  allow_offline_cache: boolean;
  reciters: { id: string; external_id: number | null; name_ar: string; name_en: string; style: string | null }[];
  resources: QuranResource[];
}

/** Everything the app shows on its home screen and in its sections (admin-managed). */
export interface AppContent {
  sections: {
    id: string; key: string; type: string; title_ar: string; title_ku: string | null; title_en: string | null;
    icon: string; color: string | null; image_url: string | null; is_premium: boolean; config: Record<string, unknown>;
    min_app_version: number;
  }[];
  channel_categories: { id: string; slug: string; name_ar: string; name_ku: string | null; name_en: string | null }[];
  channels: {
    id: string; name_ar: string; name_ku: string | null; name_en: string | null; logo_url: string | null; category_id: string | null;
    stream_type: string; stream_url: string; backup_url: string | null; audio_url: string | null; is_premium: boolean;
  }[];
  youtube: {
    id: string; kind: string; youtube_id: string; url: string; title: string; description: string | null;
    thumbnail_url: string | null; category: string | null; is_premium: boolean;
  }[];
  websites: {
    id: string; name: string; description: string | null; url: string; logo_url: string | null; open_mode: string;
    allowed_hosts: string[]; is_premium: boolean;
  }[];
  radio: {
    id: string; name_ar: string; name_ku: string | null; name_en: string | null; logo_url: string | null; category: string | null;
    stream_url: string; backup_url: string | null; is_premium: boolean;
  }[];
  maps: {
    id: string; name: string; category: string; latitude: number; longitude: number; address: string | null;
    phone: string | null; governorate: string | null;
  }[];
  service_contacts: {
    id: string; name_ar: string; name_ku: string | null; name_en: string | null; phone: string; category: string;
    is_emergency: boolean; governorate: string | null;
  }[];
  settings: Record<string, unknown>;
  app_version: {
    version_name: string; version_code: number; min_supported_code: number; is_mandatory: boolean;
    download_url: string | null; release_notes: string | null;
  } | null;
}

export interface LicensingRepository {
  redeemCode(p: RedeemParams): Promise<DbEntitlementResult>;
  getSessionForRefresh(refreshTokenHash: string): Promise<SessionLookup | null>;
  refreshSession(p: RefreshParams): Promise<DbEntitlementResult>;
  sessionEntitlement(sessionId: string, ipHash: string | null): Promise<DbEntitlementResult>;
  logout(sessionId: string): Promise<void>;
  /** In-app notification inbox for this device session's subscriber (replaces push). */
  appNotifications(sessionId: string, limit: number): Promise<AppNotificationsResult>;
  getSecuritySettings(): Promise<SecuritySettings>;
  getSupportSettings(): Promise<PublicSupportSettings>;
  /** Enabled websites with an RSS feed marked for the car's spoken news. */
  getNewsFeeds(): Promise<NewsFeedSource[]>;
  getQuranSettings(): Promise<QuranAppSettings>;
  /** Enabled content for the app (cached briefly by the implementation). */
  getAppContent(): Promise<AppContent>;
  /** Repository bound to an admin's own JWT (RLS + permission checks apply). */
  forAdmin(accessToken: string, userId: string): AdminRepository;
}
