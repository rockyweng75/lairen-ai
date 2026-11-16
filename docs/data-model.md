# 居家倉管＋家計簿 App — 資料模型與開發規格

## 開發原則
1. **先靜態、後實作**：每個功能先以 Claude Design 產出靜態頁面（假資料）驗證操作流程，定稿後才由 Claude Code 實作 API 與真實資料。
2. 靜態頁需可完整操作（新增、編輯、刪除、確認、復原等流程皆可點擊驗證）；以手機尺寸（390×844）設計。
2a. 詳情頁依使用頻率排版：高頻動作置頂，低頻資訊（憑證、排程、基本資料）收合，少用操作（編輯、刪除）以 icon 直接放在頁首，不使用「⋯」選單；清單項目採左滑顯示「編輯／刪除」（iOS／Android 慣例）。
3. 假資料（mock）的結構必須與本文件資料模型一致，實作時只需把 mock 換成 API 呼叫。
4. 表單與 AI 助手共用同一組 API；AI 寫入前一律顯示預填表單卡片供使用者確認。

5. **設計系統**：顏色、字級、間距、圓角與 15 個共用元件以「居家倉管」設計系統為準（https://claude.ai/artifact/KkDBpsdUsqL2VC4LQKbRUh）；實作時引用 token 名稱，不寫死色碼。

## 技術
- App：React Native（Expo）
- 後端：Node.js（TypeScript）＋ NestJS ＋ Drizzle ORM ＋ PostgreSQL（雲端部署）；前後端以 npm workspaces 共用型別與驗證 schema（zod）
- 即時同步：Socket.IO（NestJS Gateway）；離線：App 端 SQLite 快取＋待送佇列
- 認證：自建帳號（argon2 雜湊）＋ JWT access／refresh token，邀請碼加入家庭
- AI：本機優先的混合架構
  - Android 本機：Gemini Nano（ML Kit GenAI Prompt API，以原生模組橋接到 React Native）
  - 雲端備援：Claude API（Tool Use）；iOS 與不支援本機模型的 Android 一律走雲端

## 通用欄位
所有業務資料表皆含：`Id (Guid)`、`HouseholdId`、`CreatedAt`、`CreatedBy`、`UpdatedAt`、`IsDeleted`（軟刪除，供同步用）。

---

## 1. 家庭與成員
**Household**：Name
**Invitation**：HouseholdId、Code（6 碼，排除易混淆字元）、Role、ExpiresAt（7 天）、UsedAt?、RevokedAt?、CreatedBy
- 單次使用；重新產生時舊碼立即失效；管理者可撤銷未使用的邀請
**User**：Email、DisplayName、EInvoiceCarrier?（手機條碼，格式 `/` ＋ 7 碼 [0-9A-Z.+-]）、ShareCarrier（是否讓家庭成員出示）
- 手機條碼以 Code 39 在 App 端產生條碼供結帳掃描；暫不串接財政部 API（個人無法申請），後續可走 QR／CSV 匯入
**Membership**：HouseholdId、UserId、Role（Admin / Member）
- 家庭至少保留一位 Admin（降級、移除、離開時檢查）；移除成員時其個人帳目隨之移出，共用資料保留
**HouseholdModule**：HouseholdId、ModuleKey、IsEnabled、SortOrder
- ModuleKey：inventory（居家倉管）/ ledger（家計簿）/ smarthome（智能設備）/ network（網路管理）/ plans（家庭計劃）/ vehicle（車輛管理）
- 模組清單定義在程式碼（registry），資料表只存各家庭的啟用狀態；停用只隱藏入口，不刪資料；僅 Admin 可變更
- 各模組共用：家庭成員、AI 助手；模組產生的費用在資料層寫入 LedgerEntry
- 每個模組有自己的首頁與底部選單，畫面內容不跨模組（例：倉管首頁不顯示收支）

## 2. 物品
**Location**（樹狀）：Name、ParentId?、SortOrder
- 最多 4 層；同一層名稱不可重複；搬移時不可移到自己或子孫底下
- 刪除：有子位置需先處理；有物品（Batch／Asset）需指定搬移目標；軟刪除可復原
**Category**：Name、ParentId?、Icon
**Tag**：Name、Color
**ItemTag**：ItemId、TagId

