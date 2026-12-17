import { createClient } from '@supabase/supabase-js';
import { loadConfig } from './config';
import { createApi, type IQCarPlayApi } from './http/handlers';
import { bearerToken } from './http/respond';
import { verifyPlayIntegrity } from './integrity/play-integrity';
import { loadQuranConfig, QuranClient } from './quran/client';
import { SupabaseLicensingRepository } from './repo/supabase';

/**
 * Production wiring (Supabase + env). Used by the Next.js route handlers in
 * apps/admin/app/api/v1/**. Created once per server instance.
 */
let instance: Promise<IQCarPlayApi> | null = null;

export function getServerApi(env: Record<string, string | undefined> = process.env): Promise<IQCarPlayApi> {
  instance ??= build(env).catch((err) => {
    instance = null;
    throw err;
  });
  return instance;
}

async function build(env: Record<string, string | undefined>): Promise<IQCarPlayApi> {
  const config = await loadConfig(env);
  const url = required(env, 'NEXT_PUBLIC_SUPABASE_URL');
  const secretKey = required(env, 'SUPABASE_SECRET_KEY');
  const publishableKey = required(env, 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');

  const repo = new SupabaseLicensingRepository(url, secretKey, publishableKey);
  const authClient = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const quranConfig = loadQuranConfig(env);

  return createApi({
    config,
    repo,
    quran: quranConfig ? new QuranClient(quranConfig) : null,
    async authenticateAdmin(req) {
      const token = bearerToken(req);
      if (!token) return null;
      const { data, error } = await authClient.auth.getUser(token);
      if (error || !data.user) return null;
      return { userId: data.user.id, accessToken: token };
    },
    verifyIntegrity: config.playIntegrity
      ? (token, requestHash) => verifyPlayIntegrity(config.playIntegrity!, token, requestHash)
      : undefined,
  });
}

function required(env: Record<string, string | undefined>, name: string): string {
  const v = env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}
