package tw.home.poc.ai

import java.time.LocalDate

/**
 * 本機與雲端共用同一份意圖 schema（見 IntentSchema.kt）。
 * 指令刻意寫短：Gemini Nano 的輸入上限約 4000 tokens，系統指令越短，留給輸入的空間越多。
 */
object Prompts {

    fun intentSystem(today: LocalDate = LocalDate.now()): String = """
你是居家倉管 App 的指令解析器。把使用者的一句話轉成 JSON，只輸出 JSON，不要任何說明或 Markdown。
今天是 $today（${weekday(today)}）。相對日期（昨天、上週六）請換算成 YYYY-MM-DD。

JSON 欄位：
{"intent":"query_stock|purchase|consume|discard|asset_event|needs_cloud|unknown",
 "item":字串或null,"quantity":數字或null,"unit":字串或null,
 "amount":數字或null,"store":字串或null,"date":"YYYY-MM-DD"或null,
 "asset":字串或null,"event_type":"maintenance|repair"或null}

規則：
- query_stock：問某物品還有多少、在哪裡、夠不夠。
- purchase：買了東西。amount 是金額（元），quantity/unit 是數量與單位（包、瓶、串、箱、盒、罐、支）。
- consume：用掉、拿走、吃掉物品。
- discard：丟掉、過期、壞掉的耗材。
- asset_event：家電或設備的保養、清洗、更換濾心（maintenance）或維修（repair）。asset 填設備名稱，花費填 amount。
- needs_cloud：需要分析、比較、原因、建議、跨月份統計的問題。
- unknown：和居家物品、採購、設備無關。
- 沒提到的欄位填 null，不要猜。
""".trimIndent()

    fun receiptInstruction(today: LocalDate = LocalDate.now()): String = """
這張圖片如果是台灣的發票或收據，請擷取資訊並只輸出 JSON，不要任何說明：
{"is_receipt":true,"store":字串或null,"date":"YYYY-MM-DD"或null,"total":數字或null,
 "items":[{"name":字串,"quantity":數字或null,"price":數字或null}]}
民國年請轉成西元（例：115 年 = 2026 年）。今天是 $today。
如果不是發票或收據，只輸出 {"is_receipt":false}。
""".trimIndent()

    fun expiryInstruction(today: LocalDate = LocalDate.now()): String = """
從這張商品包裝照片找出「有效期限」（EXP、有效日期、賞味期限、到期日）。只輸出 JSON：
{"expiry":"YYYY-MM-DD"或null,"raw":"照片上看到的原始日期文字或null"}
不要把製造日期（MFG、製造日）當成有效期限。民國年請轉成西元。今天是 $today。
""".trimIndent()

    private fun weekday(d: LocalDate) =
        arrayOf("週一", "週二", "週三", "週四", "週五", "週六", "週日")[d.dayOfWeek.value - 1]
}
