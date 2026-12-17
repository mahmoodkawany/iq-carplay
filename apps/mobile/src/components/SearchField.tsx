import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useI18n } from '../i18n/use';
import { FONT, RADIUS, SPACE, usePalette } from '../theme';
import { Icon } from './Icon';

export function SearchField({ value, onChange, placeholder, onSubmit, icon = 'magnify' }: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  onSubmit?: () => void;
  icon?: string;
}) {
  const p = usePalette();
  const { rtl, t } = useI18n();
  return (
    <View style={[styles.box, { backgroundColor: p.surface, borderColor: p.line }]}>
      <Icon name={icon} size={24} color={p.dim} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={p.faint}
        onSubmitEditing={onSubmit}
        returnKeyType={onSubmit ? 'go' : 'search'}
        accessibilityLabel={placeholder}
        style={[styles.input, { color: p.text, textAlign: rtl ? 'right' : 'left' }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} hitSlop={10} onPress={() => onChange('')}>
          <Icon name="close-circle" size={22} color={p.faint} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
  },
  input: { flex: 1, fontFamily: FONT.regular, fontSize: 16, paddingVertical: SPACE.sm },
});
