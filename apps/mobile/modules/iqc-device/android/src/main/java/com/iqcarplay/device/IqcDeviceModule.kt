package com.iqcarplay.device

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import android.util.Base64
import com.iqcarplay.device.car.CarArt
import com.iqcarplay.device.car.CarCatalogStore
import com.iqcarplay.device.car.CarUxWatcher
import com.iqcarplay.device.car.LocalMusic
import com.iqcarplay.device.car.NewsSpeaker
import com.iqcarplay.device.faith.AdhanScheduler
import com.iqcarplay.device.faith.AudioCache
import com.iqcarplay.device.faith.FaithAudioService
import com.iqcarplay.device.faith.FaithStore
import com.iqcarplay.device.faith.WeatherFetch
import com.google.common.util.concurrent.FutureCallback
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.MoreExecutors
import expo.modules.kotlin.Promise
import java.util.concurrent.atomic.AtomicBoolean
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import org.json.JSONArray
import org.json.JSONObject

private const val ANDROID_KEYSTORE = "AndroidKeyStore"

class KeyMissingException : CodedException("ERR_IQC_KEY_MISSING", "Keystore key not found", null)

/**
 * Device facts the licence system relies on, none of which needs a permission:
 *  - an EC P-256 key generated inside Android Keystore (StrongBox when available);
 *    the private key never leaves the secure hardware, the app only gets signatures
 *  - ANDROID_ID (per app signing key + user; hashed with a salt before it leaves the app)
 *  - SystemClock.elapsedRealtime(): monotonic, the user cannot change it (clock-tamper checks)
 *  - Settings.Global.BOOT_COUNT: tells a reboot apart from a clock change
 */
