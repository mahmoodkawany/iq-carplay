import { StyleSheet, View } from 'react-native';
import { RADIUS, tint, usePalette } from '../theme';
import { Txt } from './Txt';

const RTL_LANGS = ['arabic', 'kurdish', 'persian', 'farsi', 'urdu', 'pashto', 'sindhi', 'uyghur', 'hebrew', 'dhivehi', 'ar', 'ku', 'ckb', 'fa', 'ur'];

export function languageIsRtl(language: string | null | undefined): boolean {
  return !!language && RTL_LANGS.includes(language.toLowerCase());
}

/** Surah / ayah number in a small octagon-like badge. */
export function NumberBadge({ n, size = 44 }: { n: number | string; size?: number }) {
  const p = usePalette();
  return (
    <View style={[styles.badge, { width: size, height: size, borderRadius: size * 0.3, borderColor: tint(p.glow, 0.6), backgroundColor: tint(p.glow, 0.1) }]}>
      <Txt v={size >= 44 ? 'label' : 'caption'} weight="bold" color={p.glow} align="center">{String(n)}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '0deg' }], borderRadius: RADIUS.sm },
});
