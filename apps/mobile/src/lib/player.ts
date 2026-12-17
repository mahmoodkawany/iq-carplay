import { createAudioPlayer, setAudioModeAsync, type AudioPlayer, type AudioStatus } from 'expo-audio';
import { createStore } from './store';

/**
 * One audio player for the whole app (radio and Quran recitation), so audio keeps
 * playing while the driver moves between screens or switches to the maps app.
 */
export interface NowPlaying {
  kind: 'radio' | 'quran';
  id: string;
  title: string;
  subtitle?: string | null;
  artwork?: string | null;
  /** primary first, then backups */
  urls: string[];
  live: boolean;
}

export interface PlayerState {
  item: NowPlaying | null;
  phase: 'idle' | 'loading' | 'playing' | 'paused' | 'error';
  urlIndex: number;
  position: number;
  duration: number;
}

export const playerStore = createStore<PlayerState>({ item: null, phase: 'idle', urlIndex: 0, position: 0, duration: 0 });

let player: AudioPlayer | null = null;
let modeSet = false;
let watchdog: ReturnType<typeof setTimeout> | null = null;

async function ensurePlayer(): Promise<AudioPlayer> {
  if (!modeSet) {
    modeSet = true;
    await setAudioModeAsync({ shouldPlayInBackground: true, playsInSilentMode: true, interruptionMode: 'doNotMix' }).catch(() => undefined);
  }
  if (!player) {
    player = createAudioPlayer(null, { updateInterval: 1000 });
    player.addListener('playbackStatusUpdate', onStatus);
  }
  return player;
}

function onStatus(status: AudioStatus): void {
  const s = playerStore.get();
  if (!s.item) return;
  const failed = /error|fail/i.test(status.playbackState ?? '');
  if (failed) {
    void tryNext();
    return;
  }
  if (status.didJustFinish && !s.item.live) {
    playerStore.set({ ...s, phase: 'paused', position: 0 });
    return;
  }
  const phase: PlayerState['phase'] = status.playing ? 'playing' : status.isBuffering || !status.isLoaded ? (s.phase === 'paused' ? 'paused' : 'loading') : 'paused';
  if (status.playing) clearWatchdog();
  playerStore.set({ ...s, phase, position: status.currentTime ?? 0, duration: status.duration ?? 0 });
}

function clearWatchdog(): void {
  if (watchdog) clearTimeout(watchdog);
  watchdog = null;
}

function armWatchdog(): void {
  clearWatchdog();
  // a stream that has not started after 20 s moves to the backup URL
  watchdog = setTimeout(() => {
    if (playerStore.get().phase === 'loading') void tryNext();
  }, 20_000);
}

async function startUrl(index: number): Promise<void> {
  const s = playerStore.get();
  const item = s.item;
  if (!item) return;
  const url = item.urls[index];
  if (!url) {
    clearWatchdog();
    playerStore.set({ ...s, phase: 'error' });
    return;
  }
  const p = await ensurePlayer();
  playerStore.set({ ...s, phase: 'loading', urlIndex: index, position: 0, duration: 0 });
  p.replace({ uri: url });
  p.play();
  try {
    p.setActiveForLockScreen(true, { title: item.title, artist: item.subtitle ?? 'IQ CarPlay', artworkUrl: item.artwork ?? undefined });
  } catch {
    // lock screen controls are optional
  }
  armWatchdog();
}

async function tryNext(): Promise<void> {
  const s = playerStore.get();
  await startUrl(s.urlIndex + 1);
}

export async function play(item: NowPlaying): Promise<void> {
  const s = playerStore.get();
  if (s.item && s.item.kind === item.kind && s.item.id === item.id && s.phase !== 'error') {
    if (s.phase === 'paused') resume();
    return;
  }
  playerStore.set({ item, phase: 'loading', urlIndex: 0, position: 0, duration: 0 });
  await startUrl(0);
}

export function resume(): void {
  const s = playerStore.get();
  if (!player || !s.item) return;
  if (s.phase === 'error') {
    void startUrl(0);
    return;
  }
  if (s.item.live) {
    // live streams restart at the live edge
    void startUrl(s.urlIndex);
    return;
  }
  player.play();
}

export function pause(): void {
  player?.pause();
  playerStore.set((s) => ({ ...s, phase: s.item ? 'paused' : 'idle' }));
}

export function toggle(): void {
  const s = playerStore.get();
  if (s.phase === 'playing' || s.phase === 'loading') pause();
  else resume();
}

export function seekBy(seconds: number): void {
  const s = playerStore.get();
  if (!player || !s.item || s.item.live) return;
  void player.seekTo(Math.max(0, Math.min((s.duration || 0) - 1, s.position + seconds)));
}

export function stop(): void {
  clearWatchdog();
  if (player) {
    player.pause();
    try {
      player.clearLockScreenControls();
    } catch {
      // ignore
    }
  }
  playerStore.set({ item: null, phase: 'idle', urlIndex: 0, position: 0, duration: 0 });
}
