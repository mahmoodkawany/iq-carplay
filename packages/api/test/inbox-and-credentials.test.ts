import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activate, createContext, generateCodes, get, read, TestDevice, type TestContext } from './support/context';

let ctx: TestContext;
let superAdmin: { id: string; token: string };

beforeAll(async () => {
  ctx = await createContext();
  superAdmin = await ctx.createAdmin('super_admin');
});
afterAll(async () => {
  await ctx.sql(`delete from public.notifications where title like 'inbox-test%'`);
  await ctx.close();
});

describe('in-app notification inbox (no push provider)', () => {
  it('shows each subscriber only what is published for them', async () => {
    const [code] = await generateCodes(ctx, superAdmin.token, { kind: 'trial' });
    const mine = await activate(ctx, new TestDevice(), code!);
    expect(mine.status).toBe(200);
    const [other] = await generateCodes(ctx, superAdmin.token, { kind: 'paid' });
    const theirs = await activate(ctx, new TestDevice(), other!);
    const [me] = await ctx.sql<{ subscriber_id: string }>(`select subscriber_id from public.licenses where public_id = $1`, [mine.body.entitlement.license_id]);
    const [them] = await ctx.sql<{ subscriber_id: string }>(`select subscriber_id from public.licenses where public_id = $1`, [theirs.body.entitlement.license_id]);

    await ctx.sql(
      `insert into public.notifications (title, body, audience, target_subscriber_id, target_statuses, status, scheduled_at) values
        ('inbox-test all',        'x', 'all',            null, null,                            'scheduled', now() - interval '1 minute'),
        ('inbox-test trial only', 'x', 'status_segment', null, '{trial}'::subscription_status[], 'scheduled', now() - interval '2 minutes'),
        ('inbox-test expired',    'x', 'status_segment', null, '{expired}'::subscription_status[], 'scheduled', now() - interval '2 minutes'),
        ('inbox-test for me',     'x', 'subscriber',     $1,   null,                            'scheduled', now() - interval '3 minutes'),
        ('inbox-test for them',   'x', 'subscriber',     $2,   null,                            'scheduled', now() - interval '3 minutes'),
        ('inbox-test future',     'x', 'all',            null, null,                            'scheduled', now() + interval '1 hour'),
        ('inbox-test draft',      'x', 'all',            null, null,                            'draft',     null),
        ('inbox-test cancelled',  'x', 'all',            null, null,                            'cancelled', now() - interval '1 minute')`,
      [me!.subscriber_id, them!.subscriber_id],
    );

    const res = await ctx.api.notifications(get('/api/v1/notifications', { token: mine.body.access_token }));
    const { status, body } = await read(res);
    expect(status).toBe(200);
    const titles = body.items.map((n: { title: string }) => n.title).filter((t: string) => t.startsWith('inbox-test'));
    expect(titles).toEqual(['inbox-test all', 'inbox-test trial only', 'inbox-test for me']);
    expect(Object.keys(body.items[0]).sort()).toEqual(['body', 'category', 'id', 'image_url', 'link_url', 'published_at', 'title']);
  });

  it('requires a valid licence session', async () => {
    expect((await read(await ctx.api.notifications(get('/api/v1/notifications')))).status).toBe(401);
  });
});

describe('Quran Foundation keys stored from the admin panel', () => {
  const item = (kind: string) => ({ kind, ciphertext: 'Y2lwaGVy', iv: 'aXY=', key_version: 1, hint: 'ab12' });

  it('only admins with api.secrets can save; the row holds ciphertext, never plaintext', async () => {
    const content = await ctx.createAdmin('content_manager');
    const denied = ctx.as('authenticated', content.id,
      `select public.admin_set_api_credentials('quran_foundation', 'development', null, $1::jsonb)`, [JSON.stringify([item('client_secret')])]);
    await expect(denied).rejects.toThrow(/missing permission api.secrets/);

    await ctx.as('authenticated', superAdmin.id,
      `select public.admin_set_api_credentials('quran_foundation', 'development', 'content.quran.read content.audio.read', $1::jsonb)`,
      [JSON.stringify([item('client_id'), item('client_secret')])]);
    const [i] = await ctx.sql<{ is_enabled: boolean; environment: string; scopes: string }>(
      `select is_enabled, environment, scopes from public.api_integrations where key = 'quran_foundation'`);
    expect(i).toEqual({ is_enabled: true, environment: 'development', scopes: 'content.quran.read content.audio.read' });

    // saving again rotates: one active row per kind
    await ctx.as('authenticated', superAdmin.id,
      `select public.admin_set_api_credentials('quran_foundation', 'production', null, $1::jsonb)`, [JSON.stringify([item('client_secret')])]);
    const [row] = await ctx.sql<{ n: number }>(
      `select count(*)::int as n from public.api_credentials c join public.api_integrations i on i.id = c.integration_id
        where i.key = 'quran_foundation' and c.kind = 'client_secret' and c.is_active`);
    expect(row!.n).toBe(1);
  });

  it('admins never read ciphertext columns directly; the getter needs api.read', async () => {
    await expect(ctx.as('authenticated', superAdmin.id, `select ciphertext from public.api_credentials`)).rejects.toThrow(/permission denied/);
    const [r] = await ctx.as<{ result: { credentials: Record<string, { hint: string }> } }>('authenticated', superAdmin.id,
      `select public.admin_get_api_credentials('quran_foundation') as result`);
    expect(Object.keys(r!.result.credentials).sort()).toEqual(['client_id', 'client_secret']);
    expect(r!.result.credentials.client_secret!.hint).toBe('ab12');

    const nobody = await ctx.createAdmin('subscription_manager');
    await expect(ctx.as('authenticated', nobody.id, `select public.admin_get_api_credentials('quran_foundation')`)).rejects.toThrow(/missing permission api.read/);
    await expect(ctx.as('anon', null, `select public.admin_get_api_credentials('quran_foundation')`)).rejects.toThrow(/permission denied/);
  });

  it('clearing disables the integration', async () => {
    await ctx.as('authenticated', superAdmin.id, `select public.admin_clear_api_credentials('quran_foundation')`);
    const [i] = await ctx.sql<{ is_enabled: boolean }>(`select is_enabled from public.api_integrations where key = 'quran_foundation'`);
    expect(i!.is_enabled).toBe(false);
  });

  it('only Quran Foundation remains as an external integration', async () => {
    const rows = await ctx.sql<{ key: string }>(`select key from public.api_integrations order by key`);
    expect(rows.map((r) => r.key)).toEqual(['quran_foundation']);
  });
});
