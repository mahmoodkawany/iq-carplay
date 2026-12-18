import { describe, expect, it } from 'vitest';
import type { QuranChapterReciter, QuranResourceInfo } from '../src/quran/client';
import { planReciters, planResources, reciterStyleLabel, sameReciter, type OurReciterRow } from '../src/quran/sync';

const rec = (id: number, name: string, style = 'Murattal', extra: Partial<QuranChapterReciter> = {}): QuranChapterReciter => ({
  id,
  reciter_id: id,
  name,
  style: { name: style, language_name: 'english' },
  qirat: { name: 'Hafs', language_name: 'english' },
  translated_name: null,
  ...extra,
});

// the seven reciters seeded in the database
const ours: OurReciterRow[] = [
  ['r-afasy', 'Mishary Rashid Alafasy'],
  ['r-basit', 'Abdul Basit Abdul Samad'],
  ['r-maher', 'Maher Al Muaiqly'],
  ['r-sudais', 'Abdur-Rahman As-Sudais'],
  ['r-fares', 'Fares Abbad'],
  ['r-ghamdi', 'Saad Al-Ghamdi'],
  ['r-dosari', 'Yasser Al-Dosari'],
].map(([id, name_en], i) => ({ id: id!, name_en: name_en!, external_id: null, style: null, sort_order: (i + 1) * 10 }));

// Quran Foundation spellings
const remote: QuranChapterReciter[] = [
  rec(1, 'AbdulBaset AbdulSamad', 'Mujawwad'),
  rec(2, 'AbdulBaset AbdulSamad', 'Murattal'),
  rec(3, 'Abdur-Rahman as-Sudais'),
  rec(4, 'Abu Bakr al-Shatri'),
  rec(5, 'Hani ar-Rifai'),
  rec(6, 'Mahmoud Khalil Al-Husary', 'Muallim'),
  rec(7, 'Mishari Rashid al-`Afasy', 'Murattal', { translated_name: { name: 'مشاري راشد العفاسي', language_name: 'arabic' } }),
  rec(9, 'Mohamed Siddiq al-Minshawi'),
  rec(10, 'Sa`ud ash-Shuraym'),
  rec(13, 'Sa`d al-Ghamdi'),
  rec(19, 'Maher Al Muaiqly'),
  rec(97, 'Yasser Ad Dossary'),
  rec(12, 'Mahmoud Khalil Al-Husary', 'Murattal', { qirat: { name: 'Warsh', language_name: 'english' } }),
];

describe('sameReciter', () => {
  it('matches transliteration variants', () => {
    expect(sameReciter('Mishary Rashid Alafasy', 'Mishari Rashid al-`Afasy')).toBe(true);
    expect(sameReciter('Abdul Basit Abdul Samad', 'AbdulBaset AbdulSamad')).toBe(true);
    expect(sameReciter('Yasser Al-Dosari', 'Yasser Ad Dossary')).toBe(true);
    expect(sameReciter('Saad Al-Ghamdi', 'Sa`d al-Ghamdi')).toBe(true);
  });
  it('does not confuse different reciters', () => {
    expect(sameReciter('Saad Al-Ghamdi', 'Sa`ud ash-Shuraym')).toBe(false);
    expect(sameReciter('Fares Abbad', 'Abu Bakr al-Shatri')).toBe(false);
    expect(sameReciter('Mishary Rashid Alafasy', 'Mohamed Siddiq al-Minshawi')).toBe(false);
  });
});

describe('planReciters', () => {
  const plan = planReciters(ours, remote);
  const linked = Object.fromEntries(plan.links.map((l) => [l.id, l.external_id]));

  it('links our reciters, preferring the murattal recitation', () => {
    expect(linked).toEqual({ 'r-afasy': 7, 'r-basit': 2, 'r-maher': 19, 'r-sudais': 3, 'r-ghamdi': 13, 'r-dosari': 97 });
    expect(linked['r-fares']).toBeUndefined();
    expect(plan.links.find((l) => l.id === 'r-afasy')?.style).toBe('مرتل');
  });

  it('adds every other reciter once, after ours, using the Arabic name when given', () => {
    const added = plan.inserts.map((i) => i.external_id).sort((a, b) => a - b);
    expect(added).toEqual([1, 4, 5, 6, 9, 10, 12]);
    expect(Math.min(...plan.inserts.map((i) => i.sort_order))).toBeGreaterThan(70);
    expect(plan.inserts.every((i) => i.is_enabled)).toBe(true);
  });

  it('never relinks a reciter that is already linked', () => {
    const again = planReciters(ours.map((o) => ({ ...o, external_id: linked[o.id] ?? null })), remote);
    expect(again.links).toEqual([]);
    expect(again.inserts.map((i) => i.external_id).sort((a, b) => a - b)).toEqual([1, 4, 5, 6, 9, 10, 12]);
  });
});

describe('reciterStyleLabel', () => {
  it('translates style and non-Hafs qirat', () => {
    expect(reciterStyleLabel(rec(1, 'x', 'Mujawwad'))).toBe('مجوّد');
    expect(reciterStyleLabel(rec(1, 'x', 'Murattal', { qirat: { name: 'Warsh', language_name: 'english' } }))).toBe('مرتل · رواية ورش');
    expect(reciterStyleLabel({ style: null, qirat: null })).toBeNull();
  });
});

describe('planResources', () => {
  const res = (id: number, name: string, language_name: string, extra: Partial<QuranResourceInfo> = {}): QuranResourceInfo => ({
    id, name, author_name: null, slug: null, language_name, translated_name: null, ...extra,
  });
  const tafsirs = [
    res(169, 'Tafsir Ibn Kathir', 'english'),
    res(14, 'Tafsir Ibn Kathir', 'arabic', { translated_name: { name: 'تفسير ابن كثير', language_name: 'arabic' } }),
    res(16, 'Tafsir Muyassar', 'arabic', { slug: 'ar-tafsir-muyassar' }),
    res(160, 'Tafseer Ibn Kathir', 'urdu'),
  ];

  it('adds all tafsirs and makes al-Muyassar the default', () => {
    const plan = planResources('tafsir', [], tafsirs);
    expect(plan.inserts).toHaveLength(4);
    expect(plan.defaultExternalId).toBe(16);
    expect(plan.inserts.every((i) => !i.is_default && i.is_enabled)).toBe(true);
  });

  it('keeps an existing default and skips what we already have', () => {
    const plan = planResources('tafsir', [{ kind: 'tafsir', external_id: 14, is_default: true }], tafsirs);
    expect(plan.defaultExternalId).toBeNull();
    expect(plan.inserts.map((i) => i.external_id).sort((a, b) => a - b)).toEqual([16, 160, 169]);
  });

  it('orders translations Kurdish, Arabic, English first and sets no default translation', () => {
    const plan = planResources('translation', [], [
      res(20, 'Saheeh International', 'english'),
      res(81, 'Burhan Muhammad-Amin', 'kurdish', { translated_name: { name: 'برهان محمد أمين', language_name: 'arabic' } }),
      res(31, 'Muhammad Hamidullah', 'french'),
      res(77, 'Diyanet', 'Turkish'),
      res(99, 'X', 'divehi, dhivehi'),
    ]);
    expect(plan.inserts.map((i) => i.language)).toEqual(['kurdish', 'english', 'turkish', 'divehi dhivehi', 'french']);
    expect(plan.inserts[0]?.name).toBe('برهان محمد أمين');
    expect(plan.defaultExternalId).toBeNull();
    expect(plan.inserts.every((i) => /^[a-z_ -]{2,40}$/.test(i.language))).toBe(true);
  });
});