**Item**（品項）
- Name、CategoryId、DefaultLocationId?、PhotoUrl?、Barcode?
- TrackingType：`Consumable`（耗材）/ `Asset`（設備）
- BaseUnit：最小單位（例：包）
- SafetyStock?：安全存量（以 BaseUnit 計，耗材適用）
- TrackExpiry：是否追蹤效期（false 則表單不顯示效期欄位、不列入補登提醒）
- Icon?：自己挑的品項圖示（線條圖示名稱）。null 時依名稱與標籤自動配對（`@home/shared` itemIcon：關鍵字對照、最長關鍵字優先；配不到時耗材用箱子、設備用插頭），完全離線
- Note

**UnitConversion**：ItemId、UnitName（例：串、箱）、FactorToBase（例：串=12、箱=72）

**Batch**（耗材批次）
- ItemId、LocationId、ExpiryDate?（可不填）、PurchaseLineId?
- ExpirySource?：Manual / AiOcr（null = 未填）
- ExpiryPhotoUrl?：效期照片（供 AI OCR 與日後查證）
- 剩餘數量 = 該批次 StockTransaction 加總（不直接存數量）

**Asset**（設備單件）
- ItemId、LocationId、SerialNumber?、PurchaseDate、PurchaseLineId?
- WarrantyUntil?、Status（InUse / Repairing / Disposed / Sold）

**AssetDocument**（保固憑證照片）
- AssetId、Type（WarrantyCard 保固卡 / Receipt 購買憑證 / SerialLabel 機身序號 / RepairOrder 維修單 / Manual 說明書 / Other）
- PhotoUrl（私有物件儲存，僅家庭成員可存取）、ThumbnailUrl、TakenAt、Note?、AssetEventId?（維修單對應事件）
- 必要憑證：WarrantyCard、Receipt、SerialLabel；缺漏時於設備詳情提示，保固到期前 30 天提醒並附上憑證

## 3. 異動與事件
**StockTransaction**（耗材庫存異動，唯一數量來源）
- ItemId、BatchId、Type（In / Use / Discard / Adjust）
- QuantityBase（正負值，最小單位）、InputQuantity、InputUnit（保留使用者原輸入）
- Reason?、SourceMessageId?、AssetEventId?
- OccurredOn?：實際發生日（用完補登可選過去的日期；沒有時以建立時間為準）

**用完再補登**（平常不用記，用完了再補登）
- 補登「用完 1 個基本單位」或「全部用完」，日期可選今天、昨天、前天、一週前或自訂（不可晚於今天）
- 全部用完：歸零並加入採購清單（沿用上次買進的數量與單位）；復原時一併撤銷
- 推估（`@home/shared` usage）：用量＝最近 180 天內用掉的數量 ÷ 從第一次買進到最後一次用完的天數（至少 7 天）；剩下天數＝（庫存 − 上次紀錄後推估已用量）÷ 每日用量
- 至少 2 次用完紀錄才推估，不足時顯示「再補登 N 次就能推估」；推估 7 天內用完為「快用完」；丟棄不算用量
- 所有預估的文字一律標示「推估」與依據，例：「推估：衛生紙約 7 天後用完」「依近 9 次用完紀錄推算，實際可能不同」
- 首頁「該補貨了」列出已用完與快用完（低於安全存量的仍列在「庫存不足」）；通知中心以「庫存不足」類別通知，主要動作「加入採購清單」

**AssetEvent**（設備生命週期）
- AssetId、Type（Repair / Maintenance / ConsumableReplace / Dispose / Sell）
- EventDate、Description、Cost?、Income?（轉賣）
- LedgerEntryId?、SourceMessageId?
- 耗材更換時產生對應 StockTransaction（Use）
- ReplacedByItemId?（Dispose / Sell 時選填「換成哪一台」，不可是自己）；丟棄或轉賣後可「恢復使用」：狀態改回 InUse，最近一筆 Dispose／Sell 紀錄軟刪除
- 已丟棄、已轉賣的設備不出現在物品清單（設備分頁底部顯示「已丟棄或轉賣 N 項」連到丟棄與替換）

**MaintenanceSchedule**
- AssetId、Type（Maintenance / ConsumableReplace）、ConsumableItemId?
- IntervalDays、LastDoneAt?、NextDueAt

