import type { SupabaseClient } from '@supabase/supabase-js';
import { languageRank } from '@iq-carplay/shared';
import { QuranError, type QuranChapterReciter, type QuranClient, type QuranResourceInfo } from './client';

/**
 * Keeps our Quran catalogue in step with Quran Foundation, so the app has every
 * chapter reciter (with audio) and every translation and tafsir language without
 * anyone linking them by hand in the admin panel.
 *
 * - Existing reciters are linked to their Quran Foundation id by name; admin
 *   choices (enabled flag, names, order) are never overwritten.
 * - Reciters, translations and tafsirs we don't have yet are added, enabled.
 * - The Arabic "Muyassar" tafsir becomes the default tafsir if none is set.
 * Only catalogue metadata is stored: Quran text, translations and audio are
 * still fetched from Quran Foundation on demand.
 */

// ---------------------------------------------------------------------------
// Reciters
// ---------------------------------------------------------------------------
export interface OurReciterRow {
  id: string;
  external_id: number | null;
  name_en: string;
  style: string | null;
  sort_order: number;
}

export interface ReciterInsert {
  external_id: number;
  name_ar: string;
  name_en: string;
  style: string | null;
  sort_order: number;
  is_enabled: true;
}

export interface ReciterPlan {
  links: { id: string; external_id: number; style: string | null }[];
  inserts: ReciterInsert[];
}

const STOP = new Set(['al', 'el', 'ash', 'as', 'ad', 'ar', 'an', 'at', 'az', 'bin', 'ibn', 'abu', 'abd', 'abdul', 'abdur', 'abdel', 'sheikh', 'shaikh']);

/** Name tokens with transliteration noise removed ("al-`Afasy" → "afasy", "AbdulSamad" → "samad"). */
function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z\s-]/g, '')
    .split(/[\s-]+/)
    .map((t) => (/^(abdul|abdur|abdel)./.test(t) ? t.slice(5) : t))
    .map((t) => (t.length >= 6 && t.startsWith('al') ? t.slice(2) : t))
    .filter((t) => t.length >= 2 && !STOP.has(t));
}

/** Consonant skeleton: survives spelling variants (Dosari/Dossary, Ghamdi/Ghamidi, Afasy/Afasi). */
const skeleton = (t: string) => t.replace(/[aeiouy]/g, '').replace(/(.)\1+/g, '$1');

/** Does a Quran Foundation reciter name refer to the same person as ours? */
export function sameReciter(ours: string, theirs: string): boolean {
  const a = nameTokens(ours).map(skeleton).filter(Boolean);
  const b = new Set(nameTokens(theirs).map(skeleton).filter(Boolean));
  const first = a[0];
  const surname = a[a.length - 1];
  if (first === undefined || surname === undefined || b.size === 0) return false;
  if (!b.has(surname)) return false;
  // a short skeleton alone is too weak: then the first name must match as well
  return surname.length >= 3 || (a.length > 1 && b.has(first));
}

const STYLE_AR: Record<string, string> = { murattal: 'مرتل', mujawwad: 'مجوّد', muallim: 'معلّم' };
const QIRAT_AR: Record<string, string> = {
  warsh: 'رواية ورش', qaloon: 'رواية قالون', qalun: 'رواية قالون', shuba: 'رواية شعبة', shubah: 'رواية شعبة',
  duri: 'رواية الدوري', aldduri: 'رواية الدوري', susi: 'رواية السوسي', bazzi: 'رواية البزي', qunbul: 'رواية قنبل',
};

export function reciterStyleLabel(r: Pick<QuranChapterReciter, 'style' | 'qirat'>): string | null {
  const parts: string[] = [];
  const style = r.style?.name?.trim();
  if (style) parts.push(STYLE_AR[style.toLowerCase().replace(/[^a-z]/g, '')] ?? style);
  const qirat = r.qirat?.name?.trim();
  if (qirat && !/hafs/i.test(qirat)) parts.push(QIRAT_AR[qirat.toLowerCase().replace(/[^a-z]/g, '')] ?? qirat);
  return parts.length ? parts.join(' · ') : null;
}

