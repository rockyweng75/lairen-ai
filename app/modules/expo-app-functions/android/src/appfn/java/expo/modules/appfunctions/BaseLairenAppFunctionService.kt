package expo.modules.appfunctions

import androidx.annotation.RequiresApi
import androidx.appfunctions.AppFunctionDeclaration
import androidx.appfunctions.AppFunctionDeniedException
import androidx.appfunctions.AppFunctionFunctionNotFoundException
import androidx.appfunctions.AppFunctionInvalidArgumentException
import androidx.appfunctions.AppFunctionSerializable
import androidx.appfunctions.AppFunctionService
import androidx.appfunctions.AppFunctionServiceEntryPoint
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * 來人回給手機 AI 的結果。
 *
 * @property ok 是否成功；查不到資料時為 false，text 會說明原因
 * @property text 可以直接念給使用者聽的一句話（台灣繁體中文）
 * @property items 逐項清單（最多 10 項），沒有清單時為空
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
class LairenReply(val ok: Boolean, val text: String, val items: List<String>)

/**
 * ＃111-B：讓手機 AI（Android 16 以上的 AppFunctions，例如 Gemini）使用來人。
 *
 * 只有用建置旗標 lairen.appFunctions=true 打包時才編譯（src/appfn）。appfunctions-compiler 產生
 * LairenAppFunctionService 與 assets/lairen_app_functions.xml。
 * - 唯讀函式只讀 App 寫好的快照（AppFnStore），不碰資料庫與金鑰；App 沒開也能回答
 * - 寫入函式只追加到收件匣，使用者打開來人按確認後才經 mutations 寫入
 * - 每次呼叫記一行存取紀錄（AppFunctionService 不提供呼叫者套件，記為「手機 AI」）
 * 驗證與回答邏輯在 AppFnCore（與 @home/shared answerAppFn 對齊，有對照測試）。
 */
@RequiresApi(36)
@AppFunctionServiceEntryPoint(serviceName = "LairenAppFunctionService", appFunctionXmlFileName = "lairen_app_functions")
abstract class BaseLairenAppFunctionService : AppFunctionService() {

