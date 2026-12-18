import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Chips } from '../src/components/Chips';
import { Icon } from '../src/components/Icon';
import { ListRow } from '../src/components/ListRow';
import { Screen } from '../src/components/Screen';
import { Txt } from '../src/components/Txt';
import { useI18n } from '../src/i18n/use';
import { carTileUri } from '../src/lib/carArt';
import { onCarScreen } from '../src/lib/parked';
import { CAR_TABS, CAR_THEMES, carColors, MAX_CAR_TABS, type CarTab, type CarThemeName } from '../src/lib/carTheme';
import { prefsStore, setCarPrefs } from '../src/lib/prefs';
import { useStore } from '../src/lib/store';
import { RADIUS, SPACE, tint, usePalette } from '../src/theme';

const TAB_ICON: Record<CarTab, string> = {
  home: 'home',
  quran: 'book-open-page-variant',
  radio: 'radio',
  tv: 'television-classic',
  music: 'music',
  news: 'newspaper-variant',
  favorites: 'heart',
  recent: 'history',
};

const PREVIEW: { key: string; tab: CarTab }[] = [
  { key: 'quran', tab: 'quran' },
  { key: 'radio', tab: 'radio' },
  { key: 'tv', tab: 'tv' },
  { key: 'music', tab: 'music' },
  { key: 'favorites', tab: 'favorites' },
  { key: 'recent', tab: 'recent' },
];

/** Settings › Car: how IQ CarPlay looks in Android Auto (theme, tabs, lists, logos). */
export default function CarSettingsScreen() {
  const p = usePalette();
  const { t, locale } = useI18n();
  const car = useStore(prefsStore).car;

  const tabLabel = (tab: CarTab) =>
    ({
      home: t('car.home'),
      quran: t('quran.title'),
      radio: t('radio.title'),
      tv: t('car.tv'),
      music: t('music.title'),
      news: t('car.news'),
      favorites: t('favorites.title'),
      recent: t('car.recent'),
    })[tab];

  const toggleTab = (tab: CarTab) => {
    const on = car.tabs.includes(tab);
    if (on) {
      if (car.tabs.length > 1) setCarPrefs({ tabs: car.tabs.filter((x) => x !== tab) });
      return;
    }
    // full: the newest choice replaces the last tab
    const next = car.tabs.length >= MAX_CAR_TABS ? [...car.tabs.slice(0, MAX_CAR_TABS - 1), tab] : [...car.tabs, tab];
    setCarPrefs({ tabs: next });
  };

  return (
    <Screen title={t('carset.title')}>
      {/* Android Auto-like preview: tabs on top, service tiles below */}
      <View style={styles.preview}>
        <View style={styles.previewTabs}>
          {car.tabs.map((tab, i) => (
            <View key={tab} style={styles.previewTab}>
              <View style={[styles.previewTabIcon, i === 0 ? { backgroundColor: 'rgba(138,180,248,0.35)' } : null]}>
                <Icon name={TAB_ICON[tab]} size={20} color="#FFFFFF" />
              </View>
              <Txt v="caption" style={styles.previewText} numberOfLines={1}>{tabLabel(tab)}</Txt>
            </View>
          ))}
        </View>
        <View style={styles.previewGrid}>
          {PREVIEW.map(({ key, tab }) => (
            <View key={key} style={styles.previewCell}>
              <CarTile theme={car.theme} tileKey={key} size={76} />
              <Txt v="caption" style={styles.previewText} numberOfLines={1}>{tabLabel(tab)}</Txt>
            </View>
          ))}
        </View>
      </View>
      <Txt v="caption" tone="faint" align="center">{t('carset.applied')}</Txt>

      <Group title={t('carset.theme')}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.themes}>
          {CAR_THEMES.map((th) => {
            const active = th.id === car.theme;
            return (
              <Pressable
                key={th.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                accessibilityLabel={th.name[locale]}
                onPress={() => setCarPrefs({ theme: th.id })}
                style={[styles.theme, { borderColor: active ? p.accent : 'transparent', backgroundColor: active ? tint(p.accent, 0.12) : 'transparent' }]}
              >
                <View style={styles.themeTiles}>
                  <CarTile theme={th.id} tileKey="quran" size={40} />
                  <CarTile theme={th.id} tileKey="radio" size={40} />
                  <CarTile theme={th.id} tileKey="music" size={40} />
                </View>
                <Txt v="label" weight={active ? 'bold' : undefined} align="center">{th.name[locale]}</Txt>
              </Pressable>
            );
          })}
        </ScrollView>
      </Group>

      <Group title={t('carset.tabs')}>
        <Txt v="caption" tone="dim">{t('carset.tabs_hint')}</Txt>
        <View style={styles.tabList}>
          {CAR_TABS.map((tab) => {
            const index = car.tabs.indexOf(tab);
            const on = index >= 0;
            return (
              <ListRow
                key={tab}
                title={tabLabel(tab)}
                active={on}
                leading={
                  <View style={[styles.order, { backgroundColor: on ? p.accent : p.raised, borderColor: p.line }]}>
                    {on ? <Txt v="label" weight="bold" style={{ color: p.accentText }}>{String(index + 1)}</Txt> : <Icon name={TAB_ICON[tab]} size={20} color={p.dim} />}
                  </View>
                }
                trailing={<Icon name={on ? 'checkbox-marked-circle' : 'checkbox-blank-circle-outline'} size={28} color={on ? p.accent : p.faint} />}
                onPress={() => toggleTab(tab)}
              />
            );
          })}
        </View>
      </Group>

      <Group title={t('carset.layout')}>
        <Chips
          value={car.layout}
          onChange={(id) => setCarPrefs({ layout: id === 'list' ? 'list' : 'grid' })}
          items={[
            { id: 'grid', label: t('carset.grid') },
            { id: 'list', label: t('carset.list') },
          ]}
        />
      </Group>

      <Group title={t('carset.logos')}>
        <Chips
          value={car.logos ? 'on' : 'off'}
          onChange={(id) => setCarPrefs({ logos: id === 'on' })}
          items={[
            { id: 'on', label: t('carset.logos_on') },
            { id: 'off', label: t('carset.logos_off') },
          ]}
        />
      </Group>

      <Group title={t('carset.parked')}>
        <Chips
          value={car.parkedVideo ? 'on' : 'off'}
          onChange={(id) => setCarPrefs({ parkedVideo: id === 'on' })}
          items={[
            { id: 'off', label: t('carset.parked_off') },
            { id: 'on', label: t('carset.parked_on') },
          ]}
        />
        <View style={styles.note}>
          <Icon name={onCarScreen ? 'check-decagram' : 'clock-outline'} size={22} color={onCarScreen ? p.lamp.active : p.dim} />
          <Txt v="caption" tone="dim" style={styles.flex}>{onCarScreen ? t('carset.parked_supported') : t('carset.parked_waiting')}</Txt>
        </View>
      </Group>

      <ListRow
        title={t('music.title')}
        subtitle={t('music.why')}
        leading={<CarTile theme={car.theme} tileKey="music" size={56} />}
        trailing={<Icon name="chevron-left" size={26} color={p.dim} mirror={locale === 'en'} />}
        onPress={() => router.push('/music')}
      />

      <Txt v="caption" tone="faint" align="center">{t('carset.limits')}</Txt>
    </Screen>
  );
}

