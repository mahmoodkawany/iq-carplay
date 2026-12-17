import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Button } from '../src/components/Button';
import { Screen } from '../src/components/Screen';
import { Empty } from '../src/components/StateView';
import { Txt } from '../src/components/Txt';
import { formatDateTime } from '../src/i18n';
import { useI18n } from '../src/i18n/use';
import { inboxStore, markAllSeen, refreshInbox } from '../src/lib/inbox';
import { openExternal } from '../src/lib/links';
import { askNotificationPermission, notificationsAllowed } from '../src/lib/notify';
import { useStore } from '../src/lib/store';
import { RADIUS, SPACE, usePalette } from '../src/theme';
import { Platform } from 'react-native';

export default function NotificationsScreen() {
  const p = usePalette();
  const { t, locale } = useI18n();
  const inbox = useStore(inboxStore);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [seenBefore] = useState(() => new Set(inboxStore.get().seen));

  useEffect(() => {
    void refreshInbox().then(markAllSeen);
    void notificationsAllowed().then(setAllowed);
  }, []);

  return (
    <Screen title={t('notifications.title')} refreshing={inbox.loading} onRefresh={() => void refreshInbox().then(markAllSeen)}>
      {Platform.OS !== 'web' && allowed === false ? (
        <Button kind="secondary" icon="bell-ring" label={t('notifications.enable')} onPress={async () => setAllowed(await askNotificationPermission())} />
      ) : null}
      {inbox.items.length === 0 ? (
        <Empty icon="bell-sleep" text={t('notifications.empty')} />
      ) : (
        <View style={styles.list}>
          {inbox.items.map((n) => {
            const fresh = !seenBefore.has(n.id);
            return (
              <View key={n.id} style={[styles.card, { backgroundColor: p.surface, borderColor: fresh ? p.accent : p.line }]}>
                {n.image_url && /^https:\/\//.test(n.image_url) ? (
                  <Image source={{ uri: n.image_url }} style={styles.image} contentFit="cover" accessibilityIgnoresInvertColors />
                ) : null}
                <Txt v="caption" tone="faint">{formatDateTime(locale, Date.parse(n.published_at))}</Txt>
                <Txt v="heading">{n.title}</Txt>
                <Txt tone="dim" selectable>{n.body}</Txt>
                {n.link_url ? <Button compact kind="ghost" icon="open-in-new" label={t('common.open')} onPress={() => openExternal(n.link_url!)} style={styles.link} /> : null}
              </View>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: SPACE.md },
  card: { padding: SPACE.lg, borderRadius: RADIUS.md, borderWidth: 1, gap: SPACE.xs },
  image: { width: '100%', aspectRatio: 16 / 9, borderRadius: RADIUS.sm, marginBottom: SPACE.sm },
  link: { alignSelf: 'flex-start', paddingHorizontal: 0 },
});
