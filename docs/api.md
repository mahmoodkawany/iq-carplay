# مرجع API — `/api/v1`

- كل الاستجابات JSON مع `cache-control: no-store`.
- اللغة: ترويسة `x-iqc-locale: ar | ku | en` (أو `Accept-Language`). الافتراضي العربية.
- كل خطأ: `{ "ok": false, "error": "<code>", "message": "<نص للمستخدم>" }`.
- `device.id_hash` = SHA-256 (hex) لـ `ANDROID_ID + salt` خاص بالتطبيق، يُحسب على الجهاز. لا يُرسل ANDROID_ID نفسه أبداً.

## تطبيق Android

### `POST /activate`
```json
{
  "code": "ABCD-EFGH-JKLM",
  "device": { "id_hash": "<64 hex>", "platform": "android", "manufacturer": "Samsung",
              "model": "SM-A546E", "os_version": "14", "app_version": "1.0.0" },
  "public_key": "<base64 SPKI من Android Keystore — اختياري>",
  "timestamp": 1765970000000,
  "signature": "<base64 DER ECDSA — مطلوب إذا أُرسل public_key>",
  "integrity_token": "<Play Integrity standard token — اختياري>"
}
```
الاستجابة `200`:
```json
{
  "ok": true,
  "event": "activated | renewed | reinstalled | device_added",
  "entitlement": {
    "license_id": "IQ-1A2B3C4D", "subscriber_ref": 10001, "subscriber_name": null,
    "subscriber_phone": null, "status": "trial", "has_access": true, "in_grace": false,
    "is_trial": true, "starts_at": "...", "ends_at": "...", "access_ends_at": "...",
    "server_time": "...", "max_devices": 1,
    "plan": { "id": "...", "slug": "trial", "name_ar": "مجاني", "features": ["live_tv", "..."] }
  },
  "access_token": "...", "access_expires_at": "...",
  "refresh_token": "...", "refresh_expires_at": "...",
  "offline_license": "<JWS>"
}
```

### `POST /auth/refresh`
```json
{ "refresh_token": "...", "device": { "id_hash": "...", "app_version": "1.0.1" },
  "timestamp": 1765970000000, "signature": "<مطلوب إذا رُبطت الجلسة بمفتاح Keystore>" }
```
يعيد نفس حزمة الرموز مع `refresh_token` **جديد**. احفظه فوراً. الرمز السابق يُقبل مرة واحدة خلال دقيقتين فقط (في حال ضاعت الاستجابة)، وبعدها يُعتبر سرقة ويلغي الجلسة.

### `GET /license` — `Authorization: Bearer <access_token>`
الحالة الحالية من الخادم مع ترخيص دون إنترنت جديد و`check_interval_hours`.

### `POST /license/renew` — Bearer
نفس جسم `/activate` (كود تجديد أو مدفوع). `device.id_hash` يجب أن يطابق الجهاز صاحب الرمز.

### `POST /auth/logout` — Bearer
### `GET /notifications?limit=30` — Bearer
صندوق الإشعارات داخل التطبيق (لا Firebase ولا Push). يعيد ما نُشر لهذا المشترك خلال آخر 60 يوماً: للجميع، أو لحالة اشتراكه، أو له وحده. يسحبه التطبيق عند الفتح وبفحص دوري، ويعرض الجديد كإشعار محلي. تذكيرات الانتهاء يجدولها التطبيق أيضاً محلياً من `ends_at`.
```json
{ "ok": true, "items": [{ "id": "…", "title": "…", "body": "…", "image_url": null, "link_url": "iqcarplay://subscription", "category": "expiry", "published_at": "…" }], "server_time": "…" }
```

### `GET /support` (عام، وBearer اختياري)
إعدادات الدعم، ونص WhatsApp جاهز، ورابط `wa.me`. مع Bearer صالح يتضمن النص رقم المشترك ومعرّف الترخيص (لا يتضمن الكود أبداً).

