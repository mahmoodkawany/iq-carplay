import { useCallback } from 'react';
import { prefsStore } from '../lib/prefs';
import { useStore } from '../lib/store';
import { isRTL, translate, type Locale, type StringKey } from './index';

export interface I18n {
  locale: Locale;
  rtl: boolean;
  t: (key: StringKey, vars?: Record<string, string | number>) => string;
  /** text alignment that matches the reading direction */
  align: 'left' | 'right';
}

export function useI18n(): I18n {
  const locale = useStore(prefsStore).locale;
  const t = useCallback((key: StringKey, vars?: Record<string, string | number>) => translate(locale, key, vars), [locale]);
  const rtl = isRTL(locale);
  return { locale, rtl, t, align: rtl ? 'right' : 'left' };
}

/** Outside React (notifications, background task). */
export function t(key: StringKey, vars?: Record<string, string | number>): string {
  return translate(prefsStore.get().locale, key, vars);
}
