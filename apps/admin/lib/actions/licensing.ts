'use server';

import { revalidatePath } from 'next/cache';
import { getServerApi } from '@iq-carplay/api/server';
import { normalizePhone } from '@iq-carplay/shared';
import { createSupabaseServer } from '../supabase/server';
import { dbError, type ActionResult } from './result';

const NOT_CONFIGURED =
  'إعداد الخادم لم يكتمل بعد، لذلك لا يمكن توليد الأكواد أو تفعيلها. يلزم لصق مفاتيح الخادم في Vercel مرة واحدة، والخطوات كاملة في «إعدادات النظام».';

/** Calls a licensing API handler in-process with the admin's own session token. */
async function callApi(
  handler: 'adminGenerateCodes' | 'adminCreateSubscriber' | 'adminLookupCode',
  body: unknown,
): Promise<{ ok: true; res: Response } | { ok: false; error: string }> {
  let api;
  try {
    api = await getServerApi();
  } catch {
    return { ok: false, error: NOT_CONFIGURED };
  }
  const supabase = await createSupabaseServer();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, error: 'انتهت الجلسة. سجّل الدخول مجدداً.' };
  const res = await api[handler](
    new Request('http://internal/api/v1/admin', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-iqc-locale': 'ar' },
      body: JSON.stringify(body),
    }),
  );
  return { ok: true, res };
}

async function apiJson<T>(handler: Parameters<typeof callApi>[0], body: unknown): Promise<ActionResult<T>> {
  const r = await callApi(handler, body);
  if (!r.ok) return r;
  const json = (await r.res.json()) as T & { ok?: boolean; message?: string };
  if (!r.res.ok || json.ok === false) return { ok: false, error: json.message ?? 'تعذر تنفيذ العملية.' };
  return { ok: true, data: json };
}

// ---------------------------------------------------------------------------
// Codes
// ---------------------------------------------------------------------------
export interface GenerateCodesInput {
  count: number;
  kind: 'trial' | 'paid' | 'renewal';
  plan_id: string;
  duration_days?: number | null;
  max_devices?: number | null;
  subscriber_id?: string | null;
  unused_valid_days?: number | null;
  note?: string | null;
  csv?: boolean;
}

export async function generateCodes(
  input: GenerateCodesInput,
): Promise<ActionResult<{ codes: { id: string; code: string; hint: string }[]; csv?: string; batch_id?: string }>> {
  const body = { ...input, format: input.csv ? 'csv' : 'json' };
  delete (body as { csv?: boolean }).csv;
  const r = await callApi('adminGenerateCodes', body);
  if (!r.ok) return r;

  if (input.csv) {
    if (!r.res.ok) {
      const j = (await r.res.json().catch(() => ({}))) as { message?: string };
      return { ok: false, error: j.message ?? 'تعذر التصدير.' };
    }
    const csv = await r.res.text();
    const codes = csv
      .replace(/^\uFEFF/, '')
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((line) => {
        const [code, hint] = line.split(',');
        return { id: hint ?? '', code: code ?? '', hint: hint ?? '' };
      });
    revalidatePath('/admin/codes');
    return { ok: true, data: { codes, csv } };
  }

  const json = (await r.res.json()) as { ok: boolean; message?: string; codes?: { id: string; code: string; hint: string }[]; batch_id?: string };
  if (!r.res.ok || !json.ok) return { ok: false, error: json.message ?? 'تعذر توليد الأكواد.' };
  revalidatePath('/admin/codes');
  return { ok: true, data: { codes: json.codes ?? [], batch_id: json.batch_id } };
}

export async function lookupCode(code: string) {
  return apiJson<{ code: Record<string, unknown> }>('adminLookupCode', { code });
}

export async function revokeCode(id: string, reason: string): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc('admin_revoke_activation_code', { p_code_id: id, p_reason: reason || null });
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath('/admin/codes');
  return { ok: true, message: 'تم إلغاء الكود.' };
}

// ---------------------------------------------------------------------------
// Subscribers
// ---------------------------------------------------------------------------
export interface CreateSubscriberInput {
  full_name: string;
  phone: string;
  email?: string;
  governorate?: string;
  notes?: string;
  plan_id: string;
  max_devices?: number | null;
  code_kind: 'trial' | 'paid';
  duration_days?: number | null;
  unused_valid_days?: number | null;
}

export async function createSubscriber(input: CreateSubscriberInput) {
  if (!normalizePhone(input.phone)) return { ok: false as const, error: 'رقم الهاتف غير صالح.' };
  const r = await apiJson<{ subscriber_id: string; code: { id: string; code: string; hint: string } | null }>(
    'adminCreateSubscriber',
    {
      ...input,
      email: input.email || null,
      governorate: input.governorate || null,
      notes: input.notes || null,
      generate_code: true,
    },
  );
  if (r.ok) revalidatePath('/admin/subscribers');
  return r;
}

export async function updateSubscriber(
  id: string,
  input: { full_name: string; phone: string; email: string; governorate: string; admin_notes: string },
): Promise<ActionResult> {
  const phone = input.phone ? normalizePhone(input.phone) : null;
  if (input.phone && !phone) return { ok: false, error: 'رقم الهاتف غير صالح.' };
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase
    .from('subscribers')
    .update({
      full_name: input.full_name.trim() || null,
      phone,
      email: input.email.trim() || null,
      governorate: input.governorate || null,
      admin_notes: input.admin_notes.trim() || null,
    })
    .eq('id', id)
    .select('id');
  if (error) return { ok: false, error: dbError(error) };
  if (!data?.length) return { ok: false, error: 'ليست لديك صلاحية لهذه العملية.' };
  revalidatePath(`/admin/subscribers/${id}`);
  return { ok: true, message: 'تم حفظ بيانات المشترك.' };
}

