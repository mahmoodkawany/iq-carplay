import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from '../src/http/handlers';
import { loadQuranConfig, QuranClient, QuranError, type QuranConfig } from '../src/quran/client';
import { QuranProvider, resolveQuranSetup, type StoredQuranCredentials } from '../src/quran/provider';
import { htmlToText, normalizeSearch } from '../src/quran/text';
import { credentialAad, encryptSecret, secretHint } from '../src/crypto/vault';
import { activate, createContext, generateCodes, get, read, TestDevice, type TestContext } from './support/context';

// ---------------------------------------------------------------------------
// A simulated Quran Foundation (prelive) that checks what the client sends.
// ---------------------------------------------------------------------------
const CFG: QuranConfig = { clientId: 'client-123', clientSecret: 'secret-xyz', env: 'prelive', scopes: ['content.quran.read', 'content.audio.read'] };
const FATIHA_1 = 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ';

interface FakeOptions {
  tokenError?: string;
  /** reject token requests whose scope contains this word */
  rejectScope?: string;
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
      if (opts.rejectScope && String(init?.body).includes(opts.rejectScope)) return res(400, { error: 'invalid_scope' });
      tokens++;
      return res(200, { access_token: `tok-${tokens}`, token_type: 'bearer', expires_in: 3600, scope: 'content.quran.read content.audio.read' });
    }
    if (!url.startsWith('https://apis-prelive.quran.foundation/content/api/v4/')) return res(599, {});
    if (headers['x-client-id'] !== CFG.clientId || !headers['x-auth-token']?.startsWith('tok-')) return res(401, {});
    const next = statuses.shift();
    if (next) return res(next, {});
    const u = new URL(url);
    if (u.pathname.endsWith('/chapters')) {
      const ku = u.searchParams.get('language') === 'ku';
      const tn = (name: string) => (ku ? { name, language_name: 'kurdish' } : { name: 'x', language_name: 'arabic' });
      return res(200, {
        chapters: [
          { id: 1, name_arabic: 'الفاتحة', name_simple: 'Al-Fatihah', verses_count: 7, revelation_place: 'makkah', translated_name: tn('فاتیحە') },
          { id: 2, name_arabic: 'البقرة', name_simple: 'Al-Baqarah', verses_count: 286, revelation_place: 'madinah', translated_name: tn('بەقەرە') },
          { id: 36, name_arabic: 'يس', name_simple: 'Ya-Sin', verses_count: 83, revelation_place: 'makkah', translated_name: tn('یاسین') },
        ],
      });
    }
    const tr = /\/quran\/translations\/(\d+)$/.exec(u.pathname);
    if (tr) {
      const ch = u.searchParams.get('chapter_number');
      return res(200, { translations: [{ resource_id: Number(tr[1]), verse_key: `${ch}:1`, text: '<p>بە ناوی خوای بەخشندەی میهرەبان<sup foot_note=77>1</sup></p>' }], meta: {} });
    }
    const tf = /\/quran\/tafsirs\/(\d+)$/.exec(u.pathname);
    if (tf) {
      return res(200, { tafsirs: [{ resource_id: Number(tf[1]), verse_key: u.searchParams.get('verse_key'), text: '<h2>تفسير</h2><p>معنى &quot;الآية&quot;</p>' }] });
    }
    if (u.pathname.endsWith('/quran/verses/uthmani')) {
      return res(200, { verses: [{ id: 1, verse_key: `${u.searchParams.get('chapter_number')}:1`, text_uthmani: FATIHA_1 }] });
    }
    const all = /\/chapter_recitations\/(\d+)$/.exec(u.pathname);
    if (all) {
      return res(200, {
        audio_files: [
          { id: 2, chapter_id: 2, file_size: 9, format: 'mp3', audio_url: `https://download.quranicaudio.com/qdc/${all[1]}/2.mp3` },
          { id: 1, chapter_id: 1, file_size: 9, format: 'mp3', audio_url: `https://download.quranicaudio.com/qdc/${all[1]}/1.mp3`, duration: 50_000 },
          { id: 3, chapter_id: 3, file_size: 9, format: 'mp3', audio_url: 'http://insecure.example/3.mp3' },
        ],
      });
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
    expect(chapters).toHaveLength(3);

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
    expect(await c1.chapters()).toHaveLength(3);
    expect(ok.tokenCount()).toBe(2);

    const bad = fakeQf({ contentStatus: [401, 401] });
    const c2 = new QuranClient(CFG, { fetch: bad.fetchFn, sleep: noSleep });
    await expect(c2.chapters()).rejects.toMatchObject({ code: 'auth_failed' });
  });

  it('retries 429/5xx with a bounded number of attempts', async () => {
    const flaky = fakeQf({ contentStatus: [503, 429] });
    expect(await new QuranClient(CFG, { fetch: flaky.fetchFn, sleep: noSleep }).chapters()).toHaveLength(3);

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
    expect(c).toMatchObject({ clientId: 'a', env: 'prelive', scopes: ['content.quran.read', 'content.audio.read', 'content.translations.read', 'content.tafsirs.read'] });
    expect(loadQuranConfig({ QURAN_FOUNDATION_CLIENT_ID: 'a', QURAN_FOUNDATION_CLIENT_SECRET: 'b', QURAN_FOUNDATION_ENV: 'production', QURAN_FOUNDATION_SCOPES: 'content' })!)
      .toMatchObject({ env: 'production', scopes: ['content'] });
    expect(() => loadQuranConfig({ QURAN_FOUNDATION_CLIENT_ID: 'a', QURAN_FOUNDATION_CLIENT_SECRET: 'b', QURAN_FOUNDATION_ENV: 'staging' })).toThrow();
  });
});

