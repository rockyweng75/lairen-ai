package expo.modules.appfunctions

import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.ResolverStyle
import org.json.JSONArray
import org.json.JSONObject

/**
 * ＃111 讓手機 AI 使用來人：原生殼的驗證與回答邏輯（純 Kotlin，不碰資料庫與金鑰）。
 *
 * 與 @home/shared ai/appFunctions 的 validateAppFnArgs、answerAppFn 逐字對齊；
 * 對照案例 src/test/resources/appfn-cases.json 由 App 的單元測試用 shared 產生並檢查（appFunctionsNative.test.ts），
 * 這裡的 AppFnCoreTest 跑同一份案例。改任何一邊都要重新產生案例。
 */
object AppFnCore {
  const val PENDING_TEXT = "已送到來人等待確認，打開來人按確認後才會寫入。"
  const val MAX_ITEMS = 10

  val NAMES = listOf("queryStock", "searchAll", "lifeInfo", "upcoming", "recordExpense", "recordPurchase", "markUsed", "addShopping", "addPlan")
  val LIFE_KINDS = listOf("weather", "oil", "invoice", "suspension", "holiday")
  private val MODULE_LABEL = mapOf(
    "inventory" to "居家倉管", "life" to "生活資訊", "plans" to "家庭計劃",
    "ledger" to "家計簿（共用帳）", "vehicle" to "車輛管理", "contacts" to "通訊錄",
  )

  private sealed class P(val required: Boolean) {
    class Text(val max: Int, required: Boolean = false) : P(required)
    class Num(val min: Double, val max: Double, val int: Boolean = false, required: Boolean = false) : P(required)
    class Enum(val values: List<String>, required: Boolean = false) : P(required)
    class Date(required: Boolean = false) : P(required)
    class Time(required: Boolean = false) : P(required)
  }

  // LINK_LIMITS：item 40、unit 8、q 60
  private const val ITEM = 40
  private const val UNIT = 8
  private const val Q = 60

  private class Def(val kind: String, val module: String?, val params: LinkedHashMap<String, P>)

  private fun def(kind: String, module: String?, vararg ps: Pair<String, P>) = Def(kind, module, linkedMapOf(*ps))

  private val DEFS: Map<String, Def> = mapOf(
    "queryStock" to def("read", "inventory", "item" to P.Text(ITEM, true)),
    "searchAll" to def("read", null, "q" to P.Text(Q, true)),
    "lifeInfo" to def("read", "life", "kind" to P.Enum(LIFE_KINDS, true)),
    "upcoming" to def("read", null, "days" to P.Num(1.0, 30.0, int = true)),
    "recordExpense" to def("write", "ledger", "item" to P.Text(ITEM, true), "amount" to P.Num(1.0, 9_999_999.0, int = true, required = true)),
    "recordPurchase" to def("write", "inventory", "item" to P.Text(ITEM, true), "qty" to P.Num(0.01, 9999.0), "unit" to P.Text(UNIT), "amount" to P.Num(1.0, 9_999_999.0, int = true)),
    "markUsed" to def("write", "inventory", "item" to P.Text(ITEM, true), "qty" to P.Num(0.01, 9999.0), "unit" to P.Text(UNIT)),
    "addShopping" to def("write", "inventory", "item" to P.Text(ITEM, true), "qty" to P.Num(0.01, 9999.0), "unit" to P.Text(UNIT)),
    "addPlan" to def("write", "plans", "title" to P.Text(ITEM, true), "date" to P.Date(true), "time" to P.Time()),
  )

  fun isWrite(name: String): Boolean = DEFS[name]?.kind == "write"

  sealed class Result {
    abstract val ok: Boolean
    data class Ok(val text: String, val items: List<String>? = null, val pending: Pending? = null) : Result() { override val ok = true }
    data class Err(val code: String, val message: String) : Result() { override val ok = false }
  }
  data class Pending(val id: String, val fn: String, val args: Map<String, Any>, val caller: String, val at: String)

  private fun err(code: String, message: String) = Result.Err(code, message)

  private val FORBIDDEN_PARAM = Regex("key|token|secret|password|passwd|pass|auth|relay|sync|household|invite|seed|backup|pin|cred|session|cookie|bearer", RegexOption.IGNORE_CASE)
  private val KEYLIKE_VALUE = Regex("\\b(sk-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,}|eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]+|[A-Za-z0-9+/_-]{40,}={0,2}|[0-9a-f]{32,})\\b")
  private val CONTROL = Regex("[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff]")
  // 與 JavaScript 的 \s 相同的空白字元
  private val SPACES = Regex("[\\t\\n\\u000b\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+")
  private val NUM_TEXT = Regex("^\\d{1,7}(\\.\\d{1,2})?$")
  private val DATE_RE = Regex("^\\d{4}-\\d{2}-\\d{2}$")
  private val TIME_RE = Regex("^([01]\\d|2[0-3]):[0-5]\\d$")
  private val STRICT_DATE = DateTimeFormatter.ofPattern("uuuu-MM-dd").withResolverStyle(ResolverStyle.STRICT)