### `GET /content` — Bearer
كل ما يعرضه التطبيق من لوحة التحكم: `sections`، `channel_categories`، `channels`، `youtube`، `websites`، `radio`، `maps`، `service_contacts`، الإعدادات العامة، وآخر إصدار Android (`app_version`). يُحفظ في الهاتف للعمل دون إنترنت.

بدون اشتراك فعّال تبقى العناصر المدفوعة ظاهرة مع `locked: true` لكن **بلا روابط**: `stream_url`/`backup_url`/`audio_url` للقنوات، و`url`/`youtube_id` لـ YouTube، و`url`/`allowed_hosts` للمواقع، و`stream_url`/`backup_url` للراديو، و`config` للأقسام المدفوعة. الخرائط وأرقام الطوارئ والخدمات والأقسام المجانية لا تُقفل أبداً.

### `GET /license-key` (عام)
`{ kid, alg: "EdDSA", crv: "Ed25519", public_key }` — المفتاح العام (32 بايت، base64url) الذي يوقّع الترخيص دون إنترنت. التطبيق يثبّته (pinning) بعد أول جلب، أو يُضمَّن وقت البناء في `EXPO_PUBLIC_LICENSE_PUBLIC_KEY` وهو الأقوى.

### القرآن الكريم — Bearer، ومن Quran Foundation عبر الخادم فقط

المفاتيح على الخادم فقط. النص يُمرَّر كما هو دون تعديل أو تخزين دائم. يعيد `503 service_unavailable` إذا كان قسم القرآن معطلاً من لوحة التحكم أو المفاتيح غير مضبوطة أو Quran Foundation لا يستجيب.

- `GET /quran` ← `{ chapters: [{number, name_ar, name_en, name_ku, verses, place}], featured, reciters, default_reciter_id, translations: [{id, name, author, language, is_default}], tafsirs: […], allow_offline_cache }`. لا يظهر إلا القرّاء المربوطون والترجمات والتفاسير المفعّلة من لوحة التحكم.
- `GET /quran/chapters/{1..114}?translation={id|default}` ← `{ chapter, translation, verses: [{key: "1:1", text, translation}] }`. النص بالرسم العثماني كما هو، والترجمة (مثل الكوردية) نصاً عادياً بلا HTML.
- `GET /quran/tafsir?tafsir={id|default}&verse=2:255` ← `{ verse, tafsir: {id, name, author, language}, text }`.
- `GET /quran/search?q=…` ← `{ surahs: [...], reciters: [...] }`. يبحث في اسم السورة بالعربية والكوردية والإنجليزية وبالرقم (يتجاهل التشكيل والهمزات والتاء المربوطة وكلمة «سورة» والفروق بين الحروف الكوردية والعربية)، وفي أسماء القرّاء المربوطين.
- `GET /quran/audio/all?reciter={uuid}` ← `{ reciter_id, items: [{chapter, url, duration_ms}] }` كل سور القارئ في طلب واحد (روابط https فقط)، يستخدمه التطبيق لتجهيز Android Auto.
- `GET /quran/audio?reciter={uuid}&chapter={1..114}` ← `{ url, format, size_bytes, duration_ms, allow_offline_cache }` لتلاوة السورة كاملة (Media3 / Android Auto).

### `GET /health`

## لوحة التحكم — `Authorization: Bearer <Supabase access token للمدير>`

### `POST /admin/codes`
```json
{ "count": 10, "kind": "trial | paid | renewal", "plan_id": "<uuid>",
  "duration_days": null, "max_devices": null, "subscriber_id": null,
  "unused_valid_days": 30, "note": null, "format": "json | csv" }
```
- `count` من 1 إلى 100. `duration_days: 0` = كود استعادة/نقل لا يغيّر الفترة.
- `kind = trial` يتطلب خطة تجريبية، و`paid/renewal` خطة مدفوعة.
- `json`: الأكواد بالنص الواضح **مرة واحدة فقط**. `csv`: يتطلب `codes.export`، ملف UTF-8 مع BOM (يفتح بالعربية في Excel)، ويُسجَّل التصدير.

