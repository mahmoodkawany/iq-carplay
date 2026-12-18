import type { City } from '@iq-carplay/shared';

/**
 * Today's weather for a city as one Arabic sentence, read aloud in the car when the phone
 * connects (the phone's text-to-speech). Data: Open-Meteo (free, no key), cached per city.
 */

export interface WeatherToday {
  temp: number;
  max: number;
  min: number;
  rain: number | null;
  wind: number | null;
  code: number;
}

/** WMO weather codes in plain Arabic. */
export function describeCode(code: number): string {
  if (code === 0) return 'صحو';
  if (code === 1 || code === 2) return 'غائم جزئياً';
  if (code === 3) return 'غائم';
  if (code === 45 || code === 48) return 'ضباب';
  if (code >= 51 && code <= 57) return 'رذاذ خفيف';
  if (code === 61 || code === 66 || code === 80) return 'أمطار خفيفة';
  if (code === 63 || code === 81) return 'أمطار متوسطة';
  if (code === 65 || code === 67 || code === 82) return 'أمطار غزيرة';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'ثلوج';
  if (code === 95) return 'عواصف رعدية';
  if (code === 96 || code === 99) return 'عواصف رعدية مع برد';
  return 'متقلب';
}

/** A max/min value: «18», «5 تحت الصفر», «صفر». */
function degrees(n: number): string {
  const r = Math.round(n);
  if (r === 0) return 'صفر';
  return r < 0 ? `${-r} تحت الصفر` : String(r);
}

/** The current temperature with its counted noun: «درجة واحدة», «درجتان», «6 درجات», «12 درجة». */
function withUnit(n: number): string {
  const r = Math.round(n);
  if (r === 0) return 'صفر درجة';
  const a = Math.abs(r);
  const counted = a === 1 ? 'درجة واحدة' : a === 2 ? 'درجتان' : a <= 10 ? `${a} درجات` : `${a} درجة`;
  return r < 0 ? `${counted} تحت الصفر` : counted;
}

/** e.g. «صباح الخير. الطقس اليوم في كركوك: غائم جزئياً. الحرارة الآن 12 درجة، والعظمى 18 والصغرى 7.» */
export function weatherSpeech(cityAr: string, w: WeatherToday, hourInIraq: number): string {
  const greeting = hourInIraq >= 4 && hourInIraq < 12 ? 'صباح الخير.' : 'مساء الخير.';
  const parts = [
    greeting,
    `الطقس اليوم في ${cityAr}: ${describeCode(w.code)}.`,
    `الحرارة الآن ${withUnit(w.temp)}، والعظمى ${degrees(w.max)} والصغرى ${degrees(w.min)}.`,
  ];
  if (w.rain !== null && w.rain >= 30) parts.push(`احتمال المطر ${Math.round(w.rain)} بالمئة.`);
  if (w.code === 45 || w.code === 48) parts.push('انتبه للضباب وخفّف السرعة.');
  else if (w.wind !== null && w.wind >= 40) parts.push('الرياح قوية، انتبه أثناء القيادة.');
  else if ((w.code >= 61 && w.code <= 67) || (w.code >= 80 && w.code <= 82) || w.code >= 95) parts.push('الطريق قد يكون زلقاً، قُد بهدوء.');
  return parts.join(' ');
}

export function parseOpenMeteo(json: unknown): WeatherToday | null {
  const o = json as {
    current?: { temperature_2m?: number; weather_code?: number; wind_speed_10m?: number };
    daily?: { weather_code?: number[]; temperature_2m_max?: number[]; temperature_2m_min?: number[]; precipitation_probability_max?: (number | null)[] };
  };
  const temp = o.current?.temperature_2m;
  const max = o.daily?.temperature_2m_max?.[0];
  const min = o.daily?.temperature_2m_min?.[0];
  const code = o.daily?.weather_code?.[0] ?? o.current?.weather_code;
  if (![temp, max, min, code].every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const rain = o.daily?.precipitation_probability_max?.[0];
  const wind = o.current?.wind_speed_10m;
  return {
    temp: temp!,
    max: max!,
    min: min!,
    code: code!,
    rain: typeof rain === 'number' ? rain : null,
    wind: typeof wind === 'number' ? wind : null,
  };
}

export class WeatherService {
  private cache = new Map<string, { at: number; value: WeatherToday }>();

  constructor(
    private readonly fetcher: typeof fetch = fetch,
    private readonly ttlMs = 30 * 60_000,
  ) {}

  async today(city: City): Promise<WeatherToday | null> {
    const hit = this.cache.get(city.id);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.value;
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lng}` +
      '&current=temperature_2m,weather_code,wind_speed_10m' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=Asia%2FBaghdad&forecast_days=1';
    try {
      const res = await this.fetcher(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const value = parseOpenMeteo(await res.json());
      if (!value) throw new Error('unexpected weather data');
      this.cache.set(city.id, { at: Date.now(), value });
      return value;
    } catch {
      return hit?.value ?? null;
    }
  }
}
