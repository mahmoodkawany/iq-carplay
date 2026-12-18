import { NewsFeeds } from './news';
import { WeatherService } from './weather';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadConfig } from './config';
import { createApi, type IQCarPlayApi } from './http/handlers';
import { bearerToken } from './http/respond';
import { verifyPlayIntegrity } from './integrity/play-integrity';
import { QURAN_INTEGRATION_KEY, QuranProvider, resolveQuranSetup, type StoredQuranCredentials } from './quran/provider';
import { QuranCatalogSync } from './quran/sync';
import { SupabaseLicensingRepository } from './repo/supabase';
import { resolveSupabaseSecretKey } from './secret-key';

/** One headline cache per serverless instance. */
const newsFeeds = new NewsFeeds();
const weatherService = new WeatherService();

export { hasSupabaseSecretKeySource, resolveSupabaseSecretKey } from './secret-key';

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
  const secretKey = await resolveSupabaseSecretKey(env);
  const publishableKey = required(env, 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');

  const repo = new SupabaseLicensingRepository(url, secretKey, publishableKey);
  const authClient = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // Quran Foundation: env vars win; otherwise the keys saved (encrypted) from the admin panel.
  const service = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const quran = new QuranProvider(() =>
    resolveQuranSetup({
      env,
      masterKeys: config.masterKeys,
      loadStored: () => loadStoredQuranCredentials(service),
    }),
  );

  // every reciter / translation / tafsir from Quran Foundation, refreshed weekly (and on first use)
  const quranCatalog = new QuranCatalogSync(service, () => repo.invalidateQuranCache());

  return createApi({
    config,
    repo,
    quran,
    quranCatalog,
    news: newsFeeds,
    weather: weatherService,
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

/** Server-side read of the encrypted Quran Foundation credentials (service role). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function loadStoredQuranCredentials(service: SupabaseClient<any>): Promise<StoredQuranCredentials | null> {
  const { data: integration, error } = await service
    .from('api_integrations')
    .select('id, environment, scopes, is_enabled')
    .eq('key', QURAN_INTEGRATION_KEY)
    .maybeSingle();
  if (error) throw new Error(`api_integrations: ${error.message}`);
  if (!integration) return null;
  const { data: rows, error: credErr } = await service
    .from('api_credentials')
    .select('kind, ciphertext, iv, key_version, hint, created_at')
    .eq('integration_id', integration.id)
    .eq('is_active', true);
  if (credErr) throw new Error(`api_credentials: ${credErr.message}`);
  const credentials: StoredQuranCredentials['credentials'] = {};
  for (const r of (rows ?? []) as { kind: string; ciphertext: string; iv: string; key_version: number; hint: string | null; created_at: string }[]) {
    if (r.kind === 'client_id' || r.kind === 'client_secret') {
      credentials[r.kind] = { ciphertext: r.ciphertext, iv: r.iv, key_version: r.key_version, hint: r.hint, saved_at: r.created_at };
    }
  }
  return {
    integration_id: integration.id as string,
    environment: integration.environment as StoredQuranCredentials['environment'],
    scopes: integration.scopes as string | null,
    enabled: integration.is_enabled as boolean,
    credentials,
  };
}

function required(env: Record<string, string | undefined>, name: string): string {
  const v = env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}
