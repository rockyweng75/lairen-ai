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
**User**：Email、DisplayName、EInvoiceCarrier?（手機條碼，格式 `/` ＋ 7 碼 [0-9A-Z.+-]）、ShareCarrier（是否讓家庭成員出示；預設不分享，本人開啟才出示）
- 手機條碼以 Code 39 在 App 端產生條碼供結帳掃描（`@home/shared` code39）；暫不串接財政部 API（個人無法申請），後續可走 QR／CSV 匯入
**Membership**：HouseholdId、UserId、Role（Admin / Member）
**DeviceClaim**（本機優先）：Member、DeviceId（＝id）、PublicKey、Proof（配對碼 HMAC）——同一成員的另一台裝置登記
**PersonalKeyGrant**：Member、Recipient（裝置 id）、PublicKey、Sealed（只含密文）——個人帳金鑰封裝給本人其他裝置；只有通過配對碼驗證的裝置會收到（docs/sync-design.md §4.1）
- 家庭至少保留一位 Admin（降級、移除、離開時檢查）；移除成員時其個人帳目隨之移出，共用資料保留
**HouseholdModule**：HouseholdId、ModuleKey、IsEnabled、SortOrder
- ModuleKey：inventory（居家倉管）/ ledger（家計簿）/ smarthome（智能設備）/ network（網路管理）/ plans（家庭計劃）/ vehicle（車輛管理）
- 模組清單定義在程式碼（registry），資料表只存各家庭的啟用狀態；停用只隱藏入口，不刪資料；僅 Admin 可變更
- 所有模組都可停用（含居家倉管），但家庭**至少保留一個模組**（`@home/shared` `checkModuleToggle`；首次設定至少選一個，都沒選時開居家倉管）
- 開 App 進入上次使用的模組（`ui.lastModule`，只存在裝置），否則第一個啟用的模組（`startModule`）；停在已停用模組的畫面時導回起始模組
- 各模組共用：家庭成員、AI 助手；模組產生的費用在資料層寫入 LedgerEntry
- 每個模組有自己的首頁與底部選單，畫面內容不跨模組（例：倉管首頁不顯示收支）
- 模組選單（#37）：所有模組頁首都用 ModuleHeader「模組名稱 ▾」＋右側小字家庭名稱；點了開 BottomSheet：家庭名稱、已啟用模組（附今日摘要，例：待買 6・快到期 2／今天 2 件）、全家共用入口「家庭與設定」（`/household`）「通知」「助手」
- 「家庭與設定」：成員、邀請、加入另一台裝置、同步方式、模組開關、通知設定、家庭名稱、離開家庭（原居家倉管的「家庭」分頁）
- 停用居家倉管時：倉管畫面（首頁、物品、採購、位置、掃描、採購紀錄）導回起始模組；預約採購、快用完加到下次採購、行程加進採購清單等關聯入口隱藏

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
- WarrantyUntil?、Status（InUse / Repairing / Disposed / Sold）、WarrantyReminderOff?（到期總覽左滑「不再提醒」）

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
- 手動輸入比對：輸入文字與現有物品名稱「相同」（忽略前後空白與全形空白、全半形英數、英文大小寫，連續空白視為一個）且只有一個時，自動連到該物品（ItemId、名稱用物品名、Unit 用基本單位），完成採購後入庫；部分相同或同名物品不只一個時維持自由文字，由建議清單讓使用者選（`app/src/data/shoppingMatch.ts`）
- 重複：清單上已有同一物品，或正規化後同名的 Pending 項目時不再加入，提示「已在清單上」

**Purchase**：PurchaseDate、Store?、PaymentMethod、Total?（可稍後補）、OwnerUserId?、LedgerEntryId、SourceMessageId?、Source?
- Source：Invoice（掃電子發票）/ Receipt（助手收據照片 → 補登）/ Manual（其他補登）/ Shopping（採購清單完成採購）/ Assistant（助手確認卡）
- 舊資料沒有 Source 時推算：同 operationId 有 Invoice → Invoice；有 PurchaseLine.SourceMessageId → Assistant；有清單項 BoughtBy＝operationId → Shopping；其餘 Manual
**PurchaseLine**：PurchaseId、ItemId?（null = 只記帳不入庫，用 FreeText）、FreeText?、Quantity、Unit、Amount、ExpiryDate?（可不填，帶入 Batch）、SourceName?（發票或收據上的原始品名）、NoStock?（只記帳且「以後不要問」）
- ShoppingListItemId?：對應採購清單項（有值 = 計畫內，完成時清單項轉 Bought）
- UnplannedReason?：Impulse（衝動）/ Promotion（促銷囤貨）/ Urgent（臨時需要）/ Other；ShoppingListItemId 為 null 時填寫
- 補登購買：PurchaseDate 可早於建立日；同一流程可混合清單內、清單外與只記帳品項
- 完成採購（簡化流程）：只需確認數量，金額填發票總額一筆即可（不需逐項單價），也可留空先入庫；留空時 LedgerEntry 標記待補金額，列入首頁待辦；日期／商店／付款方式／歸屬預設沿用上次，收合於一行可修改；完成後提供復原
- 完成採購時：耗材 → 建 Batch＋StockTransaction(In)；設備 → 建 Asset；並產生 LedgerEntry
- 掃發票、補登、完成採購、助手確認採購後，直接開「這次採購」（不只跳提示列），提示列可復原

