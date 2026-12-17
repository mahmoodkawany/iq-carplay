import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Banner } from '../src/components/Banner';
import { Gauge } from '../src/components/Gauge';
import { Icon } from '../src/components/Icon';
import { Lamp, lampOf } from '../src/components/Lamp';
import { MINI_PLAYER_HEIGHT, Screen } from '../src/components/Screen';
import { Tile } from '../src/components/Tile';
import { Txt } from '../src/components/Txt';
import { formatDate, formatDays, formatTime, formatWeekday, pickTitle } from '../src/i18n';
import { useI18n } from '../src/i18n/use';
import { refreshOnline } from '../src/lib/boot';
import { contentStore } from '../src/lib/content';
import { inboxStore, unreadCount } from '../src/lib/inbox';
import { daysLeft, licenseStore, type LicenseView } from '../src/lib/license';
import { openExternal } from '../src/lib/links';
import { playerStore } from '../src/lib/player';
import { appVersionCode, FALLBACK_SECTIONS, isLocked, routeFor } from '../src/lib/sections';
import { useStore } from '../src/lib/store';
import type { Section } from '../src/lib/types';
import { RADIUS, SPACE, usePalette } from '../src/theme';

export default function HomeScreen() {
  const { t, locale } = useI18n();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const view = useStore(licenseStore);
  const content = useStore(contentStore);
  const inbox = useStore(inboxStore);
  const playing = useStore(playerStore).item !== null;
  const [refreshing, setRefreshing] = useState(false);

  const gap = SPACE.md;
  // landscape (dashboard mount / head unit): cluster on the reading-start side, tiles beside it
  const wide = width > height && width >= 700;
  const sidebar = Math.round(Math.min(360, Math.max(260, width * 0.28)));
  const usable = width - insets.left - insets.right - SPACE.lg * 2;
  let columns: number;
  let tile: number;
  if (wide) {
    const gridW = usable - sidebar - SPACE.lg;
    const availH = height - insets.top - insets.bottom - SPACE.lg - SPACE.xl - (playing ? MINI_PLAYER_HEIGHT + SPACE.sm : 0);
    const cap = availH / 2.6;
    columns = Math.max(2, Math.ceil((gridW + gap) / (cap + gap)));
    tile = Math.floor((gridW - gap * (columns - 1)) / columns);
  } else {
    columns = width >= 600 ? 4 : 3;
    tile = Math.floor((Math.min(usable, 1400) - gap * (columns - 1)) / columns);
  }

  const versionCode = appVersionCode();
  const sections = useMemo(() => {
    const list = content.data?.sections?.length ? content.data.sections : FALLBACK_SECTIONS;
    return list.filter((s) => routeFor(s) !== null);
  }, [content.data]);

  const unread = unreadCount(inbox);
  const app = content.data?.app_version ?? null;
  const updateRequired = !!app && (app.min_supported_code > versionCode || (app.is_mandatory && app.version_code > versionCode));
  const updateAvailable = !!app && app.version_code > versionCode;

  const open = (s: Section) => {
    if (s.min_app_version > versionCode) return;
    if (isLocked(s, view)) {
      router.push(view.access === 'verify' ? '/subscription' : '/expired');
      return;
    }
    const route = routeFor(s);
    if (route) router.push(route as never);
  };

  const refresh = async () => {
    setRefreshing(true);
    await refreshOnline(true);
    setRefreshing(false);
  };

  const banners = (
    <>
      {updateAvailable ? (
        <Banner
          icon="cellphone-arrow-down"
          tone={updateRequired ? 'danger' : 'info'}
          text={updateRequired ? t('home.update_required') : t('home.update_available', { version: app!.version_name })}
          action={app!.download_url ? t('home.update') : undefined}
          onPress={app!.download_url ? () => openExternal(app!.download_url!) : undefined}
        />
      ) : null}
      {view.access === 'verify' ? (
        <Banner icon="wifi-alert" tone="warn" text={t('home.verify')} onPress={() => void refreshOnline(true)} />
      ) : view.access === 'none' ? (
        <Banner icon="timer-sand-complete" tone="warn" text={t('home.expired')} onPress={() => router.push('/expired')} />
      ) : view.entitlement?.in_grace ? (
        <Banner icon="timer-sand" tone="warn" text={t('home.in_grace')} onPress={() => router.push('/subscription')} />
      ) : null}
      {content.fromCache && content.error === 'network' ? <Banner icon="cloud-off-outline" text={t('common.cached')} /> : null}
    </>
  );

  const grid = (
    <View style={[styles.grid, { gap }]}>
      {sections.map((s) => (
        <Tile
          key={s.id}
          title={pickTitle(locale, s)}
          icon={s.icon}
          color={s.color}
          size={tile}
          locked={isLocked(s, view) || s.min_app_version > versionCode}
          badge={s.type === 'notifications' ? unread : undefined}
          onPress={() => open(s)}
        />
      ))}
    </View>
  );

  if (wide) {
    const bottomPad = SPACE.xl + (playing ? MINI_PLAYER_HEIGHT + SPACE.sm : 0);
    return (
      <Screen scroll={false} contentStyle={styles.wideFrame}>
        <ScrollView style={{ width: sidebar, flexGrow: 0 }} contentContainerStyle={[styles.sidebar, { paddingBottom: bottomPad }]}>
          <Cluster view={view} />
          {banners}
        </ScrollView>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={{ paddingBottom: bottomPad }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        >
          {grid}
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <Cluster view={view} />
      {banners}
      {grid}
    </Screen>
  );
}

/** Top of the home screen: clock, date, and the subscription gauge. */
function Cluster({ view }: { view: LicenseView }) {
  const p = usePalette();
  const { t, locale } = useI18n();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const days = daysLeft(view);
  const ent = view.entitlement;
  const start = ent?.starts_at ? Date.parse(ent.starts_at) : null;
  const end = ent?.ends_at ? Date.parse(ent.ends_at) : null;
  const total = start !== null && end !== null && end > start ? (end - start) / 86_400_000 : 30;
  const fraction = view.access === 'none' ? 0 : days === null ? (ent && !ent.ends_at ? 1 : null) : days / total;
  const lampColor = p.lamp[lampOf(view).key];
  const remaining =
    view.access === 'none' ? t('status.expired') : days === null ? (ent && !ent.ends_at ? t('subscription.unlimited') : '') : days === 0 ? t('home.ends_today') : t('home.days_left', { days: formatDays(locale, days) });

  return (
    <View style={styles.cluster}>
      <View style={styles.clock}>
        <View style={styles.clockRow}>
          <Txt v="display" accessibilityRole="header">{formatTime(now)}</Txt>
          <View style={styles.flex} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('settings.title')}
            hitSlop={8}
            onPress={() => router.push('/settings')}
            style={({ pressed }) => [styles.gear, { backgroundColor: pressed ? p.raised : p.surface, borderColor: p.line }]}
          >
            <Icon name="cog" size={26} color={p.dim} />
          </Pressable>
        </View>
        <Txt v="label" tone="dim">{`${formatWeekday(locale, now)}  ${formatDate(locale, now)}`}</Txt>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('home.fuel')}. ${remaining}`}
        onPress={() => router.push('/subscription')}
        style={({ pressed }) => [styles.fuel, { backgroundColor: pressed ? p.raised : p.surface, borderColor: p.line }]}
      >
        <View style={styles.fuelTop}>
          <Txt v="label" tone="dim">{t('home.fuel')}</Txt>
          <View style={styles.flex} />
          <Lamp view={view} size="sm" />
        </View>
        <Gauge fraction={fraction} color={lampColor} />
        <Txt v="heading">{remaining || ' '}</Txt>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  cluster: { gap: SPACE.md },
  clock: { justifyContent: 'center' },
  clockRow: { flexDirection: 'row', alignItems: 'center' },
  gear: { width: 52, height: 52, borderRadius: RADIUS.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  fuel: { gap: SPACE.sm, padding: SPACE.lg, borderRadius: RADIUS.lg, borderWidth: 1 },
  fuelTop: { flexDirection: 'row', alignItems: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  wideFrame: { flexDirection: 'row', gap: SPACE.lg, paddingBottom: 0 },
  sidebar: { gap: SPACE.md },
});