## 4. 採購
**ShoppingListItem**
- ItemId? 或 FreeText、Quantity、Unit
- Source（Auto 低於安全存量 / Manual）、Status（Pending / Bought / Cancelled）

**Purchase**：PurchaseDate、Store?、PaymentMethod、Total?（可稍後補）、OwnerUserId?、LedgerEntryId、SourceMessageId?
**PurchaseLine**：PurchaseId、ItemId?（null = 只記帳不入庫，用 FreeText）、FreeText?、Quantity、Unit、Amount、ExpiryDate?（可不填，帶入 Batch）
- ShoppingListItemId?：對應採購清單項（有值 = 計畫內，完成時清單項轉 Bought）
- UnplannedReason?：Impulse（衝動）/ Promotion（促銷囤貨）/ Urgent（臨時需要）/ Other；ShoppingListItemId 為 null 時填寫
- 補登購買：PurchaseDate 可早於建立日；同一流程可混合清單內、清單外與只記帳品項
- 完成採購（簡化流程）：只需確認數量，金額填發票總額一筆即可（不需逐項單價），也可留空先入庫；留空時 LedgerEntry 標記待補金額，列入首頁待辦；日期／商店／付款方式／歸屬預設沿用上次，收合於一行可修改；完成後提供復原
- 完成採購時：耗材 → 建 Batch＋StockTransaction(In)；設備 → 建 Asset；並產生 LedgerEntry

## 5. 家計簿
**LedgerCategory**：Name、Type（Income / Expense）、ParentId?
**LedgerEntry**
- Type（Income / Expense）、Amount、Date、LedgerCategoryId
- PaymentMethod（Cash / CreditCard / Bank / MobilePay / Other）
- OwnerUserId?（null = 家庭共用；有值 = 個人帳，僅本人可見）
- Source（Purchase / Repair / Sell / Manual）、SourceRefId?
- Note、SourceMessageId?

**Budget**：Month（yyyy-MM）、LedgerCategoryId、Amount、OwnerUserId?
- LedgerEntry.Amount 可為 null＝金額待補（來自倉管採購未填），不計入合計，於家計簿總覽與倉管首頁「待補資料」提示
- 預算狀態：使用率 ≥ 80% 警示、> 100% 超支；個人帳預設不設預算
- 刪除或修改來自採購的帳目，不影響倉管的入庫紀錄

## 6. 家庭計劃
**PlanEvent**（行程與待辦共用一張表）
- Kind（Event 行程 / Todo 待辦）、Title、StartDate、EndDate?（多天行程；不可與重複並用）
- AllDay、StartTime?、Repeat（None / Weekly / Monthly / Yearly）、Remind（None / OnTime / Min30 / Day1）
- Assignees：多選成員；空值＝全家
**PlanException**：PlanEventId、Date（單次刪除重複項）
**PlanCompletion**：PlanEventId、Date、CompletedBy（重複待辦逐次完成）
- 刪除重複項時可選「只刪這一次」或「刪除所有重複」；編輯重複項套用到全部
- 成員篩選：選某人時顯示他的與全家的項目
- 待辦：完成重複待辦時自動排下一次；可「延到明天」；倉管的低庫存、保養提醒可轉成待辦（SourceRef）
**SavingsGoal**：Name、TargetAmount、TargetDate、Color、PlanEventId?（月曆目標日）
**SavingsDeposit**：SavingsGoalId、Amount、Date、UserId → 家計簿記為「儲蓄」轉帳（不計支出）；刪除目標時已存金額轉回未分配
- 每月需存＝剩餘金額 ÷ 剩餘月數；進度低於時間比例 90% 標示「落後」

## 7. 車輛管理
**Vehicle**：Name、Model、Year、Plate、Kind（Gasoline / EV / Hybrid）、Odometer、OdometerAt
- ServiceEveryKm、ServiceEveryMonths、LastServiceKm、LastServiceDate（保養以里程或時間先到者為準）
- InsuranceExpiry、InspectionDue?（出廠滿 5 年每年驗車）
**VehicleRecord**：VehicleId、Type（Fuel / Charge / Service / Repair / Tax / Insurance / Parking）、Date、Odometer?、Amount、Liters?、FullTank、Note、IsRegularService、LedgerEntryId
- 加油、充電、保養、維修必填里程；里程大於目前值時自動更新車輛里程
- 油耗只用「加滿到加滿」區間計算：km ÷ 公升；低於平均 90% 標紅
- IsRegularService＝true 時重設 LastServiceKm／Date
- 每筆紀錄同步寫入家計簿「交通」支出；刪除時一併刪除
- 里程更新驗證：不可小於目前值；單次增加 > 5,000 km 需確認
- 統計：每公里成本＝期間總花費 ÷ 行駛里程（含能源、保養維修、稅費保險停車）；月均里程不含未滿月
- 固定提醒：使用牌照稅 4/1–4/30、汽車燃料使用費 7/1–7/31（汽油車）、強制險到期、驗車

