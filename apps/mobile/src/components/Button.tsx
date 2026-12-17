import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { RADIUS, SPACE, tint, usePalette } from '../theme';
import { Icon } from './Icon';
import { Txt } from './Txt';

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'whatsapp';
  icon?: string;
  busy?: boolean;
  disabled?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}

export function Button({ label, onPress, kind = 'primary', icon, busy, disabled, compact, style, accessibilityHint }: ButtonProps) {
  const p = usePalette();
  const colors = {
    primary: { bg: p.accent, fg: p.accentText, border: p.accent },
    secondary: { bg: p.raised, fg: p.text, border: p.line },
    ghost: { bg: 'transparent', fg: p.accent, border: 'transparent' },
    danger: { bg: tint(p.danger, 0.12), fg: p.danger, border: tint(p.danger, 0.4) },
    whatsapp: { bg: '#1f9d55', fg: '#ffffff', border: '#1f9d55' },
  }[kind];
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        compact ? styles.compact : null,
        { backgroundColor: colors.bg, borderColor: colors.border, opacity: off ? 0.55 : pressed ? 0.82 : 1 },
        style,
      ]}
    >
      <View style={styles.row}>
        {busy ? <ActivityIndicator color={colors.fg} /> : icon ? <Icon name={icon} size={compact ? 18 : 22} color={colors.fg} /> : null}
        <Txt v="label" weight="bold" color={colors.fg} align="center" numberOfLines={1}>
          {label}
        </Txt>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 56,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    paddingHorizontal: SPACE.xl,
    justifyContent: 'center',
  },
  compact: { minHeight: 44, paddingHorizontal: SPACE.lg },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACE.sm },
});
