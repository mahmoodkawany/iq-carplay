import { cacheGet, cacheSet } from './kv';
import { createStore } from './store';

/** Favourites stay on the phone. */
export type FavoriteKind = 'channel' | 'radio' | 'youtube' | 'website' | 'surah';

export interface Favorite {
  kind: FavoriteKind;
  id: string;
  title: string;
  subtitle?: string | null;
  image?: string | null;
}

export const favoritesStore = createStore<Favorite[]>([]);
const KEY = 'iqc.favorites.v1';

export async function loadFavorites(): Promise<void> {
  const saved = await cacheGet<Favorite[]>(KEY);
  if (Array.isArray(saved)) favoritesStore.set(saved);
}

export function isFavorite(list: Favorite[], kind: FavoriteKind, id: string): boolean {
  return list.some((f) => f.kind === kind && f.id === id);
}

export function toggleFavorite(item: Favorite): void {
  favoritesStore.set((list) =>
    isFavorite(list, item.kind, item.id) ? list.filter((f) => !(f.kind === item.kind && f.id === item.id)) : [item, ...list].slice(0, 200),
  );
  void cacheSet(KEY, favoritesStore.get());
}
