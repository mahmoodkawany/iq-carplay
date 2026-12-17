import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Chips } from '../../src/components/Chips';
import { FavButton } from '../../src/components/FavButton';
import { Icon } from '../../src/components/Icon';
import { ListRow, SectionTitle } from '../../src/components/ListRow';
import { NumberBadge } from '../../src/components/QuranBits';
import { Screen } from '../../src/components/Screen';
import { SearchField } from '../../src/components/SearchField';
import { errorText, Failure, Loading } from '../../src/components/StateView';
import { Txt } from '../../src/components/Txt';
import { formatVerses } from '../../src/i18n';
import { useI18n } from '../../src/i18n/use';
import { prefsStore, setPrefs } from '../../src/lib/prefs';
import { catalogStore, chapterName, loadCatalog, playSurah, reciterName, searchQuran } from '../../src/lib/quran';
import { useStore } from '../../src/lib/store';
import type { QuranChapter, QuranReciter } from '../../src/lib/types';
import { RADIUS, SPACE, usePalette } from '../../src/theme';

export default function QuranHome() {
  const p = usePalette();
  const { t, locale } = useI18n();
  const catalog = useStore(catalogStore);
  const prefs = useStore(prefsStore);
  const [query, setQuery] = useState('');
  const [remote, setRemote] = useState<{ q: string; surahs: QuranChapter[]; reciters: QuranReciter[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const [pickReciter, setPickReciter] = useState(false);
  const [busyChapter, setBusyChapter] = useState<number | null>(null);

  useEffect(() => {
    void loadCatalog();
  }, []);

  // server-side search (Arabic/Kurdish normalisation lives there); local fallback below
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setRemote(null);
      return;
    }
    const id = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await searchQuran(q);
        setRemote({ q, surahs: r.surahs, reciters: r.reciters });
      } catch {
        setRemote(null);
      } finally {
        setSearching(false);
      }
    }, 350);
    return () => clearTimeout(id);
  }, [query]);

  const data = catalog.data;
  const reciters = data?.reciters ?? [];
  const reciter = reciters.find((r) => r.id === prefs.reciterId) ?? reciters.find((r) => r.id === data?.default_reciter_id) ?? reciters[0] ?? null;

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!data || !q) return null;
    if (remote && remote.q === query.trim()) return remote;
    const n = Number(q);
    const surahs = data.chapters.filter((c) =>
      Number.isInteger(n) && n > 0 ? c.number === n : [c.name_ar, c.name_en, c.name_ku ?? ''].some((s) => s.toLowerCase().includes(q)),
    );
    const recs = reciters.filter((r) => [r.name_ar, r.name_en ?? ''].some((s) => s.toLowerCase().includes(q)));
    return { q, surahs, reciters: recs };
  }, [query, remote, data, reciters]);

  const listen = async (c: QuranChapter) => {
    setBusyChapter(c.number);
    try {
      await playSurah(c, reciter, locale);
    } catch {
      // the player bar shows errors; nothing else to do here
    } finally {
      setBusyChapter(null);
    }
  };

  if (!data) {
    return (
      <Screen title={t('quran.title')}>
        {catalog.loading ? (
          <Loading />
        ) : (
          <Failure
            message={catalog.error === 'network' || catalog.error === 'timeout' ? errorText(catalog.error, t) : t('quran.unavailable')}
            onRetry={() => void loadCatalog()}
          />
        )}
      </Screen>
    );
  }

  const chapterRow = (c: QuranChapter) => (
    <ListRow
      key={c.number}
      title={chapterName(locale, c)}
      subtitle={`${c.place === 'makkah' ? t('quran.makkah') : t('quran.madinah')}${locale === 'en' ? ', ' : '، '}${formatVerses(locale, c.verses)}`}
      leading={<NumberBadge n={c.number} />}
      trailing={
        <View style={styles.trailing}>
          <FavButton item={{ kind: 'surah', id: String(c.number), title: chapterName(locale, c) }} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t('quran.listen')} ${chapterName(locale, c)}`}
            hitSlop={8}
            onPress={() => void listen(c)}
            style={styles.playBtn}
          >
            {busyChapter === c.number ? <ActivityIndicator color={p.accent} /> : <Icon name="play-circle" size={36} color={p.accent} />}
          </Pressable>
        </View>
      }
      onPress={() => router.push(`/quran/${c.number}`)}
    />
  );

  return (
    <Screen title={t('quran.title')} refreshing={catalog.loading} onRefresh={() => void loadCatalog()}>
      <SearchField value={query} onChange={setQuery} placeholder={t('quran.search')} />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('quran.reciter')}: ${reciter ? reciterName(locale, reciter) : ''}`}
        onPress={() => setPickReciter((v) => !v)}
        style={[styles.reciter, { backgroundColor: p.surface, borderColor: p.line }]}
      >
        <Icon name="account-voice" size={28} color={p.glow} />
        <View style={styles.flex}>
          <Txt v="caption" tone="dim">{t('quran.reciter')}</Txt>
          <Txt v="heading" numberOfLines={1}>{reciter ? reciterName(locale, reciter) : '—'}</Txt>
        </View>
        <Icon name={pickReciter ? 'chevron-up' : 'chevron-down'} size={28} color={p.dim} />
      </Pressable>
      {pickReciter ? (
        <View style={styles.list}>
          {reciters.map((r) => (
            <ListRow
              key={r.id}
              title={reciterName(locale, r)}
              subtitle={r.style}
              active={r.id === reciter?.id}
              leading={<Icon name={r.id === reciter?.id ? 'radiobox-marked' : 'radiobox-blank'} size={26} color={r.id === reciter?.id ? p.accent : p.faint} />}
              onPress={() => {
                setPrefs({ reciterId: r.id });
                setPickReciter(false);
              }}
            />
          ))}
        </View>
      ) : null}

      {results ? (
        <View style={styles.list}>
          {searching ? <ActivityIndicator color={p.accent} /> : null}
          {results.reciters.length > 0 ? <SectionTitle>{t('quran.reciters')}</SectionTitle> : null}
          {results.reciters.map((r) => (
            <ListRow
              key={r.id}
              title={reciterName(locale, r)}
              subtitle={t('quran.choose_reciter')}
              active={r.id === reciter?.id}
              leading={<Icon name="account-voice" size={26} color={p.glow} />}
              onPress={() => {
                setPrefs({ reciterId: r.id });
                setQuery('');
              }}
            />
          ))}
          {results.surahs.length > 0 ? <SectionTitle>{t('quran.surahs')}</SectionTitle> : null}
          {results.surahs.map(chapterRow)}
          {!searching && results.surahs.length === 0 && results.reciters.length === 0 ? (
            <Txt tone="dim" align="center">{t('quran.no_results')}</Txt>
          ) : null}
        </View>
      ) : (
        <>
          {data.featured.length > 0 ? (
            <>
              <SectionTitle>{t('quran.featured')}</SectionTitle>
              <Chips
                value=""
                onChange={(id) => router.push(`/quran/${id}`)}
                items={data.featured
                  .map((n) => data.chapters.find((c) => c.number === n))
                  .filter((c): c is QuranChapter => !!c)
                  .map((c) => ({ id: String(c.number), label: chapterName(locale, c) }))}
              />
            </>
          ) : null}
          <SectionTitle>{t('quran.surahs')}</SectionTitle>
          <View style={styles.list}>{data.chapters.map(chapterRow)}</View>
          <Txt v="caption" tone="faint" align="center">{t('quran.source')}</Txt>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: SPACE.sm },
  trailing: { flexDirection: 'row', alignItems: 'center' },
  playBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  reciter: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, padding: SPACE.md, minHeight: 72, borderRadius: RADIUS.md, borderWidth: 1 },
});
