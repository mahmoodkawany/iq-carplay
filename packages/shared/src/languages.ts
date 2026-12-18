import type { Locale } from './types';

/**
 * Display names for the languages Quran Foundation uses in its translation and
 * tafsir catalogue (`language_name`, lower-case English). Unknown languages fall
 * back to the English name, capitalised.
 */
const NAMES: Record<string, { ar: string; ku: string; en: string }> = {
  kurdish: { ar: 'الكوردية', ku: 'کوردی', en: 'Kurdish' },
  arabic: { ar: 'العربية', ku: 'عەرەبی', en: 'Arabic' },
  english: { ar: 'الإنجليزية', ku: 'ئینگلیزی', en: 'English' },
  turkish: { ar: 'التركية', ku: 'تورکی', en: 'Turkish' },
  persian: { ar: 'الفارسية', ku: 'فارسی', en: 'Persian' },
  urdu: { ar: 'الأردية', ku: 'ئوردوو', en: 'Urdu' },
  french: { ar: 'الفرنسية', ku: 'فەرەنسی', en: 'French' },
  german: { ar: 'الألمانية', ku: 'ئەڵمانی', en: 'German' },
  spanish: { ar: 'الإسبانية', ku: 'ئیسپانی', en: 'Spanish' },
  russian: { ar: 'الروسية', ku: 'ڕووسی', en: 'Russian' },
  indonesian: { ar: 'الإندونيسية', ku: 'ئیندۆنیزی', en: 'Indonesian' },
  malay: { ar: 'الملايوية', ku: 'مالایی', en: 'Malay' },
  bengali: { ar: 'البنغالية', ku: 'بەنگالی', en: 'Bengali' },
  hindi: { ar: 'الهندية', ku: 'هیندی', en: 'Hindi' },
  chinese: { ar: 'الصينية', ku: 'چینی', en: 'Chinese' },
  japanese: { ar: 'اليابانية', ku: 'ژاپۆنی', en: 'Japanese' },
  korean: { ar: 'الكورية', ku: 'کۆری', en: 'Korean' },
  italian: { ar: 'الإيطالية', ku: 'ئیتاڵی', en: 'Italian' },
  portuguese: { ar: 'البرتغالية', ku: 'پورتوگالی', en: 'Portuguese' },
  dutch: { ar: 'الهولندية', ku: 'هۆڵەندی', en: 'Dutch' },
  swedish: { ar: 'السويدية', ku: 'سویدی', en: 'Swedish' },
  norwegian: { ar: 'النرويجية', ku: 'نەرویجی', en: 'Norwegian' },
  finnish: { ar: 'الفنلندية', ku: 'فینلەندی', en: 'Finnish' },
  polish: { ar: 'البولندية', ku: 'پۆڵەندی', en: 'Polish' },
  czech: { ar: 'التشيكية', ku: 'چیکی', en: 'Czech' },
  romanian: { ar: 'الرومانية', ku: 'ڕۆمانی', en: 'Romanian' },
  bulgarian: { ar: 'البلغارية', ku: 'بولگاری', en: 'Bulgarian' },
  ukrainian: { ar: 'الأوكرانية', ku: 'ئۆکرانی', en: 'Ukrainian' },
  hungarian: { ar: 'المجرية', ku: 'مەجەری', en: 'Hungarian' },
  greek: { ar: 'اليونانية', ku: 'یۆنانی', en: 'Greek' },
  albanian: { ar: 'الألبانية', ku: 'ئەلبانی', en: 'Albanian' },
  bosnian: { ar: 'البوسنية', ku: 'بۆسنی', en: 'Bosnian' },
  serbian: { ar: 'الصربية', ku: 'سربی', en: 'Serbian' },
  macedonian: { ar: 'المقدونية', ku: 'مەقدۆنی', en: 'Macedonian' },
  lithuanian: { ar: 'الليتوانية', ku: 'لیتوانی', en: 'Lithuanian' },
  azeri: { ar: 'الأذرية', ku: 'ئازەری', en: 'Azerbaijani' },
  azerbaijani: { ar: 'الأذرية', ku: 'ئازەری', en: 'Azerbaijani' },
  kazakh: { ar: 'الكازاخية', ku: 'قەزاخی', en: 'Kazakh' },
  kyrgyz: { ar: 'القيرغيزية', ku: 'قیرغیزی', en: 'Kyrgyz' },
  uzbek: { ar: 'الأوزبكية', ku: 'ئۆزبەکی', en: 'Uzbek' },
  tajik: { ar: 'الطاجيكية', ku: 'تاجیکی', en: 'Tajik' },
  tatar: { ar: 'التترية', ku: 'تەتەری', en: 'Tatar' },
  uyghur: { ar: 'الأويغورية', ku: 'ئویغووری', en: 'Uyghur' },
  uighur: { ar: 'الأويغورية', ku: 'ئویغووری', en: 'Uyghur' },
  chechen: { ar: 'الشيشانية', ku: 'چیچانی', en: 'Chechen' },
  pashto: { ar: 'البشتوية', ku: 'پەشتۆ', en: 'Pashto' },
  dari: { ar: 'الدرية', ku: 'دەری', en: 'Dari' },
  sindhi: { ar: 'السندية', ku: 'سیندی', en: 'Sindhi' },
  gujarati: { ar: 'الغوجاراتية', ku: 'گوجەراتی', en: 'Gujarati' },
  marathi: { ar: 'الماراثية', ku: 'مەراتی', en: 'Marathi' },
  tamil: { ar: 'التاميلية', ku: 'تامیلی', en: 'Tamil' },
  telugu: { ar: 'التيلوغوية', ku: 'تێلوگو', en: 'Telugu' },
  kannada: { ar: 'الكنادية', ku: 'کەنەدا', en: 'Kannada' },
  malayalam: { ar: 'المالايالامية', ku: 'مالایالەم', en: 'Malayalam' },
  assamese: { ar: 'الآسامية', ku: 'ئاسامی', en: 'Assamese' },
  nepali: { ar: 'النيبالية', ku: 'نیپاڵی', en: 'Nepali' },
  sinhala: { ar: 'السنهالية', ku: 'سینهالی', en: 'Sinhala' },
  sinhalese: { ar: 'السنهالية', ku: 'سینهالی', en: 'Sinhala' },
  divehi: { ar: 'الديفيهية', ku: 'دیڤێهی', en: 'Divehi' },
  dhivehi: { ar: 'الديفيهية', ku: 'دیڤێهی', en: 'Divehi' },
  burmese: { ar: 'البورمية', ku: 'بورمی', en: 'Burmese' },
  thai: { ar: 'التايلاندية', ku: 'تایلەندی', en: 'Thai' },
  khmer: { ar: 'الخميرية', ku: 'خمێری', en: 'Khmer' },
  vietnamese: { ar: 'الفيتنامية', ku: 'ڤیەتنامی', en: 'Vietnamese' },
  tagalog: { ar: 'التاغالوغية', ku: 'تاگالۆگ', en: 'Tagalog' },
  filipino: { ar: 'الفلبينية', ku: 'فلیپینی', en: 'Filipino' },
  maranao: { ar: 'المارانوية', ku: 'مارانۆ', en: 'Maranao' },
  hebrew: { ar: 'العبرية', ku: 'عیبری', en: 'Hebrew' },
  amharic: { ar: 'الأمهرية', ku: 'ئەمهەری', en: 'Amharic' },
  somali: { ar: 'الصومالية', ku: 'سۆماڵی', en: 'Somali' },
  swahili: { ar: 'السواحيلية', ku: 'سواحیلی', en: 'Swahili' },
  hausa: { ar: 'الهوسا', ku: 'هاوسا', en: 'Hausa' },
  yoruba: { ar: 'اليوروبا', ku: 'یۆرۆبا', en: 'Yoruba' },
  oromo: { ar: 'الأورومية', ku: 'ئۆرۆمۆ', en: 'Oromo' },
  zulu: { ar: 'الزولو', ku: 'زولو', en: 'Zulu' },
  kinyarwanda: { ar: 'الكينيارواندية', ku: 'کینیاروەندا', en: 'Kinyarwanda' },
  ganda: { ar: 'اللوغندية', ku: 'گاندا', en: 'Ganda' },
  luganda: { ar: 'اللوغندية', ku: 'گاندا', en: 'Ganda' },
  afrikaans: { ar: 'الأفريكانية', ku: 'ئەفریکانی', en: 'Afrikaans' },
  georgian: { ar: 'الجورجية', ku: 'جۆرجی', en: 'Georgian' },
  armenian: { ar: 'الأرمنية', ku: 'ئەرمەنی', en: 'Armenian' },
};

/** Languages listed first, in this order; the rest follow alphabetically. */
export const LANGUAGE_PRIORITY = ['kurdish', 'arabic', 'english', 'turkish', 'persian', 'urdu'];

const key = (language: string | null | undefined) => (language ?? '').trim().toLowerCase();

export function languageLabel(language: string | null | undefined, locale: Locale): string {
  const k = key(language);
  const hit = NAMES[k];
  if (hit) return hit[locale];
  return k ? k.replace(/(^|[\s_-])\p{L}/gu, (m) => m.toUpperCase()) : '—';
}

/** Sort rank: priority languages first (0..n), everything else after. */
export function languageRank(language: string | null | undefined): number {
  const i = LANGUAGE_PRIORITY.indexOf(key(language));
  return i === -1 ? LANGUAGE_PRIORITY.length : i;
}
