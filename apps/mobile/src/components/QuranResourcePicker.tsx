import { languageLabel } from '@iq-carplay/shared';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n/use';
import type { QuranResource } from '../lib/types';
import { RADIUS, SPACE, usePalette } from '../theme';
import { Icon } from './Icon';
import { ListRow, SectionTitle } from './ListRow';
import { SearchField } from './SearchField';
import { Txt } from './Txt';

const OFF = 'off';

/**
 * Picks one translation or tafsir out of a long list (every language Quran
 * Foundation offers): grouped by language, in the server's order (Kurdish,
 * Arabic, English first), with a search box.
 */
export function QuranResourcePicker({ icon, label, items, value, onChange, offLabel }: {
  icon: string;
  label: string;
  items: QuranResource[];
  /** selected id, or null for "off" */
  value: string | null;
  onChange: (id: string) => void;
  /** when given, an "off" choice is offered first */
  offLabel?: string;
}) {
  const p = usePalette();
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const titleOf = (r: QuranResource) => r.title ?? r.name;
  const langOf = (r: QuranResource) => languageLabel(r.language, locale);
  const current = items.find((r) => r.id === value) ?? null;

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, QuranResource[]>();
    for (const r of items) {
      const lang = languageLabel(r.language, locale);
      if (q && ![r.title ?? r.name, r.author ?? '', lang, r.language].some((s) => s.toLowerCase().includes(q))) continue;
      const list = map.get(lang) ?? [];
      list.push(r);
      map.set(lang, list);
    }
    return [...map.entries()];
  }, [items, query, locale]);

  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    setQuery('');
  };

  const mark = (on: boolean) => <Icon name={on ? 'radiobox-marked' : 'radiobox-blank'} size={26} color={on ? p.accent : p.faint} />;

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${label}: ${current ? titleOf(current) : offLabel ?? ''}`}
        onPress={() => setOpen((v) => !v)}
        style={[styles.head, { backgroundColor: p.surface, borderColor: p.line }]}
      >
        <Icon name={icon} size={26} color={p.glow} />
        <View style={styles.flex}>
          <Txt v="caption" tone="dim">{label}</Txt>
          <Txt v="label" weight="bold" numberOfLines={1}>
            {current ? `${titleOf(current)} — ${langOf(current)}` : offLabel ?? '—'}
          </Txt>
        </View>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={26} color={p.dim} />
      </Pressable>

      {open ? (
        <View style={styles.list}>
          {items.length > 6 ? <SearchField value={query} onChange={setQuery} placeholder={t('quran.search_language')} /> : null}
          {offLabel && !query ? <ListRow title={offLabel} active={value === null} leading={mark(value === null)} onPress={() => choose(OFF)} /> : null}
          {groups.map(([lang, list]) => (
            <View key={lang} style={styles.list}>
              <SectionTitle>{lang}</SectionTitle>
              {list.map((r) => (
                <ListRow
                  key={r.id}
                  title={titleOf(r)}
                  subtitle={r.author ?? undefined}
                  active={r.id === value}
                  leading={mark(r.id === value)}
                  onPress={() => choose(r.id)}
                />
              ))}
            </View>
          ))}
          {groups.length === 0 ? <Txt tone="dim" align="center">{t('quran.no_results')}</Txt> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACE.sm },
  flex: { flex: 1 },
  list: { gap: SPACE.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm, minHeight: 64, borderRadius: RADIUS.md, borderWidth: 1 },
});
