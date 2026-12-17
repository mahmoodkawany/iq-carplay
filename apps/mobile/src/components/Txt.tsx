import type { ReactNode } from 'react';
import { Platform, Text, type StyleProp, type TextProps, type TextStyle } from 'react-native';
import { useI18n } from '../i18n/use';
import { FONT, usePalette } from '../theme';

type Variant = 'display' | 'title' | 'heading' | 'body' | 'label' | 'caption';

const SIZES: Record<Variant, { fontSize: number; lineHeight: number; fontFamily: string }> = {
  display: { fontSize: 48, lineHeight: 60, fontFamily: FONT.bold },
  title: { fontSize: 24, lineHeight: 36, fontFamily: FONT.bold },
  heading: { fontSize: 18, lineHeight: 28, fontFamily: FONT.bold },
  body: { fontSize: 16, lineHeight: 26, fontFamily: FONT.regular },
  label: { fontSize: 14, lineHeight: 22, fontFamily: FONT.medium },
  caption: { fontSize: 12, lineHeight: 19, fontFamily: FONT.regular },
};

export interface TxtProps extends Omit<TextProps, 'style'> {
  v?: Variant;
  tone?: 'text' | 'dim' | 'faint' | 'accent' | 'danger' | 'onAccent';
  color?: string;
  align?: 'auto' | 'center' | 'start' | 'end';
  weight?: 'regular' | 'medium' | 'bold';
  style?: StyleProp<TextStyle>;
  children?: ReactNode;
}

export function Txt({ v = 'body', tone = 'text', color, align = 'start', weight, style, children, ...rest }: TxtProps) {
  const p = usePalette();
  const { rtl } = useI18n();
  const toneColor = {
    text: p.text,
    dim: p.dim,
    faint: p.faint,
    accent: p.accent,
    danger: p.danger,
    onAccent: p.accentText,
  }[tone];
  // Android (Fabric): 'auto' = start of the layout direction set on the root view and
  // 'right' = its end. react-native-web marks text dir="auto", so the preview uses physical sides.
  const web = Platform.OS === 'web';
  const textAlign: TextStyle['textAlign'] =
    align === 'center'
      ? 'center'
      : align === 'end'
        ? web && rtl ? 'left' : 'right'
        : align === 'auto' || !web ? 'auto' : rtl ? 'right' : 'left';
  return (
    <Text
      {...rest}
      style={[
        SIZES[v],
        { color: color ?? toneColor, textAlign },
        weight ? { fontFamily: weight === 'bold' ? FONT.bold : weight === 'medium' ? FONT.medium : FONT.regular } : null,
        style,
      ]}
    >
      {children}
    </Text>
  );
}
