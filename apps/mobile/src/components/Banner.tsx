import { Pressable, StyleSheet, View } from 'react-native';
import { RADIUS, SPACE, tint, usePalette } from '../theme';
import { Icon } from './Icon';
import { Txt } from './Txt';

export function Banner({ icon, text, tone = 'info', action, onPress }: {
  icon: string;
  text: string;
  tone?: 'info' | 'warn' | 'danger';
  action?: string;
  onPress?: () => void;
}) {
  const p = usePalette();
  const color = tone === 'danger' ? p.lamp.revoked : tone === 'warn' ? p.lamp.expired : p.glow;
  const content = (
    <View style={[styles.box, { backgroundColor: tint(color, 0.12), borderColor: tint(color, 0.45) }]}>
      <Icon name={icon} size={22} color={color} />
      <Txt v="label" style={styles.text}>{text}</Txt>
      {action ? <Txt v="label" weight="bold" color={color}>{action}</Txt> : null}
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}>
      {content}
    </Pressable>
  ) : (
    content
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
  },
  text: { flex: 1 },
});
