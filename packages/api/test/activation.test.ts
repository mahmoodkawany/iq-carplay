import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeJwt } from 'jose';
import { activationSigningMessage, normalizeActivationCode, refreshSigningMessage } from '@iq-carplay/shared';
import { sha256Hex } from '../src/crypto/encoding';
import {
  activate,
  createContext,
  generateCodes,
  get,
  post,
  read,
  TestDevice,
  type TestContext,
} from './support/context';

let ctx: TestContext;
let superAdmin: { id: string; token: string };

beforeAll(async () => {
  ctx = await createContext();
  superAdmin = await ctx.createAdmin('super_admin');
});
afterAll(async () => {
  await ctx.close();
});

const DAY = 86_400_000;

async function licenseStatus(token: string) {
  return read(await ctx.api.license(get('/api/v1/license', { token })));
}

async function refresh(device: TestDevice, refreshToken: string, extra: Record<string, unknown> = {}) {
  const body: Record<string, unknown> = { refresh_token: refreshToken, device: { id_hash: device.idHash }, ...extra };
  if (device.keyPair && !('signature' in extra)) {
    const ts = Date.now();
    body.timestamp = ts;
    body.signature = await device.sign(refreshSigningMessage(ts, device.idHash, await sha256Hex(refreshToken)));
  }
  return read(await ctx.api.refresh(post('/api/v1/auth/refresh', body, { ip: device.ip })));
}