## 8. AI 助手
**引擎（決策 2026-11-16：本機優先，可自選線上模型；取代 2026-11-13「不接雲端」）**
- 順序：裝置端 Gemini Nano（ML Kit GenAI Prompt API，`app/modules/expo-local-ai`）→ 線上模型（有開啟才用）→ 內建規則（`@home/shared` ai/intent）
- 線上模型（自備 API 金鑰，`@home/shared` ai/online）：Google Gemini、Anthropic Claude、OpenAI、OpenAI 相容（OpenRouter、DeepSeek、Groq、Ollama、LM Studio 等自訂網址）；預設關閉，按「測試並開啟」連線成功才開啟
  - 設定與金鑰只存在這台裝置（`ai.online`），不寫進變更紀錄、不放進邀請、不同步給家人
  - 送出的內容：使用者這句話＋家裡的物品名稱（最多 200 個）；照片縮到 1024px JPEG 後送出；不送數量、金額或帳目
  - 分析類問題（needs_cloud）：先顯示要送出的彙總（共用帳近 3 個月分類支出＋本月預算，不含個別帳目、備註、個人帳），使用者按「送出並分析」才送；沒有線上模型時引導到報表／預算頁
  - 失敗（逾時 25 秒、金鑰無效、額度、輸出不合 schema）退回內建規則並說明原因
- 設定：自動（預設）／只用內建規則（完全不送出資料，也不能辨識照片）
- Message 記錄 Engine（Local / Online / Rules）與 Provider，畫面標示「線上模型（Google Gemini）・已傳送文字／照片／彙總數字」
- 所有引擎共用同一套意圖 schema 與確認卡片，寫入前一律由使用者確認
**照片辨識（需要線上模型，`@home/shared` ai/vision）**：助手相機按鈕「拍照／從相簿選擇」，或從其他 App 分享照片進來
- 收據 → 列出品項與總額，「開啟採購單確認」帶入補登購買（日期、商店、品項、金額；比對家裡物品與採購清單），逐項確認後才寫入
- 效期標籤 → 「補效期」卡片：寫入該物品最舊未填效期的批次（都有就寫最新批次），並開啟效期追蹤
- 商品 → 快速回覆「還剩多少／用完了／買了」
**分享進 App（Android）**：其他 App（Gemini、Google 智慧鏡頭、相機、相簿）分享文字或照片 → 開啟助手直接處理；文字走一般解析、照片走辨識（`expo-share-intent`，需要重新打包，Expo Go 不支援）
**對話**：只存在這台裝置（每位成員各自一份，最多 200 則），不寫入變更紀錄、不同步給家人
**Message**：Role（User / Assistant）、Text、Engine、Provider?、Card?（待確認卡片）、Photo?（本機照片路徑）、Consent?（待同意的彙總）、Receipt?（收據辨識結果）
- 各異動表以 `SourceMessageId` 追溯資料由哪段對話產生
- 確認卡片狀態：Pending（可修改欄位）→ Confirmed（寫入，顯示連結）／ Cancelled（不寫入）；缺必要欄位（金額）時阻擋並提示
- 查詢類問題直接回答，不產生卡片；使用耗材預設 FEFO 扣批次

---

## 衍生規則
- 庫存量 = Σ StockTransaction.QuantityBase（依 Item / Batch / Location 彙總）
- 使用耗材時預設扣最早到期的批次（FEFO）
- 庫存 < SafetyStock 且無 Pending 清單項 → 自動建立 ShoppingListItem
- NextDueAt 到期前推播提醒；Batch 到期前推播提醒
- 效期允許不填：TrackExpiry = true 且 ExpiryDate 為 null 的批次，列入首頁「效期待補」清單，不阻擋入庫
- 效期 AI OCR（Phase 2）：採購時或事後對批次拍照 → Claude 辨識日期（支援 2026.12.01、EXP 01/12/26、民國年等格式）→ 以預填表單卡片確認後寫入，ExpirySource = AiOcr；辨識失敗則維持未填

