import { describe, expect, it } from 'vitest';
import {
  addMonths,
  addReading,
  currentKm,
  DAY,
  EMPTY_BOOK,
  expiryState,
  kmPerDay,
  normalizeBook,
  oilState,
  parseKm,
  planCarReminders,
  recordOilChange,
  ymdOf,
  type CarBook,
} from '../src/lib/carbook';

const T0 = new Date(2026, 11, 1, 9, 0).getTime(); // 1 Dec 2026 09:00 local

function book(over: Partial<CarBook> = {}): CarBook {
  return { ...EMPTY_BOOK, ...over, oil: { ...EMPTY_BOOK.oil, ...(over.oil ?? {}) } };
}

describe('car logbook', () => {
  it('reads kilometres in Latin, Arabic-Indic and Persian digits', () => {
    expect(parseKm('45,000')).toBe(45000);
    expect(parseKm('٤٥٠٠٠')).toBe(45000);
    expect(parseKm('۴۵ ۰۰۰')).toBe(45000);
    expect(parseKm('12.500')).toBe(12500);
    expect(parseKm('')).toBeNull();
    expect(parseKm('abc')).toBeNull();
    expect(parseKm('99999999')).toBeNull();
  });

  it('refuses a lower reading unless the driver replaces the history', () => {
    let b = (addReading(book(), 40000, T0) as { book: CarBook }).book;
    expect(addReading(b, 39000, T0 + 2 * DAY)).toEqual({ ok: false, reason: 'lower' });
    const fixed = addReading(b, 39000, T0 + 2 * DAY, true);
    expect(fixed.ok && fixed.book.readings).toEqual([{ km: 39000, at: T0 + 2 * DAY }]);
    b = (addReading(b, 40100, T0 + 3600_000) as { book: CarBook }).book; // same day: replaces that day's reading
    expect(b.readings).toHaveLength(1);
    expect(currentKm(b)).toBe(40100);
  });

  it('predicts the oil change from the driving pace, or the months limit, whichever is first', () => {
    let b = (recordOilChange(book(), 40000, T0) as { book: CarBook }).book;
    b = (addReading(b, 41000, T0 + 10 * DAY) as { book: CarBook }).book; // 100 km/day
    expect(kmPerDay(b)).toBeCloseTo(100);
    const s = oilState(b, T0 + 10 * DAY);
    expect(s.nextKm).toBe(45000);
    expect(s.remainingKm).toBe(4000);
    expect(ymdOf(s.byKmAt!)).toBe(ymdOf(T0 + 50 * DAY)); // 4000 km at 100 km/day after day 10
    expect(s.dueAt).toBe(s.byKmAt);
    expect(s.level).toBe('ok');

    // a slow driver hits the 6-month limit first
    let slow = (recordOilChange(book(), 40000, T0) as { book: CarBook }).book;
    slow = (addReading(slow, 40100, T0 + 10 * DAY) as { book: CarBook }).book; // 10 km/day
    expect(oilState(slow, T0 + 10 * DAY).dueAt).toBe(addMonths(T0, 6));
  });

  it('marks oil soon within 500 km and due once passed', () => {
    let b = (recordOilChange(book(), 40000, T0) as { book: CarBook }).book;
    b = (addReading(b, 44600, T0 + 40 * DAY) as { book: CarBook }).book;
    expect(oilState(b, T0 + 40 * DAY).level).toBe('soon');
    b = (addReading(b, 45100, T0 + 45 * DAY) as { book: CarBook }).book;
    expect(oilState(b, T0 + 45 * DAY).level).toBe('due');
    expect(oilState(book(), T0).level).toBe('unset');
  });

  it('counts insurance / annual days on the calendar', () => {
    expect(expiryState('2027-01-15', T0)).toEqual({ level: 'ok', days: 45 });
    expect(expiryState('2026-12-31', T0)).toEqual({ level: 'soon', days: 30 });
    expect(expiryState('2026-12-08', T0)).toEqual({ level: 'soon', days: 7 });
    expect(expiryState('2026-12-01', T0)).toEqual({ level: 'today', days: 0 });
    expect(expiryState('2026-11-30', T0)).toEqual({ level: 'expired', days: -1 });
    expect(expiryState(null, T0)).toEqual({ level: 'unset', days: null });
  });

  it('plans reminders at 10:00: 30/7/1/0 days before each end, and the oil change', () => {
    let b = book({ insurance: '2027-01-15', annual: '2026-12-05' });
    b = (recordOilChange(b, 40000, T0 - 20 * DAY) as { book: CarBook }).book;
    b = (addReading(b, 42000, T0) as { book: CarBook }).book; // 100 km/day → due in 30 days
    const plan = planCarReminders(b, T0);
    const ids = plan.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(['insurance-30', 'insurance-7', 'insurance-1', 'insurance-0', 'annual-1', 'annual-0', 'oil-soon', 'oil-due', 'odometer']));
    expect(ids).not.toContain('annual-7'); // already passed
    for (const r of plan) {
      expect(new Date(r.atMs).getHours()).toBe(10);
      expect(r.atMs).toBeGreaterThan(T0);
    }
    const ins0 = plan.find((r) => r.id === 'insurance-0')!;
    expect(ymdOf(ins0.atMs)).toBe('2027-01-15');
    expect(plan).toEqual([...plan].sort((a, c) => a.atMs - c.atMs));
  });

  it('an overdue oil change is reminded the next morning, not in the past', () => {
    const b = (recordOilChange(book(), 40000, T0 - 300 * DAY) as { book: CarBook }).book;
    const due = planCarReminders(b, T0).find((r) => r.id === 'oil-due')!;
    expect(due.atMs).toBe(new Date(2026, 11, 1, 10, 0).getTime());
  });

  it('turns saved junk into a valid book', () => {
    const b = normalizeBook({ readings: [{ km: -5, at: 1 }, { km: 100, at: T0 }, 'x'], oil: { everyKm: 1234 }, insurance: '2026-02-30', annual: '2027-03-01' });
    expect(b.readings).toEqual([{ km: 100, at: T0 }]);
    expect(b.oil.everyKm).toBe(5000);
    expect(b.insurance).toBeNull();
    expect(b.annual).toBe('2027-03-01');
    expect(normalizeBook(null)).toEqual(EMPTY_BOOK);
  });
});
