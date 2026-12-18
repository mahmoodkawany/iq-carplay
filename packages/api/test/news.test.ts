import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeEntities, parseFeed } from '../src/news';
import { activate, createContext, generateCodes, get, read, TestDevice, type TestContext } from './support/context';

describe('RSS headlines', () => {
  it('reads RSS titles (CDATA or entities), dates, and skips duplicates', () => {
    const xml = `<rss><channel><title>Site</title>
      <item><title><![CDATA[مطار <b>السليمانية</b>: صرف الدولار]]></title><pubDate>Fri, 18 Dec 2026 22:10:34 +0000</pubDate></item>
      <item><title>الإعلام &amp; الأمن &#1593;</title></item>
      <item><title>الإعلام &amp; الأمن &#1593;</title></item>
    </channel></rss>`;
    expect(parseFeed(xml)).toEqual([
      { title: 'مطار السليمانية : صرف الدولار', published_at: '2026-12-18T22:10:34.000Z' },
      { title: 'الإعلام & الأمن ع', published_at: null },
    ]);
  });

  it('reads Atom entries and caps the count', () => {
    const xml = '<feed>' + [1, 2, 3, 4].map((n) => `<entry><title>Headline ${n}</title><updated>2026-12-1${n}T10:00:00Z</updated></entry>`).join('') + '</feed>';
    const items = parseFeed(xml, 2);
    expect(items.map((i) => i.title)).toEqual(['Headline 1', 'Headline 2']);
    expect(items[0]!.published_at).toBe('2026-12-11T10:00:00.000Z');
  });

  it('decodes numeric and named entities', () => {
    expect(decodeEntities('&quot;a&quot; &lt;b&gt; &#x41;&#66;')).toBe('"a" <b> AB');
  });
});

describe('GET /api/v1/news', () => {
  let ctx: TestContext;
  let token: string;

  beforeAll(async () => {
    ctx = await createContext();
    const admin = await ctx.createAdmin('super_admin');
    const [code] = await generateCodes(ctx, admin.token, { kind: 'trial' });
    token = (await activate(ctx, new TestDevice(), code!)).body.access_token;
    await ctx.sql(`insert into public.websites (name, url, rss_url, news_in_car, is_premium, sort_order) values
      ('شفق', 'https://shafaq.example', 'https://news.example/shafaq.xml', true, true, 1),
      ('موقع بلا أخبار', 'https://quiet.example', 'https://news.example/quiet.xml', false, false, 2),
      ('معطّل', 'https://broken.example', 'https://broken.example/rss', true, false, 3)`);
  });
  afterAll(async () => {
    await ctx.sql(`delete from public.websites where url in ('https://shafaq.example', 'https://quiet.example', 'https://broken.example')`);
    await ctx.close();
  });

  it('requires a licence session', async () => {
    expect((await read(await ctx.api.news(get('/api/v1/news')))).status).toBe(401);
  });

  it('lists headlines of the sites marked for the car; dead feeds are left out', async () => {
    const { status, body } = await read(await ctx.api.news(get('/api/v1/news', { token })));
    expect(status).toBe(200);
    expect(body.sources).toHaveLength(1);
    expect(body.sources[0]).toMatchObject({ name: 'شفق' });
    expect(body.sources[0].items.map((i: { title: string }) => i.title)).toEqual(['shafaq خبر 1', 'shafaq خبر 2', 'shafaq خبر 3']);
  });

  it('support settings carry the uploaded recordings', async () => {
    await ctx.sql(`update public.support_settings set adhan_audio_url = 'https://cdn.example/adhan.mp3'`);
    const { body } = await read(await ctx.api.support(get('/api/v1/support')));
    expect(body.support.adhan_audio_url).toBe('https://cdn.example/adhan.mp3');
    expect(body.support.travel_dua_audio_url).toBeNull();
    await ctx.sql(`update public.support_settings set adhan_audio_url = null`);
  });
});