**採購紀錄與入庫結果**（`app/src/data/purchases.ts`，全部由快照計算，不新增資料表）
- 採購紀錄清單：日期、商店、總額（null＝待補金額；個人帳金額只在加密帳目）、品項數、入庫數、設備數、只記帳數、來源、發票號碼、建立者；依月分組附月總額（待補不計）；搜尋商店、品項（含原始品名）、發票號碼；篩選 全部／電子發票／待補金額／有只記帳品項（NoStock 的不算）
- 這次採購：抬頭（商店、總額、日期時間、發票號碼、付款、歸屬、帳目與分類）＋每行入庫結果
  - 耗材：同 operationId＋ItemId 的 StockTransaction(In) → 數量、批次位置、入庫前後庫存（前＝目前庫存扣掉這次數量，依目前庫存推算）、是否未填效期、是否劃掉採購清單、這次買的已用掉多少（撤銷前提示）
  - 設備：同 operationId 的 Asset → 保固、連到設備頁
  - 只記帳：可「對應到物品並入庫」或「維持只記帳，以後不要問」
- 物品的購買紀錄：每基本單位價格（近 6 次長條圖）、這次比之前平均、各店最低單價與次數、購買間隔推估（2 次以上才顯示，標示「推估」）；沒填金額的不算單價但算次數
- 修正（同一 operationId、可復原）
  - 補效期：這次入庫的批次填效期（+3／+7／+14 天／自訂），物品沒追蹤效期時一併開啟
  - 只記帳品項對應物品：新建耗材或選現有物品，入庫帶這次採購的 operationId（撤銷整筆時一起撤銷）；單位不在物品單位裡時用基本單位
  - 撤銷整筆：刪除同 operationId 的採購、明細、帳目、批次、異動、設備、發票、發票品名、條碼，清單項恢復待買；被撤銷的資料標記 UndoneBy，「復原」只還原這次撤銷的部分並把清單項再劃掉
- 入口：採購頁「採購紀錄」、首頁「金額待補」、家計簿採購帳目、物品頁「購買紀錄」與異動紀錄的「買進」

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
- AllDay、StartTime?、Repeat（None / Weekly / Monthly / Yearly）、Remind（None / OnTime / Min30 / Day1 / Evening 前一天晚上）、RemindMinutes?（Min30＝開始前 N 分鐘，10／30／60，未設定 30；1–1440）
- Assignees：多選成員；空值＝全家
- Source?：SourceRef（從其他模組轉來時記錄，見下方「模組關聯」）；ShoppingScope?（預約採購的範圍 all / low）；Prep?（行程要準備的東西）
**PlanException**：PlanEventId、Date（單次刪除重複項）
**PlanCompletion**：PlanEventId、Date、CompletedBy（重複待辦逐次完成）
- 刪除重複項時可選「只刪這一次」或「刪除所有重複」；編輯重複項套用到全部
- 成員篩選：選某人時顯示他的與全家的項目
- 待辦：完成重複待辦時自動排下一次；可「延到明天」；倉管的低庫存、保養提醒可轉成待辦（SourceRef）
### 家庭計劃提醒（#44，`@home/shared` planRemind）
- 提醒時刻（台北時間）：不提醒＝不推播（仍依到期日出現在通知中心）；準時＝當天 StartTime（整天＝個人摘要時間）；開始前 N 分鐘（可跨到前一天；整天＝摘要時間）；前一天＝前一天同一時間；前一天晚上＝前一天的個人「晚上提醒時間」（NotificationSettings.EveningTime，未設定 20:00）
- 預約採購：「當天 10:00」＝OnTime＋10:00；推播內容「今天 10:00 採購・6 項」（前一晚「明天採購・6 項」，項數依預約範圍即時計算），點擊開待辦（即時清單＋完成採購）
- 對象：待辦負責人；負責人是「全家」時依通知規則「誰收到」；只排給這台裝置的成員
- 待辦只看目前要做的那一次：完成、略過（單次刪除）後換下一次；刪除、完成、延後、通知「略過」後不再排（每次資料變動全部取消重排）
- 有提醒的待辦到提醒時刻才出現在通知中心（逾期或管理者設了提前天數照舊）；行程到提醒時刻出現、結束後消失（動作「查看行程」開月曆那天）
- 推播：未來 14 天內的提醒先排成本機推播（App 關著也準時送）；指定時刻的提醒不論類別設「推播」或「每日摘要」都準時送（「關閉」不送），勿擾時段延到結束；已送出的不重送；網頁版只在通知中心顯示
- 車輛預約：開始前 30 分鐘提醒預約人（只給預約人，開始後消失，點擊開調配）；超過結束時間未還車只通知下一位預約者，偵測到時立即推播（不預排，避免已還車卻誤報）
**SavingsGoal**：Name、TargetAmount、TargetDate、Color、PlanEventId?（月曆目標日）
**SavingsDeposit**：SavingsGoalId、Amount、Date、UserId → 家計簿記為「儲蓄」轉帳（不計支出）；刪除目標時已存金額轉回未分配
- 每月需存＝剩餘金額 ÷ 剩餘月數；進度低於時間比例 90% 標示「落後」

