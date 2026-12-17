import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps } from 'react';

type GlyphName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Icon names stored by the admin panel (lucide-style) → Material Community glyphs. */
const ALIASES: Record<string, GlyphName> = {
  youtube: 'youtube',
  tv: 'television-classic',
  'live-tv': 'television-classic',
  'book-open': 'book-open-page-variant',
  quran: 'book-open-page-variant',
  map: 'map-marker-radius',
  'map-pin': 'map-marker',
  globe: 'web',
  phone: 'phone',
  radio: 'radio',
  bell: 'bell',
  heart: 'heart',
  'badge-check': 'shield-check',
  settings: 'cog',
  circle: 'circle-outline',
  play: 'play-circle',
  video: 'video',
  music: 'music',
  link: 'link-variant',
  'external-link': 'open-in-new',
  car: 'car',
  star: 'star',
  news: 'newspaper-variant',
  newspaper: 'newspaper-variant',
  'shopping-cart': 'cart',
  fuel: 'gas-station',
};

export function resolveGlyph(name: string): GlyphName {
  if (ALIASES[name]) return ALIASES[name]!;
  if (name in MaterialCommunityIcons.glyphMap) return name as GlyphName;
  return 'apps';
}

export interface IconProps {
  name: string;
  size?: number;
  color: string;
  /** flip horizontally in right-to-left layouts (arrows, chevrons) */
  mirror?: boolean;
}

export function Icon({ name, size = 24, color, mirror }: IconProps) {
  return (
    <MaterialCommunityIcons
      name={resolveGlyph(name)}
      size={size}
      color={color}
      style={mirror ? { transform: [{ scaleX: -1 }] } : undefined}
    />
  );
}

export type { GlyphName };
