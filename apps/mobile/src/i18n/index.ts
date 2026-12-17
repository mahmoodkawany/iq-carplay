import { STRINGS, type StringKey } from './strings';

export type Locale = 'ar' | 'ku' | 'en';
export type { StringKey };

export const LOCALES: { id: Locale; label: string }[] = [
  { id: 'ar', label: 'العربية' },
  { id: 'ku', label: 'کوردی' },
  { id: 'en', label: 'English' },
];

export function isRTL(locale: Locale): boolean {
  return locale !== 'en';
}

export function translate(locale: Locale, key: StringKey, vars?: Record<string, string | number>): string {
  let s: string = STRINGS[locale][key] ?? STRINGS.ar[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** "3 أيام" / "٣ ڕۆژ" / "3 days" — Arabic plural rules for counted days. */
export function formatDays(locale: Locale, n: number): string {
  if (locale === 'en') return n === 1 ? '1 day' : `${n} days`;
  if (locale === 'ku') return `${n} ڕۆژ`;
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  if (n >= 3 && n <= 10) return `${n} أيام`;
  return `${n} يوماً`;
}

export function formatVerses(locale: Locale, n: number): string {
  if (locale === 'en') return n === 1 ? '1 verse' : `${n} verses`;
  if (locale === 'ku') return `${n} ئایەت`;
  if (n === 1) return 'آية واحدة';
  if (n === 2) return 'آيتان';
  if (n >= 3 && n <= 10) return `${n} آيات`;
  return `${n} آية`;
}

// Gregorian month names as used in Iraq (Levantine/Syriac names) and in Sorani.
const MONTHS: Record<Locale, string[]> = {
  ar: ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'],
  ku: ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەممووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

const WEEKDAYS: Record<Locale, string[]> = {
  ar: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
  ku: ['یەکشەممە', 'دووشەممە', 'سێشەممە', 'چوارشەممە', 'پێنجشەممە', 'هەینی', 'شەممە'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};

/** 17 كانون الأول 2026 — always on the phone's local calendar day. */
export function formatDate(locale: Locale, ms: number): string {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[locale][d.getMonth()]} ${d.getFullYear()}`;
}

export function formatWeekday(locale: Locale, ms: number): string {
  return WEEKDAYS[locale][new Date(ms).getDay()]!;
}

export function formatTime(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatDateTime(locale: Locale, ms: number): string {
  return `${formatDate(locale, ms)}  ${formatTime(ms)}`;
}

/** Picks the localized name with fallbacks: ku → ar, en → ar. */
export function pickName(locale: Locale, item: { name_ar: string; name_ku?: string | null; name_en?: string | null }): string {
  if (locale === 'ku') return item.name_ku || item.name_ar;
  if (locale === 'en') return item.name_en || item.name_ar;
  return item.name_ar;
}

export function pickTitle(locale: Locale, item: { title_ar: string; title_ku?: string | null; title_en?: string | null }): string {
  if (locale === 'ku') return item.title_ku || item.title_ar;
  if (locale === 'en') return item.title_en || item.title_ar;
  return item.title_ar;
}