## 靜態頁面清單（Phase 2，家計簿模組）
1. 總覽：月份切換、共用／個人切換、收支結餘與預算進度、待補金額、分類與預算、明細（左滑編輯／刪除）、記一筆（✓ 已完成）
2. 報表：近 6 月支出長條（含預算線，點選切換月份）、本月支出／近 3 月平均／儲蓄率、分類占比與月增減、自動提示（大增分類、超支、非計畫購買）（✓ 已完成）
3. 預算設定：分類預算即時編輯、建議值＝近 3 月平均取整 500、沿用上月、未儲存提示列（✓ 已完成）

## 靜態頁面清單（Phase 3，家庭計劃模組）
1. 月曆：月份切換、今天、成員篩選、日格彩點（依成員）、多天行程底色、選日看當天清單、待辦勾選、新增／編輯（行程／待辦、成員、多天、全天／時間、重複、提醒）、左滑刪除（重複項可只刪單次）（✓ 已完成）
2. 待辦清單：逾期／今天／7 天內／之後／已完成分組、快速新增（期限、指派）、左滑延到明天／刪除（✓ 已完成）
3. 儲蓄目標：進度環、每月需存、存入（建議金額）、新增／編輯、左滑刪除（✓ 已完成）

## 靜態頁面清單（Phase 4，車輛管理模組）
1. 總覽：車輛切換（汽車／電動機車）、里程更新、平均油耗、今年花費、接下來（保養進度條、強制險、驗車、稅費）、快捷記錄、紀錄篩選與左滑編輯／刪除（✓ 已完成）
2. 統計：車輛切換、6 月總花費／每公里成本／平均油耗／月均里程、每月花費堆疊長條（點選看明細）、油耗趨勢（加滿點、平均線、最佳最差最近 3 次）、花費組成、自動提示（季節油耗、保養佔比、汽機車每公里成本比較）（✓ 已完成）

## 紀錄與總覽（由現有資料計算，不新增資料表）
- **異動紀錄**（物品頁「紀錄」、物品詳情「全家紀錄」）：全家的入庫、用掉、丟棄、盤點調整，依日期分組（用完補登用實際日期），可依類型、成員篩選與搜尋；自己 24 小時內的異動可左滑撤銷，採購產生的入庫不在這裡撤銷（整筆撤銷）
- **丟棄與替換**：已丟棄／轉賣的設備（用了多久、修理次數與花費、保養次數、換成哪台）與丟掉的耗材（數量、原因；金額依最近一次買價推估並標示）；今年丟掉的耗材次數、推估金額、最常丟（2 次以上）
- **到期總覽**（首頁「即將到期」「保養提醒」的「全部」）：30 天內的效期批次、保養排程、保固到期（含剛過期 30 天內），分「已過期／7 天內／30 天內」；過期批次可直接丟棄（可復原）；已丟棄的設備不列
- **已買**（採購清單「待買／已買」）：近 90 天清單劃掉的項目（計畫內）與採購明細中清單外的品項（衝動、促銷、臨時、清單外），左滑「再買一次」
- **存入明細**（儲蓄目標點進去）：每筆存入的日期、存入者與金額，可刪除（連同家計簿轉帳，可復原）
- **條碼與發票品名**（物品詳情）：綁定的條碼與記住的發票品名，左滑解除（可復原）

## 通知中心（全家共用）
**NotificationRule**（家庭層級，管理者設定）：Category（Stock / Expiry / Maintenance / Todo / Budget / Vehicle）、Audience（All / Owner 負責人 / Admin）、LeadDays?
**NotificationPreference**（個人）：Category、Delivery（Push / Digest / Off）、QuietFrom、QuietTo、DigestTime
**Notification**：UserId、Category、ModuleKey、Title、Body、SourceRef（物品／待辦／車輛…）、Action（主要動作代碼）、State（Open / Done / Snoozed / Dismissed）、ReadAt?、SnoozeUntil?
- 完成或略過時記下 Title、Body、Category、HandledAt（通知條件消失後仍可在「已處理」看到，保留 30 天）；略過的可「移回待處理」
- 每則通知最多一個主要動作（標記已用完、完成、記錄保養、查看清單），另有「明天再提醒」（延到下次摘要時間）與「略過」，皆可復原
- 勿擾時段內只累積不推播；Digest 類別合併為每日一則摘要
- 依模組篩選、全部已讀；入口為各模組首頁的鈴鐺（有未讀時顯示紅點）

