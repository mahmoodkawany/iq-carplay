import { Pressable } from 'react-native';
import { useI18n } from '../i18n/use';
import { favoritesStore, isFavorite, toggleFavorite, type Favorite } from '../lib/favorites';
import { useStore } from '../lib/store';
import { usePalette } from '../theme';
import { Icon } from './Icon';

export function FavButton({ item }: { item: Favorite }) {
  const p = usePalette();
  const { t } = useI18n();
  const on = isFavorite(useStore(favoritesStore), item.kind, item.id);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={on ? t('common.favorite_remove') : t('common.favorite_add')}
      accessibilityState={{ selected: on }}
      hitSlop={10}
      onPress={() => toggleFavorite(item)}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={on ? 'heart' : 'heart-outline'} size={26} color={on ? p.lamp.revoked : p.faint} />
    </Pressable>
  );
}
