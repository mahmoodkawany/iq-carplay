import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from '../src/http/handlers';
import { loadQuranConfig, QuranClient, QuranError, type QuranConfig } from '../src/quran/client';
import { activate, createContext, generateCodes, get, read, TestDevice, type TestContext } from './support/context';

// ---------------------------------------------------------------------------
// A simulated Quran Foundation (prelive) that checks what the client sends.
// ---------------------------------------------------------------------------
const CFG: QuranConfig = { clientId: 'client-123', clientSecret: 'secret-xyz', env: 'prelive', scopes: ['content.quran.read', 'content.audio.read'] };
const FATIHA_1 = 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ';

interface FakeOptions {
  tokenError?: string;
  contentStatus?: number[]; // statuses to return before succeeding
  audioUrl?: string;
}

function fakeQf(opts: FakeOptions = {}) {
  const calls: { url: string; headers: Record<string, string>; body?: string }[] = [];
  let tokens = 0;
  const statuses = [...(opts.contentStatus ?? [])];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    calls.push({ url, headers, body: init?.body ? String(init.body) : undefined });
    const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

    if (url === 'https://prelive-oauth2.quran.foundation/oauth2/token') {
      if (opts.tokenError) return res(400, { error: opts.tokenError });
      tokens++;
      return res(200, { access_token: `tok-${tokens}`, token_type: 'bearer', expires_in: 3600, scope: 'content.quran.read content.audio.read' });
    }
    if (!url.startsWith('https://apis-prelive.quran.foundation/content/api/v4/')) return res(599, {});
    if (headers['x-client-id'] !== CFG.clientId || !headers['x-auth-token']?.startsWith('tok-')) return res(401, {});
    const next = statuses.shift();
    if (next) return res(next, {});
    const u = new URL(url);
    if (u.pathname.endsWith('/chapters')) {
      return res(200, {
        chapters: [
          { id: 1, name_arabic: 'الفاتحة', name_simple: 'Al-Fatihah', verses_count: 7, revelation_place: 'makkah' },
          { id: 2, name_arabic: 'البقرة', name_simple: 'Al-Baqarah', verses_count: 286, revelation_place: 'madinah' },
        ],
      });
    }
    if (u.pathname.endsWith('/quran/verses/uthmani')) {
      return res(200, { verses: [{ id: 1, verse_key: `${u.searchParams.get('chapter_number')}:1`, text_uthmani: FATIHA_1 }] });
    }
    const m = /\/chapter_recitations\/(\d+)\/(\d+)$/.exec(u.pathname);
    if (m) {
      return res(200, {
        audio_file: { id: 99, chapter_id: Number(m[2]), file_size: 1234, format: 'mp3', audio_url: opts.audioUrl ?? `https://download.quranicaudio.com/qdc/${m[1]}/${m[2]}.mp3`, duration: 60_000 },
      });
    }
    return res(404, {});
  }) as typeof fetch;
  return { fetchFn, calls, tokenCount: () => tokens };
}

const noSleep = async () => {};

