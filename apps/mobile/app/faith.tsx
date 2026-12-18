import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';
import * as IqcDevice from '../modules/iqc-device';
import { Banner } from '../src/components/Banner';
import { Button } from '../src/components/Button';
import { Chips } from '../src/components/Chips';
import { Icon } from '../src/components/Icon';
import { ListRow } from '../src/components/ListRow';
import { Screen } from '../src/components/Screen';
import { Txt } from '../src/components/Txt';
import { formatTime, type StringKey } from '../src/i18n';
import { useI18n } from '../src/i18n/use';
import { faithAudio } from '../src/lib/faith';
import { askNotificationPermission, notificationsAllowed } from '../src/lib/notify';
import { CITIES, cityById, nextPrayer, PRAYERS, timesForDay, type PrayerName } from '../src/lib/prayer';
import { prefsStore, setFaithPrefs } from '../src/lib/prefs';
import { useStore } from '../src/lib/store';
import { supportStore } from '../src/lib/support';
import { RADIUS, SPACE, tint, usePalette } from '../src/theme';

const PRAYER_LABEL: Record<PrayerName, StringKey> = {
  fajr: 'faith.p_fajr',
  dhuhr: 'faith.p_dhuhr',
  asr: 'faith.p_asr',
  maghrib: 'faith.p_maghrib',
  isha: 'faith.p_isha',
};

/** Settings › Adhan and travel prayer (and the spoken news in the car). */
export default function FaithScreen() {
  const p = usePalette();
  const { t, locale } = useI18n();
  const faith = useStore(prefsStore).faith;
  useStore(supportStore); // re-render when the server recordings arrive
  const audio = faithAudio();
  const city = cityById(faith.city);
  const [alerts, setAlerts] = useState<boolean | null>(null);
  const [tts, setTts] = useState<boolean | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (Platform.OS === 'web') return;
    void notificationsAllowed().then(setAlerts);
    void IqcDevice.ttsArabic().then(setTts);
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const today = useMemo(() => {
    if (!city) return null;
    const d = new Date(now);
    return timesForDay(city, new Date(d.getFullYear(), d.getMonth(), d.getDate()), faith.method, faith.asr);
  }, [city, now, faith.method, faith.asr]);
  const next = city ? nextPrayer(city, now, faith.method, faith.asr) : null;

  return (
    <Screen title={t('faith.title')}>
      {alerts === false && (faith.adhan || faith.dua) ? (
        <Banner
          icon="bell-off"
          tone="warn"
          text={t('faith.notify_hint')}
          action={t('carbook.notify_on')}
          onPress={async () => setAlerts(await askNotificationPermission())}
        />
      ) : null}

      {/* city: prayer times and the weather */}
      <Card icon="city-variant-outline" color="#9B51E0" title={t('faith.city')}>
        <Txt tone="dim">{city ? t('faith.city_hint') : t('faith.city_pick')}</Txt>
        <Chips value={faith.city ?? ''} onChange={(id) => setFaithPrefs({ city: id })} items={CITIES.map((c) => ({ id: c.id, label: c[locale] }))} />
      </Card>

      {/* travel prayer */}
      <Card icon="car-connected" color="#0E9F8A" title={t('faith.dua')}>
        <Txt tone="dim">{t('faith.dua_desc')}</Txt>
        <Chips
          value={faith.dua ? 'on' : 'off'}
          onChange={(id) => setFaithPrefs({ dua: id === 'on' })}
          items={[
            { id: 'off', label: t('faith.off') },
            { id: 'on', label: t('faith.on') },
          ]}
        />
        {audio.dua ? (
          <Preview kind="dua" />
        ) : (
          <Note icon="information-outline" text={t('faith.no_audio')} />
        )}
      </Card>

      {/* adhan */}
      <Card icon="mosque" color="#2F80ED" title={t('faith.adhan')}>
        <Txt tone="dim">{t('faith.adhan_desc')}</Txt>
        <Chips
          value={faith.adhan ? 'on' : 'off'}
          onChange={(id) => setFaithPrefs({ adhan: id === 'on' })}
          items={[
            { id: 'off', label: t('faith.off') },
            { id: 'on', label: t('faith.on') },
          ]}
        />
        {!audio.adhan ? <Note icon="information-outline" text={t('faith.no_audio')} /> : null}

        <Txt v="label" tone="dim">{t('faith.method')}</Txt>
        <Chips
          value={faith.method}
          onChange={(id) => setFaithPrefs({ method: id as typeof faith.method })}
          items={[
            { id: 'mwl', label: t('faith.m_mwl') },
            { id: 'egypt', label: t('faith.m_egypt') },
            { id: 'jafari', label: t('faith.m_jafari') },
          ]}
        />
        {faith.method !== 'jafari' ? (
          <>
            <Txt v="label" tone="dim">{t('faith.asr')}</Txt>
            <Chips
              value={faith.asr}
              onChange={(id) => setFaithPrefs({ asr: id === 'hanafi' ? 'hanafi' : 'shafi' })}
              items={[
                { id: 'shafi', label: t('faith.asr_shafi') },
                { id: 'hanafi', label: t('faith.asr_hanafi') },
              ]}
            />
          </>
        ) : null}

        {today ? (
          <View style={[styles.times, { borderColor: p.line }]}>
            <Txt v="label" weight="bold">{t('faith.today')}</Txt>
            {PRAYERS.map((name) => {
              const isNext = next?.prayer === name && new Date(next.at).getDate() === new Date(now).getDate();
              return (
                <View key={name} style={[styles.timeRow, isNext ? { backgroundColor: tint(p.accent, 0.14) } : null]}>
                  <Txt weight={isNext ? 'bold' : 'regular'} style={styles.flex}>
                    {t(PRAYER_LABEL[name])}
                    {isNext ? `  ·  ${t('faith.next')}` : ''}
                  </Txt>
                  <Txt weight="bold" color={isNext ? p.accent : p.text}>{formatTime(today.times[name])}</Txt>
                </View>
              );
            })}
            <Txt v="caption" tone="faint">{t('faith.times_note')}</Txt>
          </View>
        ) : null}
        {audio.adhan ? <Preview kind="adhan" /> : null}
      </Card>

      {/* weather briefing */}
      <Card icon="weather-partly-cloudy" color="#F2994A" title={t('faith.weather')}>
        <Txt tone="dim">{t('faith.weather_desc')}</Txt>
        <Chips
          value={faith.weather ? 'on' : 'off'}
          onChange={(id) => setFaithPrefs({ weather: id === 'on' })}
          items={[
            { id: 'off', label: t('faith.off') },
            { id: 'on', label: t('faith.on') },
          ]}
        />
        {city ? <WeatherPreview /> : <Note icon="information-outline" text={t('faith.city_pick')} />}
      </Card>

      {/* spoken news */}
      <Card icon="newspaper-variant" color="#D9480F" title={t('faith.news')}>
        <Txt tone="dim">{t('faith.news_desc')}</Txt>
        {tts === true ? <Note icon="check-circle" text={t('faith.tts_ok')} color={p.lamp.active} /> : null}
        {tts === false ? (
          <>
            <Note icon="alert-circle-outline" text={t('faith.tts_missing')} color={p.lamp.expired} />
            <Button
              kind="secondary"
              icon="cog"
              label={t('faith.tts_open')}
              onPress={() => void Linking.sendIntent('com.android.settings.TTS_SETTINGS').catch(() => Linking.openSettings())}
            />
          </>
        ) : null}
        <ListRow
          title={t('carset.title')}
          leading={<Icon name="car-connected" size={28} color={p.accent} />}
          trailing={<Icon name="chevron-left" size={26} color={p.dim} mirror={locale === 'en'} />}
          onPress={() => router.push('/car')}
        />
      </Card>
    </Screen>
  );
}