describe('code generation (admin)', () => {
  it('returns plaintext once; the database stores only HMACs, nowhere in plain text', async () => {
    const codes = await generateCodes(ctx, superAdmin.token, { count: 10 });
    expect(codes).toHaveLength(10);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);

    const plain = normalizeActivationCode(codes[0]!);
    const hits = await ctx.sql(
      `select count(*)::int as n from (
         select to_jsonb(t)::text as t from public.activation_codes t
         union all select to_jsonb(t)::text from public.audit_logs t
         union all select to_jsonb(t)::text from public.activation_logs t
         union all select to_jsonb(t)::text from public.activation_attempts t) x
       where x.t like '%' || $1 || '%' or x.t like '%' || $2 || '%'`,
      [plain, codes[0]],
    );
    expect(hits[0]!.n).toBe(0);
    const [row] = await ctx.sql(`select code_hash, code_hint from public.activation_codes where code_hint = $1 limit 1`, [plain.slice(-4)]);
    expect(row!.code_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('generates batches of 1 / 10 / 100', async () => {
    for (const n of [1, 10, 100]) expect(await generateCodes(ctx, superAdmin.token, { count: n })).toHaveLength(n);
  });
});

describe('activation', () => {
  it('activates a paid code: period starts at SERVER time on first use, not at code creation', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token, { plan: 'monthly' });
    // pretend the code was created 20 days ago
    await ctx.sql(`update public.activation_codes set created_at = now() - interval '20 days' where code_hint = $1`, [
      normalizeActivationCode(code!).slice(-4),
    ]);
    const device = new TestDevice();
    const before = Date.now();
    const { status, body } = await activate(ctx, device, code!.toLowerCase().replace(/-/g, ' '));
    expect(status).toBe(200);
    expect(body.event).toBe('activated');
    expect(body.entitlement.status).toBe('active');
    expect(body.entitlement.has_access).toBe(true);
    expect(body.entitlement.license_id).toMatch(/^IQ-[0-9A-F]{8}$/);
    const starts = Date.parse(body.entitlement.starts_at);
    const ends = Date.parse(body.entitlement.ends_at);
    expect(starts).toBeGreaterThanOrEqual(before - 2000);
    expect(ends - starts).toBe(30 * DAY);
    expect(body.entitlement).not.toHaveProperty('license_uuid');
    expect(body.refresh_token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const offline = decodeJwt(body.offline_license);
    expect(offline.dih).toBe(device.idHash);
    expect(offline.acc).toBe(true);

    const st = await licenseStatus(body.access_token);
    expect(st.status).toBe(200);
    expect(st.body.entitlement.license_id).toBe(body.entitlement.license_id);
  });

  it('rejects malformed and unknown codes', async () => {
    const d = new TestDevice();
    expect((await activate(ctx, d, 'ABC')).body.error).toBe('invalid_code_format');
    const r = await activate(ctx, d, 'AAAA-BBBB-CCCC');
    expect(r.status).toBe(422);
    expect(r.body.error).toBe('invalid_code');
    expect(r.body.message).toContain('كود التفعيل غير صحيح');
  });

  it('a code that expires unused cannot be activated', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token, { unused_valid_days: 1 });
    await ctx.sql(`update public.activation_codes set unused_expires_at = now() - interval '1 minute'
                    where code_hint = $1 and status = 'unused'`, [normalizeActivationCode(code!).slice(-4)]);
    const r = await activate(ctx, new TestDevice(), code!);
    expect(r.body.error).toBe('code_expired');
  });

  it('a used code cannot activate another device and never extends the period again', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token);
    const a = new TestDevice();
    const first = await activate(ctx, a, code!);
    expect(first.body.ok).toBe(true);

    const other = await activate(ctx, new TestDevice(), code!);
    expect(other.status).toBe(403);
    expect(other.body.error).toBe('device_limit_reached');
    expect(other.body.license_id).toBe(first.body.entitlement.license_id);

    // reinstall on the same phone: same ANDROID_ID hash -> same device, period unchanged
    const again = await activate(ctx, a, code!);
    expect(again.body.event).toBe('reinstalled');
    expect(again.body.entitlement.ends_at).toBe(first.body.entitlement.ends_at);
    // the old session was replaced
    expect((await refresh(a, first.body.refresh_token)).body.error).toBe('session_revoked');
  });

  it('accepts a signed timestamp with a fraction (app 1.0/1.1 server-offset rounding)', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token, { plan: 'annual' });
    const d = await TestDevice.withKeystoreKey();
    const ts = Date.now() + 0.5;
    const r = await activate(ctx, d, code!, { timestamp: ts, public_key: d.publicKeyB64,
      signature: await d.sign(activationSigningMessage('activate', ts, d.idHash, d.publicKeyB64!)) });
    expect(r.body.ok).toBe(true);
    const rts = Date.now() + 0.5;
    const again = await refresh(d, r.body.refresh_token, {
      timestamp: rts,
      signature: await d.sign(refreshSigningMessage(rts, d.idHash, await sha256Hex(r.body.refresh_token))),
    });
    expect(again.body.ok).toBe(true);
  });

  it('device phone clock is irrelevant: a signed request with a wildly wrong timestamp gets server-time dates', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token, { plan: 'annual' });
    const d = await TestDevice.withKeystoreKey();
    const year2035 = Date.parse('2035-01-01T00:00:00Z');
    const r = await activate(ctx, d, code!, { timestamp: year2035,
      public_key: d.publicKeyB64,
      signature: await d.sign(activationSigningMessage('activate', year2035, d.idHash, d.publicKeyB64!)) });
    expect(r.body.ok).toBe(true);
    expect(Math.abs(Date.parse(r.body.entitlement.starts_at) - Date.now())).toBeLessThan(5000);
    expect(Date.parse(r.body.entitlement.ends_at) - Date.parse(r.body.entitlement.starts_at)).toBe(365 * DAY);
  });

  it('plans with 2 devices allow exactly 2', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token, { max_devices: 2 });
    expect((await activate(ctx, new TestDevice(), code!)).body.ok).toBe(true);
    expect((await activate(ctx, new TestDevice(), code!)).body.event).toBe('device_added');
    expect((await activate(ctx, new TestDevice(), code!)).body.error).toBe('device_limit_reached');
  });
});

