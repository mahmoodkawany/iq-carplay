package com.iqcarplay.device.car

import android.content.Context
import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.Normalizer

/**
 * What the car may show, written by the phone app (src/lib/car.ts) whenever content,
 * the licence, favourites or the language change. Only stream URLs the app itself may
 * play are included; premium items also carry a validity window that this side checks
 * with a clock the user cannot change (elapsedRealtime, BOOT_COUNT).
 */
internal data class CarStream(
  val id: String,
  val title: String,
  val subtitle: String?,
  val urls: List<String>,
  val premium: Boolean,
  /** https logo shown on the car artwork, when the admin set one */
  val logo: String? = null,
  /** heading the car groups stations under */
  val group: String? = null,
)

/**
 * How the car looks, chosen in the phone app's settings.
 *  - theme: CarTheme name; tabs: up to four of home/quran/radio/tv/music/favorites/recent
 *  - grid: long lists (stations, surahs, albums) as tiles instead of rows
 *  - logos: station logos instead of generated tiles; latinDigits: surah numbers 1-114
 */
internal data class CarPrefs(
  val theme: String = CarTheme.DEFAULT,
  val tabs: List<String> = DEFAULT_TABS,
  val grid: Boolean = true,
  val logos: Boolean = true,
  val latinDigits: Boolean = false,
) {
  companion object {
    val ALL_TABS = listOf("home", "quran", "radio", "tv", "music", "news", "favorites", "recent")
    val DEFAULT_TABS = listOf("home", "quran", "radio", "music")
  }
}

internal data class CarChapter(val n: Int, val title: String, val subtitle: String?)

internal data class CarReciter(val id: String, val name: String, val audio: Map<Int, String>)

internal data class CarFavorite(val kind: String, val id: String, val title: String)

/** A news website and its latest headlines (read aloud in the car's news tab). */
internal data class CarNews(val id: String, val title: String, val logo: String?, val items: List<String>)