## 快速輸入
**ItemBarcode**：ItemId、Barcode（家庭內唯一）、PackFactor?（例：一個條碼＝1 串＝12 包）、ProductName（商品資料庫名稱）
- 掃到已綁定條碼：底部面板選「入庫／用掉／加採購」＋數量與單位，一次確認；可開「連續掃描」
- 掃到新條碼：先查商品資料庫帶出名稱 → 歸到現有物品（合併庫存）或建立新物品 → 綁定後入庫
**Invoice / InvoiceLine / ProductAlias**（見前述）：掃電子發票左側 QR Code 讀出發票號碼、日期、賣方、品項與金額
- 依 ProductAlias（賣方＋品名 → 物品＋BaseQuantity）自動配對；未配對預設「只記帳（非計畫購買）」，可手動配對或建立新物品；「記住這些對應」寫入 ProductAlias
- 以發票號碼去重：已登錄過的發票不再寫入，顯示登錄時間與登錄者
- 確認後一次完成：入庫、劃掉採購清單、家計簿一筆支出（金額＝發票總額）
**Android 桌面小工具**
- 4×2 快速記錄：掃描、記一筆、加油、載具，以及「說一句」語音入口
- 2×2 常用物品：一鍵用掉一個（低於安全存量標色）
- 2×2 採購清單：直接勾選
- 需要輸入時以小視窗（Dialog Activity）處理，不開完整 App；每次記錄後提供「復原」

## 第一次使用（Onboarding）
**流程**：歡迎 →（建立新的家：家庭名稱與稱呼 → 選模組 → 選空間 → 選常用物品 → 邀請家人）或（我有邀請碼：輸入 6 碼 → 確認家庭與稱呼）→ 完成 → 第一次的首頁
- 居家倉管為必選模組；智能設備、網路管理顯示「即將推出」
- 空間範本：客廳、廚房、浴室、主臥室、次臥室、陽台、儲藏室、玄關、書房，可自訂；至少選一個 → 建立第一層 Location
- 物品範本（日用品、食品、設備耗材）帶預設單位與預設空間 → 建立 Item（數量 0、不建立批次）；食品預設 TrackExpiry
- 物品與邀請步驟可略過；加入家庭者略過設定步驟
**OnboardingTask**（每位使用者）：Household、Spaces、ItemQty、Carrier、Invite 完成狀態；首頁「開始使用」清單依此顯示進度，全部完成或手動隱藏後不再出現
- 填數量：以 +／− 快速填寫，儲存時建立入庫批次；安全存量預設為目前數量的一半
- 空狀態文案：說明「為什麼空」與「怎麼會有資料」（例：清單是空的・物品低於安全存量會自動加入）

## 靜態頁面清單（Phase 1，Claude Design）
0. 模組切換頁（首頁左上入口，啟用／停用模組）
1. 倉管首頁（右上「載具」可出示手機條碼）：採購清單摘要、低庫存、即將到期、保養提醒（底部選單：首頁／物品／採購／位置／助手）
2. 物品清單（依位置/分類/標籤篩選）＋ 物品詳情（批次或設備事件）
3. 新增/編輯物品表單（耗材 vs 設備切換、單位換算設定）
4. 位置樹管理（展開／收合、新增子位置、左滑編輯／刪除、點位置看內容物）
5. 採購清單 ＋ 完成採購表單（效期可不填，預留拍照入口）
5a. 補登購買（首頁入口；非計畫購買標記與原因、確認後一次完成入庫／劃清單／記帳）
6. 設備事件紀錄（維修、保養、更換、丟棄/轉賣）＋保固憑證拍照留存
7. 家計簿列表 ＋ 記帳表單 ＋ 月報/預算
8. AI 對話頁（含預填表單確認卡片；查庫存、採購、使用／丟棄、設備保養維修）
9. 家庭成員與邀請（模組頁右上進入；家庭層級，跨模組共用）