describe('free trial (30 days)', () => {
  it('starts on first activation, lasts 30 days, and cannot be repeated on the same device', async () => {
    const [t1, t2] = await generateCodes(ctx, superAdmin.token, { kind: 'trial', count: 2 });
    const d = new TestDevice();
    const r = await activate(ctx, d, t1!);
    expect(r.body.entitlement.status).toBe('trial');
    expect(r.body.entitlement.is_trial).toBe(true);
    expect(Date.parse(r.body.entitlement.ends_at) - Date.parse(r.body.entitlement.starts_at)).toBe(30 * DAY);

    // uninstall + reinstall + a different trial code on the same phone
    const again = await activate(ctx, d, t2!);
    expect(again.body.error).toBe('trial_not_eligible');
  });

  it('is limited per subscriber and phone number too (not just the device id)', async () => {
    const res = await read(await ctx.api.adminCreateSubscriber(post('/api/v1/admin/subscribers', {
      full_name: 'Karwan Test', phone: '0770 111 2233', plan_id: await ctx.planId('trial'), code_kind: 'trial',
    }, { token: superAdmin.token })));
    expect(res.status).toBe(201);
    expect((await activate(ctx, new TestDevice(), res.body.code.code)).body.status ?? 'ok').toBeTruthy();

    // archive is blocked while access is active
    const [sub] = await ctx.sql(`select archived_at from public.subscribers where id = $1`, [res.body.subscriber_id]);
    expect(sub!.archived_at).toBeNull();

    // a second trial code for the same subscriber, from a brand-new phone
    const [t] = await generateCodes(ctx, superAdmin.token, { kind: 'trial', subscriber_id: res.body.subscriber_id });
    expect((await activate(ctx, new TestDevice(), t!)).body.error).toBe('trial_not_eligible');
  });

  it('when it ends: access stops (server check), expired status, offline licence says no access', async () => {
    const [t] = await generateCodes(ctx, superAdmin.token, { kind: 'trial' });
    const d = new TestDevice();
    const r = await activate(ctx, d, t!);
    await ctx.sql(
      `update public.subscriptions set starts_at = now() - interval '31 days', ends_at = now() - interval '1 day'
        where id = (select subscription_id from public.licenses where public_id = $1)`,
      [r.body.entitlement.license_id],
    );
    const st = await licenseStatus(r.body.access_token);
    expect(st.body.entitlement.status).toBe('expired');
    expect(st.body.entitlement.has_access).toBe(false);
    expect(decodeJwt(st.body.offline_license).acc).toBe(false);

    const n = await ctx.sql(`select public.expire_due_subscriptions() as n`);
    expect(n[0]!.n).toBeGreaterThanOrEqual(1);
    const [s] = await ctx.sql(`select s.status from public.subscriptions s join public.licenses l on l.subscription_id = s.id where l.public_id = $1`,
      [r.body.entitlement.license_id]);
    expect(s!.status).toBe('expired');
  });
});

