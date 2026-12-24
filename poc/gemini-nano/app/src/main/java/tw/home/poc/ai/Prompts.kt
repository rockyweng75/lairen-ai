package tw.home.poc.ai

import java.time.LocalDate

/**
 * 本機與雲端共用同一份意圖 schema（見 IntentSchema.kt）。
 * 指令刻意寫短：Gemini Nano 的輸入上限約 4000 tokens，系統指令越短，留給輸入的空間越多。
 */
object Prompts {

    fun intentSystem(today: LocalDate = LocalDate.now()): String = """
你是來人 AI App（一家人的居家管理）的指令解析器。把使用者的一句話轉成 JSON，只輸出 JSON，不要任何說明或 Markdown。
今天是 $today（${weekday(today)}）。日期換算成 YYYY-MM-DD（過去的事用過去日期，行程與提醒用未來日期）。

JSON 欄位（沒提到的填 null，不要猜）：
{"intent":"query_stock|purchase|consume|discard|asset_event|ledger_entry|vehicle_event|plan_event|meal_rsvp|bill|life_query|contact_action|navigate|circle_lend|tool|shopping_add|todo|goal|needs_cloud|unknown",
 "item","quantity","unit","amount","store","date","asset","event_type":"maintenance|repair",
 "title","category","entry_type":"Expense|Income","personal":布林,
 "vehicle","record_type":"Fuel|Charge|Service|Repair|Parking","odometer","liters",
 "time":"HH:MM","repeat":"None|Weekly|Monthly|Yearly",
 "meal":"breakfast|lunch|dinner","attend":布林,"bill_action":"remind|paid","due_day",
 "topic":"weather|rain|air|oil|suspension|invoice|rail|bus|holiday|alert|uv|sun|almanac|festival",
 "contact","channel":"call|line|sms","target":"ledger|budget|report|items|shopping|locations|plans|todos|vehicle|life|due|notifications|settings|circles|contacts|history|pet|meals|goals|polls|anniversaries|bills|insurance|tools|scan|devices|messages",
 "circle","direction":"lend|borrow","tool":"timer|dinner","minutes","goal_action":"deposit|create|query"}

規則：
- query_stock：問物品還有多少、在哪、夠不夠。
- purchase：買了東西（item、amount 元、quantity/unit、store）。
- consume：用掉、拿走、吃掉物品；discard：丟掉、過期、壞掉的耗材。
- asset_event：家電設備保養清洗（maintenance）或維修（repair），asset 填設備。
- ledger_entry：記一筆收支，沒有買物品（「午餐 120」「薪水入帳 52000」「電費 1350」）。category：dining/daily/home/transport/utility/fun/other/salary/sell/otherInc；說「個人帳」personal=true。
- vehicle_event：加油（Fuel）、充電、保養換機油（Service）、維修、停車費；里程填 odometer。
- plan_event：未來的行程或紀念日（title、date、time；生日紀念日 repeat=Yearly）。
- meal_rsvp：今天或明天回不回家吃飯（attend）。
- bill：帳單提醒（「管理費 2000 每月 10 號」→remind、due_day）或已繳（「繳了電話費」→paid）。只說「電費 1350」是 ledger_entry。
- life_query：問天氣、下雨、空氣、油價、停班停課、發票對獎、火車、公車、放假、紫外線、日出日落、農民曆、節日。
- contact_action：打電話或傳訊息給某人（contact）。
- navigate：打開某個畫面（target）。
- circle_lend：把物品借給親友（direction=lend）或向親友借（borrow）。
- tool：計時（timer、minutes）或今天吃什麼（dinner）。
- shopping_add：還沒買、要記得買或快沒了，加入採購清單（item、quantity/unit）；已經買了是 purchase。
- todo：待辦或提醒做某件事，沒有幾點（title、date）；有幾點是 plan_event。
- goal：存錢目標。存錢進目標（deposit，title、amount）、新增目標（create，title、amount、date 目標日）、問存了多少或還差多少（query）。
- needs_cloud：分析、比較、原因、建議、跨月份統計。
- unknown：以上都不是。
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
