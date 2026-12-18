# الإعداد: Supabase + Vercel

## 1. مشروع Supabase جديد

أنشئ مشروعاً مستقلاً باسم `iq-carplay` (لا تشاركه مع تطبيقات أخرى؛ الترحيلات تسحب صلاحيات `anon` و`authenticated` الافتراضية من مخطط `public` بالكامل).

## 2. تطبيق الترحيلات

باستخدام Supabase CLI:

```bash
supabase link --project-ref YOUR-PROJECT-REF
supabase db push
```

أو من **SQL Editor**: الصق ملفات `supabase/migrations/*.sql` واحداً تلو الآخر بالترتيب الرقمي.

## 3. pg_cron

الترحيل `009` يجدول ثلاث مهام تلقائياً إذا كان pg_cron متاحاً:

| المهمة | التكرار | الوظيفة |
|---|---|---|
| `iqc-expire-subscriptions` | كل 10 دقائق | `expire_due_subscriptions()` |
| `iqc-expiry-reminders` | كل 15 دقيقة | `enqueue_expiry_notifications()` |
| `iqc-cleanup` | يومياً 03:30 UTC | `cleanup_old_records()` |

إذا ظهرت رسالة `pg_cron not scheduled`: فعّل pg_cron من **Database → Extensions** ثم نفّذ:

```sql
select cron.schedule('iqc-expire-subscriptions', '*/10 * * * *', 'select public.expire_due_subscriptions()');
select cron.schedule('iqc-expiry-reminders',     '*/15 * * * *', 'select public.enqueue_expiry_notifications()');
select cron.schedule('iqc-cleanup',              '30 3 * * *',   'select public.cleanup_old_records()');
```

> حالة الاشتراك تُحسب دائماً لحظياً من وقت الخادم، فتأخر هذه المهام لا يمنح أحداً وصولاً إضافياً؛ المهام تحدّث العمود المخزّن وتجهّز التذكيرات فقط.

## 4. المدير الأول (Super Admin)

1. **Authentication → Users → Add user**: بريدك وكلمة مرور قوية.
2. انسخ الـ UUID الخاص بالمستخدم.
3. في **SQL Editor**:

```sql
select public.bootstrap_super_admin('UUID-هنا', 'اسمك');
```

تعمل هذه الدالة مرة واحدة فقط (عندما لا يوجد Super Admin)، ولا يمكن استدعاؤها عبر API. وجود Super Admin نشط واحد على الأقل مضمون بقيد في قاعدة البيانات.

## 5. الأسرار

```bash
pnpm keys:generate
```

ينتج كل متغيرات `IQC_*` للخادم، والمفتاح العام `EXPO_PUBLIC_LICENSE_PUBLIC_KEY` للتطبيق (عام وآمن داخل APK). احفظ الناتج في مدير كلمات مرور. القائمة الكاملة مع الشرح في `.env.example`.

**أو من لوحة التحكم:** بعد تسجيل الدخول افتح **إعدادات النظام ← توليد مفاتيح الخادم**. تُولَّد المفاتيح داخل المتصفح (WebCrypto) ولا تُرسل إلى أي خادم، وبالصيغة نفسها (مختبرة بأن `loadConfig` يقبلها). الصفحة نفسها تعرض أي المتغيرات مضبوطة في Vercel وأيها مفقود (الأسماء فقط).

> **تحذير:** فقدان `IQC_CODE_PEPPERS` يعني أن كل الأكواد غير المستخدمة تصبح غير صالحة. وفقدان `IQC_MASTER_KEYS` يعني فقدان بيانات اعتماد خدمات API المشفرة. احتفظ بنسخة احتياطية آمنة.

## 6. Vercel

