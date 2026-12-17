'use server';

import { revalidatePath } from 'next/cache';
import { can, getAdmin } from '../auth';
import { quranClient, quranErrorMessage } from '../quran';
import { createSupabaseServer } from '../supabase/server';
import { dbError, type ActionResult } from './result';

async function allowed(permission: string) {
  const me = await getAdmin();
  return me.state === 'ok' && can(me.ctx, permission);
}

export interface QuranTestResult {
  env: string;
  chapters: number;
  reciters: number;
  ms: number;
}

/** Fetches a token, the surah list and the chapter reciters. Shows counts only. */
export async function testQuranConnection(): Promise<ActionResult<QuranTestResult>> {
  if (!(await allowed('api.read')) && !(await allowed('content.read'))) {
    return { ok: false, error: 'ليست لديك صلاحية لهذه العملية.' };
  }
  const client = quranClient();
  if (!client) return { ok: false, error: 'أضف QURAN_FOUNDATION_CLIENT_ID و QURAN_FOUNDATION_CLIENT_SECRET في Vercel ثم أعد النشر.' };
  const started = Date.now();
  try {
    const [chapters, reciters] = await Promise.all([client.chapters('ar'), client.chapterReciters('ar')]);
    return {
      ok: true,
      data: { env: client.env, chapters: chapters.length, reciters: reciters.length, ms: Date.now() - started },
      message: 'الاتصال يعمل',
    };
  } catch (e) {
    return { ok: false, error: quranErrorMessage(e) };
  }
}

/** Links one of our reciters to a Quran Foundation chapter-reciter id (or unlinks with null). */
export async function linkReciter(reciterId: string, externalId: number | null): Promise<ActionResult> {
  if (!(await allowed('content.write'))) return { ok: false, error: 'ليست لديك صلاحية لهذه العملية.' };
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

/** Adds a Quran Foundation chapter reciter as a new reciter in our list, already linked. */
export async function importReciter(input: { external_id: number; name_ar: string; name_en: string; style: string | null }): Promise<ActionResult> {
  if (!(await allowed('content.write'))) return { ok: false, error: 'ليست لديك صلاحية لهذه العملية.' };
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
