import { StyleSheet, View } from 'react-native';
import { SPACE, tint, usePalette } from '../theme';

/**
 * Segmented gauge, read like a fuel gauge: how much of the subscription period is left.
 * Segments fill from the reading start; colour drops to amber then red near the end.
 */
export function Gauge({ fraction, color, segments = 12, height = 14 }: { fraction: number | null; color: string; segments?: number; height?: number }) {
  const p = usePalette();
  const f = fraction === null ? 0 : Math.max(0, Math.min(1, fraction));
  const lit = fraction === null ? 0 : Math.max(f > 0 ? 1 : 0, Math.round(f * segments));
  const fill = f <= 0.1 ? p.lamp.revoked : f <= 0.3 ? p.lamp.expired : color;
  return (
    <View style={styles.row} accessible accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(f * 100) }}>
      {Array.from({ length: segments }, (_, i) => (
        <View
          key={i}
          style={[
            styles.seg,
            { height: height - (i < 2 ? 4 : 0), backgroundColor: i < lit ? fill : tint(p.dim, 0.18) },
            i < lit ? { shadowColor: fill, shadowOpacity: 0.7, shadowRadius: 4, shadowOffset: { width: 0, height: 0 } } : null,
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: SPACE.xs },
  seg: { flex: 1, borderRadius: 3 },
});
