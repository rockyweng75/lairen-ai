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
    // #108 新意圖的欄位（與 @home/shared ai/intentCatalog 相同；舊輸出沒有，一律選填）
    val title: String? = null,
    val category: String? = null,
    val entryType: String? = null,
    val personal: Boolean? = null,
    val vehicle: String? = null,
    val recordType: String? = null,
    val odometer: Double? = null,
    val liters: Double? = null,
    val time: String? = null,
    val repeat: String? = null,
    val meal: String? = null,
    val attend: Boolean? = null,
    val billAction: String? = null,
    val dueDay: Int? = null,
    val topic: String? = null,
    val contact: String? = null,
    val channel: String? = null,
    val target: String? = null,
    val circle: String? = null,
    val direction: String? = null,
    val tool: String? = null,
    val minutes: Double? = null,
    /** 存錢目標：deposit／create／query（名稱放 title、目標日放 date） */
    val goalAction: String? = null,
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
        title?.let { add("標題=$it") }
        recordType?.let { add("車輛=$it") }
        topic?.let { add("主題=$it") }
        target?.let { add("畫面=$it") }
    }.joinToString("・")

    companion object {
        val INTENTS = setOf(
            "query_stock", "purchase", "consume", "discard", "asset_event",
            "ledger_entry", "vehicle_event", "plan_event", "meal_rsvp", "bill",
            "life_query", "contact_action", "navigate", "circle_lend", "tool",
            "shopping_add", "todo", "goal",
            "needs_cloud", "unknown",
        )
        val RECORD_TYPES = setOf("Fuel", "Charge", "Service", "Repair", "Parking")
        val LIFE_TOPICS = setOf("weather", "rain", "air", "oil", "suspension", "invoice", "rail", "bus", "holiday", "alert", "uv", "sun", "almanac", "festival")
        val NAV_TARGETS = setOf("ledger", "budget", "report", "items", "shopping", "locations", "plans", "todos", "vehicle", "life", "due", "notifications", "settings", "circles", "contacts", "history",
            "pet", "meals", "goals", "polls", "anniversaries", "bills", "insurance", "tools", "scan", "devices", "messages")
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
            title = o.str("title"),
            category = o.str("category"),
            entryType = o.str("entry_type")?.takeIf { it in setOf("Income", "Expense") },
            personal = o.bool("personal"),
            vehicle = o.str("vehicle"),
            recordType = o.str("record_type")?.takeIf { it in Intent.RECORD_TYPES },
            odometer = o.num("odometer"),
            liters = o.num("liters"),
            time = o.str("time"),
            repeat = o.str("repeat")?.takeIf { it in setOf("None", "Weekly", "Monthly", "Yearly") },
            meal = o.str("meal")?.takeIf { it in setOf("breakfast", "lunch", "dinner") },
            attend = o.bool("attend"),
            billAction = o.str("bill_action")?.takeIf { it in setOf("remind", "paid") },
            dueDay = o.num("due_day")?.toInt()?.takeIf { it in 1..31 },
            topic = o.str("topic")?.takeIf { it in Intent.LIFE_TOPICS },
            contact = o.str("contact"),
            channel = o.str("channel")?.takeIf { it in setOf("call", "line", "sms") },
            target = o.str("target")?.takeIf { it in Intent.NAV_TARGETS },
            circle = o.str("circle"),
            direction = o.str("direction")?.takeIf { it in setOf("lend", "borrow") },
            tool = o.str("tool")?.takeIf { it in setOf("timer", "dinner") },
            minutes = o.num("minutes")?.takeIf { it > 0 && it <= 1440 },
            goalAction = (o.str("goal_action") ?: o.str("goalAction"))?.takeIf { it in setOf("deposit", "create", "query") },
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
            "ledger_entry" -> if (r.amount == null) "amount" else null
            "vehicle_event" -> if (r.recordType == null) "record_type" else null
            "plan_event" -> if (r.title == null) "title" else if (r.date == null) "date" else null
            "meal_rsvp" -> if (r.attend == null) "attend" else null
            "bill" -> if (r.title == null) "title" else if (r.billAction == null) "bill_action" else null
            "life_query" -> if (r.topic == null) "topic" else null
            "contact_action" -> if (r.contact == null) "contact" else null
            "navigate" -> if (r.target == null) "target" else null
            "circle_lend" -> if (r.item == null) "item" else null
            "tool" -> if (r.tool == null) "tool" else null
            "shopping_add" -> if (r.item == null) "item" else null
            "todo" -> if (r.title == null) "title" else null
            "goal" -> when {
                r.goalAction == null -> "goal_action"
                r.goalAction == "deposit" && r.amount == null -> "amount"
                r.goalAction == "create" && r.title == null -> "title"
                r.goalAction == "create" && r.amount == null -> "amount"
                else -> null
            }
            else -> null
        }
        if (missing != null) return ParseResult.Invalid("缺少必要欄位 $missing")
        if (r.date != null && !Regex("""\d{4}-\d{2}-\d{2}""").matches(r.date)) return ParseResult.Invalid("日期格式錯誤：${r.date}")
        if (r.time != null && !Regex("""([01]\d|2[0-3]):[0-5]\d""").matches(r.time)) return ParseResult.Invalid("時間格式錯誤：${r.time}")
        if ((r.amount ?: 0.0) < 0 || (r.quantity ?: 0.0) < 0 || (r.odometer ?: 0.0) < 0) return ParseResult.Invalid("數值不可為負")
        return ParseResult.Ok(r)
    }

    private fun JSONObject.str(k: String): String? =
        if (!has(k) || isNull(k)) null else optString(k).trim().takeIf { it.isNotEmpty() && it != "null" }

    private fun JSONObject.bool(k: String): Boolean? {
        if (!has(k) || isNull(k)) return null
        return when (val v = opt(k)) {
            is Boolean -> v
            "true" -> true
            "false" -> false
            else -> null
        }
    }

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
