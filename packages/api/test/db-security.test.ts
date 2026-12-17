import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activate, createContext, generateCodes, post, read, TestDevice, type TestContext } from './support/context';

let ctx: TestContext;
let superAdmin: { id: string; token: string };

beforeAll(async () => {
  ctx = await createContext();
  superAdmin = await ctx.createAdmin('super_admin');
});
afterAll(async () => {
  await ctx.close();
});

async function rejects(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error('expected the query to fail');
}

describe('anon (public key) has no access at all', () => {
  it('cannot read any table or view', async () => {
    const tables = await ctx.sql<{ t: string }>(
      `select tablename as t from pg_tables where schemaname = 'public'
       union all select 'admin_subscribers_overview'`,
    );
    expect(tables.length).toBe(38);
    for (const { t } of tables) {
      expect(await rejects(ctx.as('anon', null, `select 1 from public.${t} limit 1`))).toMatch(/permission denied/);
    }
  });

  it('cannot call licensing or admin functions', async () => {
    const calls = [
      `select public.redeem_activation_code('{x}', 'x', '{}', null, 'x', now(), null, null, null)`,
      `select public.license_entitlement(gen_random_uuid())`,
      `select public.refresh_device_session('a', 'b', now(), 'c', null, null)`,
      `select public.dashboard_stats()`,
      `select public.admin_reset_device(gen_random_uuid(), null, false, null)`,
      `select public.expire_due_subscriptions()`,
      `select public.app_notifications(gen_random_uuid(), 10)`,
    ];
    for (const c of calls) expect(await rejects(ctx.as('anon', null, c))).toMatch(/permission denied/);
    // a signed-in (non-service) user cannot read other people's inbox either
    expect(await rejects(ctx.as('authenticated', null, `select public.app_notifications(gen_random_uuid(), 10)`))).toMatch(/permission denied/);
  });
});

describe('a signed-in user who is not an admin', () => {
  let userId: string;
  beforeAll(async () => {
    const [u] = await ctx.sql<{ id: string }>(`insert into auth.users (email) values ('nobody-${Date.now()}@test') returning id`);
    userId = u!.id;
    const [code] = await generateCodes(ctx, superAdmin.token);
    await activate(ctx, new TestDevice(), code!);
  });

  it('sees zero rows (RLS) and cannot write', async () => {
    expect(await ctx.as('authenticated', userId, `select * from public.subscribers`)).toHaveLength(0);
    expect(await ctx.as('authenticated', userId, `select * from public.admin_subscribers_overview`)).toHaveLength(0);
    expect(await ctx.as('authenticated', userId, `select * from public.tv_channels`)).toHaveLength(0);
    expect(await rejects(ctx.as('authenticated', userId, `insert into public.tv_channels (name_ar, stream_url) values ('x', 'https://x')`)))
      .toMatch(/row-level security/);
  });

  it('cannot run licensing functions or admin functions', async () => {
    expect(await rejects(ctx.as('authenticated', userId,
      `select public.redeem_activation_code('{x}', 'x', '{}', null, 'x', now(), null, null, null)`))).toMatch(/permission denied/);
    expect(await rejects(ctx.as('authenticated', userId, `select public.dashboard_stats()`))).toMatch(/forbidden/);
    expect(await rejects(ctx.as('authenticated', userId,
      `select public.admin_insert_activation_codes('[]', 'paid', gen_random_uuid())`))).toMatch(/forbidden/);
  });

  it('is rejected by the admin API', async () => {
    const r = await read(await ctx.api.adminGenerateCodes(post('/api/v1/admin/codes',
      { count: 1, kind: 'paid', plan_id: await ctx.planId('monthly') }, { token: `test-admin:${userId}` })));
    expect(r.status).toBe(403);
  });
});

