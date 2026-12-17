import { CODE_LENGTH, formatActivationCodeInput, normalizeActivationCode } from '@iq-carplay/shared';
import { Platform, StyleSheet, TextInput } from 'react-native';
import { FONT, RADIUS, SPACE, usePalette } from '../theme';

/** XXXX-XXXX-XXXX, Latin letters/digits only, always left-to-right. */
export function CodeInput({ value, onChange, onSubmit, label, invalid }: {
  value: string;
  onChange: (v: string) => void;
  onSubmit?: () => void;
  label: string;
  invalid?: boolean;
}) {
  const p = usePalette();
  return (
    <TextInput
      value={value}
      onChangeText={(v) => onChange(formatActivationCodeInput(v))}
      onSubmitEditing={onSubmit}
      autoCapitalize="characters"
      autoCorrect={false}
      autoComplete="off"
      importantForAutofill="no"
      spellCheck={false}
      keyboardType={Platform.OS === 'android' ? 'visible-password' : 'default'}
      maxLength={CODE_LENGTH + 2}
      returnKeyType="done"
      accessibilityLabel={label}
      placeholder="XXXX-XXXX-XXXX"
      placeholderTextColor={p.faint}
      style={[
        styles.input,
        { color: p.text, backgroundColor: p.surface, borderColor: invalid ? p.danger : p.line },
        Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
      ]}
    />
  );
}

export function codeComplete(value: string): boolean {
  return normalizeActivationCode(value).length === CODE_LENGTH;
}

const styles = StyleSheet.create({
  input: {
    minHeight: 68,
    borderRadius: RADIUS.md,
    borderWidth: 2,
    paddingHorizontal: SPACE.lg,
    fontFamily: FONT.bold,
    fontSize: 26,
    letterSpacing: 3,
    textAlign: 'center',
    writingDirection: 'ltr',
  },
});
