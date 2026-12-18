import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { formatDate } from '../i18n';
import { useI18n } from '../i18n/use';
import { isYmd, ymdOf, ymdStart, type Ymd } from '../lib/carbook';
import { RADIUS, SPACE, usePalette } from '../theme';
import { Button } from './Button';
import { Txt } from './Txt';

const MONTHS: Record<'ar' | 'ku' | 'en', string[]> = {
  ar: ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'],
  ku: ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەممووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};

/**
 * Bottom sheet with year / month / day buttons in the app's own language and Iraqi month
 * names (the system date picker follows the phone's language instead).
 */
export function DateSheet({ visible, value, title, years, onDone, onClose }: {
  visible: boolean;
  value: Ymd | null;
  title: string;
  /** years offered, e.g. [2025, 2026, 2027] */
  years: number[];
  onDone: (ymd: Ymd) => void;
  onClose: () => void;
}) {
  const p = usePalette();
  const { t, locale } = useI18n();
  const initial = () => {
    const d = new Date(value && isYmd(value) ? ymdStart(value) : Date.now());
    return { y: d.getFullYear(), m: d.getMonth(), d: d.getDate() };
  };
  const [sel, setSel] = useState(initial);
  useEffect(() => {
    if (visible) setSel(initial());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const daysInMonth = new Date(sel.y, sel.m + 1, 0).getDate();
  const day = Math.min(sel.d, daysInMonth);
  const picked = ymdOf(new Date(sel.y, sel.m, day).getTime());
  const yearList = years.includes(sel.y) ? years : [...years, sel.y].sort();

  const cell = (on: boolean) => [styles.cell, { backgroundColor: on ? p.accent : p.raised, borderColor: on ? p.accent : p.line }];
  const cellText = (on: boolean) => (on ? p.accentText : p.text);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('common.close')} />
      <View style={[styles.sheet, { backgroundColor: p.surface, borderColor: p.line }]}>
        <ScrollView contentContainerStyle={styles.content}>
          <Txt v="heading">{title}</Txt>
          <Txt v="title" tone="accent" align="center">{formatDate(locale, ymdStart(picked))}</Txt>

          <Txt v="label" tone="dim">{t('carbook.year')}</Txt>
          <View style={styles.row}>
            {yearList.map((y) => (
              <Pressable key={y} accessibilityRole="button" accessibilityState={{ selected: y === sel.y }} onPress={() => setSel((s) => ({ ...s, y }))} style={[cell(y === sel.y), styles.wide]}>
                <Txt v="label" weight="bold" align="center" color={cellText(y === sel.y)}>{String(y)}</Txt>
              </Pressable>
            ))}
          </View>

          <Txt v="label" tone="dim">{t('carbook.month')}</Txt>
          <View style={styles.row}>
            {MONTHS[locale].map((name, m) => (
              <Pressable key={name} accessibilityRole="button" accessibilityState={{ selected: m === sel.m }} onPress={() => setSel((s) => ({ ...s, m }))} style={[cell(m === sel.m), styles.month]}>
                <Txt v="caption" weight="medium" align="center" numberOfLines={1} color={cellText(m === sel.m)}>{name}</Txt>
              </Pressable>
            ))}
          </View>

          <Txt v="label" tone="dim">{t('carbook.day')}</Txt>
          <View style={styles.row}>
            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => (
              <Pressable key={d} accessibilityRole="button" accessibilityState={{ selected: d === day }} onPress={() => setSel((s) => ({ ...s, d }))} style={[cell(d === day), styles.day]}>
                <Txt v="label" align="center" color={cellText(d === day)}>{String(d)}</Txt>
              </Pressable>
            ))}
          </View>

          <View style={styles.actions}>
            <Button label={t('carbook.done')} icon="check" onPress={() => onDone(picked)} style={styles.flex} />
            <Button kind="secondary" label={t('common.cancel')} onPress={onClose} style={styles.flex} />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { maxHeight: '86%', borderTopLeftRadius: RADIUS.lg, borderTopRightRadius: RADIUS.lg, borderWidth: 1 },
  content: { padding: SPACE.lg, gap: SPACE.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  cell: { minHeight: 44, borderRadius: RADIUS.sm, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  wide: { minWidth: 76, paddingHorizontal: SPACE.md },
  month: { width: '30%' },
  day: { width: 44 },
  actions: { flexDirection: 'row', gap: SPACE.sm, marginTop: SPACE.sm },
  flex: { flex: 1 },
});
