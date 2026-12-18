import { credentialAad, decryptSecret, type MasterKey } from '../crypto/vault';
import { CORE_QURAN_SCOPES, DEFAULT_QURAN_SCOPES, loadQuranConfig, QuranClient, type QuranConfig } from './client';

/**
 * Where the Quran Foundation credentials come from:
 *  1. the admin panel, once keys are saved there: values encrypted with
 *     IQC_MASTER_KEYS in api_credentials (the database never holds plaintext) —
 *     so an admin can switch to production keys without touching Vercel;
 *  2. otherwise server env (QURAN_FOUNDATION_*).
 */

export const QURAN_INTEGRATION_KEY = 'quran_foundation';

export interface StoredCredential {
  ciphertext: string;
  iv: string;
  key_version: number;
  hint: string | null;
  saved_at?: string;
}

/** Shape returned by admin_get_api_credentials / the server-side query. */
export interface StoredQuranCredentials {
  integration_id: string;
  environment: 'production' | 'development';
  scopes: string | null;
  enabled: boolean;
  credentials: Partial<Record<'client_id' | 'client_secret', StoredCredential>>;
}

export type QuranSetupState =
  | { state: 'off' }
  | { state: 'needs_master_key' }
  | { state: 'invalid'; message: string }
  | {
      state: 'ready';
      source: 'env' | 'panel';
      config: QuranConfig;
      clientIdHint: string;
      secretHint: string | null;
      savedAt: string | null;
    };

const toEnv = (e: StoredQuranCredentials['environment']): QuranConfig['env'] => (e === 'development' ? 'prelive' : 'production');

function parseScopes(raw: string | null | undefined): string[] {
  const list = (raw ?? '').split(/[\s,]+/).filter((s) => /^[a-z][a-z._]{1,60}$/.test(s));
  return list.length ? list : DEFAULT_QURAN_SCOPES;
}

export async function resolveQuranSetup(opts: {
  env: Record<string, string | undefined>;
  masterKeys: MasterKey[];
  loadStored: () => Promise<StoredQuranCredentials | null>;
}): Promise<QuranSetupState> {
  const fromPanel = await resolvePanel(opts);
  if (fromPanel.state !== 'off') return fromPanel;
  try {
    const fromEnv = loadQuranConfig(opts.env);
    if (fromEnv) {
      return { state: 'ready', source: 'env', config: fromEnv, clientIdHint: `…${fromEnv.clientId.slice(-4)}`, secretHint: null, savedAt: null };
    }
  } catch (e) {
    return { state: 'invalid', message: (e as Error).message };
  }
  return { state: 'off' };
}

async function resolvePanel(opts: { masterKeys: MasterKey[]; loadStored: () => Promise<StoredQuranCredentials | null> }): Promise<QuranSetupState> {
  const stored = await opts.loadStored();
  const id = stored?.credentials.client_id;
  const secret = stored?.credentials.client_secret;
  if (!stored || !stored.enabled || !id || !secret) return { state: 'off' };
  if (opts.masterKeys.length === 0) return { state: 'needs_master_key' };

  try {
    const decrypt = (c: StoredCredential, kind: string) =>
      decryptSecret(opts.masterKeys, { ciphertext: c.ciphertext, iv: c.iv, keyVersion: c.key_version }, credentialAad(stored.integration_id, kind));
    const [clientId, clientSecret] = await Promise.all([decrypt(id, 'client_id'), decrypt(secret, 'client_secret')]);
    return {
      state: 'ready',
      source: 'panel',
      config: { clientId, clientSecret, env: toEnv(stored.environment), scopes: parseScopes(stored.scopes) },
      clientIdHint: id.hint ? `…${id.hint}` : '…',
      secretHint: secret.hint ? `…${secret.hint}` : null,
      savedAt: secret.saved_at ?? null,
    };
  } catch {
    // wrong/rotated master key or tampered row: never echo details
    return { state: 'invalid', message: 'stored credentials cannot be decrypted with the current IQC_MASTER_KEYS' };
  }
}

/**
 * Resolves the configuration at most once per `ttlMs` and keeps the same
 * QuranClient (and its cached token) while the configuration is unchanged.
 */
export class QuranProvider {
  private resolved: { at: number; state: QuranSetupState } | null = null;
  private client: { fingerprint: string; client: QuranClient } | null = null;

  constructor(
    private readonly resolve: () => Promise<QuranSetupState>,
    private readonly ttlMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  async setup(): Promise<QuranSetupState> {
    if (!this.resolved || this.now() - this.resolved.at > this.ttlMs) {
      this.resolved = { at: this.now(), state: await this.resolve() };
    }
    return this.resolved.state;
  }

  async get(): Promise<QuranClient | null> {
    const s = await this.setup();
    if (s.state !== 'ready') return null;
    const c = s.config;
    const fingerprint = [c.env, c.clientId, c.clientSecret, c.scopes.join(' ')].join('\u0000');
    if (this.client?.fingerprint !== fingerprint) this.client = { fingerprint, client: new QuranClient(c) };
    return this.client.client;
  }

  /** Forget the cached resolution (after the admin saves new credentials). */
  invalidate() {
    this.resolved = null;
  }
}

export { CORE_QURAN_SCOPES };
