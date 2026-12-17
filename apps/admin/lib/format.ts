import type { SubscriptionStatus } from '@iq-carplay/shared';

const LOCALE = 'ar-IQ-u-nu-latn';
const TZ = 'Asia/Baghdad';

const dateFmt = new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, year: 'numeric', month: 'short', day: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TZ,
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const numFmt = new Intl.NumberFormat(LOCALE);

export function fmtDate(v: string | null | undefined): string {
  return v ? dateFmt.format(new Date(v)) : '—';
}

export function fmtDateTime(v: string | null | undefined): string {
  return v ? dateTimeFmt.format(new Date(v)) : '—';
}

export function fmtNumber(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—';
  return numFmt.format(Number(v));
}

export function fmtIQD(v: number | string | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return `${numFmt.format(Number(v))} د.ع`;
}

/** Whole days until a date (negative when in the past). */
export function daysLeft(v: string | null | undefined): number | null {
  if (!v) return null;
  return Math.ceil((new Date(v).getTime() - Date.now()) / 86_400_000);
}

export function relativeDays(v: string | null | undefined): string {
  const d = daysLeft(v);
  if (d === null) return '—';
  if (d > 1) return `بعد ${fmtNumber(d)} يوماً`;
  if (d === 1) return 'غداً';
  if (d === 0) return 'اليوم';
  if (d === -1) return 'منذ يوم';
  return `منذ ${fmtNumber(-d)} يوماً`;
}

export const STATUS_META: Record<SubscriptionStatus, { label: string; color: string }> = {
  active: { label: 'نشط', color: 'text-lamp-active' },
  trial: { label: 'تجريبي', color: 'text-lamp-trial' },
  expired: { label: 'منتهي', color: 'text-lamp-expired' },
  suspended: { label: 'موقوف', color: 'text-lamp-suspended' },
  revoked: { label: 'ملغى', color: 'text-lamp-revoked' },
  pending_activation: { label: 'بانتظار التفعيل', color: 'text-lamp-pending' },
};

export const CODE_STATUS: Record<string, { label: string; color: string }> = {
  unused: { label: 'متاح', color: 'text-lamp-trial' },
  redeemed: { label: 'مستخدم', color: 'text-lamp-active' },
  revoked: { label: 'ملغى', color: 'text-lamp-revoked' },
  expired: { label: 'انتهت صلاحيته', color: 'text-lamp-expired' },
};

export const CODE_KIND: Record<string, string> = {
  trial: 'فترة مجانية',
  paid: 'اشتراك مدفوع',
  renewal: 'تجديد',
};

export const RENEWAL_KIND: Record<string, string> = {
  initial: 'تفعيل أول',
  renewal: 'تجديد',
  extension: 'تمديد',
  admin_adjustment: 'تعديل إداري',
};

export const PAYMENT_METHOD: Record<string, string> = {
  cash: 'نقداً',
  zaincash: 'زين كاش',
  fib: 'FIB',
  asia_hawala: 'آسيا حوالة',
  qi_card: 'كي كارد',
  bank_transfer: 'تحويل مصرفي',
  other: 'أخرى',
};

export const PAYMENT_STATUS: Record<string, { label: string; color: string }> = {
  completed: { label: 'مكتمل', color: 'text-lamp-active' },
  pending: { label: 'معلّق', color: 'text-lamp-pending' },
  refunded: { label: 'مسترد', color: 'text-lamp-expired' },
  void: { label: 'ملغى', color: 'text-lamp-revoked' },
};

export const LOG_EVENT: Record<string, string> = {
  activated: 'تفعيل',
  renewed: 'تجديد',
  reinstalled: 'إعادة تثبيت',
  device_added: 'إضافة جهاز',
  device_reset: 'إعادة تعيين جهاز',
  device_transferred: 'نقل إلى جهاز جديد',
  device_blocked: 'حظر جهاز',
  device_unblocked: 'إلغاء حظر جهاز',
  license_suspended: 'إيقاف الاشتراك',
  license_revoked: 'إلغاء الترخيص',
  license_reactivated: 'إعادة التفعيل',
  subscription_extended: 'تمديد',
  session_revoked: 'إنهاء جلسة',
  session_logout: 'تسجيل خروج من التطبيق',
  refresh_reuse_detected: 'محاولة استخدام رمز قديم (حماية)',
  device_mismatch: 'رمز من جهاز مختلف (حماية)',
  subscription_expired: 'انتهاء الاشتراك',
};

export const GOVERNORATES = [
  'بغداد', 'البصرة', 'نينوى', 'أربيل', 'السليمانية', 'دهوك', 'كركوك', 'الأنبار', 'بابل', 'كربلاء',
  'النجف', 'واسط', 'ديالى', 'صلاح الدين', 'ذي قار', 'ميسان', 'المثنى', 'القادسية', 'حلبجة',
];
