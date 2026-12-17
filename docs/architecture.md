# البنية

## المكونات

```
تطبيق Android (Expo)          لوحة التحكم (Next.js /admin)
   │  HTTPS + Bearer access token     │  Supabase Auth (المدراء فقط)
   ▼                                  ▼
Next.js API  /api/v1/*  ── packages/api ──┐
   │ service role (RPC)                   │ JWT المدير (RLS + صلاحيات)
   ▼                                      ▼
Supabase PostgreSQL: جداول + RLS + دوال ذرية + pg_cron
```

- **مستخدمو التطبيق ليسوا مستخدمي Supabase Auth.** يحصلون على رموز من خادم IQ CarPlay بعد التحقق من الكود. هذا يُبقي `anon` بلا أي صلاحية على قاعدة البيانات، ويجعل الخادم المصدر الوحيد لحالة الترخيص.
- **المدراء** مستخدمو Supabase Auth مسجّلون في جدول `admins`. كل استدعاء من لوحة التحكم يعمل بـ JWT المدير، فتُطبَّق RLS وفحص الصلاحية داخل كل دالة.
- الأسرار (مفاتيح HMAC، مفتاح التوقيع، المفتاح الرئيسي للتشفير) في متغيرات بيئة الخادم فقط، لا في قاعدة البيانات ولا في APK.

## نموذج الترخيص

```
subscriber (المشترك، رقم مشترك ref_no)
  └─ subscription (اشتراك واحد: الخطة، starts_at, ends_at, max_devices)
       └─ license (الترخيص: public_id مثل IQ-1A2B3C4D، يظهر للدعم)
            └─ device_sessions (جلسة لكل جهاز نشط ≤ max_devices)
                 └─ devices (جهاز = HMAC(معرّف الجهاز))
activation_codes ── تُستهلك مرة واحدة لتبدأ/تمدد الفترة، ثم تبقى صالحة لإعادة الدخول على نفس الجهاز فقط
subscription_renewals ── كل تغيير في الفترة (أول تفعيل، تجديد، تمديد، تعديل إداري)
```

## مسار التفعيل (`redeem_activation_code`، معاملة واحدة)

1. التحقق من القفل المؤقت (الجهاز / IP).
2. البحث عن الكود بالـ HMAC مع `FOR UPDATE` (التفعيلات المتزامنة للكود نفسه تُنفَّذ بالتسلسل).
3. تسجيل الجهاز أو تحديثه (`ON CONFLICT` يقفل الصف أيضاً).
4. **كود مستخدم مسبقاً:** إعادة دخول على نفس الجهاز (`reinstalled`) أو جهاز إضافي ضمن الحد (`device_added`). الفترة لا تتغير أبداً.
5. **كود جديد:** التحقق من الصلاحية، الأهلية للفترة المجانية، حد الأجهزة، **ثم** التعديل:
   - أول تفعيل: `starts_at = now()` من الخادم، `ends_at = now() + المدة`.
   - تجديد: `ends_at = max(now, ends_at) + المدة` (الأيام المتبقية لا تضيع).
   - كود بمدة 0: كود استعادة/نقل يربط جهازاً دون تغيير الفترة.
6. ربط الجهاز: جلسة جديدة، والجلسة السابقة لنفس الجهاز تُستبدل، والجهاز ينفصل عن أي ترخيص آخر.
7. تسجيل في `activation_logs` و`activation_attempts`.

ترتيب الأقفال ثابت في كل الدوال (كود ← جهاز ← مشترك ← اشتراك ← ترخيص) لتجنب الـ deadlocks.

## حالات الاشتراك

تُحسب في `effective_subscription_status()` من وقت الخادم:

| الحالة | الشرط |
|---|---|
| `revoked` | الترخيص أو الاشتراك ملغى |
| `suspended` | موقوف من الإدارة |
| `pending_activation` | أُنشئ من الإدارة ولم يُفعَّل الكود بعد |
| `expired` | `now() ≥ ends_at + مدة السماح` |
| `trial` | فترة مجانية سارية |
| `active` | اشتراك مدفوع ساري |

`has_access` = `trial` أو `active` فقط. الخرائط، جهات الاتصال، أرقام الطوارئ، صفحة «اشتراكي» والإعدادات أقسام مجانية دائماً (`is_premium = false`) فلا تتوقف أبداً عند انتهاء الاشتراك.

## الرموز

| الرمز | الصيغة | المدة | التخزين في الهاتف |
|---|---|---|---|
| Access token | JWT EdDSA (Ed25519) | 15 دقيقة | ذاكرة |
| Refresh token | 256 بت عشوائي، يُخزَّن في القاعدة كـ HMAC | 90 يوماً، يتبدّل مع كل استخدام | Secure Store |
| Offline licence | JWS EdDSA موقّع | 72 ساعة كحد أقصى، ولا يتجاوز نهاية الاشتراك | Secure Store |

التطبيق يتحقق من الترخيص دون إنترنت بالمفتاح **العام** فقط، ويقيس الوقت المنقضي بساعة الجهاز الرتيبة (`elapsedRealtime`) لا بتاريخ الهاتف (`packages/shared/src/offline.ts`).

## الجداول (36)

| المجال | الجداول |
|---|---|
| الصلاحيات | `admins`, `roles`, `permissions`, `role_permissions` |
| الاشتراكات | `subscribers`, `subscription_plans`, `subscriptions`, `licenses`, `subscription_renewals` |
| التفعيل | `activation_codes`, `activation_attempts`, `activation_logs` |
| الأجهزة | `devices`, `device_sessions`, `device_tokens` |
| المال | `payments`, `payment_records` (سجل ثابت لكل حدث) |
| المحتوى | `app_sections`, `tv_channels`, `channel_categories`, `youtube_links`, `websites`, `quran_settings`, `quran_reciters`, `radio_stations`, `map_locations`, `service_contacts`, `favorites` |
| الإشعارات | `notifications` |
| الخدمات | `api_integrations`, `api_credentials` (مشفّرة)، `api_logs` |
| النظام | `app_settings`, `support_settings`, `app_versions`, `audit_logs` (إضافة فقط) |

لا يوجد جدول لنص القرآن: النص يأتي من Quran Foundation API عبر الخادم، ولا يمكن للإدارة تعديله.

## الأدوار

| الدور | أبرز الصلاحيات |
|---|---|
| Super Admin | كل شيء، بما فيه تصدير CSV وإعادة تفعيل ترخيص ملغى |
| Subscription Manager | المشتركون، توليد وإلغاء الأكواد، الاشتراكات، الأجهزة، المدفوعات |
| Content Manager | الأقسام، القنوات، YouTube، المواقع، القرآن، الراديو، الخرائط |
| API Manager | خدمات API وبيانات الاعتماد |
| Notification Manager | الإشعارات |
| Accountant | المدفوعات والتقارير المالية |
| Read Only | عرض فقط |

القائمة الكاملة للصلاحيات في `supabase/migrations/20261217000011_seed_defaults.sql`.
