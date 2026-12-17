'use server';

import { revalidatePath } from 'next/cache';
import { credentialAad, encryptSecret, loadMasterKeys, QURAN_INTEGRATION_KEY, secretHint } from '@iq-carplay/api';
import { can, getAdmin } from '../auth';
import { loadStoredQuran, quranClient, quranErrorMessage } from '../quran';
import { createSupabaseServer } from '../supabase/server';
import { dbError, type ActionResult } from './result';

async function allowed(permission: string) {
  const me = await getAdmin();
  return me.state === 'ok' && can(me.ctx, permission);
}

const NO_PERMISSION = { ok: false as const, error: 'ليست لديك صلاحية لهذه العملية.' };

// ---------------------------------------------------------------------------
// Credentials (entered in the panel, encrypted before they reach the database)
// ---------------------------------------------------------------------------
export interface QuranCredentialsInput {
  client_id: string;
  /** empty = keep the saved secret */
  client_secret: string;
  environment: 'prelive' | 'production';
  scopes: string;
}

export async function saveQuranCredentials(input: QuranCredentialsInput): Promise<ActionResult> {
  if (!(await allowed('api.secrets'))) return NO_PERMISSION;

  let masterKeys;
  try {
    masterKeys = loadMasterKeys(process.env);
  } catch {
    return { ok: false, error: 'IQC_MASTER_KEYS في Vercel غير صالح. أعد توليده من «إعدادات النظام».' };
  }
  if (!masterKeys.length) {
    return { ok: false, error: 'لا يمكن حفظ المفاتيح مشفّرة قبل إكمال إعداد الخادم (IQC_MASTER_KEYS). افتح «إعدادات النظام».' };
  }

  const clientId = input.client_id.trim();
  const clientSecret = input.client_secret.trim();
  const scopes = input.scopes.trim().replace(/\s+/g, ' ');
  if (input.environment !== 'prelive' && input.environment !== 'production') return { ok: false, error: 'اختر البيئة.' };
  if (scopes && !/^[a-z][a-z._ ]{1,250}$/.test(scopes)) return { ok: false, error: 'صيغة الصلاحيات غير صحيحة.' };
  if (clientId && !/^[A-Za-z0-9._:-]{6,200}$/.test(clientId)) return { ok: false, error: 'Client ID غير صحيح.' };
  if (clientSecret && (clientSecret.length < 8 || clientSecret.length > 500 || /\s/.test(clientSecret))) {
    return { ok: false, error: 'Client Secret غير صحيح.' };
  }

  const stored = await loadStoredQuran();
  if (!stored) return { ok: false, error: 'تعذر قراءة إعداد Quran Foundation.' };
  if (!clientId && !stored.credentials.client_id) return { ok: false, error: 'أدخل Client ID.' };
  if (!clientSecret && !stored.credentials.client_secret) return { ok: false, error: 'أدخل Client Secret.' };

  const items = [];
  for (const [kind, value] of [['client_id', clientId], ['client_secret', clientSecret]] as const) {
    if (!value) continue;
    const enc = await encryptSecret(masterKeys, value, credentialAad(stored.integration_id, kind));
    items.push({ kind, ciphertext: enc.ciphertext, iv: enc.iv, key_version: enc.keyVersion, hint: secretHint(value) });
  }

  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc('admin_set_api_credentials', {
    p_integration_key: QURAN_INTEGRATION_KEY,
    p_environment: input.environment === 'prelive' ? 'development' : 'production',
    p_scopes: scopes || null,
    p_items: items,
  });
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath('/admin/api');
  return { ok: true, message: 'حُفظت المفاتيح مشفّرة' };
}

export async function clearQuranCredentials(): Promise<ActionResult> {
  if (!(await allowed('api.secrets'))) return NO_PERMISSION;
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc('admin_clear_api_credentials', { p_integration_key: QURAN_INTEGRATION_KEY });
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath('/admin/api');
  return { ok: true, message: 'حُذفت المفاتيح' };
}

export interface QuranTestResult {
  env: string;
  chapters: number;
  reciters: number;
  scopes: string[];
  ms: number;
}

/** Fetches a token, the surah list and the chapter reciters. Shows counts only. */
export async function testQuranConnection(): Promise<ActionResult<QuranTestResult>> {
  if (!(await allowed('api.read')) && !(await allowed('content.read'))) return NO_PERMISSION;
  const client = await quranClient();
  if (!client) return { ok: false, error: 'لم تُضف مفاتيح Quran Foundation بعد.' };
  const supabase = await createSupabaseServer();
  const started = Date.now();
  try {
    const [chapters, reciters] = await Promise.all([client.chapters('ar'), client.chapterReciters('ar')]);
    await supabase.rpc('admin_record_api_check', { p_integration_key: QURAN_INTEGRATION_KEY, p_ok: true, p_error: null });
    return {
      ok: true,
      data: { env: client.env, chapters: chapters.length, reciters: reciters.length, scopes: client.grantedScopes ?? [], ms: Date.now() - started },
      message: 'الاتصال يعمل',
    };
  } catch (e) {
    const msg = quranErrorMessage(e);
    await supabase.rpc('admin_record_api_check', { p_integration_key: QURAN_INTEGRATION_KEY, p_ok: false, p_error: msg });
    return { ok: false, error: msg };
  }
}

