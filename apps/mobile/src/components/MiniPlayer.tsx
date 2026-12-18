import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '../i18n/use';
import { hasNext, hasPrevious, next, playerStore, previous, seekBy, stop, toggle } from '../lib/player';
import { useStore } from '../lib/store';
import { RADIUS, SPACE, tint, usePalette } from '../theme';
import { Icon } from './Icon';
import { MINI_PLAYER_HEIGHT } from './Screen';
import { Thumb } from './Thumb';
import { Txt } from './Txt';

/** Persistent audio bar (radio / Quran / the phone's music) above every screen. */
export function MiniPlayer() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { t, rtl } = useI18n();
  const s = useStore(playerStore);
  if (!s.item) return null;
  const playing = s.phase === 'playing';
  const loading = s.phase === 'loading';
  const subtitle =
    s.phase === 'error' ? (s.item.kind === 'radio' ? t('radio.error') : t('error.generic')) : loading ? t('player.connecting') : s.item.subtitle ?? (s.item.live ? t('radio.live') : '');
  const progress = !s.item.live && s.duration > 0 ? s.position / s.duration : null;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { bottom: insets.bottom + SPACE.sm, left: insets.left + SPACE.md, right: insets.right + SPACE.md, direction: rtl ? 'rtl' : 'ltr' }]}
    >
      <View style={[styles.bar, { backgroundColor: p.raised, borderColor: tint(p.accent, 0.55), shadowColor: '#000' }]}>
        <Thumb uri={s.item.artwork} icon={s.item.kind === 'radio' ? 'radio' : s.item.kind === 'music' ? 'music-note' : 'book-open'} size={48} />
        <View style={styles.texts}>
          <Txt v="label" weight="bold" numberOfLines={1}>{s.item.title}</Txt>
          <Txt v="caption" tone={s.phase === 'error' ? 'danger' : 'dim'} numberOfLines={1}>{subtitle}</Txt>
        </View>
        {s.item.kind === 'music' ? (
          <Pressable accessibilityRole="button" accessibilityLabel="previous" hitSlop={8} disabled={!hasPrevious()} onPress={previous} style={styles.btn}>
            <Icon name="skip-previous" size={28} color={hasPrevious() ? p.text : p.faint} mirror={rtl} />
          </Pressable>
        ) : !s.item.live ? (
          <Pressable accessibilityRole="button" accessibilityLabel="-15s" hitSlop={8} onPress={() => seekBy(-15)} style={styles.btn}>
            <Icon name="rewind-15" size={26} color={p.text} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing || loading ? t('common.pause') : t('common.play')}
          onPress={toggle}
          style={[styles.main, { backgroundColor: p.accent }]}
        >
          {loading ? <ActivityIndicator color={p.accentText} /> : <Icon name={playing ? 'pause' : 'play'} size={30} color={p.accentText} mirror={!playing && rtl ? false : undefined} />}
        </Pressable>
        {s.item.kind === 'music' ? (
          <Pressable accessibilityRole="button" accessibilityLabel="next" hitSlop={8} disabled={!hasNext()} onPress={next} style={styles.btn}>
            <Icon name="skip-next" size={28} color={hasNext() ? p.text : p.faint} mirror={rtl} />
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.stop')} hitSlop={8} onPress={stop} style={styles.btn}>
          <Icon name="close" size={26} color={p.dim} />
        </Pressable>
        {progress !== null ? (
          <View style={[styles.track, { backgroundColor: tint(p.dim, 0.2) }]}>
            <View style={{ width: `${Math.round(progress * 100)}%`, height: '100%', backgroundColor: p.glow }} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute' },
  bar: {
    height: MINI_PLAYER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    overflow: 'hidden',
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  texts: { flex: 1 },
  btn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  main: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  track: { position: 'absolute', bottom: 0, start: 0, end: 0, height: 3 },
});
