import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '../src/components/Button';
import { Icon } from '../src/components/Icon';
import { lampOf } from '../src/components/Lamp';
import { RenewForm } from '../src/components/RenewForm';
import { Screen } from '../src/components/Screen';
import { Txt } from '../src/components/Txt';
import { useI18n } from '../src/i18n/use';
import { currentLicenseId, licenseStore } from '../src/lib/license';
import { openExternal } from '../src/lib/links';
import { useStore } from '../src/lib/store';
import { loadSupport, supportStore } from '../src/lib/support';
import { RADIUS, SPACE, tint, usePalette } from '../src/theme';

/** Shown when the subscription has no access. Never a dead end: free sections stay one tap away. */
export default function ExpiredScreen() {
  const p = usePalette();
  const { t } = useI18n();
  const view = useStore(licenseStore);
  const support = useStore(supportStore);
  const [showCode, setShowCode] = useState(false);

  useEffect(() => {
    void loadSupport();
  }, []);

  useEffect(() => {
    if (view.access === 'ok') router.replace('/home');
  }, [view.access]);

  const suspended = view.status === 'suspended';
  const color = p.lamp[lampOf(view).key];
  const title = suspended ? t('expired.suspended_title') : support?.support.expired_title || t('expired.title');
  const body = suspended ? t('expired.suspended_body') : support?.support.expired_body || t('expired.body');
  const licenseId = view.entitlement?.license_id ?? currentLicenseId();
  const subscriberRef = view.entitlement?.subscriber_ref;

  return (
    <Screen contentStyle={styles.page}>
      <View style={[styles.card, { backgroundColor: p.surface, borderColor: tint(color, 0.5) }]}>
        <View style={[styles.halo, { backgroundColor: tint(color, 0.14) }]}>
          <Icon name={suspended ? 'pause-octagon' : 'timer-sand-complete'} size={44} color={color} />
        </View>
        <Txt v="title" align="center">{title}</Txt>
        <Txt tone="dim" align="center">{body}</Txt>

        <View style={styles.ids}>
          {licenseId ? <IdBox label={t('expired.license_id')} value={licenseId} /> : null}
          {subscriberRef ? <IdBox label={t('expired.subscriber_ref')} value={String(subscriberRef)} /> : null}
        </View>

        {support?.whatsapp_link ? (
          <Button kind="whatsapp" icon="whatsapp" label={t('expired.renew_whatsapp')} onPress={() => openExternal(support.whatsapp_link!)} />
        ) : null}
        {showCode ? <RenewForm /> : <Button kind="secondary" icon="key-variant" label={t('expired.have_code')} onPress={() => setShowCode(true)} />}
        <Button kind="ghost" icon="arrow-left" label={t('expired.continue_free')} onPress={() => router.replace('/home')} />
      </View>
    </Screen>
  );
}

function IdBox({ label, value }: { label: string; value: string }) {
  const p = usePalette();
  return (
    <View style={[styles.idBox, { backgroundColor: p.raised, borderColor: p.line }]}>
      <Txt v="caption" tone="dim" align="center">{label}</Txt>
      <Txt v="body" weight="bold" align="center" selectable numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center' },
  card: { maxWidth: 560, width: '100%', alignSelf: 'center', gap: SPACE.md, padding: SPACE.xl, borderRadius: RADIUS.lg, borderWidth: 1 },
  halo: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  ids: { flexDirection: 'row', gap: SPACE.md },
  idBox: { flex: 1, padding: SPACE.md, borderRadius: RADIUS.md, borderWidth: 1, gap: 2 },
});
