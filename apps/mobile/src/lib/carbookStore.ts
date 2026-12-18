import { EMPTY_BOOK, normalizeBook, planCarReminders, type CarBook } from './carbook';
import { cacheGet, cacheSet } from './kv';
import { scheduleCarbookReminders } from './notify';
import { createStore } from './store';

/** The car logbook stays on the phone only; nothing is sent to the server. */
export const carbookStore = createStore<CarBook>(EMPTY_BOOK);
const KEY = 'iqc.carbook.v1';
let loaded = false;

export async function loadCarbook(): Promise<void> {
  carbookStore.set(normalizeBook(await cacheGet<unknown>(KEY)));
  loaded = true;
}

/** Saves a change and rebuilds the reminders. */
export function saveCarbook(next: CarBook): void {
  carbookStore.set(next);
  void cacheSet(KEY, next);
  void rescheduleCarbook();
}

/** Reminders are rebuilt on every app start: overdue ones move to the next morning. */
export async function rescheduleCarbook(): Promise<void> {
  if (!loaded) await loadCarbook();
  await scheduleCarbookReminders(planCarReminders(carbookStore.get(), Date.now()));
}
