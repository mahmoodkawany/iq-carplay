import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activate, createContext, generateCodes, get, read, TestDevice, type TestContext } from './support/context';

let ctx: TestContext;
let token: string;
let licenseId: string;

beforeAll(async () => {
  ctx = await createContext();
  const admin = await ctx.createAdmin('super_admin');
  const [code] = await generateCodes(ctx, admin.token, { kind: 'trial' });
  const r = await activate(ctx, new TestDevice(), code!);
  token = r.body.access_token;
  licenseId = r.body.entitlement.license_id;
  await ctx.sql(`insert into public.map_locations (name, category, latitude, longitude) values ('محطة وقود', 'fuel', 35.46, 44.39)`);
  await ctx.sql(`insert into public.service_contacts (name_ar, phone, category, is_emergency) values ('الدفاع المدني', '115', 'fire', true)`);
  await ctx.sql(`insert into public.radio_stations (name_ar, stream_url, is_premium) values ('راديو مجاني', 'https://radio.example/free.mp3', false)`);
});
afterAll(async () => {
  await ctx.sql(`delete from public.map_locations where name = 'محطة وقود'`);
  await ctx.sql(`delete from public.service_contacts where name_ar = 'الدفاع المدني'`);
  await ctx.sql(`delete from public.radio_stations where name_ar = 'راديو مجاني'`);
  await ctx.close();
});

describe('app content', () => {
  it('requires a licence session', async () => {
    expect((await read(await ctx.api.content(get('/api/v1/content')))).status).toBe(401);
  });

  it('with access: everything playable, sections from the panel', async () => {
    const { status, body } = await read(await ctx.api.content(get('/api/v1/content', { token })));
    expect(status).toBe(200);
    expect(body.has_access).toBe(true);
    expect(body.sections.map((s: { key: string }) => s.key)).toContain('quran');
    const rudaw = body.channels.find((c: { name_en: string }) => c.name_en === 'Rudaw');
    expect(rudaw).toMatchObject({ locked: false, stream_url: 'https://live.rudaw.net/hls/rudaw-tv/stream_1080p.m3u8' });
    expect(body.settings['app.name']).toBe('IQ CarPlay');
  });

  it('after expiry: premium items locked without URLs; maps, emergency numbers and free items stay open', async () => {
    await ctx.sql(
      `update public.subscriptions s set ends_at = now() - interval '2 days', starts_at = now() - interval '40 days'
         from public.licenses l where l.subscription_id = s.id and l.public_id = $1`,
      [licenseId],
    );
    const { body } = await read(await ctx.api.content(get('/api/v1/content', { token })));
    expect(body.has_access).toBe(false);
    const rudaw = body.channels.find((c: { name_en: string }) => c.name_en === 'Rudaw');
    expect(rudaw).toMatchObject({ locked: true, stream_url: null, backup_url: null });
    expect(body.sections.find((s: { key: string }) => s.key === 'live_tv')).toMatchObject({ locked: true, config: null });
    expect(body.sections.find((s: { key: string }) => s.key === 'maps').locked).toBe(false);
    expect(body.sections.find((s: { key: string }) => s.key === 'contacts').locked).toBe(false);
    expect(body.maps.map((m: { name: string }) => m.name)).toContain('محطة وقود');
    expect(body.service_contacts.map((c: { phone: string }) => c.phone)).toContain('115');
    expect(body.radio.find((r: { name_ar: string }) => r.name_ar === 'راديو مجاني')).toMatchObject({ locked: false, stream_url: 'https://radio.example/free.mp3' });
  });

  it('publishes the offline-licence public key (raw Ed25519) for the app to pin', async () => {
    const { status, body } = await read(await ctx.api.licenseKey(get('/api/v1/license-key')));
    expect(status).toBe(200);
    expect(body).toMatchObject({ alg: 'EdDSA', crv: 'Ed25519', kid: ctx.config.signingKeyId });
    expect(body.public_key).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});
