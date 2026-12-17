# apps/mobile — تطبيق IQ CarPlay (المرحلة 3)

Expo Development Build + Expo Router + TypeScript + وحدات Kotlin.

سيستخدم من `@iq-carplay/shared`:
- `formatActivationCodeInput` لحقل كود التفعيل
- `activationSigningMessage` / `refreshSigningMessage` للتوقيع بمفتاح Android Keystore
- `evaluateOfflineLicense` / `clockStateAfterSync` للعمل دون إنترنت دون الوثوق بتاريخ الهاتف
- `apiErrorMessage` لرسائل الأخطاء بالعربية والكوردية والإنجليزية

المتغيرات العامة فقط: `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_LICENSE_PUBLIC_KEY`, `EXPO_PUBLIC_LICENSE_KEY_ID`.
لا يوضع أي سر من أسرار الخادم هنا.
