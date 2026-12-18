package com.iqcarplay.device.faith

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import com.iqcarplay.device.R

/**
 * Plays the adhan at prayer time (or a recording the user wants to hear from the settings)
 * as a short foreground media playback. It takes transient audio focus, so whatever was
 * playing — in the car too, through Android Auto — pauses and resumes afterwards.
 * The notification has a stop button.
 */
class FaithAudioService : Service() {
  private var player: MediaPlayer? = null
  private var focus: AudioFocusRequest? = null
  private val main = Handler(Looper.getMainLooper())
  private val timeout = Runnable { finish() }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      finish()
      return START_NOT_STICKY
    }
    val config = FaithStore.load(this)
    val kind = intent?.getStringExtra(EXTRA_KIND) ?: KIND_ADHAN
    val prayer = intent?.getStringExtra(EXTRA_PRAYER) ?: ""
    val title = intent?.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() }
      ?: (if (kind == KIND_DUA) config?.duaTitle else config?.adhanLabel) ?: ""
    val body = intent?.getStringExtra(EXTRA_BODY) ?: ""
    startAsForeground(title, body, config)
    val url = if (kind == KIND_DUA) config?.duaUrl else config?.adhanUrlFor(prayer)
    val uri = AudioCache.playable(this, url)
    if (uri == null) {
      finish()
      return START_NOT_STICKY
    }
    play(uri)
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    releasePlayer()
    super.onDestroy()
  }

  private fun startAsForeground(title: String, body: String, config: FaithConfig?) {
    val nm = getSystemService(NotificationManager::class.java)
    val channel = NotificationChannel(CHANNEL, config?.channelName ?: "Adhan", NotificationManager.IMPORTANCE_DEFAULT).apply {
      setSound(null, null)
      enableVibration(false)
    }
    nm.createNotificationChannel(channel)
    val stop = PendingIntent.getService(
      this, 1, Intent(this, FaithAudioService::class.java).setAction(ACTION_STOP),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val builder = Notification.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.iqc_car_dua)
      .setContentTitle(title)
      .setContentText(body)
      .setOngoing(true)
      .setShowWhen(true)
      .addAction(
        Notification.Action.Builder(Icon.createWithResource(this, android.R.drawable.ic_media_pause), config?.stopLabel ?: "Stop", stop).build(),
      )
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      builder.setContentIntent(PendingIntent.getActivity(this, 2, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
    val notification = builder.build()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun play(uri: Uri) {
    releasePlayer()
    val attrs = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
      .build()
    val am = getSystemService(AudioManager::class.java)
    val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
      .setAudioAttributes(attrs)
      .setOnAudioFocusChangeListener { change ->
        // a phone call or another app took the sound: stop rather than talk over it
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) finish()
      }
      .build()
    focus = request
    if (am.requestAudioFocus(request) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
      finish()
      return
    }
    val mp = MediaPlayer()
    player = mp
    try {
      mp.setAudioAttributes(attrs)
      mp.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK)
      mp.setOnPreparedListener { it.start() }
      mp.setOnCompletionListener { finish() }
      mp.setOnErrorListener { _, _, _ ->
        finish()
        true
      }
      mp.setDataSource(this, uri)
      mp.prepareAsync()
    } catch (e: Exception) {
      finish()
      return
    }
    main.postDelayed(timeout, MAX_PLAY_MS)
  }

  private fun releasePlayer() {
    main.removeCallbacks(timeout)
    player?.let {
      try {
        it.stop()
      } catch (e: Exception) {
        // not started yet
      }
      it.release()
    }
    player = null
    focus?.let { getSystemService(AudioManager::class.java).abandonAudioFocusRequest(it) }
    focus = null
  }

  private fun finish() {
    releasePlayer()
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  companion object {
    const val KIND_ADHAN = "adhan"
    const val KIND_DUA = "dua"
    private const val ACTION_STOP = "com.iqcarplay.device.FAITH_STOP"
    private const val EXTRA_KIND = "kind"
    private const val EXTRA_PRAYER = "prayer"
    private const val EXTRA_TITLE = "title"
    private const val EXTRA_BODY = "body"
    private const val CHANNEL = "iqc-faith"
    private const val NOTIFICATION_ID = 7301
    private const val MAX_PLAY_MS = 8 * 60_000L

    fun start(context: Context, kind: String, prayer: String, title: String?, body: String?) {
      val intent = Intent(context, FaithAudioService::class.java)
        .putExtra(EXTRA_KIND, kind)
        .putExtra(EXTRA_PRAYER, prayer)
        .putExtra(EXTRA_TITLE, title)
        .putExtra(EXTRA_BODY, body)
      try {
        context.startForegroundService(intent)
      } catch (e: Exception) {
        // Android refused a background start (e.g. the alarm fired inexactly): show the time at least
        notifyOnly(context, title ?: "", body ?: "")
      }
    }

    fun stop(context: Context) {
      try {
        context.startService(Intent(context, FaithAudioService::class.java).setAction(ACTION_STOP))
      } catch (e: Exception) {
        // not running
      }
    }

    private fun notifyOnly(context: Context, title: String, body: String) {
      val nm = context.getSystemService(NotificationManager::class.java)
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL, FaithStore.load(context)?.channelName ?: "Adhan", NotificationManager.IMPORTANCE_DEFAULT),
      )
      val n = Notification.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.iqc_car_dua)
        .setContentTitle(title)
        .setContentText(body)
        .setAutoCancel(true)
        .build()
      try {
        nm.notify(NOTIFICATION_ID + 1, n)
      } catch (e: SecurityException) {
        // notifications not allowed
      }
    }
  }
}
