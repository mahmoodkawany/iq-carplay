import { afterEach, describe, expect, it, vi } from 'vitest';

const base = { NEXT_PUBLIC_SUPABASE_URL: 'https://ref.supabase.co/', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' };

// Fresh module per test: the fetched key is cached at module level.
async function load() {
  vi.resetModules();
  return import('../src/secret-key');
}

afterEach(() => vi.unstubAllGlobals());

describe('resolveSupabaseSecretKey', () => {
  it('prefers SUPABASE_SECRET_KEY and never calls the Edge Function', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const m = await load();
    await expect(m.resolveSupabaseSecretKey({ ...base, SUPABASE_SECRET_KEY: ' sb_secret_direct ', IQC_KEY_BOOTSTRAP_TOKEN: 't' })).resolves.toBe('sb_secret_direct');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches once from iqc-server-key with the bootstrap token and caches it', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, key: 'sb_secret_fetched' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const m = await load();
    const env = { ...base, IQC_KEY_BOOTSTRAP_TOKEN: 'tok' };
    await expect(m.resolveSupabaseSecretKey(env)).resolves.toBe('sb_secret_fetched');
    await expect(m.resolveSupabaseSecretKey(env)).resolves.toBe('sb_secret_fetched');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://ref.supabase.co/functions/v1/iqc-server-key');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['x-iqc-bootstrap']).toBe('tok');
  });

  it('retries after a failure and never leaks the response body', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, key: 'should-not-leak' }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, key: 'sb_secret_ok' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const m = await load();
    const env = { ...base, IQC_KEY_BOOTSTRAP_TOKEN: 'tok' };
    const err = await m.resolveSupabaseSecretKey(env).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain('HTTP 401');
    expect((err as Error).message).not.toContain('should-not-leak');
    await expect(m.resolveSupabaseSecretKey(env)).resolves.toBe('sb_secret_ok');
  });

  it('reports the missing variable when no source is configured', async () => {
    const m = await load();
    expect(m.hasSupabaseSecretKeySource(base)).toBe(false);
    expect(m.hasSupabaseSecretKeySource({ ...base, IQC_KEY_BOOTSTRAP_TOKEN: 'tok' })).toBe(true);
    await expect(m.resolveSupabaseSecretKey(base)).rejects.toThrow('Missing environment variable SUPABASE_SECRET_KEY');
  });
});
