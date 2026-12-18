import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeCode, parseOpenMeteo, weatherSpeech } from '../src/weather';
import { createContext, get, read, type TestContext } from './support/context';

describe('weather sentence', () => {
  it('says the day in plain Arabic with a driving tip', () => {
    const speech = weatherSpeech('كركوك', { temp: 11.6, max: 17.8, min: 6.4, rain: 70, wind: 12, code: 63 }, 8);
    expect(speech).toBe(
      'صباح الخير. الطقس اليوم في كركوك: أمطار متوسطة. الحرارة الآن 12 درجة، والعظمى 18 والصغرى 6. احتمال المطر 70 بالمئة. الطريق قد يكون زلقاً، قُد بهدوء.',
    );
  });

  it('handles frost, fog and wind', () => {
    expect(weatherSpeech('دهوك', { temp: -2, max: 4, min: -5, rain: 0, wind: 10, code: 45 }, 20)).toBe(
      'مساء الخير. الطقس اليوم في دهوك: ضباب. الحرارة الآن درجتان تحت الصفر، والعظمى 4 والصغرى 5 تحت الصفر. انتبه للضباب وخفّف السرعة.',
    );
    expect(weatherSpeech('البصرة', { temp: 30, max: 33, min: 20, rain: null, wind: 55, code: 0 }, 13)).toContain('الرياح قوية');
    expect(describeCode(0)).toBe('صحو');
    expect(describeCode(1234)).toBe('متقلب');
  });

  it('refuses incomplete data', () => {
    expect(parseOpenMeteo({ current: { temperature_2m: 5 } })).toBeNull();
  });
});

describe('GET /api/v1/weather', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createContext();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('returns the sentence for a known city, without a session', async () => {
    const { status, body } = await read(await ctx.api.weather(get('/api/v1/weather?city=kirkuk')));
    expect(status).toBe(200);
    expect(body.speech).toContain('الطقس اليوم في كركوك: أمطار متوسطة.');
    expect(body.today).toMatchObject({ max: 17.8, rain: 70 });
  });

  it('only for the app\'s cities (no arbitrary coordinates)', async () => {
    expect((await read(await ctx.api.weather(get('/api/v1/weather?city=paris')))).status).toBe(400);
  });
});