### 模組關聯（#37）
**SourceRef**：Module、Kind（shopping / schedule / warranty / vehicle / planEvent）、Id?、Label —— 記在轉出來的資料上；兩邊可互相點回，來源模組停用時只顯示文字
- **預約採購**（採購清單 →「預約」）：日期（今天／明天／最近週六／週日／選日期；不可早於今天）、提醒（不提醒／前一天晚上／當天 10:00）、負責人、範圍（全部待買／只選快用完）、每週重複 → 建立家庭計劃 Todo（Source＝shopping）
  - 待辦內容即時顯示清單（只選快用完＝自動加入、庫存不足、推估快用完的物品）；「買好了：完成採購」開完成採購
  - 完成採購時，帶進來的那一次與到今天為止該去的預約一起打勾（PlanCompletion 與採購同一個 operationId，撤銷採購時一起取消、復原時再打勾）；每週重複自動排下一次
- 快用完 → 首頁「該補貨了」可「加到下次採購」（加入採購清單，提示列寫出下一次預約）
- 保養排程（左滑「轉成待辦」）、保固（快到期時「保固到期轉成待辦」，到期前 14 天）→ 家庭計劃 Todo；同一來源還有未完成的待辦時不重複建立
- 家庭計劃行程「要準備的東西」→「加進採購清單」（已在清單上的略過；可復原；採購項目記 sourceRef）
- 既有：完成採購記帳、加油記帳、儲蓄轉帳不變；車輛驗車／保養轉成待辦在 #38 車輛改版處理

## 7. 車輛管理
以「什麼時候到期」為主記錄每台車的保險與保修；家裡共用的車可以預約調配（#38）。底部選單：總覽、保險、調配、統計＋助手。