const arabicName = (r: { name: string; translated_name?: { name: string; language_name: string } | null }) =>
  (r.translated_name?.language_name === 'arabic' && r.translated_name.name.trim()) || r.name.trim();

export function planReciters(ours: OurReciterRow[], remote: QuranChapterReciter[]): ReciterPlan {
  const taken = new Set(ours.map((o) => o.external_id).filter((id): id is number => id !== null));
  const valid = remote
    .filter((r) => Number.isInteger(r.id) && r.id > 0 && r.name?.trim())
    // stable order: complete recitations first, murattal before other styles of the same reciter
    .sort((x, y) => Number(!!x.beta) - Number(!!y.beta) || Number(!/murattal/i.test(x.style?.name ?? '')) - Number(!/murattal/i.test(y.style?.name ?? '')) || x.id - y.id);

  const links: ReciterPlan['links'] = [];
  for (const o of ours) {
    if (o.external_id !== null) continue;
    const match = valid.find((r) => !taken.has(r.id) && sameReciter(o.name_en, r.name));
    if (!match) continue;
    taken.add(match.id);
    links.push({ id: o.id, external_id: match.id, style: o.style ?? reciterStyleLabel(match) });
  }

  let order = Math.max(0, ...ours.map((o) => o.sort_order));
  const inserts: ReciterInsert[] = valid
    .filter((r) => !taken.has(r.id))
    .sort((x, y) => Number(!!x.beta) - Number(!!y.beta) || arabicName(x).localeCompare(arabicName(y), 'ar'))
    .map((r) => ({
      external_id: r.id,
      name_ar: arabicName(r).slice(0, 200),
      name_en: r.name.trim().slice(0, 200),
      style: reciterStyleLabel(r),
      sort_order: (order += 10),
      is_enabled: true as const,
    }));
  return { links, inserts };
}

// ---------------------------------------------------------------------------
// Translations & tafsirs
// ---------------------------------------------------------------------------
export interface OurResourceRow {
  kind: 'translation' | 'tafsir';
  external_id: number;
  is_default: boolean;
}

export interface ResourceInsert {
  kind: 'translation' | 'tafsir';
  external_id: number;
  name: string;
  author_name: string | null;
  language: string;
  is_enabled: true;
  is_default: false;
  sort_order: number;
}

const cleanLanguage = (l: string | null | undefined) =>
  (l ?? '').toLowerCase().replace(/[^a-z_ -]/g, '').trim().slice(0, 40).replace(/^(.)$/, '') || 'other';

export function planResources(
  kind: 'translation' | 'tafsir',
  ours: OurResourceRow[],
  remote: QuranResourceInfo[],
): { inserts: ResourceInsert[]; defaultExternalId: number | null } {
  const mine = ours.filter((o) => o.kind === kind);
  const have = new Set(mine.map((o) => o.external_id));
  const valid = remote.filter((r) => Number.isInteger(r.id) && r.id > 0 && (r.name?.trim() || r.translated_name?.name?.trim()));
  const sorted = [...valid].sort(
    (a, b) =>
      languageRank(a.language_name) - languageRank(b.language_name) ||
      cleanLanguage(a.language_name).localeCompare(cleanLanguage(b.language_name)) ||
      arabicName(a).localeCompare(arabicName(b), 'ar'),
  );
  const inserts: ResourceInsert[] = sorted
    .map((r, i) => ({ r, order: (i + 1) * 10 }))
    .filter(({ r }) => !have.has(r.id))
    .map(({ r, order }) => ({
      kind,
      external_id: r.id,
      name: arabicName(r).slice(0, 200),
      author_name: r.author_name?.trim().slice(0, 200) || null,
      language: cleanLanguage(r.language_name),
      is_enabled: true as const,
      is_default: false as const,
      sort_order: order,
    }));

  // Default tafsir: Arabic al-Muyassar, else the first Arabic one. Translations stay off by default.
  let defaultExternalId: number | null = null;
  if (kind === 'tafsir' && !mine.some((o) => o.is_default)) {
    const arabic = sorted.filter((r) => cleanLanguage(r.language_name) === 'arabic');
    const pick = arabic.find((r) => /muyassar/i.test(`${r.slug ?? ''} ${r.name}`) || /ميسر/.test(arabicName(r))) ?? arabic[0] ?? null;
    defaultExternalId = pick?.id ?? null;
  }
  return { inserts, defaultExternalId };
}

