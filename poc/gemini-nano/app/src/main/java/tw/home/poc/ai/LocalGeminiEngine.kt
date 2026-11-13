package tw.home.poc.ai

import android.graphics.Bitmap
import android.os.SystemClock
import com.google.mlkit.genai.common.DownloadStatus
import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.common.GenAiException
import com.google.mlkit.genai.prompt.Generation
import com.google.mlkit.genai.prompt.GenerativeModel
import com.google.mlkit.genai.prompt.ImagePart
import com.google.mlkit.genai.prompt.ModelPreference
import com.google.mlkit.genai.prompt.ModelReleaseStage
import com.google.mlkit.genai.prompt.SystemInstruction
import com.google.mlkit.genai.prompt.TextPart
import com.google.mlkit.genai.prompt.generateContentRequest
import com.google.mlkit.genai.prompt.generationConfig
import com.google.mlkit.genai.prompt.modelConfig
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

/** 本機模型狀態（對應 ML Kit FeatureStatus） */
enum class LocalStatus(val label: String) {
    UNAVAILABLE("不支援（或 AICore 尚未取得設定）"),
    DOWNLOADABLE("可下載，尚未下載"),
    DOWNLOADING("下載中"),
    AVAILABLE("可使用"),
    ERROR("檢查失敗");

    val usable get() = this == AVAILABLE
}

sealed interface DownloadEvent {
    data class Started(val totalBytes: Long) : DownloadEvent
    data class Progress(val downloadedBytes: Long) : DownloadEvent
    data object Completed : DownloadEvent
    data class Failed(val message: String) : DownloadEvent
}

/** 一次推論的結果與量測數據 */
data class LocalResult(
    val text: String,
    val latencyMs: Long,
    val error: String? = null,
) {
    val ok get() = error == null
}

/**
 * 裝置端 Gemini Nano 的薄封裝。
 * 之後包成 Expo Module 時，對 JS 暴露的就是這個類別的方法。
 */
class LocalGeminiEngine(usePreviewModel: Boolean = false) {

    private val model: GenerativeModel = Generation.getClient(
        generationConfig {
            modelConfig = modelConfig {
                // PREVIEW＝Gemini Nano 4 預覽版，需在 AICore 開啟開發者預覽
                releaseStage = if (usePreviewModel) ModelReleaseStage.PREVIEW else ModelReleaseStage.STABLE
                preference = ModelPreference.FULL
            }
        }
    )

    suspend fun status(): LocalStatus = try {
        when (model.checkStatus()) {
            FeatureStatus.AVAILABLE -> LocalStatus.AVAILABLE
            FeatureStatus.DOWNLOADABLE -> LocalStatus.DOWNLOADABLE
            FeatureStatus.DOWNLOADING -> LocalStatus.DOWNLOADING
            else -> LocalStatus.UNAVAILABLE
        }
    } catch (e: Exception) {
        LocalStatus.ERROR
    }

    suspend fun baseModelName(): String = try {
        model.getBaseModelName()
    } catch (e: Exception) {
        "（無法取得：${e.message}）"
    }

    fun download(): Flow<DownloadEvent> = model.download().map { s ->
        when (s) {
            is DownloadStatus.DownloadStarted -> DownloadEvent.Started(s.bytesToDownload)
            is DownloadStatus.DownloadProgress -> DownloadEvent.Progress(s.totalBytesDownloaded)
            is DownloadStatus.DownloadCompleted -> DownloadEvent.Completed
            is DownloadStatus.DownloadFailed -> DownloadEvent.Failed(s.e.message ?: "未知錯誤")
            else -> DownloadEvent.Failed("未知的下載狀態：$s")
        }
    }

    /** 預先載入模型，降低第一次推論延遲。回傳耗時（毫秒）。 */
    suspend fun warmup(): Long {
        val t0 = SystemClock.elapsedRealtime()
        model.warmup()
        return SystemClock.elapsedRealtime() - t0
    }

    /** 純文字：系統指令＋使用者輸入（意圖解析用） */
    suspend fun generate(system: String, input: String, maxTokens: Int = 256): LocalResult =
        timed {
            model.generateContent(
                generateContentRequest(SystemInstruction(system), TextPart(input)) {
                    temperature = 0.1f
                    topK = 10
                    candidateCount = 1
                    maxOutputTokens = maxTokens
                }
            ).candidates.firstOrNull()?.text.orEmpty()
        }

    /** 圖片＋指令（收據、效期辨識用） */
    suspend fun generateWithImage(bitmap: Bitmap, instruction: String, maxTokens: Int = 512): LocalResult =
        timed {
            model.generateContent(
                generateContentRequest(ImagePart(bitmap), TextPart(instruction)) {
                    temperature = 0.1f
                    topK = 10
                    candidateCount = 1
                    maxOutputTokens = maxTokens
                }
            ).candidates.firstOrNull()?.text.orEmpty()
        }

    fun close() = model.close()

    private suspend fun timed(block: suspend () -> String): LocalResult {
        val t0 = SystemClock.elapsedRealtime()
        return try {
            val text = block()
            LocalResult(text, SystemClock.elapsedRealtime() - t0)
        } catch (e: GenAiException) {
            LocalResult("", SystemClock.elapsedRealtime() - t0, "GenAiException(${e.errorCode}): ${e.message}")
        } catch (e: Exception) {
            LocalResult("", SystemClock.elapsedRealtime() - t0, "${e.javaClass.simpleName}: ${e.message}")
        }
    }
}