**Vehicle**：Name、Model、Year、Plate、Kind（Gasoline / EV / Hybrid / Motorcycle 機車）、Odometer、OdometerAt、Shared（家裡共用的車，才出現在「調配」）、Schema（2＝已移轉新結構）
- InspectionDue?（出廠滿 5 年每年驗車）
- 保固：WarrantyUntil?／WarrantyKm?（原廠）、ExtWarrantyUntil?／ExtWarrantyKm?（延長），到期日與里程上限先到為準
- 舊欄位（ServiceEveryKm、ServiceEveryMonths、LastServiceKm、LastServiceDate、InsuranceExpiry）保留不刪，新車不再使用
**VehiclePolicy**（保險）：VehicleId、Kind（Compulsory 強制險 / Voluntary 任意險 / Rider 附加險）、Insurer、PolicyNo、Coverage（險種說明）、StartDate、EndDate、Premium?、AgentName、AgentPhone、Photo?（沿用憑證照片儲存）、RemindDays（預設 30、7）、RecordId?、RenewedBy?
- 到期狀態：進入提醒天數內「快到期」，過了「已過期」（`@home/shared` `policyStatus`）
- 續保：沿用目前保單建立下一期（起訖日順延一年，其餘帶入可改；`renewalDraft`），舊保單記 RenewedBy、不再算目前有效（`currentPolicies`）；刪除續保的保單時舊保單恢復
- 保費記帳到家計簿「交通・保險」：同時建立一筆車輛「保險」紀錄（統計一起算）；修改保費同步更新、清空保費時刪除
**VehicleClaim**（理賠）：PolicyId、Date、Reason、Amount?、Status（Open 處理中 / Closed 已結案）
**ServiceItem**（保養項目，取代單一 ServiceEveryKm/Months）：VehicleId、Name、EveryKm?、EveryMonths?、LastKm、LastDate
- 先到為準；進度條＝已用比例（里程、時間取高者）；剩 10% 里程或 14 天標「快到了」，超過標「已過期」（`serviceItemStatus`）
- 依車種的建議清單（`SERVICE_PRESETS`：汽油／油電、電動、機車；機油、輪胎、煞車油、電瓶、冷氣濾網、雨刷…），新增車輛時勾選
- 補登保養（`mutations.logService`）：只要日期（今天／昨天／上週／選日期，不可晚於今天）與項目（快到期的預先勾選，可加其他）；勾選的項目各自重新起算；里程、金額選填——沒填里程用目前里程起算，沒填金額只留紀錄不記帳（之後在紀錄補上金額才記入家計簿）
**VehicleBooking**（共用車調配）：VehicleId、MemberId、Kind（Use 用車 / Block 保養停用）、Start、End（台灣時間 YYYY-MM-DDTHH:mm）、Cancelled、ReturnedAt?
- 預約只要時間：車輛＋起訖時間（時長快捷 1 小時／3 小時／半天＝4 小時／整天＝到當天 24:00）；預約人自動是自己；不問用途
- 狀態依時間自動判斷：已預約／使用中／已結束／取消（`bookingState`），不需要取車還車；「已還車」選填，有填還車里程才更新車輛里程（沿用里程驗證）
- 重疊即時提示並建議下一個可用時段；不能和保養停用時段重疊；同一人同時段只能預約一台（`checkBooking`、`nextAvailable`）
- 隱私：共用資料只有「誰、哪個時段」；備註存在 **BookingNote**（OwnerUserId、Sealed：個人金鑰加密），只有預約人看得到
- 週曆（成員代表色 member1–3、格子只顯示名字）；總覽「現在誰在用」只顯示名字；超過結束時間沒按「已還車」且下一筆 3 小時內接續時，只通知下一位預約者（`overdueForNext`）
**VehicleRecord**：VehicleId、Type（Fuel / Charge / Service / Repair / Tax / Insurance / Parking）、Date、Odometer?、Amount、Liters?、FullTank、Note、LedgerEntryId?、ServiceItemIds?、PolicyId?
- 加油、充電、保養、維修必填里程；里程大於目前值時自動更新車輛里程
- 油耗只用「加滿到加滿」區間計算：km ÷ 公升；低於平均 90% 標紅
- 每筆有金額的紀錄同步寫入家計簿「交通」支出；刪除時一併刪除
- 里程更新驗證：不可小於目前值；單次增加 > 5,000 km 需確認
- 統計：每公里成本＝期間總花費 ÷ 行駛里程（含能源、保養維修、稅費保險停車）；月均里程不含未滿月
- 固定提醒：使用牌照稅 4/1–4/30、汽車燃料使用費 7/1–7/31（非電動車）、驗車
- 總覽「接下來」（`upcomingFor`）：保單到期、保養項目、驗車、牌照稅、燃料費、保固，依日期排序（只有里程的項目依月均里程推估日期）；快捷：快速里程、補登保養、加油、預約用車；到期都進通知中心與到期總覽（/due「車輛」）
- 快速里程（`completeOdometer`）：數字鍵盤、帶入上次里程、+10／+50／+100／+500；可只打後幾碼（上次 48,210，打 500 → 48,500；打 100 → 49,100，比上次小時往上進一位）；入口：總覽快捷、車輛標籤長按、助手「家用車 48500」（開快速里程確認後才寫入）、桌面小工具「記里程」
- 模組關聯：保單、保養、驗車、稅費可左滑「轉成待辦」（SourceRef＝vehicle），完成待辦時可順便記支出；家庭計劃行程可「預約用車」
- 舊資料移轉（`legacyVehicleDrafts`、`mutations.migrateVehicles`，開 App 自動執行）：InsuranceExpiry → 一張強制險保單（起日＝到期日往前一年）；ServiceEveryKm/Months＋LastServiceKm/Date →「定期保養」項目；id 固定（多台裝置同時移轉也只有一筆），舊欄位保留

