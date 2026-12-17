import { describe, expect, it } from 'vitest';
import {
  buildSupportMessage,
  clockStateAfterSync,
  evaluateOfflineLicense,
  normalizePhone,
  whatsappLink,
  withWallClockSeen,
  type OfflineLicenseClaims,
} from '../src';

const H = 3_600_000;
const DEVICE = 'd'.repeat(64);

function claims(over: Partial<OfflineLicenseClaims> = {}): OfflineLicenseClaims {
  const srv = Date.parse('2026-12-01T00:00:00Z') / 1000;
  return {
    iss: 'iq-carplay', aud: 'iqc-offline', typ: 'iqc_offline', sub: 'IQ-1', sid: 's', dih: DEVICE,
    st: 'active', acc: true, ends: srv + 30 * 24 * 3600, srv, feat: [], iat: srv, exp: srv + 72 * 3600,
    ...over,
  };
}

describe('offline licence & phone clock tampering', () => {
  const serverNow = Date.parse('2026-12-01T00:00:00Z');
  // phone clock was 3 hours wrong at sync time — irrelevant, only deltas are used
  const state = clockStateAfterSync(new Date(serverNow).toISOString(), serverNow - 3 * H, 1_000_000);

  it('works offline within the offline window (monotonic clock)', () => {
    const r = evaluateOfflineLicense({ claims: claims(), state, deviceIdHash: DEVICE,
      nowWallClockMs: serverNow - 3 * H + 10 * H, nowElapsedRealtimeMs: 1_000_000 + 10 * H });
    expect(r).toMatchObject({ allowed: true, decision: 'ok' });
    expect(r.estimatedServerNowMs).toBe(serverNow + 10 * H);
  });

  it('moving the phone date BACK does not extend anything', () => {
    // 80h passed (beyond the 72h window) but user set the date back by a week
    const r = evaluateOfflineLicense({ claims: claims(), state, deviceIdHash: DEVICE,
      nowWallClockMs: serverNow - 7 * 24 * H, nowElapsedRealtimeMs: 1_000_000 + 80 * H });
    expect(r.allowed).toBe(false);
    expect(['offline_window_over', 'clock_tampered']).toContain(r.decision);
  });

  it('after a reboot, a wall clock that went backwards is treated as tampering', () => {
    const r = evaluateOfflineLicense({ claims: claims(), state, deviceIdHash: DEVICE,
      nowWallClockMs: serverNow - 3 * H - 2 * H, nowElapsedRealtimeMs: 5_000 });
    expect(r.decision).toBe('clock_tampered');
  });

  it('after a reboot, forward wall time is accepted and still bounded by the window', () => {
    const ok = evaluateOfflineLicense({ claims: claims(), state, deviceIdHash: DEVICE,
      nowWallClockMs: serverNow - 3 * H + 5 * H, nowElapsedRealtimeMs: 5_000 });
    expect(ok.allowed).toBe(true);
    const over = evaluateOfflineLicense({ claims: claims(), state, deviceIdHash: DEVICE,
      nowWallClockMs: serverNow - 3 * H + 73 * H, nowElapsedRealtimeMs: 5_000 });
    expect(over.decision).toBe('offline_window_over');
  });

  it('stops at the end of the subscription even inside the offline window', () => {
    const c = claims({ ends: serverNow / 1000 + 2 * 3600 });
    const r = evaluateOfflineLicense({ claims: c, state, deviceIdHash: DEVICE,
      nowWallClockMs: serverNow, nowElapsedRealtimeMs: 1_000_000 + 3 * H });
    expect(r.decision).toBe('expired');
  });

  it('a licence copied to another phone is rejected', () => {
    const r = evaluateOfflineLicense({ claims: claims(), state, deviceIdHash: 'e'.repeat(64),
      nowWallClockMs: serverNow, nowElapsedRealtimeMs: 1_000_001 });
    expect(r.decision).toBe('wrong_device');
  });

  it('a changed boot count counts as a reboot even when uptime grew past the recorded value', () => {
    const booted = clockStateAfterSync(new Date(serverNow).toISOString(), serverNow, 10 * H, undefined, 7);
    expect(booted.lastBootCount).toBe(7);
    // rebooted, then 80h of real time passed with 20h of uptime: elapsed alone would say only 10h
    const r = evaluateOfflineLicense({ claims: claims(), state: booted, deviceIdHash: DEVICE,
      nowWallClockMs: serverNow + 80 * H, nowElapsedRealtimeMs: 20 * H, nowBootCount: 8 });
    expect(r.decision).toBe('offline_window_over');
    expect(r.estimatedServerNowMs).toBe(serverNow + 80 * H);
    // same boot: the monotonic clock stays authoritative
    const same = evaluateOfflineLicense({ claims: claims(), state: booted, deviceIdHash: DEVICE,
      nowWallClockMs: serverNow + 80 * H, nowElapsedRealtimeMs: 20 * H, nowBootCount: 7 });
    expect(same).toMatchObject({ allowed: true, estimatedServerNowMs: serverNow + 10 * H });
  });

  it('remembers the highest wall clock seen', () => {
    expect(withWallClockSeen(state, state.maxWallClockSeenMs + 5).maxWallClockSeenMs).toBe(state.maxWallClockSeenMs + 5);
    expect(withWallClockSeen(state, 1)).toBe(state);
  });

  it('no access when the server said no access', () => {
    const r = evaluateOfflineLicense({ claims: claims({ acc: false, st: 'expired' }), state, deviceIdHash: DEVICE,
      nowWallClockMs: serverNow, nowElapsedRealtimeMs: 1_000_001 });
    expect(r.decision).toBe('no_access');
  });
});

