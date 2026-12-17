import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Chips } from '../../src/components/Chips';
import { ListRow } from '../../src/components/ListRow';
import { Screen } from '../../src/components/Screen';
import { Empty, errorText, Failure, Loading } from '../../src/components/StateView';
import { Thumb } from '../../src/components/Thumb';
import { FavButton } from '../../src/components/FavButton';
import { useI18n } from '../../src/i18n/use';
import { contentStore, refreshContent } from '../../src/lib/content';
import { licenseStore } from '../../src/lib/license';
import { isLocked } from '../../src/lib/sections';
import { useStore } from '../../src/lib/store';
import { SPACE } from '../../src/theme';

export default function YouTubeList() {
  const { t } = useI18n();
  const content = useStore(contentStore);
  const view = useStore(licenseStore);
  const [kind, setKind] = useState('all');
  const items = useMemo(() => (content.data?.youtube ?? []).filter((y) => kind === 'all' || y.kind === kind), [content.data, kind]);
  const kindLabel = (k: string) => (k === 'channel' ? t('youtube.channel') : k === 'playlist' ? t('youtube.playlist') : t('youtube.video'));

  return (
    <Screen title={t('youtube.title')} refreshing={content.loading} onRefresh={() => void refreshContent()}>
      <Chips
        value={kind}
        onChange={setKind}
        items={[
          { id: 'all', label: t('common.all') },
          { id: 'video', label: t('youtube.video') },
          { id: 'channel', label: t('youtube.channel') },
          { id: 'playlist', label: t('youtube.playlist') },
        ]}
      />
      {!content.data ? (
        content.loading ? <Loading /> : <Failure message={errorText(content.error, t)} onRetry={() => void refreshContent()} />
      ) : items.length === 0 ? (
        <Empty icon="youtube" text={t('common.empty')} />
      ) : (
        <View style={styles.list}>
          {items.map((y) => {
            const locked = isLocked(y, view);
            return (
              <ListRow
                key={y.id}
                title={y.title}
                subtitle={[kindLabel(y.kind), y.category].filter(Boolean).join('  ')}
                locked={locked}
                leading={<Thumb uri={y.thumbnail_url} icon="youtube" color="#FF3B30" size={64} wide />}
                trailing={locked ? null : <FavButton item={{ kind: 'youtube', id: y.id, title: y.title, image: y.thumbnail_url }} />}
                onPress={() => router.push(locked ? '/expired' : `/youtube/${y.id}`)}
              />
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ list: { gap: SPACE.sm } });
