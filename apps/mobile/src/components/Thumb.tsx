import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { RADIUS, tint, usePalette } from '../theme';
import { Icon } from './Icon';

/** Logo / thumbnail with an icon fallback; images come from the admin panel over https, or this app's own artwork provider. */
export function Thumb({ uri, icon, size = 56, color, wide }: { uri?: string | null; icon: string; size?: number; color?: string; wide?: boolean }) {
  const p = usePalette();
  const c = color ?? p.accent;
  const w = wide ? Math.round(size * 16 / 9) : size;
  const safe = uri && (/^https:\/\//i.test(uri) || /^content:\/\/[a-z0-9._]+\.iqcart\//i.test(uri)) ? uri : null;
  return (
    <View style={[styles.box, { width: w, height: size, backgroundColor: tint(c, 0.14), borderColor: p.line }]}>
      {safe ? (
        <Image source={{ uri: safe }} style={StyleSheet.absoluteFill} contentFit={wide ? 'cover' : 'contain'} transition={150} accessibilityIgnoresInvertColors />
      ) : (
        <Icon name={icon} size={Math.round(size * 0.46)} color={c} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: RADIUS.sm, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