describe('Quran Foundation client', () => {
  it('requests a client-credentials token with Basic auth and granular scopes, then sends both headers', async () => {
    const qf = fakeQf();
    const client = new QuranClient(CFG, { fetch: qf.fetchFn, sleep: noSleep });
    const chapters = await client.chapters();
    expect(chapters).toHaveLength(2);

    const tokenCall = qf.calls[0]!;
    expect(tokenCall.headers.authorization).toBe(`Basic ${btoa('client-123:secret-xyz')}`);
    expect(tokenCall.headers['content-type']).toBe('application/x-www-form-urlencoded');
    expect(new URLSearchParams(tokenCall.body).get('grant_type')).toBe('client_credentials');
    expect(new URLSearchParams(tokenCall.body).get('scope')).toBe('content.quran.read content.audio.read');

    const apiCall = qf.calls[1]!;
    expect(apiCall.url).toBe('https://apis-prelive.quran.foundation/content/api/v4/chapters?language=ar');
    expect(apiCall.headers['x-auth-token']).toBe('tok-1');
    expect(apiCall.headers['x-client-id']).toBe('client-123');
    // the secret is only ever sent to the token endpoint
    expect(qf.calls.slice(1).some((c) => JSON.stringify(c).includes('secret-xyz'))).toBe(false);
  });

  it('reuses one token, and renews it shortly before expiry', async () => {
    const qf = fakeQf();
    let t = Date.now();
    const client = new QuranClient(CFG, { fetch: qf.fetchFn, sleep: noSleep, now: () => t });
    await Promise.all([client.chapters(), client.chapterText(1), client.chapterAudio(7, 1)]);
    expect(qf.tokenCount()).toBe(1);
    t += 3_550_000; // within the last minute of a 3600 s token
    await client.chapters();
    expect(qf.tokenCount()).toBe(2);
  });

  it('on 401 drops the token and retries once; a second 401 fails', async () => {
    const ok = fakeQf({ contentStatus: [401] });
    const c1 = new QuranClient(CFG, { fetch: ok.fetchFn, sleep: noSleep });
    expect(await c1.chapters()).toHaveLength(2);
    expect(ok.tokenCount()).toBe(2);

    const bad = fakeQf({ contentStatus: [401, 401] });
    const c2 = new QuranClient(CFG, { fetch: bad.fetchFn, sleep: noSleep });
    await expect(c2.chapters()).rejects.toMatchObject({ code: 'auth_failed' });
  });

  it('retries 429/5xx with a bounded number of attempts', async () => {
    const flaky = fakeQf({ contentStatus: [503, 429] });
    expect(await new QuranClient(CFG, { fetch: flaky.fetchFn, sleep: noSleep }).chapters()).toHaveLength(2);

    const down = fakeQf({ contentStatus: [500, 500, 500, 500] });
    await expect(new QuranClient(CFG, { fetch: down.fetchFn, sleep: noSleep }).chapters()).rejects.toMatchObject({ code: 'upstream' });
    expect(down.calls.filter((c) => c.url.includes('/content/')).length).toBe(3);
  });

  it('reports an unapproved scope clearly', async () => {
    const qf = fakeQf({ tokenError: 'invalid_scope' });
    const err = await new QuranClient(CFG, { fetch: qf.fetchFn }).chapters().catch((e) => e);
    expect(err).toBeInstanceOf(QuranError);
    expect(err.code).toBe('invalid_scope');
    expect(String(err.message)).not.toContain('secret-xyz');
  });

  it('only builds fixed paths and only accepts https audio URLs', async () => {
    const qf = fakeQf({ audioUrl: 'http://evil.example/x.mp3' });
    const client = new QuranClient(CFG, { fetch: qf.fetchFn, sleep: noSleep });
    await expect(client.get('/../admin')).rejects.toMatchObject({ code: 'bad_request' });
    await expect(client.get('https://evil.example/x')).rejects.toMatchObject({ code: 'bad_request' });
    await expect(client.chapterText(115)).rejects.toMatchObject({ code: 'bad_request' });
    await expect(client.chapterAudio(7, 1)).rejects.toMatchObject({ code: 'upstream' });
  });

  it('config: off without credentials, prelive by default, rejects unknown environments', () => {
    expect(loadQuranConfig({})).toBeNull();
    expect(loadQuranConfig({ QURAN_FOUNDATION_CLIENT_ID: 'a' })).toBeNull();
    const c = loadQuranConfig({ QURAN_FOUNDATION_CLIENT_ID: ' a ', QURAN_FOUNDATION_CLIENT_SECRET: 'b' })!;
    expect(c).toMatchObject({ clientId: 'a', env: 'prelive', scopes: ['content.quran.read', 'content.audio.read'] });
    expect(loadQuranConfig({ QURAN_FOUNDATION_CLIENT_ID: 'a', QURAN_FOUNDATION_CLIENT_SECRET: 'b', QURAN_FOUNDATION_ENV: 'production', QURAN_FOUNDATION_SCOPES: 'content' })!)
      .toMatchObject({ env: 'production', scopes: ['content'] });
    expect(() => loadQuranConfig({ QURAN_FOUNDATION_CLIENT_ID: 'a', QURAN_FOUNDATION_CLIENT_SECRET: 'b', QURAN_FOUNDATION_ENV: 'staging' })).toThrow();
  });
});