/** The car's real artwork on Android; flat theme colours elsewhere (web preview). */
function CarTile({ theme, tileKey, size }: { theme: CarThemeName; tileKey: string; size: number }) {
  const uri = carTileUri(theme, tileKey);
  const c = carColors(theme, tileKey);
  const radius = Math.round(size * 0.22);
  return (
    <View style={{ width: size, height: size, borderRadius: radius, overflow: 'hidden', backgroundColor: c.end }}>
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: c.start }]}>
          <Icon name={TAB_ICON[(tileKey as CarTab)] ?? 'apps'} size={Math.round(size * 0.46)} color={c.glyph} />
        </View>
      )}
    </View>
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
  preview: { backgroundColor: '#2B2C30', borderRadius: RADIUS.lg, padding: SPACE.md, gap: SPACE.md, borderWidth: 1, borderColor: '#3A3B40' },
  previewTabs: { flexDirection: 'row', justifyContent: 'space-around' },
  previewTab: { alignItems: 'center', gap: 4, flex: 1 },
  previewTabIcon: { width: 52, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  previewText: { color: '#E8E8EA' },
  previewGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: SPACE.md },
  previewCell: { alignItems: 'center', gap: 6, width: 84 },
  themes: { gap: SPACE.sm, paddingVertical: 2 },
  theme: { padding: SPACE.sm, borderRadius: RADIUS.md, borderWidth: 2, gap: SPACE.xs, width: 156 },
  themeTiles: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  tabList: { gap: SPACE.sm },
  order: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.sm },
  flex: { flex: 1 },
});