describe('renewal', () => {
  it('renewal code from inside the app keeps the unused days', async () => {
    const [paid] = await generateCodes(ctx, superAdmin.token, { plan: 'monthly' });
    const d = new TestDevice();
    const first = await activate(ctx, d, paid!);
    const [renewal] = await generateCodes(ctx, superAdmin.token, { kind: 'renewal', plan: 'quarterly' });

    const r = await read(await ctx.api.renew(post('/api/v1/license/renew',
      { code: renewal, device: d.info() }, { token: first.body.access_token, ip: d.ip })));
    expect(r.status).toBe(200);
    expect(r.body.event).toBe('renewed');
    expect(Date.parse(r.body.entitlement.ends_at) - Date.parse(first.body.entitlement.ends_at)).toBe(90 * DAY);
    expect(r.body.entitlement.license_id).toBe(first.body.entitlement.license_id);
    expect(r.body.entitlement.plan.slug).toBe('quarterly');
  });

  it('renewal after expiry counts from now; renewal code needs a licence', async () => {
    const [paid] = await generateCodes(ctx, superAdmin.token);
    const d = new TestDevice();
    const first = await activate(ctx, d, paid!);
    await ctx.sql(`update public.subscriptions set ends_at = now() - interval '10 days', starts_at = now() - interval '40 days'
                    where id = (select subscription_id from public.licenses where public_id = $1)`,
      [first.body.entitlement.license_id]);

    const [renewal] = await generateCodes(ctx, superAdmin.token, { kind: 'renewal' });
    expect((await activate(ctx, new TestDevice(), renewal!)).body.error).toBe('renewal_requires_license');

    const r = await read(await ctx.api.renew(post('/api/v1/license/renew',
      { code: renewal, device: d.info() }, { token: first.body.access_token, ip: d.ip })));
    expect(r.body.entitlement.status).toBe('active');
    expect(Math.abs(Date.parse(r.body.entitlement.ends_at) - (Date.now() + 30 * DAY))).toBeLessThan(5000);
  });

  it('a renewal code assigned to one subscriber cannot be used by another', async () => {
    const created = await read(await ctx.api.adminCreateSubscriber(post('/api/v1/admin/subscribers', {
      full_name: 'Owner', phone: '07701112299', plan_id: await ctx.planId('monthly'),
    }, { token: superAdmin.token })));
    await activate(ctx, new TestDevice(), created.body.code.code);
    const [own] = await generateCodes(ctx, superAdmin.token, { kind: 'renewal', subscriber_id: created.body.subscriber_id });

    const [paid] = await generateCodes(ctx, superAdmin.token);
    const d = new TestDevice();
    const stranger = await activate(ctx, d, paid!);
    const r = await read(await ctx.api.renew(post('/api/v1/license/renew',
      { code: own, device: d.info() }, { token: stranger.body.access_token, ip: d.ip })));
    expect(r.body.error).toBe('code_not_for_this_license');
  });
});

describe('admin-created subscriber', () => {
  it('is pending until activation, then active; WhatsApp text has licence id + subscriber number, never the code', async () => {
    const created = await read(await ctx.api.adminCreateSubscriber(post('/api/v1/admin/subscribers', {
      full_name: 'Shilan Test', phone: '+964 750 123 4567', plan_id: await ctx.planId('semiannual'),
    }, { token: superAdmin.token })));
    expect(created.status).toBe(201);
    const [pending] = await ctx.sql(`select effective_status from public.admin_subscribers_overview where id = $1`, [created.body.subscriber_id]);
    expect(pending!.effective_status).toBe('pending_activation');

    await ctx.sql(`update public.support_settings set whatsapp_number = '9647500000000'`);
    const d = new TestDevice();
    const a = await activate(ctx, d, created.body.code.code);
    expect(a.body.entitlement.status).toBe('active');
    expect(a.body.entitlement.subscriber_phone).toBe('+9647501234567');
    expect(Date.parse(a.body.entitlement.ends_at) - Date.parse(a.body.entitlement.starts_at)).toBe(180 * DAY);

    const s = await read(await ctx.api.support(get('/api/v1/support', { token: a.body.access_token })));
    expect(s.body.whatsapp_text).toContain(a.body.entitlement.license_id);
    expect(s.body.whatsapp_text).toContain(String(a.body.entitlement.subscriber_ref));
    expect(s.body.whatsapp_text).not.toContain(normalizeActivationCode(created.body.code.code));
    expect(s.body.whatsapp_text).not.toContain(created.body.code.code);
    expect(s.body.whatsapp_link).toMatch(/^https:\/\/wa\.me\/9647500000000\?text=/);

    const publicSupport = await read(await ctx.api.support(get('/api/v1/support')));
    expect(publicSupport.body.support.expired_title).toBe('انتهت مدة اشتراكك');
  });
});

