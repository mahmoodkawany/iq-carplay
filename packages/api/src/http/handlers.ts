import { weatherSpeech, type WeatherService } from '../weather';
import type { NewsFeeds } from '../news';
import { z } from 'zod';
import {
  activationSigningMessage,
  buildSupportMessage,
  isValidActivationCode,
  normalizeActivationCode,
  normalizePhone,
  refreshSigningMessage,
  whatsappLink,
  type Locale,
  type TokenBundle,
  languageLabel, iraqCity,
} from '@iq-carplay/shared';
import type { ApiConfig } from '../config';
import { generateCodeBatch, hashCodeAllVersions, currentPepper } from '../crypto/codes';
import { verifyDeviceSignature } from '../crypto/device-signature';
import { hmacSha256Hex, sha256Hex } from '../crypto/encoding';
import {
  generateRefreshToken,
  hashRefreshToken,
  issueAccessToken,
  issueOfflineLicense,
  verifyAccessToken,
  type AccessClaims,
} from '../crypto/tokens';
import type { IntegrityVerdict } from '../integrity/play-integrity';
import { QuranClient, QuranError, TtlCache, type QuranChapterAudio, type QuranChapter, type QuranResourceText, type QuranVerse } from '../quran/client';
import type { QuranProvider } from '../quran/provider';
import type { QuranCatalogSyncer } from '../quran/sync';
import { htmlToText, matchScore, normalizeSearch, parseVerseKey } from '../quran/text';
import {
  RepoError,
  type AdminRepository,
  type DbEntitlement,
  type LicensingRepository,
  type SecuritySettings,
} from '../repo/types';
import { apiError, bearerToken, clientIp, json, localeOf, publicEntitlement, readJson } from './respond';

export interface AdminIdentity {
  userId: string;
  accessToken: string;
}

export interface ApiDeps {
  config: ApiConfig;
  repo: LicensingRepository;
  /** Validates an admin's Supabase JWT (Authorization: Bearer ...). */
  authenticateAdmin: (req: Request) => Promise<AdminIdentity | null>;
  /** Play Integrity verifier; omitted when not configured. */
  verifyIntegrity?: (token: string, requestHash: string) => Promise<IntegrityVerdict>;
  /** Quran Foundation client or provider (env or admin-panel credentials); null when not configured. */
  quran?: QuranClient | QuranProvider | null;
  /** Keeps reciters/translations/tafsirs in step with Quran Foundation; omitted in tests. */
  quranCatalog?: QuranCatalogSyncer | null;
  /** RSS headlines for the car's spoken news; omitted → no news. */
  news?: NewsFeeds | null;
  /** Today's weather for the car's spoken briefing; omitted → unavailable. */
  weather?: WeatherService | null;
  now?: () => Date;
  log?: (level: 'info' | 'warn' | 'error', event: string, data?: Record<string, unknown>) => void;
}

// ---------------------------------------------------------------------------
// Request schemas
// ---------------------------------------------------------------------------
const hex64 = z.string().regex(/^[0-9a-f]{64}$/);
const base64ish = z.string().regex(/^[A-Za-z0-9+/=_-]+$/);

const deviceSchema = z.object({
  id_hash: hex64,
  platform: z.enum(['android', 'android_automotive']).optional(),
  manufacturer: z.string().max(80).optional(),
  model: z.string().max(80).optional(),
  os_version: z.string().max(40).optional(),
  app_version: z.string().max(40).optional(),
});

const activateSchema = z.object({
  code: z.string().min(1).max(40),
  device: deviceSchema,
  public_key: base64ish.min(60).max(400).optional(),
  // not .int(): app versions up to 1.1.0 can send a fraction (server-offset averaging); the
  // signature covers the exact number sent, so it is verified as is
  timestamp: z.number().positive().finite().optional(),
  signature: base64ish.min(60).max(200).optional(),
  integrity_token: z.string().min(10).max(10000).optional(),
});
type ActivateBody = z.infer<typeof activateSchema>;

const refreshSchema = z.object({
  refresh_token: z.string().regex(/^[A-Za-z0-9_-]{40,64}$/),
  device: z.object({ id_hash: hex64, app_version: z.string().max(40).optional() }),
  // not .int(): app versions up to 1.1.0 can send a fraction (server-offset averaging); the
  // signature covers the exact number sent, so it is verified as is
  timestamp: z.number().positive().finite().optional(),
  signature: base64ish.min(60).max(200).optional(),
});

const optionalInt = (min: number, max: number) => z.number().int().min(min).max(max).nullish();

const generateCodesSchema = z.object({
  count: z.number().int().min(1).max(100),
  kind: z.enum(['trial', 'paid', 'renewal']),
  plan_id: z.uuid(),
  duration_days: optionalInt(0, 3660),
  max_devices: optionalInt(1, 10),
  subscriber_id: z.uuid().nullish(),
  unused_valid_days: optionalInt(1, 3650),
  note: z.string().max(500).nullish(),
  format: z.enum(['json', 'csv']).default('json'),
});

const createSubscriberSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  phone: z.string().min(7).max(20),
  email: z.email().max(200).nullish(),
  governorate: z.string().max(60).nullish(),
  notes: z.string().max(2000).nullish(),
  plan_id: z.uuid(),
  max_devices: optionalInt(1, 10),
  generate_code: z.boolean().default(true),
  code_kind: z.enum(['trial', 'paid']).default('paid'),
  duration_days: optionalInt(0, 3660),
  unused_valid_days: optionalInt(1, 3650),
});

const lookupSchema = z.object({ code: z.string().min(1).max(40) });

// ---------------------------------------------------------------------------

export function createApi(deps: ApiDeps) {
  const { config: cfg, repo } = deps;
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((level, event, data) => console[level](`[iqc-api] ${event}`, data ?? ''));

  const deviceHashOf = (idHash: string) => hmacSha256Hex(cfg.devicePepper, `device:${idHash}`);
  const ipHashOf = async (req: Request) => {
    const ip = clientIp(req, cfg.trustedIpHeader);
    return ip ? hmacSha256Hex(cfg.ipPepper, `ip:${ip}`) : null;
  };

  async function guard(locale: Locale, fn: () => Promise<Response>): Promise<Response> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof QuranError) {
        // upstream details stay in the log; the app gets a stable, localized error
        log('warn', 'quran_upstream', { code: err.code, status: err.status });
        if (err.code === 'bad_request') return apiError('invalid_request', locale);
        if (err.code === 'not_found') return apiError('not_found', locale);
        return apiError('service_unavailable', locale);
      }
      if (err instanceof RepoError) {
        if (err.status >= 500) log('error', 'repository_error', { message: err.message });
        return apiError(err.code, locale, err.status >= 500 ? {} : { message: err.message });
      }
      log('error', 'unhandled', { message: (err as Error).message });
      return apiError('server_error', locale);
    }
  }

  async function accessClaims(req: Request): Promise<AccessClaims | null> {
    const token = bearerToken(req);
    return token ? verifyAccessToken(cfg, token, now()) : null;
  }

  async function issueBundle(
    ent: DbEntitlement & { session_id: string },
    deviceIdHash: string,
    refreshToken: string,
    refreshExpiresAt: Date,
    settings: SecuritySettings,
  ): Promise<TokenBundle> {
    const t = now();
    const access = await issueAccessToken(
      cfg,
      { sub: ent.license_uuid, sid: ent.session_id, lic: ent.license_id, dih: deviceIdHash },
      t,
    );
    const offline = await issueOfflineLicense(cfg, ent, ent.session_id, deviceIdHash, settings.offlineLicenseHours, t);
    return {
      access_token: access.token,
      access_expires_at: access.expiresAt,
      refresh_token: refreshToken,
      refresh_expires_at: refreshExpiresAt.toISOString(),
      offline_license: offline,
    };
  }

  /** Keystore signature + optional Play Integrity for activate / renew. */
  async function checkActivationProof(
    purpose: 'activate' | 'renew',
    body: ActivateBody,
    settings: SecuritySettings,
  ): Promise<{ error?: string; integrity: Record<string, unknown> | null }> {
    const message = activationSigningMessage(purpose, body.timestamp ?? 0, body.device.id_hash, body.public_key ?? '');

    if (body.public_key) {
      if (!body.signature || body.timestamp === undefined) return { error: 'signature_required', integrity: null };
      if (cfg.signatureMaxSkewSeconds > 0 && Math.abs(now().getTime() - body.timestamp) > cfg.signatureMaxSkewSeconds * 1000) {
        return { error: 'invalid_signature', integrity: null };
      }
      if (!(await verifyDeviceSignature(body.public_key, message, body.signature))) {
        return { error: 'invalid_signature', integrity: null };
      }
    } else if (settings.requireDeviceSignature) {
      return { error: 'signature_required', integrity: null };
    }

    let integrity: Record<string, unknown> | null = null;
    if (body.integrity_token && deps.verifyIntegrity) {
      const verdict = await deps.verifyIntegrity(body.integrity_token, await sha256Hex(message));
      integrity = { ok: verdict.ok, reason: verdict.reason ?? null, ...verdict.summary, checked_at: now().toISOString() };
      if (!verdict.ok && settings.requirePlayIntegrity) return { error: 'integrity_failed', integrity };
    } else if (settings.requirePlayIntegrity) {
      if (!deps.verifyIntegrity) log('warn', 'play_integrity_required_but_not_configured');
      return { error: 'integrity_failed', integrity: null };
    }
    return { integrity };
  }

  async function redeemFlow(
    req: Request,
    locale: Locale,
    body: ActivateBody,
    purpose: 'activate' | 'renew',
    sessionLicenseId: string | null,
  ): Promise<Response> {
    const normalized = normalizeActivationCode(body.code);
    if (!isValidActivationCode(normalized)) return apiError('invalid_code_format', locale);

    const settings = await repo.getSecuritySettings();
    const proof = await checkActivationProof(purpose, body, settings);
    if (proof.error) return apiError(proof.error, locale);

    const [codeHashes, deviceHash, ipHash] = await Promise.all([
      hashCodeAllVersions(normalized, cfg.codePeppers),
      deviceHashOf(body.device.id_hash),
      ipHashOf(req),
    ]);
    const refreshToken = generateRefreshToken();
    const refreshExpiresAt = new Date(now().getTime() + cfg.refreshTtlDays * 86_400_000);

    const result = await repo.redeemCode({
      codeHashes,
      deviceHash,
      deviceInfo: {
        platform: body.device.platform,
        manufacturer: body.device.manufacturer,
        model: body.device.model,
        os_version: body.device.os_version,
        app_version: body.device.app_version,
      },
      publicKey: body.public_key ?? null,
      refreshTokenHash: await hashRefreshToken(cfg, refreshToken),
      refreshExpiresAt,
      ipHash,
      sessionLicenseId,
      integrity: proof.integrity,
    });

    if (!result.ok) {
      return apiError(result.error, locale, {
        retry_after_seconds: result.retry_after_seconds,
        license_id: result.license_id,
        max_devices: result.max_devices,
      });
    }

    const bundle = await issueBundle(result, body.device.id_hash, refreshToken, refreshExpiresAt, settings);
    return json({ ok: true, event: result.event, entitlement: publicEntitlement(result), ...bundle });
  }

  async function withAdmin(
    req: Request,
    locale: Locale,
    fn: (admin: AdminRepository, identity: AdminIdentity) => Promise<Response>,
  ): Promise<Response> {
    return guard(locale, async () => {
      const identity = await deps.authenticateAdmin(req);
      if (!identity) return apiError('unauthorized', locale);
      const admin = repo.forAdmin(identity.accessToken, identity.userId);
      if (!(await admin.isActiveAdmin())) return apiError('forbidden', locale);
      return fn(admin, identity);
    });
  }

  // ---- Quran (text + audio via Quran Foundation, never stored or edited here) ----
  const quranChapters = new TtlCache<QuranChapter[]>(8);
  const quranText = new TtlCache<QuranVerse[]>(120);
  const quranTranslation = new TtlCache<QuranResourceText[]>(240);
  const quranTafsir = new TtlCache<string>(1000);
  const quranAudioCache = new TtlCache<QuranChapterAudio>(2000);
  const quranReciterAudioCache = new TtlCache<QuranChapterAudio[]>(100);

  async function quranClientNow(): Promise<QuranClient | null> {
    const q = deps.quran;
    if (!q) return null;
    if (q instanceof QuranClient) return q;
    try {
      return await q.get();
    } catch (e) {
      log('error', 'quran_config_error', { message: e instanceof Error ? e.message : 'unknown' });
      return null;
    }
  }

  type QuranSettings = Awaited<ReturnType<LicensingRepository['getQuranSettings']>>;

  /** 114 surahs with Arabic, English and (when Quran Foundation has it) Kurdish names. */
  async function chapterList(q: QuranClient, settings: QuranSettings) {
    const ttl = Math.max(settings.cache_ttl_seconds, 3600);
    const load = async (lang: string) => {
      const key = `${q.env}:chapters:${lang}`;
      let list = quranChapters.get(key);
      if (!list) {
        list = await q.chapters(lang);
        quranChapters.set(key, list, ttl);
      }
      return list;
    };
    const [ar, ku] = await Promise.all([load('ar'), load('ku').catch(() => [] as QuranChapter[])]);
    const kurdish = new Map(
      ku.filter((c) => c.translated_name?.language_name === 'kurdish').map((c) => [c.id, c.translated_name!.name]),
    );
    return ar.map((c) => ({
      number: c.id,
      name_ar: c.name_arabic,
      name_en: c.name_simple,
      name_ku: kurdish.get(c.id) ?? null,
      verses: c.verses_count,
      place: c.revelation_place,
    }));
  }

  function playableReciters(settings: QuranSettings) {
    return settings.reciters
      .filter((r) => r.external_id !== null)
      .map((r) => ({ id: r.id, name_ar: r.name_ar, name_en: r.name_en, style: r.style }));
  }

  function pickResource(settings: QuranSettings, kind: 'translation' | 'tafsir', wanted: string | null) {
    const list = settings.resources.filter((r) => r.kind === kind);
    if (!wanted) return null;
    if (wanted === 'default') return list.find((r) => r.is_default) ?? list[0] ?? null;
    return list.find((r) => r.id === wanted) ?? null;
  }

  /** Licence holders only, and only while the Quran section is enabled and configured. */
  async function withQuran(
    req: Request,
    locale: Locale,
    fn: (q: QuranClient, settings: QuranSettings) => Promise<Response>,
  ): Promise<Response> {
    return guard(locale, async () => {
      const claims = await accessClaims(req);
      if (!claims) return apiError('unauthorized', locale);
      let settings = await repo.getQuranSettings();
      if (!settings.is_enabled) return apiError('service_unavailable', locale);
      const q = await quranClientNow();
      if (!q) return apiError('service_unavailable', locale);
      if (deps.quranCatalog) {
        try {
          if (await deps.quranCatalog.ensureFresh(q)) settings = await repo.getQuranSettings();
        } catch (e) {
          log('error', 'quran_sync_failed', { message: e instanceof Error ? e.message : 'unknown' });
        }
      }
      return fn(q, settings);
    });
  }

  const clientCache = (ttl: number) => ({ 'cache-control': ttl > 0 ? `private, max-age=${Math.min(ttl, 86400)}` : 'no-store' });

  async function newCodeItems(count: number) {
    const batch = await generateCodeBatch(count, cfg.codePeppers);
    return batch.map((c) => ({ ...c, id: globalThis.crypto.randomUUID() }));
  }

  return {
    /** GET /api/v1/health */
    async health(): Promise<Response> {
      return json({ ok: true, time: now().toISOString() });
    },

    /** POST /api/v1/activate */
    async activate(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return guard(locale, async () => {
        const parsed = activateSchema.safeParse(await readJson(req));
        if (!parsed.success) return apiError('invalid_request', locale);
        return redeemFlow(req, locale, parsed.data, 'activate', null);
      });
    },

    /** POST /api/v1/license/renew  (Bearer access token) */
    async renew(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return guard(locale, async () => {
        const claims = await accessClaims(req);
        if (!claims) return apiError('unauthorized', locale);
        const parsed = activateSchema.safeParse(await readJson(req));
        if (!parsed.success) return apiError('invalid_request', locale);
        if (parsed.data.device.id_hash !== claims.dih) return apiError('unauthorized', locale);
        return redeemFlow(req, locale, parsed.data, 'renew', claims.sub);
      });
    },

    /** POST /api/v1/auth/refresh */
    async refresh(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return guard(locale, async () => {
        const parsed = refreshSchema.safeParse(await readJson(req));
        if (!parsed.success) return apiError('invalid_request', locale);
        const body = parsed.data;

        const [refreshHash, deviceHash, ipHash, settings] = await Promise.all([
          hashRefreshToken(cfg, body.refresh_token),
          deviceHashOf(body.device.id_hash),
          ipHashOf(req),
          repo.getSecuritySettings(),
        ]);

        const session = await repo.getSessionForRefresh(refreshHash);
        if (!session) return apiError('invalid_refresh_token', locale);

        if (session.public_key) {
          if (!body.signature || body.timestamp === undefined) return apiError('signature_required', locale);
          const message = refreshSigningMessage(body.timestamp, body.device.id_hash, await sha256Hex(body.refresh_token));
          if (!(await verifyDeviceSignature(session.public_key, message, body.signature))) {
            return apiError('invalid_signature', locale);
          }
        } else if (settings.requireDeviceSignature) {
          return apiError('signature_required', locale);
        }

        const newRefresh = generateRefreshToken();
        const newRefreshExpiresAt = new Date(now().getTime() + cfg.refreshTtlDays * 86_400_000);
        const result = await repo.refreshSession({
          refreshTokenHash: refreshHash,
          newRefreshTokenHash: await hashRefreshToken(cfg, newRefresh),
          newRefreshExpiresAt,
          deviceHash,
          ipHash,
          appVersion: body.device.app_version ?? null,
        });
        if (!result.ok) return apiError(result.error, locale);

        const bundle = await issueBundle(result, body.device.id_hash, newRefresh, newRefreshExpiresAt, settings);
        return json({ ok: true, entitlement: publicEntitlement(result), ...bundle });
      });
    },

    /** GET /api/v1/license  (Bearer) — live status + fresh offline licence */
    async license(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return guard(locale, async () => {
        const claims = await accessClaims(req);
        if (!claims) return apiError('unauthorized', locale);
        const [result, settings] = await Promise.all([
          repo.sessionEntitlement(claims.sid, await ipHashOf(req)),
          repo.getSecuritySettings(),
        ]);
        if (!result.ok) return apiError(result.error, locale);
        const offline = await issueOfflineLicense(cfg, result, claims.sid, claims.dih, settings.offlineLicenseHours, now());
        return json({
          ok: true,
          entitlement: publicEntitlement(result),
          offline_license: offline,
          check_interval_hours: settings.licenseCheckHours,
        });
      });
    },

    /** POST /api/v1/auth/logout  (Bearer) */
    async logout(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return guard(locale, async () => {
        const claims = await accessClaims(req);
        if (!claims) return apiError('unauthorized', locale);
        await repo.logout(claims.sid);
        return json({ ok: true });
      });
    },

    /** GET /api/v1/notifications (Bearer) — in-app inbox; the app polls it (no push provider) */
    async notifications(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return guard(locale, async () => {
        const claims = await accessClaims(req);
        if (!claims) return apiError('unauthorized', locale);
        const limit = Math.min(Math.max(Number(new URL(req.url).searchParams.get('limit')) || 30, 1), 100);
        const r = await repo.appNotifications(claims.sid, limit);
        if (!r.ok) return apiError('session_revoked', locale);
        return json({ ok: true, items: r.items, server_time: r.server_time });
      });
    },

    /** GET /api/v1/support — public; with a valid Bearer the WhatsApp text includes licence info */
    async support(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return guard(locale, async () => {
        const s = await repo.getSupportSettings();
        let vars = {};
        const claims = await accessClaims(req);
        if (claims) {
          const ent = await repo.sessionEntitlement(claims.sid, null);
          if (ent.ok) {
            vars = {
              license_id: ent.license_id,
              subscriber_ref: ent.subscriber_ref,
              subscriber_name: ent.subscriber_name,
              subscriber_phone: ent.subscriber_phone,
            };
          }
        }
        const message = buildSupportMessage(s.whatsapp_message, vars);
        return json({
          ok: true,
          support: s,
          whatsapp_text: message,
          whatsapp_link: s.whatsapp_number ? whatsappLink(s.whatsapp_number, message) : null,
        });
      });
    },

    // -----------------------------------------------------------------------
    // Admin endpoints (Supabase admin JWT). Plaintext codes are returned ONCE.
    // -----------------------------------------------------------------------

    /** POST /api/v1/admin/codes */
    async adminGenerateCodes(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return withAdmin(req, locale, async (admin) => {
        const parsed = generateCodesSchema.safeParse(await readJson(req));
        if (!parsed.success) return apiError('invalid_request', locale);
        const b = parsed.data;

        if (b.format === 'csv' && !(await admin.hasPermission('codes.export'))) {
          return apiError('forbidden', locale);
        }

        let items = await newCodeItems(b.count);
        let res: { batch_id: string; ids: string[] } | undefined;
        for (let attempt = 1; !res; attempt++) {
          try {
            res = await admin.insertCodes({
              items: items.map((c) => ({ id: c.id, hash: c.hash, hint: c.hint })),
              kind: b.kind,
              planId: b.plan_id,
              durationDays: b.duration_days ?? null,
              maxDevices: b.max_devices ?? null,
              subscriberId: b.subscriber_id ?? null,
              unusedValidDays: b.unused_valid_days ?? null,
              keyVersion: currentPepper(cfg.codePeppers).version,
              note: b.note ?? null,
            });
          } catch (err) {
            // 2^60 code space: a collision is practically impossible, but retry anyway
            if (err instanceof RepoError && err.code === 'conflict' && attempt < 3) {
              items = await newCodeItems(b.count);
              continue;
            }
            throw err;
          }
        }

        if (b.format === 'csv') {
          await admin.markCodesExported(res.ids);
          const rows = items.map((c) => `${c.display},${c.hint},${b.kind},${b.plan_id},${res.batch_id}`);
          const csv = '\uFEFF' + ['code,hint,kind,plan_id,batch_id', ...rows].join('\r\n') + '\r\n';
          return new Response(csv, {
            status: 200,
            headers: {
              'content-type': 'text/csv; charset=utf-8',
              'content-disposition': `attachment; filename="iq-carplay-codes-${res.batch_id.slice(0, 8)}.csv"`,
              'cache-control': 'no-store',
            },
          });
        }

        return json({
          ok: true,
          batch_id: res.batch_id,
          codes: items.map((c) => ({ id: c.id, code: c.display, hint: c.hint })),
          notice: 'الأكواد تظهر مرة واحدة فقط ولا تُحفظ كنص واضح. انسخها الآن.',
        });
      });
    },

    /** POST /api/v1/admin/subscribers — create subscriber (+ pending subscription + code) */
    async adminCreateSubscriber(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return withAdmin(req, locale, async (admin) => {
        const parsed = createSubscriberSchema.safeParse(await readJson(req));
        if (!parsed.success) return apiError('invalid_request', locale);
        const b = parsed.data;
        const phone = normalizePhone(b.phone);
        if (!phone) return apiError('invalid_request', locale, { message: 'رقم الهاتف غير صالح' });

        const subscriberId = await admin.createSubscriber({
          fullName: b.full_name,
          phone,
          email: b.email ?? null,
          governorate: b.governorate ?? null,
          notes: b.notes ?? null,
          planId: b.plan_id,
          maxDevices: b.max_devices ?? null,
        });

        let code: { id: string; code: string; hint: string } | null = null;
        if (b.generate_code) {
          const [c] = await newCodeItems(1);
          await admin.insertCodes({
            items: [{ id: c!.id, hash: c!.hash, hint: c!.hint }],
            kind: b.code_kind,
            planId: b.plan_id,
            durationDays: b.duration_days ?? null,
            maxDevices: b.max_devices ?? null,
            subscriberId,
            unusedValidDays: b.unused_valid_days ?? null,
            keyVersion: currentPepper(cfg.codePeppers).version,
            note: null,
          });
          code = { id: c!.id, code: c!.display, hint: c!.hint };
        }
        return json({ ok: true, subscriber_id: subscriberId, code }, 201);
      });
    },

    /**
     * GET /api/v1/content (Bearer) — sections and section items for the app.
     * Without an active subscription, premium items stay listed but locked and
     * without playable URLs. Maps and emergency/service numbers are never locked.
     */
    async content(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return guard(locale, async () => {
        const claims = await accessClaims(req);
        if (!claims) return apiError('unauthorized', locale);
        const [ent, c] = await Promise.all([repo.sessionEntitlement(claims.sid, null), repo.getAppContent()]);
        if (!ent.ok) return apiError(ent.error, locale);
        const access = ent.has_access;
        const lock = <T extends { is_premium: boolean }>(item: T, strip: (keyof T)[]) => {
          if (access || !item.is_premium) return { ...item, locked: false };
          const copy: Record<string, unknown> = { ...item, locked: true };
          for (const k of strip) copy[k as string] = null;
          return copy;
        };
        return json(
          {
            ok: true,
            has_access: access,
            status: ent.status,
            // a locked generic section must not leak its target URL through config
            sections: c.sections.map((x) => lock(x, ['config'])),
            channel_categories: c.channel_categories,
            channels: c.channels.map((x) => lock(x, ['stream_url', 'backup_url', 'audio_url'])),
            youtube: c.youtube.map((x) => lock(x, ['url', 'youtube_id'])),
            websites: c.websites.map((x) => lock(x, ['url', 'allowed_hosts'])),
            radio: c.radio.map((x) => lock(x, ['stream_url', 'backup_url'])),
            maps: c.maps,
            service_contacts: c.service_contacts,
            settings: c.settings,
            app_version: c.app_version,
            server_time: now().toISOString(),
          },
          200,
          { 'cache-control': 'private, no-store' },
        );
      });
    },

    /**
     * GET /api/v1/news (Bearer) — latest headlines per website, for the spoken news in the car.
     * Premium sources only with access; titles only, never article text.
     */
    async news(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return guard(locale, async () => {
        const claims = await accessClaims(req);
        if (!claims) return apiError('unauthorized', locale);
        const ent = await repo.sessionEntitlement(claims.sid, null);
        if (!ent.ok) return apiError(ent.error, locale);
        const feeds = deps.news ? (await repo.getNewsFeeds()).filter((f) => ent.has_access || !f.is_premium) : [];
        const sources = await Promise.all(
          feeds.map(async (f) => ({
            id: f.id,
            name: f.name,
            logo_url: f.logo_url,
            items: await deps.news!.headlines(f.rss_url, 8),
          })),
        );
        return json(
          { ok: true, sources: sources.filter((s) => s.items.length > 0), server_time: now().toISOString() },
          200,
          { 'cache-control': 'private, no-store' },
        );
      });
    },

    /**
     * GET /api/v1/weather?city=<id> — today's weather for one of the app's cities, as the
     * Arabic sentence the car reads aloud. Public (no personal data), cached per city.
     */
    async weather(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return guard(locale, async () => {
        const city = iraqCity(new URL(req.url).searchParams.get('city'));
        if (!city) return apiError('invalid_request', locale);
        const today = deps.weather ? await deps.weather.today(city) : null;
        if (!today) return json({ ok: false, error: 'service_unavailable' }, 503, { 'cache-control': 'no-store' });
        const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Baghdad' }).format(now()));
        return json(
          { ok: true, city: city.id, today, speech: weatherSpeech(city.ar, today, hour % 24) },
          200,
          { 'cache-control': 'public, max-age=600' },
        );
      });
    },

    /** GET /api/v1/license-key — public Ed25519 key that signs offline licences (the app pins it). */
    async licenseKey(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return guard(locale, async () =>
        json(
          { ok: true, kid: cfg.signingKeyId, alg: 'EdDSA', crv: 'Ed25519', public_key: cfg.signingPublicKeyRaw },
          200,
          { 'cache-control': 'public, max-age=3600' },
        ),
      );
    },

    /** GET /api/v1/quran — surah list, featured surahs and playable reciters */
    async quranCatalog(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return withQuran(req, locale, async (q, settings) => {
        const chapters = await chapterList(q, settings);
        const reciters = playableReciters(settings);
        const defaultReciter = reciters.some((r) => r.id === settings.default_reciter_id) ? settings.default_reciter_id : reciters[0]?.id ?? null;
        // `name` carries the language for app versions that show a flat list; newer ones group by `language`.
        const resources = (kind: 'translation' | 'tafsir') =>
          settings.resources
            .filter((r) => r.kind === kind)
            .map((r) => {
              const label = languageLabel(r.language, locale);
              return { id: r.id, name: `${r.name} — ${label}`, title: r.name, author: r.author_name, language: r.language, language_label: label, is_default: r.is_default };
            });
        return json(
          {
            ok: true,
            chapters,
            featured: settings.featured_surahs,
            reciters,
            default_reciter_id: defaultReciter,
            translations: resources('translation'),
            tafsirs: resources('tafsir'),
            allow_offline_cache: settings.allow_offline_cache,
            source: 'Quran Foundation',
          },
          200,
          clientCache(300),
        );
      });
    },

    /** GET /api/v1/quran/chapters/{1..114} — Uthmani text, verse by verse, unmodified */
    async quranChapter(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return withQuran(req, locale, async (q, settings) => {
        const m = /\/quran\/chapters\/(\d{1,3})\/?$/.exec(new URL(req.url).pathname);
        const n = m ? Number(m[1]) : NaN;
        if (!Number.isInteger(n) || n < 1 || n > 114) return apiError('invalid_request', locale);
        const wanted = new URL(req.url).searchParams.get('translation');
        const translation = pickResource(settings, 'translation', wanted);
        if (wanted && !translation) return apiError('not_found', locale);

        const key = `${q.env}:text:${n}`;
        let verses = quranText.get(key);
        if (!verses) {
          verses = await q.chapterText(n);
          quranText.set(key, verses, settings.cache_ttl_seconds);
        }

        let translated: Map<string, string> | null = null;
        if (translation) {
          const tKey = `${q.env}:tr:${translation.external_id}:${n}`;
          let rows = quranTranslation.get(tKey);
          if (!rows) {
            rows = await q.chapterTranslation(translation.external_id, n);
            quranTranslation.set(tKey, rows, settings.cache_ttl_seconds);
          }
          translated = new Map(rows.map((r) => [r.verse_key, htmlToText(r.text)]));
        }

        return json(
          {
            ok: true,
            chapter: n,
            translation: translation ? { id: translation.id, name: translation.name, language: translation.language } : null,
            // Quran text exactly as received; translation as plain text
            verses: verses.map((v) => ({
              key: v.verse_key,
              text: v.text_uthmani,
              ...(translated ? { translation: translated.get(v.verse_key) ?? null } : {}),
            })),
            source: 'Quran Foundation',
          },
          200,
          clientCache(settings.cache_ttl_seconds),
        );
      });
    },

    /** GET /api/v1/quran/audio?reciter={uuid}&chapter={1..114} — full-surah audio URL */
    /** GET /api/v1/quran/audio/all?reciter={uuid} — all 114 surah URLs of one reciter (Android Auto catalogue). */
    async quranAudioAll(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return withQuran(req, locale, async (q, settings) => {
        const reciterId = new URL(req.url).searchParams.get('reciter') ?? settings.default_reciter_id ?? '';
        const reciter = settings.reciters.find((r) => r.id === reciterId && r.external_id !== null);
        if (!reciter) return apiError('not_found', locale);
        const key = `${q.env}:audio-all:${reciter.external_id}`;
        let files = quranReciterAudioCache.get(key);
        if (!files) {
          files = await q.reciterAudioFiles(reciter.external_id!);
          quranReciterAudioCache.set(key, files, 6 * 3600);
        }
        const items = [...files]
          .sort((a, b) => a.chapter_id - b.chapter_id)
          .map((f) => ({ chapter: f.chapter_id, url: f.audio_url, duration_ms: f.duration ?? null }));
        return json({ ok: true, reciter_id: reciter.id, items, allow_offline_cache: settings.allow_offline_cache }, 200, clientCache(3600));
      });
    },

    async quranAudio(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return withQuran(req, locale, async (q, settings) => {
        const params = new URL(req.url).searchParams;
        const chapter = Number(params.get('chapter'));
        const reciterId = params.get('reciter') ?? settings.default_reciter_id ?? '';
        if (!Number.isInteger(chapter) || chapter < 1 || chapter > 114) return apiError('invalid_request', locale);
        const reciter = settings.reciters.find((r) => r.id === reciterId && r.external_id !== null);
        if (!reciter) return apiError('not_found', locale);
        const key = `${q.env}:audio:${reciter.external_id}:${chapter}`;
        let audio = quranAudioCache.get(key);
        if (!audio) {
          audio = await q.chapterAudio(reciter.external_id!, chapter);
          quranAudioCache.set(key, audio, 6 * 3600);
        }
        return json(
          {
            ok: true,
            chapter,
            reciter_id: reciter.id,
            url: audio.audio_url,
            format: audio.format,
            size_bytes: audio.file_size,
            duration_ms: audio.duration ?? null,
            allow_offline_cache: settings.allow_offline_cache,
          },
          200,
          clientCache(3600),
        );
      });
    },

    /** GET /api/v1/quran/tafsir?tafsir={uuid|default}&verse=2:255 — tafsir of one ayah as plain text */
    async quranTafsir(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return withQuran(req, locale, async (q, settings) => {
        const params = new URL(req.url).searchParams;
        const verse = parseVerseKey(params.get('verse'));
        if (!verse) return apiError('invalid_request', locale);
        const tafsir = pickResource(settings, 'tafsir', params.get('tafsir') ?? 'default');
        if (!tafsir) return apiError('not_found', locale);
        const verseKey = `${verse[0]}:${verse[1]}`;
        const key = `${q.env}:tafsir:${tafsir.external_id}:${verseKey}`;
        let text = quranTafsir.get(key);
        if (text === undefined) {
          const row = await q.verseTafsir(tafsir.external_id, verseKey);
          if (!row) return apiError('not_found', locale);
          text = htmlToText(row.text);
          quranTafsir.set(key, text, settings.cache_ttl_seconds);
        }
        return json(
          { ok: true, verse: verseKey, tafsir: { id: tafsir.id, name: tafsir.name, author: tafsir.author_name, language: tafsir.language }, text },
          200,
          clientCache(settings.cache_ttl_seconds),
        );
      });
    },

    /**
     * GET /api/v1/quran/sync — pulls every reciter, translation and tafsir from Quran
     * Foundation (at most once per 10 minutes) and reports counts. Public: it only
     * refreshes the catalogue and never returns credentials.
     */
    async quranSync(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return guard(locale, async () => {
        const noStore = { 'cache-control': 'no-store' };
        if (!deps.quranCatalog) return json({ ok: false, error: 'sync_unavailable' }, 503, noStore);
        const q = await quranClientNow();
        if (!q) {
          const p = deps.quran as QuranProvider | QuranClient | null | undefined;
          const state = p && !(p instanceof QuranClient) ? await p.setup().catch(() => null) : null;
          return json({ ok: false, error: 'quran_not_configured', state: state?.state ?? 'off', detail: state?.state === 'invalid' ? state.message : undefined }, 503, noStore);
        }
        const status = await deps.quranCatalog.run(q);
        return json({ ...status, env: q.env, scopes: q.grantedScopes ?? null }, status.ok ? 200 : 502, noStore);
      });
    },

    /** GET /api/v1/quran/search?q=… — surahs (number, Arabic/English/Kurdish name) and reciters */
    async quranSearch(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return withQuran(req, locale, async (q, settings) => {
        const raw = (new URL(req.url).searchParams.get('q') ?? '').slice(0, 60);
        const query = normalizeSearch(raw);
        if (!query) return apiError('invalid_request', locale);
        const chapters = await chapterList(q, settings);
        const asNumber = /^\d{1,3}$/.test(query) ? Number(query) : null;
        const surahs = chapters
          .map((c) => ({ c, score: asNumber !== null ? (c.number === asNumber ? 3 : 0) : matchScore(query, c.name_ar, c.name_en, c.name_ku) }))
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score || a.c.number - b.c.number)
          .slice(0, 20)
          .map((x) => x.c);
        const reciters = asNumber !== null
          ? []
          : playableReciters(settings)
              .map((r) => ({ r, score: matchScore(query, r.name_ar, r.name_en) }))
              .filter((x) => x.score > 0)
              .sort((a, b) => b.score - a.score)
              .slice(0, 20)
              .map((x) => x.r);
        return json({ ok: true, query: raw, surahs, reciters }, 200, clientCache(300));
      });
    },

    /** POST /api/v1/admin/codes/lookup — find a code's record from its plaintext */
    async adminLookupCode(req: Request): Promise<Response> {
      const locale = localeOf(req);
      return withAdmin(req, locale, async (admin) => {
        const parsed = lookupSchema.safeParse(await readJson(req));
        if (!parsed.success) return apiError('invalid_request', locale);
        const normalized = normalizeActivationCode(parsed.data.code);
        if (!isValidActivationCode(normalized)) return apiError('invalid_code_format', locale);
        const record = await admin.lookupCode(await hashCodeAllVersions(normalized, cfg.codePeppers));
        return record ? json({ ok: true, code: record }) : apiError('not_found', locale);
      });
    },
  };
}

export type IQCarPlayApi = ReturnType<typeof createApi>;
