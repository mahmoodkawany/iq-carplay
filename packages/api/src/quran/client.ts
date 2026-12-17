/**
 * Quran Foundation Content API client (server only).
 *
 * - OAuth2 Client Credentials: HTTP Basic client_id:client_secret against
 *   {auth}/oauth2/token. Tokens last ~1 h and have no refresh token, so the
 *   token is cached and re-requested shortly before expiry (single flight).
 * - Every content call sends x-auth-token + x-client-id.
 * - 401 → drop the cached token, fetch a new one, retry once.
 * - 429 / 5xx → bounded exponential backoff with jitter, then give up.
 * - Hosts are fixed per environment and paths are validated, so nothing that
 *   comes from a request or the database can point this client elsewhere.
 * - The client secret and tokens are never logged or returned.
 *
 * Quran text is passed through untouched: admins cannot edit it.
 */

export type QuranEnv = 'prelive' | 'production';

export const QURAN_HOSTS: Record<QuranEnv, { auth: string; api: string }> = {
  prelive: { auth: 'https://prelive-oauth2.quran.foundation', api: 'https://apis-prelive.quran.foundation' },
  production: { auth: 'https://oauth2.quran.foundation', api: 'https://apis.quran.foundation' },
};

/** Granular scopes for new backend apps: text, chapter audio, translations, tafsir. */
export const DEFAULT_QURAN_SCOPES = ['content.quran.read', 'content.audio.read', 'content.translations.read', 'content.tafsirs.read'];
/** If a client was not granted every scope above, the token is requested again with these. */
export const CORE_QURAN_SCOPES = ['content.quran.read', 'content.audio.read'];

export interface QuranConfig {
  clientId: string;
  clientSecret: string;
  env: QuranEnv;
  scopes: string[];
}

type Env = Record<string, string | undefined>;

/** Returns null when the credentials are not set (the Quran section is then unavailable). */
export function loadQuranConfig(env: Env = process.env): QuranConfig | null {
  const clientId = env.QURAN_FOUNDATION_CLIENT_ID?.trim();
  const clientSecret = env.QURAN_FOUNDATION_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const rawEnv = (env.QURAN_FOUNDATION_ENV?.trim() || 'prelive').toLowerCase();
  if (rawEnv !== 'prelive' && rawEnv !== 'production') {
    throw new Error('QURAN_FOUNDATION_ENV must be "prelive" or "production"');
  }
  const scopes = (env.QURAN_FOUNDATION_SCOPES?.trim() || DEFAULT_QURAN_SCOPES.join(' '))
    .split(/[\s,]+/)
    .filter(Boolean);
  if (!scopes.every((s) => /^[a-z][a-z._]{1,60}$/.test(s))) throw new Error('QURAN_FOUNDATION_SCOPES: invalid scope name');
  return { clientId, clientSecret, env: rawEnv, scopes };
}

export type QuranErrorCode = 'auth_failed' | 'invalid_scope' | 'not_found' | 'rate_limited' | 'upstream' | 'timeout' | 'bad_request';

export class QuranError extends Error {
  constructor(
    readonly code: QuranErrorCode,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'QuranError';
  }
}

export interface QuranChapter {
  id: number;
  name_arabic: string;
  name_simple: string;
  verses_count: number;
  revelation_place: string;
  translated_name?: { name: string; language_name: string } | null;
}

export interface QuranResourceInfo {
  id: number;
  name: string;
  author_name: string | null;
  slug?: string | null;
  language_name: string;
  translated_name?: { name: string; language_name: string } | null;
}

export interface QuranResourceText {
  verse_key: string;
  text: string;
  resource_id?: number;
}

export interface QuranVerse {
  id: number;
  verse_key: string;
  text_uthmani: string;
}

export interface QuranChapterReciter {
  id: number;
  reciter_id: number | null;
  name: string;
  beta?: boolean;
  style?: { name: string | null; language_name: string } | null;
  qirat?: { name: string | null; language_name: string } | null;
  translated_name?: { name: string; language_name: string } | null;
}

export interface QuranChapterAudio {
  id: number;
  chapter_id: number;
  file_size: number;
  format: string;
  audio_url: string;
  duration?: number | null;
}

interface ClientOptions {
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}

const PATH_RE = /^\/[a-z0-9_]+(\/[a-z0-9_]+)*$/;