describe('admin roles and permissions', () => {
  it('read_only: reads subscribers, cannot write, cannot see code hashes', async () => {
    const ro = await ctx.createAdmin('read_only');
    expect((await ctx.as('authenticated', ro.id, `select * from public.subscribers`)).length).toBeGreaterThan(0);
    expect(await rejects(ctx.as('authenticated', ro.id, `insert into public.subscribers (full_name) values ('x')`)))
      .toMatch(/row-level security/);
    expect(await rejects(ctx.as('authenticated', ro.id, `select code_hash from public.activation_codes`))).toMatch(/permission denied/);
    expect((await ctx.as('authenticated', ro.id, `select id, code_hint, status from public.activation_codes limit 5`)).length).toBeGreaterThan(0);
    expect(await rejects(ctx.as('authenticated', ro.id, `select refresh_token_hash from public.device_sessions`))).toMatch(/permission denied/);
    expect(await rejects(ctx.as('authenticated', ro.id, `select ciphertext from public.api_credentials`))).toMatch(/permission denied/);
    const r = await read(await ctx.api.adminGenerateCodes(post('/api/v1/admin/codes',
      { count: 1, kind: 'paid', plan_id: await ctx.planId('monthly') }, { token: ro.token })));
    expect(r.status).toBe(403);
  });

  it('subscription_manager: generates codes but cannot export CSV or edit content', async () => {
    const sm = await ctx.createAdmin('subscription_manager');
    expect(await generateCodes(ctx, sm.token, { count: 10 })).toHaveLength(10);
    const csv = await ctx.api.adminGenerateCodes(post('/api/v1/admin/codes',
      { count: 1, kind: 'paid', plan_id: await ctx.planId('monthly'), format: 'csv' }, { token: sm.token }));
    expect(csv.status).toBe(403);
    expect(await rejects(ctx.as('authenticated', sm.id,
      `insert into public.tv_channels (name_ar, stream_url) values ('x', 'https://x')`))).toMatch(/row-level security/);
  });

  it('super admin CSV export: UTF-8 BOM, plaintext once, marked exported', async () => {
    const res = await ctx.api.adminGenerateCodes(post('/api/v1/admin/codes',
      { count: 10, kind: 'paid', plan_id: await ctx.planId('monthly'), format: 'csv' }, { token: superAdmin.token }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]); // UTF-8 BOM so Excel shows Arabic correctly
    const text = new TextDecoder().decode(bytes);
    const lines = text.trim().split('\r\n');
    expect(lines[1]).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4},/);
    expect(lines).toHaveLength(11);
    const batchId = lines[1]!.split(',')[4];
    const rows = await ctx.sql(`select count(*)::int as n from public.activation_codes where batch_id = $1 and exported_at is not null`, [batchId]);
    expect(rows[0]!.n).toBe(10);
    const audit = await ctx.sql(`select action from public.audit_logs where actor_id = $1 and action like 'codes_%' order by id`, [superAdmin.id]);
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['codes_generated', 'codes_exported']));
  });

  it('content_manager: edits channels (audited with actor), cannot see subscribers', async () => {
    const cm = await ctx.createAdmin('content_manager');
    const [ch] = await ctx.as('authenticated', cm.id,
      `insert into public.tv_channels (name_ar, stream_url) values ('قناة اختبار', 'https://example.com/live.m3u8') returning id`);
    expect(ch!.id).toBeTruthy();
    const [log] = await ctx.sql(`select actor_id, action, entity_type from public.audit_logs where entity_id = $1`, [ch!.id]);
    expect(log).toMatchObject({ actor_id: cm.id, action: 'insert', entity_type: 'tv_channels' });
    expect(await ctx.as('authenticated', cm.id, `select * from public.subscribers`)).toHaveLength(0);
  });

  it('code kind must match plan type; invalid input is rejected with 400', async () => {
    const r = await read(await ctx.api.adminGenerateCodes(post('/api/v1/admin/codes',
      { count: 1, kind: 'trial', plan_id: await ctx.planId('monthly') }, { token: superAdmin.token })));
    expect(r.status).toBe(400);
    const r2 = await read(await ctx.api.adminGenerateCodes(post('/api/v1/admin/codes',
      { count: 101, kind: 'paid', plan_id: await ctx.planId('monthly') }, { token: superAdmin.token })));
    expect(r2.status).toBe(400);
  });

  it('code lookup by plaintext returns the record without its hash', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token);
    const r = await read(await ctx.api.adminLookupCode(post('/api/v1/admin/codes/lookup', { code }, { token: superAdmin.token })));
    expect(r.body.code.status).toBe('unused');
    expect(r.body.code).not.toHaveProperty('code_hash');
  });

  it('a subscriber with active access cannot be archived', async () => {
    const created = await read(await ctx.api.adminCreateSubscriber(post('/api/v1/admin/subscribers', {
      full_name: 'Archive Test', phone: '07709998877', plan_id: await ctx.planId('monthly'),
    }, { token: superAdmin.token })));
    await activate(ctx, new TestDevice(), created.body.code.code);
    expect(await rejects(ctx.as('authenticated', superAdmin.id, `select public.admin_archive_subscriber($1, true)`,
      [created.body.subscriber_id]))).toMatch(/still active/);
  });

  it('dashboard stats are real: revenue only from completed payments', async () => {
    const acc = await ctx.createAdmin('accountant');
    const before = (await ctx.as('authenticated', acc.id, `select public.dashboard_stats() as s`))[0]!.s;
    const [sub] = await ctx.sql(`select id from public.subscribers where archived_at is null limit 1`);
    const [p] = await ctx.as('authenticated', acc.id,
      `select public.admin_record_payment($1, 25000, 'cash') as id`, [sub!.id]);
    const after = (await ctx.as('authenticated', acc.id, `select public.dashboard_stats() as s`))[0]!.s;
    expect(Number(after.revenue_today_iqd) - Number(before.revenue_today_iqd)).toBe(25000);
    await ctx.as('authenticated', acc.id, `select public.admin_set_payment_status($1, 'refunded', 'test')`, [p!.id]);
    const refunded = (await ctx.as('authenticated', acc.id, `select public.dashboard_stats() as s`))[0]!.s;
    expect(Number(refunded.revenue_today_iqd)).toBe(Number(before.revenue_today_iqd));
    const ledger = await ctx.sql(`select event from public.payment_records where payment_id = $1 order by id`, [p!.id]);
    expect(ledger.map((l) => l.event)).toEqual(['created', 'refunded']);
    expect(after.active).toBeGreaterThan(0);
    expect(after.channels_total).toBeGreaterThanOrEqual(2);
  });
});

