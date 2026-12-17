import { Pressable, ScrollView, StyleSheet } from 'react-native';
import { RADIUS, SPACE, usePalette } from '../theme';
import { Txt } from './Txt';

export interface Chip {
  id: string;
  label: string;
}

/** Wrapping chip row (wraps instead of scrolling sideways, so it follows RTL without tricks). */
export function Chips({ items, value, onChange, scroll }: { items: Chip[]; value: string; onChange: (id: string) => void; scroll?: boolean }) {
  const p = usePalette();
  const chips = items.map((c) => {
    const on = c.id === value;
    return (
      <Pressable
        key={c.id}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        onPress={() => onChange(c.id)}
        style={[styles.chip, { backgroundColor: on ? p.accent : p.surface, borderColor: on ? p.accent : p.line }]}
      >
        <Txt v="label" weight={on ? 'bold' : 'medium'} color={on ? p.accentText : p.text}>{c.label}</Txt>
      </Pressable>
    );
  });
  if (scroll) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {chips}
      </ScrollView>
    );
  }
  return <ScrollView scrollEnabled={false} contentContainerStyle={[styles.row, styles.wrap]}>{chips}</ScrollView>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACE.sm },
  wrap: { flexWrap: 'wrap' },
  chip: { minHeight: 44, paddingHorizontal: SPACE.lg, borderRadius: RADIUS.pill, borderWidth: 1, justifyContent: 'center' },
});
