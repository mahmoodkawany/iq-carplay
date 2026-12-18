/**
 * Car logbook ("دفتر السيارة"): oil change by kilometres or months, insurance and annual
 * registration (السنوية) expiry. Everything stays on the phone. Pure logic only — no React
 * Native imports — so it is unit-tested; storage and notifications live in carbookStore.ts.
 *
 * The phone cannot read the car's odometer, so the driver enters it now and then. The pace
 * (km per day) between readings predicts when the next oil change falls due.
 */

/** A calendar day on the phone: 'YYYY-MM-DD'. Expiry dates are days, not instants. */
export type Ymd = string;

export interface OdoReading {
  km: number;
  at: number;
}

export interface OilPlan {
  lastKm: number | null;
  lastAt: number | null;
  everyKm: number;
  everyMonths: number;
}

export interface CarBook {
  v: 1;
  readings: OdoReading[];
  oil: OilPlan;
  insurance: Ymd | null;
  annual: Ymd | null;
}

export const DAY = 86_400_000;
export const OIL_KM_CHOICES = [3000, 5000, 7500, 10000] as const;
export const OIL_MONTH_CHOICES = [3, 6, 12] as const;
export const OIL_SOON_KM = 500;
export const OIL_SOON_DAYS = 14;
export const EXPIRY_SOON_DAYS = 30;
export const EXPIRY_REMIND_DAYS = [30, 7, 1, 0] as const;
export const ODO_NUDGE_DAYS = 30;
export const REMIND_HOUR = 10;
export const MAX_KM = 2_000_000;
const MAX_READINGS = 60;

export const EMPTY_BOOK: CarBook = {
  v: 1,
  readings: [],
  oil: { lastKm: null, lastAt: null, everyKm: 5000, everyMonths: 6 },
  insurance: null,
  annual: null,
};

// ---------------------------------------------------------------- calendar helpers