  private suspend fun call(fn: String, args: Map<String, Any?>): LairenReply = withContext(Dispatchers.IO) {
    val at = DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC).format(Instant.now())
    val snap = AppFnStore.readSnapshot(this@BaseLairenAppFunctionService)
    val r = AppFnCore.answer(snap, fn, args, CALLER, at, UUID.randomUUID().toString())
    runCatching { AppFnStore.appendLog(this@BaseLairenAppFunctionService, AppFnCore.logLine(fn, CALLER, at, r)) }
    when (r) {
      is AppFnCore.Result.Ok -> {
        r.pending?.let { AppFnStore.appendInbox(this@BaseLairenAppFunctionService, AppFnCore.pendingLine(it)) }
        LairenReply(true, r.text, r.items.orEmpty())
      }
      is AppFnCore.Result.Err -> when (r.code) {
        "invalidArgument" -> throw AppFunctionInvalidArgumentException(r.message)
        "unknownFunction" -> throw AppFunctionFunctionNotFoundException(r.message)
        "noData" -> LairenReply(false, r.message, emptyList())
        else -> throw AppFunctionDeniedException(r.message) // disabled、notGranted、locked
      }
    }
  }

  /**
   * 查來人裡某樣物品還有多少、放在哪裡（居家倉管）。
   *
   * @param item 物品名稱，例如「衛生紙」，最多 40 字
   * @return 每樣符合的物品一句：剩餘數量與放的位置
   */
  @AppFunctionDeclaration(isDescribedByKDoc = true)
  suspend fun queryStock(item: String): LairenReply = call("queryStock", mapOf("item" to item))

  /**
   * 搜尋來人裡的物品、設備、共用帳目與固定支出、行程與紀念日、車輛、聯絡人（只限使用者開放的項目，不含金額）。
   *
   * @param q 要找的字，最多 60 字
   * @return 最多 10 筆，每筆標出類型
   */
  @AppFunctionDeclaration(isDescribedByKDoc = true)
  suspend fun searchAll(q: String): LairenReply = call("searchAll", mapOf("q" to q))

  /**
   * 來人已下載的生活資訊：天氣、油價、發票、停班停課、放假。
   *
   * @param kind 只能是 weather（天氣）、oil（油價）、invoice（發票）、suspension（停班停課）、holiday（放假）
   * @return 一句話說明
   */
  @AppFunctionDeclaration(isDescribedByKDoc = true)
  suspend fun lifeInfo(kind: String): LairenReply = call("lifeInfo", mapOf("kind" to kind))

  /**
   * 接下來幾天要注意的事：物品到期、繳費、行程、車輛保養。
   *
   * @param days 往後看幾天，1 到 30，沒給就是 7 天
   * @return 依日期排序，最多 10 筆
   */
  @AppFunctionDeclaration(isDescribedByKDoc = true)
  suspend fun upcoming(days: Int? = null): LairenReply = call("upcoming", mapOf("days" to days))

  /**
   * 在家計簿記一筆共用支出。不會直接寫入：送到來人等待確認，使用者打開來人按確認後才記下。
   *
   * @param item 花在什麼，例如「午餐」，最多 40 字
   * @param amount 金額（新台幣整數元），1 到 9999999
   * @return 已送到來人等待確認
   */
  @AppFunctionDeclaration(isDescribedByKDoc = true)
  suspend fun recordExpense(item: String, amount: Int): LairenReply = call("recordExpense", mapOf("item" to item, "amount" to amount))

  /**
   * 記錄買了什麼東西（居家倉管加庫存）。不會直接寫入：送到來人等待確認。
   *
   * @param item 買了什麼，最多 40 字
   * @param qty 數量，0.01 到 9999，沒給就是 1
   * @param unit 單位，例如「包」，最多 8 字
   * @param amount 花了多少錢（新台幣整數元），可不給
   * @return 已送到來人等待確認
   */
  @AppFunctionDeclaration(isDescribedByKDoc = true)
  suspend fun recordPurchase(item: String, qty: Double? = null, unit: String? = null, amount: Int? = null): LairenReply =
    call("recordPurchase", mapOf("item" to item, "qty" to qty, "unit" to unit, "amount" to amount))

  /**
   * 記錄用掉了什麼東西（居家倉管扣庫存）。不會直接寫入：送到來人等待確認。
   *
   * @param item 用掉什麼，最多 40 字
   * @param qty 數量，0.01 到 9999，沒給就是 1
   * @param unit 單位，最多 8 字
   * @return 已送到來人等待確認
   */
  @AppFunctionDeclaration(isDescribedByKDoc = true)
  suspend fun markUsed(item: String, qty: Double? = null, unit: String? = null): LairenReply =
    call("markUsed", mapOf("item" to item, "qty" to qty, "unit" to unit))

  /**
   * 加入家裡的採購清單。不會直接寫入：送到來人等待確認。
   *
   * @param item 要買什麼，最多 40 字
   * @param qty 數量，0.01 到 9999，可不給
   * @param unit 單位，最多 8 字
   * @return 已送到來人等待確認
   */
  @AppFunctionDeclaration(isDescribedByKDoc = true)
  suspend fun addShopping(item: String, qty: Double? = null, unit: String? = null): LairenReply =
    call("addShopping", mapOf("item" to item, "qty" to qty, "unit" to unit))

  /**
   * 在家庭計劃新增行程。不會直接寫入：送到來人等待確認。
   *
   * @param title 行程名稱，最多 40 字
   * @param date 日期，格式 YYYY-MM-DD
   * @param time 時間，格式 HH:MM（24 小時制），全天行程不給
   * @return 已送到來人等待確認
   */
  @AppFunctionDeclaration(isDescribedByKDoc = true)
  suspend fun addPlan(title: String, date: String, time: String? = null): LairenReply =
    call("addPlan", mapOf("title" to title, "date" to date, "time" to time))

  private companion object {
    const val CALLER = "手機 AI"
  }
}
