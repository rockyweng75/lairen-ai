package expo.modules.localai

import android.os.SystemClock
import com.google.mlkit.genai.common.DownloadStatus
import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.common.GenAiException
import com.google.mlkit.genai.prompt.Generation
import com.google.mlkit.genai.prompt.GenerativeModel
import com.google.mlkit.genai.prompt.ModelPreference
import com.google.mlkit.genai.prompt.ModelReleaseStage
import com.google.mlkit.genai.prompt.SystemInstruction
import com.google.mlkit.genai.prompt.TextPart
import com.google.mlkit.genai.prompt.generateContentRequest
import com.google.mlkit.genai.prompt.generationConfig
import com.google.mlkit.genai.prompt.modelConfig
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * 裝置端 Gemini Nano（由 poc/gemini-nano 的 LocalGeminiEngine 移植）。
 * JS 端：getStatus()、download()（onDownload 事件）、warmup()、generate(system, input, maxTokens)。
 * 只做推論；schema 驗證、路由與退回內建規則都在 JS（@home/shared 的 parseIntentJson）。
 */
class ExpoLocalAiModule : Module() {
  private var model: GenerativeModel? = null
  private var preview = false

  private fun client(): GenerativeModel = model ?: Generation.getClient(
    generationConfig {
      modelConfig = modelConfig {
        releaseStage = if (preview) ModelReleaseStage.PREVIEW else ModelReleaseStage.STABLE
        preference = ModelPreference.FULL
      }
    }
  ).also { model = it }

  override fun definition() = ModuleDefinition {
    Name("ExpoLocalAi")
    Events("onDownload")

    Function("setPreview") { on: Boolean ->
      if (on != preview) { model?.close(); model = null; preview = on }
    }

    AsyncFunction("getStatus") Coroutine { ->
      try {
        val m = client()
        val status = when (m.checkStatus()) {
          FeatureStatus.AVAILABLE -> "available"
          FeatureStatus.DOWNLOADABLE -> "downloadable"
          FeatureStatus.DOWNLOADING -> "downloading"
          else -> "unavailable"
        }
        val name = if (status == "available") runCatching { m.getBaseModelName() }.getOrNull() else null
        mapOf("status" to status, "model" to name)
      } catch (e: Exception) {
        mapOf("status" to "error", "model" to null, "error" to (e.message ?: e.javaClass.simpleName))
      }
    }

    AsyncFunction("download") Coroutine { ->
      var ok = false
      try {
        client().download().collect { s ->
          when (s) {
            is DownloadStatus.DownloadStarted -> sendEvent("onDownload", mapOf("type" to "started", "total" to s.bytesToDownload))
            is DownloadStatus.DownloadProgress -> sendEvent("onDownload", mapOf("type" to "progress", "downloaded" to s.totalBytesDownloaded))
            is DownloadStatus.DownloadCompleted -> { ok = true; sendEvent("onDownload", mapOf("type" to "completed")) }
            is DownloadStatus.DownloadFailed -> sendEvent("onDownload", mapOf("type" to "failed", "message" to (s.e.message ?: "下載失敗")))
            else -> {}
          }
        }
      } catch (e: Exception) {
        sendEvent("onDownload", mapOf("type" to "failed", "message" to (e.message ?: e.javaClass.simpleName)))
      }
      ok
    }

    AsyncFunction("warmup") Coroutine { ->
      val t0 = SystemClock.elapsedRealtime()
      client().warmup()
      SystemClock.elapsedRealtime() - t0
    }

    AsyncFunction("generate") Coroutine { system: String, input: String, maxTokens: Int ->
      val t0 = SystemClock.elapsedRealtime()
      try {
        val text = client().generateContent(
          generateContentRequest(SystemInstruction(system), TextPart(input)) {
            temperature = 0.1f
            topK = 10
            candidateCount = 1
            maxOutputTokens = maxTokens
          }
        ).candidates.firstOrNull()?.text.orEmpty()
        mapOf("text" to text, "latencyMs" to (SystemClock.elapsedRealtime() - t0), "error" to null)
      } catch (e: GenAiException) {
        mapOf("text" to "", "latencyMs" to (SystemClock.elapsedRealtime() - t0), "error" to "GenAiException(${e.errorCode}): ${e.message}")
      } catch (e: Exception) {
        mapOf("text" to "", "latencyMs" to (SystemClock.elapsedRealtime() - t0), "error" to "${e.javaClass.simpleName}: ${e.message}")
      }
    }

    OnDestroy { model?.close(); model = null }
  }
}