export class QuranClient {
  private token: { value: string; expiresAt: number } | null = null;
  private pending: Promise<string> | null = null;
  private readonly fetch: typeof fetch;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    readonly config: QuranConfig,
    opts: ClientOptions = {},
  ) {
    this.fetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
    this.now = opts.now ?? Date.now;
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.maxRetries = opts.maxRetries ?? 2;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  get env(): QuranEnv {
    return this.config.env;
  }

  /** Current app access token, fetched once and reused until ~1 minute before expiry. */
  async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt - 60_000 > this.now()) return this.token.value;
    this.pending ??= this.requestToken().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  /** Scopes actually granted (after a possible fallback to the core set). */
  grantedScopes: string[] | null = null;

  private async requestToken(): Promise<string> {
    try {
      return await this.requestTokenWith(this.grantedScopes ?? this.config.scopes);
    } catch (e) {
      const core = CORE_QURAN_SCOPES;
      const tried = this.grantedScopes ?? this.config.scopes;
      if (e instanceof QuranError && e.code === 'invalid_scope' && tried.join(' ') !== core.join(' ') && tried.length > core.length) {
        return this.requestTokenWith(core);
      }
      throw e;
    }
  }

  private async requestTokenWith(scopes: string[]): Promise<string> {
    const { auth } = QURAN_HOSTS[this.config.env];
    const basic = btoa(`${this.config.clientId}:${this.config.clientSecret}`);
    const body = new URLSearchParams({ grant_type: 'client_credentials', scope: scopes.join(' ') });
    const res = await this.send(`${auth}/oauth2/token`, {
      method: 'POST',
      headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: body.toString(),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      if (err.error === 'invalid_scope') {
        throw new QuranError('invalid_scope', res.status, `Quran Foundation rejected scope "${scopes.join(' ')}"`);
      }
      throw new QuranError('auth_failed', res.status, `Quran Foundation token request failed (${res.status}${err.error ? ` ${err.error}` : ''})`);
    }
    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) throw new QuranError('auth_failed', 502, 'Quran Foundation token response has no access_token');
    this.token = { value: data.access_token, expiresAt: this.now() + (data.expires_in ?? 3600) * 1000 };
    this.grantedScopes = scopes;
    return data.access_token;
  }

  /** GET {api}/content/api/v4{path}. Only fixed paths built in this file reach here. */
  async get<T>(path: string, query: Record<string, string | number | boolean> = {}): Promise<T> {
    if (!PATH_RE.test(path)) throw new QuranError('bad_request', 400, `invalid path ${path}`);
    const url = new URL(`${QURAN_HOSTS[this.config.env].api}/content/api/v4${path}`);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));

    let retried401 = false;
    for (let attempt = 0; ; attempt++) {
      const token = await this.accessToken();
      const res = await this.send(url.toString(), {
        method: 'GET',
        headers: { 'x-auth-token': token, 'x-client-id': this.config.clientId, accept: 'application/json' },
      });
      if (res.ok) return (await res.json()) as T;

      if (res.status === 401 && !retried401) {
        retried401 = true;
        this.token = null;
        continue;
      }
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < this.maxRetries) {
        await this.sleep(Math.min(4000, 300 * 2 ** attempt) + Math.floor(Math.random() * 200));
        continue;
      }
      if (res.status === 404) throw new QuranError('not_found', 404, `not found: ${path}`);
      if (res.status === 403) throw new QuranError('invalid_scope', 403, `forbidden (missing scope?): ${path}`);
      if (res.status === 429) throw new QuranError('rate_limited', 429, 'Quran Foundation rate limit');
      if (res.status === 401) throw new QuranError('auth_failed', 401, 'Quran Foundation rejected the access token');
      throw new QuranError('upstream', res.status, `Quran Foundation error ${res.status}`);
    }
  }

  private async send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (e) {
      const name = (e as Error).name;
      if (name === 'TimeoutError' || name === 'AbortError') throw new QuranError('timeout', 504, 'Quran Foundation timed out');
      throw new QuranError('upstream', 502, 'Quran Foundation unreachable');
    }
  }

  // ---- typed helpers ---------------------------------------------------------

  async chapters(language = 'ar'): Promise<QuranChapter[]> {
    const r = await this.get<{ chapters: QuranChapter[] }>('/chapters', { language });
    return r.chapters;
  }

  /** Full Uthmani text of one surah, verse by verse, exactly as returned. */
  async chapterText(chapter: number): Promise<QuranVerse[]> {
    assertChapter(chapter);
    const r = await this.get<{ verses: QuranVerse[] }>('/quran/verses/uthmani', { chapter_number: chapter });
    return r.verses;
  }

  /** Chapter (whole-surah) reciters. Their ids are what quran_reciters.external_id stores. */
  async chapterReciters(language = 'ar'): Promise<QuranChapterReciter[]> {
    const r = await this.get<{ reciters: QuranChapterReciter[] }>('/resources/chapter_reciters', { language });
    return r.reciters;
  }

  /** Translation catalog (names localized to `language` when available). */
  async translationsCatalog(language = 'ar'): Promise<QuranResourceInfo[]> {
    const r = await this.get<{ translations: QuranResourceInfo[] }>('/resources/translations', { language });
    return r.translations;
  }

  async tafsirsCatalog(language = 'ar'): Promise<QuranResourceInfo[]> {
    const r = await this.get<{ tafsirs: QuranResourceInfo[] }>('/resources/tafsirs', { language });
    return r.tafsirs;
  }

  /** One translation for a whole surah, keyed by verse (text may contain light HTML). */
  async chapterTranslation(translationId: number, chapter: number): Promise<QuranResourceText[]> {
    assertResource(translationId);
    assertChapter(chapter);
    const r = await this.get<{ translations: QuranResourceText[] }>(`/quran/translations/${translationId}`, {
      chapter_number: chapter,
      fields: 'verse_key',
    });
    return r.translations;
  }

  /** Tafsir of one ayah (may contain HTML). */
  async verseTafsir(tafsirId: number, verseKey: string): Promise<QuranResourceText | null> {
    assertResource(tafsirId);
    if (!/^\d{1,3}:\d{1,3}$/.test(verseKey)) throw new QuranError('bad_request', 400, 'invalid verse key');
    const r = await this.get<{ tafsirs: QuranResourceText[] }>(`/quran/tafsirs/${tafsirId}`, { verse_key: verseKey, fields: 'verse_key' });
    return r.tafsirs?.[0] ?? null;
  }

  async chapterAudio(chapterReciterId: number, chapter: number): Promise<QuranChapterAudio> {
    assertChapter(chapter);
    if (!Number.isInteger(chapterReciterId) || chapterReciterId < 1) throw new QuranError('bad_request', 400, 'invalid reciter id');
    const r = await this.get<{ audio_file: QuranChapterAudio }>(`/chapter_recitations/${chapterReciterId}/${chapter}`);
    if (!r.audio_file?.audio_url?.startsWith('https://')) throw new QuranError('upstream', 502, 'audio response without https url');
    return r.audio_file;
  }

  /** Every surah of one reciter in a single call (used to prepare the Android Auto catalogue). */
  async reciterAudioFiles(chapterReciterId: number): Promise<QuranChapterAudio[]> {
    if (!Number.isInteger(chapterReciterId) || chapterReciterId < 1) throw new QuranError('bad_request', 400, 'invalid reciter id');
    const r = await this.get<{ audio_files?: QuranChapterAudio[] }>(`/chapter_recitations/${chapterReciterId}`);
    return (r.audio_files ?? []).filter(
      (f) => Number.isInteger(f.chapter_id) && f.chapter_id >= 1 && f.chapter_id <= 114 && typeof f.audio_url === 'string' && f.audio_url.startsWith('https://'),
    );
  }
}

function assertResource(id: number) {
  if (!Number.isInteger(id) || id < 1) throw new QuranError('bad_request', 400, 'invalid resource id');
}

function assertChapter(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > 114) throw new QuranError('bad_request', 400, 'chapter must be 1..114');
}

/** Small in-memory TTL cache (per server instance). */
export class TtlCache<V> {
  private readonly map = new Map<string, { value: V; until: number }>();
  constructor(
    private readonly maxEntries = 500,
    private readonly now: () => number = Date.now,
  ) {}
  get(key: string): V | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.until <= this.now()) {
      this.map.delete(key);
      return undefined;
    }
    return hit.value;
  }
  set(key: string, value: V, ttlSeconds: number) {
    if (ttlSeconds <= 0) return;
    if (this.map.size >= this.maxEntries) this.map.delete(this.map.keys().next().value!);
    this.map.set(key, { value, until: this.now() + ttlSeconds * 1000 });
  }
}