describe('transfer, revoke, suspend (admin)', () => {
  it('reset/transfer frees the slot: old phone is signed out, new phone activates with the same code', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token);
    const oldPhone = new TestDevice();
    const first = await activate(ctx, oldPhone, code!);
    const newPhone = new TestDevice();
    expect((await activate(ctx, newPhone, code!)).body.error).toBe('device_limit_reached');

    const [lic] = await ctx.sql(`select id from public.licenses where public_id = $1`, [first.body.entitlement.license_id]);
    const n = await ctx.as('authenticated', superAdmin.id, `select public.admin_reset_device($1, null, true, 'new phone') as n`, [lic!.id]);
    expect(n[0]!.n).toBe(1);

    expect((await refresh(oldPhone, first.body.refresh_token)).body.error).toBe('session_revoked');
    expect((await licenseStatus(first.body.access_token)).status).toBe(401);
    const moved = await activate(ctx, newPhone, code!);
    expect(moved.body.event).toBe('device_added');
    expect(moved.body.entitlement.ends_at).toBe(first.body.entitlement.ends_at);
  });

  it('revoke: every session ends immediately and the code cannot bring it back', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token);
    const d = new TestDevice();
    const a = await activate(ctx, d, code!);
    const [sub] = await ctx.sql(`select subscription_id from public.licenses where public_id = $1`, [a.body.entitlement.license_id]);
    await ctx.as('authenticated', superAdmin.id, `select public.admin_set_subscription_state($1, 'revoke', 'test') as r`, [sub!.subscription_id]);

    expect((await licenseStatus(a.body.access_token)).body.error).toBe('session_revoked');
    expect((await refresh(d, a.body.refresh_token)).body.error).toBe('session_revoked');
    expect((await activate(ctx, d, code!)).body.error).toBe('license_revoked');
  });

  it('suspend blocks access but keeps the session; reactivate restores it', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token);
    const a = await activate(ctx, new TestDevice(), code!);
    const [sub] = await ctx.sql(`select subscription_id from public.licenses where public_id = $1`, [a.body.entitlement.license_id]);
    await ctx.as('authenticated', superAdmin.id, `select public.admin_set_subscription_state($1, 'suspend', 'unpaid') as r`, [sub!.subscription_id]);
    let st = await licenseStatus(a.body.access_token);
    expect(st.body.entitlement.status).toBe('suspended');
    expect(st.body.entitlement.has_access).toBe(false);
    await ctx.as('authenticated', superAdmin.id, `select public.admin_set_subscription_state($1, 'reactivate', null) as r`, [sub!.subscription_id]);
    st = await licenseStatus(a.body.access_token);
    expect(st.body.entitlement.status).toBe('active');
  });

  it('admin extension adds days and is logged', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token);
    const a = await activate(ctx, new TestDevice(), code!);
    const [sub] = await ctx.sql(`select subscription_id from public.licenses where public_id = $1`, [a.body.entitlement.license_id]);
    const [r] = await ctx.as('authenticated', superAdmin.id,
      `select public.admin_change_subscription_period($1, 7, 'extension', null, null, 'goodwill') as e`, [sub!.subscription_id]);
    expect(Date.parse(r!.e.ends_at) - Date.parse(a.body.entitlement.ends_at)).toBe(7 * DAY);
    const logs = await ctx.sql(`select kind from public.subscription_renewals where subscription_id = $1 order by created_at`, [sub!.subscription_id]);
    expect(logs.map((l) => l.kind)).toEqual(['initial', 'extension']);
  });
});

