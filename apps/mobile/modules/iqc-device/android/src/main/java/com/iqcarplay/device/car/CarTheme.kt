package com.iqcarplay.device.car

import android.graphics.Color

/**
 * Colour themes for the car artwork, chosen in the phone app's settings (src/lib/carTheme.ts
 * mirrors these names and colours for its preview). "vivid" gives every service its own
 * colour like Apple's app icons; the others are one colour family with small hue shifts.
 */
internal object CarTheme {
  val NAMES = listOf("vivid", "midnight", "graphite", "emerald", "sunset", "ocean")
  const val DEFAULT = "vivid"

  fun normalize(name: String?): String = if (name != null && name in NAMES) name else DEFAULT

  data class Colors(val start: Int, val end: Int, val glyph: Int)

  private fun c(hex: String) = Color.parseColor(hex)

  private val vivid: Map<String, Pair<Int, Int>> = mapOf(
    "quran" to (c("#2FD37A") to c("#067A55")),
    "featured" to (c("#FFE14D") to c("#FF8A00")),
    "all_surahs" to (c("#2FD37A") to c("#067A55")),
    "reciters" to (c("#6EDCFF") to c("#0A6CFF")),
    "radio" to (c("#FFB340") to c("#FF3B5C")),
    "tv" to (c("#40A9FF") to c("#4B3FD8")),
    "music" to (c("#FF6482") to c("#E0103A")),
    "songs" to (c("#FF6482") to c("#E0103A")),
    "albums" to (c("#FF5E8A") to c("#B23CF0")),
    "artists" to (c("#FFB340") to c("#F2385E")),
    "shuffle" to (c("#4BE08A") to c("#0A7CFF")),
    "favorites" to (c("#FFE14D") to c("#FF8A00")),
    "recent" to (c("#C774F5") to c("#5E4AE3")),
    "home" to (c("#6EDCFF") to c("#0A6CFF")),
    "locked" to (c("#9A9AA0") to c("#4A4A50")),
    "news" to (c("#FF9F45") to c("#D9480F")),
    "dua" to (c("#34D9C3") to c("#0E7C86")),
    "weather" to (c("#FFC94D") to c("#F2711C")),
  )

  private data class Mono(val start: Int, val end: Int, val glyph: Int)

  private val mono: Map<String, Mono> = mapOf(
    "midnight" to Mono(c("#27407A"), c("#0B1430"), Color.WHITE),
    "graphite" to Mono(c("#4A4A4F"), c("#161618"), Color.WHITE),
    "emerald" to Mono(c("#0F7A5A"), c("#052E22"), c("#F3D27A")),
    "sunset" to Mono(c("#FF8A3D"), c("#C2185B"), Color.WHITE),
    "ocean" to Mono(c("#22B8F0"), c("#1238A8"), Color.WHITE),
  )

  private val order = listOf(
    "quran", "radio", "tv", "music", "favorites", "recent", "home", "albums", "artists",
    "shuffle", "songs", "featured", "all_surahs", "reciters", "locked", "news", "dua", "weather",
  )

  /** [seed] (e.g. a station or album id hash) varies the hue a little so neighbours differ. */
  fun colors(theme: String, key: String, seed: Int = 0): Colors {
    val base = if (theme == "vivid") {
      val p = vivid[key] ?: vivid.getValue("home")
      Colors(p.first, p.second, Color.WHITE)
    } else {
      val m = mono[theme] ?: mono.getValue("midnight")
      val offset = (Math.floorMod(order.indexOf(key).coerceAtLeast(0), 7) - 3) * 9f
      Colors(rotate(m.start, offset), rotate(m.end, offset), m.glyph)
    }
    if (seed == 0) return base
    val shift = (Math.floorMod(seed, 7) - 3) * 14f
    return base.copy(start = rotate(base.start, shift), end = rotate(base.end, shift))
  }

  private fun rotate(color: Int, degrees: Float): Int {
    val hsv = FloatArray(3)
    Color.colorToHSV(color, hsv)
    hsv[0] = ((hsv[0] + degrees) % 360f + 360f) % 360f
    return Color.HSVToColor(Color.alpha(color), hsv)
  }
}
