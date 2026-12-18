import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Only PUBLIC values reach the app. No server secret is ever embedded:
 *  - EXPO_PUBLIC_API_URL                 licence + content server (admin panel deployment)
 *  - EXPO_PUBLIC_LICENSE_PUBLIC_KEY      raw Ed25519 key (base64url) that signs offline licences — optional;
 *  - EXPO_PUBLIC_LICENSE_KEY_ID            when empty the app fetches /api/v1/license-key once and pins it
 */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'IQ CarPlay',
  slug: 'iq-carplay',
  scheme: 'iqcarplay',
  version: '1.1.1',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  backgroundColor: '#05103b',
  // the web build only exists for UI previews/screenshots (IQC_WEB_PREVIEW=1); the product is Android
  platforms: process.env.IQC_WEB_PREVIEW ? ['android', 'web'] : ['android'],
  web: { bundler: 'metro', output: 'single' },
  android: {
    package: 'com.iqcarplay.app',
    versionCode: 3,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-foreground.png',
      monochromeImage: './assets/adaptive-monochrome.png',
      backgroundColor: '#05103b',
    },
    // ANDROID_ID, Keystore and elapsedRealtime need no permission. Contacts are read on the phone only, never uploaded.
    // Calls open the phone's dialer (no CALL_PHONE permission): the driver confirms every call.
    permissions: [
      'android.permission.INTERNET',
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.READ_CONTACTS',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      'android.permission.WAKE_LOCK',
      // the phone's music for the app's player and the car's "My music" (Android 13+);
      // Android 8–12 use READ_EXTERNAL_STORAGE, declared with maxSdkVersion 32 in the iqc-device module
      'android.permission.READ_MEDIA_AUDIO',
    ],
    blockedPermissions: [
      'android.permission.READ_PHONE_STATE',
      'android.permission.CALL_PHONE',
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.RECORD_AUDIO',
      'android.permission.WRITE_CONTACTS',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ],
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    // Layout direction is applied per in-app language (ar/ku RTL, en LTR) without a restart,
    // so the native layer stays LTR and the root view sets the direction.
    ['expo-localization', { supportsRTL: false }],
    'expo-background-task',
    ['expo-splash-screen', { image: './assets/splash-icon.png', imageWidth: 180, backgroundColor: '#05103b' }],
    ['expo-notifications', { icon: './assets/notification-icon.png', color: '#037cfd' }],
    ['expo-contacts', { contactsPermission: 'IQ CarPlay يقرأ جهات الاتصال على هاتفك فقط للاتصال بها، ولا يرفعها إلى أي خادم.' }],
    ['expo-video', { supportsBackgroundPlayback: false, supportsPictureInPicture: true }],
    ['expo-audio', { enableBackgroundPlayback: true }],
    ['expo-screen-orientation', { initialOrientation: 'DEFAULT' }],
    [
      'expo-build-properties',
      {
        android: {
          minSdkVersion: 26,
          usesCleartextTraffic: true,
          // The SDK 58 template turns R8 on for release builds; it stripped the constructor that
          // Room creates by reflection (androidx.work.impl.WorkDatabase_Impl, used by
          // expo-background-task through WorkManager) and the app closed at start-up.
          enableMinifyInReleaseBuilds: false,
          enableShrinkResourcesInReleaseBuilds: false,
          // kept for when R8 is turned back on
          extraProguardRules: [
            '-keep class * extends androidx.room.RoomDatabase { <init>(...); }',
            '-keep class androidx.work.impl.WorkDatabase_Impl { *; }',
            '-keep class com.iqcarplay.device.** { *; }',
          ].join('\n'),
        },
      },
    ],
  ],
  experiments: { typedRoutes: false },
  // app.json holds what `eas init` writes (extra.eas.projectId, owner); keep it when merging
  extra: {
    ...config.extra,
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? 'https://iq-carplay.vercel.app',
    router: { ...(config.extra?.router as object | undefined) },
    eas: { ...(config.extra?.eas as object | undefined), ...(process.env.EAS_PROJECT_ID ? { projectId: process.env.EAS_PROJECT_ID } : {}) },
  },
});
