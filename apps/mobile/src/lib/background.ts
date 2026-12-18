import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { writeCarCatalog } from './car';
import { rescheduleCarbook } from './carbookStore';
import { loadCarNews, refreshCarNews } from './carNews';
import { applyFaith } from './faith';
import { loadSupport } from './support';
import { loadCachedContent } from './content';
import { loadFavorites } from './favorites';
import { refreshInbox } from './inbox';
import { initLicense, licenseStore, sync } from './license';
import { scheduleExpiryReminders } from './notify';
import { loadPrefs } from './prefs';
import { loadCachedCatalog } from './quran';

/**
 * Periodic background work (Android WorkManager, at most about once an hour):
 * licence check, inbox poll (replaces push) and expiry reminders.
 * The task must be defined at module scope, before React renders.
 */
export const SYNC_TASK = 'iqc-background-sync';

if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(SYNC_TASK)) {
  TaskManager.defineTask(SYNC_TASK, async () => {
    try {
      await loadPrefs();
      await initLicense();
      if (licenseStore.get().phase !== 'ready') return BackgroundTask.BackgroundTaskResult.Success;
      await sync({ background: true });
      if (licenseStore.get().phase === 'ready') {
        await refreshInbox({ alert: true });
        await scheduleExpiryReminders(licenseStore.get());
      }
      // the car checks a validity window: renew it (or close it) after every licence check
      await Promise.all([loadCachedContent(), loadFavorites(), loadCachedCatalog(), loadCarNews()]);
      if (licenseStore.get().phase === 'ready') await refreshCarNews();
      await writeCarCatalog();
      // keep the adhan alarms 8 days ahead and move overdue logbook reminders to the next morning
      await loadSupport();
      await applyFaith();
      await rescheduleCarbook();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

export async function registerBackgroundSync(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
    if (!(await TaskManager.isTaskRegisteredAsync(SYNC_TASK))) {
      await BackgroundTask.registerTaskAsync(SYNC_TASK, { minimumInterval: 60 });
    }
  } catch {
    // background work is optional; the app syncs whenever it is opened
  }
}

export async function unregisterBackgroundSync(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (await TaskManager.isTaskRegisteredAsync(SYNC_TASK)) await BackgroundTask.unregisterTaskAsync(SYNC_TASK);
  } catch {
    // ignore
  }
}
