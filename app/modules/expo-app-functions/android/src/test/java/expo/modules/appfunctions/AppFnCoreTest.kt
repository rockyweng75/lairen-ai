package expo.modules.appfunctions

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * ＃111-B：Kotlin 回答邏輯與 shared answerAppFn 對照（案例由 App 的 appFunctionsNative.test.ts 產生）。
 * 需要 org.json 的 JVM 版本（Android 的 org.json 在單元測試裡是空殼）：testImplementation 'org.json:json'。
 * 編譯時看到的是 Android 內建的 org.json，只能用兩邊都有的 API（不用 similar、keySet）。
 */
class AppFnCoreTest {
  private val data: JSONObject by lazy {
    val text = requireNotNull(javaClass.classLoader?.getResource("appfn-cases.json")) { "找不到 appfn-cases.json" }.readText()
    JSONObject(text)
  }

  private fun keysOf(o: JSONObject): Set<String> = o.keys().asSequence().toSet()

  /** 深度比較 JSON 值；數字一律比數值（120 與 120.0 視為相同）。 */
  private fun same(a: Any?, b: Any?): Boolean = when {
    a is JSONObject && b is JSONObject -> keysOf(a) == keysOf(b) && keysOf(a).all { same(a.opt(it), b.opt(it)) }
    a is JSONArray && b is JSONArray -> a.length() == b.length() && (0 until a.length()).all { same(a.opt(it), b.opt(it)) }
    a is Number && b is Number -> a.toDouble() == b.toDouble()
    else -> a == b
  }

  private fun toMap(o: JSONObject?): Map<String, Any?>? = o?.keys()?.asSequence()?.associateWith { k -> o.get(k).takeUnless { it == JSONObject.NULL } }

  @Test
  fun 與_shared_的答案一致() {
    val snaps = data.getJSONObject("snapshots")
    val cases = data.getJSONArray("cases")
    var failures = 0
    for (i in 0 until cases.length()) {
      val c = cases.getJSONObject(i)
      val snap = snaps.opt(c.getString("snap")).takeUnless { it == JSONObject.NULL } as JSONObject?
      val args = if (c.isNull("args")) null else toMap(c.getJSONObject("args"))
      val got = AppFnCore.resultJson(AppFnCore.answer(snap, c.getString("fn"), args, "手機 AI", "2026-12-28T08:00:00.000Z", "test"))
      val want = c.getJSONObject("expect")
      if (!same(got, want)) {
        failures++
        System.err.println("案例 $i ${c.getString("fn")} ${c.opt("args")}\n  預期 $want\n  實際 $got")
      }
    }
    assertEquals("與 shared 不一致的案例數", 0, failures)
  }

  @Test
  fun 收件匣與紀錄只放必要欄位() {
    val r = AppFnCore.answer(JSONObject("""{"enabled":true,"modules":["ledger"]}"""), "recordExpense", mapOf("item" to "午餐", "amount" to 120), "com.google.android.apps.bard", "2026-12-28T08:00:00.000Z", "id1")
    val p = (r as AppFnCore.Result.Ok).pending!!
    val line = JSONObject(AppFnCore.pendingLine(p))
    assertEquals(setOf("id", "fn", "args", "caller", "at"), keysOf(line))
    assertEquals(120, line.getJSONObject("args").get("amount"))
    val log = JSONObject(AppFnCore.logLine("recordExpense", "com.x\u0000y", "2026-12-28T08:00:00.000Z", r))
    assertEquals(setOf("fn", "at", "caller", "result"), keysOf(log))
    assertEquals("com.x y", log.getString("caller"))
    assertEquals("unknown", JSONObject(AppFnCore.logLine("dropTables", "", "t", AppFnCore.Result.Err("unknownFunction", "x"))).getString("fn"))
  }
}
