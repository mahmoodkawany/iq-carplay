package com.iqcarplay.device.car

import android.app.PendingIntent
import android.content.ContentResolver
import android.database.ContentObserver
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.MediaStore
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
import com.google.common.util.concurrent.FutureCallback
import com.google.common.util.concurrent.MoreExecutors
import com.google.common.util.concurrent.SettableFuture
import com.iqcarplay.device.R
import com.iqcarplay.device.faith.AudioCache
import com.iqcarplay.device.faith.FaithConfig
import com.iqcarplay.device.faith.FaithStore
import com.iqcarplay.device.faith.WeatherFetch
import java.io.File
import java.security.MessageDigest

/**
 * Android Auto: every IQ CarPlay service the car allows while driving — Holy Quran, radio,
 * TV channel audio, the phone's own music, favourites and recently played — as a media
 * (audio) app. Video and web pages are deliberately not offered to the car.
 *
 * Layout: up to four tabs chosen in the phone's settings (default Home, Quran, Radio, My
 * music). "Home" shows "Continue listening" and a tile for every service. All artwork is
 * drawn on the phone in the chosen theme (CarArt, served by CarArtProvider).
 *
 * Content comes from the phone app's catalogue (CarCatalogStore); premium items (and the
 * music player) are listed and played only while the signed licence window is valid.
 */
class IqcCarService : MediaLibraryService() {
  private var session: MediaLibrarySession? = null
  private lateinit var player: ExoPlayer
  private val main = Handler(Looper.getMainLooper())
  private var musicObserver: ContentObserver? = null
  private lateinit var speaker: NewsSpeaker
  @Volatile private var rootLimit = 4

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
    speaker = NewsSpeaker(this)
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