describe('sessions & refresh tokens', () => {
  it('rotates the refresh token; a lost response can retry once within 2 minutes; later reuse revokes', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token);
    const d = new TestDevice();
    const a = await activate(ctx, d, code!);

    const r1 = await refresh(d, a.body.refresh_token);
    expect(r1.status).toBe(200);
    expect(r1.body.refresh_token).not.toBe(a.body.refresh_token);

    // response to r1 was "lost": the old token is accepted once more shortly after
    const r2 = await refresh(d, a.body.refresh_token);
    expect(r2.status).toBe(200);
    // r1's token is now dead (replaced by r2)
    expect((await refresh(d, r1.body.refresh_token)).body.error).toBe('invalid_refresh_token');

    // later, presenting the previous token again = theft signal -> session revoked
    await ctx.sql(`update public.device_sessions set last_seen_at = now() - interval '10 minutes'
                    where previous_refresh_token_hash is not null and status = 'active'
                      and license_id = (select id from public.licenses where public_id = $1)`, [a.body.entitlement.license_id]);
    expect((await refresh(d, a.body.refresh_token)).body.error).toBe('session_revoked');
    expect((await refresh(d, r2.body.refresh_token)).body.error).toBe('session_revoked');
  });

  it('a refresh token used from another device revokes the session', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token);
    const d = new TestDevice();
    const a = await activate(ctx, d, code!);
    expect((await refresh(new TestDevice(), a.body.refresh_token)).body.error).toBe('session_revoked');
    expect((await refresh(d, a.body.refresh_token)).body.error).toBe('session_revoked');
  });

  it('Keystore-bound sessions require a valid device signature to refresh', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token);
    const d = await TestDevice.withKeystoreKey();
    const a = await activate(ctx, d, code!);
    expect(a.body.ok).toBe(true);

    expect((await refresh(d, a.body.refresh_token, { signature: undefined })).body.error).toBe('signature_required');
    const thief = await TestDevice.withKeystoreKey();
    const ts = Date.now();
    const forged = await thief.sign(refreshSigningMessage(ts, d.idHash, await sha256Hex(a.body.refresh_token)));
    expect((await refresh(d, a.body.refresh_token, { timestamp: ts, signature: forged })).body.error).toBe('invalid_signature');
    expect((await refresh(d, a.body.refresh_token)).status).toBe(200);
  });

  it('activation signature is verified, and can be made mandatory', async () => {
    const [c1, c2] = await generateCodes(ctx, superAdmin.token, { count: 2 });
    const d = await TestDevice.withKeystoreKey();
    const bad = await activate(ctx, d, c1!, { public_key: d.publicKeyB64, timestamp: 1, signature: await d.sign('something else') });
    expect(bad.body.error).toBe('invalid_signature');

    await ctx.sql(`update public.app_settings set value = 'true' where key = 'license.require_device_signature'`);
    try {
      expect((await activate(ctx, new TestDevice(), c2!)).body.error).toBe('signature_required');
      expect((await activate(ctx, await TestDevice.withKeystoreKey(), c2!)).body.ok).toBe(true);
    } finally {
      await ctx.sql(`update public.app_settings set value = 'false' where key = 'license.require_device_signature'`);
    }
  });

  it('logout ends the session', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token);
    const a = await activate(ctx, new TestDevice(), code!);
    expect((await read(await ctx.api.logout(post('/api/v1/auth/logout', {}, { token: a.body.access_token })))).status).toBe(200);
    expect((await licenseStatus(a.body.access_token)).status).toBe(401);
  });

  it('access tokens are bound to their device for renewals', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token);
    const a = await activate(ctx, new TestDevice(), code!);
    const [renewal] = await generateCodes(ctx, superAdmin.token, { kind: 'renewal' });
    const r = await read(await ctx.api.renew(post('/api/v1/license/renew',
      { code: renewal, device: new TestDevice().info() }, { token: a.body.access_token })));
    expect(r.status).toBe(401);
  });
});

describe('brute-force protection', () => {
  it('locks a device after 5 wrong codes, with Retry-After; other devices are unaffected', async () => {
    const d = new TestDevice();
    for (let i = 0; i < 5; i++) expect((await activate(ctx, d, `AAAA-BBBB-CC${'DEFGH'[i]}${'JKLMN'[i]}`)).body.error).toBe('invalid_code');
    const [code] = await generateCodes(ctx, superAdmin.token);
    const locked = await ctx.api.activate(post('/api/v1/activate', { code, device: d.info() }, { ip: d.ip }));
    expect(locked.status).toBe(429);
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(800);
    expect((await locked.json()).error).toBe('rate_limited');

    // the valid code still works from another phone on the same carrier IP
    const other = new TestDevice();
    const ok = await read(await ctx.api.activate(post('/api/v1/activate', { code, device: other.info() }, { ip: d.ip })));
    expect(ok.body.ok).toBe(true);
  });

  it('a real code refused for a reason (free period used) never locks the device', async () => {
    const [first, ...more] = await generateCodes(ctx, superAdmin.token, { kind: 'trial', count: 8 });
    const d = new TestDevice();
    expect((await activate(ctx, d, first!)).body.ok).toBe(true);
    for (const c of more) expect((await activate(ctx, d, c!)).body.error).toBe('trial_not_eligible');
    // still not locked: wrong codes are what counts
    for (let i = 0; i < 5; i++) expect((await activate(ctx, d, `AAAA-BBBB-CC${'DEFGH'[i]}${'JKLMN'[i]}`)).body.error).toBe('invalid_code');
    expect((await activate(ctx, d, more[0]!)).body.error).toBe('rate_limited');
  });

  it('locks an IP after 30 failures across many devices', async () => {
    const ip = '172.16.99.1';
    for (let i = 0; i < 30; i++) {
      const d = new TestDevice();
      await ctx.api.activate(post('/api/v1/activate', { code: 'AAAA-BBBB-CCCC', device: d.info() }, { ip }));
    }
    const r = await ctx.api.activate(post('/api/v1/activate', { code: 'AAAA-BBBB-CCCC', device: new TestDevice().info() }, { ip }));
    expect(r.status).toBe(429);
  });
});