describe('Quran text helpers', () => {
  it('turns translation/tafsir HTML into plain text and drops footnote markers', () => {
    expect(htmlToText('<p>الحمد لله<sup foot_note=9>1</sup></p><p>رب &amp; العالمين</p>')).toBe('الحمد لله\nرب & العالمين');
    expect(htmlToText('<script>alert(1)</script>نص')).toBe('نص');
  });

  it('normalizes Arabic and Kurdish spellings for search', () => {
    expect(normalizeSearch('سورة الفاتحة')).toBe(normalizeSearch('الفاتحه'));
    expect(normalizeSearch('يَسٓ')).toBe('يس');
    expect(normalizeSearch('یاسین')).toBe(normalizeSearch('ياسين'));
    expect(normalizeSearch('٣٦')).toBe('36');
    expect(normalizeSearch('Al-Baqarah')).toBe('albaqarah');
  });
});

describe('Quran Foundation keys entered in the admin panel', () => {
  const master = [{ version: 1, key: crypto.getRandomValues(new Uint8Array(32)) }];
  async function stored(environment: 'production' | 'development' = 'development'): Promise<StoredQuranCredentials> {
    const integration_id = '0d6f6a8e-1111-4c0e-9e0e-000000000001';
    const enc = async (kind: string, value: string) => {
      const e = await encryptSecret(master, value, credentialAad(integration_id, kind));
      return { ciphertext: e.ciphertext, iv: e.iv, key_version: e.keyVersion, hint: secretHint(value) };
    };
    return {
      integration_id,
      environment,
      scopes: null,
      enabled: true,
      credentials: { client_id: await enc('client_id', 'panel-client'), client_secret: await enc('client_secret', 'panel-secret') },
    };
  }

  it('decrypts panel-entered keys; they take precedence over env vars', async () => {
    const s = await stored();
    const fromPanel = await resolveQuranSetup({ env: {}, masterKeys: master, loadStored: async () => s });
    expect(fromPanel).toMatchObject({ state: 'ready', source: 'panel', config: { clientId: 'panel-client', clientSecret: 'panel-secret', env: 'prelive' } });
    if (fromPanel.state === 'ready') expect(fromPanel.config.scopes).toContain('content.tafsirs.read');

    const env = { QURAN_FOUNDATION_CLIENT_ID: 'env-client', QURAN_FOUNDATION_CLIENT_SECRET: 'env-secret' };
    const both = await resolveQuranSetup({ env, masterKeys: master, loadStored: async () => s });
    expect(both).toMatchObject({ state: 'ready', source: 'panel', config: { clientId: 'panel-client' } });

    const envOnly = await resolveQuranSetup({ env, masterKeys: master, loadStored: async () => ({ ...s, credentials: {} }) });
    expect(envOnly).toMatchObject({ state: 'ready', source: 'env', config: { clientId: 'env-client' } });
  });

  it('needs IQC_MASTER_KEYS, and a wrong key fails closed without leaking anything', async () => {
    const s = await stored('production');
    expect(await resolveQuranSetup({ env: {}, masterKeys: [], loadStored: async () => s })).toEqual({ state: 'needs_master_key' });
    const wrong = [{ version: 1, key: crypto.getRandomValues(new Uint8Array(32)) }];
    const r = await resolveQuranSetup({ env: {}, masterKeys: wrong, loadStored: async () => s });
    expect(r.state).toBe('invalid');
    expect(JSON.stringify(r)).not.toMatch(/panel-secret|panel-client/);
    expect(await resolveQuranSetup({ env: {}, masterKeys: master, loadStored: async () => null })).toEqual({ state: 'off' });
  });

  it('provider keeps one client (and token) until the keys change', async () => {
    let s = await stored();
    let t = 0;
    const provider = new QuranProvider(() => resolveQuranSetup({ env: {}, masterKeys: master, loadStored: async () => s }), 1000, () => t);
    const a = await provider.get();
    expect(await provider.get()).toBe(a);
    s = { ...s, environment: 'production' };
    t = 5000;
    const b = await provider.get();
    expect(b).not.toBe(a);
    expect(b!.env).toBe('production');
  });

  it('falls back to text+audio scopes when translations/tafsir are not granted', async () => {
    const qf = fakeQf({ rejectScope: 'content.translations.read' });
    const client = new QuranClient({ ...CFG, scopes: ['content.quran.read', 'content.audio.read', 'content.translations.read', 'content.tafsirs.read'] }, { fetch: qf.fetchFn, sleep: noSleep });
    expect(await client.chapters()).toHaveLength(3);
    expect(client.grantedScopes).toEqual(['content.quran.read', 'content.audio.read']);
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
  let kurdishId: string;
  let tafsirId: string;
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
    const [k] = await ctx.sql<{ id: string }>(
      `insert into public.quran_resources (kind, external_id, name, author_name, language, is_default)
       values ('translation', 81, 'Kurdish (Sorani)', 'Muhammad Saleh Bamoki', 'kurdish', true) returning id`,
    );
    kurdishId = k!.id;
    const [t] = await ctx.sql<{ id: string }>(
      `insert into public.quran_resources (kind, external_id, name, language, is_default) values ('tafsir', 16, 'التفسير الميسر', 'arabic', true) returning id`,
    );
    tafsirId = t!.id;
    await ctx.sql(`insert into public.quran_resources (kind, external_id, name, language, is_enabled) values ('tafsir', 14, 'Disabled', 'arabic', false)`);
  });
  afterAll(async () => {
    await ctx.sql(`update public.quran_reciters set external_id = null`);
    await ctx.sql(`delete from public.quran_resources`);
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
    expect(body.chapters[0]).toEqual({ number: 1, name_ar: 'الفاتحة', name_en: 'Al-Fatihah', name_ku: 'فاتیحە', verses: 7, place: 'makkah' });
    expect(body.translations).toEqual([
      { id: kurdishId, name: 'Kurdish (Sorani) — الكوردية', title: 'Kurdish (Sorani)', author: 'Muhammad Saleh Bamoki', language: 'kurdish', language_label: 'الكوردية', is_default: true },
    ]);
    expect(body.tafsirs.map((t: { title: string }) => t.title)).toEqual(['التفسير الميسر']);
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

  it('adds the chosen translation (Kurdish) as plain text next to the unchanged Quran text', async () => {
    const api = apiWith(new QuranClient(CFG, { fetch: fakeQf().fetchFn }));
    const { status, body } = await read(await api.quranChapter(get('/api/v1/quran/chapters/1?translation=default', { token })));
    expect(status).toBe(200);
    expect(body.translation).toEqual({ id: kurdishId, name: 'Kurdish (Sorani)', language: 'kurdish' });
    expect(body.verses[0]).toEqual({ key: '1:1', text: FATIHA_1, translation: 'بە ناوی خوای بەخشندەی میهرەبان' });
    expect((await read(await api.quranChapter(get(`/api/v1/quran/chapters/1?translation=${alafasyId}`, { token })))).status).toBe(404);
  });

  it('tafsir of one ayah, only from enabled tafsirs, with verse validation', async () => {
    const api = apiWith(new QuranClient(CFG, { fetch: fakeQf().fetchFn }));
    const { status, body } = await read(await api.quranTafsir(get(`/api/v1/quran/tafsir?tafsir=${tafsirId}&verse=2:255`, { token })));
    expect(status).toBe(200);
    expect(body).toMatchObject({ verse: '2:255', tafsir: { name: 'التفسير الميسر' }, text: 'تفسير\nمعنى "الآية"' });
    expect((await read(await api.quranTafsir(get('/api/v1/quran/tafsir?verse=2:255', { token })))).status).toBe(200); // default
    expect((await read(await api.quranTafsir(get('/api/v1/quran/tafsir?verse=115:1', { token })))).status).toBe(400);
    expect((await read(await api.quranTafsir(get('/api/v1/quran/tafsir?verse=1:x', { token })))).status).toBe(400);
  });

  it('search finds surahs by Arabic/Kurdish/English name or number, and linked reciters', async () => {
    const api = apiWith(new QuranClient(CFG, { fetch: fakeQf().fetchFn }));
    const find = async (q: string) => (await read(await api.quranSearch(get(`/api/v1/quran/search?q=${encodeURIComponent(q)}`, { token })))).body;
    expect((await find('سورة الفاتحه')).surahs.map((s: { number: number }) => s.number)).toEqual([1]);
    expect((await find('یاسین')).surahs.map((s: { number: number }) => s.number)).toEqual([36]);
    expect((await find('baqara')).surahs.map((s: { number: number }) => s.number)).toEqual([2]);
    expect((await find('٣٦')).surahs.map((s: { number: number }) => s.number)).toEqual([36]);
    const r = await find('العفاسي');
    expect(r.reciters.map((x: { id: string }) => x.id)).toEqual([alafasyId]);
    expect((await find('فارس')).reciters).toEqual([]); // not linked → not offered
    expect((await read(await api.quranSearch(get('/api/v1/quran/search?q=%20', { token })))).status).toBe(400);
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

  it('all surahs of one reciter in one call (Android Auto), https only, sorted and cached', async () => {
    const qf = fakeQf();
    const api = apiWith(new QuranClient(CFG, { fetch: qf.fetchFn }));
    const ok = await read(await api.quranAudioAll(get(`/api/v1/quran/audio/all?reciter=${alafasyId}`, { token })));
    expect(ok.status).toBe(200);
    expect(ok.body.items).toEqual([
      { chapter: 1, url: 'https://download.quranicaudio.com/qdc/7/1.mp3', duration_ms: 50_000 },
      { chapter: 2, url: 'https://download.quranicaudio.com/qdc/7/2.mp3', duration_ms: null },
    ]);
    await api.quranAudioAll(get(`/api/v1/quran/audio/all?reciter=${alafasyId}`, { token }));
    expect(qf.calls.filter((c) => /\/chapter_recitations\/\d+$/.test(new URL(c.url).pathname)).length).toBe(1);
    expect((await read(await api.quranAudioAll(get(`/api/v1/quran/audio/all?reciter=${unlinkedId}`, { token })))).status).toBe(404);
    expect((await read(await api.quranAudioAll(get(`/api/v1/quran/audio/all?reciter=${alafasyId}`)))).status).toBe(401);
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
