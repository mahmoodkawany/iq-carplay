'use server';

import { randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { getAdmin, can } from '../auth';
import { createSupabaseServer, createSupabaseService } from '../supabase/server';
import { dbError, type ActionResult } from './result';

// ---------------------------------------------------------------------------
// Notifications: an in-app inbox (no push provider). Published = status
// 'scheduled' with a time that has passed; the app pulls it and shows a local
// notification. RLS limits admins to draft / scheduled / cancelled.
// ---------------------------------------------------------------------------
export interface NotificationInput {
  title: string;
  body: string;
  link_url?: string | null;
  image_url?: string | null;
  category: string;
  audience: 'all' | 'subscriber' | 'status_segment';
  target_ref_no?: number | null;
  target_statuses?: string[] | null;
  /** now = publish immediately, schedule = at scheduled_at, draft = not visible */
  mode: 'now' | 'schedule' | 'draft';
  scheduled_at?: string | null;
}

export async function createNotification(input: NotificationInput): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const me = await getAdmin();
  if (me.state !== 'ok' || !can(me.ctx, 'notifications.send')) return { ok: false, error: 'ليست لديك صلاحية لهذه العملية.' };

  const title = input.title.trim();
  const body = input.body.trim();
  if (!title || !body) return { ok: false, error: 'العنوان والنص مطلوبان.' };

  let target_subscriber_id: string | null = null;
  if (input.audience === 'subscriber') {
    if (!input.target_ref_no) return { ok: false, error: 'أدخل رقم المشترك.' };
    const { data } = await supabase.from('subscribers').select('id').eq('ref_no', input.target_ref_no).is('archived_at', null).maybeSingle();
    if (!data) return { ok: false, error: 'المشترك غير موجود أو مؤرشف.' };
    target_subscriber_id = data.id;
  }
  if (input.audience === 'status_segment' && !input.target_statuses?.length) {
    return { ok: false, error: 'اختر حالة واحدة على الأقل.' };
  }

  let scheduled_at: string | null = null;
  if (input.mode === 'now') {
    scheduled_at = new Date().toISOString();
  } else if (input.mode === 'schedule') {
    const d = new Date(input.scheduled_at ?? '');
    if (Number.isNaN(d.getTime())) return { ok: false, error: 'اختر وقت النشر.' };
    if (d.getTime() < Date.now() + 60_000) return { ok: false, error: 'وقت الجدولة يجب أن يكون في المستقبل.' };
    scheduled_at = d.toISOString();
  }

  const { error } = await supabase.from('notifications').insert({
    title,
    body,
    link_url: input.link_url?.trim() || null,
    image_url: input.image_url?.trim() || null,
    category: input.category,
    audience: input.audience,
    target_subscriber_id,
    target_statuses: input.audience === 'status_segment' ? input.target_statuses : null,
    status: scheduled_at ? 'scheduled' : 'draft',
    scheduled_at,
    created_by: me.ctx.userId,
  });
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath('/admin/notifications');
  return { ok: true, message: input.mode === 'now' ? 'نُشر الإشعار' : input.mode === 'schedule' ? 'جُدول الإشعار' : 'حُفظت المسودة' };
}

export async function cancelNotification(id: string): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.from('notifications').update({ status: 'cancelled' }).eq('id', id).select('id');
  if (error) return { ok: false, error: dbError(error) };
  if (!data?.length) return { ok: false, error: 'لا يمكن سحب هذا الإشعار (ليست لديك صلاحية).' };
  revalidatePath('/admin/notifications');
  return { ok: true, message: 'سُحب الإشعار' };
}

export async function deleteNotification(id: string): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.from('notifications').delete().eq('id', id).select('id');
  if (error) return { ok: false, error: dbError(error) };
  if (!data?.length) return { ok: false, error: 'يمكن حذف المسودات والإشعارات الملغاة فقط.' };
  revalidatePath('/admin/notifications');
  return { ok: true, message: 'حُذف الإشعار' };
}

// ---------------------------------------------------------------------------
// Admins & roles (roles.manage)
// ---------------------------------------------------------------------------
async function requireRolesManager() {
  const me = await getAdmin();
  if (me.state !== 'ok' || !can(me.ctx, 'roles.manage')) return null;
  return me.ctx;
}

async function isSuperRole(roleId: number): Promise<boolean> {
  const supabase = await createSupabaseServer();
  const { data } = await supabase.from('roles').select('key').eq('id', roleId).maybeSingle();
  return data?.key === 'super_admin';
}

