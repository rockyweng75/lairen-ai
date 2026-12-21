package tw.home.poc.bench

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters

/**
 * 意圖解析測試集。expected 只列要檢查的欄位；item 用「包含」比對（模型可能輸出「衛生紙」或「抽取式衛生紙」）。
 * 日期以執行當天計算，避免測試集過期。
 */
data class TestCase(
    val input: String,
    val intent: String,
    val item: String? = null,
    val quantity: Double? = null,
    val unit: String? = null,
    val amount: Double? = null,
    val store: String? = null,
    val date: LocalDate? = null,
    val asset: String? = null,
    val eventType: String? = null,
)

object TestCases {
    fun all(today: LocalDate = LocalDate.now()): List<TestCase> {
        val yesterday = today.minusDays(1)
        val lastSat = today.with(TemporalAdjusters.previous(DayOfWeek.SATURDAY))
        return listOf(
            // 查庫存
            TestCase("衛生紙還剩幾包？", "query_stock", item = "衛生紙"),
            TestCase("冰箱還有幾瓶鮮奶", "query_stock", item = "鮮奶"),
            TestCase("洗衣精還夠用嗎", "query_stock", item = "洗衣精"),
            // 採購
            TestCase("昨天在全聯買了洗衣精 199 元", "purchase", item = "洗衣精", amount = 199.0, store = "全聯", date = yesterday),
            TestCase("好市多買了一箱衛生紙 589", "purchase", item = "衛生紙", quantity = 1.0, unit = "箱", amount = 589.0, store = "好市多"),
            TestCase("上週六在家樂福買雞蛋兩盒 130 元", "purchase", item = "雞蛋", quantity = 2.0, unit = "盒", amount = 130.0, store = "家樂福", date = lastSat),
            TestCase("剛剛買了三罐鮪魚罐頭，總共 105", "purchase", item = "鮪魚", quantity = 3.0, unit = "罐", amount = 105.0),
            // 使用
            TestCase("用了 2 包衛生紙", "consume", item = "衛生紙", quantity = 2.0, unit = "包"),
            TestCase("拿了三罐罐頭", "consume", item = "罐頭", quantity = 3.0, unit = "罐"),
            // 丟棄
            TestCase("鮮奶過期了，丟掉一瓶", "discard", item = "鮮奶", quantity = 1.0, unit = "瓶"),
            // 設備
            TestCase("冷氣清洗好了，花了 1800", "asset_event", asset = "冷氣", eventType = "maintenance", amount = 1800.0),
            TestCase("洗衣機壞了，找師傅修好花 2500", "asset_event", asset = "洗衣機", eventType = "repair", amount = 2500.0),
            TestCase("淨水器今天換濾心了", "asset_event", asset = "淨水器", eventType = "maintenance", date = today),
            // 交給雲端
            TestCase("這個月日用品為什麼超支？", "needs_cloud"),
            TestCase("幫我比較這三個月的餐飲花費", "needs_cloud"),
            TestCase("下個月預算怎麼抓比較好", "needs_cloud"),
            // 生活資訊（#108 起不再是 unknown）
            TestCase("今天天氣如何", "life_query"),
            // 無關
            TestCase("講個笑話", "unknown"),
            // 中文金額、加入採購、待辦、存錢目標（與 @home/shared benchmarkCases 相同）
            TestCase("午餐一百二", "ledger_entry", amount = 120.0),
            TestCase("記得買牛奶", "shopping_add", item = "牛奶"),
            TestCase("提醒我倒垃圾", "todo"),
            TestCase("存 500 到旅遊基金", "goal", amount = 500.0),
            TestCase("新增存錢目標 換車 30萬 明年底", "goal", amount = 300000.0),
            TestCase("旅遊基金存多少了", "goal"),
        )
    }
}
