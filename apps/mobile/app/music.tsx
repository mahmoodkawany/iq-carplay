import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Linking, PermissionsAndroid, Platform, Pressable, StyleSheet, View } from 'react-native';
import * as IqcDevice from '../modules/iqc-device';
import type { PhoneSong } from '../modules/iqc-device';
import { Button } from '../src/components/Button';
import { Chips } from '../src/components/Chips';
import { Icon } from '../src/components/Icon';
import { ListRow, SectionTitle } from '../src/components/ListRow';
import { Screen } from '../src/components/Screen';
import { SearchField } from '../src/components/SearchField';
import { Empty, Loading } from '../src/components/StateView';
import { Thumb } from '../src/components/Thumb';
import { Txt } from '../src/components/Txt';
import { useI18n } from '../src/i18n/use';
import { licenseStore } from '../src/lib/license';
import { playerStore, playQueue, type NowPlaying } from '../src/lib/player';
import { useStore } from '../src/lib/store';
import { RADIUS, SPACE, tint, usePalette } from '../src/theme';

type Access = 'checking' | 'granted' | 'ask' | 'blocked' | 'unsupported';
type View3 = 'songs' | 'albums' | 'artists';

const MUSIC_COLOR = '#FF2D55';

/** The phone's own MP3s (and other audio files): the same library the car shows under "My music". */
export default function MusicScreen() {
  const p = usePalette();
  const { t } = useI18n();
  const now = useStore(playerStore);
  const view = useStore(licenseStore);
  const [access, setAccess] = useState<Access>('checking');
  const [songs, setSongs] = useState<PhoneSong[] | null>(null);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<View3>('songs');
  const [album, setAlbum] = useState<string | null>(null);
  const [artist, setArtist] = useState<string | null>(null);

  const permission = IqcDevice.musicPermission();

  const load = useCallback(async () => {
    setSongs(await IqcDevice.listSongs());
  }, []);

  const check = useCallback(async () => {
    if (Platform.OS !== 'android' || !permission) {
      setAccess('unsupported');
      return;
    }
    const ok = await PermissionsAndroid.check(permission as never);
    setAccess(ok ? 'granted' : (a) => (a === 'blocked' ? 'blocked' : 'ask'));
    if (ok) await load();
  }, [permission, load]);

  useEffect(() => {
    void check();
    // coming back from the phone's settings after allowing access
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => sub.remove();
  }, [check]);

  useEffect(() => {
    if (view.phase === 'ready' && view.access === 'none') router.replace('/expired');
  }, [view]);

  const ask = async () => {
    if (!permission) return;
    const r = await PermissionsAndroid.request(permission as never);
    if (r === PermissionsAndroid.RESULTS.GRANTED) {
      setAccess('granted');
      IqcDevice.musicChanged();
      await load();
    } else {
      setAccess(r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'ask');
    }
  };

  const q = query.trim().toLowerCase();
  const visible = useMemo(() => {
    let list = songs ?? [];
    if (album) list = list.filter((s) => s.albumId === album);
    if (artist) list = list.filter((s) => s.artist === artist);
    if (q) list = list.filter((s) => [s.title, s.artist ?? '', s.album ?? ''].some((x) => x.toLowerCase().includes(q)));
    return list;
  }, [songs, album, artist, q]);

  const albums = useMemo(() => {
    const map = new Map<string, { id: string; title: string; artist: string | null; art: string; count: number }>();
    for (const s of songs ?? []) {
      const a = map.get(s.albumId) ?? { id: s.albumId, title: s.album ?? '—', artist: s.artist, art: s.art, count: 0 };
      a.count += 1;
      map.set(s.albumId, a);
    }
    return [...map.values()].filter((a) => !q || a.title.toLowerCase().includes(q)).sort((a, b) => a.title.localeCompare(b.title));
  }, [songs, q]);

  const artists = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of songs ?? []) if (s.artist) map.set(s.artist, (map.get(s.artist) ?? 0) + 1);
    return [...map.entries()].filter(([name]) => !q || name.toLowerCase().includes(q)).sort((a, b) => a[0].localeCompare(b[0]));
  }, [songs, q]);

  const toItem = (s: PhoneSong): NowPlaying => ({
    kind: 'music',
    id: s.id,
    title: s.title,
    subtitle: s.artist ?? t('music.unknown_artist'),
    artwork: s.art,
    urls: [s.uri],
    live: false,
  });

  const playFrom = (list: PhoneSong[], index: number) => void playQueue(list.map(toItem), index);
  const shuffle = () => {
    const list = [...(songs ?? [])];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j]!, list[i]!];
    }
    if (list.length) playFrom(list, 0);
  };

  const filterTitle = album ? albums.find((a) => a.id === album)?.title : artist;

  return (
    <Screen title={filterTitle ?? t('music.title')} actions={null}>
      {access === 'checking' ? (
        <Loading />
      ) : access === 'unsupported' ? (
        <Empty icon="music-note-off" text={t('music.none')} />
      ) : access !== 'granted' ? (
        <View style={[styles.ask, { backgroundColor: p.surface, borderColor: p.line }]}>
          <View style={[styles.badge, { backgroundColor: tint(MUSIC_COLOR, 0.16) }]}>
            <Icon name="music-note" size={44} color={MUSIC_COLOR} />
          </View>
          <Txt v="heading" align="center">{t('music.permission')}</Txt>
          <Txt tone="dim" align="center">{access === 'blocked' ? t('music.denied') : t('music.why')}</Txt>
          {access === 'blocked' ? (
            <Button icon="cog" label={t('music.open_settings')} onPress={() => void Linking.openSettings()} />
          ) : (
            <Button icon="music" label={t('music.allow')} onPress={() => void ask()} />
          )}
        </View>
      ) : songs === null ? (
        <Loading />
      ) : songs.length === 0 ? (
        <Empty icon="music-note-off" text={`${t('music.none')}\n${t('music.none_body')}`} />
      ) : (
        <>
          {album || artist ? (
            <Button
              kind="ghost"
              compact
              icon="arrow-left"
              label={t(tab === 'albums' ? 'music.albums' : 'music.artists')}
              onPress={() => {
                setAlbum(null);
                setArtist(null);
              }}
            />
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('music.shuffle')}
                onPress={shuffle}
                style={({ pressed }) => [styles.shuffle, { backgroundColor: pressed ? tint(MUSIC_COLOR, 0.3) : tint(MUSIC_COLOR, 0.18), borderColor: tint(MUSIC_COLOR, 0.5) }]}
              >
                <Icon name="shuffle-variant" size={30} color={MUSIC_COLOR} />
                <View style={styles.flex}>
                  <Txt v="heading">{t('music.shuffle')}</Txt>
                  <Txt v="caption" tone="dim">{t('music.count', { n: String(songs.length) })}</Txt>
                </View>
                <Icon name="play-circle" size={40} color={MUSIC_COLOR} />
              </Pressable>
              <SearchField value={query} onChange={setQuery} placeholder={t('music.search')} />
              <Chips
                value={tab}
                onChange={(id) => setTab(id as View3)}
                items={[
                  { id: 'songs', label: t('music.songs') },
                  { id: 'albums', label: t('music.albums') },
                  { id: 'artists', label: t('music.artists') },
                ]}
              />
            </>
          )}

          {tab === 'albums' && !album ? (
            <View style={styles.list}>
              {albums.map((a) => (
                <ListRow key={a.id} title={a.title} subtitle={`${a.artist ?? t('music.unknown_artist')} · ${t('music.count', { n: String(a.count) })}`} leading={<Thumb uri={a.art} icon="album" color={MUSIC_COLOR} size={56} />} onPress={() => setAlbum(a.id)} />
              ))}
            </View>
          ) : tab === 'artists' && !artist ? (
            <View style={styles.list}>
              {artists.map(([name, count]) => (
                <ListRow key={name} title={name} subtitle={t('music.count', { n: String(count) })} leading={<Thumb icon="microphone-variant" color={MUSIC_COLOR} size={56} />} onPress={() => setArtist(name)} />
              ))}
            </View>
          ) : (
            <View style={styles.list}>
              {visible.length === 0 ? <Txt tone="dim" align="center">{t('quran.no_results')}</Txt> : null}
              {visible.length > 0 && (album || artist) ? <SectionTitle>{t('music.count', { n: String(visible.length) })}</SectionTitle> : null}
              {visible.slice(0, 500).map((s, i) => {
                const active = now.item?.kind === 'music' && now.item.id === s.id;
                return (
                  <ListRow
                    key={s.id}
                    title={s.title}
                    subtitle={[s.artist ?? t('music.unknown_artist'), s.album].filter(Boolean).join(' · ')}
                    active={active}
                    leading={<Thumb uri={s.art} icon="music-note" color={MUSIC_COLOR} size={56} />}
                    trailing={<Icon name={active && now.phase === 'playing' ? 'volume-high' : 'play-circle'} size={34} color={active ? p.glow : MUSIC_COLOR} />}
                    onPress={() => playFrom(visible, i)}
                  />
                );
              })}
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: SPACE.sm },
  ask: { alignItems: 'center', gap: SPACE.md, padding: SPACE.xl, borderRadius: RADIUS.lg, borderWidth: 1 },
  badge: { width: 88, height: 88, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  shuffle: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, padding: SPACE.md, minHeight: 76, borderRadius: RADIUS.md, borderWidth: 1 },
});