@SuppressLint("HardwareIds")
class IqcDeviceModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun keyStore(): KeyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }

  override fun definition() = ModuleDefinition {
    Name("IqcDevice")

    Function("elapsedRealtime") {
      SystemClock.elapsedRealtime().toDouble()
    }

    Function("bootCount") {
      Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, -1)
    }

    Function("androidId") {
      Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID) ?: ""
    }

    Function("isAutomotive") {
      context.packageManager.hasSystemFeature(PackageManager.FEATURE_AUTOMOTIVE)
    }

    /** Creates the signing key once and returns its public key (X.509 SubjectPublicKeyInfo, base64). */
    AsyncFunction("ensureKey") { alias: String ->
      val ks = keyStore()
      if (!ks.containsAlias(alias)) generateKey(alias)
      val cert = ks.getCertificate(alias) ?: throw KeyMissingException()
      Base64.encodeToString(cert.publicKey.encoded, Base64.NO_WRAP)
    }

    /** SHA256withECDSA over the UTF-8 message; returns the DER signature (base64). */
    AsyncFunction("sign") { alias: String, message: String ->
      val entry = keyStore().getEntry(alias, null) as? KeyStore.PrivateKeyEntry ?: throw KeyMissingException()
      val signature = Signature.getInstance("SHA256withECDSA").run {
        initSign(entry.privateKey)
        update(message.toByteArray(Charsets.UTF_8))
        sign()
      }
      Base64.encodeToString(signature, Base64.NO_WRAP)
    }

    AsyncFunction("deleteKey") { alias: String ->
      val ks = keyStore()
      if (ks.containsAlias(alias)) ks.deleteEntry(alias)
    }

    /** Last crash recorded on this phone (null when none). */
    Function("lastCrash") {
      CrashLog.read(context)
    }

    Function("clearCrash") {
      CrashLog.clear(context)
    }

    /** Fatal JavaScript error: keep it and open the crash screen instead of closing silently. */
    Function("showCrash") { text: String ->
      CrashLog.showJsCrash(context, text)
    }

    OnCreate {
      // also covers the case where the application listener did not run
      appContext.reactContext?.let { CrashLog.install(it) }
    }

    /** Android Auto: what the car may list and play (written by src/lib/car.ts). */
    AsyncFunction("setCarCatalog") { json: String ->
      CarCatalogStore.write(context, json)
    }

    AsyncFunction("clearCarCatalog") {
      CarCatalogStore.clear(context)
    }

    /** Android permission that unlocks the phone's music (READ_MEDIA_AUDIO on Android 13+). */
    Function("musicPermission") {
      LocalMusic.permission()
    }

    /** The phone's songs as JSON (empty without the permission); covers come from CarArtProvider. */
    AsyncFunction("listSongs") {
      val list = JSONArray()
      for (s in LocalMusic.songs(context)) {
        list.put(
          JSONObject()
            .put("id", s.id.toString())
            .put("title", s.title)
            .put("artist", s.artist ?: JSONObject.NULL)
            .put("album", s.album ?: JSONObject.NULL)
            .put("albumId", s.albumId.toString())
            .put("durationMs", s.durationMs)
            .put("uri", s.uri.toString())
            .put("art", CarArt.uri(context, "album", "vivid", s.albumId.toString()).toString()),
        )
      }
      list.toString()
    }

    /**
     * Running on a car's own screen (Android Automotive OS): true while the car is moving and
     * video/browsing must stop; null on phones.
     */
    Function("carUxRestricted") {
      CarUxWatcher.restricted(context)
    }

    /** Travel prayer and adhan: settings, recordings and the alarm schedule (src/lib/faith.ts). */
    AsyncFunction("setFaith") { json: String ->
      val config = FaithStore.save(context, json)
      AdhanScheduler.schedule(context, config)
      AudioCache.sync(context, config.recordings())
      CarCatalogStore.changed()
    }

    /** Plays the travel prayer or the adhan now (Settings › listen to test). */
    Function("previewFaith") { kind: String ->
      val k = if (kind == "dua") FaithAudioService.KIND_DUA else FaithAudioService.KIND_ADHAN
      FaithAudioService.start(context, k, "", null, null)
    }

    Function("stopFaithAudio") {
      FaithAudioService.stop(context)
    }

    /** Reads today's weather aloud through the phone now; resolves with the sentence, or null. */
    AsyncFunction("previewWeather") { promise: Promise ->
      val url = FaithStore.load(context)?.weatherUrl
      if (url == null) promise.resolve(null)
      else Thread {
        val speech = WeatherFetch.speech(url)
        android.os.Handler(android.os.Looper.getMainLooper()).post {
          if (speech == null) {
            promise.resolve(null)
            return@post
          }
          Futures.addCallback(
            previewSpeaker.say(speech),
            object : FutureCallback<Boolean> {
              override fun onSuccess(ok: Boolean?) = promise.resolve(if (ok == true) speech else null)
              override fun onFailure(t: Throwable) = promise.resolve(null)
            },
            MoreExecutors.directExecutor(),
          )
        }
      }.start()
    }

    /** Whether the phone has an Arabic text-to-speech voice (the car's spoken news needs one). */
    AsyncFunction("ttsArabic") { promise: Promise ->
      val speaker = NewsSpeaker(context)
      val done = AtomicBoolean(false)
      fun finish(ok: Boolean) {
        if (done.compareAndSet(false, true)) {
          promise.resolve(ok)
          speaker.shutdown()
        }
      }
      android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ finish(false) }, 6_000)
      Futures.addCallback(
        speaker.engine(),
        object : FutureCallback<Boolean> {
          override fun onSuccess(ok: Boolean?) = finish(ok == true)
          override fun onFailure(t: Throwable) = finish(false)
        },
        MoreExecutors.directExecutor(),
      )
    }

    /** Music access changed or files were added: re-read the library and refresh the car. */
    Function("musicChanged") {
      LocalMusic.invalidate()
      CarCatalogStore.changed()
    }

    /** true when the private key lives in a TEE or StrongBox. */
    Function("isHardwareBacked") { alias: String ->
      try {
        val entry = keyStore().getEntry(alias, null) as KeyStore.PrivateKeyEntry
        val factory = KeyFactory.getInstance(entry.privateKey.algorithm, ANDROID_KEYSTORE)
        val info = factory.getKeySpec(entry.privateKey, KeyInfo::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          info.securityLevel == KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT ||
            info.securityLevel == KeyProperties.SECURITY_LEVEL_STRONGBOX
        } else {
          legacyInsideSecureHardware(info)
        }
      } catch (e: Exception) {
        false
      }
    }
  }

  /** Kept alive so a preview is not cut off when the call returns. */
  private val previewSpeaker by lazy { NewsSpeaker(context) }

  @Suppress("DEPRECATION")
  private fun legacyInsideSecureHardware(info: KeyInfo): Boolean = info.isInsideSecureHardware

  private fun generateKey(alias: String) {
    fun spec(strongBox: Boolean): KeyGenParameterSpec {
      val builder = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
        .setDigests(KeyProperties.DIGEST_SHA256)
      if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) builder.setIsStrongBoxBacked(true)
      return builder.build()
    }

    val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, ANDROID_KEYSTORE)
    val wantsStrongBox = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
      context.packageManager.hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE)
    try {
      generator.initialize(spec(wantsStrongBox))
      generator.generateKeyPair()
    } catch (e: Exception) {
      // StrongBox can refuse the key on some devices: fall back to the TEE
      if (!wantsStrongBox) throw e
      generator.initialize(spec(false))
      generator.generateKeyPair()
    }
  }
}
