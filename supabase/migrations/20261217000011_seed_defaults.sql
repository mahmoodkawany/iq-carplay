-- =============================================================================
-- IQ CarPlay — 011: default data (roles, permissions, plans, settings, sections)
-- Everything here is editable from the admin panel afterwards.
-- No prices, revenue or emergency numbers are invented: set them in the panel.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Roles
-- -----------------------------------------------------------------------------
insert into public.roles (key, name_ar, name_en, description, is_system) values
  ('super_admin',          'مدير عام',          'Super Admin',          'كل الصلاحيات', true),
  ('subscription_manager', 'مدير الاشتراكات',   'Subscription Manager', 'المشتركون والأكواد والأجهزة والتجديد', true),
  ('content_manager',      'مدير المحتوى',      'Content Manager',      'الأقسام والقنوات والمواقع والراديو والخرائط', true),
  ('api_manager',          'مدير الخدمات',      'API Manager',          'خدمات API وبيانات الاعتماد', true),
  ('notification_manager', 'مدير الإشعارات',    'Notification Manager', 'إنشاء وجدولة الإشعارات', true),
  ('accountant',           'محاسب',             'Accountant',           'المدفوعات والتقارير المالية', true),
  ('read_only',            'قراءة فقط',         'Read Only',            'عرض البيانات دون تعديل', true);

-- -----------------------------------------------------------------------------
-- Permissions
-- -----------------------------------------------------------------------------
insert into public.permissions (key, group_key, description_ar) values
  ('dashboard.read',       'dashboard',     'عرض لوحة المعلومات'),
  ('subscribers.read',     'subscribers',   'عرض المشتركين'),
  ('subscribers.write',    'subscribers',   'إضافة وتعديل وأرشفة المشتركين'),
  ('subscribers.delete',   'subscribers',   'حذف المشتركين نهائياً'),
  ('codes.read',           'codes',         'عرض أكواد التفعيل'),
  ('codes.generate',       'codes',         'توليد أكواد التفعيل'),
  ('codes.export',         'codes',         'تصدير الأكواد الجديدة CSV'),
  ('codes.revoke',         'codes',         'إلغاء أكواد التفعيل'),
  ('subscriptions.read',   'subscriptions', 'عرض الاشتراكات والتراخيص والسجل'),
  ('subscriptions.manage', 'subscriptions', 'تجديد وتمديد وإيقاف وإلغاء الاشتراكات'),
  ('plans.write',          'plans',         'إدارة الخطط والأسعار'),
  ('devices.read',         'devices',       'عرض الأجهزة'),
  ('devices.manage',       'devices',       'إعادة تعيين ونقل وحظر الأجهزة'),
  ('payments.read',        'payments',      'عرض المدفوعات'),
  ('payments.write',       'payments',      'تسجيل المدفوعات وتعديل حالتها'),
  ('reports.finance',      'reports',       'التقارير المالية'),
  ('content.read',         'content',       'عرض المحتوى'),
  ('content.write',        'content',       'إدارة الأقسام والقنوات والمواقع والقرآن والراديو والخرائط'),
  ('notifications.read',   'notifications', 'عرض الإشعارات'),
  ('notifications.send',   'notifications', 'إنشاء وجدولة وإرسال الإشعارات'),
  ('api.read',             'api',           'عرض خدمات API وسجلاتها'),
  ('api.write',            'api',           'إضافة وتعديل خدمات API'),
  ('api.secrets',          'api',           'حفظ وتدوير بيانات الاعتماد السرية'),
  ('settings.read',        'settings',      'عرض الإعدادات'),
  ('settings.write',       'settings',      'تعديل إعدادات النظام والدعم'),
  ('app_versions.write',   'settings',      'إدارة تحديثات التطبيق'),
  ('roles.manage',         'roles',         'إدارة المدراء والأدوار والصلاحيات'),
  ('audit.read',           'audit',         'عرض سجل النشاط');

-- super_admin gets everything implicitly (has_permission), but we also map it
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r cross join public.permissions p where r.key = 'super_admin';

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('subscription_manager', array[
     'dashboard.read', 'subscribers.read', 'subscribers.write', 'codes.read', 'codes.generate',
     'codes.revoke', 'subscriptions.read', 'subscriptions.manage', 'devices.read', 'devices.manage',
     'payments.read', 'payments.write', 'notifications.read']),
  ('content_manager', array[
     'dashboard.read', 'content.read', 'content.write', 'notifications.read']),
  ('api_manager', array[
     'dashboard.read', 'api.read', 'api.write', 'api.secrets', 'content.read']),
  ('notification_manager', array[
     'dashboard.read', 'notifications.read', 'notifications.send', 'subscribers.read']),
  ('accountant', array[
     'dashboard.read', 'payments.read', 'payments.write', 'reports.finance',
     'subscriptions.read', 'subscribers.read']),
  ('read_only', array[
     'dashboard.read', 'subscribers.read', 'codes.read', 'subscriptions.read', 'devices.read',
     'payments.read', 'content.read', 'notifications.read', 'api.read', 'settings.read'])
) as m (role_key, perms)
join public.roles r on r.key = m.role_key
join public.permissions p on p.key = any (m.perms);

