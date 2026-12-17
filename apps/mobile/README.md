# IQ CarPlay — تطبيق Android

Expo SDK 58 · Expo Router · TypeScript · وحدة Kotlin خاصة (`modules/iqc-device`).

```
app/                 الشاشات (Expo Router)
  index.tsx          البوابة: تفعيل ← انتهاء ← الرئيسية
  activate.tsx       كود التفعيل + اتصال/خرائط/جهات اتصال متاحة دائماً
  expired.tsx        انتهاء/إيقاف الاشتراك + تجديد عبر واتساب أو كود
  home.tsx           الساعة، عدّاد الاشتراك، الأقسام من لوحة التحكم
  tv/ youtube/ web/ quran/ radio maps contacts notifications favorites subscription settings
  section/[key].tsx  أقسام عامة يضيفها المدير (webview / video / hls / audio / external_link)
src/lib/             الترخيص، الشبكة، التخزين، المحتوى، المشغّل، الإشعارات المحلية، المهمة الدورية
src/components/      مكونات الواجهة
src/i18n/            العربية والكوردية والإنجليزية
modules/iqc-device/  Kotlin: مفتاح Keystore والتوقيع، ANDROID_ID، elapsedRealtime، BOOT_COUNT
test/                اختبارات Vitest للمنطق الذي لا يحتاج الهاتف
```

```bash
pnpm --filter @iq-carplay/mobile typecheck
pnpm --filter @iq-carplay/mobile test
pnpm --filter @iq-carplay/mobile bundle:android   # حزم Hermes للتحقق
npx eas-cli build -p android --profile preview    # APK (يحتاج حساب Expo)
```

لا يحتوي التطبيق على أي سر: الأكواد تُفحص على الخادم، والرموز يوقّعها الخادم، ومفتاح الهاتف الخاص لا يغادر Keystore.
الإعداد الكامل في [docs/setup.md](../../docs/setup.md#8-تطبيق-android).