- **Root Directory:** `apps/admin`
- **Framework:** Next.js
- **Install Command:** `pnpm install` (من جذر المستودع؛ Vercel يكتشف pnpm workspaces)
- **Environment Variables:** كل ما في `.env.example` (مفاتيح Supabase من **Project Settings → API Keys**)
- `SUPABASE_SECRET_KEY` لا يُضاف أبداً بالبادئة `NEXT_PUBLIC_`.
- بديل تلقائي لـ `SUPABASE_SECRET_KEY`: الدالة `supabase/functions/iqc-server-key` (منشورة بـ `verify_jwt = false`) تعطي الخادم مفتاح المشروع السري عند تقديم `IQC_KEY_BOOTSTRAP_TOKEN` المحفوظ في Vercel، فلا حاجة لنسخ المفتاح يدوياً. امتلاك هذا الرمز يساوي امتلاك المفتاح السري نفسه. للتدوير: رمز عشوائي جديد ← ضع SHA-256 له في الدالة وأعد نشرها ← حدّث المتغير في Vercel وأعد النشر.

بعد النشر: `GET https://YOUR-DOMAIN/api/v1/health` يجب أن يعيد `{"ok":true,"configured":true,...}`.

أي تغيير في متغيرات البيئة يتطلب **Redeploy** ليسري.

## 6.0 Quran Foundation