describe('integrity guards', () => {
  it('audit log is append-only, even for the database owner', async () => {
    expect(await rejects(ctx.sql(`update public.audit_logs set action = 'x'`))).toMatch(/append-only/);
    expect(await rejects(ctx.sql(`delete from public.audit_logs`))).toMatch(/append-only/);
  });

  it('bootstrap_super_admin is not callable through the API roles', async () => {
    expect(await rejects(ctx.as('service_role', null, `select public.bootstrap_super_admin(gen_random_uuid(), 'x')`)))
      .toMatch(/permission denied/);
    expect(await rejects(ctx.sql(`select public.bootstrap_super_admin(gen_random_uuid(), 'x')`))).toMatch(/already exists/);
  });

  it('the last active super admin cannot be removed', async () => {
    const supers = await ctx.sql<{ id: string }>(
      `select a.id from public.admins a join public.roles r on r.id = a.role_id where r.key = 'super_admin' and a.is_active`);
    const others = supers.filter((s) => s.id !== superAdmin.id).map((s) => s.id);
    await ctx.sql(`update public.admins set is_active = false where id = any($1)`, [others]);
    try {
      expect(await rejects(ctx.sql(`update public.admins set is_active = false where id = $1`, [superAdmin.id])))
        .toMatch(/last active super admin/);
      expect(await rejects(ctx.sql(`delete from public.admins where id = $1`, [superAdmin.id]))).toMatch(/last active super admin/);
    } finally {
      await ctx.sql(`update public.admins set is_active = true where id = any($1)`, [others]);
    }
  });

  it('Quran text cannot be stored or edited: there is no table for it', async () => {
    const cols = await ctx.sql(`select table_name from information_schema.columns
                                 where table_schema = 'public' and table_name like 'quran%' and column_name ilike '%text%'`);
    expect(cols).toHaveLength(0);
  });
});