export function ymdOf(ms: number): Ymd {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function isYmd(s: unknown): s is Ymd {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/** Local midnight of a calendar day. */
export function ymdStart(ymd: Ymd): number {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d).getTime();
}

export function startOfDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Whole calendar days from one day to another (DST-safe). */
export function daysBetween(fromMs: number, toMs: number): number {
  return Math.round((startOfDay(toMs) - startOfDay(fromMs)) / DAY);
}

/** Same day n months later; the 31st becomes the month's last day. */
export function addMonths(ms: number, months: number): number {
  const d = new Date(ms);
  const day = d.getDate();
  const out = new Date(d.getFullYear(), d.getMonth() + months, 1, d.getHours(), d.getMinutes());
  const last = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate();
  out.setDate(Math.min(day, last));
  return out.getTime();
}

/** 10:00 on the day of `ms`. */
export function morningOf(ms: number): number {
  return startOfDay(ms) + REMIND_HOUR * 3_600_000;
}

/** The first 10:00 strictly after `ms`. */
export function nextMorning(ms: number): number {
  const m = morningOf(ms);
  return m > ms ? m : morningOf(ms + DAY);
}

// ---------------------------------------------------------------- input

/** Kilometres typed with Latin, Arabic-Indic or Persian digits, spaces or separators. */
export function parseKm(text: string): number | null {
  const latin = text
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[\s,.'٬،_-]/g, '');
  if (!/^\d{1,7}$/.test(latin)) return null;
  const n = Number(latin);
  return n <= MAX_KM ? n : null;
}

/** Saved data from any older version, or garbage, becomes a valid book. */
export function normalizeBook(raw: unknown): CarBook {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Partial<CarBook>;
  const okKm = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= MAX_KM;
  const okAt = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
  const readings = (Array.isArray(b.readings) ? b.readings : [])
    .filter((r): r is OdoReading => !!r && okKm(r.km) && okAt(r.at))
    .map((r) => ({ km: Math.round(r.km), at: r.at }))
    .sort((a, c) => a.at - c.at)
    .slice(-MAX_READINGS);
  const oil = (b.oil ?? {}) as Partial<OilPlan>;
  return {
    v: 1,
    readings,
    oil: {
      lastKm: okKm(oil.lastKm) ? Math.round(oil.lastKm) : null,
      lastAt: okAt(oil.lastAt) ? oil.lastAt : null,
      everyKm: (OIL_KM_CHOICES as readonly number[]).includes(oil.everyKm as number) ? (oil.everyKm as number) : EMPTY_BOOK.oil.everyKm,
      everyMonths: (OIL_MONTH_CHOICES as readonly number[]).includes(oil.everyMonths as number)
        ? (oil.everyMonths as number)
        : EMPTY_BOOK.oil.everyMonths,
    },
    insurance: isYmd(b.insurance) ? b.insurance : null,
    annual: isYmd(b.annual) ? b.annual : null,
  };
}

// ---------------------------------------------------------------- odometer

export function latestReading(book: CarBook): OdoReading | null {
  return book.readings.length ? book.readings[book.readings.length - 1]! : null;
}

export function currentKm(book: CarBook): number | null {
  const r = latestReading(book);
  const oil = book.oil.lastKm;
  if (r && oil !== null) return Math.max(r.km, oil);
  return r?.km ?? oil;
}

export type ReadingResult = { ok: true; book: CarBook } | { ok: false; reason: 'invalid' | 'lower' };

/**
 * Adds a reading. A value lower than the last one is refused unless `replace` is set, which
 * starts the history again from this reading (the driver fixed an earlier typo).
 */
export function addReading(book: CarBook, km: number, at: number, replace = false): ReadingResult {
  if (!Number.isInteger(km) || km < 0 || km > MAX_KM) return { ok: false, reason: 'invalid' };
  const last = latestReading(book);
  if (last && km < last.km && !replace) return { ok: false, reason: 'lower' };
  let readings = replace && last && km < last.km ? [] : book.readings.filter((r) => daysBetween(r.at, at) !== 0);
  readings = [...readings, { km, at }].slice(-MAX_READINGS);
  const oil = replace && book.oil.lastKm !== null && book.oil.lastKm > km ? { ...book.oil, lastKm: km } : book.oil;
  return { ok: true, book: { ...book, readings, oil } };
}

/** Average km per day over the last year of readings, or null without enough history. */
export function kmPerDay(book: CarBook): number | null {
  const last = latestReading(book);
  if (!last) return null;
  const window = book.readings.filter((r) => last.at - r.at <= 365 * DAY);
  const first = window[0]!;
  const days = (last.at - first.at) / DAY;
  if (days < 5) return null;
  const rate = (last.km - first.km) / days;
  return rate > 0 && rate <= 1500 ? rate : null;
}

// ---------------------------------------------------------------- oil

export type Level = 'unset' | 'ok' | 'soon' | 'due';

export interface OilState {
  level: Level;
  nextKm: number | null;
  /** at the latest known odometer reading */
  remainingKm: number | null;
  /** the months limit */
  byDateAt: number | null;
  /** predicted from the driving pace, when known */
  byKmAt: number | null;
  /** whichever comes first */
  dueAt: number | null;
}

export function oilState(book: CarBook, now: number): OilState {
  const { lastKm, lastAt, everyKm, everyMonths } = book.oil;
  if (lastKm === null || lastAt === null) {
    return { level: 'unset', nextKm: null, remainingKm: null, byDateAt: null, byKmAt: null, dueAt: null };
  }
  const nextKm = lastKm + everyKm;
  const cur = currentKm(book) ?? lastKm;
  const remainingKm = nextKm - cur;
  const byDateAt = addMonths(lastAt, everyMonths);
  const rate = kmPerDay(book);
  const from = latestReading(book)?.at ?? lastAt;
  const byKmAt = rate ? from + Math.max(0, remainingKm / rate) * DAY : null;
  const dueAt = byKmAt === null ? byDateAt : Math.min(byKmAt, byDateAt);
  let level: Level = 'ok';
  if (remainingKm <= 0 || now >= dueAt) level = 'due';
  else if (remainingKm <= OIL_SOON_KM || dueAt - now <= OIL_SOON_DAYS * DAY) level = 'soon';
  return { level, nextKm, remainingKm, byDateAt, byKmAt, dueAt };
}

/** Records an oil change at the given odometer value (also a new reading). */
export function recordOilChange(book: CarBook, km: number, at: number): ReadingResult {
  const withReading = addReading(book, km, at, true);
  if (!withReading.ok) return withReading;
  return { ok: true, book: { ...withReading.book, oil: { ...withReading.book.oil, lastKm: km, lastAt: at } } };
}

// ---------------------------------------------------------------- insurance / annual

export interface ExpiryState {
  level: 'unset' | 'ok' | 'soon' | 'today' | 'expired';
  /** days until the end day; negative once it has passed */
  days: number | null;
}

export function expiryState(ymd: Ymd | null, now: number): ExpiryState {
  if (!ymd) return { level: 'unset', days: null };
  const days = daysBetween(now, ymdStart(ymd));
  if (days < 0) return { level: 'expired', days };
  if (days === 0) return { level: 'today', days };
  if (days <= EXPIRY_SOON_DAYS) return { level: 'soon', days };
  return { level: 'ok', days };
}

// ---------------------------------------------------------------- reminders

export type ReminderKind = 'insurance' | 'annual' | 'oil_soon' | 'oil_due' | 'odometer';

export interface PlannedCarReminder {
  id: string;
  kind: ReminderKind;
  atMs: number;
  /** insurance / annual: days before the end day */
  days?: number;
  /** oil: predicted date of the change */
  dueAt?: number;
}

/**
 * Every reminder still ahead, at 10:00 on its day. Overdue items (oil due, odometer not
 * updated for a month) get one reminder the next morning; the plan is rebuilt whenever the
 * app opens or the book changes, so they repeat at most daily while the app is not used.
 */
export function planCarReminders(book: CarBook, now: number): PlannedCarReminder[] {
  const out: PlannedCarReminder[] = [];
  const soonest = now + 60_000;

  for (const kind of ['insurance', 'annual'] as const) {
    const ymd = book[kind];
    if (!ymd) continue;
    const end = ymdStart(ymd);
    for (const days of EXPIRY_REMIND_DAYS) {
      const atMs = morningOf(end - days * DAY);
      if (atMs > soonest) out.push({ id: `${kind}-${days}`, kind, atMs, days });
    }
  }

  const oil = oilState(book, now);
  if (oil.level !== 'unset' && oil.dueAt !== null) {
    if (oil.level === 'due') {
      out.push({ id: 'oil-due', kind: 'oil_due', atMs: nextMorning(now), dueAt: oil.dueAt });
    } else {
      const soonAt = morningOf(oil.dueAt - 7 * DAY);
      if (soonAt > soonest) out.push({ id: 'oil-soon', kind: 'oil_soon', atMs: soonAt, dueAt: oil.dueAt });
      const dueAtMorning = morningOf(oil.dueAt);
      out.push({ id: 'oil-due', kind: 'oil_due', atMs: dueAtMorning > soonest ? dueAtMorning : nextMorning(now), dueAt: oil.dueAt });
    }
    const last = latestReading(book);
    if (last) {
      out.push({ id: 'odometer', kind: 'odometer', atMs: Math.max(morningOf(last.at + ODO_NUDGE_DAYS * DAY), nextMorning(now)) });
    }
  }

  return out.sort((a, b) => a.atMs - b.atMs);
}
