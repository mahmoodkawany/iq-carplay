import { StyleSheet, View } from 'react-native';
import type { StringKey } from '../i18n';
import { useI18n } from '../i18n/use';
import type { LicenseView } from '../lib/license';
import { RADIUS, SPACE, tint, usePalette, type Palette } from '../theme';
import { Txt } from './Txt';

export type LampKey = keyof Palette['lamp'];

export function lampOf(view: LicenseView): { key: LampKey; label: StringKey } {
  if (view.access === 'verify') return { key: 'verify', label: 'status.verify' };
  if (view.entitlement?.in_grace && view.status === 'active') return { key: 'expired', label: 'status.grace' };
  switch (view.status) {
    case 'active':
      return view.access === 'ok' ? { key: 'active', label: 'status.active' } : { key: 'expired', label: 'status.expired' };
    case 'trial':
      return view.access === 'ok' ? { key: 'trial', label: 'status.trial' } : { key: 'expired', label: 'status.expired' };
    case 'suspended':
      return { key: 'suspended', label: 'status.suspended' };
    case 'revoked':
      return { key: 'revoked', label: 'status.revoked' };
    case 'pending_activation':
      return { key: 'pending', label: 'status.pending_activation' };
    default:
      return { key: 'expired', label: 'status.expired' };
  }
}

/** Instrument-cluster style status lamp. */
export function Lamp({ view, size = 'md' }: { view: LicenseView; size?: 'sm' | 'md' }) {
  const p = usePalette();
  const { t } = useI18n();
  const lamp = lampOf(view);
  const color = p.lamp[lamp.key];
  return (
    <View style={[styles.pill, { backgroundColor: tint(color, 0.14), borderColor: tint(color, 0.5) }]} accessibilityLabel={t(lamp.label)}>
      <View style={[styles.dot, size === 'sm' ? styles.dotSm : null, { backgroundColor: color, shadowColor: color }]} />
      <Txt v={size === 'sm' ? 'caption' : 'label'} weight="bold" color={color}>{t(lamp.label)}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    alignSelf: 'flex-start',
    paddingHorizontal: SPACE.md,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
  },
  dot: { width: 10, height: 10, borderRadius: 5, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 }, elevation: 3 },
  dotSm: { width: 8, height: 8, borderRadius: 4 },
});
