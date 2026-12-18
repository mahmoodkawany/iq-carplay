package com.iqcarplay.device

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.app.ApplicationExitInfo
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Process
import android.provider.MediaStore
import android.util.Log
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import kotlin.system.exitProcess

/**
 * Keeps the last crash (Java/Kotlin exception, fatal JavaScript error, or — read on the next
 * start from Android's exit history — a native crash or ANR) and makes it visible instead of
 * the app closing silently:
 *  - after the first screen exists: [CrashActivity] (separate process) with Share/Copy/Reopen;
 *  - during start-up (nothing of ours can draw yet): the report is saved as a text file in
 *    Downloads/IQ CarPlay and opened in the phone's text viewer.
 * Stored only on the phone; nothing is sent anywhere — the user decides whether to share it.
 */
object CrashLog {
  private const val TAG = "IQC_CRASH"
  private const val PREFS = "iqc_crash_log"
  private const val KEY_TEXT = "text"
  private const val KEY_AT = "at"
  private const val KEY_SHOWN_AT = "shown_at"
  private const val KEY_EXIT_SEEN = "exit_seen"
  private const val CRASH_PROCESS_SUFFIX = ":iqc_crash"

  @Volatile private var installed = false

  /** True once the first activity was created, i.e. Application.onCreate finished. */
  @Volatile private var appReady = false

