package com.iqcarplay.device.car

import android.app.PendingIntent
import android.content.ContentResolver
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaLibraryService.LibraryParams
import androidx.media3.session.MediaLibraryService.MediaLibrarySession
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionError
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.iqcarplay.device.R

/**
 * Android Auto: radio, Holy Quran recitation, TV channel audio and favourites as a
 * media (audio) app — the category Android Auto allows while driving. Video and web
 * pages are deliberately not offered to the car.
 *
 * Content comes from the phone app's catalogue (CarCatalogStore); premium items are
 * listed and played only while the signed licence window is valid.
 */
class IqcCarService : MediaLibraryService() {
  private var session: MediaLibrarySession? = null
  private lateinit var player: ExoPlayer
  private val main = Handler(Looper.getMainLooper())

  /** mediaId → candidate URLs (primary, then backups) for the items in the current queue */
  private val urlsById = HashMap<String, List<String>>()
  private val attemptById = HashMap<String, Int>()
  private val premiumIds = HashSet<String>()
  private val searchResults = HashMap<String, List<MediaItem>>()

  private val watchdog = object : Runnable {
    override fun run() {
      enforceLicence()
      main.postDelayed(this, 30_000)
    }
  }

  override fun onCreate() {
    super.onCreate()
    player = ExoPlayer.Builder(this)
      .setAudioAttributes(
        AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(),
        true,
      )
      .setHandleAudioBecomingNoisy(true)
      .setWakeMode(C.WAKE_MODE_NETWORK)
      .build()
    // the car never shows video: TV channels play as sound only and video tracks are not decoded
    player.trackSelectionParameters =
      player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, true).build()
    player.addListener(object : Player.Listener {
      override fun onPlayerError(error: PlaybackException) {
        tryBackupUrl()
      }
    })

    val builder = MediaLibrarySession.Builder(this, player, LibraryCallback())
    packageManager.getLaunchIntentForPackage(packageName)?.let { intent ->
      builder.setSessionActivity(
        PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
      )
    }
    session = builder.build()

    CarCatalogStore.onChange = {
      searchResults.clear()
      session?.let { s ->
        val c = catalog()
        for (id in listOf(ROOT, RADIO, TV, QURAN, QURAN_FEATURED, QURAN_ALL, QURAN_RECITERS, FAVORITES)) {
          s.notifyChildrenChanged(id, children(c, id)?.size ?: 0, null)
        }
      }
      enforceLicence()
    }
    main.postDelayed(watchdog, 30_000)
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = session

  override fun onDestroy() {
    main.removeCallbacks(watchdog)
    CarCatalogStore.onChange = null
    session?.let {
      it.player.release()
      it.release()
    }
    session = null
    super.onDestroy()
  }

  // ---------------------------------------------------------------------------
  // catalogue and licence
  // ---------------------------------------------------------------------------

  private fun catalog(): CarCatalog? = CarCatalogStore.read(this)

  private fun bootCount(): Int = Settings.Global.getInt(contentResolver, Settings.Global.BOOT_COUNT, -1)

  private fun premiumAllowed(c: CarCatalog): Boolean =
    c.premiumAllowed(System.currentTimeMillis(), SystemClock.elapsedRealtime(), bootCount())

  private fun visibleStreams(list: List<CarStream>, allowed: Boolean) = list.filter { !it.premium || allowed }

  private fun quranVisible(c: CarCatalog, allowed: Boolean) =
    (!c.quranPremium || allowed) && c.chapters.isNotEmpty() && c.reciters.any { it.audio.isNotEmpty() }

  /** Stops premium playback the moment the licence window closes. */
  private fun enforceLicence() {
    val c = catalog()
    val allowed = c != null && premiumAllowed(c)
    val current = player.currentMediaItem?.mediaId ?: return
    if (current in premiumIds && !allowed) {
      player.stop()
      player.clearMediaItems()
      session?.notifyChildrenChanged(ROOT, root(c).size, null)
    }
  }