// ---------------------------------------------------------------------------
// App endpoints, against the real database (settings + reciters from the seed)
// ---------------------------------------------------------------------------
describe('Quran endpoints', () => {
  let ctx: TestContext;
  let token: string;
  let alafasyId: string;
  let unlinkedId: string;
  const logs: string[] = [];

  function apiWith(quran: QuranClient | null) {
    return createApi({
      config: ctx.config,
      repo: ctx.repo,
      authenticateAdmin: async () => null,
      quran,
      log: (_l, event, data) => logs.push(`${event} ${JSON.stringify(data ?? {})}`),
    });
  }

  beforeAll(async () => {
    ctx = await createContext();
    const admin = await ctx.createAdmin('super_admin');
    const [code] = await generateCodes(ctx, admin.token, { kind: 'trial' });
    const r = await activate(ctx, new TestDevice(), code!);
    token = r.body.access_token;
    const rows = await ctx.sql<{ id: string; name_en: string }>(`select id, name_en from public.quran_reciters order by sort_order`);
    alafasyId = rows.find((r) => r.name_en === 'Mishary Rashid Alafasy')!.id;
    unlinkedId = rows.find((r) => r.name_en === 'Fares Abbad')!.id;
    await ctx.sql(`update public.quran_reciters set external_id = 7 where id = $1`, [alafasyId]);
  });
  afterAll(async () => {
    await ctx.sql(`update public.quran_reciters set external_id = null`);
    await ctx.sql(`update public.quran_settings set is_enabled = true`);
    await ctx.close();
  });

  it('requires a licence token, and is unavailable while Quran Foundation is not configured', async () => {
    const api = apiWith(new QuranClient(CFG, { fetch: fakeQf().fetchFn }));
    expect((await read(await api.quranCatalog(get('/api/v1/quran')))).status).toBe(401);
    const off = await read(await apiWith(null).quranCatalog(get('/api/v1/quran', { token })));
    expect(off.status).toBe(503);
    expect(off.body.error).toBe('service_unavailable');
  });

  it('catalog lists surahs, featured surahs and only reciters linked to a Quran Foundation id', async () => {
    const api = apiWith(new QuranClient(CFG, { fetch: fakeQf().fetchFn }));
    const res = await api.quranCatalog(get('/api/v1/quran', { token }));
    expect(res.headers.get('cache-control')).toMatch(/^private/);
    const { status, body } = await read(res);
    expect(status).toBe(200);
    expect(body.chapters[0]).toEqual({ number: 1, name_ar: 'الفاتحة', name_en: 'Al-Fatihah', verses: 7, place: 'makkah' });
    expect(body.featured).toEqual([1, 18, 36, 55, 67]);
    expect(body.reciters.map((r: { id: string }) => r.id)).toEqual([alafasyId]);
    expect(body.default_reciter_id).toBe(alafasyId);
  });

  it('returns the Uthmani text exactly as received, and validates the surah number', async () => {
    const api = apiWith(new QuranClient(CFG, { fetch: fakeQf().fetchFn }));
    const { status, body } = await read(await api.quranChapter(get('/api/v1/quran/chapters/1', { token })));
    expect(status).toBe(200);
    expect(body.verses[0]).toEqual({ key: '1:1', text: FATIHA_1 });
    for (const bad of ['0', '115', 'abc']) {
      expect((await read(await api.quranChapter(get(`/api/v1/quran/chapters/${bad}`, { token })))).status).toBe(400);
    }
  });

  it('audio: linked reciter gets an https URL; an unlinked reciter is 404; cached per reciter+surah', async () => {
    const qf = fakeQf();
    const api = apiWith(new QuranClient(CFG, { fetch: qf.fetchFn }));
    const ok = await read(await api.quranAudio(get(`/api/v1/quran/audio?reciter=${alafasyId}&chapter=36`, { token })));
    expect(ok.status).toBe(200);
    expect(ok.body.url).toBe('https://download.quranicaudio.com/qdc/7/36.mp3');
    await api.quranAudio(get(`/api/v1/quran/audio?reciter=${alafasyId}&chapter=36`, { token }));
    expect(qf.calls.filter((c) => c.url.includes('/chapter_recitations/')).length).toBe(1);

    expect((await read(await api.quranAudio(get(`/api/v1/quran/audio?reciter=${unlinkedId}&chapter=1`, { token })))).status).toBe(404);
    expect((await read(await api.quranAudio(get(`/api/v1/quran/audio?reciter=${alafasyId}&chapter=200`, { token })))).status).toBe(400);
  });

  it('upstream failures become a localized 503 without leaking secrets or tokens', async () => {
    logs.length = 0;
    const api = apiWith(new QuranClient(CFG, { fetch: fakeQf({ contentStatus: [500, 500, 500] }).fetchFn, sleep: noSleep }));
    const { status, body } = await read(await api.quranChapter(get('/api/v1/quran/chapters/2', { token })));
    expect(status).toBe(503);
    expect(body.message).toBe('هذه الخدمة غير متاحة حالياً. حاول لاحقاً.');
    expect(logs.join('\n')).not.toMatch(/secret-xyz|tok-\d/);
  });

  it('turning the Quran section off in the admin panel closes the endpoints', async () => {
    await ctx.sql(`update public.quran_settings set is_enabled = false`);
    const api = apiWith(new QuranClient(CFG, { fetch: fakeQf().fetchFn }));
    expect((await read(await api.quranCatalog(get('/api/v1/quran', { token })))).status).toBe(503);
    await ctx.sql(`update public.quran_settings set is_enabled = true`);
  });
});