## 8. AI 助手
**引擎（決策 2026-11-16：本機優先，可自選線上模型；取代 2026-11-13「不接雲端」）**
- 順序（決策 2026-11-17：先用內建規則，省線上用量）：裝置端 Gemini Nano（ML Kit GenAI Prompt API，`app/modules/expo-local-ai`，可用時）→ 內建規則（`@home/shared` ai/intent）→ 線上模型（有開啟、且規則沒把握才用）→ 規則結果加說明
  - 規則「有把握」（`ruleConfident`）才直接採用：意圖不是 unknown／needs_cloud，且必要欄位齊全——查庫存：品項；記採購：品項＋金額；記使用：品項＋數量（或「用完了」）；記丟棄：品項＋數量；記設備：設備＋保養或維修
  - 規則沒把握且沒有線上模型時，仍用規則結果（確認卡片補欄位）；needs_cloud 交給線上模型判斷後走同意流程
  - 回覆標示實際用的引擎（內建規則／線上模型）
- 線上模型（自備 API 金鑰，`@home/shared` ai/online）：Google Gemini、Anthropic Claude、OpenAI、OpenAI 相容（OpenRouter、DeepSeek、Groq、Ollama、LM Studio 等自訂網址）；預設關閉，按「測試並開啟」連線成功才開啟
  - 設定與金鑰只存在這台裝置（`ai.online`），不寫進變更紀錄、不放進邀請、不同步給家人
  - 送出的內容：使用者這句話＋家裡的物品名稱（最多 200 個）；照片縮到寬 768px、JPEG 0.6 後送出（只有手機上辨識不出來時）；不送數量、金額或帳目
  - 分析類問題（needs_cloud）：先顯示要送出的彙總（共用帳近 3 個月分類支出＋本月預算，不含個別帳目、備註、個人帳），使用者按「送出並分析」才送；沒有線上模型時引導到報表／預算頁
  - 失敗（逾時 25 秒、金鑰無效、額度、輸出不合 schema）退回內建規則並說明原因
- 設定：自動（預設）／只用內建規則（完全不送出資料，也不能辨識照片）
- Message 記錄 Engine（Local / Online / Rules）與 Provider，畫面標示「線上模型（Google Gemini）・已傳送文字／照片／彙總數字」
- 所有引擎共用同一套意圖 schema 與確認卡片，寫入前一律由使用者確認
**照片辨識分層（決策 2026-11-17：能免費做的先做）**：助手相機按鈕「拍照／從相簿選擇」，或從其他 App 分享照片進來
1. 讀 QR／條碼（`expo-camera` scanFromURLAsync）：電子發票左右 QR → 掃描頁的發票確認（與掃描相同）；已綁定的商品條碼 → 快速回覆
2. 手機上文字辨識（Android，`@react-native-ml-kit/text-recognition` 中文；網頁版略過）：`expiryFromText` 抓到日期 → 「補效期」卡片（有已綁定條碼時帶入該物品）
3. 收據文字：只把辨識出的文字送線上模型整理成品項（`receiptTextSystemPrompt`），不送照片
4. 以上都不行且線上模型已開啟 → 才送照片（`@home/shared` ai/vision）
- 每則回覆標示用了哪一層、送出了什麼：「手機上辨識（讀取條碼／文字辨識，沒有傳送資料）」「線上模型・已傳送辨識出的文字，沒有傳送照片」「線上模型・已傳送照片（縮小到 768 寬）」「使用先前的辨識結果，沒有傳送資料」
- 辨識結果快取（`app/src/data/photoCache.ts`，決策 2026-11-17：同一張只辨識一次）：第 3、4 層呼叫線上模型前，以內容雜湊（辨識出的文字或縮圖後的照片 base64，SHA-256）查快取；命中不呼叫線上模型
  - 只存在裝置（`ai.photoCache`），只存辨識結果與雜湊、不存照片或文字；最多 50 筆（文字與照片同一池，鍵分開）、30 天過期，超過淘汰最舊的；格式錯誤的結果不存
  - 不同步、不寫進變更紀錄；助手設定「清除對話紀錄」一併清除
