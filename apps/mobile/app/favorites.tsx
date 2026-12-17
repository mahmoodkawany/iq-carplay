import { StyleSheet, View } from 'react-native';
import { FavButton } from '../src/components/FavButton';
import { ListRow } from '../src/components/ListRow';
import { Screen } from '../src/components/Screen';
import { Empty } from '../src/components/StateView';
import { Thumb } from '../src/components/Thumb';
import { useI18n } from '../src/i18n/use';
import { favoritesStore, type FavoriteKind } from '../src/lib/favorites';
import { openFavorite } from '../src/lib/open';
import { useStore } from '../src/lib/store';
import { SPACE } from '../src/theme';

const ICONS: Record<FavoriteKind, string> = {
  channel: 'television-classic',
  radio: 'radio',
  youtube: 'youtube',
  website: 'web',
  surah: 'book-open-page-variant',
};

export default function FavoritesScreen() {
  const { t } = useI18n();
  const favorites = useStore(favoritesStore);
  return (
    <Screen title={t('favorites.title')}>
      {favorites.length === 0 ? (
        <Empty icon="heart-outline" text={t('favorites.empty')} />
      ) : (
        <View style={styles.list}>
          {favorites.map((f) => (
            <ListRow
              key={`${f.kind}:${f.id}`}
              title={f.title}
              subtitle={f.subtitle}
              leading={<Thumb uri={f.image} icon={ICONS[f.kind]} size={52} />}
              trailing={<FavButton item={f} />}
              onPress={() => openFavorite(f)}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ list: { gap: SPACE.sm } });
