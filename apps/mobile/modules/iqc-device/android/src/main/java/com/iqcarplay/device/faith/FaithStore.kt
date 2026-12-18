package com.iqcarplay.device.faith

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** One adhan alarm: when, which prayer, and the notification text in the app's language. */
internal data class AdhanTime(val at: Long, val prayer: String, val title: String, val body: String)

/**
 * Travel prayer and adhan settings written by the phone app (src/lib/faith.ts): whether each
 * is on, the admin's recordings (https), the adhan times for the coming days and labels.
 */
internal data class FaithConfig(
  val duaEnabled: Boolean,
  val duaUrl: String?,
  val duaTitle: String,
  val adhanEnabled: Boolean,
  val adhanUrl: String?,
  val fajrUrl: String?,
  val times: List<AdhanTime>,
  val stopLabel: String,
  val channelName: String,
  val adhanLabel: String,
  val weatherEnabled: Boolean = false,
  /** our server's /api/v1/weather?city=… — returns the Arabic sentence to read */
  val weatherUrl: String? = null,
  val weatherTitle: String = "نشرة الطقس",
  val weatherCity: String? = null,
) {
  fun adhanUrlFor(prayer: String): String? = if (prayer == "fajr") fajrUrl ?: adhanUrl else adhanUrl

  fun recordings(): List<String> = listOfNotNull(duaUrl, adhanUrl, fajrUrl).distinct()

  companion object {
    fun parse(json: String): FaithConfig {
      val o = JSONObject(json)
      val dua = o.optJSONObject("dua") ?: JSONObject()
      val adhan = o.optJSONObject("adhan") ?: JSONObject()
      val labels = o.optJSONObject("labels") ?: JSONObject()
      val weather = o.optJSONObject("weather") ?: JSONObject()
      val times = mutableListOf<AdhanTime>()
      adhan.optJSONArray("times")?.let { a ->
        for (i in 0 until a.length()) {
          val t = a.optJSONObject(i) ?: continue
          val at = t.optLong("at", 0L)
          if (at <= 0L) continue
          times.add(AdhanTime(at, t.optString("prayer"), t.optString("title"), t.optString("body")))
        }
      }
      return FaithConfig(
        duaEnabled = dua.optBoolean("enabled", false),
        duaUrl = https(dua, "url"),
        duaTitle = dua.optString("title").ifBlank { "دعاء السفر" },
        adhanEnabled = adhan.optBoolean("enabled", false),
        adhanUrl = https(adhan, "url"),
        fajrUrl = https(adhan, "fajr_url"),
        times = times.sortedBy { it.at },
        stopLabel = labels.optString("stop").ifBlank { "إيقاف" },
        channelName = labels.optString("channel").ifBlank { "الأذان" },
        adhanLabel = labels.optString("adhan").ifBlank { "الأذان" },
        weatherEnabled = weather.optBoolean("enabled", false),
        weatherUrl = https(weather, "url"),
        weatherTitle = weather.optString("title").ifBlank { "نشرة الطقس" },
        weatherCity = if (weather.isNull("city")) null else weather.optString("city").takeIf { it.isNotBlank() },
      )
    }

    private fun https(o: JSONObject, key: String): String? =
      if (!o.has(key) || o.isNull(key)) null else o.optString(key).takeIf { it.startsWith("https://") }
  }
}

internal object FaithStore {
  private const val PREFS = "iqc_faith"
  private const val CONFIG = "config"
  private const val DUA_LAST = "dua_last"

  private fun prefs(context: Context): SharedPreferences =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /** Validates and keeps the settings; throws on malformed JSON. */
  fun save(context: Context, json: String): FaithConfig {
    val config = FaithConfig.parse(json)
    prefs(context).edit().putString(CONFIG, json).apply()
    return config
  }

  fun load(context: Context): FaithConfig? {
    val json = prefs(context).getString(CONFIG, null) ?: return null
    return try {
      FaithConfig.parse(json)
    } catch (e: Exception) {
      null
    }
  }

