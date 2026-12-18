package com.iqcarplay.device.car

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.MediaStore
import android.util.Size

internal data class Song(
  val id: Long,
  val title: String,
  val artist: String?,
  val album: String?,
  val albumId: Long,
  val artistId: Long,
  val durationMs: Long,
  val track: Int,
) {
  val uri: Uri get() = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id)
}

internal data class Album(val id: Long, val title: String, val artist: String?, val songs: Int)

internal data class Artist(val id: Long, val name: String, val songs: Int)

/**
 * The music already on the phone (MP3 and other audio files indexed by Android), for the
 * car's "My music" tab and the app's music screen. Needs READ_MEDIA_AUDIO (Android 13+) or
 * READ_EXTERNAL_STORAGE, which the phone app asks for; without it the lists are empty.
 */
internal object LocalMusic {
  private const val MIN_DURATION_MS = 30_000L
  private const val CACHE_MS = 120_000L

  @Volatile private var cache: List<Song>? = null
  @Volatile private var cachedAt = 0L

  fun permission(): String =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) Manifest.permission.READ_MEDIA_AUDIO
    else Manifest.permission.READ_EXTERNAL_STORAGE

  fun hasPermission(context: Context): Boolean =
    context.checkSelfPermission(permission()) == PackageManager.PERMISSION_GRANTED

  fun invalidate() {
    cache = null
  }

  /** Every song, by title. */
  fun songs(context: Context): List<Song> {
    if (!hasPermission(context)) return emptyList()
    val now = SystemClock.elapsedRealtime()
    cache?.let { if (now - cachedAt < CACHE_MS) return it }
    val out = mutableListOf<Song>()
    val projection = arrayOf(
      MediaStore.Audio.Media._ID,
      MediaStore.Audio.Media.TITLE,
      MediaStore.Audio.Media.ARTIST,
      MediaStore.Audio.Media.ALBUM,
      MediaStore.Audio.Media.ALBUM_ID,
      MediaStore.Audio.Media.ARTIST_ID,
      MediaStore.Audio.Media.DURATION,
      MediaStore.Audio.Media.TRACK,
    )
    val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0 AND ${MediaStore.Audio.Media.DURATION} >= ?"
    try {
      context.contentResolver.query(
        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
        projection,
        selection,
        arrayOf(MIN_DURATION_MS.toString()),
        "${MediaStore.Audio.Media.TITLE} COLLATE NOCASE ASC",
      )?.use { c ->
        val id = c.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
        val title = c.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
        val artist = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
        val album = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
        val albumId = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID)
        val artistId = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST_ID)
        val duration = c.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
        val track = c.getColumnIndexOrThrow(MediaStore.Audio.Media.TRACK)
        while (c.moveToNext()) {
          out.add(
            Song(
              id = c.getLong(id),
              title = c.getString(title)?.takeIf { it.isNotBlank() } ?: "—",
              artist = c.getString(artist)?.takeIf { it.isNotBlank() && it != MediaStore.UNKNOWN_STRING },
              album = c.getString(album)?.takeIf { it.isNotBlank() },
              albumId = c.getLong(albumId),
              artistId = c.getLong(artistId),
              durationMs = c.getLong(duration),
              track = c.getInt(track) % 1000, // stored as disc*1000 + track
            ),
          )
        }
      }
    } catch (e: SecurityException) {
      return emptyList()
    }
    cache = out
    cachedAt = now
    return out
  }

  fun song(context: Context, id: Long): Song? = songs(context).firstOrNull { it.id == id }

  fun albums(context: Context): List<Album> =
    songs(context).groupBy { it.albumId }.map { (id, list) ->
      Album(id, list.first().album ?: "—", list.mapNotNull { it.artist }.groupingBy { it }.eachCount().maxByOrNull { it.value }?.key, list.size)
    }.sortedBy { it.title.lowercase() }

  fun artists(context: Context): List<Artist> =
    songs(context).filter { it.artist != null }.groupBy { it.artistId }.map { (id, list) ->
      Artist(id, list.first().artist!!, list.size)
    }.sortedBy { it.name.lowercase() }

  fun albumSongs(context: Context, albumId: Long): List<Song> =
    songs(context).filter { it.albumId == albumId }.sortedWith(compareBy({ it.track }, { it.title.lowercase() }))

  fun artistSongs(context: Context, artistId: Long): List<Song> =
    songs(context).filter { it.artistId == artistId }.sortedWith(compareBy({ it.album?.lowercase() ?: "" }, { it.track }, { it.title.lowercase() }))

  fun albumCover(context: Context, albumId: Long): Bitmap? {
    if (!hasPermission(context)) return null
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val uri = ContentUris.withAppendedId(MediaStore.Audio.Albums.EXTERNAL_CONTENT_URI, albumId)
        context.contentResolver.loadThumbnail(uri, Size(CarArt.SIZE, CarArt.SIZE), null)
      } else {
        legacyAlbumArt(context, albumId)?.let { path -> BitmapFactory.decodeFile(path) }
      }
    } catch (e: Exception) {
      null
    }
  }

  @Suppress("DEPRECATION")
  private fun legacyAlbumArt(context: Context, albumId: Long): String? =
    context.contentResolver.query(
      MediaStore.Audio.Albums.EXTERNAL_CONTENT_URI,
      arrayOf(MediaStore.Audio.Albums.ALBUM_ART),
      "${MediaStore.Audio.Albums._ID} = ?",
      arrayOf(albumId.toString()),
      null,
    )?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
}
