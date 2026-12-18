import { describe, expect, it } from 'vitest';
import { adhanSchedule, cityById, CITIES, nextPrayer, timesForDay } from '../src/lib/prayer';

/** "HH:MM" in Baghdad time (UTC+3, no daylight saving) */
const baghdad = (ms: number) => {
  const d = new Date(ms + 3 * 3_600_000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

describe('prayer times', () => {
  const city = cityById('baghdad')!;
  const day = new Date(2026, 11, 19, 12);

  it('Baghdad, 19 December 2026 (Muslim World League) is close to published tables', () => {
    const t = timesForDay(city, day, 'mwl', 'shafi').times;
    // TrueCalendar's MWL table for Baghdad, 19 December: 05:32, 11:59, 14:40, 16:58, 18:22
    const near = (ms: number, expected: string) => expect(Math.abs(minutes(baghdad(ms)) - minutes(expected))).toBeLessThanOrEqual(2);
    near(t.fajr, '05:32');
    near(t.dhuhr, '11:59');
    near(t.asr, '14:40');
    near(t.maghrib, '16:58');
    near(t.isha, '18:22');
  });

  it('Jafari Maghrib waits after sunset; Hanafi Asr is later', () => {
    const mwl = timesForDay(city, day, 'mwl', 'shafi').times;
    const jafari = timesForDay(city, day, 'jafari', 'shafi').times;
    const hanafi = timesForDay(city, day, 'mwl', 'hanafi').times;
    expect((jafari.maghrib - mwl.maghrib) / 60_000).toBeGreaterThan(10);
    expect((hanafi.asr - mwl.asr) / 60_000).toBeGreaterThan(20);
  });

  it('schedules the coming prayers only, in order, at most 40', () => {
    const now = new Date(2026, 11, 19, 13, 0).getTime();
    const list = adhanSchedule(city, now, 'mwl', 'shafi', 8);
    expect(list.length).toBeLessThanOrEqual(40);
    expect(list[0]!.at).toBeGreaterThan(now);
    for (let i = 1; i < list.length; i++) expect(list[i]!.at).toBeGreaterThan(list[i - 1]!.at);
    expect(nextPrayer(city, now, 'mwl', 'shafi').at).toBe(list[0]!.at);
  });

  it('every city has names in the three languages', () => {
    for (const c of CITIES) expect(c.ar && c.ku && c.en).toBeTruthy();
    expect(new Set(CITIES.map((c) => c.id)).size).toBe(CITIES.length);
  });
});
