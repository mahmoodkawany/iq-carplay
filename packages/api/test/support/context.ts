import pg from 'pg';
import { inject } from 'vitest';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { loadConfig, type ApiConfig } from '../../src/config';
import { createApi, type IQCarPlayApi } from '../../src/http/handlers';
import { bearerToken } from '../../src/http/respond';
import { bytesToBase64, randomBytes, toHex } from '../../src/crypto/encoding';
import { inRole, PgLicensingRepository } from './pg-repo';
import { NewsFeeds } from '../../src/news';
import { WeatherService } from '../../src/weather';

export type Role = 'super_admin' | 'subscription_manager' | 'content_manager' | 'api_manager' |
  'notification_manager' | 'accountant' | 'read_only';

/** Builds a complete env exactly like production (.env) and loads it with loadConfig. */
export async function makeEnv(overrides: Record<string, string> = {}): Promise<Record<string, string>> {
  const { privateKey, publicKey } = await generateKeyPair('EdDSA', { crv: 'Ed25519', extractable: true });
  const b64 = (n: number) => bytesToBase64(randomBytes(n));
  return {
    IQC_ISSUER: 'iq-carplay-test',
    IQC_CODE_PEPPERS: `1:${b64(32)}`,
    IQC_DEVICE_PEPPER: b64(32),
    IQC_IP_PEPPER: b64(32),
    IQC_TOKEN_PEPPER: b64(32),
    IQC_LICENSE_KEY_ID: 'test-1',
    IQC_LICENSE_PRIVATE_KEY: (await exportPKCS8(privateKey)).replace(/\n/g, '\\n'),
    IQC_LICENSE_PUBLIC_KEY: await exportSPKI(publicKey),
    IQC_MASTER_KEYS: `1:${b64(32)}`,
    IQC_TRUSTED_IP_HEADER: 'x-real-ip',
    ...overrides,
  };
}

export interface TestContext {
  pool: pg.Pool;
  config: ApiConfig;
  api: IQCarPlayApi;
  repo: PgLicensingRepository;
  sql: <T = Record<string, any>>(text: string, params?: unknown[]) => Promise<T[]>;
  as: <T = Record<string, any>>(
    role: 'anon' | 'authenticated' | 'service_role',
    userId: string | null,
    text: string,
    params?: unknown[],
  ) => Promise<T[]>;
  createAdmin: (role: Role) => Promise<{ id: string; token: string }>;
  planId: (slug: string) => Promise<string>;
  close: () => Promise<void>;
}

/** Test RSS: https://news.example/<name>.xml returns three headlines; anything else fails. */
export const fakeFeedFetch: typeof fetch = async (input) => {
  const url = String(input);
  const m = /^https:\/\/news\.example\/([a-z0-9-]+)\.xml$/.exec(url);
  if (!m) return new Response('nope', { status: 404 });
  const items = [1, 2, 3]
    .map((n) => `<item><title><![CDATA[${m[1]} خبر ${n}]]></title><pubDate>Fri, 18 Dec 2026 2${n}:00:00 +0000</pubDate></item>`)
    .join('');
  return new Response(`<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title>${items}</channel></rss>`, {
    headers: { 'content-type': 'application/rss+xml' },
  });
};

/** Open-Meteo stand-in: a cloudy, rainy day. */
export const fakeWeatherFetch: typeof fetch = async (input) => {
  if (!String(input).startsWith('https://api.open-meteo.com/v1/forecast?')) return new Response('nope', { status: 404 });
  return Response.json({
    current: { temperature_2m: 11.6, weather_code: 3, wind_speed_10m: 12 },
    daily: { weather_code: [63], temperature_2m_max: [17.8], temperature_2m_min: [6.4], precipitation_probability_max: [70] },
  });
};

