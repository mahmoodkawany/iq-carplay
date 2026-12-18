import { prefetchCarAudio } from './car';
import { loadCarNews, refreshCarNews } from './carNews';
import { loadCarbook, rescheduleCarbook } from './carbookStore';
import { loadCachedContent, refreshContent } from './content';
import { loadFavorites } from './favorites';
import { loadInbox, refreshInbox } from './inbox';
import { initLicense, licenseStore, reevaluate, sync } from './license';
import { configureNotifications, scheduleExpiryReminders } from './notify';
import { loadPrefs } from './prefs';
import { loadSupport } from './support';

/** First load: everything local, no network wait (the app must open offline). */
export async function bootLocal(): Promise<void> {
  await loadPrefs();
  configureNotifications();
  await initLicense();
  await Promise.all([loadCachedContent(), loadInbox(), loadFavorites(), loadCarbook(), loadCarNews()]);
  void rescheduleCarbook();
}

let lastOnline = 0;

/** Online refresh after start and whenever the app comes back to the foreground. */
export async function refreshOnline(force = false): Promise<void> {
  reevaluate();
  if (!force && Date.now() - lastOnline < 30_000) return;
  lastOnline = Date.now();
  void loadSupport();
  if (licenseStore.get().phase !== 'ready') return;
  await sync({ force });
  if (licenseStore.get().phase !== 'ready') return;
  await Promise.all([refreshContent({ maxAgeMs: force ? 0 : 5 * 60_000 }), refreshInbox({ alert: false })]);
  await scheduleExpiryReminders(licenseStore.get());
  // Android Auto: keep the car catalogue (radio, Quran audio, TV audio) ready for use without the app open
  void prefetchCarAudio();
  void refreshCarNews(force);
}
