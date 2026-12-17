import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Chips } from '../../src/components/Chips';
import { FavButton } from '../../src/components/FavButton';
import { Icon } from '../../src/components/Icon';
import { Screen } from '../../src/components/Screen';
import { Empty, errorText, Failure, Loading } from '../../src/components/StateView';
import { Thumb } from '../../src/components/Thumb';
import { Txt } from '../../src/components/Txt';
import { pickName } from '../../src/i18n';
import { useI18n } from '../../src/i18n/use';
import { contentStore, refreshContent } from '../../src/lib/content';
import { licenseStore } from '../../src/lib/license';
import { prefsStore, setPrefs } from '../../src/lib/prefs';
import { isLocked } from '../../src/lib/sections';
import { useStore } from '../../src/lib/store';
import type { Channel } from '../../src/lib/types';
import { RADIUS, SPACE, usePalette } from '../../src/theme';

export default function TvList() {
  const { t, locale } = useI18n();
  const { width } = useWindowDimensions();
  const content = useStore(contentStore);
  const view = useStore(licenseStore);
  const category = useStore(prefsStore).tvCategory ?? 'all';

  const cats = content.data?.channel_categories ?? [];
  const channels = useMemo(
    () => (content.data?.channels ?? []).filter((c) => category === 'all' || c.category_id === category),
    [content.data, category],
  );
  const columns = width >= 1000 ? 4 : width >= 640 ? 3 : 2;

  return (
    <Screen title={t('tv.title')} refreshing={content.loading} onRefresh={() => void refreshContent()}>
      {cats.length > 0 ? (
        <Chips
          scroll
          value={category}
          onChange={(id) => setPrefs({ tvCategory: id === 'all' ? null : id })}
          items={[{ id: 'all', label: t('common.all') }, ...cats.map((c) => ({ id: c.id, label: pickName(locale, c) }))]}
        />
      ) : null}
      {!content.data ? (
        content.loading ? <Loading /> : <Failure message={errorText(content.error, t)} onRetry={() => void refreshContent()} />
      ) : channels.length === 0 ? (
        <Empty icon="television-off" text={t('common.empty')} />
      ) : (
        <View style={styles.grid}>
          {channels.map((c) => (
            <ChannelCard key={c.id} channel={c} locked={isLocked(c, view)} width={`${100 / columns}%`} />
          ))}
        </View>
      )}
    </Screen>
  );
}

function ChannelCard({ channel, locked, width }: { channel: Channel; locked: boolean; width: `${number}%` }) {
  const p = usePalette();
  const { t, locale } = useI18n();
  const name = pickName(locale, channel);
  return (
    <View style={{ width, padding: SPACE.xs }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={locked ? `${name}. ${t('common.locked')}` : name}
        onPress={() => (locked ? router.push('/expired') : router.push(`/tv/${channel.id}`))}
        style={({ pressed }) => [styles.card, { backgroundColor: pressed ? p.raised : p.surface, borderColor: p.line }]}
      >
        <Thumb uri={channel.logo_url} icon="television-classic" size={72} wide />
        <View style={styles.cardRow}>
          <Txt v="label" weight="bold" numberOfLines={1} style={styles.flex}>{name}</Txt>
          {locked ? <Icon name="lock" size={18} color={p.faint} /> : <FavButton item={{ kind: 'channel', id: channel.id, title: name, image: channel.logo_url }} />}
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -SPACE.xs },
  card: { borderRadius: RADIUS.md, borderWidth: 1, padding: SPACE.md, gap: SPACE.sm, alignItems: 'center' },
  cardRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', minHeight: 44 },
});