-- -----------------------------------------------------------------------------
-- Plans (prices are 0 until set by the admin; revenue comes from payments only)
-- -----------------------------------------------------------------------------
insert into public.subscription_plans
  (slug, name_ar, name_ku, name_en, description, duration_days, price_iqd, features,
   max_devices, is_trial, is_renewable, is_custom, sort_order)
values
  ('trial',      'مجاني',        'بێبەرامبەر', 'Free trial', 'شهر مجاني يبدأ من أول تفعيل', 30, 0,
   '{live_tv,youtube,quran,radio,websites}', 1, true, false, false, 0),
  ('monthly',    'شهري',         'مانگانە',    'Monthly',    null, 30, 0,
   '{live_tv,youtube,quran,radio,websites}', 1, false, true, false, 10),
  ('quarterly',  'ثلاثة أشهر',   'سێ مانگ',    '3 months',   null, 90, 0,
   '{live_tv,youtube,quran,radio,websites}', 1, false, true, false, 20),
  ('semiannual', 'ستة أشهر',     'شەش مانگ',   '6 months',   null, 180, 0,
   '{live_tv,youtube,quran,radio,websites}', 1, false, true, false, 30),
  ('annual',     'سنوي',         'ساڵانە',     'Annual',     null, 365, 0,
   '{live_tv,youtube,quran,radio,websites}', 1, false, true, false, 40),
  ('custom',     'اشتراك مخصص',  'تایبەت',     'Custom',     'حدد المدة عند توليد الكود', 30, 0,
   '{live_tv,youtube,quran,radio,websites}', 1, false, true, true, 50);

-- -----------------------------------------------------------------------------
-- Support & subscription settings
-- -----------------------------------------------------------------------------
insert into public.support_settings
  (whatsapp_message, expired_title, expired_body, activation_help_text,
   trial_enabled, trial_days, grace_days, license_check_hours, offline_license_hours)
values (
  E'مرحباً، أرغب بتجديد اشتراكي في IQ CarPlay.\nرقم المشترك: {subscriber_ref}\nمعرّف الترخيص: {license_id}',
  'انتهت مدة اشتراكك',
  'شكراً لاستخدامك IQ CarPlay. انتهت مدة اشتراكك، يمكنك التواصل معنا لتجديد الاشتراك والاستمرار باستخدام خدمات التطبيق.',
  'أدخل كود التفعيل المكوّن من 12 رمزاً. يحصل كل مشترك مؤهل على شهر مجاني (30 يوماً) يبدأ من لحظة التفعيل الناجح.',
  true, 30, 0, 6, 72
);

-- -----------------------------------------------------------------------------
-- App settings (is_public = delivered to the app)
-- -----------------------------------------------------------------------------
insert into public.app_settings (key, value, is_public, description) values
  ('activation.device_max_failures',         '5',     false, 'محاولات فاشلة للجهاز قبل القفل المؤقت'),
  ('activation.device_window_minutes',       '15',    false, 'نافذة احتساب محاولات الجهاز (دقائق)'),
  ('activation.device_max_failures_per_day', '20',    false, 'الحد اليومي للمحاولات الفاشلة لكل جهاز'),
  ('activation.ip_max_failures',             '30',    false, 'محاولات فاشلة لكل IP قبل القفل (مرتفع بسبب مشاركة IP لدى شركات الاتصال)'),
  ('activation.ip_window_minutes',           '15',    false, 'نافذة احتساب محاولات IP (دقائق)'),
  ('trial.one_per_device',                   'true',  false, 'فترة مجانية واحدة لكل جهاز (بالإضافة إلى المشترك ورقم الهاتف)'),
  ('license.require_device_signature',       'false', false, 'إلزام توقيع الطلبات بمفتاح Android Keystore'),
  ('license.require_play_integrity',         'false', false, 'إلزام Play Integrity عند التفعيل'),
  ('app.name',                               '"IQ CarPlay"',                  true, 'اسم التطبيق'),
  ('app.tagline',                            '"SMART AUTOMOTIVE EXPERIENCE"', true, 'الشعار بالإنجليزية'),
  ('app.tagline_ar',                         '"كلشي تحتاجه بطريقك"',          true, 'الشعار بالعربية'),
  ('app.default_locale',                     '"ar"',  true,  'اللغة الافتراضية'),
  ('app.min_supported_version_code',         '1',     true,  'أقل إصدار مدعوم من التطبيق');