// ---------------------------------------------------------------------------
// Reciters
// ---------------------------------------------------------------------------
export async function linkReciter(reciterId: string, externalId: number | null): Promise<ActionResult> {
  if (!(await allowed('content.write'))) return NO_PERMISSION;
  if (externalId !== null && (!Number.isInteger(externalId) || externalId < 1)) return { ok: false, error: 'معرّف غير صالح.' };
  const supabase = await createSupabaseServer();
  if (externalId !== null) {
    // one Quran Foundation reciter maps to one of ours: free it from any other row first
    const { error: freeErr } = await supabase.from('quran_reciters').update({ external_id: null }).eq('external_id', externalId).neq('id', reciterId);
    if (freeErr) return { ok: false, error: dbError(freeErr) };
  }
  const { data, error } = await supabase.from('quran_reciters').update({ external_id: externalId }).eq('id', reciterId).select('id');
  if (error) return { ok: false, error: dbError(error) };
  if (!data?.length) return { ok: false, error: 'القارئ غير موجود.' };
  revalidatePath('/admin/reciters');
  return { ok: true, message: externalId === null ? 'أُلغي الربط' : 'رُبط القارئ' };
}

export async function importReciter(input: { external_id: number; name_ar: string; name_en: string; style: string | null }): Promise<ActionResult> {
  if (!(await allowed('content.write'))) return NO_PERMISSION;
  const supabase = await createSupabaseServer();
  const { data: last } = await supabase.from('quran_reciters').select('sort_order').order('sort_order', { ascending: false }).limit(1).maybeSingle();
  const { error } = await supabase.from('quran_reciters').insert({
    external_id: input.external_id,
    name_ar: input.name_ar.trim() || input.name_en.trim(),
    name_en: input.name_en.trim(),
    style: input.style?.trim() || null,
    sort_order: (last?.sort_order ?? 0) + 10,
  });
  if (error) return { ok: false, error: error.code === '23505' ? 'هذا القارئ مضاف مسبقاً.' : dbError(error) };
  revalidatePath('/admin/reciters');
  return { ok: true, message: 'أُضيف القارئ' };
}

// ---------------------------------------------------------------------------
// Translations & tafsirs offered in the app
// ---------------------------------------------------------------------------
export async function addQuranResource(input: {
  kind: 'translation' | 'tafsir';
  external_id: number;
  name: string;
  author_name: string | null;
  language: string;
}): Promise<ActionResult> {
  if (!(await allowed('content.write'))) return NO_PERMISSION;
  if (input.kind !== 'translation' && input.kind !== 'tafsir') return { ok: false, error: 'نوع غير صالح.' };
  if (!Number.isInteger(input.external_id) || input.external_id < 1) return { ok: false, error: 'معرّف غير صالح.' };
  const supabase = await createSupabaseServer();
  const { count } = await supabase.from('quran_resources').select('id', { count: 'exact', head: true }).eq('kind', input.kind);
  const { error } = await supabase.from('quran_resources').insert({
    kind: input.kind,
    external_id: input.external_id,
    name: input.name.trim().slice(0, 200) || `#${input.external_id}`,
    author_name: input.author_name?.trim() || null,
    language: (input.language || 'arabic').toLowerCase().replace(/[^a-z_ -]/g, '').slice(0, 40) || 'arabic',
    is_default: (count ?? 0) === 0, // the first one becomes the default
    sort_order: ((count ?? 0) + 1) * 10,
  });
  if (error) return { ok: false, error: error.code === '23505' ? 'مضاف مسبقاً.' : dbError(error) };
  revalidatePath('/admin/quran');
  return { ok: true, message: input.kind === 'translation' ? 'أُضيفت الترجمة' : 'أُضيف التفسير' };
}

export async function setQuranResourceDefault(id: string): Promise<ActionResult> {
  if (!(await allowed('content.write'))) return NO_PERMISSION;
  const supabase = await createSupabaseServer();
  const { data: row } = await supabase.from('quran_resources').select('kind').eq('id', id).maybeSingle();
  if (!row) return { ok: false, error: 'غير موجود.' };
  const { error: clearErr } = await supabase.from('quran_resources').update({ is_default: false }).eq('kind', row.kind).eq('is_default', true);
  if (clearErr) return { ok: false, error: dbError(clearErr) };
  const { error } = await supabase.from('quran_resources').update({ is_default: true, is_enabled: true }).eq('id', id);
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath('/admin/quran');
  return { ok: true, message: 'أصبح الافتراضي' };
}

export async function setQuranResourceEnabled(id: string, enabled: boolean): Promise<ActionResult> {
  if (!(await allowed('content.write'))) return NO_PERMISSION;
  const supabase = await createSupabaseServer();
  const patch = enabled ? { is_enabled: true } : { is_enabled: false, is_default: false };
  const { error } = await supabase.from('quran_resources').update(patch).eq('id', id);
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath('/admin/quran');
  return { ok: true, message: enabled ? 'فُعّل' : 'عُطّل' };
}

export async function removeQuranResource(id: string): Promise<ActionResult> {
  if (!(await allowed('content.write'))) return NO_PERMISSION;
  const supabase = await createSupabaseServer();
  const { error } = await supabase.from('quran_resources').delete().eq('id', id);
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath('/admin/quran');
  return { ok: true, message: 'حُذف' };
}