      override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
        val id = mediaItem?.mediaId?.takeIf { it.isNotEmpty() } ?: return
        CarRecents.add(this@IqcCarService, recentKey(id))
        session?.notifyChildrenChanged(RECENT, Int.MAX_VALUE, null)
        session?.notifyChildrenChanged(HOME, Int.MAX_VALUE, null)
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
      notifyEverything()
      enforceLicence()
    }
    musicObserver = object : ContentObserver(main) {
      override fun onChange(selfChange: Boolean) {
        LocalMusic.invalidate()
        searchResults.clear()
        for (id in listOf(MUSIC, MUSIC_SONGS, MUSIC_ALBUMS, MUSIC_ARTISTS, HOME, RECENT)) {
          session?.notifyChildrenChanged(id, Int.MAX_VALUE, null)
        }
      }
    }.also {
      try {
        contentResolver.registerContentObserver(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, true, it)
      } catch (e: Exception) {
        // no music provider on this device: the music tab simply stays empty
      }
    }
    Thread { CarArt.prune(this) }.start()
    main.postDelayed(watchdog, 30_000)
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = session

  override fun onDestroy() {
    main.removeCallbacks(watchdog)
    speaker.shutdown()
    CarCatalogStore.onChange = null
    musicObserver?.let { contentResolver.unregisterContentObserver(it) }
    musicObserver = null
    session?.let {
      it.player.release()
      it.release()
    }
    session = null
    super.onDestroy()
  }

  private fun notifyEverything() {
    val s = session ?: return
    for (id in listOf(ROOT, HOME, RADIO, TV, NEWS, QURAN, QURAN_ALL, QURAN_RECITERS, QURAN_FEATURED, FAVORITES, RECENT, MUSIC, MUSIC_SONGS, MUSIC_ALBUMS, MUSIC_ARTISTS)) {
      s.notifyChildrenChanged(id, Int.MAX_VALUE, null)
    }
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

  /** The phone's music is part of the subscription, like the other premium services. */
  private fun musicVisible(allowed: Boolean) = allowed

  /** Stops premium playback the moment the licence window closes. */
  private fun enforceLicence() {
    val c = catalog()
    val allowed = c != null && premiumAllowed(c)
    val current = player.currentMediaItem?.mediaId ?: return
    if (current in premiumIds && !allowed) {
      player.stop()
      player.clearMediaItems()
      notifyEverything()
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
  // artwork
  // ---------------------------------------------------------------------------

  /** Monochrome glyph from resources (tab icons). */
  private fun icon(res: Int): Uri =
    Uri.Builder()
      .scheme(ContentResolver.SCHEME_ANDROID_RESOURCE)
      .authority(resources.getResourcePackageName(res))
      .appendPath(resources.getResourceTypeName(res))
      .appendPath(resources.getResourceEntryName(res))
      .build()

  private fun svcArt(c: CarCatalog?, key: String): Uri = CarArt.uri(this, "svc", CarTheme.normalize(c?.car?.theme), key)

  private fun seedArt(c: CarCatalog, key: String, seedText: String): Uri =
    CarArt.uri(this, "seed", c.car.theme, key, CarArt.seed(seedText).toString())

  private fun surahArt(c: CarCatalog, n: Int): Uri =
    CarArt.uri(this, "surah", c.car.theme, if (c.car.latinDigits) "l" else "a", n.toString())

  private fun streamArt(c: CarCatalog, kind: String, s: CarStream): Uri {
    val logo = s.logo
    return if (c.car.logos && logo != null) CarArt.uri(this, "logo", c.car.theme, kind, s.id, CarArt.hash(logo))
    else seedArt(c, kind, s.id)
  }

  private fun albumArt(c: CarCatalog, albumId: Long): Uri = CarArt.uri(this, "album", c.car.theme, albumId.toString())

  private fun newsArt(c: CarCatalog, n: CarNews): Uri {
    val logo = n.logo
    return if (c.car.logos && logo != null) CarArt.uri(this, "logo", c.car.theme, "news", n.id, CarArt.hash(logo))
    else seedArt(c, "news", n.id)
  }

  // ---------------------------------------------------------------------------
  // media items
  // ---------------------------------------------------------------------------

  private fun hints(group: String? = null, browsable: Int? = null, playable: Int? = null): Bundle = Bundle().apply {
    if (group != null) putString(GROUP_TITLE, group)
    if (browsable != null) putInt(CONTENT_STYLE_BROWSABLE, browsable)
    if (playable != null) putInt(CONTENT_STYLE_PLAYABLE, playable)
  }

  private fun folder(
    id: String,
    title: String,
    art: Uri,
    subtitle: String? = null,
    group: String? = null,
    browsable: Int = STYLE_LIST,
    playable: Int = STYLE_LIST,
    type: Int = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED,
  ): MediaItem = MediaItem.Builder()
    .setMediaId(id)
    .setMediaMetadata(
      MediaMetadata.Builder()
        .setTitle(title)
        .setSubtitle(subtitle)
        .setIsBrowsable(true)
        .setIsPlayable(false)
        .setMediaType(type)
        .setArtworkUri(art)
        .setExtras(hints(group, browsable, playable))
        .build(),
    )
    .build()

  private fun playable(
    id: String,
    title: String,
    subtitle: String?,
    art: Uri,
    type: Int,
    uri: String? = null,
    group: String? = null,
    album: String? = null,
  ): MediaItem {
    val builder = MediaItem.Builder()
      .setMediaId(id)
      .setMediaMetadata(
        MediaMetadata.Builder()
          .setTitle(title)
          .setSubtitle(subtitle)
          .setArtist(subtitle)
          .setAlbumTitle(album)
          .setIsBrowsable(false)
          .setIsPlayable(true)
          .setMediaType(type)
          .setArtworkUri(art)
          .setExtras(hints(group))
          .build(),
      )
    if (uri != null) builder.setUri(uri)
    return builder.build()
  }

  private fun listStyle(c: CarCatalog) = if (c.car.grid) STYLE_GRID else STYLE_LIST

  private fun newsItem(c: CarCatalog, n: CarNews, uri: String? = null): MediaItem =
    playable("$NEWS_PREFIX${n.id}", n.title, n.items.firstOrNull(), newsArt(c, n), MediaMetadata.MEDIA_TYPE_NEWS, uri)

  /** The travel prayer, when the admin uploaded a recording (played from the phone's copy). */
  private fun duaItem(c: CarCatalog?, group: String? = null, withUri: Boolean = false): MediaItem? {
    val cfg = FaithStore.load(this) ?: return null
    val uri = AudioCache.playable(this, cfg.duaUrl) ?: return null
    return playable(DUA_ID, cfg.duaTitle, "IQ CarPlay", svcArt(c, "dua"), MediaMetadata.MEDIA_TYPE_MUSIC, if (withUri) uri.toString() else null, group)
  }

  /** What the phone reads aloud for one website: its name, then each headline. */
  private fun bulletin(c: CarCatalog, n: CarNews): String = buildString {
    append(c.label("news_intro", "{source}").replace("{source}", n.title)).append('\n')
    for (h in n.items) append(h.trimEnd('.', ' ', '\u06D4')).append(".\n")
    append(c.label("news_outro", ""))
  }

  private fun textKey(text: String): String =
    MessageDigest.getInstance("SHA-1").digest(text.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }.take(24)

  /** Speaks the bulletin to a file first, then hands the car a normal audio track. */
  private fun newsQueue(c: CarCatalog, mediaId: String): ListenableFuture<MediaItem>? {
    val n = c.news.firstOrNull { "$NEWS_PREFIX${it.id}" == mediaId } ?: return null
    val text = bulletin(c, n)
    return Futures.transform<File?, MediaItem>(
      speaker.speakToFile(textKey(text), text),
      { file ->
        if (file == null) throw UnsupportedOperationException(c.label("tts_missing", "No Arabic voice on the phone"))
        newsItem(c, n, Uri.fromFile(file).toString())
      },
      MoreExecutors.directExecutor(),
    )
  }

  private fun weatherTile(c: CarCatalog?, cfg: FaithConfig, uri: String?, group: String? = null): MediaItem =
    playable(WEATHER_ID, cfg.weatherTitle, cfg.weatherCity ?: "IQ CarPlay", svcArt(c, "weather"), MediaMetadata.MEDIA_TYPE_NEWS, uri, group)

  /** Today's weather sentence from our server, spoken to a file by the phone. */
  private fun weatherItem(): ListenableFuture<MediaItem>? {
    val cfg = FaithStore.load(this) ?: return null
    val url = cfg.weatherUrl ?: return null
    val result = SettableFuture.create<MediaItem>()
    Thread {
      val speech = WeatherFetch.speech(url)
      main.post {
        if (speech == null) {
          result.setException(UnsupportedOperationException("weather unavailable"))
          return@post
        }
        Futures.addCallback(
          speaker.speakToFile(textKey(speech), speech),
          object : FutureCallback<File?> {
            override fun onSuccess(file: File?) {
              if (file == null) result.setException(UnsupportedOperationException(catalog()?.label("tts_missing", "No Arabic voice") ?: "No Arabic voice"))
              else result.set(weatherTile(catalog(), cfg, Uri.fromFile(file).toString()))
            }

            override fun onFailure(t: Throwable) {
              result.setException(t)
            }
          },
          MoreExecutors.directExecutor(),
        )
      }
    }.start()
    return result
  }

  /**
   * Android Auto (or the car's own media centre) connected: the travel prayer, then today's
   * weather — once per trip (3 hours), and never over something the driver is listening to
   * or has paused.
   */
  private fun greetCar() {
    val cfg = FaithStore.load(this) ?: return
    val state = player.playbackState
    if (player.isPlaying || state == Player.STATE_BUFFERING) return
    if (player.mediaItemCount > 0 && state == Player.STATE_READY) return
    val dua = if (cfg.duaEnabled) duaItem(catalog(), null, true) else null
    val wantWeather = cfg.weatherEnabled && cfg.weatherUrl != null
    if (dua == null && !wantWeather) return
    val now = System.currentTimeMillis()
    if (FaithStore.duaPlayedWithin(this, now, DUA_WINDOW_MS)) return
    FaithStore.markDuaPlayed(this, now)
    attemptById.clear()
    val weather = if (wantWeather) weatherItem() else null
    if (dua != null) {
      player.setMediaItem(dua)
      player.prepare()
      player.play()
    }
    if (weather != null) {
      Futures.addCallback(
        weather,
        object : FutureCallback<MediaItem> {
          override fun onSuccess(item: MediaItem?) {
            if (item == null) return
            val current = player.currentMediaItem?.mediaId
            val st = player.playbackState
            when {
              // still the travel prayer: the weather follows it
              current == DUA_ID && st != Player.STATE_ENDED && st != Player.STATE_IDLE -> player.addMediaItem(item)
              // nothing else started meanwhile
              current == null || current == DUA_ID || st == Player.STATE_IDLE || st == Player.STATE_ENDED -> {
                player.setMediaItem(item)
                player.prepare()
                player.play()
              }
            }
          }

          override fun onFailure(t: Throwable) {}
        },
        MoreExecutors.directExecutor(),
      )
    }
  }

  private fun streamItem(prefix: String, s: CarStream, c: CarCatalog, withUri: Boolean, group: String? = null): MediaItem {
    val kind = if (prefix == TV_PREFIX) "tv" else "radio"
    return playable(
      "$prefix${s.id}", s.title, s.subtitle ?: c.label("live", "Live"), streamArt(c, kind, s),
      MediaMetadata.MEDIA_TYPE_RADIO_STATION, if (withUri) s.urls.first() else null, group,
    )
  }

  private fun surahItem(c: CarCatalog, r: CarReciter, n: Int, withUri: Boolean, group: String? = null): MediaItem? {
    val url = r.audio[n] ?: return null
    val title = c.chapter(n)?.title ?: n.toString()
    return playable("$QURAN_PREFIX${r.id}/$n", title, r.name, surahArt(c, n), MediaMetadata.MEDIA_TYPE_AUDIO_BOOK_CHAPTER, if (withUri) url else null, group)
  }

  private fun songItem(c: CarCatalog, s: Song, context: String, withUri: Boolean, group: String? = null): MediaItem =
    playable(
      "$MUSIC_PREFIX$context/${s.id}", s.title, s.artist ?: c.label("unknown_artist", "Unknown artist"), albumArt(c, s.albumId),
      MediaMetadata.MEDIA_TYPE_MUSIC, if (withUri) s.uri.toString() else null, group, s.album,
    )

  /** Streams with a heading per group (categories), kept in one block each as Android Auto requires. */
  private fun groupedStreams(prefix: String, list: List<CarStream>, c: CarCatalog): List<MediaItem> {
    val groups = list.map { it.group }.distinct()
    if (groups.size < 2) return list.map { streamItem(prefix, it, c, false) }
    val other = c.label("other", "Other")
    return groups.flatMap { g -> list.filter { it.group == g }.map { streamItem(prefix, it, c, false, g ?: other) } }
  }

  // ---------------------------------------------------------------------------
  // the tree
  // ---------------------------------------------------------------------------

  private fun tab(c: CarCatalog, key: String, allowed: Boolean): MediaItem? = when (key) {
    "home" -> folder(HOME, c.label("home", "Home"), icon(R.drawable.iqc_car_home), browsable = STYLE_GRID, playable = STYLE_GRID)
    "quran" -> if (quranVisible(c, allowed)) folder(QURAN, c.label("quran", "Holy Quran"), icon(R.drawable.iqc_car_quran), browsable = STYLE_GRID, playable = STYLE_GRID) else null
    "radio" -> if (visibleStreams(c.radio, allowed).isNotEmpty()) folder(RADIO, c.label("radio", "Radio"), icon(R.drawable.iqc_car_radio), playable = listStyle(c)) else null
    "tv" -> if (visibleStreams(c.tv, allowed).isNotEmpty()) folder(TV, c.label("tv", "Live TV audio"), icon(R.drawable.iqc_car_tv), playable = listStyle(c)) else null
    "music" -> if (musicVisible(allowed)) folder(MUSIC, c.label("music", "My music"), icon(R.drawable.iqc_car_music), browsable = STYLE_GRID, playable = STYLE_GRID) else null
    "news" -> if (c.news.isNotEmpty()) folder(NEWS, c.label("news", "News"), icon(R.drawable.iqc_car_news), playable = listStyle(c)) else null
    "favorites" -> if (favorites(c, allowed).isNotEmpty()) folder(FAVORITES, c.label("favorites", "Favourites"), icon(R.drawable.iqc_car_favorite), playable = listStyle(c)) else null
    "recent" -> if (recents(c, allowed).isNotEmpty()) folder(RECENT, c.label("recent", "Recently played"), icon(R.drawable.iqc_car_recent), playable = listStyle(c)) else null
    else -> null
  }

  private fun root(c: CarCatalog?): List<MediaItem> {
    if (c == null) return listOf(folder(SETUP, "IQ CarPlay", icon(R.drawable.iqc_car_phone), subtitle = "افتح IQ CarPlay على الهاتف"))
    val allowed = premiumAllowed(c)
    val limit = rootLimit.coerceIn(1, 4)
    val items = mutableListOf<MediaItem>()
    // the chosen tabs first, then the defaults fill any tab that has nothing to show
    for (key in (c.car.tabs + CarPrefs.ALL_TABS).distinct()) {
      if (items.size >= limit) break
      tab(c, key, allowed)?.let { items.add(it) }
    }
    if (!allowed) {
      val locked = folder(LOCKED, c.label("locked", "Subscription ended"), icon(R.drawable.iqc_car_lock), subtitle = c.label("locked_body", "Renew from the phone"))
      if (items.size >= limit) items[items.size - 1] = locked else items.add(locked)
    }
    return items
  }

  private fun home(c: CarCatalog, allowed: Boolean): List<MediaItem> {
    val out = mutableListOf<MediaItem>()
    val continueGroup = c.label("continue", "Continue listening")
    out.addAll(recents(c, allowed, continueGroup).take(6))

    val services = c.label("services", "Services")
    fun tile(id: String, labelKey: String, fallback: String, art: String, subtitle: String? = null, playableStyle: Int = listStyle(c), browsableStyle: Int = STYLE_LIST) =
      folder(id, c.label(labelKey, fallback), svcArt(c, art), subtitle, services, browsableStyle, playableStyle)

    if (quranVisible(c, allowed)) out.add(tile(QURAN, "quran", "Holy Quran", "quran", c.reciter(null)?.name, STYLE_GRID, STYLE_GRID))
    if (visibleStreams(c.radio, allowed).isNotEmpty()) out.add(tile(RADIO, "radio", "Radio", "radio"))
    if (visibleStreams(c.tv, allowed).isNotEmpty()) out.add(tile(TV, "tv", "Live TV audio", "tv"))
    if (musicVisible(allowed)) out.add(tile(MUSIC, "music", "My music", "music", null, STYLE_GRID, STYLE_GRID))
    if (c.news.isNotEmpty()) out.add(tile(NEWS, "news", "News", "news"))
    duaItem(c, services)?.let { out.add(it) }
    FaithStore.load(this)?.takeIf { it.weatherUrl != null }?.let { out.add(weatherTile(c, it, null, services)) }
    if (favorites(c, allowed).isNotEmpty()) out.add(tile(FAVORITES, "favorites", "Favourites", "favorites"))
    if (recents(c, allowed).isNotEmpty()) out.add(tile(RECENT, "recent", "Recently played", "recent"))
    if (quranVisible(c, allowed) && c.featured.isNotEmpty()) out.add(tile(QURAN_FEATURED, "featured", "Featured surahs", "featured", null, STYLE_GRID))
    if (!allowed) out.add(folder(LOCKED, c.label("locked", "Subscription ended"), svcArt(c, "locked"), c.label("locked_body", "Renew from the phone"), services))
    return out
  }

  private fun favorites(c: CarCatalog, allowed: Boolean): List<MediaItem> = c.favorites.mapNotNull { f ->
    when (f.kind) {
      "radio" -> c.radio.firstOrNull { it.id == f.id && (!it.premium || allowed) }?.let { streamItem(RADIO_PREFIX, it, c, false) }
      "channel" -> c.tv.firstOrNull { it.id == f.id && (!it.premium || allowed) }?.let { streamItem(TV_PREFIX, it, c, false) }
      "surah" -> {
        val n = f.id.toIntOrNull()
        val r = c.reciter(null)
        if (n != null && r != null && quranVisible(c, allowed)) surahItem(c, r, n, false) else null
      }
      else -> null
    }
  }

  /** Recently played items that can still be played, newest first. */
  private fun recents(c: CarCatalog, allowed: Boolean, group: String? = null): List<MediaItem> =
    CarRecents.list(this).mapNotNull { id -> itemFor(c, allowed, id, group) }.distinctBy { it.mediaId }

  private fun itemFor(c: CarCatalog, allowed: Boolean, id: String, group: String?): MediaItem? = when {
    id.startsWith(RADIO_PREFIX) -> visibleStreams(c.radio, allowed).firstOrNull { "$RADIO_PREFIX${it.id}" == id }?.let { streamItem(RADIO_PREFIX, it, c, false, group) }
    id.startsWith(TV_PREFIX) -> visibleStreams(c.tv, allowed).firstOrNull { "$TV_PREFIX${it.id}" == id }?.let { streamItem(TV_PREFIX, it, c, false, group) }
    id.startsWith(QURAN_PREFIX) -> {
      val parts = id.removePrefix(QURAN_PREFIX).split("/")
      val r = c.reciters.firstOrNull { it.id == parts.getOrNull(0) }
      val n = parts.getOrNull(1)?.toIntOrNull()
      if (r != null && n != null && quranVisible(c, allowed)) surahItem(c, r, n, false, group) else null
    }
    id.startsWith(MUSIC_PREFIX) && musicVisible(allowed) -> {
      id.substringAfterLast('/').toLongOrNull()?.let { LocalMusic.song(this, it) }?.let { songItem(c, it, "s", false, group) }
    }
    else -> null
  }

  /** Recents keep one entry per song whatever list it was played from. */
  private fun recentKey(id: String): String =
    if (id.startsWith(MUSIC_PREFIX)) "${MUSIC_PREFIX}s/${id.substringAfterLast('/')}" else id

  private fun music(c: CarCatalog): List<MediaItem> {
    if (!LocalMusic.hasPermission(this)) {
      return listOf(folder(MUSIC_NOTICE, c.label("music_permission", "Allow access to your music"), svcArt(c, "music"), c.label("music_permission_body", "Open IQ CarPlay on the phone")))
    }
    val songs = LocalMusic.songs(this)
    if (songs.isEmpty()) return listOf(folder(MUSIC_NOTICE, c.label("no_music", "No music on the phone"), svcArt(c, "music")))
    val group = c.label("music", "My music")
    return listOf(
      playable(MUSIC_SHUFFLE, c.label("shuffle", "Shuffle all"), "${songs.size} ♪", svcArt(c, "shuffle"), MediaMetadata.MEDIA_TYPE_PLAYLIST, group = group),
      folder(MUSIC_SONGS, c.label("songs", "Songs"), svcArt(c, "songs"), group = group, playable = STYLE_LIST),
      folder(MUSIC_ALBUMS, c.label("albums", "Albums"), svcArt(c, "albums"), group = group, browsable = listStyle(c), type = MediaMetadata.MEDIA_TYPE_FOLDER_ALBUMS),
      folder(MUSIC_ARTISTS, c.label("artists", "Artists"), svcArt(c, "artists"), group = group, browsable = STYLE_LIST, type = MediaMetadata.MEDIA_TYPE_FOLDER_ARTISTS),
    )
  }

  private fun children(c: CarCatalog?, parentId: String): List<MediaItem>? {
    if (parentId == ROOT) return root(c)
    if (c == null) return emptyList()
    val allowed = premiumAllowed(c)
    return when {
      parentId == HOME -> home(c, allowed)
      parentId == RADIO -> groupedStreams(RADIO_PREFIX, visibleStreams(c.radio, allowed), c)
      parentId == TV -> groupedStreams(TV_PREFIX, visibleStreams(c.tv, allowed), c)
      parentId == FAVORITES -> favorites(c, allowed)
      parentId == RECENT -> recents(c, allowed)
      parentId == NEWS -> c.news.map { newsItem(c, it) }
      parentId == LOCKED || parentId == SETUP || parentId == MUSIC_NOTICE -> emptyList()

      parentId.startsWith(MUSIC) && !musicVisible(allowed) -> emptyList()
      parentId == MUSIC -> music(c)
      parentId == MUSIC_SONGS -> LocalMusic.songs(this).map { songItem(c, it, "s", false) }
      parentId == MUSIC_ALBUMS -> LocalMusic.albums(this).map {
        folder("$MUSIC_ALBUM${it.id}", it.title, albumArt(c, it.id), it.artist, playable = STYLE_LIST, type = MediaMetadata.MEDIA_TYPE_ALBUM)
      }
      parentId == MUSIC_ARTISTS -> LocalMusic.artists(this).map {
        folder("$MUSIC_ARTIST${it.id}", it.name, seedArt(c, "artists", it.id.toString()), "${it.songs} ♪", playable = STYLE_LIST, type = MediaMetadata.MEDIA_TYPE_ARTIST)
      }
      parentId.startsWith(MUSIC_ALBUM) -> parentId.removePrefix(MUSIC_ALBUM).toLongOrNull()?.let { id ->
        LocalMusic.albumSongs(this, id).map { songItem(c, it, "a$id", false) }
      } ?: emptyList()
      parentId.startsWith(MUSIC_ARTIST) -> parentId.removePrefix(MUSIC_ARTIST).toLongOrNull()?.let { id ->
        LocalMusic.artistSongs(this, id).map { songItem(c, it, "r$id", false) }
      } ?: emptyList()

      !quranVisible(c, allowed) && parentId.startsWith(QURAN) -> emptyList()
      parentId == QURAN -> {
        val r = c.reciter(null)
        val featured = c.label("featured", "Featured")
        val browse = c.label("browse", "Browse")
        val tiles = if (r == null) emptyList() else c.featured.mapNotNull { surahItem(c, r, it, false, featured) }
        tiles + listOfNotNull(
          folder(QURAN_ALL, c.label("all_surahs", "All surahs"), svcArt(c, "all_surahs"), r?.name, browse, playable = listStyle(c)),
          if (c.reciters.count { it.audio.isNotEmpty() } > 1) folder(QURAN_RECITERS, c.label("reciters", "Reciters"), svcArt(c, "reciters"), null, browse, browsable = STYLE_GRID) else null,
        )
      }
      parentId == QURAN_FEATURED -> c.reciter(null)?.let { r -> c.featured.mapNotNull { surahItem(c, r, it, false) } } ?: emptyList()
      parentId == QURAN_ALL -> c.reciter(null)?.let { r -> c.chapters.mapNotNull { surahItem(c, r, it.n, false) } } ?: emptyList()
      parentId == QURAN_RECITERS -> c.reciters.filter { it.audio.isNotEmpty() }.map {
        folder("$QURAN_RECITER_PREFIX${it.id}", it.name, seedArt(c, "reciters", it.id), playable = listStyle(c))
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
    fun songs(list: List<Song>, context: String, start: Int): Pair<List<MediaItem>, Int>? {
      if (list.isEmpty() || start !in list.indices) return null
      // a window around the chosen song keeps very large libraries quick
      val from = (start - 200).coerceAtLeast(0)
      val to = (start + 800).coerceAtMost(list.size)
      val queue = list.subList(from, to).map { songItem(c, it, context, true) }
      queue.forEach { item ->
        urlsById[item.mediaId] = listOfNotNull(item.localConfiguration?.uri?.toString())
        premiumIds.add(item.mediaId)
      }
      return queue to (start - from)
    }
    return when {
      mediaId == DUA_ID -> duaItem(c, null, true)?.let { listOf(it) to 0 }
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
      mediaId == MUSIC_SHUFFLE -> {
        if (!musicVisible(allowed)) return null
        songs(LocalMusic.songs(this).shuffled().take(1000), "s", 0)
      }
      mediaId.startsWith(MUSIC_PREFIX) -> {
        if (!musicVisible(allowed)) return null
        val parts = mediaId.removePrefix(MUSIC_PREFIX).split("/")
        val context = parts.getOrNull(0) ?: return null
        val songId = parts.getOrNull(1)?.toLongOrNull() ?: return null
        val list = when {
          context == "s" -> LocalMusic.songs(this)
          context.startsWith("a") -> context.drop(1).toLongOrNull()?.let { LocalMusic.albumSongs(this, it) } ?: return null
          context.startsWith("r") -> context.drop(1).toLongOrNull()?.let { LocalMusic.artistSongs(this, it) } ?: return null
          else -> return null
        }
        songs(list, context, list.indexOfFirst { it.id == songId })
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
    fun hit(text: String?) = text?.let { CarCatalog.fold(it) }?.let { t -> t.isNotEmpty() && (q.contains(t) || t.contains(q)) } ?: false
    if (quranVisible(c, allowed)) {
      val r = c.reciter(null)
      val reciterHit = c.reciters.firstOrNull { it.audio.isNotEmpty() && hit(it.name) }
      val chosen = reciterHit ?: r
      if (chosen != null) {
        c.chapters.filter { ch -> (number != null && ch.n == number) || hit(ch.title) || hit(ch.subtitle) }
          .take(10).mapNotNullTo(out) { surahItem(c, chosen, it.n, false) }
      }
    }
    visibleStreams(c.radio, allowed).filter { hit(it.title) }.mapTo(out) { streamItem(RADIO_PREFIX, it, c, false) }
    visibleStreams(c.tv, allowed).filter { hit(it.title) }.mapTo(out) { streamItem(TV_PREFIX, it, c, false) }
    if (musicVisible(allowed)) {
      LocalMusic.songs(this).filter { hit(it.title) || hit(it.artist) || hit(it.album) }.take(15).mapTo(out) { songItem(c, it, "s", false) }
    }
    return out.take(40)
  }

  // ---------------------------------------------------------------------------
  // session callback
  // ---------------------------------------------------------------------------

  private inner class LibraryCallback : MediaLibrarySession.Callback {
    override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult {
      if (controller.packageName in CAR_HOSTS) main.postDelayed({ greetCar() }, 1500)
      return super.onConnect(session, controller)
    }

    override fun onGetLibraryRoot(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      params: LibraryParams?,
    ): ListenableFuture<LibraryResult<MediaItem>> {
      params?.extras?.getInt(ROOT_CHILDREN_LIMIT, 4)?.takeIf { it > 0 }?.let { rootLimit = it }
      val extras = Bundle().apply {
        putInt(CONTENT_STYLE_BROWSABLE, STYLE_GRID)
        putInt(CONTENT_STYLE_PLAYABLE, STYLE_GRID)
      }
      val rootParams = LibraryParams.Builder().setExtras(extras).build()
      return Futures.immediateFuture(LibraryResult.ofItem(folder(ROOT, "IQ CarPlay", icon(R.drawable.iqc_car_home)), rootParams))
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
      if (mediaId.startsWith(NEWS_PREFIX)) {
        val n = c.news.firstOrNull { "$NEWS_PREFIX${it.id}" == mediaId }
          ?: return Futures.immediateFuture(LibraryResult.ofError(SessionError.ERROR_BAD_VALUE))
        return Futures.immediateFuture(LibraryResult.ofItem(newsItem(c, n), null))
      }
      if (mediaId == WEATHER_ID) {
        val cfg = FaithStore.load(this@IqcCarService)?.takeIf { it.weatherUrl != null }
          ?: return Futures.immediateFuture(LibraryResult.ofError(SessionError.ERROR_BAD_VALUE))
        return Futures.immediateFuture(LibraryResult.ofItem(weatherTile(c, cfg, null), null))
      }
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
        // "play IQ CarPlay" with no words: carry on with the last thing played
        id = if (query.isBlank()) recents(c, premiumAllowed(c)).firstOrNull()?.mediaId ?: "" else search(c, query).firstOrNull()?.mediaId ?: ""
      }
      if (id == WEATHER_ID) {
        val spoken = weatherItem() ?: return Futures.immediateFailedFuture(UnsupportedOperationException("not available"))
        attemptById.clear()
        return Futures.transform<MediaItem, MediaSession.MediaItemsWithStartPosition>(
          spoken,
          { item -> MediaSession.MediaItemsWithStartPosition(listOf(item), 0, C.TIME_UNSET) },
          MoreExecutors.directExecutor(),
        )
      }
      if (id.startsWith(NEWS_PREFIX)) {
        val spoken = newsQueue(c, id) ?: return Futures.immediateFailedFuture(UnsupportedOperationException("not available"))
        attemptById.clear()
        return Futures.transform<MediaItem, MediaSession.MediaItemsWithStartPosition>(
          spoken,
          { item -> MediaSession.MediaItemsWithStartPosition(listOf(item), 0, C.TIME_UNSET) },
          MoreExecutors.directExecutor(),
        )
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
      mediaItems.singleOrNull()?.takeIf { it.mediaId.startsWith(NEWS_PREFIX) || it.mediaId == WEATHER_ID }?.let { one ->
        val spoken = (if (one.mediaId == WEATHER_ID) weatherItem() else newsQueue(c, one.mediaId))
          ?: return Futures.immediateFailedFuture(UnsupportedOperationException("not available"))
        return Futures.transform<MediaItem, MutableList<MediaItem>>(spoken, { item -> mutableListOf(item) }, MoreExecutors.directExecutor())
      }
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
    private const val HOME = "home"
    private const val RADIO = "radio"
    private const val TV = "tv"
    private const val FAVORITES = "fav"
    private const val RECENT = "recent"
    private const val QURAN = "quran"
    private const val QURAN_FEATURED = "quran:featured"
    private const val QURAN_ALL = "quran:all"
    private const val QURAN_RECITERS = "quran:reciters"
    private const val QURAN_RECITER_PREFIX = "quran:reciter:"
    private const val MUSIC = "music"
    private const val MUSIC_NOTICE = "music:notice"
    private const val MUSIC_SONGS = "music:songs"
    private const val MUSIC_ALBUMS = "music:albums"
    private const val MUSIC_ARTISTS = "music:artists"
    private const val MUSIC_ALBUM = "music:album:"
    private const val MUSIC_ARTIST = "music:artist:"
    private const val RADIO_PREFIX = "radio/"
    private const val TV_PREFIX = "tv/"
    private const val QURAN_PREFIX = "quran/"
    private const val MUSIC_PREFIX = "music/"
    private const val MUSIC_SHUFFLE = "music/shuffle"
    private const val NEWS = "news"
    private const val NEWS_PREFIX = "news/"
    private const val DUA_ID = "faith/dua"
    private const val WEATHER_ID = "faith/weather"
    private const val DUA_WINDOW_MS = 3 * 60 * 60_000L

    /** Android Auto on the phone, and the media centre of cars with Google built-in */
    private val CAR_HOSTS = setOf("com.google.android.projection.gearhead", "com.android.car.media")

    // Android Auto hints (documented string keys; Media3's constants are @UnstableApi)
    private const val CONTENT_STYLE_BROWSABLE = "android.media.browse.CONTENT_STYLE_BROWSABLE_HINT"
    private const val CONTENT_STYLE_PLAYABLE = "android.media.browse.CONTENT_STYLE_PLAYABLE_HINT"
    private const val GROUP_TITLE = "android.media.browse.CONTENT_STYLE_GROUP_TITLE_HINT"
    private const val ROOT_CHILDREN_LIMIT = "androidx.media.MediaBrowserCompat.Extras.KEY_ROOT_CHILDREN_LIMIT"
    private const val STYLE_LIST = 1
    private const val STYLE_GRID = 2
  }
}
