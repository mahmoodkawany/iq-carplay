package com.iqcarplay.device

import android.app.Application
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Process
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import kotlin.system.exitProcess

/**
 * Keeps the last crash (a Java/Kotlin exception, or a fatal JavaScript error) and shows it
 * on [CrashActivity] instead of letting the app close silently. Stored only on the phone;
 * nothing is sent anywhere — the user decides whether to share it with support.
 */
object CrashLog {
  private const val PREFS = "iqc_crash_log"
  private const val KEY_TEXT = "text"
  private const val KEY_AT = "at"
  private const val KEY_SHOWN_AT = "shown_at"
  private const val CRASH_PROCESS_SUFFIX = ":iqc_crash"

  @Volatile private var installed = false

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
        val native = "${header(app)}thread: ${thread.name}\n$writer"
        // a fatal JS error may have been saved a moment earlier by the JS handler: keep both
        val earlier = read(app)
        val earlierAt = prefs(app).getLong(KEY_AT, 0)
        val text = if (earlier != null && System.currentTimeMillis() - earlierAt < 15_000) "$earlier\n\n---\n$native" else native
        save(app, text)
        shown = showScreen(app)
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

  /** Saves [text] and opens the crash screen; returns false when it must not (loop guard). */
  fun showScreen(context: Context): Boolean {
    val app = context.applicationContext ?: context
    if (isCrashProcess(app)) return false
    val p = prefs(app)
    val now = System.currentTimeMillis()
    // the crash screen itself failing, or a crash right after reopening: let Android handle it
    if (now - p.getLong(KEY_SHOWN_AT, 0) < 4_000) return false
    p.edit().putLong(KEY_SHOWN_AT, now).commit()
    val intent = Intent(app, CrashActivity::class.java)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
    app.startActivity(intent)
    return true
  }

  /** Fatal JavaScript error reported by the JS handler (src/crashGuard.ts). */
  fun showJsCrash(context: Context, text: String) {
    val app = context.applicationContext ?: context
    save(app, "${header(app)}$text")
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

  private fun header(context: Context): String {
    val version = try {
      val info = context.packageManager.getPackageInfo(context.packageName, 0)
      "${info.versionName} (${versionCode(info)})"
    } catch (e: Exception) {
      "?"
    }
    return "IQ CarPlay $version\nAndroid ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT}) ${Build.MANUFACTURER} ${Build.MODEL}\n" +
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
