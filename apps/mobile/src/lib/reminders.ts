/** Expiry reminders 7 / 3 / 1 days before the end and on the end itself — pure, unit-tested. */
export const REMINDER_DAYS = [7, 3, 1, 0] as const;

export interface PlannedReminder {
  days: number;
  /** device wall-clock time to fire */
  atMs: number;
}

/**
 * @param endsAtServerMs subscription end (server clock)
 * @param serverNowMs    current server time estimate
 * @param deviceNowMs    current device wall clock
 */
export function planReminders(endsAtServerMs: number | null, serverNowMs: number, deviceNowMs: number): PlannedReminder[] {
  if (endsAtServerMs === null || !Number.isFinite(endsAtServerMs)) return [];
  const offset = deviceNowMs - serverNowMs;
  const out: PlannedReminder[] = [];
  for (const days of REMINDER_DAYS) {
    const atServer = endsAtServerMs - days * 86_400_000;
    const atMs = atServer + offset;
    if (atMs > deviceNowMs + 60_000) out.push({ days, atMs });
  }
  return out;
}