export async function createContext(envOverrides: Record<string, string> = {}): Promise<TestContext> {
  const pool = new pg.Pool({ connectionString: inject('dbUrl'), max: 16 });
  const config = await loadConfig(await makeEnv(envOverrides));
  const repo = new PgLicensingRepository(pool);
  const api = createApi({
    config,
    repo,
    news: new NewsFeeds(fakeFeedFetch, 60_000),
    weather: new WeatherService(fakeWeatherFetch, 60_000),
    async authenticateAdmin(req) {
      const t = bearerToken(req);
      if (!t?.startsWith('test-admin:')) return null;
      return { userId: t.slice('test-admin:'.length), accessToken: t };
    },
    log: () => {},
  });

  const sql: TestContext['sql'] = async (text, params = []) => (await pool.query(text, params)).rows;

  const as: TestContext['as'] = async (role, userId, text, params = []) => {
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query(`set local role ${role}`);
      if (userId) {
        await c.query(`select set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify({ sub: userId, role }),
        ]);
      }
      const r = await c.query(text, params);
      await c.query('commit');
      return r.rows;
    } catch (e) {
      await c.query('rollback');
      throw e;
    } finally {
      c.release();
    }
  };

  async function createAdmin(role: Role) {
    const email = `admin-${toHex(randomBytes(6))}@test.local`;
    const [u] = await sql<{ id: string }>(`insert into auth.users (email) values ($1) returning id`, [email]);
    await sql(
      `insert into public.admins (id, email, full_name, role_id)
       values ($1, $2, 'Test Admin', (select id from public.roles where key = $3))`,
      [u!.id, email, role],
    );
    return { id: u!.id, token: `test-admin:${u!.id}` };
  }

  async function planId(slug: string) {
    const [p] = await sql<{ id: string }>(`select id from public.subscription_plans where slug = $1`, [slug]);
    return p!.id;
  }

  return { pool, config, api, repo, sql, as, createAdmin, planId, close: () => pool.end() };
}

export { inRole };

// ---------------------------------------------------------------------------
// A simulated phone: ANDROID_ID hash, random IP, optional Keystore key.
// ---------------------------------------------------------------------------
export class TestDevice {
  readonly idHash = toHex(randomBytes(32));
  readonly ip = `10.${randInt(255)}.${randInt(255)}.${randInt(254) + 1}`;
  keyPair: CryptoKeyPair | null = null;
  publicKeyB64: string | null = null;

  static async withKeystoreKey(): Promise<TestDevice> {
    const d = new TestDevice();
    d.keyPair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair;
    d.publicKeyB64 = bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('spki', d.keyPair.publicKey)));
    return d;
  }

  /** Signs like Android's SHA256withECDSA: DER-encoded signature, base64. */
  async sign(message: string): Promise<string> {
    if (!this.keyPair) throw new Error('device has no key');
    const p1363 = new Uint8Array(
      await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, this.keyPair.privateKey, new TextEncoder().encode(message)),
    );
    return bytesToBase64(p1363ToDer(p1363));
  }

  info(extra: Record<string, unknown> = {}) {
    return { id_hash: this.idHash, model: 'Test Phone', manufacturer: 'Kurd', os_version: '14', app_version: '1.0.0', ...extra };
  }
}

function randInt(n: number) {
  return Math.floor(Math.random() * n);
}

export function p1363ToDer(sig: Uint8Array): Uint8Array {
  const half = sig.length / 2;
  const enc = (v: Uint8Array) => {
    let i = 0;
    while (i < v.length - 1 && v[i] === 0) i++;
    let b = v.subarray(i);
    if (b[0]! & 0x80) b = Uint8Array.from([0, ...b]);
    return Uint8Array.from([0x02, b.length, ...b]);
  };
  const r = enc(sig.subarray(0, half));
  const s = enc(sig.subarray(half));
  return Uint8Array.from([0x30, r.length + s.length, ...r, ...s]);
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
export function post(path: string, body: unknown, opts: { token?: string; ip?: string; locale?: string } = {}): Request {
  return new Request(`http://iqc.test${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-real-ip': opts.ip ?? '127.0.0.1',
      ...(opts.locale ? { 'x-iqc-locale': opts.locale } : {}),
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

export function get(path: string, opts: { token?: string; ip?: string } = {}): Request {
  return new Request(`http://iqc.test${path}`, {
    method: 'GET',
    headers: {
      'x-real-ip': opts.ip ?? '127.0.0.1',
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
  });
}

export async function read<T = any>(res: Response): Promise<{ status: number; body: T }> {
  return { status: res.status, body: (await res.json()) as T };
}

/** Generates codes through the real admin endpoint and returns the plaintexts. */
export async function generateCodes(
  ctx: TestContext,
  adminToken: string,
  opts: {
    count?: number;
    kind?: 'trial' | 'paid' | 'renewal';
    plan?: string;
    duration_days?: number;
    max_devices?: number;
    subscriber_id?: string;
    unused_valid_days?: number;
  } = {},
): Promise<string[]> {
  const kind = opts.kind ?? 'paid';
  const res = await ctx.api.adminGenerateCodes(
    post(
      '/api/v1/admin/codes',
      {
        count: opts.count ?? 1,
        kind,
        plan_id: await ctx.planId(opts.plan ?? (kind === 'trial' ? 'trial' : 'monthly')),
        duration_days: opts.duration_days,
        max_devices: opts.max_devices,
        subscriber_id: opts.subscriber_id,
        unused_valid_days: opts.unused_valid_days,
      },
      { token: adminToken },
    ),
  );
  const { status, body } = await read(res);
  if (status !== 200) throw new Error(`generate codes failed: ${status} ${JSON.stringify(body)}`);
  return body.codes.map((c: { code: string }) => c.code);
}

/** Activates a code from a device (with Keystore signature when the device has a key). */
export async function activate(ctx: TestContext, device: TestDevice, code: string, extra: Record<string, unknown> = {}) {
  const { activationSigningMessage } = await import('@iq-carplay/shared');
  const payload: Record<string, unknown> = { code, device: device.info(), ...extra };
  if (device.publicKeyB64 && !('signature' in extra)) {
    const ts = (extra.timestamp as number | undefined) ?? Date.now();
    payload.public_key = device.publicKeyB64;
    payload.timestamp = ts;
    payload.signature = await device.sign(activationSigningMessage('activate', ts, device.idHash, device.publicKeyB64));
  }
  return read(await ctx.api.activate(post('/api/v1/activate', payload, { ip: device.ip })));
}
