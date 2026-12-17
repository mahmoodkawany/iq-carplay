import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { formatDays } from '../i18n';
import { t } from '../i18n/use';
import { prefsStore } from './prefs';
import { planReminders } from './reminders';
import type { LicenseView } from './license';

/**
 * Local notifications only — no Firebase / push provider. Expiry reminders are
 * scheduled on the phone from the server's end date; news is polled from the inbox.
 */
const EXPIRY_CHANNEL = 'iqc-expiry';
const NEWS_CHANNEL = 'iqc-news';
const REMINDER_PREFIX = 'iqc-expiry-';

let channelsReady = false;

async function ensureChannels(): Promise<void> {
  if (channelsReady || Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(EXPIRY_CHANNEL, {
    name: t('reminder.channel_expiry'),
    importance: Notifications.AndroidImportance.HIGH,
    lightColor: '#037cfd',
  });
  await Notifications.setNotificationChannelAsync(NEWS_CHANNEL, {
    name: t('reminder.channel_news'),
    importance: Notifications.AndroidImportance.DEFAULT,
    lightColor: '#037cfd',
  });
  channelsReady = true;
}

export function configureNotifications(): void {
  if (Platform.OS === 'web') return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

export async function notificationsAllowed(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const p = await Notifications.getPermissionsAsync();
  return p.granted;
}

export async function askNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  await ensureChannels();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** Replaces the scheduled expiry reminders with ones for the current end date. */
export async function scheduleExpiryReminders(view: LicenseView): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled.filter((n) => n.identifier.startsWith(REMINDER_PREFIX)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
    );
    const ent = view.entitlement;
    if (!ent || !['active', 'trial'].includes(ent.status) || !ent.ends_at) return;
    if (!(await notificationsAllowed())) return;
    await ensureChannels();
    const serverNow = view.serverNowMs ?? Date.parse(ent.server_time);
    const locale = prefsStore.get().locale;
    for (const r of planReminders(Date.parse(ent.ends_at), serverNow, Date.now())) {
      await Notifications.scheduleNotificationAsync({
        identifier: `${REMINDER_PREFIX}${r.days}`,
        content: {
          title: r.days === 0 ? t('reminder.title_today') : t('reminder.title_days', { days: formatDays(locale, r.days) }),
          body: t('reminder.body'),
          data: { url: '/subscription' },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(r.atMs), channelId: EXPIRY_CHANNEL },
      });
    }
  } catch {
    // reminders are best effort; the subscription screen always shows the end date
  }
}

export async function showNewsNotification(item: { id: string; title: string; body: string }): Promise<void> {
  if (Platform.OS === 'web' || !(await notificationsAllowed())) return;
  await ensureChannels();
  await Notifications.scheduleNotificationAsync({
    identifier: `iqc-news-${item.id}`,
    content: { title: item.title, body: item.body, data: { url: '/notifications' } },
    trigger: Platform.OS === 'android' ? { channelId: NEWS_CHANNEL } : null,
  });
}