- `expiryFromText(text, today)`：2026.12.01、2026/12/01、2026-12-01、2026年12月1日、20261201、民國 115.12.01、01.12.2026（日.月.年）、EXP 12/26（月/年）；只有年月取月底；多個日期取標示有效（有效日期／有效期限／保存期限／賞味期限／EXP／到期，含上一行標示與「…前食用」），不取製造日期；都沒標示時取最晚、且不早於今天往前一年的日期
- 收據 → 列出品項與總額，「開啟採購單確認」帶入補登購買（日期、商店、品項、金額；比對家裡物品與採購清單），逐項確認後才寫入
- 效期標籤 → 「補效期」卡片：寫入該物品最舊未填效期的批次（都有就寫最新批次），並開啟效期追蹤
- 商品 → 快速回覆「還剩多少／用完了／買了」
**分享進 App（Android）**：其他 App（Gemini、Google 智慧鏡頭、相機、相簿）分享文字或照片 → 開啟助手直接處理；文字走一般解析、照片走辨識（`expo-share-intent`，需要重新打包，Expo Go 不支援）
**對話**：只存在這台裝置（每位成員各自一份，最多 200 則），不寫入變更紀錄、不同步給家人
**Message**：Role（User / Assistant）、Text、Engine（Local / Online / Rules / Device＝手機上辨識）、Provider?、Card?（待確認卡片）、Photo?（本機照片路徑）、Consent?（待同意的彙總）、Receipt?（收據辨識結果）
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
- 效期辨識：助手拍效期標籤 → 手機上文字辨識＋`expiryFromText`（辨識不出來且有線上模型才送照片）→ 「補效期」卡片確認後寫入；辨識失敗則維持未填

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
- **日期分組與期間篩選**（issue #36，`@home/shared` period，台北時區純函式）：月份標題＝「2026 年 11 月」＋筆數（＋金額，null 不計），網頁版吸頂；日期標題＝「今天・11/17（二）」「昨天・11/16（一）」「11/12（四）」，不同年加年份；期間＝全部期間（預設）／本週（週一到週日）／本月／上個月／自訂期間（BottomSheet 選起訖日，顛倒時自動對調）
  - 採購紀錄、丟棄與替換：月份＋日期分組、期間篩選
  - 異動紀錄、採購清單「已買」：月份＋日期分組、期間篩選（已買預設近 90 天，期間更早時往前多抓）
  - 通知「已處理」：依日期分組；儲蓄目標存入明細、物品頁購買紀錄：依月份分組（附金額）
- **異動紀錄**（物品頁「紀錄」、物品詳情「全家紀錄」）：全家的入庫、用掉、丟棄、盤點調整，依日期分組（用完補登用實際日期），可依類型、成員篩選與搜尋；自己 24 小時內的異動可左滑撤銷，採購產生的入庫不在這裡撤銷（整筆撤銷）
- **丟棄與替換**：已丟棄／轉賣的設備（用了多久、修理次數與花費、保養次數、換成哪台）與丟掉的耗材（數量、原因；金額依最近一次買價推估並標示）；今年丟掉的耗材次數、推估金額、最常丟（2 次以上）
- **到期總覽**（首頁「即將到期」「保養提醒」的「全部」；物品頁標題列「到期」，有到期項目時顯示數字，只有保固快到期時也有入口）：30 天內的效期批次、保養排程、保固到期（含剛過期 30 天內），分「已過期／7 天內／30 天內」；過期批次可直接丟棄（可復原）；已丟棄的設備不列
  - 左滑（決策 2026-11-17，皆經 mutations、提示列可復原）：效期批次「已用完」（整批 Use，只扣這一批、不走 FEFO）／「丟棄」（整批 Discard）；保養排程「延後 7 天」（nextDueAt＋7）／「略過這次」（不記保養，nextDueAt＝今天＋間隔天數）；保固「不再提醒」（Asset.warrantyReminderOff＝true，只影響到期總覽與物品頁到期數字，目前通知沒有保固類別；不改保固日期）
- **已買**（採購清單「待買／已買」）：近 90 天清單劃掉的項目（計畫內）與採購明細中清單外的品項（衝動、促銷、臨時、清單外），左滑「再買一次」
- **存入明細**（儲蓄目標點進去）：每筆存入的日期、存入者與金額，可刪除（連同家計簿轉帳，可復原）
- **條碼與發票品名**（物品詳情）：綁定的條碼與記住的發票品名，左滑解除（可復原）

## 通知中心（全家共用）
**NotificationRule**（家庭層級，管理者設定）：Category（Stock / Expiry / Maintenance / Todo / Budget / Vehicle）、Audience（All / Owner 負責人 / Admin）、LeadDays?
**NotificationPreference**（個人）：Category、Delivery（Push / Digest / Off）、QuietFrom、QuietTo、DigestTime、EveningTime?（前一天晚上提醒，預設 20:00）
**Notification**：UserId、Category、ModuleKey、Title、Body、SourceRef（物品／待辦／車輛…）、Action（主要動作代碼）、State（Open / Done / Snoozed / Dismissed）、ReadAt?、SnoozeUntil?
- 完成或略過時記下 Title、Body、Category、HandledAt（通知條件消失後仍可在「已處理」看到，保留 30 天）；略過的可「移回待處理」
- 每則通知最多一個主要動作（標記已用完、完成、記錄保養、查看清單），另有「明天再提醒」（延到下次摘要時間）與「略過」，皆可復原
- 勿擾時段內只累積不推播；Digest 類別合併為每日一則摘要；有指定提醒時刻的（家庭計劃提醒、車輛預約、未還車）準時單獨推播，見「家庭計劃提醒」
- 依模組篩選、全部已讀；入口為各模組首頁的鈴鐺（有未讀時顯示紅點）

