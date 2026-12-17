import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { BRAND } from '@iq-carplay/shared';
import { Banner } from '../src/components/Banner';
import { Button } from '../src/components/Button';
import { CodeInput, codeComplete } from '../src/components/CodeInput';
import { Icon } from '../src/components/Icon';
import { Screen } from '../src/components/Screen';
import { errorText } from '../src/components/StateView';
import { Txt } from '../src/components/Txt';
import type { StringKey } from '../src/i18n';
import { useI18n } from '../src/i18n/use';
import { ApiError } from '../src/lib/api';
import { refreshOnline } from '../src/lib/boot';
import { activate, licenseStore } from '../src/lib/license';
import { openDialer, openExternal, openMapsApp } from '../src/lib/links';
import { askNotificationPermission } from '../src/lib/notify';
import { useStore } from '../src/lib/store';
import { loadSupport, supportStore } from '../src/lib/support';
import { RADIUS, SPACE, tint, usePalette } from '../src/theme';

export default function ActivateScreen() {
  const p = usePalette();
  const { t } = useI18n();
  const { width, height } = useWindowDimensions();
  const wide = width > height && width >= 720;
  const view = useStore(licenseStore);
  const support = useStore(supportStore);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadSupport();
  }, []);

  const submit = async () => {
    if (busy) return;
    if (!codeComplete(code)) {
      setError(t('activate.code_incomplete'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await activate(code);
      setCode('');
      void askNotificationPermission();
      void refreshOnline(true);
      router.replace('/');
    } catch (e) {
      if (e instanceof ApiError && !e.offline) setError(e.message);
      else setError(errorText(e instanceof ApiError ? e.code : null, t));
    } finally {
      setBusy(false);
    }
  };

  const reason = view.signedOutReason ? (`signedout.${view.signedOutReason}` as StringKey) : null;

  const brand = (
    <View style={[styles.brand, wide ? styles.brandWide : null]}>
      <Image source={require('../assets/icon.png')} style={styles.logo} accessibilityIgnoresInvertColors />
      <Txt v="title" align="center">{BRAND.name}</Txt>
      <Txt v="heading" tone="accent" align="center">{BRAND.taglineAr}</Txt>
      <Txt v="caption" tone="faint" align="center" style={styles.tagline}>{BRAND.tagline}</Txt>
    </View>
  );

  const form = (
    <View style={[styles.card, { backgroundColor: p.surface, borderColor: p.line }]}>
      <Txt v="title">{t('activate.title')}</Txt>
      <Txt tone="dim">{t('activate.subtitle')}</Txt>
      {reason ? <Banner icon="information" tone="warn" text={t(reason)} /> : null}
      <CodeInput value={code} onChange={(v) => { setCode(v); setError(null); }} onSubmit={submit} label={t('activate.code_label')} invalid={!!error} />
      {error ? (
        <Txt v="label" tone="danger" accessibilityLiveRegion="assertive">{error}</Txt>
      ) : null}
      <Button label={busy ? t('activate.working') : t('activate.submit')} icon="key-variant" busy={busy} onPress={submit} />
      {support?.support.activation_help_text ? <Txt v="caption" tone="dim">{support.support.activation_help_text}</Txt> : null}
      {support?.whatsapp_link ? (
        <Button kind="whatsapp" icon="whatsapp" label={t('activate.get_code')} onPress={() => openExternal(support.whatsapp_link!)} />
      ) : null}
    </View>
  );

  const quick = (
    <View style={styles.quickWrap}>
      <Txt v="label" tone="dim" align="center">{t('activate.always_open')}</Txt>
      <View style={styles.quickRow}>
        <Quick icon="phone" label={t('activate.phone')} onPress={openDialer} />
        <Quick icon="map" label={t('activate.maps')} onPress={openMapsApp} />
        <Quick icon="contacts" label={t('activate.contacts')} onPress={() => router.push('/contacts')} />
      </View>
    </View>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen contentStyle={styles.page}>
        {wide ? (
          <View style={styles.wideRow}>
            <View style={styles.wideCol}>
              {brand}
              {quick}
            </View>
            <View style={styles.wideCol}>{form}</View>
          </View>
        ) : (
          <>
            {brand}
            {form}
            {quick}
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

function Quick({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.quick, { backgroundColor: pressed ? p.raised : tint(p.surface, 0.6), borderColor: p.line }]}
    >
      <Icon name={icon} size={28} color={p.glow} />
      <Txt v="label" weight="bold" align="center">{label}</Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { alignItems: 'stretch', justifyContent: 'center', flexGrow: 1, maxWidth: 1080, width: '100%', alignSelf: 'center' },
  brand: { alignItems: 'center', gap: 2, paddingTop: SPACE.lg },
  brandWide: { paddingTop: 0 },
  logo: { width: 96, height: 96, borderRadius: 24, marginBottom: SPACE.md },
  tagline: { letterSpacing: 2 },
  card: { gap: SPACE.md, padding: SPACE.xl, borderRadius: RADIUS.lg, borderWidth: 1, width: '100%', maxWidth: 560, alignSelf: 'center' },
  quickWrap: { gap: SPACE.sm, maxWidth: 560, width: '100%', alignSelf: 'center' },
  quickRow: { flexDirection: 'row', gap: SPACE.md },
  quick: { flex: 1, minHeight: 88, borderRadius: RADIUS.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: SPACE.xs },
  wideRow: { flexDirection: 'row', gap: SPACE.xxl, alignItems: 'center' },
  wideCol: { flex: 1, gap: SPACE.xl },
});
