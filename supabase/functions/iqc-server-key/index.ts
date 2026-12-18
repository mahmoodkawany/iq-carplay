// IQ CarPlay — server key bootstrap.
//
// Hands the project's secret API key to the admin server (Vercel) so nobody has
// to copy it from the Supabase dashboard into Vercel by hand. The caller must
// present IQC_KEY_BOOTSTRAP_TOKEN (set in Vercel only); this file holds just its
// SHA-256, which is safe to publish. Holding that token is equivalent to holding
// the secret key itself — treat it the same way.
//
// To rotate: generate a new random token, put its SHA-256 below, redeploy this
// function, then update IQC_KEY_BOOTSTRAP_TOKEN in Vercel and redeploy there.
//
// Deployed with verify_jwt = false (see supabase/config.toml): it does its own auth.

const TOKEN_SHA256 = '422b3fb3424c29fb8a56be61246b6ed29b6f2d1aa58c5376d05ade1adfdde165';

const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' };
const reply = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers });

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
const EXPECTED = hexToBytes(TOKEN_SHA256);

async function tokenMatches(token: string): Promise<boolean> {
  if (!token) return false;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  let diff = 0;
  for (let i = 0; i < EXPECTED.length; i++) diff |= digest[i] ^ EXPECTED[i];
  return diff === 0;
}

function projectSecretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    const key = keys['default'] ?? Object.values(keys)[0];
    if (key) return key;
  } catch {
    // fall through to the legacy key
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { ok: false });
  if (!(await tokenMatches(req.headers.get('x-iqc-bootstrap') ?? ''))) return reply(401, { ok: false });
  const key = projectSecretKey();
  if (!key) return reply(503, { ok: false, error: 'no_secret_key' });
  return reply(200, { ok: true, key });
});
