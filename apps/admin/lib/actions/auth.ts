'use server';

import { redirect } from 'next/navigation';
import { createSupabaseServer } from '../supabase/server';

export interface FormState {
  error?: string;
  ok?: string;
}

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const next = String(formData.get('next') ?? '/admin');
  if (!email || !password) return { error: 'أدخل البريد الإلكتروني وكلمة المرور.' };

  let supabase;
  try {
    supabase = await createSupabaseServer();
  } catch {
    return { error: 'الخادم غير مُعدّ بعد: متغيرات Supabase غير موجودة.' };
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (/rate|too many/i.test(error.message)) return { error: 'محاولات كثيرة. انتظر قليلاً ثم حاول مجدداً.' };
    return { error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' };
  }
  // A valid login that is not an active admin gets no session at all.
  const { data: admin } = await supabase.from('admins').select('is_active').eq('id', data.user.id).maybeSingle();
  if (!admin?.is_active) {
    await supabase.auth.signOut();
    return { error: 'هذا الحساب ليس حساب مدير نشط. تواصل مع المدير العام.' };
  }
  await supabase.rpc('admin_touch_login');
  redirect(next.startsWith('/admin') ? next : '/admin');
}

export async function signOut() {
  const supabase = await createSupabaseServer();
  await supabase.auth.signOut();
  redirect('/login');
}

export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const password = String(formData.get('password') ?? '');
  const confirm = String(formData.get('confirm') ?? '');
  if (password.length < 10) return { error: 'كلمة المرور يجب ألا تقل عن 10 أحرف.' };
  if (password !== confirm) return { error: 'كلمتا المرور غير متطابقتين.' };
  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: 'تعذر تغيير كلمة المرور. سجّل الدخول مجدداً ثم حاول.' };
  return { ok: 'تم تغيير كلمة المرور.' };
}
