import type pg from 'pg';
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
  type RedeemParams,
  type RefreshParams,
  type SecuritySettings,
  type SessionLookup,
} from '../../src/repo/types';

/**
 * Test repository that reproduces what PostgREST does for each call:
 *   service calls   -> SET LOCAL ROLE service_role
 *   admin calls     -> SET LOCAL ROLE authenticated + request.jwt.claims
 * so grants, RLS and permission checks are exercised exactly as in Supabase.
 */
async function inRole<T>(
  pool: pg.Pool,
  role: 'service_role' | 'authenticated' | 'anon',
  claims: Record<string, unknown> | null,
  sql: string,
  params: unknown[],
): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${role}`);
    if (claims) await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    const r = await c.query(sql, params);
    await c.query('commit');
    return r.rows[0]?.result as T;
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
}

export class PgLicensingRepository implements LicensingRepository {
  constructor(private readonly pool: pg.Pool) {}

  private service<T>(sql: string, params: unknown[] = []): Promise<T> {
    return inRole<T>(this.pool, 'service_role', null, sql, params);
  }

  redeemCode(p: RedeemParams): Promise<DbEntitlementResult> {
    return this.service(
      `select public.redeem_activation_code($1, $2, $3, $4, $5, $6, $7, $8, $9) as result`,
      [
        p.codeHashes,
        p.deviceHash,
        JSON.stringify(p.deviceInfo),
        p.publicKey,
        p.refreshTokenHash,
        p.refreshExpiresAt,
        p.ipHash,
        p.sessionLicenseId,
        p.integrity ? JSON.stringify(p.integrity) : null,
      ],
    );
  }

  getSessionForRefresh(hash: string): Promise<SessionLookup | null> {
    return this.service(`select public.get_session_for_refresh($1) as result`, [hash]);
  }

  refreshSession(p: RefreshParams): Promise<DbEntitlementResult> {
    return this.service(`select public.refresh_device_session($1, $2, $3, $4, $5, $6) as result`, [
      p.refreshTokenHash,
      p.newRefreshTokenHash,
      p.newRefreshExpiresAt,
      p.deviceHash,
      p.ipHash,
      p.appVersion,
    ]);
  }

  sessionEntitlement(sessionId: string, ipHash: string | null): Promise<DbEntitlementResult> {
    return this.service(`select public.session_entitlement($1, $2) as result`, [sessionId, ipHash]);
  }

  async logout(sessionId: string): Promise<void> {
    await this.service(`select public.logout_device_session($1) as result`, [sessionId]);
  }

  appNotifications(sessionId: string, limit: number): Promise<AppNotificationsResult> {
    return this.service(`select public.app_notifications($1, $2) as result`, [sessionId, limit]);
  }

  getSecuritySettings(): Promise<SecuritySettings> {
    return this.service(
      `select jsonb_build_object(
         'requireDeviceSignature', coalesce((select (value #>> '{}')::boolean from public.app_settings where key = 'license.require_device_signature'), false),
         'requirePlayIntegrity',   coalesce((select (value #>> '{}')::boolean from public.app_settings where key = 'license.require_play_integrity'), false),
         'offlineLicenseHours',    (select offline_license_hours from public.support_settings),
         'licenseCheckHours',      (select license_check_hours from public.support_settings)
       ) as result`,
    );
  }

  getSupportSettings(): Promise<PublicSupportSettings> {
    return this.service(
      `select to_jsonb(s) - 'id' - 'updated_by' - 'updated_at' - 'grace_days' - 'offline_license_hours' as result
         from public.support_settings s`,
    );
  }

  getNewsFeeds(): Promise<NewsFeedSource[]> {
    return this.service(
      `select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'logo_url', w.logo_url,
                'rss_url', w.rss_url, 'is_premium', w.is_premium) order by w.sort_order), '[]'::jsonb) as result
         from public.websites w
        where w.is_enabled and w.news_in_car and w.rss_url is not null`,
    );
  }

  getQuranSettings(): Promise<QuranAppSettings> {
    return this.service(
      `select jsonb_build_object(
         'is_enabled', coalesce(q.is_enabled, false),
         'default_reciter_id', q.default_reciter_id,
         'featured_surahs', coalesce(to_jsonb(q.featured_surahs), '[]'::jsonb),
         'cache_ttl_seconds', coalesce(q.cache_ttl_seconds, 86400),
         'allow_offline_cache', coalesce(q.allow_offline_cache, false),
         'reciters', coalesce((
           select jsonb_agg(jsonb_build_object('id', r.id, 'external_id', r.external_id, 'name_ar', r.name_ar,
                                               'name_en', r.name_en, 'style', r.style) order by r.sort_order, r.name_ar)
             from public.quran_reciters r where r.is_enabled), '[]'::jsonb),
         'resources', coalesce((
           select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'external_id', x.external_id, 'name', x.name,
                                               'author_name', x.author_name, 'language', x.language, 'is_default', x.is_default)
                            order by x.sort_order, x.name)
             from public.quran_resources x where x.is_enabled), '[]'::jsonb)
       ) as result
  from (select 1) one left join public.quran_settings q on true`,
    );
  }

  async getAppContent(): Promise<AppContent> {
    const rows = async (sql: string) => (await this.pool.query(sql)).rows;
    const ordered = (table: string, cols: string) => rows(`select ${cols} from public.${table} where is_enabled order by sort_order`);
    const [sections, cats, channels, youtube, websites, radio, maps, contacts, settings, versions] = await Promise.all([
      ordered('app_sections', 'id, key, type, title_ar, title_ku, title_en, icon, color, image_url, is_premium, config, min_app_version'),
      ordered('channel_categories', 'id, slug, name_ar, name_ku, name_en'),
      ordered('tv_channels', 'id, name_ar, name_ku, name_en, logo_url, category_id, stream_type, stream_url, backup_url, audio_url, is_premium'),
      ordered('youtube_links', 'id, kind, youtube_id, url, title, description, thumbnail_url, category, is_premium'),
      ordered('websites', 'id, name, description, url, logo_url, open_mode, allowed_hosts, is_premium'),
      ordered('radio_stations', 'id, name_ar, name_ku, name_en, logo_url, category, stream_url, backup_url, is_premium'),
      ordered('map_locations', 'id, name, category, latitude, longitude, address, phone, governorate'),
      ordered('service_contacts', 'id, name_ar, name_ku, name_en, phone, category, is_emergency, governorate'),
      rows(`select key, value from public.app_settings where is_public`),
      rows(`select version_name, version_code, min_supported_code, is_mandatory, download_url, release_notes
              from public.app_versions where is_active and platform = 'android' order by version_code desc limit 1`),
    ]);
    return {
      sections, channel_categories: cats, channels, youtube, websites, radio, maps, service_contacts: contacts,
      settings: Object.fromEntries(settings.map((r: { key: string; value: unknown }) => [r.key, r.value])),
      app_version: versions[0] ?? null,
    } as AppContent;
  }

  forAdmin(_token: string, userId: string): AdminRepository {
    return new PgAdminRepository(this.pool, userId);
  }
}

export class PgAdminRepository implements AdminRepository {
  constructor(
    private readonly pool: pg.Pool,
    private readonly userId: string,
  ) {}

  private async call<T>(sql: string, params: unknown[] = []): Promise<T> {
    try {
      return await inRole<T>(this.pool, 'authenticated', { sub: this.userId, role: 'authenticated' }, sql, params);
    } catch (e) {
      const err = e as { code?: string; message: string };
      throw RepoError.fromSqlState(err.code, err.message);
    }
  }

  /** Raw query as this admin (to test RLS directly). */
  query<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
    return this.call<T>(sql, params);
  }

  async isActiveAdmin() {
    return (await this.call<string | null>(`select public.current_admin_id() as result`)) !== null;
  }

  hasPermission(permission: string) {
    return this.call<boolean>(`select public.has_permission($1) as result`, [permission]);
  }

  insertCodes(p: InsertCodesParams) {
    return this.call<{ batch_id: string; ids: string[] }>(
      `select public.admin_insert_activation_codes($1, $2, $3, $4, $5, $6, $7, $8, $9) as result`,
      [JSON.stringify(p.items), p.kind, p.planId, p.durationDays, p.maxDevices, p.subscriberId,
       p.unusedValidDays, p.keyVersion, p.note],
    );
  }

  createSubscriber(p: CreateSubscriberParams) {
    return this.call<string>(`select public.admin_create_subscriber($1, $2, $3, $4, $5, $6, $7) as result`, [
      p.fullName, p.phone, p.email, p.governorate, p.notes, p.planId, p.maxDevices,
    ]);
  }

  lookupCode(codeHashes: string[]) {
    return this.call<Record<string, unknown> | null>(`select public.admin_lookup_code($1) as result`, [codeHashes]);
  }

  markCodesExported(ids: string[]) {
    return this.call<number>(`select public.admin_mark_codes_exported($1) as result`, [ids]);
  }
}

export { inRole };