## 快速輸入
**ItemBarcode**：ItemId、Barcode（家庭內唯一）、PackFactor?（例：一個條碼＝1 串＝12 包）、ProductName（商品資料庫名稱）
- 掃到已綁定條碼：底部面板選「入庫／用掉／加採購」＋數量與單位，一次確認；可開「連續掃描」
- 掃到新條碼：先查商品資料庫帶出名稱 → 歸到現有物品（合併庫存）或建立新物品 → 綁定後入庫
**Invoice / InvoiceLine / ProductAlias**（見前述）：掃電子發票左側 QR Code 讀出發票號碼、日期、賣方、品項與金額
- 依 ProductAlias（賣方＋品名 → 物品＋BaseQuantity）自動配對；其他品項只給建議、不自動套用，未處理的預設「只記帳（非計畫購買）」；「記住這個對應」寫入 ProductAlias（套用建議、手動配對、新增物品都預設記住）
- 配對建議（issue #35，`@home/shared` invoiceMatch `suggestMatch(invoiceName, items, templates, remembered?)`）：順序 記住的對應（分數 1）→ 家裡物品名稱（越長越可信）／別名（其他賣方記住的品名）／所屬範本關鍵字 → 72 項範本關鍵字（家裡沒有 → 建議新增）；2 字以上的關鍵字直接包含，1 個字只比對核心名稱結尾（「義美蛋」配「蛋」、「米果」不配「米」）；分數 ≥ 0.5 才算「有建議」
- `parsePack(invoiceName)`：斜線「24瓶/箱」→ 乘號「x12包」「*5包」→ 一般「10入」「12捲裝」（「100抽」後面還有數量時略過）→ 重量容量「1.5kg」「936ml」；每件基本單位 `perUnitFor`：同單位或泛用單位（入、個、件…）直接帶入、換算單位乘倍數、重量容量算 1 件（物品基本單位就是 kg 等時帶入）
- 登錄發票畫面（`app/src/data/invoiceMatch.ts`）：摘要「已配對／有建議／新品項」；整批快捷「全部套用建議」「新品項都新增成物品」「其餘只記帳」；每行建議 chip 一鍵套用，家裡沒有時「＋ 新增『○○』」（`guessNewItem`：依範本推測名稱、單位、換算、預設空間、效期；沒範本時用去掉包裝的品名與包裝單位）
- 配對面板：搜尋框預填比中的關鍵字（或去掉包裝的品名），依「建議 → 最近買過 → 其他」排序；最下方「新增物品」與「只記帳」
- 新增物品與採購同一個 Mutation（item 帶 operationId）：撤銷整筆時，這次新增且之後沒有其他異動的物品一起撤銷，復原時一起還原
- 以發票號碼去重：已登錄過的發票不再寫入，顯示登錄時間與登錄者
- 確認後一次完成：入庫、劃掉採購清單、家計簿一筆支出（金額＝發票總額）
**Android 桌面小工具**：見下方「桌面小工具」（2026-11-17 取代原本的快速記錄／常用物品規劃）

## 桌面小工具（Android，issue #32）
`react-native-android-widget`（Expo config plugin）以 JSX 畫小工具；資料讀手機上的同步快照（快照＋本機變更紀錄），不連網、不新增資料表。
- 資料組裝為純函式（`app/src/data/widgets.ts`）：摘要數字、採購清單項目、載具；畫面在 `app/src/widgets/`（只在 Android 載入：`register.android.ts`、`bridge.android.ts`，網頁版與 iOS 載入空模組）
- 更新時機：App 每次寫入或收到同步（資料版本變動後 0.4 秒）重畫全部小工具；另設 Android 最短週期 30 分鐘更新（家人同步過來的變更、日期變化）
- 寫入：小工具內勾選採購清單走 `mutations.toggleShopping`（只有待買項目可勾）。App 開著時交給工作階段寫入；沒開時由背景工作直接附加到本機變更紀錄並遞增流水號（`localStore.commitLocal`），下次同步送出
- 桌面不顯示金額與個人帳；顏色由 design tokens 轉成色碼常數（`widgets/theme.ts`）；條碼固定白底黑條
- 沒有建立家庭（或已被移出）：顯示「開啟 App 建立你的家」
- 載具號碼只存在這台裝置的資料與家人的同步紀錄（加密），連結只帶成員 id；每個小工具各自記住目前顯示的成員（`widget.carrier.<widgetId>`，只存在裝置）
- 出示的載具：自己排第一，其次是 ShareCarrier 為 true 的家人（預設不分享；本人在載具設定開啟「讓家人在賣場模式出示我的載具」）

