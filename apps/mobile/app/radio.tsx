import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Chips } from '../src/components/Chips';
import { FavButton } from '../src/components/FavButton';
import { Icon } from '../src/components/Icon';
import { ListRow } from '../src/components/ListRow';
import { Screen } from '../src/components/Screen';
import { Empty, errorText, Failure, Loading } from '../src/components/StateView';
import { Thumb } from '../src/components/Thumb';
import { pickName } from '../src/i18n';
import { useI18n } from '../src/i18n/use';
import { contentStore, refreshContent } from '../src/lib/content';
import { licenseStore } from '../src/lib/license';
import { playRadio } from '../src/lib/open';
import { playerStore } from '../src/lib/player';
import { isLocked } from '../src/lib/sections';
import { useStore } from '../src/lib/store';
import { router } from 'expo-router';
import { SPACE, usePalette } from '../src/theme';

export default function RadioScreen() {
  const p = usePalette();
  const { t, locale } = useI18n();
  const content = useStore(contentStore);
  const view = useStore(licenseStore);
  const now = useStore(playerStore);
  const [cat, setCat] = useState('all');
  const stations = content.data?.radio ?? [];
  const cats = useMemo(() => [...new Set(stations.map((s) => s.category).filter((c): c is string => !!c))], [stations]);
  const list = stations.filter((s) => cat === 'all' || s.category === cat);

  return (
    <Screen title={t('radio.title')} refreshing={content.loading} onRefresh={() => void refreshContent()}>
      {cats.length > 1 ? (
        <Chips value={cat} onChange={setCat} items={[{ id: 'all', label: t('common.all') }, ...cats.map((c) => ({ id: c, label: c }))]} />
      ) : null}
      {!content.data ? (
        content.loading ? <Loading /> : <Failure message={errorText(content.error, t)} onRetry={() => void refreshContent()} />
      ) : list.length === 0 ? (
        <Empty icon="radio-off" text={t('common.empty')} />
      ) : (
        <View style={styles.list}>
          {list.map((r) => {
            const locked = isLocked(r, view);
            const active = now.item?.kind === 'radio' && now.item.id === r.id;
            const name = pickName(locale, r);
            return (
              <ListRow
                key={r.id}
                title={name}
                subtitle={active ? (now.phase === 'loading' ? t('player.connecting') : now.phase === 'error' ? t('radio.error') : t('radio.live')) : r.category}
                locked={locked}
                active={active}
                leading={<Thumb uri={r.logo_url} icon="radio" color="#F2994A" size={56} />}
                trailing={
                  locked ? null : (
                    <View style={styles.trailing}>
                      <FavButton item={{ kind: 'radio', id: r.id, title: name, image: r.logo_url }} />
                      <Icon name={active && now.phase === 'playing' ? 'volume-high' : 'play-circle'} size={34} color={active ? p.glow : p.accent} />
                    </View>
                  )
                }
                onPress={() => (locked ? router.push('/expired') : playRadio(r))}
              />
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: SPACE.sm },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs },
});
