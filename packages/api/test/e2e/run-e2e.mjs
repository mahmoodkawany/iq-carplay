// End-to-end over real HTTP, using the PRODUCTION wiring:
//   fetch -> Next.js (apps/admin, `next start`) -> @iq-carplay/api/server
//         -> supabase-js -> mini-postgrest (HTTP) -> PostgreSQL 17 (roles, RLS, functions)
//
// Prerequisite: `pnpm --filter @iq-carplay/admin build`
// Run:          node packages/api/test/e2e/run-e2e.mjs

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import pg from 'pg';
import { startTestDatabase } from '../db/pg-server.mjs';
import { startMiniPostgrest } from './mini-postgrest.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const adminDir = path.resolve(here, '../../../../apps/admin');
const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const results = [];

function step(name, fn) {
  return fn().then(
    (v) => (results.push(['PASS', name]), v),
    (e) => {
      results.push(['FAIL', name, e.message]);
      throw e;
    },
  );
}

const b64 = (n) => randomBytes(n).toString('base64');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const SECRET = 'sb_secret_e2e_' + randomBytes(8).toString('hex');
const PUBLISHABLE = 'sb_publishable_e2e_' + randomBytes(8).toString('hex');

const db = await startTestDatabase({ port: 54331 });
const rest = await startMiniPostgrest({ dbUrl: db.url, port: 54401, secretKey: SECRET, publishableKey: PUBLISHABLE });

const sqlc = new pg.Client({ connectionString: db.url });
await sqlc.connect();
const [{ id: adminId }] = (await sqlc.query(`insert into auth.users (email) values ('owner@e2e.test') returning id`)).rows;
await sqlc.query(`select public.bootstrap_super_admin($1, 'Owner')`, [adminId]);
const ADMIN = `test-admin:${adminId}`;
const planId = async (slug) =>
  (await sqlc.query(`select id from public.subscription_plans where slug = $1`, [slug])).rows[0].id;

const env = {
  ...process.env,
  NODE_ENV: 'production',
  NEXT_TELEMETRY_DISABLED: '1',
  NEXT_PUBLIC_SUPABASE_URL: rest.url,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE,
  SUPABASE_SECRET_KEY: SECRET,
  IQC_CODE_PEPPERS: `1:${b64(32)}`,
  IQC_DEVICE_PEPPER: b64(32),
  IQC_IP_PEPPER: b64(32),
  IQC_TOKEN_PEPPER: b64(32),
  IQC_MASTER_KEYS: `1:${b64(32)}`,
  IQC_LICENSE_KEY_ID: 'e2e',
  IQC_LICENSE_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().replace(/\n/g, '\\n'),
  IQC_LICENSE_PUBLIC_KEY: publicKey.export({ type: 'spki', format: 'pem' }).toString().replace(/\n/g, '\\n'),
  IQC_TRUSTED_IP_HEADER: 'x-real-ip',
};