export async function archiveSubscriber(id: string, archive: boolean): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc('admin_archive_subscriber', { p_subscriber_id: id, p_archive: archive });
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath(`/admin/subscribers/${id}`);
  revalidatePath('/admin/subscribers');
  return { ok: true, message: archive ? 'تمت أرشفة المشترك.' : 'تمت استعادة المشترك.' };
}

// ---------------------------------------------------------------------------
// Subscription period & state
// ---------------------------------------------------------------------------
export async function changePeriod(input: {
  subscription_id: string;
  subscriber_id: string;
  days: number;
  kind: 'renewal' | 'extension' | 'admin_adjustment';
  plan_id?: string | null;
  payment_id?: string | null;
  note?: string | null;
}): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc('admin_change_subscription_period', {
    p_subscription_id: input.subscription_id,
    p_days: input.days,
    p_kind: input.kind,
    p_plan_id: input.plan_id || null,
    p_payment_id: input.payment_id || null,
    p_note: input.note || null,
  });
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath(`/admin/subscribers/${input.subscriber_id}`);
  return { ok: true, message: input.kind === 'renewal' ? 'تم تجديد الاشتراك.' : 'تم تعديل مدة الاشتراك.' };
}

export async function setSubscriptionState(input: {
  subscription_id: string;
  subscriber_id: string;
  action: 'suspend' | 'reactivate' | 'revoke';
  reason?: string;
}): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc('admin_set_subscription_state', {
    p_subscription_id: input.subscription_id,
    p_action: input.action,
    p_reason: input.reason || null,
  });
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath(`/admin/subscribers/${input.subscriber_id}`);
  const msg = { suspend: 'تم إيقاف الاشتراك.', reactivate: 'تمت إعادة تفعيل الاشتراك.', revoke: 'تم إلغاء الترخيص.' };
  return { ok: true, message: msg[input.action] };
}

// ---------------------------------------------------------------------------
// Devices
// ---------------------------------------------------------------------------
export async function resetDevice(input: {
  license_id: string;
  device_id: string | null;
  transfer: boolean;
  reason?: string;
  path?: string;
}): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc('admin_reset_device', {
    p_license_id: input.license_id,
    p_device_id: input.device_id,
    p_transfer: input.transfer,
    p_reason: input.reason || null,
  });
  if (error) return { ok: false, error: dbError(error) };
  if (input.path) revalidatePath(input.path);
  return {
    ok: true,
    message: input.transfer
      ? 'تم تحرير الجهاز. يمكن للمشترك الآن تفعيل نفس الكود على الجهاز الجديد.'
      : `تم إنهاء ${data ?? 0} جلسة.`,
  };
}

export async function setDeviceBlocked(input: { device_id: string; blocked: boolean; reason?: string; path?: string }): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc('admin_set_device_blocked', {
    p_device_id: input.device_id,
    p_blocked: input.blocked,
    p_reason: input.reason || null,
  });
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath(input.path ?? '/admin/devices');
  return { ok: true, message: input.blocked ? 'تم حظر الجهاز وإنهاء جلساته.' : 'تم إلغاء حظر الجهاز.' };
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------
export async function recordPayment(input: {
  subscriber_id: string;
  amount_iqd: number;
  method: string;
  amount_usd?: number | null;
  plan_id?: string | null;
  reference?: string;
  notes?: string;
  path?: string;
}): Promise<ActionResult<string>> {
  if (!Number.isFinite(input.amount_iqd) || input.amount_iqd < 0) return { ok: false, error: 'المبلغ غير صالح.' };
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc('admin_record_payment', {
    p_subscriber_id: input.subscriber_id,
    p_amount_iqd: Math.round(input.amount_iqd),
    p_method: input.method,
    p_amount_usd: input.amount_usd ?? null,
    p_plan_id: input.plan_id || null,
    p_paid_at: null,
    p_reference: input.reference || null,
    p_notes: input.notes || null,
  });
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath(input.path ?? '/admin/finance');
  revalidatePath('/admin/finance');
  return { ok: true, data: data as string, message: 'تم تسجيل الدفعة.' };
}

export async function setPaymentStatus(id: string, status: 'refunded' | 'void', note: string): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc('admin_set_payment_status', { p_payment_id: id, p_status: status, p_note: note || null });
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath('/admin/finance');
  return { ok: true, message: status === 'refunded' ? 'تم تسجيل الاسترداد.' : 'تم إلغاء الدفعة.' };
}

/** Finds a subscriber by reference number or phone (for the payment form). */
export async function findSubscriber(query: string): Promise<ActionResult<{ id: string; ref_no: number; full_name: string | null; phone: string | null }[]>> {
  const q = query.trim();
  if (q.length < 2) return { ok: true, data: [] };
  const supabase = await createSupabaseServer();
  let req = supabase.from('subscribers').select('id, ref_no, full_name, phone').is('archived_at', null).limit(8);
  if (/^\d{5,}$/.test(q) && q.length <= 7) req = req.eq('ref_no', Number(q));
  else {
    const phone = normalizePhone(q);
    req = phone ? req.eq('phone', phone) : req.ilike('full_name', `%${q.replace(/[%_]/g, '')}%`);
  }
  const { data, error } = await req;
  if (error) return { ok: false, error: dbError(error) };
  return { ok: true, data: data ?? [] };
}
