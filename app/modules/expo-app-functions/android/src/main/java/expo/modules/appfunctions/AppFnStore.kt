package expo.modules.appfunctions

import android.content.Context
import java.io.File
import org.json.JSONObject

/**
 * ＃111-B：App 與原生殼之間的三個檔案（放在 noBackupFilesDir，不進雲端備份、不同步）：
 * - snapshot.json：App 寫好的「已過濾快照」（只含開放模組的最小欄位，不含金額、金鑰、同步設定）
 * - inbox.jsonl：手機 AI 的寫入只追加到這裡，App 打開時取走、重新驗證、變成確認卡
 * - log.jsonl：AI 存取紀錄（功能、時間、呼叫者、結果），App 打開時取走
 * App 與 AppFunctionService 在同一個行程，用同一把鎖。
 */
object AppFnStore {
  private const val SNAPSHOT_MAX = 2 * 1024 * 1024
  private const val INBOX_MAX_LINES = 20
  private const val LOG_MAX_LINES = 200
  private val lock = Any()

  private fun dir(ctx: Context): File = File(ctx.noBackupFilesDir, "appfn").apply { mkdirs() }

  fun writeSnapshot(ctx: Context, json: String) = synchronized(lock) {
    require(json.length <= SNAPSHOT_MAX) { "快照太大" }
    JSONObject(json) // 不是 JSON 就不寫
    val d = dir(ctx)
    val tmp = File(d, "snapshot.json.tmp")
    tmp.writeText(json)
    if (!tmp.renameTo(File(d, "snapshot.json"))) {
      File(d, "snapshot.json").writeText(json)
      tmp.delete()
    }
  }

  fun readSnapshot(ctx: Context): JSONObject? = synchronized(lock) {
    val f = File(dir(ctx), "snapshot.json")
    if (!f.exists() || f.length() > SNAPSHOT_MAX) null else runCatching { JSONObject(f.readText()) }.getOrNull()
  }

  private fun append(ctx: Context, name: String, line: String, max: Int) = synchronized(lock) {
    val f = File(dir(ctx), name)
    val lines = if (f.exists()) f.readLines().filter { it.isNotBlank() } else emptyList()
    f.writeText((lines + line).takeLast(max).joinToString("\n", postfix = "\n"))
  }

  private fun take(ctx: Context, name: String): String = synchronized(lock) {
    val f = File(dir(ctx), name)
    if (!f.exists()) "" else f.readText().also { f.delete() }
  }

  fun appendInbox(ctx: Context, line: String) = append(ctx, "inbox.jsonl", line, INBOX_MAX_LINES)
  fun appendLog(ctx: Context, line: String) = append(ctx, "log.jsonl", line, LOG_MAX_LINES)
  fun takeInbox(ctx: Context): String = take(ctx, "inbox.jsonl")
  fun takeLog(ctx: Context): String = take(ctx, "log.jsonl")
}