describe('contact helpers', () => {
  it('normalises Iraqi phone numbers, including Arabic-Indic digits', () => {
    expect(normalizePhone('0770 123 4567')).toBe('+9647701234567');
    expect(normalizePhone('00964 750-123-4567')).toBe('+9647501234567');
    expect(normalizePhone('9647801234567')).toBe('+9647801234567');
    expect(normalizePhone('٠٧٧٠١٢٣٤٥٦٧')).toBe('+9647701234567');
    expect(normalizePhone('12')).toBeNull();
  });

  it('builds the WhatsApp message without any activation code placeholder', () => {
    const t = 'تجديد\nرقم المشترك: {subscriber_ref}\nمعرّف الترخيص: {license_id}\n{code}';
    const msg = buildSupportMessage(t, { license_id: 'IQ-ABCDEF12', subscriber_ref: 10042 });
    expect(msg).toContain('IQ-ABCDEF12');
    expect(msg).toContain('10042');
    expect(msg).toContain('{code}'); // unknown placeholders are never filled
    expect(whatsappLink('+964 750 000 0000', 'سلام')).toBe('https://wa.me/9647500000000?text=%D8%B3%D9%84%D8%A7%D9%85');
  });
});

describe('YouTube links without the Data API', () => {
  it('derives kind and id from the common link shapes', async () => {
    const { parseYouTubeUrl } = await import('../src/youtube');
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10')).toEqual({ kind: 'video', id: 'dQw4w9WgXcQ' });
    expect(parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ?si=abc')).toEqual({ kind: 'video', id: 'dQw4w9WgXcQ' });
    expect(parseYouTubeUrl('https://m.youtube.com/shorts/dQw4w9WgXcQ')).toEqual({ kind: 'video', id: 'dQw4w9WgXcQ' });
    expect(parseYouTubeUrl('https://www.youtube.com/live/dQw4w9WgXcQ')).toEqual({ kind: 'video', id: 'dQw4w9WgXcQ' });
    expect(parseYouTubeUrl('https://www.youtube.com/playlist?list=PL590L5WQmH8fJ54F369BLDSqIwcs-TCfs')).toEqual({ kind: 'playlist', id: 'PL590L5WQmH8fJ54F369BLDSqIwcs-TCfs' });
    expect(parseYouTubeUrl('https://www.youtube.com/@RudawTV')).toEqual({ kind: 'channel', id: '@RudawTV' });
    expect(parseYouTubeUrl('https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw')).toEqual({ kind: 'channel', id: 'UC_x5XG1OV2P6uZZ5FSM9Ttw' });
  });

  it('rejects other hosts, http and malformed ids', async () => {
    const { parseYouTubeUrl } = await import('../src/youtube');
    for (const bad of ['http://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://evil.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com.evil.com/@x',
      'https://www.youtube.com/watch?v=short', 'javascript:alert(1)', 'not a url']) {
      expect(parseYouTubeUrl(bad)).toBeNull();
    }
  });

  it('builds the WebView page and thumbnail', async () => {
    const { youtubeWebUrl, youtubeThumbnail, mapsLink } = await import('../src/youtube');
    expect(youtubeWebUrl({ kind: 'video', id: 'dQw4w9WgXcQ' })).toBe('https://m.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(youtubeWebUrl({ kind: 'channel', id: '@RudawTV' })).toBe('https://m.youtube.com/@RudawTV');
    expect(youtubeThumbnail({ kind: 'video', id: 'dQw4w9WgXcQ' })).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    expect(mapsLink(35.46, 44.39, 'Kirkuk')).toBe('geo:35.46,44.39?q=35.46%2C44.39(Kirkuk)');
  });
});