function Preview({ kind }: { kind: 'dua' | 'adhan' }) {
  const { t } = useI18n();
  const [playing, setPlaying] = useState(false);
  return (
    <View style={styles.row}>
      <Button
        kind="secondary"
        icon={playing ? 'stop' : 'play'}
        label={playing ? t('faith.stop') : t('faith.listen')}
        onPress={() => {
          if (playing) IqcDevice.stopFaithAudio();
          else IqcDevice.previewFaith(kind);
          setPlaying(!playing);
        }}
        style={styles.flex}
      />
    </View>
  );
}

function WeatherPreview() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  return (
    <View style={styles.gap}>
      <Button
        kind="secondary"
        icon="volume-high"
        busy={busy}
        label={t('faith.listen')}
        onPress={async () => {
          setBusy(true);
          setFailed(false);
          const said = await IqcDevice.previewWeather();
          setBusy(false);
          if (said) setText(said);
          else setFailed(true);
        }}
      />
      {text ? <Txt v="caption" tone="dim">{text}</Txt> : null}
      {failed ? <Note icon="alert-circle-outline" text={t('faith.weather_failed')} /> : null}
    </View>
  );
}

function Note({ icon, text, color }: { icon: string; text: string; color?: string }) {
  const p = usePalette();
  return (
    <View style={styles.note}>
      <Icon name={icon} size={20} color={color ?? p.dim} />
      <Txt v="caption" tone="dim" style={styles.flex}>{text}</Txt>
    </View>
  );
}

function Card({ icon, color, title, children }: { icon: string; color: string; title: string; children: React.ReactNode }) {
  const p = usePalette();
  return (
    <View style={[styles.card, { backgroundColor: p.surface, borderColor: p.line }]}>
      <View style={styles.head}>
        <View style={[styles.badge, { backgroundColor: tint(color, 0.16) }]}>
          <Icon name={icon} size={26} color={color} />
        </View>
        <Txt v="heading" style={styles.flex}>{title}</Txt>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: SPACE.lg, borderRadius: RADIUS.lg, borderWidth: 1, gap: SPACE.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  badge: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  times: { borderWidth: 1, borderRadius: RADIUS.md, padding: SPACE.md, gap: 2 },
  timeRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: SPACE.sm, borderRadius: RADIUS.sm },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.sm },
  row: { flexDirection: 'row', gap: SPACE.sm },
  gap: { gap: SPACE.sm },
  flex: { flex: 1 },
});
