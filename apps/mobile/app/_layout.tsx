import '../src/lib/background';
import { AmiriQuran_400Regular } from '@expo-google-fonts/amiri-quran/400Regular';
import { NotoSansArabic_400Regular } from '@expo-google-fonts/noto-sans-arabic/400Regular';
import { NotoSansArabic_500Medium } from '@expo-google-fonts/noto-sans-arabic/500Medium';
import { NotoSansArabic_700Bold } from '@expo-google-fonts/noto-sans-arabic/700Bold';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useFonts } from 'expo-font';
import * as Notifications from 'expo-notifications';
import { router, Stack, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useState } from 'react';
import { AppState, Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MiniPlayer } from '../src/components/MiniPlayer';
import { useI18n } from '../src/i18n/use';
import { registerBackgroundSync } from '../src/lib/background';
import { bootLocal, refreshOnline } from '../src/lib/boot';
import { licenseStore, reevaluate } from '../src/lib/license';
import { useStore } from '../src/lib/store';
import { usePalette } from '../src/theme';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    NotoSansArabic_400Regular,
    NotoSansArabic_500Medium,
    NotoSansArabic_700Bold,
    AmiriQuran_400Regular,
    ...MaterialCommunityIcons.font,
  });
  const [booted, setBooted] = useState(false);
  const p = usePalette();
  const { rtl } = useI18n();

  useEffect(() => {
    void bootLocal().finally(() => setBooted(true));
  }, []);

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(p.bg).catch(() => undefined);
  }, [p.bg]);

  useEffect(() => {
    if (!booted) return;
    void refreshOnline(true);
    void registerBackgroundSync();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshOnline();
    });
    // the offline decision depends on time passing: re-check every minute
    const timer = setInterval(reevaluate, 60_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [booted]);

  const ready = (fontsLoaded || !!fontError) && booted;
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  if (!ready) return null;

  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: p.bg, direction: rtl ? 'rtl' : 'ltr' }}>
        <StatusBar style={p.scheme === 'dark' ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: p.bg },
            animation: Platform.OS === 'web' ? 'none' : rtl ? 'slide_from_left' : 'slide_from_right',
          }}
        />
        <MiniPlayer />
        <Watchers />
        {Platform.OS !== 'web' ? <NotificationOpener /> : null}
      </View>
    </SafeAreaProvider>
  );
}

/** Sends the user to activation when the server signs the phone out. */
function Watchers() {
  const view = useStore(licenseStore);
  const path = usePathname();

  useEffect(() => {
    if (view.phase === 'unactivated' && path !== '/activate' && path !== '/' && path !== '/contacts') router.replace('/activate');
  }, [view.phase, path]);

  return null;
}

/** Opens the screen a tapped local notification points to (expiry reminder → subscription, news → inbox). */
function NotificationOpener() {
  const lastResponse = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const url = lastResponse?.notification.request.content.data?.url;
    if (typeof url === 'string' && url.startsWith('/') && licenseStore.get().phase === 'ready') router.push(url as never);
  }, [lastResponse]);

  return null;
}