  /** 與 deeplink cleanLinkText 相同：控制字元與隱形字元換成空白、連續空白合併、去頭尾 */
  fun cleanText(v: String): String = SPACES.replace(CONTROL.replace(v, " "), " ").trim(' ')

  private fun validDate(v: String): Boolean =
    DATE_RE.matches(v) && runCatching { LocalDate.parse(v, STRICT_DATE) }.isSuccess

  /** JavaScript 的 Math.round(n * 100) / 100 */
  private fun round2(n: Double): Double = Math.floor(n * 100 + 0.5) / 100

  /** 數字轉文字與 JavaScript 相同（整數不帶 .0） */
  fun numText(n: Double): String =
    if (n == Math.rint(n) && Math.abs(n) < 1e15) n.toLong().toString() else n.toString()

  /** 輸入驗證：只接受定義過的參數；文字去控制字元、限長；數字限範圍；日期、時間格式 */
  fun validate(name: String, raw: Map<String, Any?>?): Pair<String, Map<String, Any>>? = validateOrError(name, raw).first

  private fun validateOrError(name: String, raw: Map<String, Any?>?): Pair<Pair<String, Map<String, Any>>?, Result.Err?> {
    val def = DEFS[name] ?: return null to err("unknownFunction", "沒有這個功能")
    val args = LinkedHashMap<String, Any>()
    for ((k, v) in raw ?: emptyMap()) {
      if (FORBIDDEN_PARAM.containsMatchIn(k)) return null to err("invalidArgument", "不接受金鑰或同步設定類參數")
      val p = def.params[k] ?: return null to err("invalidArgument", "不認得的參數：$k")
      if (v is String && KEYLIKE_VALUE.containsMatchIn(v)) return null to err("invalidArgument", "不接受金鑰或同步設定類參數")
      if (v == null || v == "") continue
      when (p) {
        is P.Text -> {
          if (v !is String) return null to err("invalidArgument", "$k 要是文字")
          val c = cleanText(v)
          if (c.length > p.max) return null to err("invalidArgument", "$k 超過 ${p.max} 字")
          if (c.isNotEmpty()) args[k] = c
        }
        is P.Num -> {
          val n = when {
            v is Number -> v.toDouble()
            v is String && NUM_TEXT.matches(v.trim()) -> v.trim().toDouble()
            else -> Double.NaN
          }
          if (!n.isFinite() || n < p.min || n > p.max || (p.int && n != Math.rint(n))) {
            return null to err("invalidArgument", "$k 需在 ${numText(p.min)}–${numText(p.max)}")
          }
          args[k] = round2(n)
        }
        is P.Enum -> {
          if (v !is String || v !in p.values) return null to err("invalidArgument", "$k 只能是 ${p.values.joinToString("、")}")
          args[k] = v
        }
        is P.Date -> {
          if (v !is String || !validDate(v)) return null to err("invalidArgument", "$k 要是 YYYY-MM-DD")
          args[k] = v
        }
        is P.Time -> {
          if (v !is String || !TIME_RE.matches(v)) return null to err("invalidArgument", "$k 要是 HH:MM")
          args[k] = v
        }
      }
    }
    for ((k, p) in def.params) if (p.required && args[k] == null) return null to err("invalidArgument", "缺少 $k")
    return (name to args) to null
  }

  private fun clip(s: String, n: Int = 80): String = if (s.length > n) s.substring(0, n - 1) + "…" else s
  private fun norm(s: String): String = SPACES.replace(s.lowercase(), "")
  private fun md(iso: String): String {
    val base = "${iso.substring(5, 7).toInt()}/${iso.substring(8, 10).toInt()}"
    return if (iso.length > 10) "$base ${iso.substring(11, minOf(16, iso.length))}" else base
  }
  private fun addDays(iso: String, n: Int): String = LocalDate.parse(iso).plusDays(n.toLong()).toString()

  private fun JSONObject.strings(key: String): List<String> {
    val a = optJSONArray(key) ?: return emptyList()
    return (0 until a.length()).map { a.optString(it) }
  }
  private fun JSONObject.rows(key: String): List<JSONObject> {
    val a = optJSONArray(key) ?: return emptyList()
    return (0 until a.length()).mapNotNull { a.optJSONObject(it) }
  }

