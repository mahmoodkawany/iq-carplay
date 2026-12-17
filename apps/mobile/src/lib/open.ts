import { router } from 'expo-router';
import { pickName } from '../i18n';
import { contentStore } from './content';
import type { Favorite } from './favorites';
import { licenseStore } from './license';
import { openExternal } from './links';
import { play } from './player';
import { prefsStore } from './prefs';
import { isLocked } from './sections';
import type { RadioStation, Website } from './types';

export function openWebsite(w: Website, locked: boolean): void {
  if (locked || !w.url) {
    router.push('/expired');
    return;
  }
  if (w.open_mode === 'external') openExternal(w.url);
  else router.push(`/web/${w.id}`);
}

export function playRadio(r: RadioStation): void {
  const urls = [r.stream_url, r.backup_url].filter((u): u is string => !!u);
  if (urls.length === 0) {
    router.push('/expired');
    return;
  }
  void play({
    kind: 'radio',
    id: r.id,
    title: pickName(prefsStore.get().locale, r),
    subtitle: r.category,
    artwork: r.logo_url,
    urls,
    live: true,
  });
}

/** Opens a saved favourite with the current content (a favourite never bypasses the lock). */
export function openFavorite(f: Favorite): void {
  const data = contentStore.get().data;
  const view = licenseStore.get();
  switch (f.kind) {
    case 'channel': {
      const c = data?.channels.find((x) => x.id === f.id);
      if (c && !isLocked(c, view)) router.push(`/tv/${f.id}`);
      else router.push('/expired');
      return;
    }
    case 'youtube': {
      const y = data?.youtube.find((x) => x.id === f.id);
      if (y && !isLocked(y, view)) router.push(`/youtube/${f.id}`);
      else router.push('/expired');
      return;
    }
    case 'website': {
      const w = data?.websites.find((x) => x.id === f.id);
      if (w) openWebsite(w, isLocked(w, view));
      return;
    }
    case 'radio': {
      const r = data?.radio.find((x) => x.id === f.id);
      if (r && !isLocked(r, view)) playRadio(r);
      else router.push('/expired');
      return;
    }
    case 'surah':
      if (view.access === 'ok') router.push(`/quran/${f.id}`);
      else router.push('/expired');
  }
}
