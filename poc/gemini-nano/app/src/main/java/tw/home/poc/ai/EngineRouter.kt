package tw.home.poc.ai

import kotlinx.coroutines.withTimeoutOrNull

enum class EngineMode(val label: String) { AUTO("自動・優先本機"), LOCAL_ONLY("僅本機"), CLOUD_ONLY("僅雲端") }

sealed interface RouteResult {
    val latencyMs: Long

    /** 本機成功解析，App 直接產生確認卡片 */
    data class Local(val intent: Intent, val raw: String, override val latencyMs: Long) : RouteResult

    /** 需要交給雲端；PoC 不呼叫雲端，只記錄原因，用來統計「退回率」 */
    data class ToCloud(val reason: String, val raw: String?, override val latencyMs: Long) : RouteResult

    /** 僅本機模式下無法處理，App 應詢問使用者是否改用雲端 */
    data class AskCloud(val reason: String, override val latencyMs: Long) : RouteResult
}

/**
 * 本機優先路由（與規格「AI 助手・引擎路由」一致）：
 * 1. 本機不可用 → 雲端
 * 2. 本機逾時、出錯、輸出不合 schema → 雲端
 * 3. 本機判斷為 needs_cloud（分析類問題）→ 雲端
 * 4. 其餘 → 本機結果
 */
class EngineRouter(
    private val local: LocalGeminiEngine,
    private val timeoutMs: Long = 8_000,
) {
    suspend fun handle(text: String, mode: EngineMode, localStatus: LocalStatus): RouteResult {
        if (mode == EngineMode.CLOUD_ONLY) return RouteResult.ToCloud("使用者設定僅雲端", null, 0)
        if (!localStatus.usable) {
            return if (mode == EngineMode.LOCAL_ONLY) RouteResult.AskCloud("本機模型不可用（${localStatus.label}）", 0)
            else RouteResult.ToCloud("本機模型不可用（${localStatus.label}）", null, 0)
        }

        val res = withTimeoutOrNull(timeoutMs) { local.generate(Prompts.intentSystem(), text) }
            ?: return fallback(mode, "本機逾時（> ${timeoutMs / 1000} 秒）", null, timeoutMs)

        if (!res.ok) return fallback(mode, "本機錯誤：${res.error}", null, res.latencyMs)

        return when (val p = IntentParser.parse(res.text)) {
            is ParseResult.Invalid -> fallback(mode, "輸出不合格式：${p.reason}", res.text, res.latencyMs)
            is ParseResult.Ok ->
                if (p.intent.intent == "needs_cloud") fallback(mode, "需要雲端推理（分析類問題）", res.text, res.latencyMs)
                else RouteResult.Local(p.intent, res.text, res.latencyMs)
        }
    }

    private fun fallback(mode: EngineMode, reason: String, raw: String?, ms: Long): RouteResult =
        if (mode == EngineMode.LOCAL_ONLY) RouteResult.AskCloud(reason, ms)
        else RouteResult.ToCloud(reason, raw, ms)
}
