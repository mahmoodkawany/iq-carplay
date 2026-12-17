export type ActionResult<T = undefined> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string };

const KNOWN: [RegExp, string][] = [
  [/still active/i, 'الاشتراك ما زال فعالاً. أوقفه أو ألغِ الترخيص أولاً.'],
  [/not activated yet/i, 'الاشتراك لم يُفعَّل بعد. يبدأ بإدخال الكود في التطبيق.'],
  [/subscription is revoked/i, 'الترخيص ملغى.'],
  [/already revoked/i, 'الكود غير موجود أو ملغى مسبقاً.'],
  [/plan not found or inactive/i, 'الخطة غير موجودة أو غير مفعّلة.'],
  [/trial codes must use a trial plan/i, 'أكواد الفترة المجانية تتطلب الخطة المجانية، والأكواد المدفوعة والتجديد تتطلب خطة مدفوعة.'],
  [/plan is not renewable/i, 'هذه الخطة لا تقبل التجديد.'],
  [/last active super admin/i, 'لا يمكن تعطيل أو حذف آخر مدير عام نشط.'],
  [/only a super admin can reactivate/i, 'إعادة تفعيل ترخيص ملغى تتطلب صلاحية المدير العام.'],
  [/payment is already/i, 'هذه الدفعة مستردة أو ملغاة مسبقاً.'],
  [/days must be between/i, 'عدد الأيام يجب أن يكون بين 1 و 3660.'],
  [/invalid adjustment/i, 'قيمة التعديل غير صالحة.'],
  [/licence not found|license not found/i, 'الترخيص غير موجود.'],
  [/device not found/i, 'الجهاز غير موجود.'],
  [/subscriber not found/i, 'المشترك غير موجود أو مؤرشف.'],
  [/subscribers_phone_live_uniq/i, 'رقم الهاتف مسجّل لمشترك آخر.'],
  [/row-level security|permission denied|forbidden/i, 'ليست لديك صلاحية لهذه العملية.'],
];

/** Turns a Supabase/PostgREST error into a short Arabic message for admins. */
export function dbError(err: { code?: string; message?: string } | null | undefined): string {
  const msg = err?.message ?? '';
  for (const [re, text] of KNOWN) if (re.test(msg)) return text;
  switch (err?.code) {
    case '42501':
      return 'ليست لديك صلاحية لهذه العملية.';
    case '23505':
      return 'هذه القيمة مستخدمة مسبقاً.';
    case '23503':
      return 'لا يمكن الحذف لأن بيانات أخرى مرتبطة بهذا السجل.';
    case '23514': {
      const c = /constraint "([^"]+)"/.exec(msg)?.[1];
      return `قيمة غير صالحة${c ? ` (${c})` : ''}.`;
    }
    case '23502':
      return 'حقل مطلوب فارغ.';
    case '22P02':
      return 'صيغة قيمة غير صالحة.';
    default:
      return msg ? `تعذر تنفيذ العملية: ${msg}` : 'تعذر تنفيذ العملية.';
  }
}
