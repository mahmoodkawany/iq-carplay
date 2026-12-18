package com.iqcarplay.device.faith

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import kotlin.math.abs

/** Fires at a prayer time (only our own alarms reach it: not exported). */
class AdhanAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != AdhanScheduler.ACTION_ADHAN) return
    val config = FaithStore.load(context) ?: return
    if (!config.adhanEnabled) return
    val now = System.currentTimeMillis()
    val at = intent.getLongExtra(AdhanScheduler.EXTRA_AT, 0L)
    // the phone was off or asleep far past the time: no late adhan
    if (at > 0L && now - at > 10 * 60_000L) return
    val time = config.times.firstOrNull { it.at == at } ?: config.times.minByOrNull { abs(it.at - now) } ?: return
    FaithAudioService.start(context, FaithAudioService.KIND_ADHAN, time.prayer, time.title, time.body)
  }
}

/** After a reboot, an app update or a clock change the alarms are scheduled again. */
class FaithBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED,
      Intent.ACTION_MY_PACKAGE_REPLACED,
      Intent.ACTION_TIME_CHANGED,
      Intent.ACTION_TIMEZONE_CHANGED -> AdhanScheduler.schedule(context, FaithStore.load(context))
    }
  }
}
