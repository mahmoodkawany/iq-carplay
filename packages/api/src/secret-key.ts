/**
 * Where the server gets the Supabase secret key from:
 *  1. SUPABASE_SECRET_KEY in the environment (pasted into Vercel), or
 *  2. the `iqc-server-key` Edge Function, which hands the project's own secret
 *     key to whoever presents IQC_KEY_BOOTSTRAP_TOKEN — so nobody has to copy the
 *     key out of the Supabase dashboard by hand.
 * The fetched key lives only in this server instance's memory.
 */
type Env = Record<string, string | undefined>;

let fetched: Promise<string> | null = null;

/** True when either source is configured (says nothing about whether the fetch will succeed). */
export function hasSupabaseSecretKeySource(env: Env = process.env): boolean {
  return Boolean(env.SUPABASE_SECRET_KEY?.trim() || (env.IQC_KEY_BOOTSTRAP_TOKEN?.trim() && env.NEXT_PUBLIC_SUPABASE_URL?.trim()));
}

export function resolveSupabaseSecretKey(env: Env = process.env): Promise<string> {
  const direct = env.SUPABASE_SECRET_KEY?.trim();
  if (direct) return Promise.resolve(direct);
  fetched ??= fetchFromEdgeFunction(env).catch((err) => {
    fetched = null;
    throw err;
  });
  return fetched;
}

async function fetchFromEdgeFunction(env: Env): Promise<string> {
  const token = env.IQC_KEY_BOOTSTRAP_TOKEN?.trim();
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!token || !url) throw new Error('Missing environment variable SUPABASE_SECRET_KEY');

  const publishable = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  let res: Response;
  try {
    res = await fetch(`${url.replace(/\/+$/, '')}/functions/v1/iqc-server-key`, {
      method: 'POST',
      headers: { 'x-iqc-bootstrap': token, ...(publishable ? { apikey: publishable } : {}) },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error('SUPABASE_SECRET_KEY: could not reach the iqc-server-key Edge Function');
  }
  // Never include the body in errors: on success it is the secret key itself.
  if (!res.ok) throw new Error(`SUPABASE_SECRET_KEY: iqc-server-key Edge Function returned HTTP ${res.status}`);
  const body = (await res.json().catch(() => null)) as { key?: unknown } | null;
  if (!body || typeof body.key !== 'string' || !body.key) throw new Error('SUPABASE_SECRET_KEY: iqc-server-key Edge Function returned no key');
  return body.key;
}
