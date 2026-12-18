package com.iqcarplay.device.car

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.FileNotFoundException

/**
 * Serves the car artwork (CarArt) to Android Auto, which only reads local images.
 *
 *   svc/<theme>/<key>                       service tile
 *   seed/<theme>/<key>/<seed>               service tile with a hue shift (stations, reciters, artists)
 *   surah/<theme>/<a|l>/<n>                 surah number (Arabic-Indic or Latin digits)
 *   logo/<theme>/<radio|tv>/<id>/<urlhash>  station / channel logo card
 *   album/<theme>/<albumId>                 cover of an album on the phone
 *
 * Generated tiles and public station logos are served to anyone; album covers come from the
 * user's own music, so only Android Auto / the car's media centre (and this app) get the real
 * cover, everyone else a generated tile.
 */
class CarArtProvider : ContentProvider() {
  override fun onCreate(): Boolean = true

  override fun getType(uri: Uri): String = "image/jpeg"

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    val ctx = context ?: throw FileNotFoundException(uri.toString())
    if (mode != "r") throw FileNotFoundException("read only")
    val seg = uri.pathSegments
    val theme = CarTheme.normalize(seg.getOrNull(1))
    val file = try {
      when (seg.getOrNull(0)) {
        "svc" -> {
          val key = seg.getOrNull(2) ?: throw FileNotFoundException(uri.toString())
          CarArt.file(ctx, seg) { CarArt.serviceTile(ctx, theme, key) }
        }
        "seed" -> {
          val key = seg.getOrNull(2) ?: throw FileNotFoundException(uri.toString())
          val seed = seg.getOrNull(3)?.toIntOrNull() ?: 0
          CarArt.file(ctx, seg) { CarArt.serviceTile(ctx, theme, key, seed) }
        }
        "surah" -> {
          val n = seg.getOrNull(3)?.toIntOrNull()?.takeIf { it in 1..114 } ?: throw FileNotFoundException(uri.toString())
          CarArt.file(ctx, seg) { CarArt.surahTile(theme, n, seg.getOrNull(2) == "l") }
        }
        "logo" -> {
          val kind = when (seg.getOrNull(2)) {
            "tv" -> "tv"
            "news" -> "news"
            else -> "radio"
          }
          val id = seg.getOrNull(3) ?: throw FileNotFoundException(uri.toString())
          val c = CarCatalogStore.read(ctx)
          val url = when (kind) {
            "tv" -> c?.tv?.firstOrNull { it.id == id }?.logo
            "news" -> c?.news?.firstOrNull { it.id == id }?.logo
            else -> c?.radio?.firstOrNull { it.id == id }?.logo
          }
          CarArt.file(ctx, seg) {
            val logo = url?.let { CarArt.loadLogo(ctx, it) }
            if (logo != null) CarArt.logoTile(theme, kind, logo).also { logo.recycle() }
            else CarArt.serviceTile(ctx, theme, kind, CarArt.seed(id))
          }
        }
        "album" -> {
          val albumId = seg.getOrNull(2)?.toLongOrNull() ?: throw FileNotFoundException(uri.toString())
          if (trustedCaller()) {
            CarArt.file(ctx, seg) {
              val cover = LocalMusic.albumCover(ctx, albumId)
              if (cover != null) CarArt.coverTile(cover).also { cover.recycle() }
              else CarArt.serviceTile(ctx, theme, "albums", albumId.toInt())
            }
          } else {
            CarArt.file(ctx, listOf("seed", theme, "albums", albumId.toInt().toString())) {
              CarArt.serviceTile(ctx, theme, "albums", albumId.toInt())
            }
          }
        }
        else -> throw FileNotFoundException(uri.toString())
      }
    } catch (e: FileNotFoundException) {
      throw e
    } catch (e: Exception) {
      throw FileNotFoundException("${uri}: ${e.javaClass.simpleName}")
    }
    return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
  }

  private fun trustedCaller(): Boolean {
    val caller = try {
      callingPackage
    } catch (e: SecurityException) {
      return false
    } ?: return true // same process
    return caller == context?.packageName || caller in TRUSTED
  }

  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0

  companion object {
    private val TRUSTED = setOf(
      "com.google.android.projection.gearhead", // Android Auto
      "com.google.android.gms",
      "com.android.car.media", // Android Automotive media centre
      "com.android.systemui",
    )
  }
}