  private fun tryBackupUrl() {
    val item = player.currentMediaItem ?: return
    val urls = urlsById[item.mediaId] ?: return
    val next = (attemptById[item.mediaId] ?: 0) + 1
    if (next >= urls.size) return
    attemptById[item.mediaId] = next
    player.replaceMediaItem(player.currentMediaItemIndex, item.buildUpon().setUri(urls[next]).build())
    player.prepare()
    player.play()
  }

  // ---------------------------------------------------------------------------
  // media items
  // ---------------------------------------------------------------------------

  private fun icon(res: Int): Uri =
    Uri.Builder()
      .scheme(ContentResolver.SCHEME_ANDROID_RESOURCE)
      .authority(resources.getResourcePackageName(res))
      .appendPath(resources.getResourceTypeName(res))
      .appendPath(resources.getResourceEntryName(res))
      .build()

  private fun folder(id: String, title: String, iconRes: Int, grid: Boolean = false, subtitle: String? = null): MediaItem {
    val extras = Bundle().apply {
      putInt(CONTENT_STYLE_PLAYABLE, if (grid) STYLE_GRID else STYLE_LIST)
      putInt(CONTENT_STYLE_BROWSABLE, STYLE_LIST)
    }
    return MediaItem.Builder()
      .setMediaId(id)
      .setMediaMetadata(
        MediaMetadata.Builder()
          .setTitle(title)
          .setSubtitle(subtitle)
          .setIsBrowsable(true)
          .setIsPlayable(false)
          .setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)
          .setArtworkUri(icon(iconRes))
          .setExtras(extras)
          .build(),
      )
      .build()
  }

  private fun playable(id: String, title: String, subtitle: String?, iconRes: Int, live: Boolean, uri: String? = null): MediaItem {
    val builder = MediaItem.Builder()
      .setMediaId(id)
      .setMediaMetadata(
        MediaMetadata.Builder()
          .setTitle(title)
          .setSubtitle(subtitle)
          .setArtist(subtitle)
          .setIsBrowsable(false)
          .setIsPlayable(true)
          .setMediaType(if (live) MediaMetadata.MEDIA_TYPE_RADIO_STATION else MediaMetadata.MEDIA_TYPE_AUDIO_BOOK_CHAPTER)
          .setArtworkUri(icon(iconRes))
          .build(),
      )
    if (uri != null) builder.setUri(uri)
    return builder.build()
  }

  private fun streamItem(prefix: String, s: CarStream, c: CarCatalog, withUri: Boolean): MediaItem {
    val iconRes = if (prefix == TV_PREFIX) R.drawable.iqc_car_tv else R.drawable.iqc_car_radio
    return playable("$prefix${s.id}", s.title, s.subtitle ?: c.label("live", "Live"), iconRes, true, if (withUri) s.urls.first() else null)
  }

  private fun surahItem(c: CarCatalog, r: CarReciter, n: Int, withUri: Boolean): MediaItem? {
    val url = r.audio[n] ?: return null
    val ch = c.chapter(n)
    val title = ch?.title ?: n.toString()
    return playable("$QURAN_PREFIX${r.id}/$n", title, r.name, R.drawable.iqc_car_quran, false, if (withUri) url else null)
  }

  private fun root(c: CarCatalog?): List<MediaItem> {
    if (c == null) return listOf(folder(SETUP, "IQ CarPlay", R.drawable.iqc_car_phone, subtitle = "افتح IQ CarPlay على الهاتف"))
    val allowed = premiumAllowed(c)
    val items = mutableListOf<MediaItem>()
    if (visibleStreams(c.radio, allowed).isNotEmpty()) items.add(folder(RADIO, c.label("radio", "Radio"), R.drawable.iqc_car_radio, grid = true))
    if (quranVisible(c, allowed)) items.add(folder(QURAN, c.label("quran", "Holy Quran"), R.drawable.iqc_car_quran))
    if (visibleStreams(c.tv, allowed).isNotEmpty()) items.add(folder(TV, c.label("tv", "Live TV audio"), R.drawable.iqc_car_tv, grid = true))
    if (favorites(c, allowed).isNotEmpty() && items.size < 4) items.add(folder(FAVORITES, c.label("favorites", "Favourites"), R.drawable.iqc_car_favorite))
    if (!allowed && items.size < 4) {
      items.add(folder(LOCKED, c.label("locked", "Subscription ended"), R.drawable.iqc_car_lock, subtitle = c.label("locked_body", "Renew from the phone")))
    }
    return items
  }

  private fun favorites(c: CarCatalog, allowed: Boolean): List<MediaItem> = c.favorites.mapNotNull { f ->
    when (f.kind) {
      "radio" -> c.radio.firstOrNull { it.id == f.id && (!it.premium || allowed) }?.let { streamItem(RADIO_PREFIX, it, c, false) }
      "channel" -> c.tv.firstOrNull { it.id == f.id && (!it.premium || allowed) }?.let { streamItem(TV_PREFIX, it, c, false) }
      "surah" -> {
        val n = f.id.toIntOrNull()
        val r = c.reciter(null)
        if (n != null && r != null && (!c.quranPremium || allowed)) surahItem(c, r, n, false) else null
      }
      else -> null
    }
  }

  private fun children(c: CarCatalog?, parentId: String): List<MediaItem>? {
    if (parentId == ROOT) return root(c)
    if (c == null) return emptyList()
    val allowed = premiumAllowed(c)
    return when {
      parentId == RADIO -> visibleStreams(c.radio, allowed).map { streamItem(RADIO_PREFIX, it, c, false) }
      parentId == TV -> visibleStreams(c.tv, allowed).map { streamItem(TV_PREFIX, it, c, false) }
      parentId == FAVORITES -> favorites(c, allowed)
      parentId == LOCKED || parentId == SETUP -> emptyList()
      !quranVisible(c, allowed) && parentId.startsWith(QURAN) -> emptyList()
      parentId == QURAN -> listOfNotNull(
        if (c.featured.isNotEmpty()) folder(QURAN_FEATURED, c.label("featured", "Featured"), R.drawable.iqc_car_star) else null,
        folder(QURAN_ALL, c.label("all_surahs", "All surahs"), R.drawable.iqc_car_list, subtitle = c.reciter(null)?.name),
        if (c.reciters.count { it.audio.isNotEmpty() } > 1) folder(QURAN_RECITERS, c.label("reciters", "Reciters"), R.drawable.iqc_car_person) else null,
      )
      parentId == QURAN_FEATURED -> c.reciter(null)?.let { r -> c.featured.mapNotNull { surahItem(c, r, it, false) } } ?: emptyList()
      parentId == QURAN_ALL -> c.reciter(null)?.let { r -> c.chapters.mapNotNull { surahItem(c, r, it.n, false) } } ?: emptyList()
      parentId == QURAN_RECITERS -> c.reciters.filter { it.audio.isNotEmpty() }.map {
        folder("$QURAN_RECITER_PREFIX${it.id}", it.name, R.drawable.iqc_car_person)
      }
      parentId.startsWith(QURAN_RECITER_PREFIX) -> {
        val r = c.reciters.firstOrNull { it.id == parentId.removePrefix(QURAN_RECITER_PREFIX) } ?: return emptyList()
        c.chapters.mapNotNull { surahItem(c, r, it.n, false) }
      }
      else -> null
    }
  }

  /** A playable item with its URL, plus the queue it belongs to (so next/previous work in the car). */
  private fun resolve(c: CarCatalog, mediaId: String): Pair<List<MediaItem>, Int>? {
    val allowed = premiumAllowed(c)
    fun streams(prefix: String, list: List<CarStream>): Pair<List<MediaItem>, Int>? {
      val visible = visibleStreams(list, allowed)
      val index = visible.indexOfFirst { "$prefix${it.id}" == mediaId }
      if (index < 0) return null
      visible.forEach { s ->
        urlsById["$prefix${s.id}"] = s.urls
        if (s.premium) premiumIds.add("$prefix${s.id}")
      }
      return visible.map { streamItem(prefix, it, c, true) } to index
    }
    return when {
      mediaId.startsWith(RADIO_PREFIX) -> streams(RADIO_PREFIX, c.radio)
      mediaId.startsWith(TV_PREFIX) -> streams(TV_PREFIX, c.tv)
      mediaId.startsWith(QURAN_PREFIX) -> {
        if (!quranVisible(c, allowed)) return null
        val parts = mediaId.removePrefix(QURAN_PREFIX).split("/")
        val r = c.reciters.firstOrNull { it.id == parts.getOrNull(0) } ?: return null
        val n = parts.getOrNull(1)?.toIntOrNull() ?: return null
        val queue = c.chapters.mapNotNull { ch -> surahItem(c, r, ch.n, true) }
        queue.forEach { item ->
          urlsById[item.mediaId] = listOfNotNull(item.localConfiguration?.uri?.toString())
          if (c.quranPremium) premiumIds.add(item.mediaId)
        }
        val index = queue.indexOfFirst { it.mediaId == mediaId }
        if (index < 0) null else queue to index
      }
      else -> null
    }
  }

  private fun search(c: CarCatalog, query: String): List<MediaItem> {
    val q = CarCatalog.fold(query)
    if (q.isEmpty()) return emptyList()
    val allowed = premiumAllowed(c)
    val out = mutableListOf<MediaItem>()
    val number = q.filter { it.isDigit() }.toIntOrNull()
    if (quranVisible(c, allowed)) {
      val r = c.reciter(null)
      val reciterHit = c.reciters.firstOrNull { it.audio.isNotEmpty() && CarCatalog.fold(it.name).let { n -> n.isNotEmpty() && (q.contains(n) || n.contains(q)) } }
      val chosen = reciterHit ?: r
      if (chosen != null) {
        c.chapters.filter { ch ->
          (number != null && ch.n == number) || CarCatalog.fold(ch.title).let { t -> t.isNotEmpty() && (q.contains(t) || t.contains(q)) } ||
            (ch.subtitle?.let { CarCatalog.fold(it) }?.let { t -> t.isNotEmpty() && (q.contains(t) || t.contains(q)) } ?: false)
        }.take(10).mapNotNullTo(out) { surahItem(c, chosen, it.n, false) }
      }
    }
    fun matches(s: CarStream) = CarCatalog.fold(s.title).let { t -> t.isNotEmpty() && (q.contains(t) || t.contains(q)) }
    visibleStreams(c.radio, allowed).filter(::matches).mapTo(out) { streamItem(RADIO_PREFIX, it, c, false) }
    visibleStreams(c.tv, allowed).filter(::matches).mapTo(out) { streamItem(TV_PREFIX, it, c, false) }
    return out.take(30)
  }

  // ---------------------------------------------------------------------------
  // session callback
  // ---------------------------------------------------------------------------

  private inner class LibraryCallback : MediaLibrarySession.Callback {
    override fun onGetLibraryRoot(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      params: LibraryParams?,
    ): ListenableFuture<LibraryResult<MediaItem>> {
      val extras = Bundle().apply {
        putInt(CONTENT_STYLE_BROWSABLE, STYLE_LIST)
        putInt(CONTENT_STYLE_PLAYABLE, STYLE_LIST)
      }
      val rootParams = LibraryParams.Builder().setExtras(extras).build()
      return Futures.immediateFuture(LibraryResult.ofItem(folder(ROOT, "IQ CarPlay", R.drawable.iqc_car_radio), rootParams))
    }

    override fun onGetChildren(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      parentId: String,
      page: Int,
      pageSize: Int,
      params: LibraryParams?,
    ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
      val list = children(catalog(), parentId)
        ?: return Futures.immediateFuture(LibraryResult.ofError(SessionError.ERROR_BAD_VALUE))
      val from = (page.toLong() * pageSize).coerceAtMost(list.size.toLong()).toInt()
      val to = (from.toLong() + pageSize).coerceAtMost(list.size.toLong()).toInt()
      return Futures.immediateFuture(LibraryResult.ofItemList(list.subList(from, to), params))
    }

    override fun onGetItem(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      mediaId: String,
    ): ListenableFuture<LibraryResult<MediaItem>> {
      val c = catalog() ?: return Futures.immediateFuture(LibraryResult.ofError(SessionError.ERROR_BAD_VALUE))
      val hit = resolve(c, mediaId)?.let { (queue, index) -> queue[index] }
        ?: return Futures.immediateFuture(LibraryResult.ofError(SessionError.ERROR_BAD_VALUE))
      return Futures.immediateFuture(LibraryResult.ofItem(hit, null))
    }

    override fun onSearch(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      query: String,
      params: LibraryParams?,
    ): ListenableFuture<LibraryResult<Void>> {
      val results = catalog()?.let { search(it, query) } ?: emptyList()
      searchResults[query] = results
      session.notifySearchResultChanged(browser, query, results.size, params)
      return Futures.immediateFuture(LibraryResult.ofVoid(params))
    }

    override fun onGetSearchResult(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      query: String,
      page: Int,
      pageSize: Int,
      params: LibraryParams?,
    ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
      val list = searchResults[query] ?: catalog()?.let { search(it, query) } ?: emptyList()
      val from = (page.toLong() * pageSize).coerceAtMost(list.size.toLong()).toInt()
      val to = (from.toLong() + pageSize).coerceAtMost(list.size.toLong()).toInt()
      return Futures.immediateFuture(LibraryResult.ofItemList(list.subList(from, to), params))
    }

    /** The car sends only media ids (or a voice query); URLs are added here, never by the car. */
    override fun onSetMediaItems(
      mediaSession: MediaSession,
      controller: MediaSession.ControllerInfo,
      mediaItems: MutableList<MediaItem>,
      startIndex: Int,
      startPositionMs: Long,
    ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
      val c = catalog() ?: return Futures.immediateFailedFuture(UnsupportedOperationException("no catalogue"))
      val requested = mediaItems.getOrNull(startIndex.coerceAtLeast(0)) ?: mediaItems.firstOrNull()
        ?: return Futures.immediateFailedFuture(UnsupportedOperationException("empty"))
      var id = requested.mediaId
      if (id.isEmpty()) {
        val query = requested.requestMetadata.searchQuery ?: ""
        id = search(c, query).firstOrNull()?.mediaId ?: ""
      }
      val resolved = resolve(c, id) ?: return Futures.immediateFailedFuture(UnsupportedOperationException("not available"))
      attemptById.clear()
      return Futures.immediateFuture(MediaSession.MediaItemsWithStartPosition(resolved.first, resolved.second, C.TIME_UNSET))
    }

    override fun onAddMediaItems(
      mediaSession: MediaSession,
      controller: MediaSession.ControllerInfo,
      mediaItems: MutableList<MediaItem>,
    ): ListenableFuture<MutableList<MediaItem>> {
      val c = catalog() ?: return Futures.immediateFailedFuture(UnsupportedOperationException("no catalogue"))
      val out = mutableListOf<MediaItem>()
      for (item in mediaItems) {
        val resolved = resolve(c, item.mediaId) ?: continue
        out.add(resolved.first[resolved.second])
      }
      return Futures.immediateFuture(out)
    }
  }

  companion object {
    private const val ROOT = "root"
    private const val SETUP = "setup"
    private const val LOCKED = "locked"
    private const val RADIO = "radio"
    private const val TV = "tv"
    private const val FAVORITES = "fav"
    private const val QURAN = "quran"
    private const val QURAN_FEATURED = "quran:featured"
    private const val QURAN_ALL = "quran:all"
    private const val QURAN_RECITERS = "quran:reciters"
    private const val QURAN_RECITER_PREFIX = "quran:reciter:"
    private const val RADIO_PREFIX = "radio/"
    private const val TV_PREFIX = "tv/"
    private const val QURAN_PREFIX = "quran/"

    // Android Auto content-style hints (documented string keys; Media3's constants are @UnstableApi)
    private const val CONTENT_STYLE_BROWSABLE = "android.media.browse.CONTENT_STYLE_BROWSABLE_HINT"
    private const val CONTENT_STYLE_PLAYABLE = "android.media.browse.CONTENT_STYLE_PLAYABLE_HINT"
    private const val STYLE_LIST = 1
    private const val STYLE_GRID = 2
  }
}
