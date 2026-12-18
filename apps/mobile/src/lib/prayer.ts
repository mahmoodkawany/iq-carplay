import { IRAQ_CITIES, type City } from '@iq-carplay/shared';
import { CalculationMethod, Coordinates, Madhab, PrayerTimes, type CalculationParameters } from 'adhan';

/**
 * Prayer times on the phone (no location permission: the user picks a city), and the
 * adhan schedule handed to the native alarm scheduler. Pure, so it is unit-tested.
 */

export type PrayerName = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
export type PrayerMethod = 'mwl' | 'egypt' | 'jafari';
export type AsrSchool = 'shafi' | 'hanafi';

export const PRAYERS: PrayerName[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

export type { City };
export const CITIES: City[] = IRAQ_CITIES;

export function cityById(id: string | null | undefined): City | null {
  return CITIES.find((c) => c.id === id) ?? null;
}

export function parameters(method: PrayerMethod, asr: AsrSchool): CalculationParameters {
  let p: CalculationParameters;
  if (method === 'egypt') {
    p = CalculationMethod.Egyptian();
  } else if (method === 'jafari') {
    // Shia Ithna-Ashari (Leva Institute, Qom): Fajr 16°, Maghrib 4° after sunset, Isha 14°
    p = CalculationMethod.Other();
    p.fajrAngle = 16;
    p.ishaAngle = 14;
    p.maghribAngle = 4;
  } else {
    p = CalculationMethod.MuslimWorldLeague();
  }
  p.madhab = method !== 'jafari' && asr === 'hanafi' ? Madhab.Hanafi : Madhab.Shafi;
  return p;
}

export interface DayTimes {
  /** local calendar day the times belong to */
  day: Date;
  times: Record<PrayerName, number>;
  sunrise: number;
}

export function timesForDay(city: City, day: Date, method: PrayerMethod, asr: AsrSchool): DayTimes {
  const t = new PrayerTimes(new Coordinates(city.lat, city.lng), day, parameters(method, asr));
  return {
    day,
    sunrise: t.sunrise.getTime(),
    times: { fajr: t.fajr.getTime(), dhuhr: t.dhuhr.getTime(), asr: t.asr.getTime(), maghrib: t.maghrib.getTime(), isha: t.isha.getTime() },
  };
}

/** The next prayer from `now` (looks into tomorrow after Isha). */
export function nextPrayer(city: City, now: number, method: PrayerMethod, asr: AsrSchool): { prayer: PrayerName; at: number } {
  const today = new Date(now);
  for (const offset of [0, 1]) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const d = timesForDay(city, day, method, asr);
    for (const prayer of PRAYERS) if (d.times[prayer] > now) return { prayer, at: d.times[prayer] };
  }
  const tomorrow = timesForDay(city, new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1), method, asr);
  return { prayer: 'fajr', at: tomorrow.times.fajr };
}

export interface AdhanAlarm {
  at: number;
  prayer: PrayerName;
}

/** Every prayer time from now for `days` days (the native side keeps at most 40 alarms). */
export function adhanSchedule(city: City, now: number, method: PrayerMethod, asr: AsrSchool, days = 8): AdhanAlarm[] {
  const start = new Date(now);
  const out: AdhanAlarm[] = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const d = timesForDay(city, day, method, asr);
    for (const prayer of PRAYERS) if (d.times[prayer] > now + 30_000) out.push({ at: d.times[prayer], prayer });
  }
  return out.slice(0, 40);
}
