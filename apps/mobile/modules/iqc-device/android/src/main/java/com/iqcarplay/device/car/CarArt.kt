package com.iqcarplay.device.car

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import com.iqcarplay.device.R
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * Artwork for the car, drawn on the phone: Apple-style gradient tiles with a white glyph,
 * station logos on a white card over a blurred backdrop, surah numbers in an eight-pointed
 * star, and album covers. Android Auto only accepts local (content:// or android.resource://)
 * images, so CarArtProvider serves these files; every URI carries the theme, so a new theme
 * means new URIs and the car reloads the pictures.
 */
internal object CarArt {
  const val SIZE = 384
  private const val VERSION = 2
  private const val MAX_LOGO_BYTES = 2_000_000

  fun authority(context: Context) = "${context.packageName}.iqcart"

  fun uri(context: Context, vararg segments: String): Uri =
    Uri.Builder().scheme("content").authority(authority(context)).apply { segments.forEach { appendPath(it) } }.build()

  fun seed(text: String): Int = text.hashCode()

  fun hash(text: String): String =
    MessageDigest.getInstance("SHA-1").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }.take(16)

  private fun dir(context: Context) = File(context.cacheDir, "iqc-art/v$VERSION").apply { mkdirs() }

  /** Removes old artwork versions and files unused for 30 days. */
  fun prune(context: Context) {
    val root = File(context.cacheDir, "iqc-art")
    val cutoff = System.currentTimeMillis() - 30L * 86_400_000
    root.listFiles()?.forEach { f ->
      if (f.isDirectory && f.name != "v$VERSION" && f.name != "src") f.deleteRecursively()
    }
    listOf(File(root, "v$VERSION"), File(root, "src")).forEach { d ->
      d.listFiles()?.forEach { if (it.lastModified() < cutoff) it.delete() }
    }
  }

  /** Cached JPEG for this path, drawn on first use. */
  fun file(context: Context, segments: List<String>, render: () -> Bitmap): File {
    val name = segments.joinToString("_") { it.replace(Regex("[^A-Za-z0-9.-]"), "-") } + ".jpg"
    val target = File(dir(context), name)
    if (target.exists() && target.length() > 0) {
      target.setLastModified(System.currentTimeMillis())
      return target
    }
    val bitmap = render()
    val tmp = File(target.parentFile, "$name.${Thread.currentThread().id}.tmp")
    FileOutputStream(tmp).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 92, it) }
    bitmap.recycle()
    if (!tmp.renameTo(target)) tmp.delete()
    return if (target.exists()) target else tmp
  }

  // ---------------------------------------------------------------------------
  // tiles
  // ---------------------------------------------------------------------------

  private val glyphs = mapOf(
    "quran" to R.drawable.iqc_car_quran,
    "featured" to R.drawable.iqc_car_star,
    "all_surahs" to R.drawable.iqc_car_list,
    "reciters" to R.drawable.iqc_car_artist,
    "radio" to R.drawable.iqc_car_radio,
    "tv" to R.drawable.iqc_car_tv,
    "music" to R.drawable.iqc_car_music,
    "songs" to R.drawable.iqc_car_songs,
    "albums" to R.drawable.iqc_car_album,
    "artists" to R.drawable.iqc_car_artist,
    "shuffle" to R.drawable.iqc_car_shuffle,
    "favorites" to R.drawable.iqc_car_favorite,
    "recent" to R.drawable.iqc_car_recent,
    "home" to R.drawable.iqc_car_home,
    "locked" to R.drawable.iqc_car_lock,
    "setup" to R.drawable.iqc_car_phone,
    "news" to R.drawable.iqc_car_news,
    "dua" to R.drawable.iqc_car_dua,
    "weather" to R.drawable.iqc_car_weather,
  )

  /** Gradient tile with the service's glyph. */
  fun serviceTile(context: Context, theme: String, key: String, seed: Int = 0): Bitmap {
    val colors = CarTheme.colors(theme, if (key == "setup") "locked" else key, seed)
    val (bitmap, canvas) = background(colors)
    drawGlyph(context, canvas, glyphs[key] ?: R.drawable.iqc_car_home, colors.glyph, 0.46f)
    return bitmap
  }

  /** Surah number inside an eight-pointed star (Arabic-Indic digits unless [latin]). */
  fun surahTile(theme: String, number: Int, latin: Boolean): Bitmap {
    val colors = CarTheme.colors(theme, "quran")
    val (bitmap, canvas) = background(colors)
    val s = SIZE.toFloat()
    val outline = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = s * 0.012f
      color = withAlpha(colors.glyph, 90)
    }
    canvas.drawPath(star(s / 2, s / 2, s * 0.40f), outline)
    val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(28, 255, 255, 255) }
    canvas.drawPath(star(s / 2, s / 2, s * 0.31f), fill)

    val digits = if (latin) number.toString() else number.toString().map { "٠١٢٣٤٥٦٧٨٩"[it - '0'] }.joinToString("")
    val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = colors.glyph
      textSize = s * (if (number < 100) 0.30f else 0.24f)
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      textAlign = Paint.Align.CENTER
      setShadowLayer(s * 0.02f, 0f, s * 0.014f, Color.argb(80, 0, 0, 0))
    }
    val fm = text.fontMetrics
    canvas.drawText(digits, s / 2, s / 2 - (fm.ascent + fm.descent) / 2, text)
    return bitmap
  }

  /** Station or channel logo on a white rounded card over a blurred copy of itself. */
  fun logoTile(theme: String, key: String, logo: Bitmap): Bitmap {
    val colors = CarTheme.colors(theme, key)
    val (bitmap, canvas) = background(colors)
    val s = SIZE.toFloat()

    // blurred backdrop: shrink to a few pixels, then stretch back up
    val tiny = Bitmap.createScaledBitmap(logo, 12, 12, true)
    val blurred = Bitmap.createScaledBitmap(tiny, SIZE, SIZE, true)
    canvas.drawBitmap(blurred, 0f, 0f, Paint(Paint.FILTER_BITMAP_FLAG).apply { alpha = 120 })
    tiny.recycle()
    blurred.recycle()

    val card = s * 0.70f
    val left = (s - card) / 2
    val rect = RectF(left, left, left + card, left + card)
    val radius = card * 0.22f
    val cardPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.WHITE
      setShadowLayer(s * 0.035f, 0f, s * 0.02f, Color.argb(115, 0, 0, 0))
    }
    canvas.drawRoundRect(rect, radius, radius, cardPaint)

    val inner = card * 0.78f
    val scale = min(inner / logo.width, inner / logo.height)
    val w = logo.width * scale
    val h = logo.height * scale
    val dst = RectF((s - w) / 2, (s - h) / 2, (s + w) / 2, (s + h) / 2)
    canvas.save()
    canvas.clipPath(Path().apply { addRoundRect(rect, radius, radius, Path.Direction.CW) })
    canvas.drawBitmap(logo, null, dst, Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))
    canvas.restore()
    return bitmap
  }

  /** Album cover, centre-cropped to a square. */
  fun coverTile(cover: Bitmap): Bitmap {
    val bitmap = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.drawColor(Color.BLACK)
    val side = min(cover.width, cover.height)
    val src = Rect((cover.width - side) / 2, (cover.height - side) / 2, (cover.width + side) / 2, (cover.height + side) / 2)
    canvas.drawBitmap(cover, src, Rect(0, 0, SIZE, SIZE), Paint(Paint.FILTER_BITMAP_FLAG))
    return bitmap
  }

  // ---------------------------------------------------------------------------
  // logos from the web, cached on the phone
  // ---------------------------------------------------------------------------

  /** Downloads (once) and decodes a logo; null when it cannot be read as an image. */
  fun loadLogo(context: Context, url: String): Bitmap? {
    if (!url.startsWith("https://") && !url.startsWith("http://")) return null
    val src = File(File(context.cacheDir, "iqc-art/src").apply { mkdirs() }, hash(url))
    if (!src.exists() || src.length() == 0L) {
      try {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
          connectTimeout = 8_000
          readTimeout = 8_000
          instanceFollowRedirects = true
          setRequestProperty("User-Agent", "IQCarPlay/1 Android Auto artwork")
        }
        try {
          if (conn.responseCode !in 200..299) return null
          val tmp = File(src.parentFile, "${src.name}.tmp")
          conn.inputStream.use { input ->
            FileOutputStream(tmp).use { out ->
              val buf = ByteArray(16 * 1024)
              var total = 0
              while (true) {
                val n = input.read(buf)
                if (n < 0) break
                total += n
                if (total > MAX_LOGO_BYTES) {
                  tmp.delete()
                  return null
                }
                out.write(buf, 0, n)
              }
            }
          }
          tmp.renameTo(src)
        } finally {
          conn.disconnect()
        }
      } catch (e: Exception) {
        return null
      }
    }
    return decodeScaled(src, 512)
  }

  fun decodeScaled(file: File, maxSide: Int): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var sample = 1
    while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSide) sample *= 2
    return BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })
  }

  // ---------------------------------------------------------------------------
  // drawing helpers
  // ---------------------------------------------------------------------------

  private fun background(colors: CarTheme.Colors): Pair<Bitmap, Canvas> {
    val bitmap = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val s = SIZE.toFloat()
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    // diagonal gradient, top-left to bottom-right (slightly steeper than 45°)
    paint.shader = LinearGradient(0f, 0f, s * 0.642f, s * 1.193f, colors.start, colors.end, Shader.TileMode.CLAMP)
    canvas.drawRect(0f, 0f, s, s, paint)
    // soft light from the top
    paint.shader = RadialGradient(s * 0.3f, 0f, s * 0.85f, Color.argb(56, 255, 255, 255), Color.argb(0, 255, 255, 255), Shader.TileMode.CLAMP)
    canvas.drawRect(0f, 0f, s, s, paint)
    // and a little depth at the bottom
    paint.shader = LinearGradient(0f, s * 0.5f, 0f, s, Color.argb(0, 0, 0, 0), Color.argb(56, 0, 0, 0), Shader.TileMode.CLAMP)
    canvas.drawRect(0f, 0f, s, s, paint)
    return bitmap to canvas
  }

  private fun drawGlyph(context: Context, canvas: Canvas, res: Int, color: Int, fraction: Float) {
    val drawable = context.getDrawable(res)?.mutate() ?: return
    val size = (SIZE * fraction).toInt()
    val glyph = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    drawable.setBounds(0, 0, size, size)
    drawable.setTint(color)
    drawable.draw(Canvas(glyph))
    val left = (SIZE - size) / 2f
    val top = (SIZE - size) / 2f

    val blur = Paint().apply { maskFilter = BlurMaskFilter(SIZE * 0.025f, BlurMaskFilter.Blur.NORMAL) }
    val offset = IntArray(2)
    val shadow = glyph.extractAlpha(blur, offset)
    canvas.drawBitmap(shadow, left + offset[0], top + offset[1] + SIZE * 0.018f, Paint().apply { this.color = Color.argb(90, 0, 0, 0) })
    shadow.recycle()
    canvas.drawBitmap(glyph, left, top, Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))
    glyph.recycle()
  }

  /** Eight-pointed star (two squares, one turned 45°). */
  private fun star(cx: Float, cy: Float, r: Float): Path = Path().apply {
    for (turn in listOf(0.0, 45.0)) {
      for (k in 0 until 4) {
        val a = Math.toRadians(turn + 45.0 + k * 90.0)
        val x = cx + r * cos(a).toFloat()
        val y = cy + r * sin(a).toFloat()
        if (k == 0) moveTo(x, y) else lineTo(x, y)
      }
      close()
    }
  }

  private fun withAlpha(color: Int, alpha: Int) = Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color))
}
