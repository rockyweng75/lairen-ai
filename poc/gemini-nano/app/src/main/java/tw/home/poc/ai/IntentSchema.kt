package tw.home.poc.ai

import org.json.JSONObject

/** 本機與雲端共用的意圖格式；App 依此呼叫同一組 API 並產生確認卡片。 */
data class Intent(
    val intent: String,
    val item: String? = null,
    val quantity: Double? = null,
    val unit: String? = null,
    val amount: Double? = null,
    val store: String? = null,
    val date: String? = null,
    val asset: String? = null,
    val eventType: String? = null,
) {
    fun summary(): String = buildList {
        add(intent)
        item?.let { add("物品=$it") }
        quantity?.let { add("數量=${fmt(it)}${unit.orEmpty()}") }
        amount?.let { add("金額=${fmt(it)}") }
        store?.let { add("商店=$it") }
        date?.let { add("日期=$it") }
        asset?.let { add("設備=$it") }
        eventType?.let { add("事件=$it") }
    }.joinToString("・")

    companion object {
        val INTENTS = setOf("query_stock", "purchase", "consume", "discard", "asset_event", "needs_cloud", "unknown")
        fun fmt(d: Double) = if (d % 1.0 == 0.0) d.toLong().toString() else d.toString()
    }
}

sealed interface ParseResult {
    data class Ok(val intent: Intent) : ParseResult
    data class Invalid(val reason: String) : ParseResult
}

object IntentParser {

    /** 模型偶爾會包 ```json 或多講話，先抓出第一個完整 JSON 物件 */
    fun extractJson(raw: String): String? {
        val s = raw.replace("```json", "").replace("```", "")
        val start = s.indexOf('{')
        if (start < 0) return null
        var depth = 0
        var inString = false
        var escape = false
        for (i in start until s.length) {
            val c = s[i]
            if (escape) { escape = false; continue }
            when {
                c == '\\' -> escape = true
                c == '"' -> inString = !inString
                !inString && c == '{' -> depth++
                !inString && c == '}' -> { depth--; if (depth == 0) return s.substring(start, i + 1) }
            }
        }
        return null
    }

    fun parse(raw: String): ParseResult {
        val json = extractJson(raw) ?: return ParseResult.Invalid("找不到 JSON")
        val o = try { JSONObject(json) } catch (e: Exception) { return ParseResult.Invalid("JSON 格式錯誤") }

        val intent = o.optString("intent", "")
        if (intent !in Intent.INTENTS) return ParseResult.Invalid("intent 不合法：$intent")

        val r = Intent(
            intent = intent,
            item = o.str("item"),
            quantity = o.num("quantity"),
            unit = o.str("unit"),
            amount = o.num("amount"),
            store = o.str("store"),
            date = o.str("date"),
            asset = o.str("asset"),
            eventType = o.str("event_type"),
        )

        // 依意圖檢查必要欄位：缺了就視為本機解析失敗，交給雲端
        val missing = when (intent) {
            "query_stock", "consume", "discard" -> if (r.item == null) "item" else null
            "purchase" -> if (r.item == null) "item" else null
            "asset_event" -> when {
                r.asset == null -> "asset"
                r.eventType !in setOf("maintenance", "repair") -> "event_type"
                else -> null
            }
            else -> null
        }
        if (missing != null) return ParseResult.Invalid("缺少必要欄位 $missing")
        if (r.date != null && !Regex("""\d{4}-\d{2}-\d{2}""").matches(r.date)) return ParseResult.Invalid("日期格式錯誤：${r.date}")
        if ((r.amount ?: 0.0) < 0 || (r.quantity ?: 0.0) < 0) return ParseResult.Invalid("數值不可為負")
        return ParseResult.Ok(r)
    }

    private fun JSONObject.str(k: String): String? =
        if (!has(k) || isNull(k)) null else optString(k).trim().takeIf { it.isNotEmpty() && it != "null" }

    private fun JSONObject.num(k: String): Double? {
        if (!has(k) || isNull(k)) return null
        val v = opt(k)
        return when (v) {
            is Number -> v.toDouble()
            is String -> v.replace(",", "").replace("元", "").trim().toDoubleOrNull()
            else -> null
        }
    }
}