  /**
   * 執行一次呼叫：驗證 → 快照授權 → 回答（與 answerAppFn 相同）。
   * 快照的 enabled／modules 是 App 寫入時算好的；上鎖或關閉後 App 會重寫快照。
   */
  fun answer(snap: JSONObject?, name: String, raw: Map<String, Any?>?, caller: String, at: String, id: String): Result {
    val (v, e) = validateOrError(name, raw)
    if (e != null) return e
    val (fn, a) = v!!
    val def = DEFS.getValue(fn)
    if (snap == null || !snap.optBoolean("enabled", false)) return err("disabled", "來人沒有開放手機 AI 使用，請到來人的設定打開")
    val modules = snap.strings("modules")
    if (def.module != null && def.module !in modules) return err("notGranted", "「${MODULE_LABEL[def.module]}」沒有開放給手機 AI，或已上鎖")
    if (def.module == null && modules.isEmpty()) return err("notGranted", "沒有開放任何模組給手機 AI")
    if (def.kind == "write") return Result.Ok(PENDING_TEXT, pending = Pending(id, fn, a, clip(caller, 120), at))
    when (fn) {
      "queryStock" -> {
        val q = norm(a.getValue("item") as String)
        val rows = snap.rows("stock").filter { r ->
          norm(r.optString("name")).contains(q) || r.strings("tags").any { norm(it).contains(q) }
        }
        if (rows.isEmpty()) return err("noData", "來人裡沒有「${a["item"]}」")
        val exact = rows.filter { norm(it.optString("name")) == q }
        val list = (exact.ifEmpty { rows }).take(MAX_ITEMS).map { r ->
          val place = if (r.isNull("place")) "" else r.optString("place")
          "${r.optString("name")}：還有 ${numText(r.optDouble("qty", 0.0))} ${r.optString("unit")}${if (place.isNotEmpty()) "，放在$place" else ""}"
        }
        return Result.Ok(list.joinToString("；"), list)
      }
      "searchAll" -> {
        val q = norm(a.getValue("q") as String)
        val rows = snap.rows("search").filter { norm(it.optString("title")).contains(q) || norm(it.optString("sub")).contains(q) }
        if (rows.isEmpty()) return err("noData", "找不到「${a["q"]}」")
        val list = rows.sortedBy { if (norm(it.optString("title")) == q) 0 else 1 }.take(MAX_ITEMS).map { r ->
          val sub = r.optString("sub")
          "${r.optString("kind")}・${r.optString("title")}${if (sub.isNotEmpty()) "（$sub）" else ""}"
        }
        return Result.Ok(list.joinToString("；"), list)
      }
      "lifeInfo" -> {
        val t = snap.optJSONObject("life")?.optString(a.getValue("kind") as String).orEmpty()
        return if (t.isNotEmpty()) Result.Ok(t) else err("noData", "還沒有這項資料，打開來人的生活資訊更新一下")
      }
      "upcoming" -> {
        val days = ((a["days"] as Double?) ?: 7.0).toInt()
        val to = addDays(snap.optString("today"), days)
        val rows = snap.rows("upcoming").filter { it.optString("date").take(10) <= to }
        if (rows.isEmpty()) return Result.Ok("接下來 $days 天沒有要注意的事。", emptyList())
        val list = rows.take(MAX_ITEMS).map { "${md(it.optString("date"))} ${it.optString("title")}" }
        return Result.Ok(list.joinToString("；"), list)
      }
    }
    return err("unknownFunction", "沒有這個功能")
  }

  private fun argsJson(args: Map<String, Any>): JSONObject {
    val o = JSONObject()
    for ((k, v) in args) {
      if (v is Double && v == Math.rint(v)) o.put(k, v.toLong()) else o.put(k, v)
    }
    return o
  }

  /** 收件匣一行（App 打開時 importAppFnInbox 重新驗證） */
  fun pendingLine(p: Pending): String =
    JSONObject().put("id", p.id).put("fn", p.fn).put("args", argsJson(p.args)).put("caller", p.caller).put("at", p.at).toString()

  /** 存取紀錄一行：只記功能、時間、呼叫者、結果 */
  fun logLine(fn: String, caller: String, at: String, r: Result): String =
    JSONObject()
      .put("fn", if (fn in NAMES) fn else "unknown")
      .put("at", at)
      .put("caller", clip(cleanText(caller), 120))
      .put("result", if (r is Result.Err) r.code else "ok")
      .toString()

  /** 測試與除錯用：結果轉成與 shared AppFnResult 相同形狀的 JSON */
  fun resultJson(r: Result): JSONObject = when (r) {
    is Result.Err -> JSONObject().put("ok", false).put("code", r.code).put("message", r.message)
    is Result.Ok -> JSONObject().put("ok", true).put("text", r.text).also { o ->
      r.items?.let { o.put("items", JSONArray(it)) }
      r.pending?.let { o.put("pending", JSONObject().put("fn", it.fn).put("args", argsJson(it.args))) }
    }
  }
}
