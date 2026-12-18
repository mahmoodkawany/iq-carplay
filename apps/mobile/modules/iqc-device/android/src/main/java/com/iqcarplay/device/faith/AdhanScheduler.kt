package com.iqcarplay.device.faith

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build

/**
 * Adhan alarms (exact where the phone allows it). The phone app sends the next 8 days of
 * prayer times and refreshes them on every start and background sync; after a reboot the
 * stored list is scheduled again.
 */
internal object AdhanScheduler {
  const val ACTION_ADHAN = "com.iqcarplay.device.ADHAN"
  const val EXTRA_AT = "at"
  private const val MAX = 40
  private const val REQUEST_BASE = 7300

  private fun intent(context: Context): Intent = Intent(context, AdhanAlarmReceiver::class.java).setAction(ACTION_ADHAN)

  fun schedule(context: Context, config: FaithConfig?) {
    val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    for (i in 0 until MAX) {
      val old = PendingIntent.getBroadcast(
        context, REQUEST_BASE + i, intent(context), PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
      )
      if (old != null) {
        am.cancel(old)
        old.cancel()
      }
    }
    if (config == null || !config.adhanEnabled || config.adhanUrl == null) return
    val now = System.currentTimeMillis()
    val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
    config.times.filter { it.at > now }.take(MAX).forEachIndexed { i, t ->
      val pi = PendingIntent.getBroadcast(
        context, REQUEST_BASE + i, intent(context).putExtra(EXTRA_AT, t.at),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t.at, pi)
      else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t.at, pi)
    }
  }
}
