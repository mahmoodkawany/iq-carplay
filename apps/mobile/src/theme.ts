import { useColorScheme } from 'react-native';
import { useStore } from './lib/store';
import { prefsStore } from './lib/prefs';

/**
 * "Night cockpit": the icon's deep navy as the cabin, the icon's blue as the
 * instrument light, status lamps for the subscription state. Large targets
 * (min 64 dp) because the phone is often mounted on the dashboard.
 */
export interface Palette {
  scheme: 'dark' | 'light';
  bg: string;
  surface: string;
  raised: string;
  line: string;
  text: string;
  dim: string;
  faint: string;
  accent: string;
  accentText: string;
  glow: string;
  danger: string;
  lamp: Record<'active' | 'trial' | 'expired' | 'suspended' | 'revoked' | 'pending' | 'verify', string>;
}

const dark: Palette = {
  scheme: 'dark',
  bg: '#030a26',
  surface: '#0a1640',
  raised: '#112058',
  line: '#1d2d6e',
  text: '#eef2ff',
  dim: '#a3aed6',
  faint: '#5f6b9c',
  accent: '#037cfd',
  accentText: '#ffffff',
  glow: '#22c3ee',
  danger: '#f87171',
  lamp: { active: '#22c55e', trial: '#38bdf8', expired: '#f59e0b', suspended: '#a78bfa', revoked: '#ef4444', pending: '#64748b', verify: '#f59e0b' },
};

const light: Palette = {
  scheme: 'light',
  bg: '#eef1f9',
  surface: '#ffffff',
  raised: '#e3e8f6',
  line: '#cfd6ec',
  text: '#08113a',
  dim: '#4b5683',
  faint: '#8590b8',
  accent: '#0263d0',
  accentText: '#ffffff',
  glow: '#0891b2',
  danger: '#dc2626',
  lamp: { active: '#16a34a', trial: '#0284c7', expired: '#d97706', suspended: '#7c3aed', revoked: '#dc2626', pending: '#64748b', verify: '#d97706' },
};

export function usePalette(): Palette {
  const pref = useStore(prefsStore).theme;
  const system = useColorScheme();
  const scheme = pref === 'system' ? (system === 'light' ? 'light' : 'dark') : pref;
  return scheme === 'light' ? light : dark;
}

export const FONT = {
  regular: 'NotoSansArabic_400Regular',
  medium: 'NotoSansArabic_500Medium',
  bold: 'NotoSansArabic_700Bold',
  quran: 'AmiriQuran_400Regular',
} as const;

export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const RADIUS = { sm: 10, md: 16, lg: 22, pill: 999 } as const;

/** alpha suffix for #rrggbb colours */
export function tint(hex: string, alpha: number): string {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, '0');
  return `${hex}${a}`;
}
