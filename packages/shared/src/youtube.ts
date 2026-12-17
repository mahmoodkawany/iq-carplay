/**
 * YouTube links without the YouTube Data API.
 *
 * The admin pastes a link; we derive the kind and id. The app opens the
 * official mobile page in a WebView (no stream extraction, no downloads).
 */

export type YouTubeKind = 'video' | 'channel' | 'playlist';

export interface YouTubeRef {
  kind: YouTubeKind;
  /** video id, playlist id, channel id (UC…) or handle (@name) */
  id: string;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^[A-Za-z0-9_-]{2,64}$/;
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const HANDLE = /^@[A-Za-z0-9._-]{3,30}$/;
const LEGACY_NAME = /^[A-Za-z0-9._-]{2,60}$/;
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be']);

export function parseYouTubeUrl(input: string): YouTubeRef | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !HOSTS.has(url.hostname.toLowerCase())) return null;
  const parts = url.pathname.split('/').filter(Boolean);

  if (url.hostname.endsWith('youtu.be')) {
    return parts[0] && VIDEO_ID.test(parts[0]) ? { kind: 'video', id: parts[0] } : null;
  }

  const v = url.searchParams.get('v');
  if ((parts[0] === 'watch' || parts.length === 0) && v && VIDEO_ID.test(v)) return { kind: 'video', id: v };
  if (['shorts', 'live', 'embed', 'v'].includes(parts[0] ?? '') && parts[1] && VIDEO_ID.test(parts[1])) {
    return { kind: 'video', id: parts[1] };
  }

  const list = url.searchParams.get('list');
  if (parts[0] === 'playlist' && list && PLAYLIST_ID.test(list)) return { kind: 'playlist', id: list };

  if (parts[0]?.startsWith('@')) {
    const handle = decodeURIComponent(parts[0]);
    return HANDLE.test(handle) ? { kind: 'channel', id: handle } : null;
  }
  if (parts[0] === 'channel' && parts[1] && CHANNEL_ID.test(parts[1])) return { kind: 'channel', id: parts[1] };
  if ((parts[0] === 'c' || parts[0] === 'user') && parts[1] && LEGACY_NAME.test(parts[1])) return { kind: 'channel', id: parts[1] };

  return null;
}

/** Thumbnail for a video, served by YouTube's image CDN (no API key). */
export function youtubeThumbnail(ref: YouTubeRef): string | null {
  return ref.kind === 'video' ? `https://i.ytimg.com/vi/${ref.id}/hqdefault.jpg` : null;
}

/** Page the app loads in its WebView (official mobile site). */
export function youtubeWebUrl(ref: YouTubeRef): string {
  switch (ref.kind) {
    case 'video':
      return `https://m.youtube.com/watch?v=${encodeURIComponent(ref.id)}`;
    case 'playlist':
      return `https://m.youtube.com/playlist?list=${encodeURIComponent(ref.id)}`;
    case 'channel':
      if (ref.id.startsWith('@')) return `https://m.youtube.com/${encodeURIComponent(ref.id).replace('%40', '@')}`;
      if (CHANNEL_ID.test(ref.id)) return `https://m.youtube.com/channel/${ref.id}`;
      return `https://m.youtube.com/c/${encodeURIComponent(ref.id)}`;
  }
}

/** Hosts the WebView may navigate to; anything else opens outside the app. */
export const YOUTUBE_WEBVIEW_HOSTS = ['m.youtube.com', 'www.youtube.com', 'youtube.com', 'accounts.google.com', 'consent.youtube.com'];

/** geo: link for the phone's maps app (no Google Maps API). */
export function mapsLink(lat: number, lng: number, label?: string | null): string {
  const q = `${lat},${lng}${label ? `(${label})` : ''}`;
  return `geo:${lat},${lng}?q=${encodeURIComponent(q)}`;
}
