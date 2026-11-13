package tw.home.poc.bench

import tw.home.poc.ai.Intent
import tw.home.poc.ai.IntentParser
import tw.home.poc.ai.LocalGeminiEngine
import tw.home.poc.ai.ParseResult
import tw.home.poc.ai.Prompts
import kotlin.math.abs

data class CaseResult(
    val case: TestCase,
    val raw: String,
    val latencyMs: Long,
    val jsonValid: Boolean,
    val intentOk: Boolean,
    val fieldsChecked: Int,
    val fieldsOk: Int,
    val note: String,
)

data class BenchSummary(
    val total: Int,
    val jsonValid: Int,
    val intentOk: Int,
    val fieldsChecked: Int,
    val fieldsOk: Int,
    val avgMs: Long,
    val p90Ms: Long,
    val firstMs: Long,
) {
    fun pct(n: Int, d: Int) = if (d == 0) "—" else "${n * 100 / d}%"
    val passed get() = total > 0 && intentOk * 100 >= total * 90 && jsonValid * 100 >= total * 95 && p90Ms <= 3_000
}

object BenchRunner {

    suspend fun runAll(
        engine: LocalGeminiEngine,
        cases: List<TestCase> = TestCases.all(),
        onEach: (Int, CaseResult) -> Unit,
    ): BenchSummary {
        val results = mutableListOf<CaseResult>()
        val system = Prompts.intentSystem()
        cases.forEachIndexed { i, c ->
            val r = engine.generate(system, c.input)
            val cr = score(c, r.text, r.latencyMs, r.error)
            results += cr
            onEach(i, cr)
        }
        return summarize(results)
    }

    fun score(c: TestCase, raw: String, ms: Long, error: String?): CaseResult {
        if (error != null) return CaseResult(c, raw, ms, false, false, 0, 0, error)
        val parsed = IntentParser.parse(raw)
        // 只要能抓出合法 intent 就算 JSON 有效；缺欄位另計在欄位正確率
        val loose = runCatching { org.json.JSONObject(IntentParser.extractJson(raw) ?: "") }.getOrNull()
        val jsonValid = loose != null && loose.optString("intent") in Intent.INTENTS
        val got: Intent? = when (parsed) {
            is ParseResult.Ok -> parsed.intent
            is ParseResult.Invalid -> loose?.let {
                Intent(
                    intent = it.optString("intent"),
                    item = it.optString("item").takeIf { s -> s.isNotBlank() && s != "null" },
                    asset = it.optString("asset").takeIf { s -> s.isNotBlank() && s != "null" },
                )
            }
        }
        if (got == null) return CaseResult(c, raw, ms, false, false, 0, 0, (parsed as ParseResult.Invalid).reason)

        val checks = mutableListOf<Pair<String, Boolean>>()
        c.item?.let { checks += "物品" to (got.item?.contains(it) == true) }
        c.quantity?.let { checks += "數量" to (got.quantity?.let { q -> abs(q - it) < 0.01 } == true) }
        c.unit?.let { checks += "單位" to (got.unit == it) }
        c.amount?.let { checks += "金額" to (got.amount?.let { a -> abs(a - it) < 0.01 } == true) }
        c.store?.let { checks += "商店" to (got.store?.contains(it) == true) }
        c.date?.let { checks += "日期" to (got.date == it.toString()) }
        c.asset?.let { checks += "設備" to (got.asset?.contains(it) == true) }
        c.eventType?.let { checks += "事件" to (got.eventType == it) }

        val wrong = checks.filter { !it.second }.joinToString("、") { it.first }
        val intentOk = got.intent == c.intent
        val note = buildString {
            if (!intentOk) append("意圖應為 ${c.intent}，得到 ${got.intent}。")
            if (wrong.isNotEmpty()) append("欄位錯：$wrong。")
            if (parsed is ParseResult.Invalid) append("（${parsed.reason}）")
        }
        return CaseResult(c, raw, ms, jsonValid, intentOk, checks.size, checks.count { it.second }, note)
    }

    fun summarize(rs: List<CaseResult>): BenchSummary {
        val lat = rs.map { it.latencyMs }
        val sorted = lat.sorted()
        return BenchSummary(
            total = rs.size,
            jsonValid = rs.count { it.jsonValid },
            intentOk = rs.count { it.intentOk },
            fieldsChecked = rs.sumOf { it.fieldsChecked },
            fieldsOk = rs.sumOf { it.fieldsOk },
            avgMs = if (lat.isEmpty()) 0 else lat.sum() / lat.size,
            p90Ms = if (sorted.isEmpty()) 0 else sorted[((sorted.size - 1) * 0.9).toInt()],
            firstMs = lat.firstOrNull() ?: 0,
        )
    }

    /** 匯出 CSV，方便多台手機的結果貼到試算表比較 */
    fun toCsv(device: String, model: String, rs: List<CaseResult>): String = buildString {
        appendLine("device,model,input,expected_intent,json_valid,intent_ok,fields_ok,fields_checked,latency_ms,note,raw")
        rs.forEach { r ->
            appendLine(listOf(device, model, r.case.input, r.case.intent, r.jsonValid, r.intentOk, r.fieldsOk, r.fieldsChecked, r.latencyMs, r.note, r.raw.replace("\n", " "))
                .joinToString(",") { "\"" + it.toString().replace("\"", "\"\"") + "\"" })
        }
    }
}
