import { Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n/use';
import { RADIUS, SPACE, tint, usePalette } from '../theme';
import { Icon } from './Icon';
import { Txt } from './Txt';

export interface TileProps {
  title: string;
  icon: string;
  color: string | null;
  size: number;
  locked?: boolean;
  badge?: number;
  onPress: () => void;
}

/** Home tile: one glyph in its section colour, sized for a mounted phone. */
export function Tile({ title, icon, color, size, locked, badge, onPress }: TileProps) {
  const p = usePalette();
  const { t } = useI18n();
  const c = color && /^#[0-9a-f]{6}$/i.test(color) ? color : p.accent;
  // long single words (Kurdish compounds) shrink instead of breaking mid-word
  const longest = Math.max(1, ...title.split(/\s+/).map((w) => [...w].length));
  const base = size >= 128 ? 18 : 14;
  const fontSize = Math.round(Math.max(11, Math.min(base, (size - SPACE.sm * 2 - 8) / (longest * 0.56))));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={locked ? `${title}. ${t('common.locked')}` : badge ? `${title}. ${badge}` : title}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        {
          width: size,
          height: size,
          backgroundColor: pressed ? p.raised : p.surface,
          borderColor: pressed ? tint(c, 0.7) : p.line,
          transform: [{ scale: pressed ? 0.97 : 1 }],
        },
      ]}
    >
      <View style={[styles.glyph, { width: size * 0.42, height: size * 0.42, borderRadius: size * 0.13, backgroundColor: tint(c, locked ? 0.08 : 0.17) }]}>
        <Icon name={icon} size={size * 0.24} color={locked ? p.faint : c} />
      </View>
      <Txt v="label" weight="bold" align="center" numberOfLines={2} tone={locked ? 'dim' : 'text'} style={[styles.title, { fontSize, lineHeight: Math.round(fontSize * 1.55) }]}>
        {title}
      </Txt>
      {locked ? (
        <View style={[styles.corner, { backgroundColor: p.raised, borderColor: p.line }]}>
          <Icon name="lock" size={16} color={p.dim} />
        </View>
      ) : badge ? (
        <View style={[styles.corner, styles.badge, { backgroundColor: p.lamp.revoked, borderColor: p.surface }]}>
          <Txt v="caption" weight="bold" color="#fff" align="center">{badge > 99 ? '99+' : String(badge)}</Txt>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.sm,
    padding: SPACE.sm,
  },
  glyph: { alignItems: 'center', justifyContent: 'center' },
  title: { paddingHorizontal: SPACE.xs },
  corner: {
    position: 'absolute',
    top: SPACE.sm,
    end: SPACE.sm,
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: { paddingHorizontal: 6, borderWidth: 2 },
});
