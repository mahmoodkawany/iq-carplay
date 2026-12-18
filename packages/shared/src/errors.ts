import type { Locale } from './types';

/**
 * Every error the licensing API can return, with user-facing text.
 * Kurdish is Sorani (Arabic script). Please have a native speaker review it
 * before release.
 */
export const API_ERRORS = {
  invalid_request: {
    ar: 'الطلب غير صالح. حدّث التطبيق وحاول مجدداً.',
    ku: 'داواکارییەکە دروست نییە. ئەپەکە نوێ بکەرەوە و دووبارە هەوڵ بدەرەوە.',
    en: 'Invalid request. Update the app and try again.',
  },
  invalid_code_format: {
    ar: 'كود التفعيل يتكون من 12 رمزاً بالشكل XXXX-XXXX-XXXX.',
    ku: 'کۆدی چالاککردن لە 12 هێما پێکدێت بە شێوەی XXXX-XXXX-XXXX.',
    en: 'The activation code has 12 characters: XXXX-XXXX-XXXX.',
  },
  invalid_code: {
    ar: 'كود التفعيل غير صحيح. تأكد من الرموز وحاول مجدداً.',
    ku: 'کۆدی چالاککردن هەڵەیە. هێماکان بپشکنە و دووبارە هەوڵ بدەرەوە.',
    en: 'Invalid activation code. Check it and try again.',
  },
  code_expired: {
    ar: 'انتهت صلاحية هذا الكود قبل استخدامه. تواصل مع الدعم للحصول على كود جديد.',
    ku: 'ماوەی ئەم کۆدە پێش بەکارهێنان تەواو بووە. پەیوەندی بە پشتگیرییەوە بکە بۆ کۆدێکی نوێ.',
    en: 'This code expired before it was used. Contact support for a new one.',
  },
  code_revoked: {
    ar: 'تم إلغاء هذا الكود. تواصل مع الدعم.',
    ku: 'ئەم کۆدە هەڵوەشێنراوەتەوە. پەیوەندی بە پشتگیرییەوە بکە.',
    en: 'This code has been revoked. Contact support.',
  },
  device_limit_reached: {
    ar: 'هذا الاشتراك مفعّل على العدد الأقصى من الأجهزة. لنقله إلى هذا الجهاز تواصل مع الدعم.',
    ku: 'ئەم بەشداریکردنە لەسەر زۆرترین ژمارەی ئامێر چالاککراوە. بۆ گواستنەوەی بۆ ئەم ئامێرە پەیوەندی بە پشتگیرییەوە بکە.',
    en: 'This subscription is active on the maximum number of devices. Contact support to move it.',
  },
  device_blocked: {
    ar: 'هذا الجهاز محظور. تواصل مع الدعم.',
    ku: 'ئەم ئامێرە بلۆک کراوە. پەیوەندی بە پشتگیرییەوە بکە.',
    en: 'This device is blocked. Contact support.',
  },
  trial_not_eligible: {
    ar: 'هذا الجهاز استخدم الفترة المجانية من قبل. إذا أعدت تثبيت التطبيق فأدخل كود التفعيل الأول نفسه، أو اطلب كود استعادة أو كود اشتراك.',
    ku: 'ئەم ئامێرە پێشتر ماوەی بێبەرامبەری بەکارهێناوە. ئەگەر ئەپەکەت دووبارە دامەزراندووە، هەمان کۆدی یەکەم بنووسە، یان داوای کۆدی گەڕاندنەوە یان بەشداربوون بکە.',
    en: 'This device has already used its free period. If you reinstalled the app, enter your original code, or ask for a recovery or subscription code.',
  },
  trial_disabled: {
    ar: 'الفترة المجانية غير متاحة حالياً.',
    ku: 'ماوەی بێبەرامبەر لە ئێستادا بەردەست نییە.',
    en: 'The free period is not available right now.',
  },
  renewal_requires_license: {
    ar: 'كود التجديد يُستخدم من صفحة «اشتراكي» على جهاز مفعّل.',
    ku: 'کۆدی نوێکردنەوە لە پەڕەی «بەشداریکردنم» لەسەر ئامێرێکی چالاک بەکاردێت.',
    en: 'Renewal codes are entered from "My subscription" on an activated device.',
  },
  code_not_for_this_license: {
    ar: 'هذا الكود مخصص لمشترك آخر.',
    ku: 'ئەم کۆدە بۆ بەشداربوویەکی ترە.',
    en: 'This code belongs to another subscriber.',
  },
  subscriber_archived: {
    ar: 'حساب المشترك غير نشط. تواصل مع الدعم.',
    ku: 'هەژماری بەشداربوو چالاک نییە. پەیوەندی بە پشتگیرییەوە بکە.',
    en: 'This subscriber account is inactive. Contact support.',
  },
  license_suspended: {
    ar: 'تم إيقاف الاشتراك مؤقتاً. تواصل مع الدعم.',
    ku: 'بەشداریکردنەکە بە کاتی ڕاگیراوە. پەیوەندی بە پشتگیرییەوە بکە.',
    en: 'This subscription is suspended. Contact support.',
  },
  license_revoked: {
    ar: 'تم إلغاء الترخيص. تواصل مع الدعم.',
    ku: 'مۆڵەتەکە هەڵوەشێنراوەتەوە. پەیوەندی بە پشتگیرییەوە بکە.',
    en: 'This licence has been revoked. Contact support.',
  },
  rate_limited: {
    ar: 'محاولات كثيرة غير صحيحة. حاول مجدداً بعد قليل.',
    ku: 'هەوڵی هەڵەی زۆر. کەمێکی تر دووبارە هەوڵ بدەرەوە.',
    en: 'Too many failed attempts. Try again later.',
  },
  signature_required: {
    ar: 'تعذر التحقق من الجهاز. حدّث التطبيق.',
    ku: 'پشتڕاستکردنەوەی ئامێر سەرکەوتوو نەبوو. ئەپەکە نوێ بکەرەوە.',
    en: 'Device verification failed. Update the app.',
  },
  invalid_signature: {
    ar: 'تعذر التحقق من الجهاز.',
    ku: 'پشتڕاستکردنەوەی ئامێر سەرکەوتوو نەبوو.',
    en: 'Device verification failed.',
  },
  integrity_failed: {
    ar: 'تعذر التحقق من سلامة التطبيق أو الجهاز. ثبّت التطبيق من المصدر الرسمي.',
    ku: 'پشتڕاستکردنەوەی سەلامەتی ئەپ یان ئامێر سەرکەوتوو نەبوو. ئەپەکە لە سەرچاوەی فەرمی دابمەزرێنە.',
    en: 'App or device integrity check failed. Install the app from the official source.',
  },
  unauthorized: {
    ar: 'انتهت الجلسة. افتح التطبيق مجدداً.',
    ku: 'دانیشتنەکە کۆتایی هات. ئەپەکە دووبارە بکەرەوە.',
    en: 'Session expired. Reopen the app.',
  },
  session_revoked: {
    ar: 'تم تسجيل خروج هذا الجهاز. أدخل كود التفعيل مجدداً أو تواصل مع الدعم.',
    ku: 'ئەم ئامێرە دەرچووە. کۆدی چالاککردن دووبارە بنووسە یان پەیوەندی بە پشتگیرییەوە بکە.',
    en: 'This device was signed out. Enter your activation code again or contact support.',
  },
  invalid_refresh_token: {
    ar: 'انتهت الجلسة. أدخل كود التفعيل مجدداً.',
    ku: 'دانیشتنەکە کۆتایی هات. کۆدی چالاککردن دووبارە بنووسە.',
    en: 'Session ended. Enter your activation code again.',
  },
  refresh_expired: {
    ar: 'انتهت الجلسة. أدخل كود التفعيل مجدداً.',
    ku: 'دانیشتنەکە کۆتایی هات. کۆدی چالاککردن دووبارە بنووسە.',
    en: 'Session ended. Enter your activation code again.',
  },
  forbidden: {
    ar: 'ليست لديك صلاحية لهذه العملية.',
    ku: 'دەسەڵاتی ئەم کارەت نییە.',
    en: 'You do not have permission for this action.',
  },
  not_found: { ar: 'غير موجود.', ku: 'نەدۆزرایەوە.', en: 'Not found.' },
  service_unavailable: {
    ar: 'هذه الخدمة غير متاحة حالياً. حاول لاحقاً.',
    ku: 'ئەم خزمەتگوزارییە ئێستا بەردەست نییە. دواتر هەوڵ بدەرەوە.',
    en: 'This service is unavailable right now. Try again later.',
  },
  server_error: {
    ar: 'حدث خطأ في الخادم. حاول لاحقاً.',
    ku: 'هەڵەیەک لە ڕاژەکار ڕوویدا. دواتر هەوڵ بدەرەوە.',
    en: 'Server error. Try again later.',
  },
} as const satisfies Record<string, Record<Locale, string>>;

export type ApiErrorCode = keyof typeof API_ERRORS;

export function apiErrorMessage(code: string, locale: Locale = 'ar'): string {
  const entry = (API_ERRORS as Record<string, Record<Locale, string>>)[code];
  return (entry ?? API_ERRORS.server_error)[locale];
}

export function isApiErrorCode(code: string): code is ApiErrorCode {
  return code in API_ERRORS;
}