const next = spawn(process.execPath, [createRequire(path.join(adminDir, 'package.json')).resolve('next/dist/bin/next'), 'start', '-p', String(PORT)], {
  cwd: adminDir,
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
next.stdout.on('data', (d) => (serverLog += d));
next.stderr.on('data', (d) => (serverLog += d));

async function call(method, p, body, token, ip = '10.9.8.7') {
  const res = await fetch(BASE + p, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-real-ip': ip,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') ?? '';
  return { status: res.status, headers: res.headers, body: ct.includes('json') ? await res.json() : await res.text() };
}

let exitCode = 0;
try {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(BASE + '/api/v1/health')).ok) break;
    } catch {}
    if (i > 60) throw new Error('next start did not come up:\n' + serverLog);
    await new Promise((r) => setTimeout(r, 500));
  }

  const device = { id_hash: randomBytes(32).toString('hex'), model: 'Pixel E2E', app_version: '1.0.0' };
  let codes, act, refreshed;

  await step('admin generates 10 codes (supabase auth.getUser + RPC as admin)', async () => {
    const r = await call('POST', '/api/v1/admin/codes', { count: 10, kind: 'paid', plan_id: await planId('monthly') }, ADMIN);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    codes = r.body.codes.map((c) => c.code);
    assert.equal(codes.length, 10);
  });

  await step('non-admin token is rejected by admin API', async () => {
    const r = await call('POST', '/api/v1/admin/codes', { count: 1, kind: 'paid', plan_id: await planId('monthly') }, 'nope');
    assert.equal(r.status, 401);
  });

  await step('phone activates a code (service RPC redeem_activation_code)', async () => {
    act = await call('POST', '/api/v1/activate', { code: codes[0], device });
    assert.equal(act.status, 200, JSON.stringify(act.body));
    assert.equal(act.body.entitlement.status, 'active');
  });

  await step('wrong code -> 422 with Arabic message', async () => {
    const r = await call('POST', '/api/v1/activate', { code: 'AAAA-BBBB-CCCC', device });
    assert.equal(r.status, 422);
    assert.match(r.body.message, /كود التفعيل غير صحيح/);
  });

  await step('licence status with access token (session_entitlement + settings via REST select)', async () => {
    const r = await call('GET', '/api/v1/license', null, act.body.access_token);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.entitlement.license_id, act.body.entitlement.license_id);
    assert.equal(r.body.check_interval_hours, 6);
  });

  await step('refresh token rotation', async () => {
    refreshed = await call('POST', '/api/v1/auth/refresh', { refresh_token: act.body.refresh_token, device });
    assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
    assert.notEqual(refreshed.body.refresh_token, act.body.refresh_token);
  });

  await step('renewal from inside the app', async () => {
    const g = await call('POST', '/api/v1/admin/codes', { count: 1, kind: 'renewal', plan_id: await planId('monthly') }, ADMIN);
    const r = await call('POST', '/api/v1/license/renew', { code: g.body.codes[0].code, device }, refreshed.body.access_token);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.event, 'renewed');
    refreshed = r;
  });

  await step('support settings + WhatsApp link (REST single-row select)', async () => {
    await sqlc.query(`update public.support_settings set whatsapp_number = '9647500000001'`);
    const r = await call('GET', '/api/v1/support', null, refreshed.body.access_token);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.whatsapp_text.includes(act.body.entitlement.license_id));
    assert.ok(!r.body.whatsapp_text.includes(codes[0]));
  });

  await step('admin creates subscriber with code', async () => {
    const r = await call('POST', '/api/v1/admin/subscribers', {
      full_name: 'E2E Subscriber', phone: '07701234000', plan_id: await planId('monthly'),
    }, ADMIN);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.code.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  });

  await step('CSV export by super admin', async () => {
    const r = await call('POST', '/api/v1/admin/codes', { count: 10, kind: 'paid', plan_id: await planId('annual'), format: 'csv' }, ADMIN);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/csv/);
    assert.equal(r.body.trim().split('\r\n').length, 11);
  });

  await step('push token registration', async () => {
    const r = await call('POST', '/api/v1/push-token', { provider: 'expo', token: 'ExponentPushToken[e2e-' + randomUUID() + ']' }, refreshed.body.access_token);
    assert.equal(r.status, 200, JSON.stringify(r.body));
  });

  await step('logout -> licence endpoint returns 401', async () => {
    assert.equal((await call('POST', '/api/v1/auth/logout', {}, refreshed.body.access_token)).status, 200);
    assert.equal((await call('GET', '/api/v1/license', null, refreshed.body.access_token)).status, 401);
  });

  await step('security headers are set', async () => {
    const r = await fetch(BASE + '/api/v1/health');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });
} catch (err) {
  exitCode = 1;
  if (!results.some((r) => r[0] === 'FAIL')) console.error('E2E setup failed:', err.message);
} finally {
  await new Promise((r) => setTimeout(r, 400));
  next.kill('SIGTERM');
  if (exitCode && process.env.E2E_VERBOSE) console.error(serverLog);
  await sqlc.end();
  await rest.close();
  await db.stop();
}

for (const [s, n, e] of results) console.log(`${s}  ${n}${e ? `\n      ${e}` : ''}`);
console.log(`\n${results.filter((r) => r[0] === 'PASS').length}/${results.length} end-to-end steps passed`);
process.exit(exitCode);
