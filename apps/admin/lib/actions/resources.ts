'use server';

import { parseYouTubeUrl, youtubeThumbnail } from '@iq-carplay/shared';

import { revalidatePath } from 'next/cache';
import { RESOURCES, type FieldDef } from '../resources';
import { createSupabaseServer } from '../supabase/server';
import { dbError, type ActionResult } from './result';

type Raw = Record<string, unknown>;

function coerceField(f: FieldDef, raw: unknown): { value?: unknown; error?: string } {
  const str = typeof raw === 'string' ? raw.trim() : raw;
  const empty = str === undefined || str === null || str === '';

  switch (f.type) {
    case 'boolean':
      return { value: raw === true || raw === 'on' || raw === 'true' };
    case 'number': {
      if (empty) return f.required ? { error: `${f.label}: مطلوب` } : { value: null };
      const n = Number(str);
      if (!Number.isFinite(n)) return { error: `${f.label}: رقم غير صالح` };
      return { value: n };
    }
    case 'tags': {
      const list = String(str ?? '').split(/[,\n،]/).map((x) => x.trim()).filter(Boolean);
      return { value: list };
    }
    case 'number_tags': {
      const list = String(str ?? '').split(/[,\n،\s]+/).map((x) => x.trim()).filter(Boolean).map(Number);
      if (list.some((n) => !Number.isInteger(n))) return { error: `${f.label}: أرقام فقط` };
      return { value: list };
    }
    case 'json': {
      if (empty) return f.required ? { error: `${f.label}: مطلوب` } : { value: {} };
      try {
        return { value: typeof str === 'string' ? JSON.parse(str) : str };
      } catch {
        return { error: `${f.label}: صيغة JSON غير صالحة` };
      }
    }
    case 'datetime': {
      if (empty) return f.required ? { error: `${f.label}: مطلوب` } : { value: null };
      // datetime-local has no zone: interpret as Baghdad time
      const v = String(str);
      return { value: /[zZ]|[+-]\d\d:\d\d$/.test(v) ? v : `${v.length === 16 ? `${v}:00` : v}+03:00` };
    }
    case 'select': {
      if (empty) return f.required ? { error: `${f.label}: مطلوب` } : { value: null };
      if (f.options && f.options.length && !f.options.some((o) => o.value === str)) return { error: `${f.label}: قيمة غير مسموحة` };
      return { value: str };
    }
    case 'audio':
    case 'url': {
      if (empty) return f.required ? { error: `${f.label}: مطلوب` } : { value: null };
      const v = String(str);
      const https = f.httpsOnly || f.type === 'audio';
      if (https ? !/^https:\/\//i.test(v) : !/^https?:\/\//i.test(v)) {
        return { error: `${f.label}: يجب أن يبدأ بـ ${https ? 'https://' : 'http:// أو https://'}` };
      }
      return { value: v };
    }
    default: {
      if (empty) return f.required ? { error: `${f.label}: مطلوب` } : { value: null };
      return { value: String(str) };
    }
  }
}

function buildValues(fields: FieldDef[], raw: Raw, isUpdate: boolean): { values?: Raw; error?: string } {
  const values: Raw = {};
  for (const f of fields) {
    if (isUpdate && f.immutable) continue;
    if (!(f.name in raw) && isUpdate) continue;
    const r = coerceField(f, raw[f.name]);
    if (r.error) return { error: r.error };
    values[f.name] = r.value;
  }
  return { values };
}

export async function saveResource(key: string, id: string | null, raw: Raw): Promise<ActionResult> {
  const def = RESOURCES[key];
  if (!def) return { ok: false, error: 'مورد غير معروف' };
  const pk = def.pk ?? 'id';
  const isUpdate = id !== null || Boolean(def.singleton);

  const built = buildValues(def.fields, raw, isUpdate);
  if (built.error) return { ok: false, error: built.error };

  // YouTube without the Data API: the link alone decides kind, id and thumbnail
  if (key === 'youtube' && typeof built.values!.url === 'string') {
    const ref = parseYouTubeUrl(built.values!.url);
    if (!ref) return { ok: false, error: 'رابط YouTube غير مفهوم. استخدم رابط فيديو أو قناة (@name) أو قائمة تشغيل من youtube.com.' };
    built.values!.kind = ref.kind;
    built.values!.youtube_id = ref.id;
    if (!built.values!.thumbnail_url) built.values!.thumbnail_url = youtubeThumbnail(ref);
  }

  const supabase = await createSupabaseServer();
  let res;
  if (def.singleton) {
    res = await supabase.from(def.table).update(built.values!).eq('id', true).select(pk);
  } else if (id !== null) {
    res = await supabase.from(def.table).update(built.values!).eq(pk, id).select(pk);
  } else {
    res = await supabase.from(def.table).insert(built.values!).select(pk);
  }
  if (res.error) return { ok: false, error: dbError(res.error) };
  if (!res.data?.length) return { ok: false, error: 'ليست لديك صلاحية لهذه العملية.' };

  revalidatePath(def.path);
  return { ok: true, message: isUpdate ? 'تم حفظ التعديلات.' : `تمت إضافة ${def.singular}.` };
}

export async function deleteResource(key: string, id: string): Promise<ActionResult> {
  const def = RESOURCES[key];
  if (!def || def.singleton || def.canDelete === false) return { ok: false, error: 'لا يمكن الحذف.' };
  const pk = def.pk ?? 'id';
  const supabase = await createSupabaseServer();

  if (def.protectedFlag) {
    const { data } = await supabase.from(def.table).select(def.protectedFlag).eq(pk, id).maybeSingle();
    if (data && (data as unknown as Raw)[def.protectedFlag]) {
      return { ok: false, error: 'هذا عنصر أساسي في النظام ولا يمكن حذفه. يمكنك تعطيله بدلاً من ذلك.' };
    }
  }
  const { data, error } = await supabase.from(def.table).delete().eq(pk, id).select(pk);
  if (error) return { ok: false, error: dbError(error) };
  if (!data?.length) return { ok: false, error: 'ليست لديك صلاحية لهذه العملية.' };
  revalidatePath(def.path);
  return { ok: true, message: 'تم الحذف.' };
}
