package expo.modules.voice

import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class StartOptions : Record {
  @Field val locale: String = "zh-TW"
  @Field val partial: Boolean = true
  /** 優先用手機上的離線辨識（Android 12 以上有裝置端辨識器時） */
  @Field val preferOffline: Boolean = true
  /** #57：只用手機上的離線辨識（喚醒聆聽）；沒有就回報 offline 錯誤，不退回會送到語音服務的一般辨識 */
  @Field val requireOffline: Boolean = false
  /** 喚醒聆聽時，開始聆聽的那一下把提示音靜音（每次重新聆聽的「嗶」聲），準備好後 0.4 秒恢復 */
  @Field val quiet: Boolean = false
}

/**
 * Android 內建語音辨識（SpeechRecognizer）。只辨識一句：說完（或安靜）就結束，送出 onVoice 事件。
 * 喚醒詞比對與「結束後重新聆聽」的迴圈都在 JS（app/src/data/voice.ts、@home/shared matchWakeWord）。
 * 事件：start、partial（text）、final（text）、error（code、message）、end。
 */
class ExpoVoiceModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null
  private var muted = false

  private val context: Context get() = requireNotNull(appContext.reactContext)
  private val audio: AudioManager? get() = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  private fun setMuted(on: Boolean) {
    if (on == muted) return
    val a = audio ?: return
    val dir = if (on) AudioManager.ADJUST_MUTE else AudioManager.ADJUST_UNMUTE
    // 勿擾模式下調整通知音量可能丟 SecurityException：失敗就算了，只是會有提示音
    runCatching { a.adjustStreamVolume(AudioManager.STREAM_SYSTEM, dir, 0) }
    runCatching { a.adjustStreamVolume(AudioManager.STREAM_NOTIFICATION, dir, 0) }
    runCatching { a.adjustStreamVolume(AudioManager.STREAM_MUSIC, dir, 0) }
    muted = on
  }

  private fun errorCode(code: Int): String = when (code) {
    SpeechRecognizer.ERROR_NO_MATCH -> "no-match"
    SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "silence"
    SpeechRecognizer.ERROR_AUDIO -> "audio"
    SpeechRecognizer.ERROR_CLIENT -> "client"
    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "permission"
    SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "network"
    SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "busy"
    SpeechRecognizer.ERROR_SERVER -> "server"
    12 /* ERROR_LANGUAGE_NOT_SUPPORTED */ -> "language"
    13 /* ERROR_LANGUAGE_UNAVAILABLE */ -> "language"
    else -> "unknown"
  }

  private fun release() {
    recognizer?.let { runCatching { it.cancel() }; runCatching { it.destroy() } }
    recognizer = null
  }

  private fun onDeviceAvailable(ctx: Context): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx)

  private class OfflineUnavailable : Exception("這支手機沒有離線語音辨識")

  private fun create(preferOffline: Boolean, requireOffline: Boolean): SpeechRecognizer {
    val ctx = context
    val onDevice = (preferOffline || requireOffline) && onDeviceAvailable(ctx)
    if (requireOffline && !onDevice) throw OfflineUnavailable()
    return if (onDevice) SpeechRecognizer.createOnDeviceSpeechRecognizer(ctx) else SpeechRecognizer.createSpeechRecognizer(ctx)
  }

  override fun definition() = ModuleDefinition {
    Name("ExpoVoice")
    Events("onVoice")

    Function("isAvailable") {
      val ctx = appContext.reactContext ?: return@Function false
      SpeechRecognizer.isRecognitionAvailable(ctx) ||
        (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx))
    }

    /** #57：有沒有手機上的離線辨識（喚醒聆聽只用這個） */
    Function("isOnDeviceAvailable") {
      val ctx = appContext.reactContext ?: return@Function false
      onDeviceAvailable(ctx)
    }

    Function("start") { opts: StartOptions ->
      main.post {
        release()
        setMuted(opts.quiet)
        val r = try { create(opts.preferOffline, opts.requireOffline) } catch (e: Exception) {
          val code = if (e is OfflineUnavailable) "offline" else "unavailable"
          sendEvent("onVoice", mapOf("type" to "error", "code" to code, "message" to (e.message ?: "語音辨識無法使用")))
          sendEvent("onVoice", mapOf("type" to "end"))
          return@post
        }
        recognizer = r
        r.setRecognitionListener(object : RecognitionListener {
          override fun onReadyForSpeech(params: Bundle?) {
            sendEvent("onVoice", mapOf("type" to "start"))
            if (muted) main.postDelayed({ setMuted(false) }, 400)
          }
          override fun onBeginningOfSpeech() {}
          override fun onRmsChanged(rmsdB: Float) {}
          override fun onBufferReceived(buffer: ByteArray?) {}
          override fun onEndOfSpeech() {}
          override fun onEvent(eventType: Int, params: Bundle?) {}
          override fun onPartialResults(partial: Bundle?) {
            val text = partial?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: return
            if (text.isNotBlank()) sendEvent("onVoice", mapOf("type" to "partial", "text" to text))
          }
          override fun onResults(results: Bundle?) {
            val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
            sendEvent("onVoice", mapOf("type" to "final", "text" to text))
            sendEvent("onVoice", mapOf("type" to "end"))
          }
          override fun onError(error: Int) {
            setMuted(false)
            sendEvent("onVoice", mapOf("type" to "error", "code" to errorCode(error), "message" to "語音辨識錯誤 $error"))
            sendEvent("onVoice", mapOf("type" to "end"))
          }
        })
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
          putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
          putExtra(RecognizerIntent.EXTRA_LANGUAGE, opts.locale)
          putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, opts.partial)
          putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, opts.preferOffline)
          putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
          putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
        }
        try { r.startListening(intent) } catch (e: Exception) {
          sendEvent("onVoice", mapOf("type" to "error", "code" to "client", "message" to (e.message ?: "無法開始聆聽")))
          sendEvent("onVoice", mapOf("type" to "end"))
        }
      }
    }

    /** 停止聆聽，已說的話照樣送出 final */
    Function("stop") { main.post { runCatching { recognizer?.stopListening() } } }

    /** 取消聆聽並恢復系統提示音（離開喚醒模式、App 進背景時呼叫） */
    Function("cancel") { main.post { release(); setMuted(false) } }

    OnActivityEntersBackground { main.post { release(); setMuted(false) } }
    OnDestroy { main.post { release(); setMuted(false) } }
  }
}
