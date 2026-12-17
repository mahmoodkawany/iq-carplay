# IQ CarPlay

**SMART AUTOMOTIVE EXPERIENCE** — كلشي تحتاجه بطريقك

منصة تجارية متكاملة: تطبيق Android للسيارات والهواتف، لوحة تحكم إدارية، Backend للتراخيص والاشتراكات، وتكامل Android Auto.

## حالة المشروع

| المرحلة | المحتوى | الحالة |
|---|---|---|
| **1** | قاعدة البيانات، نظام التفعيل والاشتراكات، Backend API | ✅ منجزة ومختبرة |
| 2 | لوحة التحكم `/admin` (Next.js + Tailwind + shadcn/ui) | التالية |
| 3 | تطبيق Android (Expo + React Native + Kotlin) | — |
| 4 | الخدمات: القرآن، القنوات، الراديو، الخرائط، الإشعارات، إدارة API | — |
| 5 | Android Auto / Automotive، البناء والنشر، اختبار التكامل | — |

التفاصيل في [docs/roadmap.md](docs/roadmap.md).

**هذا ليس إصداراً جاهزاً للنشر بعد.** المرحلة 1 تعمل ومختبرة على PostgreSQL حقيقي (انظر [docs/testing.md](docs/testing.md))، لكن لم تُنشر بعد على مشروع Supabase حقيقي، والتطبيق ولوحة التحكم لم يُبنيا بعد.

## ما تم في المرحلة 1

- **36 جدولاً** (الجداول الـ35 المطلوبة + `role_permissions`) مع Foreign Keys وUnique Constraints وIndexes وRLS على كل جدول.
- **تفعيل ذري** (`redeem_activation_code`): كود ← اشتراك ← ترخيص ← جلسة جهاز في معاملة واحدة مع أقفال صفوف، مختبر تحت تزامن حقيقي.
- **أكواد آمنة**: 12 رمزاً بـ CSPRNG على الخادم فقط، تُخزّن كـ HMAC-SHA256 بمفتاح سري خارج قاعدة البيانات، تظهر للمدير مرة واحدة فقط.
- **فترة مجانية 30 يوماً** تبدأ من أول تفعيل بتوقيت الخادم، ولا تتكرر بإعادة التثبيت (تُقيَّد بالمشترك + رقم الهاتف + الجهاز، وليس بالجهاز وحده).
- **حماية من التخمين**: قفل مؤقت بعد 5 محاولات خاطئة للجهاز، و30 لكل IP (مرتفع عمداً لأن شركات الاتصال في العراق تشارك عناوين IP).
- **رموز الجلسة**: Access Token قصير (EdDSA) + Refresh Token يدور مع كل استخدام ويكشف إعادة الاستخدام، وترخيص موقّع للعمل دون إنترنت مع حماية من تغيير تاريخ الهاتف.
- **ربط الجهاز** عبر مفتاح Android Keystore (توقيع ECDSA) وPlay Integrity كطبقة اختيارية.
- **صلاحيات RBAC** بسبعة أدوار و28 صلاحية، وسجل نشاط غير قابل للتعديل.
- **API** على Next.js: التفعيل، التجديد، حالة الترخيص، تدوير الرموز، الدعم/WhatsApp، توليد الأكواد وتصديرها CSV، إضافة المشتركين.
- **تذكيرات الانتهاء** (7/3/1 يوم وعند الانتهاء) ومهام مجدولة عبر pg_cron.

## هيكل المستودع

```
apps/
  admin/            Next.js — API الآن (/api/v1/*)، لوحة التحكم في المرحلة 2
  mobile/           تطبيق Expo — المرحلة 3
packages/
  shared/           صيغة الأكواد، أنواع API، رسائل الأخطاء (عربي/كوردي/إنجليزي)، منطق الترخيص دون إنترنت
  api/              منطق الترخيص على الخادم: تشفير، رموز، معالجات HTTP، مستودع Supabase
  android-auto/     وحدات Kotlin لـ Android Auto — المرحلة 5
supabase/migrations 11 ملف ترحيل SQL بالترتيب
scripts/            generate-secrets.mjs
docs/               الوثائق
```

## التشغيل

المتطلبات: Node.js 20.11+ و pnpm 10.

```bash
pnpm install
pnpm test            # 67 اختباراً (يشغّل PostgreSQL 17 مدمجاً تلقائياً)
pnpm typecheck
pnpm build:admin
node packages/api/test/e2e/run-e2e.mjs   # اختبار HTTP كامل عبر Next.js (بعد build:admin)
pnpm keys:generate   # توليد الأسرار لبيئة جديدة
```

الإعداد على Supabase وVercel خطوة بخطوة: [docs/setup.md](docs/setup.md).

## الوثائق

- [docs/setup.md](docs/setup.md) — إعداد Supabase وVercel والمدير الأول
- [docs/architecture.md](docs/architecture.md) — البنية، نموذج البيانات، مسار التفعيل
- [docs/security.md](docs/security.md) — نموذج التهديدات، الدفاعات، الحدود، تدوير المفاتيح
- [docs/api.md](docs/api.md) — مرجع API ورموز الأخطاء والرسائل الموقّعة
- [docs/testing.md](docs/testing.md) — ما تم اختباره فعلاً وما لم يُختبر بعد
- [docs/roadmap.md](docs/roadmap.md) — المراحل القادمة والقرارات المطلوبة منك
