import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BRAND } from '@iq-carplay/shared';
import { Button } from '../src/components/Button';
import { Chips } from '../src/components/Chips';
import { Screen } from '../src/components/Screen';
import { Txt } from '../src/components/Txt';
import { LOCALES, type Locale } from '../src/i18n';
import { useI18n } from '../src/i18n/use';
import { API_URL, APP_VERSION } from '../src/config';
import { clearContentCache, refreshContent } from '../src/lib/content';
import { cacheKeys, cacheRemove } from '../src/lib/kv';
import { askNotificationPermission, notificationsAllowed, scheduleExpiryReminders } from '../src/lib/notify';
import { licenseStore } from '../src/lib/license';
import { prefsStore, setPrefs, type ThemePref } from '../src/lib/prefs';
import { appVersionCode } from '../src/lib/sections';
import { useStore } from '../src/lib/store';
import { RADIUS, SPACE, usePalette } from '../src/theme';

export default function SettingsScreen() {
  const p = usePalette();
  const { t } = useI18n();
  const prefs = useStore(prefsStore);
  const [alerts, setAlerts] = useState<boolean | null>(null);
  const [cleared, setCleared] = useState(false);

  useEffect(() => {
    void notificationsAllowed().then(setAlerts);
  }, []);

  let host = API_URL;
  try {
    host = new URL(API_URL).host;
  } catch {
    // keep as is
  }

  return (
    <Screen title={t('settings.title')}>
      <Group title={t('settings.language')}>
        <Chips value={prefs.locale} onChange={(id) => setPrefs({ locale: id as Locale })} items={LOCALES.map((l) => ({ id: l.id, label: l.label }))} />
      </Group>

      <Group title={t('settings.theme')}>
        <Chips
          value={prefs.theme}
          onChange={(id) => setPrefs({ theme: id as ThemePref })}
          items={[
            { id: 'dark', label: t('settings.theme_dark') },
            { id: 'light', label: t('settings.theme_light') },
            { id: 'system', label: t('settings.theme_system') },
          ]}
        />
      </Group>

      {Platform.OS !== 'web' ? (
        <Group title={t('notifications.title')}>
          {alerts ? (
            <Txt tone="dim">{t('notifications.enabled')}</Txt>
          ) : (
            <Button
              kind="secondary"
              icon="bell-ring"
              label={t('notifications.enable')}
              onPress={async () => {
                const ok = await askNotificationPermission();
                setAlerts(ok);
                if (ok) void scheduleExpiryReminders(licenseStore.get());
              }}
            />
          )}
        </Group>
      ) : null}

      <Group title={t('settings.privacy')}>
        <Txt tone="dim">{t('settings.privacy_text')}</Txt>
      </Group>

      <Button
        kind="secondary"
        icon="broom"
        label={cleared ? t('settings.cleared') : t('settings.clear_cache')}
        onPress={async () => {
          await clearContentCache();
          await cacheRemove(await cacheKeys('iqc.quran.'));
          setCleared(true);
          void refreshContent();
        }}
      />

      <View style={[styles.about, { borderColor: p.line }]}>
        <Txt v="heading" align="center">{BRAND.name}</Txt>
        <Txt v="label" tone="accent" align="center">{BRAND.taglineAr}</Txt>
        <Txt v="caption" tone="faint" align="center">{`${t('settings.version')} ${APP_VERSION} (${appVersionCode()})`}</Txt>
        <Txt v="caption" tone="faint" align="center">{`${t('settings.server')} ${host}`}</Txt>
      </View>
    </Screen>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const p = usePalette();
  return (
    <View style={[styles.group, { backgroundColor: p.surface, borderColor: p.line }]}>
      <Txt v="heading">{title}</Txt>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { padding: SPACE.lg, borderRadius: RADIUS.lg, borderWidth: 1, gap: SPACE.md },
  about: { alignItems: 'center', gap: 2, paddingVertical: SPACE.lg, borderTopWidth: StyleSheet.hairlineWidth },
});
