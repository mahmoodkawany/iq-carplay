import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Locale } from '@iq-carplay/shared';
import {
  RepoError,
  type AdminRepository,
  type CreateSubscriberParams,
  type DbEntitlementResult,
  type InsertCodesParams,
  type LicensingRepository,
  type NewsFeedSource,
  type PublicSupportSettings,
  type QuranAppSettings,
  type AppContent,
  type AppNotificationsResult,
  type QuranResource,
  type RedeemParams,
  type RefreshParams,
  type SecuritySettings,
  type SessionLookup,
} from './types';

/**
 * Production repository: Supabase (PostgREST RPC).
 * - service client (secret / service_role key): licensing functions
 * - admin client (publishable key + the admin's JWT): admin functions, RLS applies
 */
export class SupabaseLicensingRepository implements LicensingRepository {
  private readonly service: SupabaseClient;
  private settingsCache: { value: SecuritySettings; at: number } | null = null;

  constructor(
    private readonly url: string,
    secretKey: string,
    private readonly publishableKey: string,
  ) {
    this.service = createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  private async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.service.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data as T;
  }

  redeemCode(p: RedeemParams): Promise<DbEntitlementResult> {
    return this.rpc('redeem_activation_code', {
      p_code_hashes: p.codeHashes,
      p_device_hash: p.deviceHash,
      p_device_info: p.deviceInfo,
      p_public_key: p.publicKey,
      p_refresh_token_hash: p.refreshTokenHash,
      p_refresh_expires_at: p.refreshExpiresAt.toISOString(),
      p_ip_hash: p.ipHash,
      p_session_license_id: p.sessionLicenseId,
      p_integrity: p.integrity,
    });
  }

  getSessionForRefresh(hash: string): Promise<SessionLookup | null> {
    return this.rpc('get_session_for_refresh', { p_refresh_token_hash: hash });
  }

  refreshSession(p: RefreshParams): Promise<DbEntitlementResult> {
    return this.rpc('refresh_device_session', {
      p_refresh_token_hash: p.refreshTokenHash,
      p_new_refresh_token_hash: p.newRefreshTokenHash,
      p_new_refresh_expires_at: p.newRefreshExpiresAt.toISOString(),
      p_device_hash: p.deviceHash,
      p_ip_hash: p.ipHash,
      p_app_version: p.appVersion,
    });
  }

  sessionEntitlement(sessionId: string, ipHash: string | null): Promise<DbEntitlementResult> {
    return this.rpc('session_entitlement', { p_session_id: sessionId, p_ip_hash: ipHash });
  }

  async logout(sessionId: string): Promise<void> {
    await this.rpc('logout_device_session', { p_session_id: sessionId });
  }

  appNotifications(sessionId: string, limit: number): Promise<AppNotificationsResult> {
    return this.rpc<AppNotificationsResult>('app_notifications', { p_session_id: sessionId, p_limit: limit });
  }

  async getSecuritySettings(): Promise<SecuritySettings> {
    if (this.settingsCache && Date.now() - this.settingsCache.at < 60_000) return this.settingsCache.value;
    const [{ data: app, error: e1 }, { data: support, error: e2 }] = await Promise.all([
      this.service
        .from('app_settings')
        .select('key, value')
        .in('key', ['license.require_device_signature', 'license.require_play_integrity']),
      this.service.from('support_settings').select('offline_license_hours, license_check_hours').single(),
    ]);
    if (e1 || e2) throw new Error(`settings: ${(e1 ?? e2)!.message}`);
    const get = (k: string) => app?.find((r) => r.key === k)?.value === true;
    const value: SecuritySettings = {
      requireDeviceSignature: get('license.require_device_signature'),
      requirePlayIntegrity: get('license.require_play_integrity'),
      offlineLicenseHours: support?.offline_license_hours ?? 72,
      licenseCheckHours: support?.license_check_hours ?? 6,
    };
    this.settingsCache = { value, at: Date.now() };
    return value;
  }

