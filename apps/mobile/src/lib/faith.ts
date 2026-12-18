import { Platform } from 'react-native';
import * as IqcDevice from '../../modules/iqc-device';
import { API_URL } from '../config';
import type { StringKey } from '../i18n';
import { t } from '../i18n/use';
import { prefsStore } from './prefs';
import { adhanSchedule, cityById, type PrayerName } from './prayer';
import { supportStore } from './support';

/**
 * Hands the travel prayer and adhan settings to the native side:
 *  - travel prayer: played by the car service when Android Auto connects (at most every 3 hours);
 *  - adhan: exact alarms for the coming 8 days, played by a foreground service through
 *    whatever the phone plays to (the car's speakers while connected).
 * Rebuilt on every start, settings change and background sync, so the schedule never runs out.
 */
const https = (u: string | null | undefined) => (u && /^https:\/\//i.test(u) ? u : null);

const PRAYER_KEY: Record<PrayerName, StringKey> = {
  fajr: 'faith.p_fajr',
  dhuhr: 'faith.p_dhuhr',
  asr: 'faith.p_asr',
  maghrib: 'faith.p_maghrib',
  isha: 'faith.p_isha',
};

export function faithAudio() {
  const s = supportStore.get()?.support;
  const adhan = https(s?.adhan_audio_url);
  return { dua: https(s?.travel_dua_audio_url), adhan, fajr: https(s?.adhan_fajr_audio_url) ?? adhan };
}

let lastJson = '';

export async function applyFaith(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const { faith, locale } = prefsStore.get();
  const audio = faithAudio();
  const city = cityById(faith.city);
  const cityName = city ? city[locale] : '';
  const times =
    faith.adhan && audio.adhan && city
      ? adhanSchedule(city, Date.now(), faith.method, faith.asr).map((a) => ({
          at: a.at,
          prayer: a.prayer,
          title: t('faith.adhan_title', { prayer: t(PRAYER_KEY[a.prayer]) }),
          body: t('faith.adhan_body', { prayer: t(PRAYER_KEY[a.prayer]), city: cityName }),
        }))
      : [];
  const config = {
    dua: { enabled: faith.dua && !!audio.dua, url: audio.dua, title: t('faith.dua') },
    adhan: { enabled: times.length > 0, url: audio.adhan, fajr_url: audio.fajr, times },
    weather: {
      enabled: faith.weather && !!city,
      url: city ? `${API_URL}/api/v1/weather?city=${encodeURIComponent(city.id)}` : null,
      title: t('faith.weather'),
      city: city ? city.ar : null,
    },
    labels: { stop: t('faith.stop'), channel: t('faith.channel'), dua: t('faith.dua'), adhan: t('faith.adhan') },
  };
  const json = JSON.stringify(config);
  if (json === lastJson) return;
  try {
    await IqcDevice.setFaith(json);
    lastJson = json;
  } catch {
    lastJson = '';
  }
}

/** Re-applies shortly after the settings or the server recordings change. */
export function startFaithSync(): () => void {
  if (Platform.OS !== 'android') return () => undefined;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void applyFaith(), 600);
  };
  const unsubscribe = [prefsStore.subscribe(schedule), supportStore.subscribe(schedule)];
  schedule();
  return () => {
    unsubscribe.forEach((u) => u());
    if (timer) clearTimeout(timer);
  };
}
