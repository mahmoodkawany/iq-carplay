import { useLocalSearchParams } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { FavButton } from '../../src/components/FavButton';
import { Icon } from '../../src/components/Icon';
import { languageIsRtl, NumberBadge } from '../../src/components/QuranBits';
import { QuranResourcePicker } from '../../src/components/QuranResourcePicker';
import { HeaderAction, Screen } from '../../src/components/Screen';
import { errorText, Failure, Loading } from '../../src/components/StateView';
import { Txt } from '../../src/components/Txt';
import { useI18n } from '../../src/i18n/use';
import { ApiError } from '../../src/lib/api';
import { playerStore } from '../../src/lib/player';
import { prefsStore, setPrefs } from '../../src/lib/prefs';
import { catalogStore, chapterName, currentReciter, getChapter, getTafsir, loadCatalog, playSurah, reciterName } from '../../src/lib/quran';
import { useStore } from '../../src/lib/store';
import type { QuranChapterText, QuranResource } from '../../src/lib/types';
import { FONT, RADIUS, SPACE, tint, usePalette } from '../../src/theme';

export default function SurahScreen() {
  useKeepAwake();
  const { chapter } = useLocalSearchParams<{ chapter: string }>();
  const n = Number(chapter);
  const p = usePalette();
  const { t, locale } = useI18n();
  const catalog = useStore(catalogStore).data;
  const prefs = useStore(prefsStore);
  const now = useStore(playerStore);
  const [text, setText] = useState<QuranChapterText | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [audioBusy, setAudioBusy] = useState(false);

  useEffect(() => {
    if (!catalog) void loadCatalog();
  }, [catalog]);

  const translations = catalog?.translations ?? [];
  const defaultTranslation = translations.find((r) => r.is_default) ?? null;
  const translationId = prefs.translationId === 'off' ? null : translations.find((r) => r.id === prefs.translationId)?.id ?? defaultTranslation?.id ?? null;
  const tafsirs = catalog?.tafsirs ?? [];
  const tafsir = tafsirs.find((r) => r.id === prefs.tafsirId) ?? tafsirs.find((r) => r.is_default) ?? tafsirs[0] ?? null;
  const meta = catalog?.chapters.find((c) => c.number === n) ?? null;
  const reciter = currentReciter(catalog, prefs.reciterId);

  const load = useCallback(async () => {
    if (!Number.isInteger(n) || n < 1 || n > 114) return;
    setError(null);
    try {
      setText(await getChapter(n, translationId));
    } catch (e) {
      setError(e instanceof ApiError ? e.code : 'unknown');
    }
  }, [n, translationId]);

  useEffect(() => {
    setText(null);
    void load();
  }, [load]);

  const title = meta ? chapterName(locale, meta) : t('quran.title');
  const playing = now.item?.kind === 'quran' && now.item.id === `${reciter?.id}:${n}`;
  const scale = prefs.quranFontScale;

  return (
    <Screen
      title={title}
      actions={
        <>
          <HeaderAction icon="format-font-size-decrease" label="A-" onPress={() => setPrefs({ quranFontScale: Math.max(0.8, +(scale - 0.1).toFixed(1)) })} />
          <HeaderAction icon="format-font-size-increase" label="A+" onPress={() => setPrefs({ quranFontScale: Math.min(1.8, +(scale + 0.1).toFixed(1)) })} />
          {meta ? <FavButton item={{ kind: 'surah', id: String(n), title }} /> : null}
        </>
      }
    >
      {meta && reciter ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('quran.listen')} ${title}`}
          onPress={async () => {
            setAudioBusy(true);
            try {
              await playSurah(meta, reciter, locale);
            } catch {
              // shown by the player bar
            } finally {
              setAudioBusy(false);
            }
          }}
          style={({ pressed }) => [styles.listen, { backgroundColor: pressed ? p.raised : tint(p.accent, 0.14), borderColor: tint(p.accent, 0.5) }]}
        >
          {audioBusy ? <ActivityIndicator color={p.accent} /> : <Icon name={playing ? 'volume-high' : 'play-circle'} size={34} color={p.accent} />}
          <View style={styles.flex}>
            <Txt v="heading">{t('quran.listen')}</Txt>
            <Txt v="caption" tone="dim">{reciterName(locale, reciter)}</Txt>
          </View>
        </Pressable>
      ) : null}

      {translations.length > 0 ? (
        <QuranResourcePicker
          icon="translate"
          label={t('quran.translation')}
          items={translations}
          value={translationId}
          offLabel={t('quran.no_translation')}
          onChange={(id) => setPrefs({ translationId: id })}
        />
      ) : null}
      {tafsirs.length > 1 ? (
        <QuranResourcePicker
          icon="text-box-search-outline"
          label={t('quran.tafsir')}
          items={tafsirs}
          value={tafsir?.id ?? null}
          onChange={(id) => setPrefs({ tafsirId: id })}
        />
      ) : null}

      {error && !text ? (
        <Failure message={error === 'network' || error === 'timeout' ? errorText(error, t) : t('quran.unavailable')} onRetry={() => void load()} />
      ) : !text ? (
        <Loading />
      ) : (
        <View style={styles.verses}>
          {text.verses.map((v) => (
            <Verse
              key={v.key}
              verseKey={v.key}
              text={v.text}
              translation={v.translation ?? null}
              translationRtl={languageIsRtl(text.translation?.language)}
              scale={scale}
              tafsir={tafsir}
            />
          ))}
          <Txt v="caption" tone="faint" align="center">{t('quran.source')}</Txt>
        </View>
      )}
    </Screen>
  );
}

function Verse({ verseKey, text, translation, translationRtl, scale, tafsir: chosen }: {
  verseKey: string;
  text: string;
  translation: string | null;
  translationRtl: boolean;
  scale: number;
  tafsir: QuranResource | null;
}) {
  const p = usePalette();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [tafsir, setTafsir] = useState<{ text: string; name: string; rtl: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const ayah = verseKey.split(':')[1] ?? verseKey;

  // another tafsir was chosen: drop the text already loaded for this ayah
  useEffect(() => {
    setTafsir(null);
    setOpen(false);
  }, [chosen?.id]);

  const toggleTafsir = async () => {
    const next = !open;
    setOpen(next);
    if (!next || (tafsir && !failed)) return;
    setBusy(true);
    setFailed(false);
    try {
      const r = await getTafsir(verseKey, chosen?.id ?? null);
      setTafsir({ text: r.text, name: r.tafsir.name, rtl: languageIsRtl(chosen?.language ?? 'arabic') });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.verse, { backgroundColor: p.surface, borderColor: p.line }]}>
      {/* Quran text is always laid out right-to-left, exactly as received */}
      <View style={styles.rtl}>
        <Txt
          style={{ fontFamily: FONT.quran, fontSize: Math.round(26 * scale), lineHeight: Math.round(26 * scale * 2.1), color: p.text }}
          selectable
        >
          {text}
        </Txt>
      </View>
      {translation ? (
        <View style={translationRtl ? styles.rtl : styles.ltr}>
          <Txt v="body" tone="dim" style={{ fontSize: Math.round(16 * Math.min(scale, 1.4)), lineHeight: Math.round(28 * Math.min(scale, 1.4)) }}>{translation}</Txt>
        </View>
      ) : null}
      <View style={styles.verseFoot}>
        <NumberBadge n={ayah} size={36} />
        <View style={styles.flex} />
        {chosen ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            accessibilityLabel={t('quran.tafsir_of', { key: verseKey })}
            onPress={() => void toggleTafsir()}
            style={({ pressed }) => [styles.tafsirBtn, { backgroundColor: pressed || open ? p.raised : 'transparent', borderColor: p.line }]}
          >
            <Icon name="text-box-search-outline" size={20} color={p.glow} />
            <Txt v="label" weight="bold">{t('quran.tafsir')}</Txt>
          </Pressable>
        ) : null}
      </View>
      {open ? (
        <View style={[styles.tafsir, { backgroundColor: p.raised }]}>
          {busy ? (
            <ActivityIndicator color={p.accent} />
          ) : failed ? (
            <Txt v="label" tone="danger">{t('quran.unavailable')}</Txt>
          ) : tafsir ? (
            <>
              <Txt v="caption" tone="faint">{tafsir.name}</Txt>
              <View style={tafsir.rtl ? styles.rtl : styles.ltr}>
                <Txt v="body" selectable>{tafsir.text}</Txt>
              </View>
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  listen: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, padding: SPACE.md, minHeight: 72, borderRadius: RADIUS.md, borderWidth: 1 },
  verses: { gap: SPACE.md },
  verse: { padding: SPACE.lg, borderRadius: RADIUS.md, borderWidth: 1, gap: SPACE.md },
  rtl: { direction: 'rtl' },
  ltr: { direction: 'ltr' },
  verseFoot: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  tafsirBtn: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, minHeight: 44, paddingHorizontal: SPACE.md, borderRadius: RADIUS.pill, borderWidth: 1 },
  tafsir: { padding: SPACE.md, borderRadius: RADIUS.sm, gap: SPACE.xs },
});
