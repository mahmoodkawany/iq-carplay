package com.iqcarplay.device.car

import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.google.common.util.concurrent.FutureCallback
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import com.google.common.util.concurrent.SettableFuture
import java.io.File
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/**
 * Reads the news headlines aloud for the car: the phone's own text-to-speech (Arabic voice)
 * writes a WAV file that the car player plays like any other track. Results complete on the
 * main thread, where the media session expects them.
 */
internal class NewsSpeaker(context: Context) {
  private val app = context.applicationContext
  private val main = Handler(Looper.getMainLooper())
  private val dir = File(app.cacheDir, "iqc-news").apply { mkdirs() }
  @Volatile private var tts: TextToSpeech? = null
  private var ready: SettableFuture<Boolean>? = null
  private val pending = ConcurrentHashMap<String, Pair<File, SettableFuture<File?>>>()

  private val listener = object : UtteranceProgressListener() {
    override fun onStart(utteranceId: String?) {}

    override fun onDone(utteranceId: String?) {
      val (target, future) = pending.remove(utteranceId ?: return) ?: return
      val part = File(target.path + ".part")
      val ok = part.renameTo(target) || (target.exists() && target.length() > 0)
      main.post { future.set(if (ok) target else null) }
    }

    @Deprecated("Deprecated in Java")
    override fun onError(utteranceId: String?) {
      val entry = pending.remove(utteranceId ?: return) ?: return
      main.post { entry.second.set(null) }
    }

    override fun onError(utteranceId: String?, errorCode: Int) {
      val entry = pending.remove(utteranceId ?: return) ?: return
      main.post { entry.second.set(null) }
    }
  }

  /** true once an Arabic voice is ready; false when the phone has none. */
  @Synchronized
  fun engine(): ListenableFuture<Boolean> {
    ready?.let { return it }
    val f = SettableFuture.create<Boolean>()
    ready = f
    try {
      tts = TextToSpeech(app) { status ->
        // engine() holds this lock until `tts` is assigned, however fast the engine answers
        val t = synchronized(this@NewsSpeaker) { tts }
        if (status != TextToSpeech.SUCCESS || t == null) {
          f.set(false)
          return@TextToSpeech
        }
        val lang = try {
          t.setLanguage(Locale("ar"))
        } catch (e: Exception) {
          TextToSpeech.LANG_NOT_SUPPORTED
        }
        t.setOnUtteranceProgressListener(listener)
        f.set(lang >= TextToSpeech.LANG_AVAILABLE)
      }
    } catch (e: Exception) {
      f.set(false)
    }
    return f
  }

  /** The WAV for this text (cached by [key]); null when the phone cannot read Arabic aloud. */
  fun speakToFile(key: String, text: String): ListenableFuture<File?> {
    val target = File(dir, "$key.wav")
    if (target.exists() && target.length() > 0) return Futures.immediateFuture(target)
    val result = SettableFuture.create<File?>()
    Futures.addCallback(
      engine(),
      object : FutureCallback<Boolean> {
        override fun onSuccess(ok: Boolean?) {
          val t = tts
          if (ok != true || t == null) {
            result.set(null)
            return
          }
          prune()
          val part = File(target.path + ".part")
          pending[key] = target to result
          val max = TextToSpeech.getMaxSpeechInputLength() - 1
          val code = try {
            t.synthesizeToFile(if (text.length > max) text.substring(0, max) else text, Bundle(), part, key)
          } catch (e: Exception) {
            TextToSpeech.ERROR
          }
          if (code != TextToSpeech.SUCCESS) {
            pending.remove(key)
            result.set(null)
          }
        }

        override fun onFailure(t: Throwable) {
          result.set(null)
        }
      },
      MoreExecutors.directExecutor(),
    )
    return result
  }

  /** Speaks right away through the phone (Settings › listen); false when no Arabic voice. */
  fun say(text: String): ListenableFuture<Boolean> {
    val result = SettableFuture.create<Boolean>()
    Futures.addCallback(
      engine(),
      object : FutureCallback<Boolean> {
        override fun onSuccess(ok: Boolean?) {
          val t = tts
          if (ok != true || t == null) {
            result.set(false)
            return
          }
          result.set(t.speak(text, TextToSpeech.QUEUE_FLUSH, null, "preview") == TextToSpeech.SUCCESS)
        }

        override fun onFailure(t: Throwable) {
          result.set(false)
        }
      },
      MoreExecutors.directExecutor(),
    )
    return result
  }

  /** Keeps the newest few bulletins only. */
  private fun prune() {
    val files = dir.listFiles()?.sortedByDescending { it.lastModified() } ?: return
    files.drop(12).forEach { it.delete() }
  }

  fun shutdown() {
    try {
      tts?.shutdown()
    } catch (e: Exception) {
      // engine already gone
    }
    tts = null
  }
}