  async getSupportSettings(): Promise<PublicSupportSettings> {
    const { data, error } = await this.service
      .from('support_settings')
      .select(
        'support_phone, whatsapp_number, whatsapp_message, support_email, working_hours, website_url, ' +
          'privacy_policy_url, expired_title, expired_body, activation_help_text, show_call_button, ' +
          'show_renew_button, renewal_price_iqd, trial_enabled, trial_days, license_check_hours, ' +
          'travel_dua_audio_url, adhan_audio_url, adhan_fajr_audio_url',
      )
      .single();
    if (error) throw new Error(`support_settings: ${error.message}`);
    return data as unknown as PublicSupportSettings;
  }

  async getNewsFeeds(): Promise<NewsFeedSource[]> {
    const { data, error } = await this.service
      .from('websites')
      .select('id, name, logo_url, rss_url, is_premium')
      .eq('is_enabled', true)
      .eq('news_in_car', true)
      .not('rss_url', 'is', null)
      .order('sort_order', { ascending: true })
      .limit(12);
    if (error) throw new Error(`websites: ${error.message}`);
    return (data ?? []) as unknown as NewsFeedSource[];
  }

  private quranCache: { value: QuranAppSettings; at: number } | null = null;

  /** Forget the cached Quran settings (after the catalogue sync changed them). */
  invalidateQuranCache(): void {
    this.quranCache = null;
  }

  /** Cached for 60 s: admin changes reach the app within a minute. */
  async getQuranSettings(): Promise<QuranAppSettings> {
    if (this.quranCache && Date.now() - this.quranCache.at < 60_000) return this.quranCache.value;
    const [settings, reciters, resources] = await Promise.all([
      this.service
        .from('quran_settings')
        .select('is_enabled, default_reciter_id, featured_surahs, cache_ttl_seconds, allow_offline_cache')
        .maybeSingle(),
      this.service
        .from('quran_reciters')
        .select('id, external_id, name_ar, name_en, style')
        .eq('is_enabled', true)
        .order('sort_order')
        .order('name_ar'),
      this.service
        .from('quran_resources')
        .select('id, kind, external_id, name, author_name, language, is_default')
        .eq('is_enabled', true)
        .order('sort_order')
        .order('name'),
    ]);
    if (resources.error) throw new Error(`quran_resources: ${resources.error.message}`);
    if (settings.error) throw new Error(`quran_settings: ${settings.error.message}`);
    if (reciters.error) throw new Error(`quran_reciters: ${reciters.error.message}`);
    const q = settings.data;
    const value: QuranAppSettings = {
      is_enabled: q?.is_enabled ?? false,
      default_reciter_id: q?.default_reciter_id ?? null,
      featured_surahs: (q?.featured_surahs as number[] | null) ?? [],
      cache_ttl_seconds: q?.cache_ttl_seconds ?? 86400,
      allow_offline_cache: q?.allow_offline_cache ?? false,
      reciters: (reciters.data ?? []) as QuranAppSettings['reciters'],
      resources: (resources.data ?? []) as QuranResource[],
    };
    this.quranCache = { value, at: Date.now() };
    return value;
  }

  private contentCache: { value: AppContent; at: number } | null = null;

