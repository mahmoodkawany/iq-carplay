import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { resolveSupabaseSecretKey } from '@iq-carplay/api/secret-key';

export function supabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('Supabase is not configured (NEXT_PUBLIC_SUPABASE_URL / PUBLISHABLE_KEY)');
  return { url, key };
}

/** Supabase client bound to the signed-in admin's session cookies (RLS applies). */
export async function createSupabaseServer() {
  const { url, key } = supabaseEnv();
  const cookieStore = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // called from a Server Component: the proxy refreshes the session instead
        }
      },
    },
  });
}

/**
 * Service-role client. SERVER ONLY, used for the few operations that need it
 * (creating admin login accounts). Returns null when no secret key is available
 * (neither SUPABASE_SECRET_KEY nor the iqc-server-key Edge Function).
 */
export async function createSupabaseService() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return null;
  let secret: string;
  try {
    secret = await resolveSupabaseSecretKey();
  } catch {
    return null;
  }
  return createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}
