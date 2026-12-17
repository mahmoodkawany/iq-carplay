import type { OfflineLicenseClaims } from './types';

/**
 * Offline licence evaluation (runs on the device, pure function — testable).
 *
 * The phone's wall clock is NOT trusted. Elapsed time since the last online
 * check is measured with the monotonic clock (Android SystemClock.elapsedRealtime),
 * which the user cannot change. After a reboot the monotonic clock restarts;
 * then the wall clock is used only forward from the last recorded values, and
 * any backwards jump forces an online check.
 *
 * The JWS signature must be verified (Ed25519, server public key) BEFORE the
 * claims are passed here.
 */

export interface OfflineClockState {
  /** Server time (ms) returned by the last successful online check. */
  lastServerTimeMs: number;
  /** elapsedRealtime (ms) recorded at that moment. */
  lastElapsedRealtimeMs: number;
  /** Device wall clock (ms) recorded at that moment. */
  lastWallClockMs: number;
  /** Highest wall clock value ever observed by the app (ms). */
  maxWallClockSeenMs: number;
  /**
   * Android Settings.Global.BOOT_COUNT at that moment (optional). A different
   * boot count means a reboot even when elapsedRealtime has already grown past
   * the recorded value (long uptime after a quick reboot would otherwise
   * under-count the time that passed).
   */
  lastBootCount?: number;
}

export type OfflineDecision =
  | 'ok'
  | 'wrong_device'
  | 'no_access'
  | 'expired'
  | 'offline_window_over'
  | 'clock_tampered';

export interface OfflineEvaluation {
  allowed: boolean;
  decision: OfflineDecision;
  /** Best estimate of the server's current time, ms. */
  estimatedServerNowMs: number;
}

/** Tolerance for small wall-clock corrections (NTP, timezone changes do not affect epoch). */
export const WALL_CLOCK_TOLERANCE_MS = 5 * 60 * 1000;

export function evaluateOfflineLicense(params: {
  claims: OfflineLicenseClaims;
  state: OfflineClockState;
  deviceIdHash: string;
  nowWallClockMs: number;
  nowElapsedRealtimeMs: number;
  /** Current BOOT_COUNT, or undefined/negative when unknown. */
  nowBootCount?: number;
}): OfflineEvaluation {
  const { claims, state, deviceIdHash, nowWallClockMs, nowElapsedRealtimeMs, nowBootCount } = params;

  const knownBoot = (n: number | undefined): n is number => typeof n === 'number' && n >= 0;
  const rebootedByCount = knownBoot(nowBootCount) && knownBoot(state.lastBootCount) && nowBootCount !== state.lastBootCount;

  let estimatedServerNowMs: number;
  if (!rebootedByCount && nowElapsedRealtimeMs >= state.lastElapsedRealtimeMs) {
    // No reboot since the last sync: monotonic delta is authoritative.
    estimatedServerNowMs = state.lastServerTimeMs + (nowElapsedRealtimeMs - state.lastElapsedRealtimeMs);
  } else {
    // Rebooted: only accept a wall clock that did not move backwards.
    if (
      nowWallClockMs + WALL_CLOCK_TOLERANCE_MS < state.lastWallClockMs ||
      nowWallClockMs + WALL_CLOCK_TOLERANCE_MS < state.maxWallClockSeenMs
    ) {
      return { allowed: false, decision: 'clock_tampered', estimatedServerNowMs: state.lastServerTimeMs };
    }
    estimatedServerNowMs = state.lastServerTimeMs + Math.max(0, nowWallClockMs - state.lastWallClockMs);
  }

  // A wall clock far behind what we have seen before is tampering even without a reboot.
  if (nowWallClockMs + WALL_CLOCK_TOLERANCE_MS < state.maxWallClockSeenMs) {
    return { allowed: false, decision: 'clock_tampered', estimatedServerNowMs };
  }

  if (claims.dih !== deviceIdHash) return { allowed: false, decision: 'wrong_device', estimatedServerNowMs };
  if (!claims.acc) return { allowed: false, decision: 'no_access', estimatedServerNowMs };
  if (claims.ends !== null && estimatedServerNowMs >= claims.ends * 1000) {
    return { allowed: false, decision: 'expired', estimatedServerNowMs };
  }
  if (estimatedServerNowMs >= claims.exp * 1000) {
    return { allowed: false, decision: 'offline_window_over', estimatedServerNowMs };
  }
  return { allowed: true, decision: 'ok', estimatedServerNowMs };
}

/** Update the clock state after a successful online check. */
export function clockStateAfterSync(
  serverTimeIso: string,
  nowWallClockMs: number,
  nowElapsedRealtimeMs: number,
  previous?: OfflineClockState,
  nowBootCount?: number,
): OfflineClockState {
  return {
    lastServerTimeMs: Date.parse(serverTimeIso),
    lastElapsedRealtimeMs: nowElapsedRealtimeMs,
    lastWallClockMs: nowWallClockMs,
    maxWallClockSeenMs: Math.max(previous?.maxWallClockSeenMs ?? 0, nowWallClockMs),
    ...(typeof nowBootCount === 'number' && nowBootCount >= 0 ? { lastBootCount: nowBootCount } : {}),
  };
}

/** Records the highest wall clock seen (call on every evaluation, persist the result). */
export function withWallClockSeen(state: OfflineClockState, nowWallClockMs: number): OfflineClockState {
  return nowWallClockMs > state.maxWallClockSeenMs ? { ...state, maxWallClockSeenMs: nowWallClockMs } : state;
}