### `POST /admin/subscribers`
```json
{ "full_name": "...", "phone": "0770 123 4567", "email": null, "governorate": "كركوك",
  "notes": null, "plan_id": "<uuid>", "max_devices": null,
  "generate_code": true, "code_kind": "paid", "duration_days": null, "unused_valid_days": null }
```
ينشئ مشتركاً باشتراك «بانتظار التفعيل» وكوداً مخصصاً له. رقم الهاتف يُوحَّد إلى `+964...`.

### `POST /admin/codes/lookup`
`{ "code": "ABCD-EFGH-JKLM" }` يعيد سجل الكود (دون الـ hash) للدعم الفني.

عمليات الإدارة الأخرى (تجديد، تمديد، إيقاف، إلغاء، إعادة تعيين جهاز، حظر، مدفوعات، إحصائيات) دوال SQL تُستدعى مباشرة من لوحة التحكم بـ JWT المدير: `admin_change_subscription_period`, `admin_set_subscription_state`, `admin_reset_device`, `admin_set_device_blocked`, `admin_record_payment`, `admin_set_payment_status`, `admin_archive_subscriber`, `admin_revoke_activation_code`, `dashboard_stats`.

## الرسائل الموقّعة (Android Keystore — EC P-256, SHA256withECDSA)

التطبيق والخادم يبنيان النص بنفس الدوال في `packages/shared/src/signing.ts`:

| الغرض | النص |
|---|---|
| تفعيل | `IQC1\|activate\|<timestamp>\|<id_hash>\|<public_key>` |
| تجديد | `IQC1\|renew\|<timestamp>\|<id_hash>\|<public_key>` |
| تحديث الرمز | `IQC1\|refresh\|<timestamp>\|<id_hash>\|<sha256 hex لـ refresh_token>` |

**Play Integrity:** `requestHash` = SHA-256 hex لنص التفعيل أعلاه (مع `timestamp = 0` و`public_key` فارغ إذا لم يُستخدم مفتاح).

## رموز الأخطاء

| الرمز | HTTP | المعنى |
|---|---|---|
| `invalid_request` | 400 | جسم غير صالح |
| `invalid_code_format` | 400 | ليس 12 رمزاً من الأبجدية |
| `invalid_code` | 422 | كود غير موجود |
| `code_expired` | 422 | انتهت صلاحية الكود قبل استخدامه |
| `code_revoked` | 422 | الكود ملغى |
| `trial_not_eligible` | 422 | الفترة المجانية مستخدمة سابقاً |
| `trial_disabled` | 422 | الفترة المجانية معطلة |
| `renewal_requires_license` | 422 | كود التجديد يُستخدم من داخل التطبيق |
| `code_not_for_this_license` | 422 | الكود مخصص لمشترك آخر |
| `subscriber_archived` | 422 | المشترك مؤرشف |
| `device_limit_reached` | 403 | وصل الحد الأقصى للأجهزة (يُعاد `license_id`) |
| `device_blocked` | 403 | جهاز محظور |
| `license_suspended` / `license_revoked` | 403 | موقوف / ملغى |
| `signature_required` / `invalid_signature` | 403 | توقيع Keystore مفقود / غير صحيح |
| `integrity_failed` | 403 | فشل Play Integrity (عند إلزامه) |
| `rate_limited` | 429 | قفل مؤقت؛ `retry_after_seconds` وترويسة `Retry-After` |
| `unauthorized` / `session_revoked` / `invalid_refresh_token` / `refresh_expired` | 401 | يلزم إعادة إدخال الكود |
| `forbidden` | 403 | صلاحية الإدارة غير كافية |
| `server_error` | 500 | خطأ في الخادم |
| `service_unavailable` | 503 | الخدمة معطلة أو غير مضبوطة أو المصدر الخارجي لا يستجيب |

النصوص بالعربية والكوردية والإنجليزية في `packages/shared/src/errors.ts` (**النص الكوردي يحتاج مراجعة متحدث أصلي قبل الإطلاق**).
