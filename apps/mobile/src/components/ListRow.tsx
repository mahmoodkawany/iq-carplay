import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n/use';
import { RADIUS, SPACE, usePalette } from '../theme';
import { Icon } from './Icon';
import { Txt } from './Txt';

export interface ListRowProps {
  title: string;
  subtitle?: string | null;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  locked?: boolean;
  active?: boolean;
  accessibilityHint?: string;
}

export function ListRow({ title, subtitle, leading, trailing, onPress, locked, active, accessibilityHint }: ListRowProps) {
  const p = usePalette();
  const { t } = useI18n();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={locked ? `${title}. ${t('common.locked')}` : subtitle ? `${title}. ${subtitle}` : title}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? p.raised : p.surface, borderColor: active ? p.accent : p.line },
      ]}
    >
      {leading}
      <View style={[styles.texts, locked ? styles.dimmed : null]}>
        <Txt v="heading" numberOfLines={1}>{title}</Txt>
        {subtitle ? <Txt v="caption" tone="dim" numberOfLines={2}>{subtitle}</Txt> : null}
      </View>
      {locked ? <Icon name="lock" size={22} color={p.faint} /> : null}
      {trailing}
    </Pressable>
  );
}

export function SectionTitle({ children }: { children: string }) {
  return <Txt v="label" tone="dim" style={styles.sectionTitle}>{children}</Txt>;
}

const styles = StyleSheet.create({
  row: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
  },
  texts: { flex: 1, gap: 2 },
  dimmed: { opacity: 0.55 },
  sectionTitle: { marginTop: SPACE.sm },
});