-- -----------------------------------------------------------------------------
-- Home sections (order / enable / premium are editable)
-- Maps, contacts, notifications, subscription and settings are always free:
-- an expired subscription must never block calls, emergency numbers or navigation.
-- -----------------------------------------------------------------------------
insert into public.app_sections (key, type, title_ar, title_ku, title_en, icon, color, sort_order, is_premium, is_system) values
  ('youtube',         'youtube',         'YouTube',         'یوتیوب',       'YouTube',         'youtube',     '#FF3B30', 10,  true,  true),
  ('live_tv',         'live_tv',         'البث المباشر',     'پەخشی ڕاستەوخۆ', 'Live TV',         'tv',          '#2F80ED', 20,  true,  true),
  ('quran',           'quran',           'القرآن الكريم',    'قورئانی پیرۆز',  'Holy Quran',      'book-open',   '#27AE60', 30,  true,  true),
  ('maps',            'maps',            'خرائط Google',     'نەخشەی Google', 'Google Maps',     'map',         '#34A853', 40,  false, true),
  ('websites',        'websites',        'المواقع الإلكترونية', 'ماڵپەڕەکان',   'Websites',        'globe',       '#56CCF2', 50,  true,  true),
  ('contacts',        'contacts',        'جهات الاتصال',     'پەیوەندییەکان',  'Contacts',        'phone',       '#9B51E0', 60,  false, true),
  ('radio',           'radio',           'الراديو',          'ڕادیۆ',         'Radio',           'radio',       '#F2994A', 70,  true,  true),
  ('notifications',   'notifications',   'الإشعارات',        'ئاگادارکردنەوەکان', 'Notifications', 'bell',        '#F2C94C', 80,  false, true),
  ('favorites',       'favorites',       'المفضلة',          'دڵخوازەکان',    'Favorites',       'heart',       '#EB5757', 90,  false, true),
  ('my_subscription', 'my_subscription', 'اشتراكي',          'بەشداریکردنم',  'My subscription', 'badge-check', '#2D9CDB', 100, false, true),
  ('settings',        'settings',        'الإعدادات',        'ڕێکخستنەکان',   'Settings',        'settings',    '#828282', 110, false, true);

-- -----------------------------------------------------------------------------
-- Live TV defaults (from the project brief)
-- -----------------------------------------------------------------------------
insert into public.channel_categories (slug, name_ar, name_ku, name_en, sort_order) values
  ('news',    'أخبار', 'هەواڵ',  'News',    10),
  ('general', 'عامة',  'گشتی',   'General', 20);

insert into public.tv_channels (name_ar, name_ku, name_en, category_id, country, stream_type, stream_url, sort_order)
select 'روداو', 'ڕووداو', 'Rudaw', c.id, 'IQ', 'hls',
       'https://live.rudaw.net/hls/rudaw-tv/stream_1080p.m3u8', 10
  from public.channel_categories c where c.slug = 'news';

insert into public.tv_channels (name_ar, name_ku, name_en, category_id, country, stream_type, stream_url, sort_order)
select 'آفا ميديا', 'ئاڤا میدیا', 'Ava Media', c.id, 'IQ', 'hls',
       'https://avam1.site/upload/images/720.m3u8', 20
  from public.channel_categories c where c.slug = 'general';

-- -----------------------------------------------------------------------------
-- Quran: reciters are mapped to Quran Foundation recitation ids from the
-- admin panel ("اختبار API") — ids are not guessed here.
-- -----------------------------------------------------------------------------
insert into public.quran_reciters (name_ar, name_en, sort_order) values
  ('مشاري العفاسي',        'Mishary Rashid Alafasy',   10),
  ('عبدالباسط عبدالصمد',   'Abdul Basit Abdul Samad',  20),
  ('ماهر المعيقلي',        'Maher Al Muaiqly',         30),
  ('عبدالرحمن السديس',     'Abdur-Rahman As-Sudais',   40),
  ('فارس عباد',            'Fares Abbad',              50),
  ('سعد الغامدي',          'Saad Al-Ghamdi',           60),
  ('ياسر الدوسري',         'Yasser Al-Dosari',         70);

insert into public.quran_settings (is_enabled, default_reciter_id)
select true, id from public.quran_reciters where name_en = 'Mishary Rashid Alafasy';

-- -----------------------------------------------------------------------------
-- API integrations (disabled until credentials are saved from the panel)
-- -----------------------------------------------------------------------------
insert into public.api_integrations (key, name, base_url, auth_type, token_url, scopes, is_system, environment) values
  ('quran_foundation', 'Quran Foundation', 'https://apis.quran.foundation', 'oauth2_client_credentials',
   'https://oauth2.quran.foundation/oauth2/token', 'content', true, 'production'),
  ('google_maps',      'Google Maps Platform', 'https://maps.googleapis.com', 'api_key', null, null, true, 'production'),
  ('youtube_data',     'YouTube Data API', 'https://www.googleapis.com/youtube/v3', 'api_key', null, null, true, 'production'),
  ('firebase_fcm',     'Firebase Cloud Messaging', 'https://fcm.googleapis.com', 'oauth2_client_credentials',
   'https://oauth2.googleapis.com/token', 'https://www.googleapis.com/auth/firebase.messaging', true, 'production');
