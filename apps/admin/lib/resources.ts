/**
 * Declarative definitions for the admin's CRUD screens. Pure data (shared by
 * server pages, client forms and server actions). Server actions only write
 * the fields declared here; RLS decides whether the admin may write at all.
 */

export type FieldType =
  | 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'url' | 'color'
  | 'tags' | 'number_tags' | 'json' | 'datetime'
  /** https URL of a recording, with an upload button (stored in the public 'media' bucket) */
  | 'audio';

export interface Option {
  value: string;
  label: string;
}

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  help?: string;
  placeholder?: string;
  ltr?: boolean;
  httpsOnly?: boolean;
  options?: Option[];
  /** load options from another table (server side) */
  optionsFrom?: { table: string; value: string; label: string; order?: string };
  nullableSelect?: boolean;
  step?: string;
  /** cannot be changed after creation */
  immutable?: boolean;
  wide?: boolean;
  defaultValue?: unknown;
}

export type ColumnKind = 'text' | 'bool' | 'enabled' | 'money' | 'number' | 'date' | 'datetime' | 'code' | 'color' | 'option' | 'tags';

export interface ColumnDef {
  field: string;
  label: string;
  kind?: ColumnKind;
}

export interface ResourceDef {
  key: string;
  table: string;
  path: string;
  title: string;
  singular: string;
  description?: string;
  readPerm: string | null;
  writePerm: string;
  pk?: string;
  fields: FieldDef[];
  columns: ColumnDef[];
  order: { column: string; ascending: boolean }[];
  search?: string[];
  canCreate?: boolean;
  canDelete?: boolean;
  /** rows with this boolean column true cannot be deleted */
  protectedFlag?: string;
  singleton?: boolean;
}

import { GOVERNORATES } from './format';

const GOV_OPTIONS: Option[] = GOVERNORATES.map((g) => ({ value: g, label: g }));

const enabled: FieldDef = { name: 'is_enabled', label: 'مفعّل', type: 'boolean', defaultValue: true };
const premium: FieldDef = { name: 'is_premium', label: 'محتوى مدفوع', type: 'boolean', defaultValue: true, help: 'يتطلب اشتراكاً فعالاً' };
const sortOrder: FieldDef = { name: 'sort_order', label: 'ترتيب الظهور', type: 'number', defaultValue: 0 };
const logo: FieldDef = { name: 'logo_url', label: 'رابط الشعار', type: 'url', httpsOnly: true, ltr: true };

const SECTION_TYPES: Option[] = [
  { value: 'youtube', label: 'YouTube' },
  { value: 'live_tv', label: 'البث المباشر' },
  { value: 'quran', label: 'القرآن الكريم' },
  { value: 'maps', label: 'الخرائط' },
  { value: 'websites', label: 'المواقع' },
  { value: 'contacts', label: 'جهات الاتصال' },
  { value: 'radio', label: 'الراديو' },
  { value: 'music', label: 'موسيقى الهاتف (MP3)' },
  { value: 'carbook', label: 'دفتر السيارة (الزيت والتأمين والسنوية)' },
  { value: 'notifications', label: 'الإشعارات' },
  { value: 'favorites', label: 'المفضلة' },
  { value: 'my_subscription', label: 'اشتراكي' },
  { value: 'settings', label: 'الإعدادات' },
  { value: 'webview', label: 'صفحة ويب (WebView)' },
  { value: 'video', label: 'فيديو' },
  { value: 'hls', label: 'بث HLS' },
  { value: 'audio', label: 'صوت' },
  { value: 'external_link', label: 'رابط خارجي' },
  { value: 'api_list', label: 'قائمة من خدمة API' },
];