function tempPassword(): string {
  // 18 chars from an unambiguous alphabet (~105 bits)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(18);
  let out = '';
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

export async function addAdmin(input: {
  email: string;
  full_name: string;
  role_id: number;
}): Promise<ActionResult<{ password: string }>> {
  const me = await requireRolesManager();
  if (!me) return { ok: false, error: 'ليست لديك صلاحية لهذه العملية.' };
  const email = input.email.trim().toLowerCase();
  const fullName = input.full_name.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'البريد الإلكتروني غير صالح.' };
  if (fullName.length < 2) return { ok: false, error: 'الاسم قصير جداً.' };
  if (!me.isSuper && (await isSuperRole(input.role_id))) {
    return { ok: false, error: 'تعيين دور المدير العام يتطلب أن تكون مديراً عاماً.' };
  }

  const service = await createSupabaseService();
  if (!service) return { ok: false, error: 'أضف SUPABASE_SECRET_KEY في Vercel لإنشاء حسابات المدراء من هنا.' };

  const password = tempPassword();
  const { data: created, error: createErr } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (createErr || !created.user) {
    const msg = createErr?.message ?? '';
    return { ok: false, error: /already|registered|exists/i.test(msg) ? 'هذا البريد مسجّل مسبقاً.' : `تعذر إنشاء الحساب: ${msg}` };
  }

  // The admins row is inserted with the manager's own session, so RLS and the audit trail apply.
  const supabase = await createSupabaseServer();
  const { error } = await supabase.from('admins').insert({
    id: created.user.id,
    email,
    full_name: fullName,
    role_id: input.role_id,
    created_by: me.userId,
  });
  if (error) {
    await service.auth.admin.deleteUser(created.user.id);
    return { ok: false, error: dbError(error) };
  }
  revalidatePath('/admin/roles');
  return { ok: true, data: { password }, message: 'أُضيف المدير' };
}

export async function updateAdmin(input: {
  id: string;
  role_id?: number;
  is_active?: boolean;
  full_name?: string;
}): Promise<ActionResult> {
  const me = await requireRolesManager();
  if (!me) return { ok: false, error: 'ليست لديك صلاحية لهذه العملية.' };
  if (input.id === me.userId && (input.is_active === false || input.role_id !== undefined)) {
    return { ok: false, error: 'لا يمكنك تعطيل حسابك أو تغيير دورك بنفسك.' };
  }
  if (input.role_id !== undefined && !me.isSuper && (await isSuperRole(input.role_id))) {
    return { ok: false, error: 'تعيين دور المدير العام يتطلب أن تكون مديراً عاماً.' };
  }
  const patch: Record<string, unknown> = {};
  if (input.role_id !== undefined) patch.role_id = input.role_id;
  if (input.is_active !== undefined) patch.is_active = input.is_active;
  if (input.full_name !== undefined) patch.full_name = input.full_name.trim();
  const supabase = await createSupabaseServer();
  const { error } = await supabase.from('admins').update(patch).eq('id', input.id);
  // A disabled admin loses access on their next request: RLS checks admins.is_active every time.
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath('/admin/roles');
  return { ok: true, message: 'حُفظ' };
}

export async function setRolePermissions(roleId: number, permissionIds: number[]): Promise<ActionResult> {
  const me = await requireRolesManager();
  if (!me) return { ok: false, error: 'ليست لديك صلاحية لهذه العملية.' };
  const supabase = await createSupabaseServer();
  const { data: role } = await supabase.from('roles').select('key').eq('id', roleId).maybeSingle();
  if (!role) return { ok: false, error: 'الدور غير موجود.' };
  if (role.key === 'super_admin') return { ok: false, error: 'المدير العام يملك كل الصلاحيات ولا يُعدَّل.' };

  const { data: current, error: readErr } = await supabase.from('role_permissions').select('permission_id').eq('role_id', roleId);
  if (readErr) return { ok: false, error: dbError(readErr) };
  const have = new Set((current ?? []).map((r) => r.permission_id as number));
  const want = new Set(permissionIds);
  const toAdd = [...want].filter((p) => !have.has(p));
  const toRemove = [...have].filter((p) => !want.has(p));

  if (toRemove.length) {
    const { error } = await supabase.from('role_permissions').delete().eq('role_id', roleId).in('permission_id', toRemove);
    if (error) return { ok: false, error: dbError(error) };
  }
  if (toAdd.length) {
    const { error } = await supabase.from('role_permissions').insert(toAdd.map((permission_id) => ({ role_id: roleId, permission_id })));
    if (error) return { ok: false, error: dbError(error) };
  }
  revalidatePath('/admin/roles');
  return { ok: true, message: toAdd.length || toRemove.length ? 'حُفظت الصلاحيات' : 'لا تغييرات' };
}
