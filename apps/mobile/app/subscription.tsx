import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Banner } from '../src/components/Banner';
import { Button } from '../src/components/Button';
import { Gauge } from '../src/components/Gauge';
import { Lamp, lampOf } from '../src/components/Lamp';
import { RenewForm } from '../src/components/RenewForm';
import { Screen } from '../src/components/Screen';
import { errorText } from '../src/components/StateView';
import { Txt } from '../src/components/Txt';
import { formatDate, formatDateTime, formatDays } from '../src/i18n';
import { useI18n } from '../src/i18n/use';
import { refreshOnline } from '../src/lib/boot';
import { currentLicenseId, daysLeft, licenseStore, signOut } from '../src/lib/license';
import { dial, openExternal } from '../src/lib/links';
import { useStore } from '../src/lib/store';
import { loadSupport, supportStore } from '../src/lib/support';
import { RADIUS, SPACE, usePalette } from '../src/theme';

export default function SubscriptionScreen() {
  const p = usePalette();
  const { t, locale } = useI18n();
  const view = useStore(licenseStore);
  const support = useStore(supportStore);
  const [renewOpen, setRenewOpen] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    void loadSupport();
  }, []);

  const ent = view.entitlement;
  const days = daysLeft(view);
  const plan = ent?.plan ? (locale === 'ku' ? ent.plan.name_ku : locale === 'en' ? ent.plan.name_en : null) || ent.plan.name_ar : null;
  const start = ent?.starts_at ? Date.parse(ent.starts_at) : null;
  const end = ent?.ends_at ? Date.parse(ent.ends_at) : null;
  const total = start !== null && end !== null && end > start ? (end - start) / 86_400_000 : 30;

  const check = async () => {
    setChecking(true);
    await refreshOnline(true);
    setChecking(false);
  };

  return (
    <Screen title={t('subscription.title')} refreshing={checking} onRefresh={check}>
      <View style={[styles.card, { backgroundColor: p.surface, borderColor: p.line }]}>
        <View style={styles.row}>
          <Txt v="title" style={styles.flex} numberOfLines={1}>{plan ?? t('subscription.title')}</Txt>
          <Lamp view={view} />
        </View>
        <Gauge
          fraction={view.access === 'none' ? 0 : days === null ? (ent && !ent.ends_at ? 1 : null) : days / total}
          color={p.lamp[lampOf(view).key]}
          height={18}
        />
        <Txt v="heading">
          {view.access === 'none'
            ? t('status.expired')
            : days === null
              ? ent && !ent.ends_at ? t('subscription.unlimited') : ''
              : days === 0 ? t('home.ends_today') : t('home.days_left', { days: formatDays(locale, days) })}
        </Txt>
      </View>

      {view.access === 'verify' ? <Banner icon="wifi-alert" tone="warn" text={t('home.verify')} /> : null}
      {view.lastError && view.lastError !== 'unauthorized' ? <Banner icon="alert-circle" tone="warn" text={errorText(view.lastError, t)} /> : null}

      <View style={[styles.card, { backgroundColor: p.surface, borderColor: p.line }]}>
        <Detail label={t('expired.license_id')} value={ent?.license_id ?? currentLicenseId() ?? '—'} mono />
        {ent?.subscriber_ref ? <Detail label={t('expired.subscriber_ref')} value={String(ent.subscriber_ref)} mono /> : null}
        {ent?.subscriber_name ? <Detail label={t('subscription.subscriber')} value={ent.subscriber_name} /> : null}
        {start ? <Detail label={t('subscription.starts')} value={formatDate(locale, start)} /> : null}
        <Detail label={t('subscription.ends')} value={end ? formatDate(locale, end) : t('subscription.unlimited')} />
        {ent?.max_devices ? <Detail label={t('subscription.devices')} value={String(ent.max_devices)} /> : null}
        <Detail label={t('subscription.last_check')} value={view.lastSyncAt ? formatDateTime(locale, view.lastSyncAt) : t('subscription.never')} />
        <View style={styles.row}>
          {view.syncing ? <ActivityIndicator color={p.accent} /> : null}
          <Button compact kind="secondary" icon="cloud-sync" label={t('subscription.check_now')} onPress={check} busy={checking} style={styles.flex} />
        </View>
      </View>

      {support?.whatsapp_link ? (
        <Button kind="whatsapp" icon="whatsapp" label={t('expired.renew_whatsapp')} onPress={() => openExternal(support.whatsapp_link!)} />
      ) : null}
      {renewOpen ? (
        <View style={[styles.card, { backgroundColor: p.surface, borderColor: p.line }]}>
          <Txt v="heading">{t('subscription.renew_code')}</Txt>
          <RenewForm />
        </View>
      ) : (
        <Button kind="secondary" icon="key-variant" label={t('subscription.renew_code')} onPress={() => setRenewOpen(true)} />
      )}

      {support?.support.support_phone || support?.support.working_hours ? (
        <View style={[styles.card, { backgroundColor: p.surface, borderColor: p.line }]}>
          <Txt v="heading">{t('subscription.support')}</Txt>
          {support.support.working_hours ? <Txt tone="dim">{support.support.working_hours}</Txt> : null}
          {support.support.support_phone ? (
            <Button kind="secondary" icon="phone" label={support.support.support_phone} onPress={() => dial(support.support.support_phone!)} />
          ) : null}
        </View>
      ) : null}

      {confirmOut ? (
        <View style={[styles.card, { backgroundColor: p.surface, borderColor: p.danger }]}>
          <Txt>{t('subscription.sign_out_confirm')}</Txt>
          <View style={styles.row}>
            <Button kind="secondary" label={t('common.cancel')} onPress={() => setConfirmOut(false)} style={styles.flex} />
            <Button
              kind="danger"
              icon="logout"
              label={t('subscription.sign_out')}
              onPress={async () => {
                await signOut();
                router.replace('/activate');
              }}
              style={styles.flex}
            />
          </View>
        </View>
      ) : (
        <Button kind="danger" icon="logout" label={t('subscription.sign_out')} onPress={() => setConfirmOut(true)} />
      )}
    </Screen>
  );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const p = usePalette();
  return (
    <View style={[styles.detail, { borderBottomColor: p.line }]}>
      <Txt v="label" tone="dim" style={styles.flex}>{label}</Txt>
      <Txt v="label" weight="bold" selectable style={mono ? styles.mono : undefined}>{value}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { padding: SPACE.lg, borderRadius: RADIUS.lg, borderWidth: 1, gap: SPACE.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  detail: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth },
  mono: { letterSpacing: 1 },
});