  /** The car greeting (travel prayer and/or weather) is given at most once per window. */
  fun duaPlayedWithin(context: Context, now: Long, windowMs: Long): Boolean {
    val last = prefs(context).getLong(DUA_LAST, 0L)
    return now - last in 0 until windowMs
  }

  fun markDuaPlayed(context: Context, now: Long) {
    prefs(context).edit().putLong(DUA_LAST, now).apply()
  }
}

/** The admin's recordings, downloaded once so they play without internet (streamed until then). */
internal object AudioCache {
  private const val MAX_BYTES = 20L * 1024 * 1024
  private val EXTENSIONS = setOf("mp3", "m4a", "aac", "ogg", "wav")

  private fun dir(context: Context): File = File(context.filesDir, "iqc-faith").apply { mkdirs() }

  private fun name(url: String): String {
    val digest = MessageDigest.getInstance("SHA-1").digest(url.toByteArray(Charsets.UTF_8))
    val hex = digest.joinToString("") { "%02x".format(it) }
    val ext = url.substringBefore('?').substringAfterLast('.', "").lowercase()
    return if (ext in EXTENSIONS) "$hex.$ext" else "$hex.audio"
  }

  fun local(context: Context, url: String?): File? {
    if (url == null) return null
    val f = File(dir(context), name(url))
    return if (f.exists() && f.length() > 0) f else null
  }

  /** Local copy when downloaded, otherwise the https URL itself. */
  fun playable(context: Context, url: String?): Uri? {
    if (url == null) return null
    local(context, url)?.let { return Uri.fromFile(it) }
    return Uri.parse(url)
  }

  /** Downloads missing recordings in the background and deletes ones no longer used. */
  fun sync(context: Context, urls: List<String>) {
    val app = context.applicationContext
    Thread {
      val keep = urls.map { name(it) }.toSet()
      dir(app).listFiles()?.forEach { if (it.name !in keep) it.delete() }
      for (url in urls) {
        if (local(app, url) != null) continue
        try {
          download(url, File(dir(app), name(url)))
        } catch (e: Exception) {
          // streamed instead; the next sync tries again
        }
      }
    }.start()
  }

  private fun download(url: String, target: File) {
    val conn = URL(url).openConnection() as HttpURLConnection
    try {
      conn.connectTimeout = 15_000
      conn.readTimeout = 30_000
      conn.instanceFollowRedirects = true
      conn.setRequestProperty("User-Agent", "IQCarPlay")
      if (conn.responseCode != HttpURLConnection.HTTP_OK) throw IOException("HTTP ${conn.responseCode}")
      val part = File(target.path + ".part")
      conn.inputStream.use { input ->
        part.outputStream().use { out ->
          val buf = ByteArray(16 * 1024)
          var total = 0L
          while (true) {
            val n = input.read(buf)
            if (n < 0) break
            total += n
            if (total > MAX_BYTES) throw IOException("too large")
            out.write(buf, 0, n)
          }
        }
      }
      if (!part.renameTo(target)) {
        part.copyTo(target, overwrite = true)
        part.delete()
      }
    } finally {
      conn.disconnect()
    }
  }
}

/** Fetches today's weather sentence from our server (no personal data is sent). */
internal object WeatherFetch {
  fun speech(url: String): String? {
    val conn = URL(url).openConnection() as HttpURLConnection
    return try {
      conn.connectTimeout = 10_000
      conn.readTimeout = 10_000
      conn.setRequestProperty("Accept", "application/json")
      conn.setRequestProperty("User-Agent", "IQCarPlay")
      if (conn.responseCode != HttpURLConnection.HTTP_OK) return null
      val body = conn.inputStream.use { it.readBytes().toString(Charsets.UTF_8) }
      JSONObject(body).optString("speech").takeIf { it.isNotBlank() }
    } catch (e: Exception) {
      null
    } finally {
      conn.disconnect()
    }
  }
}