| 小工具 | 大小 | 內容 | 點擊 |
|---|---|---|---|
| 今日摘要 | 4×2 | 快到期（30 天內效期，同到期總覽「效期」）、該補貨（庫存不足＋推估快用完／已用完，同首頁）、待買、該保養（30 天內保養排程）；快到期／該補貨有數字時用警示色；下排 掃描、拍照問助手、用完了、記一筆 | `/due?filter=expiry`、`/home`、`/shopping`、`/due?filter=maintenance`；`/scan`、`/assistant?action=photo`（開相機）、`/used-up`（選物品＋用完補登）、`/assistant?action=type`（聚焦輸入） |
| 採購清單 | 4×3 | 待買清單（名稱、數量單位、快用完標籤），可捲動、可勾選；空清單「清單都買齊了」；底部「＋ 加入項目」 | 勾選寫入；`/shopping?action=add`（聚焦輸入） |
| 賣場模式 | 4×4 | 上半同採購清單；有勾選時「完成採購（已勾 N 項）」；下半手機條碼載具，多位成員時可「切換成員」 | `/shopping?action=checkout`（完成採購面板）；條碼 → `/carrier?member=<id>` |
| 載具條碼 | 4×1 | 只顯示條碼與號碼；沒設定時「設定手機條碼載具」 | `/carrier?member=<id>`；`/shopping?action=carrier` |
| 掃描 | 1×1 | 掃描捷徑 | `/scan` |

- 「快用完」標籤：清單項目對應的物品低於安全存量，或推估 7 天內用完／已用完
- Android App Shortcuts（長按 App 圖示）：掃描、拍照問助手、採購清單（`app/plugins/withAppShortcuts.js` 產生 `res/xml/shortcuts.xml`）
- 全螢幕條碼頁 `/carrier`：白底大條碼＋號碼，進入時把這個畫面的亮度調到最高（`expo-brightness`，不改系統設定），離開還原；可切換成員；採購頁載具面板也有「全螢幕顯示」
- Code 39（`@home/shared` code39）：字元表、前後加 `*` 起止碼、字元間 1 個窄空、寬窄比 3；`code39Bars`／`code39Modules`／`code39Svg`（小工具用 SVG，顏色由呼叫端傳入）；`isValidCarrier` 驗證 `/` ＋ 7 碼 [0-9A-Z.+-]

## 第一次使用（Onboarding）
**流程**：歡迎 →（建立新的家：家庭名稱與稱呼（範例「甜蜜的家」）→ 選模組 → 資料存取設定 → 選空間 → 選常用物品，共 5 步）或（我有邀請碼：輸入 6 碼 → 確認家庭與稱呼）→ 完成 → 第一次的首頁
- 居家倉管為必選模組；智能設備、網路管理顯示「即將推出」
- 資料存取設定（issue #34，`app/src/data/access.ts`）：選擇只存在這台裝置（`device.access`），不寫進變更紀錄、不同步給家人
  - 資料存在哪裡：先只存在這支手機（預設）／Google 雲端硬碟／家裡自架同步服務；選後兩者，完成設定後開「家庭與設定」對應的同步設定（`/household?setup=drive|relay`，只帶一次）
  - 手機權限：相機、通知、相簿，開＝現在請求系統權限（被拒時關回）；關＝用到時再問；網頁版只顯示說明
  - AI 助手：只在手機上處理（預設開；關閉時助手不用手機上的模型）、允許線上模型（預設關；開啟仍需到助手設定填金鑰並測試）；兩個都關時助手為「只用內建規則」
- 空間範本：客廳、廚房、浴室、主臥室、次臥室、陽台、儲藏室、玄關、書房，可自訂；至少選一個 → 建立第一層 Location
- 物品範本（`@home/shared` templates，72 項、9 組：日用品、清潔用品、個人護理、食品、飲料、調味料、醫藥箱、寵物、設備耗材）→ 建立 Item（數量 0、不建立批次；Tags＝組名、TemplateKey＝範本 key）
  - 每項：基本單位、常見包裝換算（例：衛生紙 1 串＝12 包）、預設空間（都在空間範本內；沒選該空間時不連結）、是否追蹤效期（食品、飲料都追蹤）、比對用關鍵字／別名（發票配對、搜尋用）
  - key 發佈後不可更改（Item.TemplateKey 會記住）
  - 畫面：搜尋框（名稱與關鍵字，忽略全半形、大小寫、空白）、每組「全選／取消全選」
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