// ---------------------------------------------------------------------------
// Applying the plan
// ---------------------------------------------------------------------------
export interface QuranSyncSummary {
  /** Quran Foundation environment the catalogue came from (a change triggers a new sync) */
  env?: string;
  reciters_remote: number;
  reciters_linked: number;
  reciters_added: number;
  translations_remote: number;
  translations_added: number;
  tafsirs_remote: number;
  tafsirs_added: number;
  /** Catalogues Quran Foundation refused (e.g. a scope the client was not granted). */
  skipped: string[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any>;

function check<T>(r: { data: T; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
}

export async function syncQuranCatalog(q: QuranClient, db: Db): Promise<QuranSyncSummary> {
  const optional = <T>(p: Promise<T[]>, name: string, skipped: string[]) =>
    p.catch((e) => {
      if (e instanceof QuranError && (e.code === 'invalid_scope' || e.code === 'not_found')) {
        skipped.push(name);
        return [] as T[];
      }
      throw e;
    });
  const skipped: string[] = [];
  const [remoteReciters, translations, tafsirs] = await Promise.all([
    q.chapterReciters('ar'),
    optional(q.translationsCatalog('ar'), 'translations', skipped),
    optional(q.tafsirsCatalog('ar'), 'tafsirs', skipped),
  ]);

  // reciters
  const ours = check(await db.from('quran_reciters').select('id, external_id, name_en, style, sort_order'), 'quran_reciters') as OurReciterRow[];
  const plan = planReciters(ours, remoteReciters);
  for (const l of plan.links) {
    check(await db.from('quran_reciters').update({ external_id: l.external_id, style: l.style }).eq('id', l.id).is('external_id', null), 'link reciter');
  }
  if (plan.inserts.length) {
    check(await db.from('quran_reciters').upsert(plan.inserts, { onConflict: 'external_id', ignoreDuplicates: true }), 'add reciters');
  }

  // the default reciter must be one the app can play
  const settings = check(await db.from('quran_settings').select('default_reciter_id').maybeSingle(), 'quran_settings') as { default_reciter_id: string | null } | null;
  const playable = check(
    await db.from('quran_reciters').select('id').eq('is_enabled', true).not('external_id', 'is', null).order('sort_order').limit(1),
    'quran_reciters',
  ) as { id: string }[];
  if (settings && playable.length) {
    let ok = false;
    if (settings.default_reciter_id) {
      const cur = check(await db.from('quran_reciters').select('external_id, is_enabled').eq('id', settings.default_reciter_id).maybeSingle(), 'quran_reciters') as
        | { external_id: number | null; is_enabled: boolean }
        | null;
      ok = !!cur && cur.is_enabled && cur.external_id !== null;
    }
    const first = playable[0];
    if (!ok && first) check(await db.from('quran_settings').update({ default_reciter_id: first.id }).eq('id', true), 'default reciter');
  }

  // translations & tafsirs
  const res = check(await db.from('quran_resources').select('kind, external_id, is_default'), 'quran_resources') as OurResourceRow[];
  const counts = { translation: 0, tafsir: 0 };
  for (const [kind, remote] of [['translation', translations], ['tafsir', tafsirs]] as const) {
    if (!remote.length) continue;
    const { inserts, defaultExternalId } = planResources(kind, res, remote);
    if (inserts.length) {
      check(await db.from('quran_resources').upsert(inserts, { onConflict: 'kind,external_id', ignoreDuplicates: true }), `add ${kind}s`);
      counts[kind] = inserts.length;
    }
    if (defaultExternalId !== null) {
      check(await db.from('quran_resources').update({ is_default: true, is_enabled: true }).eq('kind', kind).eq('external_id', defaultExternalId), `default ${kind}`);
    }
  }

  return {
    env: q.env,
    reciters_remote: remoteReciters.length,
    reciters_linked: plan.links.length,
    reciters_added: plan.inserts.length,
    translations_remote: translations.length,
    translations_added: counts.translation,
    tafsirs_remote: tafsirs.length,
    tafsirs_added: counts.tafsir,
    skipped,
  };
}

// ---------------------------------------------------------------------------
// When to sync
// ---------------------------------------------------------------------------
export interface QuranSyncStatus {
  ran: boolean;
  ok: boolean;
  synced_at: string | null;
  attempted_at: string | null;
  error: string | null;
  summary: QuranSyncSummary | null;
}

export interface QuranCatalogSyncer {
  /** Syncs if never synced or stale; true when it just synced successfully. Cheap to call on every request. */
  ensureFresh(q: QuranClient): Promise<boolean>;
  /** Syncs now unless another attempt started within the last few minutes. */
  run(q: QuranClient): Promise<QuranSyncStatus>;
}

export function describeSyncError(e: unknown): string {
  if (e instanceof QuranError) return `quran_foundation_${e.code} (${e.status})`;
  return (e instanceof Error ? e.message : 'unknown').slice(0, 300);
}

export class QuranCatalogSync implements QuranCatalogSyncer {
  private lastCheck = 0;

  constructor(
    private readonly db: Db,
    private readonly onSynced: () => void,
    private readonly opts = { minIntervalMs: 10 * 60_000, maxAgeMs: 7 * 24 * 3600_000, checkEveryMs: 5 * 60_000 },
    private readonly now: () => number = Date.now,
  ) {}

  private async state(): Promise<Omit<QuranSyncStatus, 'ran' | 'ok'>> {
    const row = check(await this.db.from('quran_sync_state').select('synced_at, attempted_at, error, summary').maybeSingle(), 'quran_sync_state') as
      | { synced_at: string | null; attempted_at: string | null; error: string | null; summary: QuranSyncSummary | null }
      | null;
    return { synced_at: row?.synced_at ?? null, attempted_at: row?.attempted_at ?? null, error: row?.error ?? null, summary: row?.summary ?? null };
  }

  async run(q: QuranClient): Promise<QuranSyncStatus> {
    const startedAt = new Date(this.now()).toISOString();
    const cutoff = new Date(this.now() - this.opts.minIntervalMs).toISOString();
    // claim the slot atomically so concurrent instances don't all hit Quran Foundation
    const claimed = check(
      await this.db
        .from('quran_sync_state')
        .update({ attempted_at: startedAt })
        .eq('id', true)
        .or(`attempted_at.is.null,attempted_at.lt."${cutoff}"`)
        .select('id'),
      'quran_sync_state',
    ) as { id: boolean }[];
    if (!claimed.length) {
      const s = await this.state();
      return { ran: false, ok: !s.error && !!s.synced_at, ...s };
    }

    try {
      const summary = await syncQuranCatalog(q, this.db);
      const syncedAt = new Date(this.now()).toISOString();
      check(await this.db.from('quran_sync_state').update({ synced_at: syncedAt, error: null, summary }).eq('id', true), 'quran_sync_state');
      this.onSynced();
      return { ran: true, ok: true, synced_at: syncedAt, attempted_at: startedAt, error: null, summary };
    } catch (e) {
      const error = describeSyncError(e);
      await this.db.from('quran_sync_state').update({ error }).eq('id', true);
      const s = await this.state().catch(() => null);
      return { ran: true, ok: false, synced_at: s?.synced_at ?? null, attempted_at: startedAt, error, summary: s?.summary ?? null };
    }
  }

  async ensureFresh(q: QuranClient): Promise<boolean> {
    if (this.now() - this.lastCheck < this.opts.checkEveryMs) return false;
    this.lastCheck = this.now();
    const s = await this.state();
    const sameEnv = !s.summary?.env || s.summary.env === q.env;
    if (s.synced_at && sameEnv && this.now() - Date.parse(s.synced_at) < this.opts.maxAgeMs) return false;
    const r = await this.run(q);
    return r.ran && r.ok;
  }
}
