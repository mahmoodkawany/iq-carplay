import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n/use';
import { useAppActive, useParkedState } from '../lib/parked';
import { RADIUS, SPACE, tint, usePalette } from '../theme';
import { Icon } from './Icon';
import { Txt } from './Txt';

/**
 * Wraps every video and web screen. On a car's own screen the content shows only while parked
 * (and only when turned on in settings); everywhere, it unmounts when the app leaves the
 * foreground so no video or page keeps playing unseen.
 */
export function ParkedGuard({ children }: { children: ReactNode }) {
  const p = usePalette();
  const { t } = useI18n();
  const state = useParkedState();
  const active = useAppActive();

  if (state === 'ok') return active ? <>{children}</> : null;
  return (
    <View style={styles.wrap}>
      <View style={[styles.card, { backgroundColor: p.surface, borderColor: tint(p.lamp.expired, 0.5) }]}>
        <Icon name={state === 'driving' ? 'car-brake-parking' : 'car-cog'} size={52} color={p.lamp.expired} />
        <Txt v="title" align="center">{t('parked.title')}</Txt>
        <Txt tone="dim" align="center">{state === 'driving' ? t('parked.body') : t('parked.off')}</Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACE.lg },
  card: { maxWidth: 520, width: '100%', alignItems: 'center', gap: SPACE.md, padding: SPACE.xl, borderRadius: RADIUS.lg, borderWidth: 1 },
});