internal class CarCatalog(
  val labels: Map<String, String>,
  val radio: List<CarStream>,
  val tv: List<CarStream>,
  val quranPremium: Boolean,
  val defaultReciter: String?,
  val featured: List<Int>,
  val chapters: List<CarChapter>,
  val reciters: List<CarReciter>,
  val favorites: List<CarFavorite>,
  val news: List<CarNews>,
  val car: CarPrefs,
  private val writtenWall: Long,
  private val writtenElapsed: Long,
  private val bootCount: Int,
  private val validUntilWall: Long?,
  private val validUntilElapsed: Long?,
) {
  fun label(key: String, fallback: String): String = labels[key]?.takeIf { it.isNotBlank() } ?: fallback

  /** Premium content is playable only inside the window the phone app computed from the signed licence. */
  fun premiumAllowed(nowWall: Long, nowElapsed: Long, nowBoot: Int): Boolean {
    val untilWall = validUntilWall ?: return false
    val untilElapsed = validUntilElapsed ?: return false
    val sameBoot = nowElapsed >= writtenElapsed && (bootCount < 0 || nowBoot < 0 || nowBoot == bootCount)
    return if (sameBoot) {
      nowElapsed < untilElapsed
    } else {
      // rebooted: fall back to the wall clock, which must never go back before the snapshot
      nowWall >= writtenWall && nowWall < untilWall
    }
  }

  fun reciter(id: String?): CarReciter? =
    reciters.firstOrNull { it.id == id } ?: reciters.firstOrNull { it.id == defaultReciter } ?: reciters.firstOrNull()

  fun chapter(n: Int): CarChapter? = chapters.firstOrNull { it.n == n }

  companion object {
    fun parse(json: String): CarCatalog {
      val o = JSONObject(json)
      require(o.optInt("v") == 1) { "unsupported car catalog version" }
      val labels = mutableMapOf<String, String>()
      o.optJSONObject("labels")?.let { l -> l.keys().forEach { k -> labels[k] = l.optString(k) } }
      val quran = o.optJSONObject("quran") ?: JSONObject()
      return CarCatalog(
        labels = labels,
        radio = streams(o.optJSONArray("radio")),
        tv = streams(o.optJSONArray("tv")),
        quranPremium = quran.optBoolean("premium", true),
        defaultReciter = str(quran, "default_reciter"),
        featured = ints(quran.optJSONArray("featured")),
        chapters = objects(quran.optJSONArray("chapters")).mapNotNull { c ->
          val n = c.optInt("n")
          if (n in 1..114) CarChapter(n, c.optString("title", n.toString()), str(c, "subtitle")) else null
        },
        reciters = objects(quran.optJSONArray("reciters")).mapNotNull { r ->
          val id = str(r, "id") ?: return@mapNotNull null
          val audio = mutableMapOf<Int, String>()
          r.optJSONObject("audio")?.let { a ->
            a.keys().forEach { k ->
              val n = k.toIntOrNull()
              val url = a.optString(k)
              if (n != null && n in 1..114 && url.startsWith("https://")) audio[n] = url
            }
          }
          CarReciter(id, r.optString("name", id), audio)
        },
        favorites = objects(o.optJSONArray("favorites")).mapNotNull { f ->
          val kind = str(f, "kind") ?: return@mapNotNull null
          val id = str(f, "id") ?: return@mapNotNull null
          CarFavorite(kind, id, f.optString("title", id))
        },
        news = objects(o.optJSONArray("news")).mapNotNull { n ->
          val id = str(n, "id") ?: return@mapNotNull null
          val items = mutableListOf<String>()
          n.optJSONArray("items")?.let { a ->
            for (i in 0 until a.length()) a.optString(i).trim().takeIf { it.isNotEmpty() }?.let { items.add(it) }
          }
          val logo = str(n, "logo")?.takeIf { it.startsWith("https://") }
          if (items.isEmpty()) null else CarNews(id, n.optString("title", id), logo, items.take(8))
        },
        car = prefs(o.optJSONObject("car"), o.optString("locale")),
        writtenWall = o.optLong("written_wall"),
        writtenElapsed = o.optLong("written_elapsed"),
        bootCount = o.optInt("boot_count", -1),
        validUntilWall = if (o.isNull("valid_until_wall")) null else o.optLong("valid_until_wall"),
        validUntilElapsed = if (o.isNull("valid_until_elapsed")) null else o.optLong("valid_until_elapsed"),
      )
    }

    private fun prefs(p: JSONObject?, locale: String): CarPrefs {
      val tabs = mutableListOf<String>()
      p?.optJSONArray("tabs")?.let { a ->
        for (i in 0 until a.length()) {
          val t = a.optString(i)
          if (t in CarPrefs.ALL_TABS && t !in tabs) tabs.add(t)
        }
      }
      return CarPrefs(
        theme = CarTheme.normalize(p?.let { str(it, "theme") }),
        tabs = if (tabs.isEmpty()) CarPrefs.DEFAULT_TABS else tabs.take(4),
        grid = p?.optString("layout", "grid") != "list",
        logos = p?.optBoolean("logos", true) ?: true,
        latinDigits = locale == "en",
      )
    }

    private fun str(o: JSONObject, key: String): String? =
      if (!o.has(key) || o.isNull(key)) null else o.optString(key).takeIf { it.isNotBlank() }

    private fun objects(a: JSONArray?): List<JSONObject> {
      if (a == null) return emptyList()
      return (0 until a.length()).mapNotNull { a.optJSONObject(it) }
    }

    private fun ints(a: JSONArray?): List<Int> {
      if (a == null) return emptyList()
      return (0 until a.length()).map { a.optInt(it) }.filter { it in 1..114 }
    }

    private fun streams(a: JSONArray?): List<CarStream> = objects(a).mapNotNull { s ->
      val id = str(s, "id") ?: return@mapNotNull null
      val urls = mutableListOf<String>()
      s.optJSONArray("urls")?.let { u ->
        for (i in 0 until u.length()) {
          val url = u.optString(i)
          if (url.startsWith("https://") || url.startsWith("http://")) urls.add(url)
        }
      }
      val logo = str(s, "logo")?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
      if (urls.isEmpty()) null else CarStream(id, s.optString("title", id), str(s, "subtitle"), urls, s.optBoolean("premium", true), logo, str(s, "group"))
    }

    /** Arabic / Kurdish / Latin folding for voice search. */
    fun fold(input: String): String {
      var s = Normalizer.normalize(input.lowercase(), Normalizer.Form.NFKC)
      s = s.replace(Regex("[\\u064B-\\u065F\\u0670\\u0640]"), "")
      s = s.replace(Regex("[أإآٱ]"), "ا").replace('ى', 'ي').replace('ی', 'ي').replace('ة', 'ه')
        .replace('ە', 'ه').replace('ک', 'ك').replace('ۆ', 'و').replace('ێ', 'ي')
      // "سورة" / "surah" carry no meaning in a query (Java's \\b does not see Arabic letters as words)
      val stop = setOf("surah", "sura", "سوره", "سورت")
      return s.split(Regex("\\s+")).filter { it.isNotBlank() && it !in stop }.joinToString(" ")
    }
  }
}

internal object CarCatalogStore {
  private const val FILE = "iqc-car-catalog.json"
  private val main = Handler(Looper.getMainLooper())

  @Volatile private var cached: CarCatalog? = null

  /** Called on the main thread after a new catalogue was saved. */
  @Volatile var onChange: (() -> Unit)? = null

  fun write(context: Context, json: String) {
    val parsed = CarCatalog.parse(json) // refuses anything malformed before it reaches the car
    val dir = context.filesDir
    val tmp = File(dir, "$FILE.tmp")
    val target = File(dir, FILE)
    tmp.writeText(json, Charsets.UTF_8)
    if (!tmp.renameTo(target)) {
      target.writeText(json, Charsets.UTF_8)
      tmp.delete()
    }
    cached = parsed
    main.post { onChange?.invoke() }
  }

  fun read(context: Context): CarCatalog? {
    cached?.let { return it }
    val file = File(context.filesDir, FILE)
    if (!file.exists()) return null
    return try {
      CarCatalog.parse(file.readText(Charsets.UTF_8)).also { cached = it }
    } catch (e: Exception) {
      null
    }
  }

  /** Something outside the catalogue changed (e.g. music access was granted): refresh the car. */
  fun changed() {
    main.post { onChange?.invoke() }
  }

  fun clear(context: Context) {
    cached = null
    File(context.filesDir, FILE).delete()
    main.post { onChange?.invoke() }
  }
}