  /** Enabled content, cached 60 s: admin changes reach the app within a minute. */
  async getAppContent(): Promise<AppContent> {
    if (this.contentCache && Date.now() - this.contentCache.at < 60_000) return this.contentCache.value;
    const s = this.service;
    const ordered = (table: string, cols: string) => s.from(table).select(cols).eq('is_enabled', true).order('sort_order');
    const [sections, cats, channels, youtube, websites, radio, maps, contacts, settings, versions] = await Promise.all([
      ordered('app_sections', 'id, key, type, title_ar, title_ku, title_en, icon, color, image_url, is_premium, config, min_app_version'),
      ordered('channel_categories', 'id, slug, name_ar, name_ku, name_en'),
      ordered('tv_channels', 'id, name_ar, name_ku, name_en, logo_url, category_id, stream_type, stream_url, backup_url, audio_url, is_premium'),
      ordered('youtube_links', 'id, kind, youtube_id, url, title, description, thumbnail_url, category, is_premium'),
      ordered('websites', 'id, name, description, url, logo_url, open_mode, allowed_hosts, is_premium'),
      ordered('radio_stations', 'id, name_ar, name_ku, name_en, logo_url, category, stream_url, backup_url, is_premium'),
      ordered('map_locations', 'id, name, category, latitude, longitude, address, phone, governorate'),
      ordered('service_contacts', 'id, name_ar, name_ku, name_en, phone, category, is_emergency, governorate'),
      s.from('app_settings').select('key, value').eq('is_public', true),
      s.from('app_versions').select('version_name, version_code, min_supported_code, is_mandatory, download_url, release_notes')
        .eq('is_active', true).eq('platform', 'android').order('version_code', { ascending: false }).limit(1),
    ]);
    for (const r of [sections, cats, channels, youtube, websites, radio, maps, contacts, settings, versions]) {
      if (r.error) throw new Error(`content: ${r.error.message}`);
    }
    const value: AppContent = {
      sections: (sections.data ?? []) as unknown as AppContent['sections'],
      channel_categories: (cats.data ?? []) as unknown as AppContent['channel_categories'],
      channels: (channels.data ?? []) as unknown as AppContent['channels'],
      youtube: (youtube.data ?? []) as unknown as AppContent['youtube'],
      websites: (websites.data ?? []) as unknown as AppContent['websites'],
      radio: (radio.data ?? []) as unknown as AppContent['radio'],
      maps: (maps.data ?? []) as unknown as AppContent['maps'],
      service_contacts: (contacts.data ?? []) as unknown as AppContent['service_contacts'],
      settings: Object.fromEntries(((settings.data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value])),
      app_version: ((versions.data ?? [])[0] as AppContent['app_version']) ?? null,
    };
    this.contentCache = { value, at: Date.now() };
    return value;
  }

  forAdmin(accessToken: string): AdminRepository {
    const client = createClient(this.url, this.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    return new SupabaseAdminRepository(client);
  }
}

class SupabaseAdminRepository implements AdminRepository {
  constructor(private readonly db: SupabaseClient) {}

  private async rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.db.rpc(fn, args);
    if (error) throw RepoError.fromSqlState(error.code, error.message);
    return data as T;
  }

  async isActiveAdmin(): Promise<boolean> {
    return (await this.rpc<string | null>('current_admin_id')) !== null;
  }

  hasPermission(permission: string): Promise<boolean> {
    return this.rpc('has_permission', { p_permission: permission });
  }

  insertCodes(p: InsertCodesParams) {
    return this.rpc<{ batch_id: string; ids: string[] }>('admin_insert_activation_codes', {
      p_items: p.items,
      p_kind: p.kind,
      p_plan_id: p.planId,
      p_duration_days: p.durationDays,
      p_max_devices: p.maxDevices,
      p_subscriber_id: p.subscriberId,
      p_unused_valid_days: p.unusedValidDays,
      p_key_version: p.keyVersion,
      p_note: p.note,
    });
  }

  createSubscriber(p: CreateSubscriberParams) {
    return this.rpc<string>('admin_create_subscriber', {
      p_full_name: p.fullName,
      p_phone: p.phone,
      p_email: p.email,
      p_governorate: p.governorate,
      p_notes: p.notes,
      p_plan_id: p.planId,
      p_max_devices: p.maxDevices,
    });
  }

  lookupCode(codeHashes: string[]) {
    return this.rpc<Record<string, unknown> | null>('admin_lookup_code', { p_code_hashes: codeHashes });
  }

  markCodesExported(ids: string[]) {
    return this.rpc<number>('admin_mark_codes_exported', { p_code_ids: ids });
  }
}