export const RESOURCES: Record<string, ResourceDef> = {
  plans: {
    key: 'plans', table: 'subscription_plans', path: '/admin/plans',
    title: 'الخطط والأسعار', singular: 'خطة',
    description: 'مدة كل خطة وسعرها وعدد الأجهزة. الأسعار تظهر للمشتركين ولا تؤثر على الإيرادات؛ الإيرادات تُحسب من المدفوعات المسجلة فقط.',
    readPerm: null, writePerm: 'plans.write',
    order: [{ column: 'sort_order', ascending: true }],
    fields: [
      { name: 'name_ar', label: 'الاسم بالعربية', type: 'text', required: true },
      { name: 'name_ku', label: 'الاسم بالكوردية', type: 'text' },
      { name: 'name_en', label: 'الاسم بالإنجليزية', type: 'text', ltr: true },
      { name: 'slug', label: 'المعرّف', type: 'text', required: true, ltr: true, immutable: true, help: 'حروف إنجليزية صغيرة وأرقام فقط، مثل monthly' },
      { name: 'duration_days', label: 'المدة (أيام)', type: 'number', required: true },
      { name: 'price_iqd', label: 'السعر بالدينار العراقي', type: 'number', required: true, defaultValue: 0 },
      { name: 'price_usd', label: 'السعر بالدولار (اختياري)', type: 'number', step: '0.01' },
      { name: 'max_devices', label: 'الحد الأقصى للأجهزة', type: 'number', required: true, defaultValue: 1 },
      { name: 'features', label: 'الخصائص المشمولة', type: 'tags', ltr: true, help: 'مفصولة بفواصل: live_tv, youtube, quran, radio, websites', defaultValue: ['live_tv', 'youtube', 'quran', 'radio', 'websites'] },
      { name: 'description', label: 'الوصف', type: 'textarea', wide: true },
      { name: 'is_active', label: 'مفعّلة', type: 'boolean', defaultValue: true },
      { name: 'is_renewable', label: 'قابلة للتجديد', type: 'boolean', defaultValue: true },
      { name: 'is_trial', label: 'خطة الفترة المجانية', type: 'boolean' },
      { name: 'is_custom', label: 'اشتراك مخصص', type: 'boolean' },
      sortOrder,
    ],
    columns: [
      { field: 'name_ar', label: 'الخطة' },
      { field: 'duration_days', label: 'المدة (يوم)', kind: 'number' },
      { field: 'price_iqd', label: 'السعر', kind: 'money' },
      { field: 'max_devices', label: 'الأجهزة', kind: 'number' },
      { field: 'is_trial', label: 'مجانية', kind: 'bool' },
      { field: 'is_active', label: 'الحالة', kind: 'enabled' },
    ],
  },

  sections: {
    key: 'sections', table: 'app_sections', path: '/admin/sections',
    title: 'إدارة الأقسام', singular: 'قسم',
    description: 'أقسام الصفحة الرئيسية في التطبيق: الترتيب والتفعيل والمحتوى المدفوع. أنواع الأقسام الجديدة كلياً تحتاج إصداراً جديداً من التطبيق.',
    readPerm: 'content.read', writePerm: 'content.write', protectedFlag: 'is_system',
    order: [{ column: 'sort_order', ascending: true }],
    search: ['title_ar', 'key'],
    fields: [
      { name: 'title_ar', label: 'العنوان بالعربية', type: 'text', required: true },
      { name: 'title_ku', label: 'العنوان بالكوردية', type: 'text' },
      { name: 'title_en', label: 'العنوان بالإنجليزية', type: 'text', ltr: true },
      { name: 'key', label: 'المعرّف', type: 'text', required: true, ltr: true, immutable: true },
      { name: 'type', label: 'نوع القسم', type: 'select', required: true, options: SECTION_TYPES },
      { name: 'icon', label: 'الأيقونة', type: 'text', ltr: true, defaultValue: 'circle', help: 'اسم أيقونة Lucide، مثل tv أو radio' },
      { name: 'color', label: 'اللون', type: 'color', defaultValue: '#2F7CF6' },
      { name: 'image_url', label: 'رابط صورة', type: 'url', httpsOnly: true, ltr: true },
      { name: 'api_integration_id', label: 'خدمة API مرتبطة', type: 'select', nullableSelect: true, optionsFrom: { table: 'api_integrations', value: 'id', label: 'name' } },
      { name: 'config', label: 'إعدادات إضافية (JSON)', type: 'json', wide: true, defaultValue: {}, help: 'مثل الرابط لأقسام WebView: {"url": "https://..."}' },
      { name: 'min_app_version', label: 'أقل إصدار للتطبيق', type: 'number', defaultValue: 1 },
      sortOrder, enabled, premium,
    ],
    columns: [
      { field: 'title_ar', label: 'القسم' },
      { field: 'type', label: 'النوع', kind: 'option' },
      { field: 'color', label: 'اللون', kind: 'color' },
      { field: 'sort_order', label: 'الترتيب', kind: 'number' },
      { field: 'is_premium', label: 'مدفوع', kind: 'bool' },
      { field: 'is_enabled', label: 'الحالة', kind: 'enabled' },
    ],
  },

  channels: {
    key: 'channels', table: 'tv_channels', path: '/admin/channels',
    title: 'القنوات التلفزيونية', singular: 'قناة',
    description: 'روابط البث (HLS / DASH / MP4). تأكد من امتلاكك حق إعادة بث كل قناة داخل التطبيق.',
    readPerm: 'content.read', writePerm: 'content.write',
    order: [{ column: 'sort_order', ascending: true }],
    search: ['name_ar', 'name_en'],
    fields: [
      { name: 'name_ar', label: 'الاسم بالعربية', type: 'text', required: true },
      { name: 'name_ku', label: 'الاسم بالكوردية', type: 'text' },
      { name: 'name_en', label: 'الاسم بالإنجليزية', type: 'text', ltr: true },
      { name: 'category_id', label: 'التصنيف', type: 'select', nullableSelect: true, optionsFrom: { table: 'channel_categories', value: 'id', label: 'name_ar', order: 'sort_order' } },
      { name: 'country', label: 'الدولة', type: 'text', ltr: true, placeholder: 'IQ' },
      { name: 'stream_type', label: 'نوع البث', type: 'select', required: true, defaultValue: 'hls', options: [{ value: 'hls', label: 'HLS / M3U8' }, { value: 'dash', label: 'DASH' }, { value: 'mp4', label: 'MP4' }] },
      { name: 'stream_url', label: 'رابط البث', type: 'url', required: true, ltr: true, wide: true },
      { name: 'backup_url', label: 'رابط احتياطي', type: 'url', ltr: true, wide: true },
      { name: 'audio_url', label: 'رابط البث الصوتي', type: 'url', ltr: true, wide: true, help: 'يُستخدم في السيارة (Android Auto) حيث لا يُسمح بالفيديو' },
      logo, sortOrder, enabled, premium,
    ],
    columns: [
      { field: 'name_ar', label: 'القناة' },
      { field: 'category_id', label: 'التصنيف', kind: 'option' },
      { field: 'stream_type', label: 'النوع', kind: 'option' },
      { field: 'sort_order', label: 'الترتيب', kind: 'number' },
      { field: 'is_premium', label: 'مدفوع', kind: 'bool' },
      { field: 'is_enabled', label: 'الحالة', kind: 'enabled' },
    ],
  },

  channel_categories: {
    key: 'channel_categories', table: 'channel_categories', path: '/admin/channels',
    title: 'تصنيفات القنوات', singular: 'تصنيف',
    readPerm: 'content.read', writePerm: 'content.write',
    order: [{ column: 'sort_order', ascending: true }],
    fields: [
      { name: 'name_ar', label: 'الاسم بالعربية', type: 'text', required: true },
      { name: 'name_ku', label: 'الاسم بالكوردية', type: 'text' },
      { name: 'name_en', label: 'الاسم بالإنجليزية', type: 'text', ltr: true },
      { name: 'slug', label: 'المعرّف', type: 'text', required: true, ltr: true, immutable: true },
      sortOrder, enabled,
    ],
    columns: [
      { field: 'name_ar', label: 'التصنيف' },
      { field: 'slug', label: 'المعرّف', kind: 'code' },
      { field: 'sort_order', label: 'الترتيب', kind: 'number' },
      { field: 'is_enabled', label: 'الحالة', kind: 'enabled' },
    ],
  },

  youtube: {
    key: 'youtube', table: 'youtube_links', path: '/admin/youtube',
    title: 'YouTube', singular: 'رابط',
    description: 'روابط فيديوهات وقنوات وقوائم تشغيل تُفتح داخل التطبيق في WebView (صفحة YouTube نفسها)، بدون YouTube Data API وبدون استخراج روابط الفيديو. الصق الرابط فقط: النوع والمعرّف والصورة تُستخرج تلقائياً.',
    readPerm: 'content.read', writePerm: 'content.write',
    order: [{ column: 'sort_order', ascending: true }],
    search: ['title', 'youtube_id'],
    fields: [
      { name: 'title', label: 'العنوان', type: 'text', required: true },
      { name: 'url', label: 'رابط YouTube', type: 'url', required: true, ltr: true, wide: true, httpsOnly: true, help: 'رابط فيديو أو قناة (@name) أو قائمة تشغيل' },
      { name: 'kind', label: 'النوع', type: 'select', defaultValue: 'video', options: [{ value: 'video', label: 'فيديو' }, { value: 'channel', label: 'قناة' }, { value: 'playlist', label: 'قائمة تشغيل' }], help: 'يُحدَّد تلقائياً من الرابط' },
      { name: 'youtube_id', label: 'معرّف YouTube', type: 'text', ltr: true, help: 'يُستخرج تلقائياً من الرابط' },
      { name: 'thumbnail_url', label: 'رابط الصورة المصغرة', type: 'url', httpsOnly: true, ltr: true, help: 'فارغ = صورة الفيديو من YouTube' },
      { name: 'category', label: 'التصنيف', type: 'text' },
      { name: 'description', label: 'الوصف', type: 'textarea', wide: true },
      sortOrder, enabled, premium,
    ],
    columns: [
      { field: 'title', label: 'العنوان' },
      { field: 'kind', label: 'النوع', kind: 'option' },
      { field: 'category', label: 'التصنيف' },
      { field: 'sort_order', label: 'الترتيب', kind: 'number' },
      { field: 'is_enabled', label: 'الحالة', kind: 'enabled' },
    ],
  },

  websites: {
    key: 'websites', table: 'websites', path: '/admin/websites',
    title: 'المواقع الإلكترونية', singular: 'موقع',
    description: 'تُفتح داخل التطبيق (WebView) أو في المتصفح الخارجي. HTTPS فقط.',
    readPerm: 'content.read', writePerm: 'content.write',
    order: [{ column: 'sort_order', ascending: true }],
    search: ['name', 'url'],
    fields: [
      { name: 'name', label: 'الاسم', type: 'text', required: true },
      { name: 'url', label: 'الرابط', type: 'url', required: true, httpsOnly: true, ltr: true, wide: true },
      { name: 'open_mode', label: 'طريقة الفتح', type: 'select', required: true, defaultValue: 'in_app', options: [{ value: 'in_app', label: 'داخل التطبيق' }, { value: 'external', label: 'المتصفح الخارجي' }] },
      { name: 'allowed_hosts', label: 'نطاقات مسموحة إضافية', type: 'tags', ltr: true, help: 'روابط خارج هذه النطاقات تُفتح في المتصفح الخارجي' },
      { name: 'rss_url', label: 'رابط RSS للأخبار', type: 'url', httpsOnly: true, ltr: true, wide: true, help: 'عناوين الأخبار تُقرأ بصوت عربي في تبويب «الأخبار» في السيارة' },
      { name: 'news_in_car', label: 'أخبار مسموعة في السيارة', type: 'boolean' },
      logo,
      { name: 'description', label: 'الوصف', type: 'textarea', wide: true },
      sortOrder, enabled, premium,
    ],
    columns: [
      { field: 'name', label: 'الموقع' },
      { field: 'url', label: 'الرابط', kind: 'code' },
      { field: 'open_mode', label: 'الفتح', kind: 'option' },
      { field: 'is_enabled', label: 'الحالة', kind: 'enabled' },
    ],
  },

  reciters: {
    key: 'reciters', table: 'quran_reciters', path: '/admin/reciters',
    title: 'القراء والتلاوات', singular: 'قارئ',
    description: 'يُربط كل قارئ بمعرّف «قارئ السور» في Quran Foundation ليعمل في التطبيق. النص القرآني نفسه لا يُخزَّن ولا يُعدَّل هنا.',
    readPerm: 'content.read', writePerm: 'content.write',
    order: [{ column: 'sort_order', ascending: true }],
    fields: [
      { name: 'name_ar', label: 'الاسم بالعربية', type: 'text', required: true },
      { name: 'name_en', label: 'الاسم بالإنجليزية', type: 'text', required: true, ltr: true },
      { name: 'external_id', label: 'معرّف قارئ السور (Quran Foundation)', type: 'number', help: 'الأسهل: استخدم «الربط بـ Quran Foundation» أعلى الصفحة. القارئ بلا معرّف لا يظهر في التطبيق.' },
      { name: 'style', label: 'نوع التلاوة', type: 'text', placeholder: 'مرتل / مجود' },
      sortOrder, enabled,
    ],
    columns: [
      { field: 'name_ar', label: 'القارئ' },
      { field: 'name_en', label: 'بالإنجليزية' },
      { field: 'external_id', label: 'معرّف التلاوة', kind: 'number' },
      { field: 'is_enabled', label: 'الحالة', kind: 'enabled' },
    ],
  },

  quran: {
    key: 'quran', table: 'quran_settings', path: '/admin/quran', singleton: true, pk: 'id',
    title: 'القرآن الكريم', singular: 'إعدادات',
    description: 'النص والتلاوات والترجمة والتفسير من Quran Foundation عبر الخادم فقط. في التطبيق: بحث عن السورة (بالعربية أو الكوردية أو الرقم) وعن القارئ. لا يمكن تعديل النص القرآني من هنا.',
    readPerm: 'content.read', writePerm: 'content.write',
    order: [],
    fields: [
      { name: 'is_enabled', label: 'قسم القرآن مفعّل', type: 'boolean' },
      { name: 'default_reciter_id', label: 'القارئ الافتراضي', type: 'select', nullableSelect: true, optionsFrom: { table: 'quran_reciters', value: 'id', label: 'name_ar', order: 'sort_order' } },
      { name: 'featured_surahs', label: 'السور المميزة', type: 'number_tags', ltr: true, help: 'أرقام السور مفصولة بفواصل (1 إلى 114)' },
      { name: 'cache_ttl_seconds', label: 'مدة التخزين المؤقت (ثوانٍ)', type: 'number' },
      { name: 'allow_offline_cache', label: 'السماح بالحفظ للاستماع دون إنترنت', type: 'boolean', help: 'فعّله فقط إذا كانت شروط المصدر تسمح بذلك' },
    ],
    columns: [],
  },

  radio: {
    key: 'radio', table: 'radio_stations', path: '/admin/radio',
    title: 'الراديو', singular: 'محطة',
    readPerm: 'content.read', writePerm: 'content.write',
    order: [{ column: 'sort_order', ascending: true }],
    search: ['name_ar', 'name_en'],
    fields: [
      { name: 'name_ar', label: 'الاسم بالعربية', type: 'text', required: true },
      { name: 'name_ku', label: 'الاسم بالكوردية', type: 'text' },
      { name: 'name_en', label: 'الاسم بالإنجليزية', type: 'text', ltr: true },
      { name: 'stream_url', label: 'رابط البث', type: 'url', required: true, ltr: true, wide: true },
      { name: 'backup_url', label: 'رابط احتياطي', type: 'url', ltr: true, wide: true },
      { name: 'category', label: 'التصنيف', type: 'text' },
      { name: 'country', label: 'الدولة', type: 'text', ltr: true },
      logo, sortOrder, enabled, premium,
    ],
    columns: [
      { field: 'name_ar', label: 'المحطة' },
      { field: 'category', label: 'التصنيف' },
      { field: 'sort_order', label: 'الترتيب', kind: 'number' },
      { field: 'is_premium', label: 'مدفوع', kind: 'bool' },
      { field: 'is_enabled', label: 'الحالة', kind: 'enabled' },
    ],
  },

  maps: {
    key: 'maps', table: 'map_locations', path: '/admin/maps',
    title: 'الخرائط', singular: 'وجهة',
    description: 'وجهات مقترحة تُفتح في تطبيق الخرائط المثبّت على الهاتف للملاحة (بدون Google Maps API). الخرائط متاحة دائماً حتى بعد انتهاء الاشتراك.',
    readPerm: 'content.read', writePerm: 'content.write',
    order: [{ column: 'sort_order', ascending: true }],
    search: ['name', 'address'],
    fields: [
      { name: 'name', label: 'الاسم', type: 'text', required: true },
      { name: 'category', label: 'الفئة', type: 'select', required: true, defaultValue: 'fuel', options: [
        { value: 'fuel', label: 'محطة وقود' }, { value: 'restaurant', label: 'مطعم' }, { value: 'hospital', label: 'مستشفى' },
        { value: 'maintenance', label: 'مركز صيانة' }, { value: 'hotel', label: 'فندق' }, { value: 'parking', label: 'موقف سيارات' }, { value: 'other', label: 'أخرى' }] },
      { name: 'latitude', label: 'خط العرض', type: 'number', required: true, step: 'any', ltr: true },
      { name: 'longitude', label: 'خط الطول', type: 'number', required: true, step: 'any', ltr: true },
      { name: 'governorate', label: 'المحافظة', type: 'select', nullableSelect: true, options: GOV_OPTIONS },
      { name: 'phone', label: 'الهاتف', type: 'text', ltr: true },
      { name: 'address', label: 'العنوان', type: 'text', wide: true },
      sortOrder, enabled,
    ],
    columns: [
      { field: 'name', label: 'الوجهة' },
      { field: 'category', label: 'الفئة', kind: 'option' },
      { field: 'governorate', label: 'المحافظة' },
      { field: 'is_enabled', label: 'الحالة', kind: 'enabled' },
    ],
  },

  service_contacts: {
    key: 'service_contacts', table: 'service_contacts', path: '/admin/service-contacts',
    title: 'أرقام الخدمات والطوارئ', singular: 'رقم',
    description: 'تظهر دائماً في التطبيق ولا تتوقف عند انتهاء الاشتراك. راجع كل رقم طوارئ قبل نشره.',
    readPerm: 'content.read', writePerm: 'content.write',
    order: [{ column: 'sort_order', ascending: true }],
    search: ['name_ar', 'phone'],
    fields: [
      { name: 'name_ar', label: 'الاسم بالعربية', type: 'text', required: true },
      { name: 'name_ku', label: 'الاسم بالكوردية', type: 'text' },
      { name: 'name_en', label: 'الاسم بالإنجليزية', type: 'text', ltr: true },
      { name: 'phone', label: 'الرقم', type: 'text', required: true, ltr: true },
      { name: 'category', label: 'الفئة', type: 'select', required: true, defaultValue: 'service', options: [
        { value: 'emergency', label: 'طوارئ' }, { value: 'police', label: 'شرطة' }, { value: 'ambulance', label: 'إسعاف' },
        { value: 'fire', label: 'دفاع مدني' }, { value: 'roadside', label: 'مساعدة على الطريق' }, { value: 'support', label: 'دعم' }, { value: 'service', label: 'خدمة' }] },
      { name: 'governorate', label: 'المحافظة', type: 'select', nullableSelect: true, options: GOV_OPTIONS, help: 'اتركه فارغاً لكل المحافظات' },
      { name: 'is_emergency', label: 'رقم طوارئ', type: 'boolean' },
      sortOrder, enabled,
    ],
    columns: [
      { field: 'name_ar', label: 'الاسم' },
      { field: 'phone', label: 'الرقم', kind: 'code' },
      { field: 'category', label: 'الفئة', kind: 'option' },
      { field: 'governorate', label: 'المحافظة' },
      { field: 'is_enabled', label: 'الحالة', kind: 'enabled' },
    ],
  },

  app_versions: {
    key: 'app_versions', table: 'app_versions', path: '/admin/app-versions',
    title: 'تحديثات التطبيق', singular: 'إصدار',
    description: 'الإصدار الإلزامي يمنع الإصدارات الأقدم من «أقل إصدار مدعوم» من العمل حتى التحديث.',
    readPerm: 'settings.read', writePerm: 'app_versions.write',
    order: [{ column: 'version_code', ascending: false }],
    fields: [
      { name: 'version_name', label: 'اسم الإصدار', type: 'text', required: true, ltr: true, placeholder: '1.0.0' },
      { name: 'version_code', label: 'رقم البناء (versionCode)', type: 'number', required: true },
      { name: 'min_supported_code', label: 'أقل إصدار مدعوم', type: 'number', required: true, defaultValue: 1 },
      { name: 'platform', label: 'المنصة', type: 'select', required: true, defaultValue: 'android', options: [{ value: 'android', label: 'Android' }, { value: 'android_automotive', label: 'Android Automotive' }] },
      { name: 'download_url', label: 'رابط التحميل', type: 'url', httpsOnly: true, ltr: true, wide: true },
      { name: 'release_notes', label: 'ملاحظات الإصدار', type: 'textarea', wide: true },
      { name: 'released_at', label: 'تاريخ الإصدار', type: 'datetime' },
      { name: 'is_mandatory', label: 'تحديث إلزامي', type: 'boolean' },
      { name: 'is_active', label: 'مفعّل', type: 'boolean', defaultValue: true },
    ],
    columns: [
      { field: 'version_name', label: 'الإصدار', kind: 'code' },
      { field: 'version_code', label: 'رقم البناء', kind: 'number' },
      { field: 'platform', label: 'المنصة', kind: 'option' },
      { field: 'is_mandatory', label: 'إلزامي', kind: 'bool' },
      { field: 'released_at', label: 'التاريخ', kind: 'date' },
      { field: 'is_active', label: 'الحالة', kind: 'enabled' },
    ],
  },

  api: {
    key: 'api', table: 'api_integrations', path: '/admin/api',
    title: 'إدارة API', singular: 'خدمة',
    description: 'الخدمات الخارجية التي يمر عبرها التطبيق من خلال الخادم. حالة Quran Foundation واختبار الاتصال أسفل القائمة.',
    readPerm: 'api.read', writePerm: 'api.write', protectedFlag: 'is_system',
    order: [{ column: 'name', ascending: true }],
    fields: [
      { name: 'name', label: 'اسم الخدمة', type: 'text', required: true },
      { name: 'key', label: 'المعرّف', type: 'text', required: true, ltr: true, immutable: true },
      { name: 'base_url', label: 'Base URL', type: 'url', required: true, httpsOnly: true, ltr: true, wide: true },
      { name: 'auth_type', label: 'نوع المصادقة', type: 'select', required: true, defaultValue: 'none', options: [
        { value: 'none', label: 'بدون' }, { value: 'api_key', label: 'API Key' }, { value: 'bearer', label: 'Bearer Token' },
        { value: 'basic', label: 'Basic' }, { value: 'oauth2_client_credentials', label: 'OAuth2 (Client Credentials)' }] },
      { name: 'token_url', label: 'رابط الحصول على الرمز (OAuth2)', type: 'url', httpsOnly: true, ltr: true, wide: true },
      { name: 'scopes', label: 'Scopes', type: 'text', ltr: true },
      { name: 'allowed_headers', label: 'Headers المسموح بها', type: 'tags', ltr: true },
      { name: 'timeout_ms', label: 'مهلة الطلب (ms)', type: 'number', defaultValue: 10000 },
      { name: 'rate_limit_per_minute', label: 'الحد في الدقيقة', type: 'number', defaultValue: 60 },
      { name: 'environment', label: 'البيئة', type: 'select', required: true, defaultValue: 'production', options: [{ value: 'production', label: 'Production' }, { value: 'development', label: 'Development' }] },
      { name: 'is_enabled', label: 'مفعّلة', type: 'boolean' },
    ],
    columns: [
      { field: 'name', label: 'الخدمة' },
      { field: 'base_url', label: 'Base URL', kind: 'code' },
      { field: 'auth_type', label: 'المصادقة', kind: 'option' },
      { field: 'environment', label: 'البيئة', kind: 'option' },
      { field: 'is_enabled', label: 'الحالة', kind: 'enabled' },
    ],
  },

  support: {
    key: 'support', table: 'support_settings', path: '/admin/support', singleton: true, pk: 'id',
    title: 'إعدادات الدعم وWhatsApp', singular: 'إعدادات',
    description: 'تظهر في شاشة التفعيل وصفحة انتهاء الاشتراك. رسالة WhatsApp تقبل {subscriber_ref} و {license_id} و {subscriber_name}، ولا تحتوي كود التفعيل أبداً.',
    readPerm: 'settings.read', writePerm: 'settings.write',
    order: [],
    fields: [
      { name: 'support_phone', label: 'رقم هاتف الدعم', type: 'text', ltr: true, placeholder: '+9647xxxxxxxxx' },
      { name: 'whatsapp_number', label: 'رقم WhatsApp', type: 'text', ltr: true, placeholder: '9647xxxxxxxxx', help: 'أرقام فقط مع رمز الدولة، بدون +' },
      { name: 'whatsapp_message', label: 'رسالة WhatsApp الافتراضية', type: 'textarea', required: true, wide: true },
      { name: 'support_email', label: 'البريد الإلكتروني', type: 'text', ltr: true },
      { name: 'working_hours', label: 'ساعات العمل', type: 'text' },
      { name: 'website_url', label: 'رابط الموقع', type: 'url', httpsOnly: true, ltr: true },
      { name: 'privacy_policy_url', label: 'رابط سياسة الخصوصية', type: 'url', httpsOnly: true, ltr: true },
      { name: 'expired_title', label: 'عنوان صفحة انتهاء الاشتراك', type: 'text', required: true },
      { name: 'expired_body', label: 'نص صفحة انتهاء الاشتراك', type: 'textarea', required: true, wide: true },
      { name: 'activation_help_text', label: 'نص شاشة التفعيل', type: 'textarea', required: true, wide: true },
      { name: 'renewal_price_iqd', label: 'سعر التجديد المعروض (د.ع)', type: 'number' },
      { name: 'show_call_button', label: 'إظهار زر الاتصال', type: 'boolean' },
      { name: 'show_renew_button', label: 'إظهار زر التجديد عبر WhatsApp', type: 'boolean' },
      { name: 'trial_enabled', label: 'الفترة المجانية مفعّلة', type: 'boolean' },
      { name: 'trial_days', label: 'مدة الفترة المجانية (أيام)', type: 'number', required: true },
      { name: 'grace_days', label: 'مدة السماح بعد الانتهاء (أيام)', type: 'number', required: true },
      { name: 'license_check_hours', label: 'التحقق من الترخيص كل (ساعات)', type: 'number', required: true },
      { name: 'offline_license_hours', label: 'مدة العمل دون إنترنت (ساعات)', type: 'number', required: true },
      { name: 'travel_dua_audio_url', label: 'تسجيل دعاء السفر', type: 'audio', wide: true, help: 'يُشغَّل في السيارة عند توصيل الهاتف (إذا فعّله المستخدم). ارفع تسجيلاً تملك حق استخدامه.' },
      { name: 'adhan_audio_url', label: 'تسجيل الأذان', type: 'audio', wide: true, help: 'يُرفع في أوقات الصلاة على الهاتف والسيارة لمن فعّل الأذان.' },
      { name: 'adhan_fajr_audio_url', label: 'تسجيل أذان الفجر (اختياري)', type: 'audio', wide: true, help: 'إذا تُرك فارغاً يُستخدم تسجيل الأذان العادي.' },
    ],
    columns: [],
  },

  settings: {
    key: 'settings', table: 'app_settings', path: '/admin/settings', pk: 'key',
    title: 'إعدادات النظام', singular: 'إعداد',
    description: 'قيم بصيغة JSON. الإعدادات «العامة» تُرسل إلى التطبيق.',
    readPerm: 'settings.read', writePerm: 'settings.write', canDelete: false,
    order: [{ column: 'key', ascending: true }],
    search: ['key', 'description'],
    fields: [
      { name: 'key', label: 'المفتاح', type: 'text', required: true, ltr: true, immutable: true },
      { name: 'value', label: 'القيمة (JSON)', type: 'json', required: true, wide: true },
      { name: 'description', label: 'الوصف', type: 'text', wide: true },
      { name: 'is_public', label: 'عام (يُرسل إلى التطبيق)', type: 'boolean' },
    ],
    columns: [
      { field: 'key', label: 'المفتاح', kind: 'code' },
      { field: 'value', label: 'القيمة', kind: 'code' },
      { field: 'description', label: 'الوصف' },
      { field: 'is_public', label: 'عام', kind: 'bool' },
    ],
  },
};