1. من [Developer Console](https://api-docs.quran.foundation/request-access) احصل على Client ID و Client Secret. مفاتيح **prelive** للتجربة، ومفاتيح **production** للإطلاق.
2. **من لوحة التحكم (الأسهل):** إدارة API ← أدخل Client ID و Client Secret واختر البيئة ← «حفظ المفاتيح» ← «اختبار الاتصال». يُشفَّر السر على الخادم بـ `IQC_MASTER_KEYS` (AES-256-GCM) قبل حفظه، ولا يُعرض مرة أخرى، ولا ترى قاعدة البيانات النص الأصلي. يتطلب إكمال إعداد الخادم (القسم 5) أولاً.
   **أو من Vercel:** `QURAN_FOUNDATION_CLIENT_ID` و `QURAN_FOUNDATION_CLIENT_SECRET` و `QURAN_FOUNDATION_ENV`. متغيرات Vercel لها الأولوية على المحفوظ في اللوحة.
   الصلاحيات المطلوبة افتراضياً `content.quran.read content.audio.read content.translations.read content.tafsirs.read`. إن لم تُمنح الترجمة والتفسير يعيد الخادم طلب الرمز بالنص والتلاوة فقط.
4. **القراء والتلاوات ← الربط بـ Quran Foundation:** اربط كل قارئ بمعرّف «قارئ السور» المقابل، أو أضفه مباشرة. القارئ غير المربوط لا يظهر في التطبيق.
5. **القرآن الكريم:** فعّل القسم واختر القارئ الافتراضي، وأضف من «الترجمات والتفاسير» الترجمة الكوردية وتفسيراً واجعلهما الافتراضيين. فعّل «الحفظ دون إنترنت» فقط إذا كانت شروط Quran Foundation تسمح بذلك.

## 6.1 المدراء الآخرون

بعد أن يدخل المدير العام: **المدراء والصلاحيات ← إضافة مدير**. يُنشأ الحساب بكلمة مرور مؤقتة تظهر مرة واحدة، ويغيّرها المدير من قائمة حسابه. يتطلب `SUPABASE_SECRET_KEY` في Vercel. امنح صلاحية «إدارة المدراء والأدوار» للمدير العام فقط.

## 6.2 المشروع الحالي

| | |
|---|---|
| Supabase | `foquwtxoscvyzluthpnr` (eu-central-1)، الترحيلات الـ12 مطبّقة |
| Vercel | `iq-carplay` ← https://iq-carplay.vercel.app، Root Directory `apps/admin`، ينشر تلقائياً من `main` |
| مضبوط في Vercel | `NEXT_PUBLIC_SUPABASE_URL`، `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`، `IQC_TRUSTED_IP_HEADER` |
| المدير العام | `mahmoodkawane@gmail.com` |
| مطلوب منك | `SUPABASE_SECRET_KEY` وكل `IQC_*` ومفاتيح `QURAN_FOUNDATION_*` في Vercel، وتفعيل Leaked Password Protection في Supabase Auth |

## 7. إعدادات قابلة للتعديل لاحقاً من لوحة التحكم

- `support_settings`: رقم الدعم، WhatsApp، الرسالة، نص انتهاء الاشتراك، الفترة المجانية ومدتها، مدة السماح، مدة الترخيص دون إنترنت.
- `app_settings`: حدود محاولات التفعيل، فترة مجانية واحدة لكل جهاز، إلزام توقيع Keystore، إلزام Play Integrity.
- **قبل الإطلاق:** أدخل أسعار الخطط (كلها 0 حالياً) وأرقام الطوارئ والخدمات (لم تُضف أرقام افتراضية عمداً، فالرقم الخاطئ في الطوارئ خطر).

## 8. تطبيق Android

التطبيق في `apps/mobile` (Expo SDK 58، Development Build وليس Expo Go، لأنه يحتوي وحدة Kotlin خاصة).

### متغيرات البناء (عامة فقط، لا أسرار)

| المتغير | القيمة |
|---|---|
| `EXPO_PUBLIC_API_URL` | رابط لوحة التحكم المنشورة، مثل `https://iq-carplay.vercel.app` (هو الافتراضي) |
| `EXPO_PUBLIC_LICENSE_PUBLIC_KEY` | اختياري ومُستحسن: قيمة `public_key` من `GET /api/v1/license-key` بعد ضبط `IQC_LICENSE_*` في Vercel. عند ضبطه لا يثق التطبيق بأي مفتاح آخر |
| `EXPO_PUBLIC_LICENSE_KEY_ID` | قيمة `kid` من النقطة نفسها |
| `EAS_PROJECT_ID` | اختياري: يتجاوز معرّف مشروع EAS المحفوظ في `apps/mobile/app.json` |

### البناء عبر EAS

```bash
cd apps/mobile
npx eas-cli login
npx eas-cli build -p android --profile preview      # APK للتجربة
npx eas-cli build -p android --profile production   # AAB لـ Google Play
```

المشروع مربوط: `@mahmoodkawane/iq-carplay` (المعرّف في `apps/mobile/app.json`)، ومستودع GitHub مربوط به، فيمكن البناء من expo.dev مباشرة مع Base directory = `apps/mobile`.
- `preview` ← ملف APK يُثبَّت مباشرة على الهاتف.
- `production` ← ملف AAB لـ Google Play فقط (لا يُثبَّت مباشرة).

الملفات `android/` و`ios/` لا تُحفظ في المستودع؛ تُولَّد عند البناء (Continuous Native Generation).

### قبل أن يعمل التطبيق مع الخادم

1. ضبط `SUPABASE_SECRET_KEY` و`IQC_*` في Vercel (الخطوة 5 و6).
2. إيقاف **Vercel Authentication** لنطاق الإنتاج، وإلا لن يصل التطبيق إلى `/api/v1`.

### الصلاحيات على Android

الإنترنت، جهات الاتصال (قراءة فقط، على الهاتف فقط)، الإشعارات، التشغيل في الخلفية للصوت. **غير مطلوبة ومحجوبة:** حالة الهاتف، الموقع، الميكروفون، الاتصال المباشر (`CALL_PHONE` — الاتصال يفتح لوحة الاتصال)، كتابة جهات الاتصال، الرسم فوق التطبيقات، التخزين.

### تجربة Android Auto

1. ثبّت APK الجديد على الهاتف.
2. افتح IQ CarPlay على الهاتف مرة واحدة (يجهّز قائمة السيارة)، وانتظر قليلاً وأنت متصل بالإنترنت حتى تُحمَّل روابط تلاوات القرّاء.
3. لأن التطبيق ليس من Google Play بعد: افتح إعدادات Android Auto على الهاتف ← اضغط على «الإصدار» عشر مرات حتى تظهر إعدادات المطوّر ← فعّل **مصادر غير معروفة (Unknown sources)**.
4. اربط الهاتف بالسيارة (أو بـ Desktop Head Unit على الكمبيوتر) وسيظهر IQ CarPlay في قائمة تطبيقات الصوت.