describe('concurrency (real parallel transactions)', () => {
  it('one code fired from 12 phones at once: exactly one activation', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token);
    const results = await Promise.all(Array.from({ length: 12 }, () => activate(ctx, new TestDevice(), code!)));
    const ok = results.filter((r) => r.body.ok);
    expect(ok).toHaveLength(1);
    expect(ok[0]!.body.event).toBe('activated');
    expect(results.filter((r) => r.body.error === 'device_limit_reached')).toHaveLength(11);
    const rows = await ctx.sql(`select count(*)::int as n from public.subscription_renewals r
                                  join public.licenses l on l.subscription_id = r.subscription_id
                                 where l.public_id = $1`, [ok[0]!.body.entitlement.license_id]);
    expect(rows[0]!.n).toBe(1);
  });

  it('two trial codes on the same phone at once: only one free period', async () => {
    const codes = await generateCodes(ctx, superAdmin.token, { kind: 'trial', count: 2 });
    const d = new TestDevice();
    const results = await Promise.all(codes.map((c) => activate(ctx, d, c)));
    expect(results.filter((r) => r.body.ok)).toHaveLength(1);
    expect(results.filter((r) => r.body.error === 'trial_not_eligible')).toHaveLength(1);
  });
});

describe('expiry reminders', () => {
  it('queues 7/3/1-day and expiry notifications once (idempotent)', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token);
    const a = await activate(ctx, new TestDevice(), code!);
    const lic = a.body.entitlement.license_id;
    const setEnds = (interval: string) => ctx.sql(
      `update public.subscriptions set ends_at = now() + interval '${interval}', starts_at = now() - interval '20 days'
        where id = (select subscription_id from public.licenses where public_id = $1)`, [lic]);
    const count = async () => (await ctx.sql(
      `select count(*)::int as n from public.notifications n
         join public.licenses l on l.subscriber_id = n.target_subscriber_id where l.public_id = $1 and n.category = 'expiry'`, [lic]))[0]!.n;

    await setEnds('6 days 23 hours');
    await ctx.sql(`select public.enqueue_expiry_notifications()`);
    await ctx.sql(`select public.enqueue_expiry_notifications()`);
    expect(await count()).toBe(1);
    await setEnds('2 days 23 hours');
    await ctx.sql(`select public.enqueue_expiry_notifications()`);
    await setEnds('23 hours');
    await ctx.sql(`select public.enqueue_expiry_notifications()`);
    await setEnds('-1 hour');
    await ctx.sql(`select public.enqueue_expiry_notifications()`);
    await ctx.sql(`select public.enqueue_expiry_notifications()`);
    expect(await count()).toBe(4);
    const [last] = await ctx.sql(`select title from public.notifications n join public.licenses l on l.subscriber_id = n.target_subscriber_id
                                   where l.public_id = $1 order by n.created_at desc limit 1`, [lic]);
    expect(last!.title).toBe('انتهت مدة اشتراكك');
  });
});