  fun install(context: Context) {
    if (installed) return
    installed = true
    val app = context.applicationContext ?: context
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, error ->
      var shown = false
      try {
        val writer = StringWriter()
        error.printStackTrace(PrintWriter(writer))
        val stage = if (appReady) "after start-up" else "during start-up (before the first screen)"
        val native = "${header(app)}crash $stage, thread: ${thread.name}\n$writer"
        // a fatal JS error may have been saved a moment earlier by the JS handler: keep both
        val earlier = read(app)
        val earlierAt = prefs(app).getLong(KEY_AT, 0)
        val text = if (earlier != null && System.currentTimeMillis() - earlierAt < 15_000) "$earlier\n\n---\n$native" else native
        Log.e(TAG, text)
        save(app, text)
        val file = exportToDownloads(app, text)
        shown = if (appReady && !isCrashProcess(app)) showScreen(app) else openExternally(app, file)
      } catch (e: Throwable) {
        // never let the recorder hide the original crash
      }
      if (shown) {
        Process.killProcess(Process.myPid())
        exitProcess(10)
      } else if (previous != null) {
        previous.uncaughtException(thread, error)
      } else {
        Process.killProcess(Process.myPid())
        exitProcess(10)
      }
    }
  }

  fun watchActivities(context: Context) {
    val app = context.applicationContext as? Application ?: return
    app.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
      override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {
        appReady = true
      }
      override fun onActivityStarted(activity: Activity) {}
      override fun onActivityResumed(activity: Activity) {}
      override fun onActivityPaused(activity: Activity) {}
      override fun onActivityStopped(activity: Activity) {}
      override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
      override fun onActivityDestroyed(activity: Activity) {}
    })
  }

  /**
   * Reads why the previous run of the main process ended. A native crash or ANR never reaches
   * the Java handler, so it is reported here on the next start (Android 11+).
   */
  fun checkPreviousExit(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    val app = context.applicationContext ?: context
    if (isCrashProcess(app)) return
    val am = app.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager ?: return
    val last = am.getHistoricalProcessExitReasons(app.packageName, 0, 5)
      .firstOrNull { it.processName == app.packageName } ?: return
    val p = prefs(app)
    if (last.timestamp <= p.getLong(KEY_EXIT_SEEN, 0)) return
    p.edit().putLong(KEY_EXIT_SEEN, last.timestamp).commit()

    val reason = last.reason
    val interesting = reason == ApplicationExitInfo.REASON_CRASH ||
      reason == ApplicationExitInfo.REASON_CRASH_NATIVE ||
      reason == ApplicationExitInfo.REASON_ANR ||
      reason == ApplicationExitInfo.REASON_INITIALIZATION_FAILURE
    if (!interesting) return

    val saved = read(app)
    val savedAt = p.getLong(KEY_AT, 0)
    val javaAlreadyReported = reason == ApplicationExitInfo.REASON_CRASH && saved != null &&
      Math.abs(savedAt - last.timestamp) < 120_000
    if (javaAlreadyReported) return

    val text = buildString {
      append(header(app))
      append("previous run ended: ").append(reasonName(reason))
      append(" (status ").append(last.status).append(")\n")
      append("at: ").append(java.util.Date(last.timestamp)).append('\n')
      last.description?.let { append("description: ").append(it).append('\n') }
      append("importance: ").append(last.importance).append(", pss: ").append(last.pss).append(" kB\n")
      if (saved != null && Math.abs(savedAt - last.timestamp) < 120_000) append("\nlast recorded error:\n").append(saved).append('\n')
      val trace = readTrace(last)
      if (trace.isNotEmpty()) append("\ntrace:\n").append(trace)
    }
    Log.e(TAG, text)
    save(app, text)
    val file = exportToDownloads(app, text)
    if (openExternally(app, file)) {
      Process.killProcess(Process.myPid())
      exitProcess(10)
    }
  }

  /** Saves [text] and opens the crash screen; returns false when it must not (loop guard). */
  fun showScreen(context: Context): Boolean {
    val app = context.applicationContext ?: context
    if (isCrashProcess(app) || !guard(app)) return false
    val intent = Intent(app, CrashActivity::class.java)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
    app.startActivity(intent)
    return true
  }

  /** Fatal JavaScript error reported by the JS handler (src/crashGuard.ts). */
  fun showJsCrash(context: Context, text: String) {
    val app = context.applicationContext ?: context
    val full = "${header(app)}$text"
    Log.e(TAG, full)
    save(app, full)
    exportToDownloads(app, full)
    if (showScreen(app)) {
      Process.killProcess(Process.myPid())
      exitProcess(10)
    }
  }

  fun save(context: Context, text: String) {
    prefs(context).edit()
      .putString(KEY_TEXT, text.take(30_000))
      .putLong(KEY_AT, System.currentTimeMillis())
      .commit()
  }

  fun read(context: Context): String? = prefs(context).getString(KEY_TEXT, null)

  fun clear(context: Context) {
    prefs(context).edit().remove(KEY_TEXT).remove(KEY_AT).commit()
  }

  /** Downloads/IQ CarPlay/IQ-CarPlay-error-<time>.txt (Android 10+, no permission needed). */
  private fun exportToDownloads(context: Context, text: String): Uri? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null
    return try {
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, "IQ-CarPlay-error-${System.currentTimeMillis() / 1000}.txt")
        put(MediaStore.MediaColumns.MIME_TYPE, "text/plain")
        put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/IQ CarPlay")
      }
      val resolver = context.contentResolver
      val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
      if (uri != null) {
        resolver.openOutputStream(uri)?.use { it.write(text.toByteArray(Charsets.UTF_8)) }
      }
      uri
    } catch (e: Throwable) {
      null
    }
  }

  /** Opens the saved report in another app (a text viewer), which runs in its own process. */
  private fun openExternally(context: Context, file: Uri?): Boolean {
    if (file == null || !guard(context)) return false
    val view = Intent(Intent.ACTION_VIEW)
      .setDataAndType(file, "text/plain")
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
    return try {
      context.startActivity(view)
      true
    } catch (e: Throwable) {
      false
    }
  }

  /** At most one crash display every few seconds, so a failing display cannot loop. */
  private fun guard(context: Context): Boolean {
    val p = prefs(context)
    val now = System.currentTimeMillis()
    if (now - p.getLong(KEY_SHOWN_AT, 0) < 4_000) return false
    p.edit().putLong(KEY_SHOWN_AT, now).commit()
    return true
  }

  private fun readTrace(info: ApplicationExitInfo): String {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return ""
    return try {
      val bytes = info.traceInputStream?.use { input ->
        val buffer = java.io.ByteArrayOutputStream()
        val chunk = ByteArray(16 * 1024)
        while (buffer.size() < 2_000_000) {
          val n = input.read(chunk)
          if (n < 0) break
          buffer.write(chunk, 0, n)
        }
        buffer.toByteArray()
      } ?: return ""
      if (info.reason == ApplicationExitInfo.REASON_ANR) {
        String(bytes, Charsets.UTF_8).take(20_000)
      } else {
        // native crash: the tombstone is a protobuf; its readable strings hold the signal,
        // abort message and the backtrace (library + function names)
        printableStrings(bytes, 20_000)
      }
    } catch (e: Throwable) {
      "(trace unavailable: ${e.javaClass.simpleName})"
    }
  }

  private fun printableStrings(bytes: ByteArray, max: Int): String {
    val out = StringBuilder()
    val current = StringBuilder()
    for (b in bytes) {
      val c = b.toInt() and 0xff
      if (c in 0x20..0x7e) {
        current.append(c.toChar())
      } else {
        if (current.length >= 5) out.append(current).append('\n')
        current.setLength(0)
        if (out.length > max) break
      }
    }
    if (current.length >= 5) out.append(current)
    return out.toString().take(max)
  }

  private fun reasonName(reason: Int): String = when (reason) {
    1 -> "EXIT_SELF"
    2 -> "SIGNALED"
    3 -> "LOW_MEMORY"
    4 -> "CRASH (Java/Kotlin exception)"
    5 -> "CRASH_NATIVE (C/C++)"
    6 -> "ANR (app not responding)"
    7 -> "INITIALIZATION_FAILURE"
    8 -> "PERMISSION_CHANGE"
    9 -> "EXCESSIVE_RESOURCE_USAGE"
    10 -> "USER_REQUESTED"
    11 -> "USER_STOPPED"
    12 -> "DEPENDENCY_DIED"
    13 -> "OTHER"
    else -> "reason $reason"
  }

  private fun header(context: Context): String {
    val version = try {
      @Suppress("DEPRECATION")
      val info = context.packageManager.getPackageInfo(context.packageName, 0)
      "${info.versionName} (${versionCode(info)})"
    } catch (e: Exception) {
      "?"
    }
    return "IQ CarPlay $version\nAndroid ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT}) " +
      "${Build.MANUFACTURER} ${Build.MODEL} ${Build.SUPPORTED_ABIS.joinToString(",")}\n" +
      "time: ${java.util.Date()}\n"
  }

  @Suppress("DEPRECATION")
  private fun versionCode(info: android.content.pm.PackageInfo): Long =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong()

  private fun isCrashProcess(context: Context): Boolean {
    val name = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      Application.getProcessName()
    } else {
      try {
        File("/proc/self/cmdline").readText().trim { it <= ' ' || it == '\u0000' }
      } catch (e: Exception) {
        ""
      }
    }
    return name.endsWith(CRASH_PROCESS_SUFFIX)
  }

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
