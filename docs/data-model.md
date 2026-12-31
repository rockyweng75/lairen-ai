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
- 本機優先版的邀請（#57）：邀請 QR 15 分鐘有效（`exp`）、一次性（`nonce`；加入時寫在 Member.InviteNonce，同一個 nonce 已有成員就拒絕）；舊版沒有 exp 的先接受。配對碼 10 分鐘、用過即刪
**DeviceClaim**（本機優先）：Member、DeviceId（＝id）、PublicKey、Proof（配對碼 HMAC）——同一成員的另一台裝置登記
**PersonalKeyGrant**：Member、Recipient（裝置 id）、PublicKey、Sealed（只含密文）、Version?（移除裝置輪換後的版本；未設定＝1）——個人帳金鑰封裝給本人其他裝置；配對時只有通過配對碼驗證的裝置會收到（docs/sync-design.md §4.1），輪換時只有證明持有目前版本的本人裝置會收到（§4.2）
**PersonalKeyProof**（id＝Member:DeviceId）：Member、DeviceId、PublicKey、Version、Proof（HMAC，不含金鑰）、Name?——裝置持有目前個人帳金鑰的證明
**DeviceRevoke**（id＝DeviceId）：Member、DeviceId、By（移除的裝置）、Version?（個人帳金鑰版本）、PublicKey?、Epoch?（從哪個家庭金鑰版本起排除）、UpToSeq?（移除時已收到這台到第幾號）——本人移除自己的裝置（家庭與設定 →「我的裝置」，ConfirmDialog，不能復原）：同時從 Member.Devices 拿掉並輪換個人帳金鑰；只能移除自己名下、不是目前這台的裝置；移除成員時他的每台裝置也各寫一筆（#52）。被移除的裝置顯示「這台裝置已被移除」並停止同步，本機資料保留；它流水號超過 UpToSeq 的紀錄一律不收；既有資料無法收回
**HouseholdKeyGrant**（id＝Epoch:Recipient:Rotation，#52）：Epoch、Rotation、Recipient、RecipientPub、From、FromPub、Sealed——新家庭金鑰與同步設定封裝給一台有效裝置（只含密文）；收件端只收寄件裝置在該版本有效的封裝（docs/sync-design.md §4.3）。取代舊的 `keyring`（仍可讀）
**HouseholdRotation**（id＝Rotation，#52）：Epoch、By、Revoked（排除的裝置）、RemovedMember?、Recipients——換家庭金鑰的摘要，不含金鑰
**KeyShare**（id＝`<服務>:<擁有者裝置>`，#93）：Service（tdx／cwa／openMeteo／ai／unlock）、Owner（成員）、OwnerDevice、OwnerPub、Version、Hosts（金鑰只會送到的主機）、Active——自備金鑰分享給家人的紀錄，不含金鑰與雜湊
**KeyShareGrant**（id＝`<分享 id>:<收件裝置>:v<版本>`，#93）：Share、Service、Version、Recipient、RecipientPub、From、FromPub、Sealed——用收件裝置公鑰逐台封裝（只含密文；AAD 綁家庭、分享 id、服務別、版本、收件與寄件裝置）。舊版本、停止分享、被移除裝置的封裝軟刪除
- 分享規則（docs/sync-design.md §4.5）：擁有者在「家庭與設定 → 家人共用金鑰」開關（開啟前 ConfirmDialog）；收件清單＝未刪除成員中有公鑰、沒被移除的裝置；擁有者換金鑰 → 版本＋1 只封裝給目前有效裝置（被移除的收不到）；新裝置由擁有者裝置在線時補封；停止分享或清除金鑰 → 各裝置刪除副本
- 使用順序：自己的金鑰 ＞ 家人分享的；每台可關「使用家人分享的金鑰」（裝置設定）。收到的金鑰存加密區 `keyshare.in`，擁有者的分享設定與指紋存 `keyshare`；都不寫進紀錄
- 不可分享：家庭金鑰、個人帳金鑰、同步權杖、雲端硬碟授權（`isShareableService`、mutations 擋）
- 移除裝置時預設勾選「同時更換全家的同步金鑰（建議）」；移除成員有設定同步時一律換。換金鑰的紀錄（移除、封裝、摘要）在同一個 Mutation，共用 operationId（`rotate:<rotation>`），不可復原
- 家庭金鑰各版本、同步權杖、待完成的換金鑰只存在裝置 `household.<id>`，不寫進紀錄、不傳給中繼明文
- 家庭至少保留一位 Admin（降級、移除、離開時檢查）；移除成員時其個人帳目隨之移出，共用資料保留
**HouseholdModule**：HouseholdId、ModuleKey、IsEnabled、SortOrder
- ModuleKey：inventory（居家倉管）/ ledger（家計簿）/ smarthome（智能設備）/ network（網路管理）/ plans（家庭計劃）/ vehicle（車輛管理）/ life（生活資訊，#46）
- 模組清單定義在程式碼（registry），資料表只存各家庭的啟用狀態；停用只隱藏入口，不刪資料；僅 Admin 可變更
- 模組清單（issue 248）：`@home/shared` 的 `ModuleManifest`（key、名稱、預設啟用、排序、圖示、**擁有的資料表 entities**）；一個資料表只屬於一個模組，家庭、成員、裝置、通知、訊息、通訊錄等屬於核心（`CORE_ENTITIES`），`checkModuleRegistry` 檢查不重複
- App 端擴充點在 `app/src/modules/`：`AppModule`（入口路由、路由區域 areas、模組色、子頁 sections、模組選單摘要、推播前綴與保留時間、桌面小工具資料）登記在 `modules/registry.ts`；`ModuleUi`（首頁卡片、通知設定區塊、推播排程、小工具畫面）登記在 `modules/ui.ts`。六個模組都在 `modules/<key>/`（issue 250）：`module.ts`（AppModule）、`ui.tsx`（ModuleUi）、`mutations.ts`、`data.ts`、`components/`、`screens/`（`app/` 的路由檔只轉出畫面）；模組依賴在清單的 `uses` 宣告（可引用對方的檔案、寫對方的資料表），核心只透過 `modules/registry`、`ui`、`types`、`mutations` 使用模組；需要同時讀多個模組的彙整（今天頁、通知、搜尋、助手、小工具等）列在規則測試的 INTEGRATION 白名單並註明原因
- 擴充點（issue 250）：ModuleUi 另有 `Background`（根畫面背景元件）、`onAppReady`、`HomeAlert`（首頁置頂警示）、`useSections`（動態分段）；AppModule 另有 `sectionPages`、`sectionChips`、`onHouseholdCreated`（建立家庭時的初始資料）
- 寫入彙整（issue 250）：`data/mutations.ts` 轉出 `modules/mutations.ts` 的 `mutations`（Proxy 依序查 core 與各模組，方法名稱不可重複）；核心寫入在 `data/coreMutations.ts`
- 開發用模組與腳手架（issue 251）：清單的 `devOnly` 模組只在開發版出現（`setDevModules`，App 依 `__DEV__` 或 `EXPO_PUBLIC_DEV_MODULES=1` 打開；`isModuleOpen` 取代 `!comingSoon` 判斷可開啟）；範例模組 `sample`（資料表 `sampleNote`：text、createdAt）由 `npm run new-module` 產生，規則見 docs/module-guide.md
- 寫入（issue 249）：共用零件在 `app/src/data/mutationKit.ts`（Mutation、create／patch／del／restore、withOperation）；已搬遷模組的寫入在 `modules/<key>/mutations.ts`（例 `petMutations`），只寫自己宣告的資料表、核心不寫模組資料表（規則測試）；成員移除時模組用 `onMemberRemoved` 回傳要一起處理的紀錄，併進同一個 Mutation（電子寵物：軟刪除他的寵物；車輛：取消他還沒結束的共用車預約；家庭計劃：行程與待辦的負責人拿掉他、只指派給他的改成全家，掌廚名單拿掉他）；沒設定同步（`mutations.removeMember`）與有同步（換金鑰）兩條路都會跑
- 助手（issue 249）：意圖所屬模組停用時回覆「X 模組沒有開啟」（`disabledModuleReply`；開畫面另有說明、生活資訊的節日／放假等本機主題照常）；「我可以幫你」的各行來自模組的 `assistHelp`，另加全家共用的通訊錄聯絡與開畫面／小工具；線上模型附帶的名稱來自模組的 `onlineNames`（見 §8）
- 所有模組都可停用（含居家倉管），但家庭**至少保留一個模組**（`@home/shared` `checkModuleToggle`；首次設定至少選一個，都沒選時開居家倉管）
- 開 App 進入跨模組的「今天」（`/home`，#63；模組都停用時到家庭與設定）；停在已停用模組的畫面時導回今天
- 各模組共用：家庭成員、AI 助手；模組產生的費用在資料層寫入 LedgerEntry
- 底部分頁全 App 統一（#63，`@home/shared` `bottomTabs`）：今天／物品／正中間「來人」／採購／家計簿；未開啟的模組由下一個常用模組補位（家庭計劃 → 車輛 → 生活資訊）；不在底部的模組從今天頁摘要卡或模組選單進入
- 各模組的子頁改為頁首分段切換（ModuleHeader，`MODULE_SECTIONS`）：家計簿（總覽、固定支出、報表、預算）、家庭計劃（月曆、待辦、吃飯、目標）、車輛（總覽、保險、調配、統計）、生活資訊（今天、車班、設定）；網址不變（`/ledger/bills` 等），路由都在 `app/(tabs)/` 群組內
- 原「位置」分頁移除：物品頁頂部切換「全部／依位置／快用完」，位置管理（新增、子位置、編輯、刪除、快速加入空間）在「依位置」；`/locations` 導到 `/items?view=locations`
- 模組選單（#37）：所有模組頁首都用 ModuleHeader「模組名稱 ▾」＋右側小字家庭名稱；點了開 BottomSheet：家庭名稱、已啟用模組（附今日摘要，例：待買 6・快到期 2／今天 2 件）、全家共用入口「家庭與設定」（`/household`）「通知」「助手」
- 「家庭與設定」：成員、邀請、加入另一台裝置、同步方式、模組開關、通知設定、家庭名稱、離開家庭（原居家倉管的「家庭」分頁）
- 停用居家倉管時：倉管畫面（物品、採購、位置、掃描、採購紀錄）導回今天（今天頁只列其他模組）；預約採購、快用完加到下次採購、行程加進採購清單等關聯入口隱藏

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
- Repairing 由設備頁「標記維修中」設定（可復原），之後記一筆維修自動改回 InUse；Disposed／Sold 由丟棄、轉賣紀錄設定，「恢復使用」改回 InUse 並隱藏該筆紀錄（皆可復原）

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
- AssetId、Type（Repair / Maintenance / ConsumableReplace / Dispose / Sell / Use）；Use＝使用一次（#65 計時器洗衣、烘衣結束時記，不出現在新增紀錄的選項）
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
- Source（Auto 低於安全存量 / Manual）、Status（Pending / Bought）；從清單移除＝軟刪除（可復原），不另設取消狀態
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
- 分類（#81 新增）：居住（房租、房貸、管理費）、電信網路、保險、稅費、教育

### 固定支出與繳費提醒（#81，`@home/shared` bills）
**RecurringBill**（entity `recurringBill`）：Name、Kind（Utility／Telecom／Management／Rent／Insurance／HealthInsurance／NationalPension／Tuition／Subscription／Tax／Other）、Category（家計簿分類）、Frequency（Monthly／BiMonthly／Quarterly／HalfYear／Yearly／Custom）、Months（期別月份：每兩個月＝單月 [1,3,…] 或雙月 [2,4,…]；每季、每半年＝起始月推得；每年＝指定月份；Custom＝月份清單）、DueDay（每期第幾日，超過月底取月底）、WindowStart?（繳納期間起日）、DueOffset?（截止日在期別月份後第幾個月：國民年金 3、健保自付 1）、Amount?、Estimate（依上期估算）、RemindDays（預設 [7, 1]）、PaymentMethod?、VehicleId?、PolicyId?、TaxKey?、StartDate（建立日；截止日更早的期別不算）、EndDate?（#165：截止日晚於這天的期別不算；保費分期＝最後一期日期）、FirstAmount?（#165：第一期＝起算日那個月的金額，保費分期除不盡的餘數）、Active、OwnerUserId?
**BillPayment**（entity `billPayment`）：BillId、Period（YYYY-MM，期別月份）、PaidAt、Amount、EntryId（記帳）、Skipped（略過這期）、PaymentMethod、operationId
- 個人帳：帳單與繳費紀錄整筆用個人金鑰加密（`sealed`，同個人帳目），只有本人裝置解得開，也只在本人裝置顯示與提醒（通知 owners＝本人、`ref.personal`）；共用的繳費紀錄 id 固定 `billpay:<帳單>:<期別>`（兩台同時標記只有一筆），個人的用隨機 id
- 期別與截止日（`occurrencesBetween`、`occurrenceOf`）；截止日遇放假日順延到下一個上班日（`shiftDue`，人事行政總處辦公日曆 §9 #49；補班日照常）；該年度沒有日曆資料時不順延並標示「假日資料未更新」
- 待繳（`openDues`）：起算日後沒繳也沒略過的逾期期別（最多 12 期）＋下一期；暫停的不列。狀態：逾期／今天截止／快到期（進入提醒天數）／未到期
- 金額（`estimateAmount(帳單, 繳費紀錄, 期別)`）：固定金額（有 FirstAmount 時第一期用它）；依上期估算＝最近一期已繳金額，沒有上期用預設金額，都沒有＝要求輸入
- 「已繳」（`mutations.payBill`）：帶入金額（可改）→ 記一筆支出（帳單分類、付款方式記住上次＝最近一筆繳費紀錄）＋BillPayment，同一個 operationId；連車輛的牌照稅、燃料費另建車輛「稅費」紀錄（統計一起算，個人帳不建）；提示列「復原」一起軟刪除（`undoCreates`）。「略過這期」（`skipBillPeriod`）不記帳，可復原
- 逾期：今天頁「待繳費用」與通知持續顯示，直到標記已繳或略過這期
- 範本（`BILL_TEMPLATES`）：生活（電費單／雙月、水費、瓦斯、電信網路、管理費月／季／年、房租房貸、學費補習、訂閱、健保自付）、保險（壽險、醫療險、房屋火險地震險；年／半年／季／月）、國民年金、稅費（牌照稅、綜所稅、房屋稅、燃料費、地價稅）、營業稅（統一發票每兩個月、小規模每季）；**車險沿用車輛管理的保單**，不重複建立；保單選分期繳時由保單自動產生連結的固定支出（#165，見 §7）
- 稅費日期常數（`TAX_SCHEDULE`，附出處；查證日期 `BILL_RULES_CHECKED_AT`＝2026-12-02）：牌照稅 4/1–4/30（營業用車分 4/1–4/30、10/1–10/31 兩期各半年，`licenseTaxPlan`）、綜所稅 5/1–5/31、房屋稅 5/1–5/31、公路養管費（原汽車燃料使用費，115 年起帳單更名）7/1–7/31、地價稅 11/1–11/30、營業稅（統一發票）1/15、3/15、5/15、7/15、9/15、11/15、小規模 2/1–2/10、5/1–5/10、8/1–8/10、11/1–11/10、國民年金每 2 個月一期次次月底、健保自付預設次月底（查無明確官方期限，依繳款單為準）
- 牌照稅、燃料費估算（`licenseTaxFor`、`fuelFeeFor`）：車輛加選填「排氣量 cc」（`displacement`）與用途（`use` 自用／營業用）；金額表為使用牌照稅法第 6 條附表（財政部稅務入口網稅額表）、公路養管費費額表（自用小客車 4,200cc 以下已查證；4,201cc 以上與機車未查證，以公路局為準；營業用要自行輸入）；電動車兩者為 0（牌照稅地方免徵至 2030-12-31）；150cc 以下機車免牌照稅
- 設了連車輛的牌照稅或燃料費帳單，車輛的固定提醒（§7）就不再重複通知（`billTaxVehicles`）
- 提醒（通知類別 `Bill`，歸家計簿）：進入提醒天數起出現；換階段是新的一則（前 7 天、前 1 天、截止日隔天逾期各一次，key `bill:<帳單>:<期別>:<階段>`），提醒時刻＝那天的個人摘要時間；未來 14 天的先排成本機推播（`billReminders`）；主動提醒（#109）「繳費」類一鍵「標記已繳」（沒有金額時開輸入面板）
- 畫面：家計簿「固定支出」分頁（快到期、本月待繳、全部清單 SwipeRow 編輯／暫停／刪除，新增 BottomSheet＋範本 chips；?pay=<帳單>:<期別> 直接開「已繳」）；家計簿總覽卡「固定支出・本月合計・待繳 N 筆」；今天頁「待繳費用」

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
### 用餐確認（#80 ①，`@home/shared` meals）
**MealCheck**（`mealCheck`，id＝`日期:餐:成員`）：Date、Meal（Lunch／Dinner）、MemberId、Status（Eat 吃／Late 晚到／Skip 不吃）、ArriveAt?（晚到時間 HH:MM，晚到必填）、Note?、AfterCutoff（截止後才改變）、RepliedAt（毫秒）
- 每人每餐一筆，只能回覆自己的（`replyMeal` 傳入目前成員，在 mutation 內驗證；同一人覆寫自己的，不會和別人衝突）；寫入走 `mutations.replyMeal`，提示列可「復原」（還原成之前的回覆，原本沒回覆則刪除）
- 截止後回覆規則（`mealReplyState`）：截止前自由回覆；截止後當天仍可改，狀態或晚到時間有變就記 AfterCutoff 並通知掌廚者；過了那天不能回覆
**MealHabit**（`mealHabit`，id＝成員）：Rules[]＝{ Weekday 0–6、Meal、Status、ArriveAt? }；同一天同一餐只能一個習慣（`saveMealHabit`，只改自己的）
**MealSettings**（`mealSettings`，id＝`household`，管理者設定）：Meals（平日要統計的餐別）、HolidayMeals（假日要統計的餐別，可為空＝假日不統計；舊資料沒有時沿用平日）、Cutoff（晚餐截止，預設 16:00）、Cutoffs（各餐截止，沒設定時早餐 07:00、午餐 10:30、晚餐用 Cutoff）、Cooks（掌廚成員，可多人）、UseHabits（沒回覆時依習慣計入人數，預設開）、Enabled?（用餐統計開關；null／未設＝自動：家裡有其他成員加入才開，只有自己一人時不統計、不提醒、不出建議與首頁卡；true／false＝管理者設定，`mealStatsEnabled`、App `mealStatsOn`）
- 餐別：早餐（Breakfast）、午餐、晚餐；平日與假日都不選時回到預設（只有晚餐）
- 假日（`mealDayOff`）：週末、國定假日、彈性放假，補班日算平日；有辦公日曆快取（#49）時依日曆，沒有時只看週末。提醒、建議卡、今天頁卡片只看當天要統計的餐別（`mealsOn`）；當天不統計時今天頁不顯示用餐卡
- 現在這一餐（`currentMeal`）：早餐 10:00、午餐 14:00、晚餐 22:00 後算過了
- 人數（`mealSummary`）：回覆優先 → 沒回覆時依習慣（UseHabits 關閉則不看）→ 都沒有＝未回覆（不計入）；準備份數＝吃＋晚到；「M 份留到幾點」＝晚到人數與最晚的晚到時間；掌廚者看到 `cookLine`「準備 4 人份、1 份留到 20:30、1 人未回覆」
- 畫面：家庭計劃「吃飯」分頁（今天／明天、餐別、三格人數、每人回覆、掌廚卡、我的習慣、用餐設定）；今天頁（#63 之前＝倉管首頁）卡片：現在這一餐的人數＋自己一鍵回覆，掌廚另見份量；家庭計劃停用或上鎖時不顯示
- 推播：截止前 30 分鐘提醒未回覆者（key `meal:<日期>:<餐>:<成員>`，只給本人，依習慣的不提醒，截止後消失，今天與明天預排）；推播內「吃」「不吃」按鈕直接寫入回覆（不開 App）；截止後有人改變回覆通知掌廚者（`meal:chg:…`，不通知本人）
- 主動提醒（#109）：今天還沒截止、自己沒回覆（也沒有習慣）→ 建議卡「今晚在家吃嗎？」一鍵「回來吃／不吃」，可復原
- 連動：晚餐轉盤（#65，`tools/dinner`）用 `portionsFor(s, 今天)` 帶入今晚人數（家庭計劃停用時不帶）

### 臨時統計（飲料、宵夜，`@home/shared` meals）
**MealRound**（`mealRound`）：Kind（Drink 飲料／Snack 宵夜／Other）、Title（≤30 字，預設「要訂飲料嗎？」「誰要吃宵夜？」）、Date（發起當天）、Deadline（HH:MM）、Note?（店家或說明 ≤60 字）、Closed、StartedAt（毫秒）；發起人＝建立紀錄的作者（createdBy，不可偽造）
**RoundReply**（`mealRoundReply`，id＝`統計:成員`）：Want（要／不要）、Item?（品項 ≤40 字）、Qty（1～20）、RepliedAt；每人一筆、只改自己的
- 任何成員都能發起；截止、提前結束（Closed）或過了那天不能回覆（`roundOpen`）；發起人或管理者可結束、重新開放、刪除（軟刪除可復原），在 mutation 內驗證
- 彙總（`roundSummary`）：要／不要／未回覆人數、總份數；訂購清單同品項合併（不分大小寫與前後空白），沒寫品項歸「沒指定」；發起人可複製清單文字（`roundOrderText`）
- 通知（`roundNotices`，key `round:<id>`，只給本人）：進行中、還沒回覆的人（不含發起人），發起時立即推播，截止後消失
- 畫面：吃飯分頁「臨時統計」區塊（今天與明天），不送線上模型

### 出席意願調查（#80 ②，`@home/shared` polls）
**Poll**（`poll`）：Title、Options[]＝{ Id（o1、o2…）、Label、Date?、Time? }（日期時段或自由文字，2–10 個）、Multi（單／複選）、AllowMaybe、AllowGuests（帶人數 0–20）、Deadline（台北 YYYY-MM-DDTHH:MM）、Status（Open／Closed／Adopted）、AdoptedOption?、PlanEventId?、AdoptedDate?、AdoptedAt?、Note?、NudgedOn?／NudgedAt?（提醒未回覆）；發起人＝建立紀錄的作者（createdBy）
**PollVote**（`pollVote`，id＝`調查:成員`）：PollId、MemberId、Answer（Yes 參加／No 不參加／Maybe 待定）、Choices（選項 id；不參加為空）、Guests、Note；每人一筆、只改自己的
- 結果全家可見；**不提供匿名**（同步紀錄有作者，清單頁說明）
- 回覆規則（`validateVote`）：截止後、已結束、已採用不能改；單選只能一個；待定、帶人數依發起人設定
- 統計（`tallyPoll`）：複選每個選項都算；參加人數＝參加成員＋帶的人；待定另計；已移除的成員不算；最多人的選項為建議採用
- 發起人或管理者：延長截止（已結束的可重新開放）、提前結束、採用、提醒未回覆、刪除（軟刪除，可復原）；mutation 內以 poll 紀錄作者（createdBy）與成員角色驗證（`pollManagerError`）；建立後選項不可改（避免已投的票對不上）
- 採用（`mutations.adoptPoll`）：選一個選項 → 建立 PlanEvent（行程；日期＝選項日期或採用時指定、時間空白＝整天；Assignees＝選這個選項「參加」的成員；Source＝`poll`）並把調查標成 Adopted，同一個 Mutation、同一個 operationId，復原一起撤銷
- 通知（`pollNotices`，只給 owners）：進行中、還沒回覆 →「新的調查」（不含發起人）；發起人「提醒未回覆」每天最多一次，換新 key 再推一次；採用後 7 天內通知參加者（不含採用的人）
- 畫面：家庭計劃月曆頁首「出席調查」→ `/polls` 清單（進行中在前）→ `/polls/<id>`（統計長條、大家的回覆、我的回覆、發起人動作）；路由 `polls` 歸家庭計劃（上鎖、停用一起擋）

### 紀念日（#80 ③，`@home/shared` anniversary、lunar）
**Anniversary**（`anniversary`）：Name、Kind（Birthday 生日／Wedding 結婚紀念日／Memorial 紀念日／Other）、Month、Day（農曆時為農曆月日）、Year?（起始年；算幾歲／第幾年，農曆時為農曆年）、Lunar、Leap（農曆閏月）、MemberId?、RemindDays（預設 [7, 0]，0＝當天，0–60）、GiftBudget?、Note?；全家共用、軟刪除可復原
- 每年重複（`nextAnniversary`）：含今天往後找；2/29 平年取 2/28；農曆依農曆年往後找，**閏月規則：指定閏月但那年沒有該閏月時用一般月份**；農曆 30 日遇小月用該月最後一天
- 顯示（`nthLabel`）：生日「80 歲」、結婚「第 15 年」、其他「N 週年」；日期「農曆閏六月初一」「12/24」；還有幾天（今天／明天／還有 N 天）
- 農曆換算（`lunar.ts`）：查表 `lunarData.ts`（農曆 1901–2099 年月份大小與閏月，2 KB），由 `node scripts/gen-lunar-table.js` 用 Node 內建 ICU 農曆（UTC+8，與台灣相同）產生；測試逐日（每 3 天抽樣）與 ICU 比對；不需網路、不需套件，#64 生活資訊可共用
- 畫面：家庭計劃月曆頁首「紀念日」→ `/anniversaries`（依下一次日期排序、左滑加採購／記帳／刪除、點一下編輯）；家庭計劃月曆格子與清單標示（caution 色，點了開紀念日頁）；路由 `anniversaries` 歸家庭計劃
- 動作（都要在面板確認後才寫入）：加採購（依類型建議蛋糕、禮物、卡片…可勾選與補充；已在採購清單的略過；SourceRef `anniversary`；可復原）、記帳（共用帳支出「其他」、帶入禮物預算、今天、現金；可復原）；倉管或家計簿停用／上鎖時不顯示該動作
- 推播：提前 N 天與當天，時間＝個人摘要時間，全家（依通知規則「誰收到」），key `anniv:<id>:<日期>:<提前天數>`，當天結束後消失；未來 14 天內預排
- 主動提醒（#109）：7 天內（含當天）→ 建議卡「奶奶生日還有 5 天」（準備 → 開紀念日頁）；和紀念日提醒同一個來源，只留一張

### 同步到手機月曆（#80 ④，`@home/shared` calendarSync）
不需 Google 登入：透過 `expo-calendar`（Android Calendar Provider）寫入使用者選的手機月曆（例：Google 帳號的「家庭」月曆），由手機的帳號同步到雲端。
- **單向寫入**：可選行程（我的＋全家；不含待辦）、紀念日（寫下兩次）、預約採購（目前這一次）、車輛預約（只寫自己的）；App 新增、修改、刪除時 `CalendarSyncer` 3 秒後重算差異（`calendarItems` → `diffCalendar`：新增／內容雜湊不同就更新／App 已刪或不再同步就刪除）；事件被使用者在月曆刪掉時，下次修改會重建
- 重複規則轉成 RRULE（`toRRule`，與 App 規則一致：每月 29 日以後用 `BYMONTHDAY=28..d;BYSETPOS=-1` 取月底、2/29 用 `BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1`）；寫手機月曆時能用簡單規則（每週、每月 ≤28 日、每年）就用，有單次刪除、月底、2/29 的展開成之前 7 天到之後 180 天的單次事件
- **只存在這台手機**：設定 `calsync.prefs`（enabled、calendarId、calendarTitle、plans、anniversaries、trips、bookings、showExternal）、對照表 `calsync.map.<家庭>`（App 項目 key ↔ 月曆事件 id＋雜湊）；不寫變更紀錄、不同步；每台各自開啟
- 權限：只在開啟同步（或開啟「顯示手機月曆行程」）時請求 `READ_CALENDAR`／`WRITE_CALENDAR`
- 關閉同步時詢問：刪除已寫入的事件，或保留（只清對照表，之後不再更新）
- 選用：在家庭計劃月曆顯示手機月曆的行程（只讀、不存進 App、不含 App 自己寫入的事件）
- 設定頁說明：標題會存進使用者選的月曆帳號（例如 Google 帳號）
- 網頁版：改為「匯出 .ics」（`icsItems`＋`toIcs`，RFC 5545：整天 VALUE=DATE、有時間轉 UTC、重複行程 RRULE＋EXDATE、文字跳脫、75 位元組折行）
- 入口：家庭計劃月曆頁首「同步到手機月曆」→ `/calendar-sync`（路由歸家庭計劃）

### 家庭計劃月曆（#83，`@home/shared` planCalendar）
- 頁首切換「月曆」與「清單」；成員篩選兩者共用
- 月曆格子：日期、標示列（停班課＞假日名稱＞補班）、最多 2 條項目（單行截斷）＋「+N」
  - 排序（`compareEntries`）：未完成在前 → 多天（較長）在前 → 開始日早 → 整天在前 → 時間 → 標題；已完成淡化並加刪除線
  - 多天行程畫成同週連續的實心色條，跨週切段（`layoutWeek`：多天先佔上層，單天填空位，放不下的計入該格 +N）
  - 顏色：行程＝模組主色、待辦＝info、有來源（預約採購、車輛預約）＝來源模組色；單天項目淡底＋同色字，多天實心色條＋on-accent 字
  - 格子高度依寬度調整：一行放不下 4 個字（約 375pt 以下）時單天項目改兩行
  - 點格子選日；長按格子直接新增那天的行程（BottomSheet）
- 清單：本月 1 號到月底後 30 天（`listRange`），依日期分組（DayHeader），每次出現只列一次（多天行程列在範圍內第一天並顯示起訖）
- 假日（`dayInfo`，資料為人事行政總處辦公日曆，見 §9 #49）：
  - 放假日＝CSV「是否放假」為 2（週末、國定假日、彈性放假）→ 日期用 `plans-holiday`、格子 `plans-holiday-tint` 淡底；星期列日、六用 `plans-holiday`
  - 補班日＝週末但要上班 → 日期一般顏色＋小字「補班」，不套假日色
  - 假日名稱＝放假日的備註欄（例「國慶日」「調整放假」）；只寫星期或含「上班」的備註不當名稱
  - 該年度沒有辦公日曆資料（尚未抓到或抓取失敗）：只把週六日當假日，月份標題下顯示「假日資料未更新」
  - 清單的日期標題同樣用假日色並附假日名稱／補班
- 連假提示（`monthLongHolidays`）：與該月重疊的連續 ≥ 3 天放假，月份標題下方一列「12/25–12/27 行憲紀念日 連假 3 天」
- 停班停課（`suspensionDates`）：生活資訊快取的公告（#49）有停班或停課時，公告更新日（原文寫明天／明日則標隔天）格子標「停班課」，選那天可點開公告（BottomSheet 列出縣市與原文）；公告超過 1 天前不標。只讀快取：生活資訊沒開時不抓停班課
- **辦公日曆不論生活資訊模組是否開啟都會抓**：`lifeFetcher` 的 `alwaysOn: ['calendar']`，其他來源仍受模組開關限制；開月曆與回到前景時呼叫 `refreshCalendar`（一年最多 2 次嘗試、快取到年底、走 calendar 每日預算；同一時間只跑一次，避免月曆與生活資訊同時觸發多算嘗試）。日曆是公開資料，查詢不帶任何家庭資訊、結果只快取在裝置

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
以「什麼時候到期」為主記錄每台車的保險與保修；家裡共用的車可以預約調配（#38）。頁首分段：總覽、保險、調配、統計（#63 前為底部選單）。

**Vehicle**：Name、Model、Year、MadeMonth?（#165 出廠月份 1–12）、Plate、Kind（Gasoline / EV / Hybrid / Motorcycle 機車 / EMotorcycle 電動機車）、Odometer、OdometerAt、Shared（家裡共用的車，才出現在「調配」）、Schema（2＝已移轉新結構）、Retired?（#165-B 停用：sold 已出售／unused 不再使用；null＝使用中）、RetiredAt?
- InspectionMonth?（固定驗車月份 1–12，通常是發照月；表單只選月份）、InspectionDue?（下一期，由 `inspectionDueFromMonth` 算出：本月還沒驗算本月，否則下一個該月；每半年時該月與 6 個月後輪流；存成月底 `inspectionMonthEnd`；月份與週期沒改時儲存不變動）、InspectionEveryMonths?（驗車週期：null／未設＝智慧判讀（預設）、0＝不重複、1–60＝固定月數）
  - 智慧判讀（`autoInspectionStep`，依驗車當時車齡）：不知道出廠年→每年；出廠未滿 5 年→跳到滿 5 年的同月；機車每年；汽車半年後滿 10 年→每半年，否則每年（台灣規定：汽車滿 5 年每年 1 次、滿 10 年每年 2 次，機車滿 5 年每年排氣定檢）
  - 完成驗車（「接下來」左滑「完成驗車」或完成驗車待辦）：`nextInspectionDue` 從原驗車月按週期往後推到本月之後（逾期驗車不改基準；本月驗完算本期完成）；不重複就清掉；可復原。通知 key 含到期日，每一期都會重新提醒
  - 設定固定週期需先選驗車月份；畫面顯示「YYYY 年 M 月底前」
- 保單一鍵續保（`quickRenewPolicy`）：「接下來」保單到期左滑「已續保」或完成續保待辦，沿用 `renewalDraft` 順延一期（保單號碼清空、保費沿用上一期；待辦填金額就當新保費，不另記支出），舊保單標記已續保；新一期到期前依提醒天數再通知；可復原（`undoRenewPolicy`）
- 電動機車（#165，`isElectric`、`isMotorcycle`、`inspectionExempt`）：能源記充電／度；智慧判讀不排驗車（免排氣定檢；使用者選了固定週期才排）；保養清單用電動機車版本（齒輪油、輪胎、煞車皮、煞車油、小電瓶）；不繳公路養管費、免牌照稅（同電動車，使用牌照稅法第 5 條至 2030-12-31）；舊的機車維持燃油機車
- 停用（#165-B，`isActiveVehicle`、`mutations.retireVehicle`／`reactivateVehicle`，可復原）：停用的車不提醒（通知、首頁、行事曆以外的到期項目都不列）、不出現在調配與助手的車輛選擇、總覽「接下來」不列；綁這台車的固定支出（牌照稅、燃料費、保費）不提醒、不列待繳，固定支出頁標示「車輛已出售，不提醒」（`billVehicleOff`，車刪除時同樣處理；帳單自己的暫停不動）；它的預約不提醒、不寫入手機行事曆（`activeBookings`，紀錄與衝突檢查仍看全部）；紀錄保留，車輛清單排在後面並標示，總覽可「恢復使用」。從車輛編輯「標記已出售／不再使用」或首頁強制險過期卡左滑停用
- 新車建議（#165，`newVehicleSuggestion`）：選出廠月份時，若還沒選驗車月份就建議為出廠月（畫面標示、可改；已經選了不覆蓋），智慧判讀從滿 5 年那年開始排；新增車輛後總覽顯示「要新增強制險嗎？」，按「新增強制險」開保單表單（強制險、生效日今天、1 年期），按儲存才寫入；「之後再說」關閉
- 保固：WarrantyUntil?／WarrantyKm?（原廠）、ExtWarrantyUntil?／ExtWarrantyKm?（延長），到期日與里程上限先到為準
- 舊欄位（ServiceEveryKm、ServiceEveryMonths、LastServiceKm、LastServiceDate、InsuranceExpiry）保留不刪，新車不再使用
**VehiclePolicy**（保險）：VehicleId、Kind（Compulsory 強制險 / Voluntary 任意險 / Rider 附加險）、Insurer、PolicyNo、Coverage（險種說明）、StartDate、EndDate、Premium?、AgentName、AgentPhone、Photo?（沿用憑證照片儲存）、RemindDays（預設 30、7）、RecordId?、RenewedBy?、PayPlan?（#165 繳費方式：Once 一次繳（預設）／Yearly 年繳／HalfYear 半年繳／Quarterly 季繳／Monthly 月繳）、BillId?（分期連結的固定支出）
- 到期狀態：進入提醒天數內「快到期」，過了「已過期」（`@home/shared` `policyStatus`）
- 期數：表單可選 1／2／3 年期（`POLICY_TERMS`、`policyEndFor`＝生效日加 N 年前一天；改生效日時到期日跟著期數走），不是整年就顯示「自訂」
- 續保：沿用目前保單建立下一期（整月期保單順延同樣月數，如 2 年期順延 2 年、半年期順延半年；其他維持相同天數；其餘帶入可改；`renewalDraft`），舊保單記 RenewedBy、不再算目前有效（`currentPolicies`）；刪除續保的保單時舊保單恢復
- 保費記帳到家計簿「交通・保險」：同時建立一筆車輛「保險」紀錄（統計一起算）；修改保費同步更新、清空保費時刪除
- 分期繳（#165，`payPlansFor`、`installmentsFor`）：只有整月期保單可分期，至少 2 期（年繳只有多年期）；保費填**總額**，每期＝總額 ÷ 期數取整、餘數放第一期；每期日期＝生效日起每隔 N 個月。產生一筆連結保單的家庭固定支出（Kind Insurance、分類交通、截止日＝生效日那天、StartDate＝生效日、EndDate＝最後一期日期（保單迄日差 1 天也不多排一期）、Amount＝每期、FirstAmount＝第一期），沿用 §5 的提醒、標記已繳（記帳＋車輛保險紀錄）；**不在生效日記總額**。改成一次繳時軟刪除固定支出並改記一筆保費；再改回分期還原同一筆。續保沿用繳費方式（`renewalDraft`），完成續保待辦填的金額當成總額；復原續保連新的固定支出一起刪；刪除保單時固定支出一起軟刪除（已繳的期別與帳目保留），復原時還原。固定支出畫面編輯時保留 EndDate，改了金額就不再用 FirstAmount
- 強制險過期（#165-B，`compulsoryLapse`、`lapseReminderDay`）：使用中的車有強制險、而最新一期（含續保）已過到期日才算；到期日隔天＝過期第 1 天。通知 key `veh:lapse:<車>:<到期日>:<提醒日>`，提醒日為 1、4、7…28（每 3 天），過期 30 天後改每週（35、42…），續保或停用就消失；取代同一張強制險原本的到期提醒，不出建議卡。首頁「今天」置頂警示卡「◯◯強制險已過期 N 天」＋「續保」（開保險頁續保表單），左滑「已出售／不再使用」；預約用車那天強制險已過期時表單提示（不擋）。只寫車名、到期日與天數，不寫保單號碼
**VehicleClaim**（理賠）：PolicyId、Date、Reason、Amount?、Status（Open 處理中 / Closed 已結案）
**ServiceItem**（保養項目，取代單一 ServiceEveryKm/Months）：VehicleId、Name、EveryKm?、EveryMonths?、LastKm、LastDate
- 先到為準；進度條＝已用比例（里程、時間取高者）；剩 10% 里程或 14 天標「快到了」，超過標「已過期」（`serviceItemStatus`）
- 依車種的建議清單（`SERVICE_PRESETS`：汽油／油電、電動、機車、電動機車；機油、輪胎、煞車油、電瓶、冷氣濾網、雨刷…），新增車輛時勾選
- 補登保養（`mutations.logService`）：只要日期（今天／昨天／上週／選日期，不可晚於今天）與項目（快到期的預先勾選，可加其他）；勾選的項目各自重新起算；里程、金額選填——沒填里程用目前里程起算，沒填金額只留紀錄不記帳（之後在紀錄補上金額才記入家計簿）
**VehicleBooking**（共用車調配）：VehicleId、MemberId、Kind（Use 用車 / Block 保養停用）、Start、End（台灣時間 YYYY-MM-DDTHH:mm）、Cancelled、ReturnedAt?
- 預約只要時間：車輛＋起訖時間（時長快捷 1 小時／3 小時／半天＝4 小時／整天＝到當天 24:00）；預約人自動是自己；不問用途
- 狀態依時間自動判斷：已預約／使用中／已結束／取消（`bookingState`），不需要取車還車；「已還車」選填，有填還車里程才更新車輛里程（沿用里程驗證）
- 重疊即時提示並建議下一個可用時段；不能和保養停用時段重疊；同一人同時段只能預約一台（`checkBooking`、`nextAvailable`）
- 隱私：共用資料只有「誰、哪個時段」；備註存在 **BookingNote**（OwnerUserId、Sealed：個人金鑰加密），只有預約人看得到
- 週曆（成員代表色 member1–3、格子只顯示名字）；總覽「現在誰在用」只顯示名字；超過結束時間沒按「已還車」且下一筆 3 小時內接續時，只通知下一位預約者（`overdueForNext`）
**VehicleRecord**：VehicleId、Type（Fuel / Charge / Service / Repair / Tax / Insurance / Parking）、Date、Odometer?、Amount、Liters?、FullTank、Note、LedgerEntryId?、ServiceItemIds?、PolicyId?、Photo?（收據照片雜湊，#79；照片本身同其他照片存在裝置的照片快取，加油／充電紀錄不顯示）
- 加油、充電、保養、維修必填里程；里程大於目前值時自動更新車輛里程
- 油耗只用「加滿到加滿」區間計算：km ÷ 公升；低於平均 90% 標紅
- 每筆有金額的紀錄同步寫入家計簿「交通」支出；刪除時一併刪除
- 里程更新驗證：不可小於目前值；單次增加 > 5,000 km 需確認
- 統計：每公里成本＝期間總花費 ÷ 行駛里程（含能源、保養維修、稅費保險停車）；月均里程不含未滿月
- 固定提醒：使用牌照稅 4/1–4/30、汽車燃料使用費 7/1–7/31（非電動車、非電動機車）、驗車（電動機車智慧判讀不排）；有對應的固定支出帳單（§5 #81）時改由繳費提醒，通知中心與到期頁（`dueViews`，桌面小工具、手機 AI 近期也用它）都不重複列；帳單暫停時改回車輛提醒
- 排氣量 cc（`displacement`）、用途（`use` 自用／營業用）：選填，估算牌照稅與燃料費（#81）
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
  - 送出的內容：使用者這句話＋家裡的物品名稱（最多 200 個）＋車名（#108，最多 20 個）；照片縮到寬 768px、JPEG 0.6 後送出（只有手機上辨識不出來時）；不送數量、金額或帳目
  - **一律不送（#112）**：親友圈資料（其他家庭的物品名稱、暱稱、備註、留言、借用狀態——本來就只在圈快取，不在自家資料）、家人分享的金鑰與自己的其他金鑰（`keyshare.in`、`ai.online`、`life.keys`、圈金鑰、唯讀權杖、邀請／回覆碼）、目前位置（`life.gps` 座標與鄉鎮區）
    - 送出前最後一道過濾（`@home/shared` `scrubOnlineRequest`、App `data/onlineScope.ts` `guardOnlineCall`，助手、分析、收據、照片共用同一個線上模型呼叫）：金鑰與座標不管出現在使用者的話或 App 附加的內容都遮成 `[已移除:…]`；親友圈資料與目前鄉鎮區從 App 附加的內容移除（自家物品同名時保留）；使用者自己打的其他字照送
    - 家人分享的線上模型金鑰只用在該服務的驗證標頭（#57 主機白名單照舊），不放進送出內容
  - 分析類問題（needs_cloud）：先顯示要送出的彙總（共用帳近 3 個月分類支出＋本月預算，不含個別帳目、備註、個人帳），使用者按「送出並分析」才送；沒有線上模型時引導到報表／預算頁
  - 失敗（逾時 25 秒、金鑰無效、額度、輸出不合 schema）退回內建規則並說明原因
- 設定：自動（預設）／只用內建規則（完全不送出資料，也不能辨識照片）
- Message 記錄 Engine（Local / Online / Rules）與 Provider，畫面標示「線上模型（Google Gemini）・已傳送文字／照片／彙總數字」
- 所有引擎共用同一套意圖 schema 與確認卡片，寫入前一律由使用者確認
**意圖目錄（#108，`@home/shared` ai/intentCatalog、ai/intentRules；poc IntentSchema.kt 同步）**
- 23 種意圖：倉管 `query_stock`／`purchase`／`consume`／`discard`／`asset_event`；`ledger_entry` 記一筆（家計簿）、`vehicle_event` 加油保養維修停車（車輛）、`plan_event` 行程與紀念日（家庭計劃）、`meal_rsvp` 用餐確認（家庭計劃）、`bill` 繳費提醒或已繳（家計簿）、`life_query` 生活資訊（只讀快取，不發請求；64-B 加紫外線、日出日落、農民曆、節日哪天、放假與補班，後三項在手機上算或讀辦公日曆，生活資訊模組沒開也能回答；匯率與金價已從 #64 移除）、`contact_action` 打電話／傳訊息（#106：比對通訊錄，回覆動作圖示列，使用者點了才開撥號畫面或通訊軟體）、`navigate` 開畫面、`circle_lend` 親友圈借用（借出、借入、歸還都只連到親友圈，由借出方確認）、`tool` 計時與今天吃什麼、`shopping_add` 加入採購清單（還沒買；「買了…元」仍是 `purchase`）、`todo` 待辦（沒有幾點；有幾點是 `plan_event`，提醒我＋時間單位是計時），兩者都產生確認卡、確認後才寫入、`goal` 存錢目標（`goal_action`：deposit 存入＝確認後寫入存入紀錄與家計簿儲蓄轉帳、create 新增目標＝確認後新增，沒說目標日預設一年後、query 問進度＝直接回答已存、還差、每月約存；目標名稱只在本機比對，不送線上模型）、`phone_check` 手機設定小幫手（#289，見下方，只用內建規則）、`read_aloud` 念給我聽（#291，見下方，只用內建規則）、`phone_security` 可疑權限健檢（#292，見下方，只用內建規則）、`needs_cloud`、`unknown`；內建規則看得懂中文金額、常見物品同義說法（面紙↔衛生紙、土豆↔花生）、商店與帳單統一名稱（Costco→好市多、台電→電費）、通訊錄稱謂（老媽→媽媽）與動詞同義說法（購入→買了、扔掉→丟掉、致電→打給），看不懂時回覆驗證過的建議說法（快速回覆）；缺必要欄位或只說片段時先追問一句（附快速回覆），下一句補上那一格（`ai/followUp`：「不用填」直接出卡、「算了」取消、完整新指令照新指令處理，最多追問 3 次、10 分鐘失效）；查詢問句（今天要做什麼、電費繳了沒、這個月花了多少）開對應畫面不出卡；對話輔助（`ai/intentTalk`）：閒聊、「那牛奶呢？」接續上一句、「改成 150」改上一張未確認卡片、「剛剛那筆取消」、一句多筆拆卡、花費合計（只算共用帳）與快過期／快用完／某位置清單直接回答（「一百二」「三千五」「五萬二」「1.2萬」「三十塊」）；`navigate` 另含寵物、吃飯、目標、出席調查、紀念日、固定支出、車輛保險、小工具、掃描、我的裝置、家庭訊息（「開訊息」；「傳訊息給媽媽」仍是聯絡）
- 新欄位（全部選填，舊輸出照樣通過 `parseIntentJson`）：title、category、entry_type、personal、vehicle、record_type、odometer、liters、time、repeat、meal、attend、bill_action、due_day、topic、contact、channel、target、circle、direction、tool、minutes；各意圖的必要欄位不齊就退回下一個引擎
- 內建規則判斷順序（分開易混淆句）：分析類 → 開畫面 → 聯絡 → 小工具 → 生活資訊 → 親友圈 → 用餐 → 繳費 → 車輛 → 記一筆 → 倉管規則 → 行程。例：「電費 1350」記一筆、「繳了電話費」「管理費 2000 每月 10 號」繳費；「加油 1200」車輛、「油價多少」生活資訊；「下週三看牙醫」行程、「看保固快到期」開畫面；「今晚不回家吃飯」用餐、「晚餐吃什麼」小工具；「明天要買牛奶」仍是採購；敘述句「今天天氣不錯」不算生活資訊
- 每個意圖 ≥5 句正例＋易混淆反例放在 `INTENT_DEFS`，單元測試逐句驗證
- 確認卡（寫入類一律確認，確認後經 mutations 寫入，Toast 可復原＝軟刪除這次新增的資料）：
  - 記一筆 → 家計簿一筆（分類可改、支出／收入切換）；**預設共用帳**，使用者明說「個人帳」才記個人帳（需個人帳金鑰）
  - 記車輛 → 車輛紀錄＋家計簿交通（同 `addRecord`）；只有一台車自動帶入、多台車要選；加油保養要里程
  - 新增行程 → 家庭計劃行程（有時間時提前 30 分提醒）；標題含生日、紀念日、週年、忌日的改出「新增紀念日」卡（Anniversary，每年、提前 7 天與當天提醒；農曆與送禮預算到紀念日頁編輯）；問「誰能來／哪天方便」的改建議發起出席調查（連到 `/polls?new=1&title=&date=` 帶入）；說「農曆」的紀念日標成農曆（月日照說的數字）；「跟全家說…」改開全家對話並帶入草稿（`/messages?thread=family&text=`，按送出才傳）
  - 用餐確認 → 家庭計劃整天行程「媽媽 不回家吃晚餐」指派給自己（還沒有獨立的用餐確認功能，先放計劃讓家人看到）
  - 繳費提醒 → 每月／每兩個月（「每兩個月」「隔月」，單雙月依日期）／每年的建成家庭共用固定支出（§ 固定支出 #81，類型與分類依名稱猜，前 7 天與前 1 天提醒，同名不重複建立）；一次的才是家庭計劃待辦「繳罰單」前一天提醒；已繳 → 對到同名固定支出時帶入這期金額，確認後 `payBill` 標記最早一期未繳並記一筆（不再提醒），對不到的記家計簿一筆（分類依名稱猜）
- 不寫入：生活資訊只讀已下載的快取回答（不發請求，遵守來源開關與每日請求預算；沒有快取引導到生活資訊）；開畫面直接開啟（模組停用時說明）；聯絡、親友圈借用引導到對應畫面確認；計時只在畫面開著時倒數
- 模組上鎖（#94）：意圖所屬模組（`intentModuleKey`）上鎖時先要求解鎖，不查、不回答內容；確認卡所屬模組上鎖時確認前也要解鎖
- 個人帳：助手不讀個人帳資料（分析彙總、生活資訊、說明都不含），只在使用者明說時寫入個人帳
- unknown：依開啟的模組列出能做的事
- 快速指令（`QUICK_COMMANDS`、`quickCommandsFor`）與 #107 統一入口共用：依目前畫面排序，上鎖或停用模組的不列
- 線上模型送出範圍（#108 補充）：仍只送這句話＋物品名稱（倉管上鎖不送）＋車名（車輛上鎖不送、最多 20 個）；issue 249 起由模組的 `onlineNames` 宣告（倉管物品最多 200 個、車名最多 20 個），沒宣告的模組一律不送（`onlineContext`）；不送帳目、金額、行程、聯絡人、親友圈內容、個人帳；生活資訊問題規則看得懂就不送出
- **通訊錄一律不送（#106）**：聯絡人名稱從 App 附加的內容移除（自家物品同名時保留）；電話（各種寫法）、通訊軟體帳號、Email 不管出現在使用者的話或附加內容都遮成 `[已移除:聯絡人]`（`@home/shared` `scrubOnlineRequest` 的 `contacts`／`contactInfo`，App `data/contacts.ts` `contactForbidden`，含本人的私人聯絡人）

**手機設定小幫手（#289，意圖 `phone_check`，`@home/shared` ai/phoneCheck，App `data/phoneSettings.ts`、`features/PhoneCheckCard.tsx`、原生模組 `app/modules/expo-phone-settings`，Android 限定）**
- 長輩不小心改到的手機設定：說出症狀（`phoneCheckScope`）就查相關項目：沒聲音→音量、勿擾、藍牙；螢幕暗／字變小→亮度、字的大小；不能上網／打電話→飛航模式、網路；畫面一直轉→自動旋轉；手電筒、打字變英文→輸入法、畫面變黑白→顏色、收不到通知→省電＋網路、沒定位、空間不夠；「手機怪怪的」查全部 14 項
- **一律在手機上處理**：`ruleParse` 最先判斷（「為什麼手機沒聲音」不是分析問題），`understand` 遇到 `phone_check` 不呼叫 Gemini Nano 或線上模型，系統指令也不列這個意圖；不屬於模組（不受上鎖影響）；回覆不用管家口吻
- 判斷（`diagnosePhone`，讀不到的項目不列）：音量低於 10% 或靜音／震動、勿擾開著、聲音在藍牙裝置、亮度手動且低於 15%、字的大小和正常值差超過一級（0.15）、灰階或色彩反轉、自動旋轉和正常值不同、飛航模式、沒網路、省電模式、手電筒開著、輸入法不是中文、定位關閉、剩不到 1 GB
- 還原：**直接調**音量（不需權限）、勿擾（勿擾權限）、亮度與自動旋轉（修改系統設定 WRITE_SETTINGS）、手電筒、跳出輸入法選單；**只能引導**字的大小、藍牙、顏色、飛航模式、網路、省電、定位、儲存空間：開系統設定頁＋大字步驟，回到 App（AppState active）自動再檢查一次
- 特殊權限：第一次按「調回」時先說明再開系統權限頁；回來沒打開就記下（`phone.declined`），之後改成引導、不重複要求；到助手設定打開後清掉
- 「全部恢復正常」先調好能直接調的，剩下的依序引導（按鈕改成「下一項：…」）；提示列「已調回音量 70%、關掉勿擾」＋「復原」退回調整前的值（`undoAction`；調整前的值只在記憶體）
- 正常值（助手設定 →「手機設定小幫手」）：音量、亮度（自動或百分比）、字的大小、自動旋轉；預設音量 70%、自動亮度、旋轉關閉、字的大小不檢查；「用現在的設定當正常值」（太低的不採用）；只存在這台裝置（`phone.normal`），不同步、不寫變更紀錄
- 讀到的設定不存檔、不進對話紀錄（訊息只存症狀主題）、不送線上模型、不進診斷日誌；網頁版與 iPhone 回覆「這台裝置不支援手機檢查」；手機 AI（#111）不開放

**看與聽（#291，意圖 `read_aloud` 與開畫面 `magnifier`，`@home/shared` ai/readAloud，App `data/readAloud.ts`、`features/ReadAloud.tsx`、`app/magnifier.tsx`）**
- 說法（`seeHearRule`，在 #289 之前判斷）：「幫我念這張」「這張寫什麼」「藥袋怎麼吃」「這封信在說什麼」→ 念給我聽；「放大鏡」「字太小看不到」「看不清楚這張」「幫我放大」→ 開放大鏡；提到螢幕、畫面、手機的（「手機的字太小」「螢幕看不清楚」）仍是手機設定；「念一下今天行程」開家庭計劃
- **一律在手機上處理**：`understand` 遇到 `read_aloud` 或開放大鏡不呼叫 Gemini Nano 或線上模型，系統指令不列 `read_aloud`；回覆不用管家口吻
- 念給我聽：拍一張或從相簿選 → 手機上文字辨識（ML Kit 中文）→ `readableText` 去掉條碼與雜訊行、合併斷行（前一行沒有句號類結尾就接起來）、日期改念法（115.12.01 → 115 年 12 月 1 日）→ 有意義的字少於 4 個請重拍 → 大字（24 起，每次 +6，最大 42）、`highlightReadable` 把數字、時間、日期、金額、用量（顆、包、cc…）、服藥時段（飯後、睡前…）加底色 → 手機內建語音念（zh-TW，一般 0.95、念慢一點 0.75，長文切段）；沒有中文語音時說明並開系統「文字轉語音」設定
- 放大鏡：相機放大 2／4／8 倍（`magnifierZoom`：CameraX linear zoom，以最大 10 倍估算，實際倍率依手機）、開燈、停住畫面（雙指放大 1～6 倍、單指拖曳）、把停住的畫面念給我聽；入口：助手、小工具、統一入口搜尋「放大」
- 照片辨識完就刪除（放大鏡停住的畫面在繼續看或離開時刪除）；照片與文字不存檔、不進對話紀錄（訊息只有「拍一張要念的東西」）、不送線上模型、不同步、不進診斷日誌；網頁版與 iPhone 顯示不支援

**可疑權限健檢（#292，意圖 `phone_security`，`@home/shared` ai/phoneSecurity，App `data/phoneSecurity.ts`、`features/SecurityCheckCard.tsx`；安全細節見 docs/security.md §17）**
- 說法（`phoneSecurityRule`，在 #291、#289 之前判斷）：「手機有沒有被監控」「是不是中毒了」「檢查手機安全」「有沒有木馬」「有奇怪的 App 嗎」；「手機怪怪的」「幫我檢查手機」是 #289 手機健檢（**不含**這個檢查）；「打開安全設定」開來人的安全設定（新 `navigate` 目標 `security`）
- 一律在手機上處理（不呼叫 Gemini Nano 或線上模型，系統指令不列）；回覆不用管家口吻
- 檢查：無障礙服務、裝置管理員、預設簡訊／電話 App、通知存取（讀得到時）、USB 偵錯；分級：不明來源＋危險權限＝高風險、商店裝的陌生 App＝注意、手機內建與「我認得」不提醒、簽章變了重新提醒
- 每個項目「怎麼移除」（先關權限再解除安裝的大字步驟＋開應用程式資訊頁）、「我認得」（提示列可復原）；USB 偵錯「怎麼關」開開發人員選項；讀不到的權限（上層顯示、安裝不明應用程式、相機麥克風位置、通知存取）給步驟自己看；卡片底部固定「撥打 165 反詐騙專線」（`tel:165`，開撥號畫面）
- 「我認得」只存在這台裝置（`security.known`），助手設定 →「手機安全」左滑取消；不同步、不寫變更紀錄；網頁版與 iPhone 顯示不支援（仍有 165）

**「來人」統一入口（#107）**：所有入口開同一個半頁面板（`features/Lairen.tsx`），對話與 /assistant 全頁共用（`features/useAssistantChat.ts`）
- 萬用輸入列：快速指令、搜尋結果、問來人、最近；分流與搜尋為純函式（`app/src/data/lairen.ts` `routeInput`、`searchAll`、`contextFromPath`、`visibleRecent`）；搜尋範圍：物品與設備、共用帳與共用固定支出、行程（跳到那一天）與待辦（直接打開）、紀念日、出席調查、存錢目標（不顯示金額）、車輛（停用的標示）、電子寵物、通訊錄，依模組開關與上鎖排除
- 搜尋只在裝置上的資料：物品（名稱、標籤）、設備、共用帳目（說明、分類）、共用固定支出名稱、行程標題、紀念日名稱、車輛（名稱、車牌）、寵物名字、聯絡人（#106：名稱、分類、電話各種寫法、帳號；含本人的私人聯絡人，通訊錄上鎖時不搜）；上鎖或停用模組不出現；個人帳不解密、不搜尋
- 最近與釘選指令只存在裝置（`lairen.recent`，最近 8 筆、釘選 6 筆），不同步、不寫變更紀錄；用到上鎖模組的指令不列
- 面板是 Modal：確認後的提示列在面板內顯示（完成式＋復原）；採購確認仍開「這次採購」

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
**分享進 App（Android）**：其他 App（Gemini、Google 智慧鏡頭、相機、相簿）分享文字或照片 → 開啟「來人」面板直接處理（#107）；文字走一般解析、照片走辨識（`expo-share-intent`，需要重新打包，Expo Go 不支援）
**對話**：只存在這台裝置（每位成員各自一份，最多 200 則），不寫入變更紀錄、不同步給家人
**Message**：Role（User / Assistant）、Text、Engine（Local / Online / Rules / Device＝手機上辨識）、Provider?、Card?（待確認卡片）、Photo?（本機照片路徑）、Consent?（待同意的彙總）、Receipt?（收據辨識結果）
- 各異動表以 `SourceMessageId` 追溯資料由哪段對話產生
- 確認卡片狀態：Pending（可修改欄位）→ Confirmed（寫入，顯示連結）／ Cancelled（不寫入）；缺必要欄位（金額）時阻擋並提示
- 查詢類問題直接回答，不產生卡片；使用耗材預設 FEFO 扣批次

**語音喚醒與語音輸入（決策 2026-11-23：先做喚醒；Android 內建語音辨識，不需金鑰）**
- 原生模組 `app/modules/expo-voice`（Android SpeechRecognizer；Android 12 以上有裝置端辨識器時優先離線）；網頁、iPhone 沒有此模組時不顯示語音功能
- 喚醒詞（`@home/shared` ai/wake `matchWakeWord`）：句首是「來人啊」「來人 AI」（含簡體、同音字「萊人／賴仁」、AI 辨識成「愛」、拼音 lai ren；前面可有「喂／欸／嘿」）才觸發；不在句首不觸發（「今天沒有來人」）
  - 後面接指令 → 開助手直接送出（「來人啊，衛生紙剩兩包」）；只喊喚醒詞 → 開助手接續聆聽，5 秒（`WAKE_FOLLOW_UP_MS`）內沒開口就結束
- 喚醒聆聽（`app/src/data/voice.ts` createVoiceController）：App 在前景時一句一句聽，聽完或安靜逾時 250ms 後重新聆聽；辨識器忙或出錯時間隔逐次加倍（最多 10 秒）；沒有麥克風權限、不支援中文、沒有辨識服務 → 關閉並顯示原因
  - App 進背景就停止收音（Android 不允許背景錄音；常駐背景聆聽需前景服務與通知，之後評估）
  - 每次重新聆聽的提示音：開始聆聽的那一下靜音，準備好後 0.4 秒恢復
- 開關「喊「來人啊」叫助手」在助手設定，只存在這台裝置（`voice.wake`）；打開時要麥克風權限
- 助手輸入列的麥克風鍵：說的話即時填進輸入框，說完自動送出；語音輸入時暫停喚醒聆聽，結束後恢復
- 語音內容不存檔；辨識出的文字和打字一樣走同一套引擎與確認卡片

## 9. 生活資訊（#46，選用模組）
從手機直接取用免費、免申請的開放資料（不經開發者伺服器），並和其他模組連動。頁首分段：今天、車班、設定（#63 前為底部選單）；ModuleKey `life`（預設停用），主色 `life`（天空藍）。

**資料都只存在裝置**（不寫進變更紀錄、不同步、預設不分享給家人）
- `life.settings`：天氣地點（只到鄉鎮區，`@home/shared` districts 內建座標，不呼叫地理編碼；「目前位置」不存在這裡，見下方 `life.gps`）、常用台鐵／高鐵路線、公車站牌（站位代碼）、常用油品、降雨推播開關
- `life.keys`：選用金鑰（TDX Client ID／Secret、氣象署授權碼），不放進邀請、不同步
- `life.cache.*`、`life.fetcher`：查詢結果與今日請求計數

**資料來源**（`@home/shared` `LIFE_SOURCES`，註明出處與查詢日期 2026-11-19）
| 資料 | 來源 | 金鑰 | 每日預算 | TTL |
|---|---|---|---|---|
| 天氣（逐時、7 天） | Open-Meteo Forecast（CC BY 4.0、非商業；每日 < 10,000 次） | 免 | 80 | 1 小時（每地點） |
| 台鐵／高鐵當日時刻 | TDX 會員權杖（2026-11-20 實測：不帶權杖回 401；每 IP 每秒 50 次） | 需（BYOK，與公車共用） | 20 | 1 天 |
| 台鐵車站清單 | 內建在程式（臺鐵車站基本資料集 33425，244 站），執行時不抓 | — | 0 | — |
| 公車即時到站 | TDX（權杖 86400 秒，權杖端點每 IP 每分鐘 20 次） | BYOK | 300 | 30 秒 |
| 油價 | 中油公開牌價（data.gov.tw 6339，`vipmbr.cpc.com.tw/opendata/sixtypeoillistprice`） | 免 | 2 | 依時程 |
| 天氣特報 | 氣象署 W-C0033-001 | BYOK | 48 | 30 分鐘 |
- 沒填氣象署授權碼時，用 Open-Meteo 日雨量 ≥ 80 mm 或陣風 ≥ 17.2 m/s 提醒「可能有大雨／強風」
- 設定頁列出資料來源、授權與限制；天氣卡標示「Weather data by Open-Meteo.com（CC BY 4.0）」
- 資料來源標示（#100，服務條款第 10 條）：`LIFE_SOURCES` 每個來源有 `attribution`（卡片簡稱）、`attributionText`／`attributionUrl`（授權要求的標示：Open-Meteo CC BY、空品 Copernicus CAMS，`{year}` 換成資料年份；`sourceAttributions`）、`licenseName`／`licenseUrl`、`checkedAt`、`processing`（App 怎麼處理）、`privacyName`（隱私權政策 §3.2 名稱）、`active`（false＝暫停抓取，如食品回收）；畫面一律從這裡讀
  - 今天頁卡片底部（天氣、未來一週、常用車班、發票、油價）與油價／發票／停班停課／車班頁：`SourceCredit`＝「資料來源：○○・HH:mm 更新」（`sourceCredit`；油價用生效日），Open-Meteo 另列「Weather data by Open-Meteo.com」、空品另列「Generated using Copernicus Atmosphere Monitoring Service Information [年份]」（資料年份），皆可點開
  - 開放原始碼授權「公開資料」分頁與設定「資料來源」明細：授權名稱與條款連結、標示、App 的處理、查證日期、暫停狀態
  - 單元測試確認啟用中的來源都列在隱私權政策 §3.2

**請求排程器 `lifeFetcher`**（`@home/shared` life/fetcher，純函式＋可注入 fetch、時鐘、儲存）：所有對外請求都經過它
- TTL 內一律用快取；同一資料同時只發一個請求（其餘等結果）
- 每台裝置每日預算（台北日期換日歸零）：用到 80% 停止自動更新、只允許手動；到上限全部停止；設定頁顯示「今天已用 N 次」
- 手動更新至少間隔 60 秒；離線、模組停用時不發請求（只顯示快取與更新時間）；例外：辦公日曆（`alwaysOn`，家庭計劃月曆用，#83）
- 429／5xx：依 Retry-After，否則指數退避（30 秒起、最多 15 分鐘）；連續 3 次失敗暫停該來源 15 分鐘並提示；401 不退避，換權杖後重試一次
- 網頁版遇 CORS（網路錯誤）顯示「網頁版無法連線，請用手機 App」
- **逾時（#87）**：每個請求用 AbortController 中止，預設 10 秒（`LIFE_FETCH_TIMEOUT_MS`），連線加下載內容一起算；來源可覆寫（`LIFE_SOURCES[x].timeoutMs`，辦公日曆 20 秒），單一請求也可帶 `timeoutMs`。逾時算一次失敗（錯誤代碼 `timeout`），走上面同一套退避與連續 3 次暫停
- **同時請求上限 3（#87）**：超過的排隊，前一個結束（含逾時）才送下一個；逾時從真的送出才開始算
- **啟動不請求（#87）**：`ready()` 為 false 時（App 啟動、首次設定、首頁還沒畫好）不發任何請求（含辦公日曆），回傳快取與狀態 `deferred`，不算預算、不記油價／發票／日曆的嘗試
- `parse` 可回傳 Promise：大檔分段解析，每段讓出主執行緒（辦公日曆 `parseCalendarCsvChunked` 每 500 行一段；實際一年約 366 行、不到一段）

**排程**
- 開生活資訊畫面、回到前景、下拉更新（`refreshLife`）：各地點天氣（同一鄉鎮區只查一次）、常用路線當日時刻、油價（依時程）、有授權碼時的特報
- **各來源各自完成（#87）**：`refreshLife` 不再等全部完成才結束；`onStart` 列出這輪所有工作（`weather:<區>`、`air:<區>`、`rail:<路線 id>`、`oil`、`cwa`、`invoice`、`calendar`、`suspension`），每個完成就 `onResult`（成功、失敗原因含 `timeout`）；單一來源卡住或丟例外不影響其他來源
- **自動更新排程（#87，`createLifeAutoRefresh`，App 一份 `lifeAuto`）**：App 啟動與首次設定期間不跑；首頁（任一模組畫面，不含 onboarding）畫好且互動結束後（下一畫格＋`requestIdleCallback`，RN 0.88 已移除 InteractionManager）才 `markLifeReady`，補跑一次先前畫面要求的更新；只在生活資訊模組開啟時跑；距離上次自動更新不到 30 秒不再觸發（回前景去抖動，多個分頁同時開也只跑一次）；同時只跑一輪。手動下拉不經過排程（每個資料仍 ≥ 60 秒）
- 家庭計劃月曆的辦公日曆補抓也等 `whenLifeReady()`
- 公車到站（`pollBuses`）：只在車班頁聚焦且 App 在前景時每 30 秒；離開畫面或進背景立即停止；沒有 BYOK 不查
- 油價（`oilFetchDue`）：油價週從週日 12:30 開始；週日 12:30 前不抓；12:30 後第一次開 App 抓一次，拿到就整週不再抓；週日沒抓到（沒開 App、失敗）才在週一（或之後第一次開 App）補抓一次，每週最多 2 次；成功結果累積成近 8 週走勢（不另外抓歷史）
- 桌面小工具與推播只讀快取，不自己發請求

**畫面**
- 今天：目前天氣、逐 3 小時、「和你家有關」提醒卡、油價卡（本週／下週牌價、和前一週差多少，常用油品標示）、未來一週降雨
- **先顯示快取（#87）**：畫面一打開就顯示快取（含過期資料與更新時間），背景再更新；每個來源完成就重讀快取更新那張卡片。沒有快取時：天氣、油價、發票對獎卡顯示「更新中…」骨架，常用車班每列顯示「更新中…」；失敗（含逾時）顯示「暫時連不上・重試」（點了手動更新）。停班停課、回收警示沒內容時本來就不佔位置，不顯示骨架
- 今天頁自訂（決策 2026-11-24，`@home/shared` life/layout）：右上「自訂」或設定頁「今天頁顯示」
  - 卡片：停班停課、目前天氣（附屬：逐 3 小時、空氣品質）、和你家有關、常用車班（每條路線下一班，預設關）、發票對獎、回收警示、油價、未來一週；可開關、上移下移，附屬卡片只能開關、跟著天氣卡排序、天氣關掉時一起隱藏
  - 「和你家有關」可關掉提醒分組：降雨撞行程、大雨強風、曬棉被、潮濕除濕、冷氣暖氣保養（低溫＋高溫）、空品與口罩、油價調漲、連假
  - 存在 `life.settings` 的 `cards`（順序與開關）、`hiddenTips`；`lifeCards` 補上新版才有的卡片（插在預設位置）、丟掉不認得的；「恢復預設」清掉兩者
  - 只影響畫面：推播與資料查詢照常（依資料來源設定）；沒內容的卡片不佔位置；全部關掉時顯示空狀態與「自訂今天頁」
- 車班：常用台鐵／高鐵路線「依時刻表的下一班」、常用公車站牌（有 BYOK 才顯示即時到站）、今天／明天有時間的行程選路線算建議出門時間（最晚能到的班次往前 20 分鐘），可「設出門提醒」（行程提醒改為開始前 N 分鐘）
- 油價（`/life/oil`）：選油品看牌價、漲跌、近 8 週走勢、家裡車輛的油品
- 設定：天氣地點（左滑編輯／刪除，至少一個）、常用路線與站牌、常用油品、推播、選用金鑰與「測試連線並儲存」、今天已用請求、資料來源與授權

**連動（`@home/shared` life/rules，一律按按鈕確認才透過 mutations 寫入，提示列可復原）**
- 行程、預約採購、車輛預約當天降雨 ≥ 60% → 「改到某天」（建議之後第一個 < 60% 的日子，可改選）：`mutations.reschedulePlan`（不重複的整筆平移；重複項只改這一次＝略過這次＋另建一筆）、`mutations.rescheduleBooking`（沿用重疊檢查、備註不動）
- 晴天（降雨 ≤ 20%、白天濕度 ≤ 65%）→ 曬棉被加待辦；白天濕度 ≥ 80% 連續 3 天 → 開除濕機、除濕盒不足加採購清單
- 大雨／強風（或特報）→ 防災物品（飲用水、乾糧、電池、手電筒、行動電源；名稱關鍵字比對，1 個字只比結尾）不足的加進採購清單（已在清單上的略過）
- 寒流 ≤ 10°C／高溫 ≥ 35°C → 看保養（到期總覽）
- 油價：下週漲價且還沒生效 → 「週日晚上前加油」；車輛加油紀錄可按「依當週牌價估算 $X」帶入金額（儲存前可改）
- 推播：由快取的早上預報計算（今天有安排且降雨 ≥ 60%、今天／明天大雨強風），排在個人摘要時間、避開勿擾，同一天同一種只送一次；沿用 #44 的本機推播排程

**目前位置（#92）**：`life.gps`（只在這台裝置的一般快取，不同步、不寫變更紀錄、不進回報日誌）
- 狀態 `{ enabled, asked, fix?: {lat, lon, at}, anchor?, district?, failedAt?, failure? }`；座標存到小數 3 位（約 100 公尺）
- 首次開啟生活資訊詢問一次（說明用途），同意才要求前景位置權限；拒絕維持手動地點
- `expo-location` 只在前景、`Accuracy.Low`；Android 只有 `ACCESS_COARSE_LOCATION`（app.json `blockedPermissions` 擋掉 `ACCESS_FINE_LOCATION`、`ACCESS_BACKGROUND_LOCATION`、`FOREGROUND_SERVICE_LOCATION`）
- 在手機上判斷位置所在的鄉鎮區（`nearestDistrict`：全台 368 鄉鎮區，先用內建簡化界線 `townBounds.ts` 判斷落在哪個區界內，海上或縫隙才用最近的代表點；資料由 `scripts/gen-districts.mjs` 產生，來源內政部國土測繪中心鄉鎮市區界線）；帶寵物出門「記下這裡」同一套；天氣與空品請求用**該鄉鎮區中心點**，不送裝置座標；顯示「目前位置・臺北市大安區」
- `loadLifeSettings` 把目前位置放在地點第一個（`id: 'gps'`，今天頁顯示）；`saveLifeSettings` 存回前拿掉；可與手動地點並存
- 開啟生活資訊或回前景時，距上次成功定位超過 30 分鐘才重新定位（失敗後 5 分鐘內不重試）；移動超過 3 公里才換鄉鎮區（換了才重查天氣）；定位失敗、沒有權限或逾時（5 秒）沿用上次位置並標示
- 設定頁「目前位置」關閉：刪除座標與鄉鎮區，連同該鄉鎮區（手動地點沒用到的）天氣與空品快取
- 規則在 `@home/shared` `life/gps.ts`（純函式），App 端 `app/src/data/gps.ts`

**隱私**：地點只到鄉鎮區（目前位置也只送鄉鎮區中心點）；站牌與路線只送代碼；模組停用時不發任何查詢（辦公日曆除外：公開資料、不帶任何家庭資訊，家庭計劃月曆需要，#83）；查詢結果只快取在裝置

**尚未做**：誤點通知（需 TDX 即時資料與 BYOK）、桌面小工具「家附近的公車／下週油價」

### 生活資訊擴充（#49）
原則同上：免費、免申請、手機直連；全部走 `lifeFetcher`；比對只在手機上做（發票號碼、物品清單不上傳）。

| 資料 | 來源（`LIFE_SOURCES`） | 時程與預算 |
|---|---|---|
| 發票中獎號碼 | 財政部 `invoice.etax.nat.gov.tw/invoice.xml`（RSS） | 單數月 25 日 13:30 後第一次開 App 抓一次，拿到就到下次開獎前不抓；沒抓到隔天補抓；每期 ≤ 2 次 |
| 辦公日曆 | 人事總處（data.gov.tw 14718：API v2 詮釋資料找當年度 CSV） | 一年一次（詮釋資料＋CSV）；11 月起補抓明年；每年度 ≤ 2 次、間隔 7 天；不論模組是否開啟都抓（家庭計劃月曆，#83） |
| 食品回收警訊 | 食藥署 `data.fda.gov.tw/data/opendata/export/62/json`（**暫停**：實測回傳 12 MB 以上的 ZIP，不是 JSON） | 不抓 |
| 空氣品質 | Open-Meteo Air Quality（CAMS 模型推估，`us_aqi`、`pm2_5`） | 與天氣同一次排程（每地點每小時 ≤ 1） |
| 停班停課 | 人事總處 `www.dgpa.gov.tw/typh/daily/nds.html`（只有網頁） | 只在開 App 時：有公告每 30 分鐘、沒公告每 6 小時 ≤ 1 次；不背景輪詢 |
| 停水停電 | 台水、北水處、台電 | **尚未支援**：查不到可確認免申請的結構化端點（設定頁標示） |

**發票對獎（`@home/shared` lottery）**
- 規則：特別獎、特獎、頭獎 8 碼全中；二～六獎依頭獎末 7～3 碼；增開六獎末 3 碼；發票號碼取最後 8 碼數字
- 期別 `periodOf`（民國年＋起始月，例 11507）；開獎日 `drawDateOf`（期末下個月 25 日，11–12 月在隔年 1 月）；領獎 `claimWindow`（開獎次月 6 日起至第 4 個月 5 日）
- 對獎範圍 `localInvoices`：手機上已存的發票（掃發票、採購紀錄）；全家共用的都對，個人帳的只在本人裝置對
- 畫面：今天頁「這期你家有 N 張中獎／N 張都沒中」→ `/life/invoice`（期別切換、對了幾張、中獎金額、中獎發票點進採購紀錄、中獎號碼）；採購紀錄詳情標示「中獎・六獎 NT$ 200」
- 「標記已領獎・記一筆收入」：確認後共用發票的獎金記家計簿「其他收入」（個人帳的只標記、不記到共用帳）；已領獎狀態只存在裝置（`life.invoiceClaimed`），可復原
- 推播：中獎每期一次；領獎期限前 14 天一次；沒中不推

**停班停課（`@home/shared` suspension）**
- 不設地點、不依地點過濾：逐列讀表格（第一格縣市，其餘原文），狀態 停班停課／部分區域（列出鄉鎮區或「其餘照常」）／停課／停班／照常；有停班或停課的排前面，同狀態北到南；未列出的縣市另列
- 今天頁頂部橫幅（縣市數、公告時間）→ `/life/suspension` 全部縣市與原文、原公告連結
- 「需要的話」（使用者自行判斷，按了才寫入）：防災物品不足加採購清單；今天與明天的預約採購、家庭計劃、車輛預約逐筆改期；「防颱檢查」待辦（陽台盆栽、排水孔、車輛移到高處）
- 推播：有影響縣市的新公告推一次；同一次公告內容沒變不再推（內容雜湊）

**辦公日曆**：`longHolidays`（連續 3 天以上放假，含週末）、`makeupWorkdays`；今天頁 14 天內的連假提示（期間有幾個安排；連假前採購、檢查存量 → 採購清單）

**食品回收**：`matchRecalls` 條碼（8–14 碼）出現在公告、或物品名稱（正規化後 3 字以上，避免「米」配到米果）出現在標題；今天頁「你家的『X』可能在回收名單」→ 原公告、「丟棄全部」（確認後寫入、可復原）、「不是這個」（記在裝置 `life.recallIgnored`）；不自動改庫存

**空氣品質**：今天頁顯示 AQI 與等級（標示推估）；白天最高 AQI > 100 → 不建議曬衣、清淨機濾網（看保養），當天也不建議曬棉被；連續 3 天 → 口罩存量不足加採購清單

**之後再評估**：垃圾車路線、NCDR 民生示警、颱風路徑、地震（需申請或授權碼）、保養排程避開假日

---

### 生活資訊分類、紫外線與日出日落、節氣（#64-A）
**分類**（`@home/shared` life/categories：`LIFE_CATEGORIES`、`lifeCategories`、`toggleCategory`、`moveCategory`、`lifeSections`）
- 分類：天氣、節氣、油價、發票、停班停課（預設開）；空品、車班（預設關）。使用者在「自訂」開關與排序，存 `life.settings.categories`（只存在裝置）
- 頁首分類列＝今天＋開啟且有頁面的分類＋設定＋「自訂」；車班不放在分類列（從今天頁車班卡「全部」進入）；分類頁沒開時（例如直接開網址）仍顯示分類列，不選取
- **關閉不請求**：`refreshLife` 跳過關閉分類的工作（天氣含氣象署特報、空品、車班與公車、油價、發票）；辦公日曆與停班停課一律照常（安全資訊與家庭計劃用）
- **需金鑰鎖定**：車班需要 TDX 金鑰或訂閱（`tdxReady`）；沒有時鎖住、不能開，提示到「資料來源」填寫；舊版已設定常用車班者預設開
- 今天頁卡片（`layout.ts`）照舊，但卡片所屬分類關閉時不顯示（停班停課例外，`cardAllowed`）

**紫外線與日出日落**（Open-Meteo daily 加 `sunrise`、`sunset`，同一次天氣請求）
- 今天頁天氣區顯示「日出 HH:mm・日落 HH:mm・防曬 HH–HH」（`sunscreenWindow`：逐時 UV ≥ 3 的時段）
- 提醒（`rules.ts`，可在「要看的提醒」關閉）：UV ≥ 8 且庫存沒有防曬用品 → 建議加採購；降雨 < 60% 且日落前 30 分鐘以前 → 建議加「收衣服」待辦（日落時間、準時提醒）

**節氣與農民曆**（`@home/shared` life/almanac，全部手機計算、不連網）
- 二十四節氣：太陽視黃經（Meeus 簡化公式）以台北時間定日；`solarTermsOf(year)`
- 干支：年（以農曆年，含生肖）、日（1949-10-01 甲子）；建除十二神 `dayOfficer` 與宜忌簡表（`yiJi` 可關閉，標示「僅供參考」）
- 節日：春節、元宵、端午、七夕、中元、中秋、重陽、臘八、尾牙、除夕（沿用 lunar.ts）、清明、冬至；`upcomingFestivals`
- 節日採購提醒：7 天內有節日，且去年同一節日前 7 天到後 1 天有入庫紀錄 → 列出去年買過的品項建議加採購
- 畫面：今天頁節氣卡（農曆、干支、目前／下個節氣、節日倒數、宜忌）→ `/life/almanac`（今日、宜忌、接下來的節日、當年二十四節氣）

## 10. 親友圈（#95，家庭之間共享物品）

擁有者決定「加入時交換」：沒有中央管道，各家把標記的物品發布到自己的同步管道（docs/sync-design.md §4.5）。

**CircleListing**（自家紀錄，id＝ItemId）：ItemId、Mode（lend／give／want／groupbuy；本次只開放 lend）、Circles（圈 id 清單）、Note?（≤100 字）——把自家物品標記到親友圈；停止分享＝軟刪除（可復原）；借出中不能停止
**CircleLoan**（自家紀錄，id＝申請 id，物主端）：Circle、ItemId、Borrower（申請家庭 id）、BorrowerNick、Status（requested／approved／declined／lent／returned／cancelled）、DueDate?、At、UpdatedAt——借用狀態以物主端為準；物品頁顯示「借給 李家・預計 12/05 歸還」
- 狀態機（`@home/shared` `nextLoanStatus`）：申請 → 同意／婉拒／直接借出；同意 → 借出／婉拒／取消；借出 → 歸還。同一物品同時只能借給一家
- 申請者端的申請（CircleRequest：Id、To、Item、Status requested／cancelled、DueDate?、Message?）只存在申請者那台的加密區並寫在**自己的發布內容**；物主讀到後在自家紀錄寫 CircleLoan，回覆隨物主的發布內容回到申請者
- 發布內容（CircleFeed，圈金鑰加密）：家庭暱稱、標記物品（Id、名稱、Mode、狀態、備註、借出中的借用家庭與歸還日）、我的申請、物主端回覆、轉發的成員名單、已退出旗標、新的唯讀存取方式；**不含位置、價格、購買資訊、家計簿、未標記物品**
- 裝置上：加密區 `circles`（圈 id、名稱、我家暱稱、圈金鑰環、圈 X25519 金鑰、自家唯讀權杖或雲端硬碟檔案 id、其他家庭的管道與唯讀權杖、封鎖、待用邀請、我的申請、發起的換圈金鑰）；一般快取 `circle.cache`（各家最新的發布內容，可清除）。對方家庭的資料**不寫入自家變更紀錄**
- 加入（雙向交換）：邀請碼 `homeinv1:` 類型 `circle`（15 分鐘、一次性 nonce）→ 加入者的回覆碼（圈金鑰加密）→ 邀請者收下，之後經自己的發布內容轉發給其他家庭
- 退出：發布「已退出」後刪除發布內容並撤銷唯讀權杖；建圈家庭讀到後換圈金鑰。移出：任一成員可移出（換圈金鑰、自家唯讀權杖寬限 7 天）
- 封鎖：只在這台隱藏該家庭（仍在圈內）
- 模組歸屬（#112）：親友圈畫面 `/circles` 屬於**倉管**模組——倉管上鎖時要驗證、倉管停用時不能進；借用通知類別 Loan 也歸倉管（上鎖時通知中心與推播遮蔽）
- 敏感畫面（#112）：邀請碼（含圈金鑰）與回覆碼（含唯讀權杖）顯示時開 FLAG_SECURE，App 鎖「只在敏感畫面」時先解鎖（`useSensitiveScreen`／`SensitiveGate`）
- 借用提醒（#112，`@home/shared` `loanCandidates`、App `circles.ts` `loanSources`）：通知類別 **Loan「親友借用」**（預設全家、推播、提前 1 天，可在通知設定改）
  - 借出（物主端 circleLoan「借出中」）：「李家借的「電鑽」明天到期／已逾期 2 天」
  - 借入（這台的申請＋物主回覆「借出中」，歸還日以物主回覆為準）：「向陳家借的「帳篷」今天要還」
  - 借用申請（別家發布、物主還沒回覆）：「張家想借「梯子」」，一收到就列在待處理
  - 沒有歸還日不提醒；key 帶歸還日（改日期是新的一則）；歸還或回覆後消失；點開到該親友圈
  - 倉管首頁（今天頁）「親友借用」區塊列出同樣內容；物品／設備頁上方顯示「借給 王家・12/5 到期」（逾期改警示色，`lentLabel`）
- 已決定不做（擁有者 2026-12-13）：可送、徵求、合購；後續仍可考慮：照片、同家其他裝置共用圈（沿用 #93 逐裝置封裝轉交圈金鑰）

## 11. 家庭通訊錄（#106）

**Contact**（`@home/shared` contacts、App `data/contacts.ts`）：Name、Category（family 家人／relative 親戚／medical 醫療／school 學校／repair 維修／property 物業／emergency 緊急／other 其他）、Phones[]（Label?、Number）、Line?、WhatsApp?、Telegram?、Messenger?、Email?、Address?、Note?、Emergency?、Links[]（Type＝item／vehicle／plan、Id）、OwnerUserId?、Sealed?、MemberId?、Shared?
- 一般聯絡人：明文欄位，經 mutations（`saveContact`／`deleteContact`／`restoreContact`）寫進變更紀錄、同步給家人；刪除為軟刪除＋Toast 復原
- **私人**：OwnerUserId＝本人，整包內容用個人帳金鑰加密成 Sealed（同個人帳、`sealPrivate`）；變更紀錄只有 OwnerUserId 與 Sealed；家人裝置解不開、不顯示、搜尋不到；只有本人能改、刪。一般改成私人時明文欄位一律清成 null（之前已同步的明文無法收回）
- **家庭成員卡**（id＝`member:<成員>`）：每位成員自動出現（名稱用成員名稱、分類家人）；聯絡方式由本人填寫（`saveMemberContact`，別人不能改，成員卡不能刪）；**預設不分享**＝存成本人的 Sealed；本人打開「分享給家人」才以明文同步（Shared＝true）；關閉分享時明文清成 null。只採用本人建立的成員卡
- 驗證在 mutations 內（`validateContact`）：電話看得懂（台灣手機、市話含區碼與分機、+／00／886 國際碼、110／119 等短碼）、LINE ID 4–20 字或 @官方帳號或 line.me／lin.ee 網址、WhatsApp 手機號碼或 wa.me、Telegram 5–32 字、Messenger 使用者名稱或 m.me、Email；緊急聯絡人要有電話；電話最多 5 支
- 動作（不需要電話、簡訊、通訊錄權限）：撥號 `tel:+886…`（只開撥號畫面，分機用逗號）、簡訊 `sms:`（一般簡訊，可帶內容；市話不顯示；**不做 RCS**，擁有者決定）、LINE `https://line.me/ti/p/~ID`（官方帳號 `R/ti/p/%40…`）、WhatsApp `https://wa.me/<數字>`、Telegram `https://t.me/<名稱>`、Messenger `https://m.me/<名稱>`、Email `mailto:`；通訊軟體用 https 連結，沒安裝時開網頁版；只列有填且格式正確的
- 匯入：從手機聯絡人「挑一位」——Expo 的系統挑選器（expo-contacts）在 Android 需要 READ_CONTACTS 且外掛會加入讀寫通訊錄權限，所以不用；改為手動輸入＋貼上 vCard（手機聯絡人 App 分享→複製文字，`parseVCard` 支援 2.1／3.0／4.0、折行、多張時帶入第一位）。匯出：`toVCard` 分享或複製
- 連結：聯絡人記錄連到的設備、車輛、行程（Links）；設備頁、車輛頁、行程編輯面板顯示「聯絡人」區塊與動作列
- 緊急聯絡人：生活資訊今天頁頂端一鍵撥號（最多 4 位）
- 上鎖（#94）：通訊錄是**獨立的上鎖範圍**（LockKey `contacts`，不屬於任何模組、模組停用時照樣可用）；上鎖未解鎖時通訊錄畫面被解鎖面板蓋住、統一入口不搜聯絡人、今天頁不顯示緊急撥號、設備／車輛頁不顯示聯絡人、助手「打給…」先要求解鎖
- 入口：家庭與設定「通訊錄」、`/contacts`（`?open=<id>` 展開某位）、連結指令 `lairen://open/contacts`、統一入口搜尋、助手「開通訊錄」
- 助手 `contact_action`：比對名字（完全＞開頭＞包含＞去掉師傅／醫師等稱謂），回覆動作圖示列並強調指定管道（打給→撥號、傳 LINE→LINE、傳簡訊→簡訊）；沒有該管道時說明並列出其他方式；找不到時引導新增；家人沒分享電話或 LINE 時改連家庭訊息私訊（`/messages?thread=dm:…`）
- 不送線上模型（§8）；回報日誌遮蔽電話（含沒有分隔的市話、+886 市話、886 開頭）、tel:／sms: 連結、LINE／WhatsApp／Telegram／Messenger 連結與 Email（`redact`，Apps Script 同步）

## 11.1 家庭訊息（issue 104-A）
**Message**（`message`）：Thread（`family` 全家／`dm:<a>:<b>` 私訊，成員 id 排序）、From、FromDevice、FromPub?（私訊）、Text?（全家，最多 500 字）、Link?（Kind＝item／plan、Id、Label）、Seals?（私訊：裝置 id → { Pub, Sealed }）、SentAt（毫秒）
**MessageRead**（`messageRead`，id＝`<對話>:<成員>`）：Thread、Member、ReadAt
- `mutations.sendMessage`：只能用自己的身分、只能傳到看得到的對話；文字或連結至少一項；私訊一定要有封裝（`session.sealDirect`），紀錄不寫明文。對方沒有任何有公鑰的裝置時擋下（「請對方更新 App」）
- `retractMessage`：只能收回自己的，軟刪除＋Toast 復原；`markThreadRead`：打開對話記到最新一則別人傳的時間，只往後推
- 對話清單（`threadList`）：全家固定第一，其他家人都列（沒聊過也可以開始），依最後訊息排序；私訊只有雙方看得到。對方已被移出時（`dmPeerGone`）舊私訊留著、名字加註「（已移出）」（`memberNames`），輸入列換成「對方已不在這個家庭，只能看過去的訊息」，`sealDirect` 也擋下
- 已讀：自己最後一則顯示「已讀 N」（全家）或「已讀」（私訊）
- 推播（`messagePushes`）：別人傳、未讀、2 天內、沒送過；勿擾時段後才送；私訊不顯示內容；通知設定「家庭訊息」可分別關閉全家對話與私訊推播（`MessagePushPrefs`，裝置 `message.prefs`，不同步，沒設定＝開）
- 入口：首頁頁首訊息圖示（未讀數）→ `/messages`
- 上鎖（LockKey `messages`，與通訊錄一樣不屬於模組）：還沒解鎖時整個畫面被解鎖面板蓋住、助手「開訊息」先要求解鎖；推播（`msg:` 開頭，`coreLockOfPushKey`）改通用文字並開通知中心；首頁圖示只顯示圓點

## 12. 電子寵物（#147，選用模組 `pet`）

**Pet**（`@home/shared` pet／petArt／petVitals、App `data/pet.ts`）：Id＝成員 id（每人一隻）、Name（1–12 字）、Parts{Habit、Body、Fur、Ears、Extra、Eyes、Mouth、Tail、Pattern、Acc、Color}、Scene{Time、Season、Weather、Far、Ground、Props[]}、AdoptedAt?（領養時間）、ExpSince?（重新領養時，經驗值從這天起算）
- **只存外型與領養時間**：等級、經驗值、生理狀態都不存，一律由資料推算（不會有同步衝突、刪掉家事紀錄就自動收回經驗值）
- 寫入：`savePet`（只能改自己的；選項必須存在且已解鎖；只寫有變的欄位；Toast 復原 `undoPet`）；成員移除時寵物軟刪除
- **領養後鎖定**（`checkPetLock`）：種類、名字、天生外型（毛色、花紋、耳朵、體型、毛髮、眼睛、嘴巴、尾巴）不能改，只能換配件（Acc）、特徵（Extra）與背景
- **PetCare**（照顧紀錄，只新增）：Id、PetId、Kind（feed／bath／sleep／ball／pat／tickle／five）、Food?、At、Fam?{full、mood、clean}（照顧當下的全家狀態快照）；`carePet`（任何家人都能照顧任何一隻；過世的不能；餵食要選食物；每隻每天最多 80 筆）；不跳提示列
- **生理需求**（`petVitals`，由 AdoptedAt＋PetCare＋時間推算，所有裝置一致）：飢餓、清潔、精力、心情 0–100，領養時各 80、健康 100
  - 舊規則（2026-12-24 台北 0 點 `PET_RHYTHM_FROM` 之前）：白天每小時飢餓 −3、清潔 −1.5、精力 −2.5、心情 −2；晚上 22–7 點（台北）自己睡：飢餓 −1.5、清潔 −0.5、精力 +5
  - **生活節奏（`petRhythm`，之後生效；由 id 雜湊固定、不存）**：每隻一天吃 meals 餐（1.9–2.7，貪吃 2.5–2.8）、洗 baths 次澡（0.6–1.3，好動 1.1–1.5）、沒人理 lonelyH 個醒著的小時就無聊（4–7，黏人 3–4.5、獨立 7–9）
    - 飢餓白天每小時 −meals×35÷19.5、晚上減半；清潔白天 −baths×50÷18、晚上 1/3；精力不變
    - 心情改成「多久沒人理」：任何一筆照顧都重新計時，白天醒著才累積（晚上睡覺不算），未滿 lonelyH 每小時 −0.5，滿了直接降到門檻以下（＜30 無聊）再每小時 −2
    - 依「一提醒就照顧」模擬：每天 2–3 餐、洗澡 0.6–1.3 次、無聊 2–3 次；改版前的照顧照舊規則推算，現有寵物不會突然變差
  - 全家狀態並存：快照的乾淨＜50 時清潔掉 1.5 倍、心情＜50 時心情掉 1.5 倍、飽足＜50 時餵食效果減半
  - 健康：每小時每項需求＜20 扣 2；四項都 ≥50 時 +1；＜40 算生病（由表情與行為呈現）
  - 照顧效果（good 有效／weak 效果小／none 沒效果／overdo 過量反效果）：餵食 飢餓≥90 過量（健康 −5、心情 −10）、≥75 效果小（+10）、其餘 +30（最愛 +40、心情 +5）；洗澡 清潔≥70 或 6 小時內洗過＝過量（心情 −10、健康 −2）、其餘清潔 +50 心情 −5；睡覺 精力≥70 沒效果、其餘 +40；玩球 精力＜15 沒效果、1 小時內第 4 次起過量（精力 −15、心情 −5）、其餘心情 +25 精力 −10 飢餓 −5；摸頭／搔癢／擊掌 10 分鐘內第 4 次起效果小（+2）、第 7 次起過量（心情 −8）、其餘 +6
  - 健康歸零＝**病倒**：需求停止變化，只有餵食、洗澡、睡覺有用（每次健康 +15，回到 30 就救回）；**24 小時**沒救回＝**過世**（不再變化、不能照顧）。完全沒人照顧約 2.5 天病倒
  - 舊寵物（沒有 AdoptedAt）在第一筆照顧前不會變化，從第一筆照顧開始算
- **PetMemorial**（紀念冊）：Id、MemberId、Name、Parts、AdoptedAt、DiedAt、Level、Days（陪伴天數，領養當天算第 1 天）；過世後 `savePet` 重新領養時寫入（可選新種類；寵物 AdoptedAt、ExpSince 改為現在，等級從頭）；復原時一起刪除
- 模組 `pet` 預設關閉、只有 Admin 能開關；`/pet` 屬於 pet 模組（停用時擋、可上鎖）；今天頁有寵物卡
- **狀態（全家共同，大家都看得到）**：
  - 飽足＝clamp(100 − 60×低存量比例 − 8×過期批次)（低存量比例＝有設安全存量的消耗品中低於安全存量的比例）
  - 心情＝本週（週一起）到今天為止的行程與待辦完成率；沒有項目時 70
  - 乾淨＝clamp(100 − 15×逾期待辦 − 5×3 天內到期的待辦)
  - 倉管或家庭計劃停用、或已上鎖還沒解鎖時，那一項不算（以中性值 70 參與分級）
  - 用途：照顧時的快照（見 PetCare）；寵物還沒開始算生理需求時的外觀
- **主要表情**（`petFace`／`petFaceOf`，一次只顯示一個，不疊加）：病倒（含過世）> 生病 > 餓（飢餓＜30）> 髒（清潔＜30）> 想睡（精力＜30）> 無聊（心情＜30）；都沒有時四項 ≥60 開心、其餘普通
  - 沒有生理需求時（還沒開始算）依全家狀態：飽足＜30 餓 > 乾淨＜30 髒 > 心情＜30 無聊；平均 ≥67 開心
  - 頭上的心情小圖示：開心愛心、無聊球、想睡 Zz、髒臭臭線、餓飯糰、生病溫度計、病倒紅色驚嘆號；普通沒有。今天頁卡片與家人的寵物縮圖也依各自的生理需求顯示（晚上睡著時卡片顯示 Zz）；自訂外觀的預覽不顯示
  - 狀態的對應動作（`PET_FACE_MOTIONS`，待機時穿插、表情一變先做一次；台詞只描述樣子）：開心 蹦蹦跳／哼歌；餓 舔嘴巴盯飯碗／肚子咕嚕；髒 抓癢／抖灰塵；想睡 打瞌睡點頭驚醒／打哈欠；無聊 嘆氣／用腳撥地板；生病 發抖／打噴嚏；普通沒有額外動作；病倒躺著不動
  - 互動：摸頭、搔癢、擊掌、餵食正面坐著做（摸頭＝手在頭頂來回撫，瞇眼、往手的方向靠、耳朵往兩邊貼；搔癢＝手戳肚子，笑得扭來扭去、歪向一邊、腳亂踢，鳥原地拍翅膀跳一跳；擊掌＝坐高、舉起前腳或翅膀；餵食＝食物拖到嘴前咬三口，搆不到時走過去再坐下）；洗澡、玩球用側面圖：洗澡＝站著刷背、甩水；玩球＝看手上的球、側面跑去追、撲上去，狗叼回來、貓趴著撥球、其他趴著抱球；玩完球留在地上等撿起來再丟（#174，20 秒沒碰結束，一次玩球只記一次照顧），點場景上的球擺設也能開始玩
  - 姿勢：坐姿（正面）做其他動作；移動用側面圖；**躺姿**用側面圖趴下（肚子貼地、前腳前伸、後腳收起、頭靠前腳、尾巴放地上；鹿前腳折起、頭抬著；鳥伏著不露腳），用於睡覺、病倒（轉圈圈眼）、打瞌睡、嘆氣、發抖；抓癢（後腳往前抬抓）、撥地板（低頭前腳撥地）用側面站姿
  - 動作手感：跳躍類（跳一下、蹦跳、轉圈、慶祝、彈跳、空中扭身跳、撲球）先蹲低、起跳拉長、落地壓扁回彈（`jumpS`）；坐姿↔側面有過渡動作：坐→走先蹲低 0.14 秒再換側面、從半蹲站起 0.2 秒；走→坐側面後腳坐下往後仰 0.2 秒（趴著的先撐起 0.3 秒）再換正面、坐好微微回彈；換圖只交疊 0.06 秒（側面依習性縮放 `SIDE_K`，站著的高度和正面坐著相近；側面也是大頭比例：頭放大 1.4 倍（鳥 1.25、穿山甲 1.3、鹿 1.15），線寬維持一致；整隻再依習性放大 1.18–1.86 倍，讓畫面面積和正面坐姿相近，切換時不會忽大忽小）；側面轉身 0.22 秒翻過來；**坐↔走改播四格轉身**（取代蹲低／坐下過渡，只用在坐姿和側面走路之間，洗澡、玩球、躺姿維持原過渡）：第 1 格坐著轉頭、第 2 格側面身體＋正面頭只轉 0.7、第 3 格側面身體＋轉角頭 1.15、第 4 格側面身體＋側面頭 ×1.03，每格 0.125 秒（`PET_TURN_FRAMES`、`PET_TURN_SEC`），邊轉邊走、走→坐倒著播；轉角頭以近側眼睛對齊側面眼睛（`meta.ex/ey`），高度用量測表 `PET_TURN_HEAD`，寬度依 `petTurnHeadScale`（第 4 格頭寬 52%、縮放 140%，且不小於側臉寬 95%、第 3 格不窄於第 4 格）；穿山甲轉角頭改用變窄的側面頭；鳥類轉角頭不畫耳朵；量測方式：各習性預設部件，用瀏覽器截圖算像素面積，y 縮放＝√(側面頭面積／轉角頭面積)×1.2，fw3／fw4／sw 為第 3、4 格轉角頭與側面頭寬，頭的畫法改了要重量；睡覺、病倒 0.5 秒慢慢趴下；減少動態時不做過渡
  - 側面圖細節（和坐姿同一套品種對照）：白襪（賓士、三花、米克斯貓、布偶、柴犬）、重點色腳／尾／面罩（暹羅、布偶、喜馬拉雅兔）、哈士奇背鞍與白面、柴犬白頰、大麥町白底斑點、土狗黑嘴、貴賓捲毛、黃金獵犬前腳飾毛；貓熊白身黑腳與肩帶、小熊貓環紋長尾、北極熊白身；獵豹淚痕、老虎額紋與腿紋、山貓耳簇、石虎耳背白斑、獅子鬃毛、雲豹雲紋、花豹斑；荷蘭兔腰帶、三線鼠背線、猴臉顏色；玄鳳冠羽與腮紅、鳳頭鸚鵡冠羽、文鳥白頰、虎皮鸚鵡頭紋、鴞臉盤、領角鴞耳羽、白頭海鵰白頭；共通：品種虹膜色、雙亮點、鼻頭反光、肚子陰影、肩臀毛流、小腿亮面
  - 側面圖陰影（光從前上方）：身體、頭、大腿後下緣的月牙暗面（區塊扣掉往前上方平移的自己）、小腿後側暗線、頭在身上的接觸陰影、額頭亮面；地面影子在側面時依身體長度拉長、往頭的方向偏；鵲鳥頭部（藍鵲／喜鵲黑頭、灰喜鵲黑頂、星鴉白點、松鴉鬍紋）、山羌臉紋、馴鹿頸下白毛、駝鹿垂肉
  - 台灣犬（狗＋條紋）側面：身形精瘦、腿較長、立耳（拉高）、楔形頭與同色吻部、鐮刀尾、虎斑紋（不等寬的筆觸：中段粗、兩端收尖，約七成在中段斷一個小缺口，每條方向隨機偏斜 ±25°，約一成五特別粗；身體、四肢、頭與吻部）
  - 筆觸紋路（共用 `brush`：中段粗、兩端收尖）：虎斑貓 7 道、老虎 10 道從背脊往下的條紋（老虎偶爾分叉，虎斑貓加背線），腿上橫紋、頭上額紋與放射狀頰紋（角度、長短各異，避免平行成「王」字）；虎斑貓捲尾加環紋；花豹梅花斑＝深色底＋三段斷開的弧
  - 老虎（貓科＋條紋）側面：身體厚實、頭較大、腿粗，小圓耳（深色、白斑），黑色條紋 13 道（依身體中心向外分散：從輪廓往中心伸到接近肚子，由臀部繞過背脊到肩膀；形狀為寬度略有差異的線條——每道 0.85～1.15 倍、同一道只微微變細，兩端圓頭、微彎；其中 2 道中段分岔再合併，留一道細長空隙；腿上是繞腿的環紋——前緣粗、往後收尖、中段下垂，大腿 2～3 道、小腿 3 道越往下越細且最下一道只畫半截，小腿後側白色內側毛，後大腿有肌肉線；大腳掌前緣兩顆趾頭鼓起、偏白；近側大腿和身體連結處：臀部 4 道與肩部 4 道條紋畫在近側後／前大腿之上，延伸到大腿中線再下去一點（不越過大腿另一半），大腿上的部分裁在大腿形狀內、不超出大腿；大腿框線上半段不畫、往下漸漸出現（約大腿 85% 才完整），大腿環紋只畫在身體下方），白肚、白色臉頰與吻部、眼上白斑；臉上紋路沿以臉中心為圓心的三圈同心圓弧排列（斷成數段、內外錯開，看起來像圓環），尾巴黑環與黑尾尖，腿上淡橫紋，琥珀色眼睛＋黑眼線、粉棕色鼻子、吻部鬍鬚斑點、大腳掌；扁臉、嘴部厚實內縮：鼓起的白色鬍鬚墊、縮在鼻下的黑色唇線、露出犬齒尖（唇線與犬齒在嘴的群組，張嘴時隱藏）
  - 老虎正面（坐姿，與側面一致）：不論耳型都畫小圓耳（深色、耳背白斑）、不畫頭頂翹毛；琥珀色眼睛＋外眼角黑眼線；白肚、白吻、白頰、眼上白斑；身上條紋每側 5 道從輪廓往肚子中心伸（寬度略有差異、往內收細，長短交錯，停在白肚前）；額頭三圈以臉中心為圓心的同心弧（斷成數段，看起來像圓環）、臉頰兩道橫紋；手臂兩道環紋＋偏白腳掌；尾巴黑環與黑尾尖
  - 其他大型貓科（獵豹、花豹、美洲獅、獅子、雲豹）正面與側面一致：不論耳型都畫小圓耳（獵豹最小；有斑紋的種類正面耳上白斑），貓科都不畫頭頂翹毛、眼睛一律琥珀色＋外眼角眼線；側面獵豹白肚＋全身實心小黑點、花豹淺肚＋三排梅花斑、美洲獅與獅子淺色肚子；石虎、山貓維持尖耳
  - 熊正面與側面一致：正面不畫頭頂翹毛；側面胸口前緣補上台灣黑熊白色 V 字月牙、馬來熊黃色胸斑、眼鏡熊淺色胸紋與眼圈，泰迪熊肚子縫線布塊與背上縫線，小熊貓白耳、眉上白斑、眼下淚痕
  - 靈長類正面與側面一致：正面不畫頭頂翹毛；側面身上不畫通用斑點／條紋／鱗片（日本獼猴、狐猴改淺色肚子，紅毛猩猩改垂下的長毛線），紅毛猩猩加臉頰肉墊、長臂猿深色臉加白框、環尾狐猴加深色眼斑與琥珀眼；猿類（紅毛猩猩、黑猩猩、長臂猿）側面不畫尾巴；耳朵也與正面一致：日本獼猴、金絲猴、紅毛猩猩、長臂猿側面不畫耳朵（藏在毛裡），環尾狐猴頭頂小尖耳，黑猩猩大耳（臉色）、松鼠猴小白耳
  - 鹿正面與側面一致：側面鹿角只在「特徵＝鹿角」時畫，並依品種畫（梅花鹿四叉、白尾鹿主幹往前彎、山羌短角、馴鹿高大多叉＋眉叉、駝鹿掌狀、水鹿三叉），顏色同正面（馴鹿、駝鹿淺色）；正面不畫頭頂翹毛；側面山羌、駝鹿不畫通用條紋／鱗片，白尾鹿白眼圈、山羌小獠牙，馴鹿頸下白鬃毛加寬
  - 兔正面與側面一致：正面不畫頭頂翹毛；側面遠側耳在三分之一處彎過去往後垂（同正面一立一垂）；英國斑點兔、喜馬拉雅兔、米克斯白底（吻部白），斑點兔與米克斯深色耳；英國斑點兔背上一列斑點＋眼圈鼻斑、米克斯大色塊＋眼周色塊、荷蘭兔白色額帶（沿臉前緣到吻部、下巴，眼睛留在深色區）、野兔色白肚、雷克斯與獅子兔淺色肚子（不畫通用花紋）；獅子兔側面頸部鬃毛、耳朵較短；尾巴顏色同正面
  - 倉鼠正面與側面一致：正面不畫頭頂翹毛；側面熊貓鼠、米克斯白底（吻部白），熊貓鼠深色耳＋腰間黑帶＋眼斑、米克斯色塊＋眼周色塊；黃金鼠白肚、三線鼠淡色＋白肚＋背線、公婆鼠背部較深＋深色分界白肚＋粗背線、布丁鼠奶油色＋白肚、長毛鼠毛束（頭部色調同身體），四種有白色頰囊；不畫通用斑點／條紋／鱗片
  - 鳥正面與側面一致：正面不畫頭頂翹毛；側面嘴型與顏色依品種（文鳥粗圓錐紅嘴、金絲雀小尖嘴、鸚鵡類小鉤嘴；玄鳳、鳳頭鸚鵡灰嘴，和尚鸚鵡淺色），頭部配色：文鳥黑頭頂與喉＋紅眼圈、玄鳳黃臉、虎皮鸚鵡眼睛以上波浪橫紋、眼睛以下到喉黃色面罩＋喉部一排黑點（背上與翅膀波浪紋）、愛情鳥紅臉＋額＋白眼圈、和尚鸚鵡灰白臉＋胸前鱗紋、鳳頭鸚鵡淺色冠羽＋白眼圈、米克斯白斑；不畫通用斑點／鱗片
  - 猛禽正面與側面一致：正面不畫頭頂翹毛；側面頭部：大冠鷲深色頭＋黑白冠羽＋眼周黃色裸皮、鳳頭蒼鷹灰頭＋短冠羽＋白喉中線、遊隼深色頭罩＋鬍鬚紋、倉鴞白色心形臉、領角鴞與褐林鴞臉盤（褐林鴞白眉）、雪鴞白底頭上黑點；身體：大冠鷲深褐白點、鳳頭蒼鷹與遊隼白胸橫紋、褐林鴞淺肚橫紋、領角鴞斑點、倉鴞白肚、白頭海鵰深色身體；嘴色同正面；雪鴞翅膀與尾巴白色；貓頭鷹尾巴較短
  - 特徵「小角」：正面畫在兩耳之間的額頭上（頭之上的圖層，不被耳朵擋住），側面畫在耳朵前方的額頭（近側一支、遠側一支較深），兩面同為淺米色小尖角
  - 猛禽品種特徵（側面）：黃色腳與黑爪；貓頭鷹腳覆羽（雪鴞白色）；游隼、大冠鷲黃眼圈；大冠鷲眼前到嘴基的黃色裸皮；領角鴞臉下白色領環
  - 猛禽頭型依品種：白頭海鵰大而頂平、游隼小圓頭、大冠鷲寬頭、鳳頭蒼鷹小頭；雪鴞最圓最大、倉鴞寬而頂平、領角鴞較小偏方、褐林鴞大圓頭（正面與側面同一組比例，`RAPTOR_HEAD`）
  - 藍鵲對齊（側面）：嘴腳顏色（台灣藍鵲、紅嘴藍鵲、綠鵲紅色）、虹膜色、各品種翅膀顏色與羽端（喜鵲白肩、松鴉藍斑、樹鵲白斑）、尾色與長度、只有喜鵲有白腹、星鴉身上白點、頭部配色（紅嘴藍鵲白頭頂、灰喜鵲與松鴉白喉、綠鵲黑眼罩、樹鵲黑臉、松鴉頭頂縱紋）
  - 藍鵲細節：側面飛羽分層與覆羽線、胸前羽鱗、腳鱗、嘴脊與鼻孔、喜鵲尾羽藍綠光澤、頭頂翹羽（毛型「翹毛」時，正側面都畫）；正面翅膀羽線與胸前羽鱗
  - 松鴉：頭頂細褐縱紋、短淚滴形黑鬍鬚紋（不與嘴相連）、圓角藍色翼斑加細黑與淺藍橫紋（正側面一致）
  - 穿山甲對齊（側面）：鱗片色、大小與形狀依品種（印度大鱗、白腹三尖鱗、菲律賓淺邊、地穿山甲圓鱗），鱗片尖端朝下一排排疊；臉與腹露出臉色（馬來、白腹白色，黑腹深色）；只有中華穿山甲畫耳朵；中華、馬來鱗間有毛；大穿山甲體型較大；尾巴長短粗細依品種、黑腹尾巴上翹、尾上有鱗；尾根往身體裡收（上緣順著背線），鱗片剪裁在尾巴輪廓內，接合處沒有硬邊；側面身體為拱背高圓頂（與正面松果狀一致），背上一圈鱗片凸出成鋸齒外緣，頭較圓、嘴較短
  - 貓對齊（側面）：身形較圓胖、腿較短，耳朵改為短而寬的三角形；賓士白胸白腹＋白色鼻梁紋；三花白底＋兩色塊、尾巴與耳朵有色；玳瑁深色底＋斑駁色塊；暹羅、布偶奶油色身體（布偶白色胸毛與長毛）；米克斯白胸白腹＋身體與頭上深色塊；虎斑仿老虎紋路：正面額頭三層弧紋、頰側收尖細紋、身側由外往內收細的條紋、捲尾環紋；側面放射狀細條紋（不畫白肚）、頭部弧紋、腿上環紋，顏色為深棕；布偶貓（與坐姿一致）：深色面罩從眼周往額頭暈開、吻部到下巴白色，身體灰米色、白色大胸毛，胸前與肚子下緣長飾毛（輪廓本身），腿奶油灰＋白手套（不是暹羅深色腿）；賓士貓側臉：倒 V 白斑從眼睛前方的鼻樑細細一道往下，眼前變寬，蓋住吻部、下半臉到下巴喉嚨，接白胸（眼睛留在深色區）；暹羅側臉：深色面罩是一顆橢圓，整個包住眼睛、鼻樑到吻部，外圈淡灰暈開，額頭保持淺色；三花側臉：白臉白吻，橘色塊從耳根蓋過額頭後半、包住眼睛後上方到頰側，後腦一小塊深色，近側橘耳、遠側深色耳；玳瑁側臉：深底上不規則橘色斑駁（兩種橘、大小不一、幾顆疊成一團，避開眼睛）；貓側臉短吻（全品種）：吻長縮短、鼻子低在眼睛前下方、下巴往前收、臉前緣接近直立；鼻子小、粉紅色（暹羅、布偶、純色深色款為深色鼻，同坐姿）；玳瑁尾巴淺棕（同坐姿）＋捲內側奶油色，吻部只是鼻下一小塊淺色鬍鬚墊；玳瑁腿色同坐姿：前腿淺橘、小腿與腳掌淺棕，後大腿維持深底斑駁；暹羅側臉鼻下加一小塊淺色鬍鬚墊（同坐姿）
  - 狗對齊（側面）：紅項圈＋金鈴鐺；身形較圓胖、腿較短；貴賓、拉布拉多、黃金獵犬改為垂耳（貴賓捲毛耳＋頭頂捲毛球）；哈士奇深色頭罩＋白臉；拉布拉多粗直水獺尾、黃金獵犬羽狀長毛尾、貴賓細尾＋尾端毛球；米克斯一身短毛刷紋（不畫色塊）；哈士奇眼睛在白色面罩裡、深色只留頭頂到後腦，背與身側和頭同一深色、一路接到白腹（中間不留淺色帶）＋白胸，後腿深色、前緣一道淺色，前腿淺色、前緣一道深色，尾巴淺色＋捲內側深色；腿與身體接縫：大腿框線上段漸隱，後腿淺色帶從大腿中段尖頭開始，前腿頂端一小塊深色圓肩（前上角往前下斜，不在白胸上留方角）；腿上深淺分界以同色塊微移疊 6 層淡色羽化（不用模糊濾鏡）；貴賓頭頂到後腦一圈捲毛、全身小捲毛，身體輪廓本身是一圈圓弧捲毛邊（不疊圓圈）；黃金獵犬（與坐姿一致）：前胸到胸下一片奶油色飾毛，胸前兩撮往前下翹露在前腿前方，肚子下緣是一撮撮下垂的長飾毛（輪廓本身），尾巴下緣羽狀飾毛，微張嘴＋舌頭垂出下巴；柴犬（與坐姿一致）：裏白——吻部、臉頰下半到喉嚨一片白，接前胸到肚子白色，眼上白色麻呂眉，捲尾內側一道白；台灣犬與米克斯坐姿對調（與側面一致）：台灣犬坐姿為修長獵犬身形＋全身虎斑＋黑吻＋鐮刀尾，側面黑吻改到台灣犬；米克斯坐姿為圓胖身形＋淡色條紋＋捲尾；台灣犬側面比例同坐姿：頭縮小、身體較窄、腿較長、脖子拉長（脖子也有虎斑），立耳改成較短較寬的三角耳
  - 舞台：小圖示每 8 秒冒出 3 秒（減少動態時一直顯示；病倒一直顯示），睡覺、互動時不顯示；待機動作跟著表情（餓肚子咕嚕、髒抖灰塵、想睡打哈欠）；病倒時躺著、眼睛轉圈圈
  - 臉部只用眼睛、嘴巴、腮紅與臉上小記號（無聊眼淚、髒臉頰污漬、生病額頭陰影線與冷汗、病倒轉圈圈眼），不另外加眉毛
  - 只提示樣子，畫面文字仍不寫原因；讀屏另有樣子描述（`PET_FACE_LABEL`）
  - 分級：平均 ≥ 67 精神飽滿、≥ 34 普通、其餘無精打采
- 顯示：數值不給玩家看，只由寵物的行為呈現（舞台外觀：飽足＝飢餓、乾淨＝清潔、心情＝min(心情, 精力＋10, 健康)）；**寵物不說話**；照顧沒效果時看一看／打哈欠，過量時肚子咕嚕、炸毛（貓）、夾尾巴（狗）、跺腳（兔）、抖一抖
- **經驗值（每人各自）**：完成待辦 20、完成採購 20、保養（設備保養／更換耗材／維修、車輛保養）15、整理庫存（入庫／用掉／丟棄／調整）10、回覆用餐或調查 5、記共用帳（手動）5
  - 協作：待辦的完成者與負責人都得全額；同一件事同一天同一類只算一次；每天上限 200
  - 連續天數加成 min(連續, 7)×5%；全家當週完成率 ≥ 80% 時每人 +50
  - 採購入庫只算採購；預約採購隨採購打勾的待辦算在採購；個人帳不算
  - 升級需要 80＋20×目前等級；Lv1–2 幼體、Lv3–5 成長期、Lv6+ 成熟期（外型變大，選的部位保留）
  - 成長比例（#198，`PET_STAGE_HEAD`／`PET_STAGE_LEG`）：幼體頭 1.14 倍、腿 0.8 倍，成長期 1.06／0.9，成熟期原比例；正面（頭的寬高）、側面（頭的倍數、腿長）、轉身共用同一組；幼體眼睛另外放大（原有）
- **領養紀念日（#198，`petMilestoneOn`／`petMilestones`，由 AdoptedAt 推算、不存）**：台北日期，領養後第 30 天滿月、每 100 天、每週年（2/29 領養的平年在 2/28 過），同一天週年優先；當天第一次打開寵物頁播慶祝（跳舞＋星星愛心，每台裝置每隻每個紀念日一次，`pet.milestone`；病倒、過世不播），頭上小圖示在開心或普通時改蛋糕；今天頁卡片寫「今天是◯◯來家裡 1 週年」；紀念冊列出陪伴中寵物過了的紀念日；不推播
  - 解鎖：小翅膀 Lv3、觸角 Lv5、小角 Lv6、圍巾 Lv2、派對帽 Lv3、小花 Lv5、花圃／樹 Lv2、圍籬／路燈 Lv4、遠景海邊／森林 Lv3、街景 Lv5；其餘一開始就能用（`checkPet` 也檢查場景選項等級）
- **互動**：摸頭、搔癢、擊掌、餵食、洗澡、玩球、睡覺都是照顧（寫 PetCare、同步）；「動作」只在這台裝置播放；帶出門的互動也算照顧；最愛的食物由寵物 id 推算
  - 手指操作（#156）：按下時先算效果，有效（good／weak）才進入手指互動，**完成時才寫 PetCare**（吃完三口、泡沫搓滿、撲到或接到球、摸頭摸夠、搔癢笑出來、第一次擊掌）；中途「結束」不寫；沒效果、過量直接播反應並立刻寫（`careStart`、`careDone`）；睡覺按下就寫
  - 直接在舞台上摸頭、搔癢（沒按按鈕）完成時也寫 PetCare，效果為沒效果或過量時補播反應
- **天氣（#197）**：Scene.Weather 多一個 `auto`（跟著現在；舊版 App 讀到退回晴）。`resolvePetScene` 把 auto 換成首頁生活資訊快取（第一個地點）現在這個小時的天氣（WMO 代碼：0–1 晴、45／48 起霧、51–67／80–82 雨、95+ 雷雨、71–77／85–86 雪、其餘多雲），沒有快取、生活資訊停用或上鎖時退回晴；冷熱：下雪＝冷，有溫度時看體感溫度（≥30 熱、≤12 冷），沒有溫度時夏天＋晴＝熱。天氣動作（`PET_WEATHER_MOTIONS`，`petWeatherMoods`）：戶外雨 躲雨／抖水、室內雨 看窗外、戶外雪 撲雪花／聞雪（雪地走路留腳印）、熱 吐舌喘氣／貼地趴、冷 縮成一團；睡著時每 9 秒冒夢泡泡（最愛的食物或球）；帶出門不播；只在這台裝置播放，不寫 PetCare、不影響生理需求
- **季節、氣象與居家環境（`petHome.ts`）**
  - 季節多一個 `auto`（依現在月份，新寵物預設）：台北時間 3–5 月春、6–8 月夏、9–11 月秋、12–2 月冬（`petSeasonNow`／`petSeasonOf`，畫圖時也會換）；天氣多「起霧」「雷雨」（新寵物天氣預設「跟著現在」）。雷雨＝雨更密更斜、偶爾閃電（減少動態效果時不閃），也躲雨、看窗外；起霧＝遠景蓋白霧、霧團慢慢飄
  - Scene 分兩個空間：`far`／`ground`／`props`／`layout` 是**戶外**；`room` 是**室內**（`wall` 牆面 奶油・薄荷 Lv1、蜜桃・天空 Lv2、石灰 Lv3；`ground` 木地板・地毯 Lv1、紅磚 Lv2；`props`、`layout` 同戶外規則）；`stay` 寵物待在哪（`auto` 自己決定、`in` 室內、`out` 戶外）。室內畫成房間（左邊有通往院子的門），天氣只出現在窗外；時段、季節、天氣兩邊共用（`petSpaceScene`）
  - 舊資料（沒有 room）由 `normalizePet` 補齊、不改寫資料：遠景是「室內」→ 原本的地板與擺設搬進 room（花圃、樹、圍籬、路燈留在戶外），戶外用山丘草地，固定待在室內；戶外場景 → room 帶同樣的傢俱（不含戶外擺設，沒有就用窩、碗、地墊），寵物自己決定。遠景「室內」（window）只留給舊資料讀取，自訂畫面不再列出；`checkPet` 檢查牆面、地板、室內擺設的等級與位置
  - 自己決定（`petStayNow`）：睡覺（勿擾時段、哄睡、病倒）、夜晚、下雨、雷雨、下雪、太熱、太冷 → 室內；其他時候每 90 分鐘依寵物 id 決定一次，晴朗時想出去的機率依個性（好動 75%、獨立 65%、好奇 60%、愛現 55%、貪吃 45%、黏人 35%、害羞／愛睡 30%），所有裝置一致；玩小遊戲、朋友來玩時先不換
  - 換空間時舞台播寵物走出畫面左邊、換場景、再走進來，邊走邊說原因（`PET_STAY_LINES`，例：「下雨了，快躲進屋裡」「天氣不錯，出去玩！」）；減少動態效果、互動中直接換。只影響畫面與台詞，不寫 PetCare、不影響生理需求
  - 自訂畫面分「寵物／天氣／戶外／室內」四頁：天氣（時段、季節、天氣、待在哪；節日裝扮開關在這頁）、戶外（遠景、地面、擺設與位置）、室內（牆面、地板、擺設與位置）；擺設清單只列那個空間擺得出來的（室內不列花圃、樹、圍籬、路燈與室外限定的背景裝置，戶外不列掛畫等室內限定）
- **傢俱專屬動作（`PET_FURN_USES`，petFurnUse.ts）**：30 種新傢俱與沙發、坐墊、地墊、貓跳台、鞦韆、吊床、戲水池、小鋼琴、長椅等舊擺設各有一個動作，心情不差時待機偶爾（約 22%）走到場景裡擺的傢俱旁邊使用，六成機會說動作細節（例：沙發「窩在沙發上打盹」、浴缸「泡在浴缸裡，好舒服」冒泡泡、搖椅與搖籃前後搖、鞦韆與吊床左右盪、彈跳床跳高、翹翹板一上一下、滑梯溜下來、樂器飄音符）；坐得上去的傢俱寵物會坐到上面（`dy`）。只用所有物種都能做的動作，只在這台裝置播放：不寫 PetCare、不影響生理需求（自動餵食器、飲水機只是樣子，不算照顧）；減少動態效果時不搖不盪、不飄特效。舞台指令 `furn` 可叫寵物去用指定的傢俱。**點傢俱互動**：在舞台上輕點有專屬動作的傢俱（橫向 ±46、高度 130～290 內最近的一個；拖曳環顧不算），冒一下亮晶晶、輕震動，寵物醒來走過去使用（進行中的手指互動、小遊戲、朋友來玩、進出屋時不理會）；點到寵物身上仍是摸頭、搔癢，點球仍是玩球。寵物頁操作列「遊戲」分頁另有「玩傢俱」清單：列出寵物現在所在空間（屋裡或院子）有專屬動作的傢俱與動作細節，選了寵物就走過去（螢幕閱讀器可用）
- **串門子去朋友家（`petStageMove`）**：家人的寵物來玩之後，操作列多「去〇〇家」：舞台換成對方的家（對方的戶外與室內，待在哪由對方寵物的個性與天氣決定），兩隻一起走出去、走進來；「回自己家」或「跟〇〇道別」回家。只在這台裝置播放、不存、不算照顧
- **擺設的取得途徑：小窩點數（`petShop.ts`）**：除了等級解鎖，可以用點數提早兌換還沒解鎖的擺設。點數＝寵物經驗值減掉兌換花掉的（兌換不降等級）；價格＝解鎖等級 × 40（Lv.1 擺設不用換）。兌換記在寵物列的 `owned`（擺設 → 當時花的點數），`checkPet` 視為已解鎖；過世後重新領養時清空。寫入 `petMutations.buyPetProp`（只能換自己的、可復原 `undoBuy`）；自訂畫面在擺設區顯示點數，點未解鎖的擺設出現兌換確認，兌換後直接擺進該空間（仍需儲存）
- **寵物在舞台上的大小（`PET_HOME_ZOOM`）**：舞台上的寵物平常縮到原寸的 0.45 倍，跟傢俱、擺設相稱；摸頭、餵食、洗澡、擊掌、表情泡泡與特效位置都跟著縮放（寫死在原寸頭部附近的特效往腳底收）。帶出門（AR）維持原寸；寵物卡、縮圖不變
- **用傢俱時的大小（`petFurnScale`）**：寵物原寸比傢俱大很多，用傢俱期間再縮到成熟期原寸的 `PET_FURN_SIZE`（0.3）倍（坐在沙發上約到椅背），幼體、成長期縮得少；朋友來玩時也一起縮。轉場用「跑向遠景」：走過去的路上慢慢變小，用完往前走回前景、變回原本大小
- **傢俱跟著動、動作細節**：擺設圖層標 `data-k`，舞台在使用時對那件傢俱加變形：鞦韆座板擺動、寵物坐在座板上畫弧線；彈跳床（4.2 秒）：跳上床→四下一下比一下高（落下時只有網面下陷、身體壓扁閉眼、揚塵，彈起拉長、開心張嘴），最高那下翻一圈→跳下床；搖椅、搖籃跟著搖；吊床擺動；沙發、坐墊等坐上去微微凹陷；滑梯先爬梯子再沿滑道溜下（3 秒）。坐上去前先輕跳一下，小跑步揚塵，用完走回前景後有一半機率伸懶腰。更多細節：到了傢俱旁 40% 先聞一聞；貓跳台一層一層跳上去；地墊、坐墊、懶骨頭躺下前原地轉兩圈；浴缸、戲水池進水濺起水花、在水裡藏影子，出來後甩水（水滴）；滑梯落地揚塵、壓扁一下、冒愛心；看魚缸時眼睛跟著魚轉。寵物縮小時眼睛、嘴巴放大約 1.2 倍、表情泡泡最小 0.9 倍，表情看得清楚
- **傢俱前緣（`PET_FURN_FRONT`）**：浴缸、搖籃、玩具箱、戲水池、帳篷（留門洞，躲在裡面探頭）、寵物隧道（整條蓋住，從入口爬進去、另一頭走出來）用的時候，前緣畫在寵物上面一層（淡入淡出），看起來在裡面；戲水池坐高 +12（走進池裡）
- **上下傢俱的過場（`act.tr`）**：要坐上去或跳進去的傢俱（沙發、貓跳台、浴缸、戲水池、彈跳床、鞦韆、翹翹板…）先走到傢俱旁邊，再依動物的方式上去：蹲低蓄力 → 騰空（側面圖，前腳前伸、後腳後蹬）→ 落座壓扁一下；用完從座位跳回旁邊、落地揚塵。例外：帳篷、狗屋低頭鑽進去（`CRAWL`），討厭水的動物小心踩進水裡（`tiptoe`），鳥類直接飛到滑梯頂端；要跳上去或鑽進去的傢俱，到了先側面朝傢俱聞一聞，不會轉正面擋住傢俱。前緣（浴缸邊等）在跳進去之後才蓋住寵物；鞦韆、翹翹板、搖椅等在坐好之後才慢慢擺起來
- **每種動物的差異（`PET_FURN_HABITS`）**：`mount` 上下方式（貓科蓄力一躍、狗與鹿助跑跳、兔子連跳兩下、倉鼠／獼猴／穿山甲用爬的、鳥類拍翅飛上去、熊笨重落地塵多）；`water` 對水的態度（貓、兔、倉鼠不情願：待得短、表情委屈；狗、熊、獼猴喜歡：待得久、一直濺水；鳥類拍翅膀洗澡）；`bounce` 彈跳床與鞦韆的幅度（兔子、獼猴、鹿高，熊、倉鼠、穿山甲低）；`lines` 專屬台詞（`petFurnLine`）。貓跳台不會飛、不會爬的分兩段跳
- **傢俱的小把戲（`PET_FURN_TRICKS`／`petFurnTricks`）**：用傢俱時約六成機率挑一種把戲，沒挑中就照原本用法。`rear` 站起來探頭（以後腳為軸整隻往上轉、前腳搭向傢俱：魚缸整隻貼在缸壁上、鳥籠小鳥掉羽毛、冰箱電視伸爪拍）；`paw` 伸前腳去按、去撥（鋼琴冒音符、落地鐘鐘擺、地球儀）；`top` 跳到傢俱上面來回走（`dy` 落腳高度、`dx` 範圍），走到邊邊低頭往下看；鋼琴每一步踩出音符，書櫃、書桌、小圓桌會弄掉書、筆、杯子（`drop`，從邊緣掉到地上翻倒、揚塵，寵物嚇一跳）；魚缸頂只有鳥會停上去（伸嘴撥水）。`who` 限定跳得上去的動物（例如兔子不上書櫃頂、熊不上書桌），跳上去的把戲走過去前就挑好，站到旁邊準備起跳
- **小鼓**：跳上鼓面（照動物的上下方式），在上面一下一下跳，每次落下鼓面往下壓、「咚」一聲冒音符（熊踩得最用力）；鼓棒一支斜靠鼓身、一支平放在地上
- **氣球**：在旁邊連跳三下，側面起跳時身體往上仰、兩隻前腳朝氣球伸直，跳到最高碰到繩子氣球晃一下
- **衣櫃、信箱**：每次都站起來（`always` 的 rear）；衣櫃左門是獨立一片，扒開時往鉸鏈收，門後掛著衣服，寵物探頭進去翻
- **貓抓板**：側面前低後高伸懶腰的姿勢，兩隻前腳輪流往後抓，每抓一下掉一點木屑
- **小細節**：玩具箱翻找時把球、骨頭、星星一個個丟到箱子兩旁；仙人掌扎到往後彈開、冒「！」；飲水機舔水時嘴邊濺小水滴；自動餵食器一開始飼料從出口掉進碗、吃的時候掉碎屑（野餐墊也是）；望遠鏡被湊上去會轉一下、鏡頭前端閃閃發亮；坐墊貓科轉完圈先踩踩（坐墊跟著凹）再坐下
- **立燈、電風扇、暖爐、沙發**：立燈有拉繩（`cord`）與燈光（`glow`），寵物站起來撥拉繩，撥一下燈切換亮暗、拉繩晃動（用完熄掉）；電風扇一陣一陣吹出風線往寵物飄；暖爐改成趴在旁邊取暖睡著；沙發跟地墊一樣躺下前先轉兩圈
- **坐與躺的小動作**：懶骨頭越坐越陷（懶骨頭攤開）；收音機跟著節拍一下一下彈；長椅坐在座面上（dy −12）晃腳、左右張望；椅子坐在座面上（dy −25）；海灘傘被風吹得輕輕晃；地墊躺平後左右翻身打滾
- **會飛的直接停上去**：鳥類（mount fly）用立燈、信箱時不在地上站起來搆，而是飛上去停在燈罩（dy −87，啄一下燈切換亮暗）或信箱頂（dy −63）
- **搖椅、吊床前緣**：搖椅的座板與扶手、吊床的布兜（PET_FURN_FRONT）蓋在寵物前面，看起來坐進椅子、躺進吊床；前緣跟著傢俱一起搖晃（搖籃也是）；吊床上寵物跟著布兜小幅擺動（不再左右滑動）
- **椅子**：椅背加高到 −80（比坐著的寵物高），坐上去椅背頂露在頭上方，不會被寵物整個擋住
- **一起搖**：搖椅、搖籃、吊床（繞吊點 −52）搖的時候，寵物跟傢俱繞同一個支點（傢俱底部中心）整隻一起轉，躺著的姿勢也跟著搖
- **吉他**：平放在地上（琴頸朝左），每隻動物都跳上去來回亂踩（`always` 把戲），每一步冒音符、吉他輕輕顫
- **畫架（`INSTR`）**：畫架站沒有調色盤的一側，站起來把前腳伸到畫布上點，每點一下畫布多一點顏料（用完收起來）。站位依傢俱左右兩側各自的寬度
- **前景與遠景（`PET_FAR_DY`／`PET_FAR_EDGE`／`PET_NEAR_PROPS`）**：地面分成前景（寵物平常站的地方）與遠景（分界 y=246 以上），窩、碗留在前景，其餘傢俱、玩具、盆栽、路燈整排往後移 14 擺在遠景；遠景比較淡（戶外偏天色、室內偏暗），分界畫柔和的高光與陰影（草地是一排草叢、其他是接縫線）。寵物去用傢俱時邊縮小邊往後走進遠景（`farK`），用完走回前景；傢俱前緣、專屬動作、特效位置都跟著遠景，朋友一起走
- **使用位置（`PET_FURN_SIDE`／`spot`）**：看、聽、玩的傢俱（魚缸、書櫃、電視、冰箱、樂器、電風扇、暖爐、地球儀…）站在傢俱旁邊、頭和眼睛轉向它，不站在正中間擋住傢俱；位置依傢俱實際寬度（不含地面陰影）站到靠近寵物那一側，太靠邊時換另一側。翹翹板坐靠近的那一端，板子真的翹起來、寵物跟著上下，落到底壓扁揚塵；鞦韆寵物跟著座板同方向擺。有專屬編排（滑梯、彈跳床、鞦韆、翹翹板…）時不疊基礎動作原本的跳躍與壓扁，其他基礎動作的位移跟著縮小，不會飛出傢俱
- **側面用傢俱（`PET_FURN_PROFILE`／`profile`）**：要面對傢俱做事的 21 種（魚缸、書櫃、小鋼琴、信箱、落地鐘、望遠鏡、自動餵食器、飲水機、書桌、小圓桌、電視、小冰箱、鳥籠、仙人掌、地球儀、畫架、吉他、小鼓、電風扇、暖爐、溜滑梯）用側面圖、臉朝傢俱：走過來的側面直接接上不轉回正面，各動作有側面版本（聞：低頭湊近、吃喝：低頭嚼、看：抬頭或歪頭、彈琴撥弦：抬近側前腳、敲鼓：兩隻前腳輪流、畫畫：前腳揮、吹風取暖：瞇眼、電風扇吹得耳朵往後、仙人掌：聞到被扎耳朵往後）；溜滑梯爬梯四腳交替、溜下時前腳往前伸、身體沿滑道傾斜。氣球、衣櫃、收音機、立燈（跳、轉圈、跳舞、瞇眼）維持正面
- **牆上裝飾可移動（`PET_WALL_DECOR`）**：掛畫、掛鐘、相框牆加入 `PET_MOVABLE_PROPS`，位置存在室內 `layout`（20–380），預設位置不變；其他背景裝置仍固定
- **家事的即時反應（#199，`petReactOf`／`pushPetReact`，App `data/petReact.ts`）**：這台裝置寫入時（session commit，只看 create）對應：完成待辦／行程（planCompletion）＝跑到前面跳、共用採購＝聞購物袋、丟棄＝皺鼻子抖一抖、保養維修（assetEvent 保養／更換耗材／維修、車輛保養）＝歪頭看；同一次寫入只取一個（待辦 > 採購 > 丟棄 > 保養），同類 5 分鐘內只一次；只存在記憶體，寵物頁開著立刻播、沒開最多累積 3 件下次打開補播；今天頁卡片完成待辦或採購時寵物蹦一下（減少動態時換開心表情 3 秒）；只反應自己做的、看家人的寵物時不播；模組停用或上鎖不反應；按了睡覺、互動中、病倒、過世不播；不寫入資料、不影響經驗值與生理需求
- **串門子（#200）**：寵物頁「找朋友來玩」選一隻家人的寵物（過世、病倒的不能），從畫面邊走進來坐在旁邊，一起聞一聞、跳一跳、追著跑、玩累了趴著（自己的寵物沒在做別的時一起做）；「送◯◯回家」走出去；換看別隻、自己的病倒或過世時自動送回家；只在這台裝置播放，不算照顧、不寫入資料；減少動態時直接坐好不互動
- **狀態推播（#200，`petForecast`／`petPushes`）**：沒人照顧時的走向固定，預先算出生病（健康＜40，從最後一次照顧往後找，同樣資料算出一樣的時間）與病倒時間，預排本機推播（App 關著也送）：自己的寵物生病、病倒、病倒滿 18 小時；家人的寵物病倒、病倒滿 18 小時；只排 72 小時內；每隻每種 12 小時內只一次；勿擾時段往後延；內容只寫「◯◯需要照顧」，點開到寵物頁；寵物模組停用不排、上鎖時內容改通用文字；開關在通知設定「電子寵物」（`pet.prefs` 的 pushMine／pushFamily，只存在裝置，預設開）；不經中繼
- **缺需求推播（`petNeedForecast`）**：只推自己的寵物；沒人照顧時預先算出飢餓、清潔、精力、心情各自第一次低於表情門檻 30（`PET_FACE_LOW`）的整點，推「◯◯肚子餓了／想洗澡了／想睡覺了／想找人玩了」，同一時間的合成一則（「◯◯肚子餓了，也想洗澡了」）；生病之後交給狀態推播；晚上自己睡覺精力回復，所以想睡只在白天；同樣只排 72 小時內、每種 12 小時內只一次、勿擾往後延、照顧後重排；開關「我的寵物需要照顧」（`pet.prefs` 的 pushNeed，預設開）
- **個性與親近的家人（#201，`petPersona`／`petCloseMember`）**：個性由寵物 id 雜湊固定（黏人、獨立、貪吃、好動、愛睡；後來擴充為八種，見下方），不存資料、各裝置一致；影響舞台待機時多穿插的動作，以及生活節奏的範圍（貪吃吃得多、好動容易髒、黏人很快想找人、獨立待得久，見生理需求）；最近 14 天照顧次數最多的家人（同次數取最近照顧的）為「最常陪牠的」，顯示在寵物頁；這位家人摸頭有效時翻肚撒嬌；自訂畫面顯示個性說明
- **散步日記（#202，`pet.places` 的 `minutes?`／`balls?`、`petDiary`）**：結束散步時跳出日記卡（日期、寵物當下表情、鄉鎮區、步數、分鐘、撿球次數），可存成圖片（圖上不放座標與地圖）；已有位置權限才定位（不另外詢問），定位不到沿用今天記下的地點，再不行只顯示時間與數字（不寫入日記）；寵物頁「散步日記」依月份分組，同一天去過的地方合併、數字取當天最大；貼紙：累積走過 5／10／20 個鄉鎮區、單日 5000 步（只標在達成那天）；仍只存在這台裝置，不同步、不寫變更紀錄
- **寵物提醒家事（#204，`petNagPick`／`petNagCandidates`）**：3 天內到期（含已過期）的批次、低於安全存量或推估快用完的耗材；先提最急的快過期再提補貨；寵物頁舞台下方泡泡（快過期皺眉、補貨歪頭），點了開物品頁、關掉今天不再提（`pet.nag`，只存在裝置、換日清空）；今天頁卡片也顯示同一句；物品模組停用或上鎖、寵物病倒或過世、看家人的寵物時不提；不另發推播
- **照顧時間軸（#205，`petTimeline`）**：寵物頁「照顧紀錄」依 `petCare.createdBy` 列出今天誰做了什麼（`08:10 爸爸 餵食（小魚）`），自己顯示「你」、找不到成員顯示「家人」；「看前幾天」展開最近 7 天（台北日期分組、新到舊）；看家人的寵物也能看；過世後不顯示
- **作息（#206，`petRoutine`）**：自己通知設定的勿擾時段＝寵物睡覺時間（跟晚上一樣睡，點牠互動時才醒，互動完再睡）；勿擾時段內不播家事反應、紀念日慶祝與提醒家事的動作（之後再補播）；早上 6–9 點每台裝置每天第一次打開伸懶腰、打哈欠（`pet.morning`）；中午 12–14 點待機多打瞌睡；只影響舞台，不影響生理數值；醒來不算照顧
- **節日裝扮（#207，`petFestivalOn`／`petFestivalParts`／`petFestivalSvg`）**：春節（除夕～初五，農曆用 shared lunar）、中秋（當天前後 1 天）、聖誕（12/24–25）；舞台加節日擺設（燈籠、月亮與柚子、聖誕樹）；寵物沒戴配件時暫時戴上節日配件（春節圍巾、中秋領結、聖誕毛線帽），不寫入資料、不影響解鎖；自訂畫面「背景」分頁可關閉（`pet.prefs` 的 festivalOff，只存在裝置）
- **小遊戲（#208，`petGameCare`／`petGameBest`，舞台 `game` 指令）**：躲貓貓（寵物躲進三個箱子之一、露出尾巴，3 次內點到，猜錯的箱子會晃）、接零食（左右拖曳接住掉下來的零食，30 秒）；玩完算一次「玩」的照顧（沿用效果遞減），不給經驗值；中途「結束遊戲」不算；接零食最高分只存在裝置（`pet.prefs` 的 catchBest），破紀錄時提示；睡覺、病倒、互動中不能玩，減少動態時不顯示
- **自己設計配件與佈置（`PET_ACC_COLOR_NAMES`／`movePetProp`／`petPropX`）**：配件另有鈴鐺、蝴蝶結髮夾（Lv 2）、領巾、領帶（Lv 3）、圓眼鏡、毛線帽（Lv 4）、耳機、太陽眼鏡（Lv 5）、草帽、廚師帽（Lv 6）、小皇冠（Lv 7）、天使光環（Lv 9）；Parts 可帶 `accColor`（配件顏色索引，0／沒有＝各配件原色；小芽、小花、廚師帽不換色），正面與側面同色（`petAccColors`）。擺設另有地墊、玩具箱、坐墊、小書櫃、信箱、沙發、貓跳台、氣球、長椅、帳篷、落地鐘、魚缸、戲水池、鞦韆、吊床、望遠鏡、小鋼琴（Lv 1–8）；Scene 可帶 `layout`（擺設 → 橫向位置 x，20–380，一次移 30），只有窩、碗、盆栽、路燈與新傢俱可以移（球、花圃、樹、圍籬固定）；窩移動後睡覺也走到窩的位置。`checkPet` 擋範圍外的值，`normalizePet` 丟掉無效值；兩個欄位都選填，舊資料不受影響
- **第二批配件 50 個（`PET_ACC_ART`，petAccArt.ts）**：依戴的位置分五類，每個只畫一次、正面與側面套用錨點：頭頂 26 個（貝雷帽、棒球帽、漁夫帽、聖誕帽、牛仔帽、海盜帽、魔法帽、紳士高帽、兔耳／貓耳髮箍、花環、桂冠、獨角獸角、小惡魔角、竹蜻蜓帽、安全帽、學士帽、小后冠、青蛙帽、香菇帽、蛋殼帽、布丁帽、運動頭帶、水手帽、睡帽、草莓帽）、頭上漂浮 3 個（小星星、小雲朵、愛心泡泡）、耳邊 7 個（星星髮夾、扶桑花、櫻桃髮飾、羽毛、耳環、楓葉、幸運草）、眼部 7 個（單片眼鏡、方框眼鏡、愛心眼鏡、星星眼鏡、護目鏡、眼罩、舞會面具）、頸部 7 個（金牌、珍珠項鍊、愛心項鍊、小披風、花圈、口水巾、名牌項圈）；Lv 1–9 解鎖，可換色的配件（`tint`）一併加入 `PET_ACC_TINTABLE`；狗戴頸部配件時不畫原本的紅項圈。選單順序接在原有配件後面，舊資料不受影響
- **八種個性（`PET_PERSONAS`／`PET_PERSONA_MOTIONS`／`PET_PERSONA_FAVORITES`）**：在原有 5 種之後加好奇、害羞、愛現；推算方式讓 5/8 的寵物維持原本的個性、其餘平均分到新的 3 種（8 種機率相同）。每種個性 4 個待機動作，各有一句動作細節（例：黏人的揮手是「看到你就舉起手，想要抱抱」、愛現的揮手是「對著大家揮手，像明星一樣」），舞台播到時一半機會說出來；每種個性有 5–6 個最愛配件（彼此不重複）與 3 個最愛擺設：換上最愛配件時冒愛心並依個性說一句話（`petPersonaLikeAcc`），擺出最愛擺設時待機偶爾走過去（`petPersonaLikeProp`）；自訂畫面在配件與擺設標「（最愛）」並列出最愛清單。只影響動作與台詞（生活節奏只看原本 5 種個性的偏向）
- **第二批擺設：背景裝置 30 種＋傢俱 30 種（`PET_BG_DECOR`／`PET_FURNITURE`，petPropArt.ts）**：背景裝置位置固定、畫在場景圖層並跟著視差移動（`PET_BG_PROPS` 含舊的花圃、樹、圍籬），依 `where` 分室外限定（風車、噴水池、稻草人、水井、竹林、向日葵、櫻花樹、松樹、椰子樹、彩虹、熱氣球、風箏、草堆、路標、鳥屋、菜園、小池塘、石燈籠、雪人、小橋流水、樹籬、花拱門、電話亭、公車站牌、販賣機）、室內限定（掛畫、掛鐘、相框牆，掛在牆上）與兩者皆可（彩旗、燈串）；會隨季節、下雪、夜晚變化（積雪、亮燈、櫻花樹冬天落葉）。傢俱可以左右移動（加入 `PET_MOVABLE_PROPS`，預設位置 `PET_FURNITURE_X`）：狗屋、貓抓板、自動餵食器、飲水機、書桌、椅子、小圓桌、立燈、電視、小冰箱、浴缸、衣櫃、搖椅、懶骨頭、搖籃、鳥籠、仙人掌、地球儀、畫架、吉他、小鼓、收音機、電風扇、暖爐、海灘傘、野餐墊、溜滑梯、翹翹板、寵物隧道、彈跳床；兩批都是 Lv 1–7 解鎖，接在 `PET_PROPS` 後面，資料格式不變，舊資料不受影響。自訂畫面的擺設分成「傢俱與玩具」「背景裝置」兩組，另一種場景看不到的背景裝置在預覽卡換成看得到的場景
- **收集冊（#209，`petCollection`）**：寵物頁「收集冊」分頁：配件與背景（需要等級的配件、特徵、遠景、擺設，寫「Lv N 解鎖」）、地點（走過 5／10／20 個地方、一天 5000 步，來自 `pet.places`）、紀念日（過去的與下一個的倒數）、動作（習性動作與天氣動作的出現時機）；全部由現有資料推算，不另外儲存；只看自己的寵物
- **無障礙描述（#211，`petStageLabel`／`petCareA11y`／`petReactA11y`）**：舞台有狀態描述（「小藍，有點餓、想玩」，依生理狀態；病倒、過世另有文字）；照顧後、家事反應時用螢幕閱讀器唸出反應；開著螢幕閱讀器時摸頭、搔癢、餵食等手勢改成按一下就完成（舞台改播一般動作）；網頁版無法判斷螢幕閱讀器，維持手勢
- 裝置設定（不同步）：`pet.prefs`（音效、手的膚色、看過手指操作示範 `demo`、推播開關 `pushMine`／`pushFamily`／`pushNeed`）、`pet.local`（看過的等級，升級慶祝只播一次）
- 習性決定身形（身體外框依動物變形，`petArt.PET_SHAPES`）與特徵（穿山甲鱗甲與長吻、獼猴側耳與心形臉、梅花鹿鹿耳）；「體型」選項（round／drop／square＝標準／修長／圓胖）只微調胖瘦；只改畫法、不改存的資料
- 狗的花紋對應名犬（`DOG_PATTERN_BREED`）：白肚＝柴犬、斑點＝大麥町、條紋＝台灣犬、胸前白 V＝哈士奇、鱗片＝貴賓、純色短毛＝拉不拉多、長飾毛＝黃金獵犬、沒有＝米克斯；新增的花紋值 `solid`／`feather` 在舊版 App 讀到時會退回預設花紋
- 背景（#158）：遠景 hill 山丘、city 城市、window 室內（沿用舊 key，原「窗邊」）、sea 海邊、forest 森林、street 街景；地面 grass、wood、carpet、sand 沙灘、brick 紅磚；換遠景時帶入相配的地面（`PET_FAR_GROUND`，之後仍可改）；舊資料不需遷移
  - 時段：選「依現在時間」時依台北時間 5–7 清晨（不在選項裡）、7–16 白天、16–19 黃昏、其他夜晚（`petTimeOfDay`；舞台 `tod()` 一致）
  - 分層：`petSceneLayers` 回傳天空（固定）與六層（日月星 0.03、雲 0.12、遠景 0.3、中景 0.6〔室內牆 0.92〕、近景 0.8、地面 1），每層畫成 800 寬一圈，舞台依係數位移（視差），不再鏡像；卡片用 `petSceneSvg` 直接疊
  - 天氣：雨有地面倒影（中景、近景翻轉淡出）、水窪與漣漪；雪有積雪、草地與沙灘變雪地；室內雨雪只在窗外；星星、窗燈、招牌、浪花、燈塔是 CSS 動畫，減少動態效果時停止
  - 球的地面物理：沙灘最不彈、滾不遠，紅磚接近木地板
- 作圖：全部程式產生 SVG（`petArt.ts`），顏色在 design/tokens.json `pet` 區段；舞台是 WebView（網頁版 iframe sandbox）跑 `app/pet-stage/engine.js`，`npm run gen:pet-stage -w app` 產生內嵌 HTML；不連網、不推播
- **現畫的寵物（code-art）**：舞台上的寵物改由私有的 `rockyweng75/code-art` 畫好每一格再播，SVG 是退路
  - 公開的只有三樣：播放器與對照表 `app/pet-stage/player.js`、接法 `app/pet-stage/live.js`、版本 `app/pet-stage/art-ref.json`。**繪圖核心與動物資料不可提交**（`app/pet-art/`、`petLiveArt.json` 都在 .gitignore，`petLive.test.ts` 會檢查）
  - `npm run gen:pet-art -w app -- --from <code-art 資料夾>` 取得私有檔；postinstall 會產生空的 `petLiveArt.json`。沒有私有檔、畫不出來或等超過 12 秒，就用 `petArt.ts` 的 SVG
  - 換版本：`--from … --update-player` → `npm run gen:pet-stage -w app` → 更新 `art-ref.json` 的 commit，三個一起提交
  - 分工：動作照 `petLiveWant` 挑（12 種動物都對得到），傢俱動作照 code-art 的規範；走路路徑、上下傢俱的高度、手、食物、球、特效仍由 `engine.js` 算，位置跟著現畫的頭與身體
  - 配件和 SVG 共用 `petAccSvg`。毛色、花紋、部位由 code-art 的對照表換成牠的特徵
  - 畫好的動作存在裝置（舞台自己的 IndexedDB `pet-live`，只留最近 3 種外型），不進變更紀錄、不同步
  - 還是 SVG 的：今天頁與清單縮圖、自訂預覽、日記卡、合照、桌面小工具
- **帶寵物出門**（`/pet-ar`，屬於 pet 模組）：相機畫面疊上寵物（不用 ARCore；舞台 `ar` 模式只畫寵物、背景透明），手機轉動（DeviceMotion，鏡頭方向向量算方位與仰角）時寵物留在點下的位置；相機畫面不上傳
  - **PetWalk**：Id、MemberId、Date（台北）、Steps（整數 0–50000）、Minutes（1–600）、Meters（選填，整數 0–100000，#284；舊紀錄沒有、舊版 App 忽略）；`recordPetWalk`（要先領養；日期不可在未來；Toast 復原 `deletePetWalk`）
  - 散步經驗值：每 1000 步 10 點、每天最多 30 點（不受每日 200 上限以外的規則影響，連續加成照算）；**只信任作者本人**（MemberId＝建立者才算）
  - **背景散步**（#284，`@home/shared` petWalk、`modules/pet/walk.ts`）：寵物頁「散步」開關 `bgWalk`（裝置 `pet.prefs`，預設關閉；打開時要求「體能活動」權限）；Android 有內建計步器才支援（網頁版顯示不支援）
    - 「去散步」：讀一次計步器累計值（原生模組 `expo-walk-sensor` TYPE_STEP_COUNTER），散步狀態 `PetWalkSession`（開始時間、起點累計值、開機時間、最後讀數、最後有步數時間、重開機、撿球數）存裝置 `pet.walk`，App 重開可接續；常駐通知（identifier pet-walk、channel walk）「回家」動作
    - 散步中：舞台在戶外原地走路（stroll）、不能摸，其他互動暫停，只能按「回家」；AR 可開（撿球計入 balls）
    - 回到前景（打開寵物頁、AppState active）讀一次計步器：重開機＝開機時間差 >2 分鐘或累計值變小（已走的保留，之後從 0 算）；**自動結束**：1 小時沒有新步數（有 Health Connect 用 10 分鐘分段找最後有步數的時間，否則用兩次讀數判斷），結束時間＝最後有步數的時間；最長 10 小時
    - 結束：步數＝計步器相減，與 Health Connect 彙總取大；距離 Health Connect 優先，否則步數×0.7 公尺（`estimated`，畫面標「約」）；重開機且沒有 Health Connect 步數＝`partial`（提示「這次步數不完整」）；不到 1 分鐘不記；上限 50000 步、100000 公尺、600 分鐘
    - Health Connect（選用，只讀步數與距離、全部來源由 HC 去重）：`androidx.health.connect:connect-client`；權限說明頁開 App 內隱私權政策
  - 帶寵物出門（AR）不再計步，只留合照、丟球、記下這裡
  - 合照：拍照後疊上靜態寵物（`petFrameSvg`，與舞台同座標），按「存到相簿」才以 view-shot 合成存到手機相簿（只寫入）；網頁版不支援
  - 出門紀念：本機 `pet.places`（不同步、不寫變更紀錄），只存 {日期、縣市、鄉鎮區、步數?}，由概略位置換算後不保留座標；同天同區合併，最多 100 筆
- 不送線上模型（§8）

## 13. 日常小工具（#65，`@home/shared` tools）
入口：今天頁「小工具」→ `/tools`。全部在手機上計算、不連網；寫入一律走 mutations、確認後才寫、可復原。
- **晚餐轉盤**：候選來源（裝置 `tools.dinner`，可多選）：內建家常菜庫、我的菜色、外食常去（共用家計簿餐飲類近 90 天備註第一個詞出現 2 次以上，不讀個人帳）；排除（分類、只抽素食、不吃關鍵字，比對菜名／標籤／材料）也存在裝置。權重 `dishWeight`：基本 1、每用到一樣 7 天內到期食材 +2、最近 7 天抽過 ×0.2
  - 材料對照庫存 `checkIngredients`：依今晚用餐人數（家庭計劃開啟時 `portionsFor`，否則菜色份量）換算；品名比對 `nameScore`（完全相同或同義 2、互相包含 1，至少 2 字）；調味料（`SEASONINGS`，我的菜色可逐項改）視為有；單位能換算比數量（有／不夠／沒有），換算不了標「有（單位不同）」
  - 缺的加採購 `dinnerShopping`（確認數量；已在清單略過；可復原）；煮好了用掉材料 `cookDish`（確認數量；同一物品換成基本單位合併；FEFO；同一 operationId，`undoTransaction` 一次復原；任一樣不足就不寫入）
  - 看作法：只開愛料理搜尋連結（`recipeSearchUrl`），不抓、不存網站內容
- **家常菜庫**：`packages/shared/src/data/dishes.json`（83 道，只有菜名、分類、份量、材料、標籤，不收錄作法文字），以 zod `DishesFile` 驗證
- **我的菜色**（`dish`，家庭共用）：Name、Cat（主菜／青菜／湯／飯麵）、Serves（1～12）、Tags（素、辣、快速）、Ingredients[]＝{ Name、Qty、Unit、Seasoning? }、From?（複製自內建 `builtin:<菜名>`，轉盤不再列內建那道）、Ai；`saveDish`／`deleteDish`（軟刪除可復原）驗證在 `validateDish`
  - AI 產生材料（有手機上的 AI 或線上模型、助手不是「只用內建規則」時；`features/useTextModel.ts` 本機優先）：**只送菜名**，回覆以 `parseDishAi`（zod）解析後填入表單並標「AI 產生」，使用者確認後按儲存才寫入
- **剩食料理**：7 天內到期且有庫存的物品 → `leftoverDishes` 依用到的快到期食材多、缺的少排序（純規則）；有 AI 時可「問 AI」，**只送食材名稱**（最多 10 樣，不含數量與到期日，`leftoverAiInput`），建議只顯示（看作法連結），不寫入
- **賣場比價**：2～4 個選項換算每單位價格（容量每 100 ml、重量每 100 g、入／抽／捲等每 1 個，只能和同單位比）；選了物品就換成物品基本單位，和採購明細的單價比（上次、平均、最低，差幾 %）；可把最划算的選項加採購（`addShopping`）
- **分帳**：平均／依比例／各付各的；份額都是整數、加總等於總額，零頭由第 1 位（付款的人）吸收，可取整到 10 元；「記進家計簿」記共用帳餐飲：只記我們這份，或整筆＋代墊備註（`addEntry`，可復原）
- **新設備耗電評估**（原「電費試算」；只算度數，不算電費）：候選設備以「功率×每天時數×30 天」或能源標章「年耗電量」換算；使用月份全年 12 個月或只有夏天（6～9 月）4 個月；顯示每月與一年度數，兩台以上標示最省電、其他台一年多幾度（`compareDevices`）。驗證在 `checkDevice`；只存裝置 `tools.power`，不同步
- **計時器**：最多 8 個同時；只存裝置 `tools.timers`；時間到發本機通知（id `timer-*`，排定提醒時不會被取消）；網頁版只在畫面開著時倒數。洗衣、烘衣自動連到名稱含「洗衣／洗脫」「烘衣／乾衣／烘乾」的使用中設備，時間到按「記一次使用」新增 AssetEvent `Use`（`assetUse`，可復原）；設備詳情顯示「上次保養後使用 N 次」（`usesSinceMaintenance`）
- **油耗**：沿用車輛統計（§7 加滿到加滿、每公里成本）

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
**NotificationRule**（家庭層級，管理者設定）：Category（Stock / Expiry / Maintenance / Todo / Budget / Vehicle / Loan〔親友借用，#112，歸倉管〕／ Bill〔繳費，#81，歸家計簿；提前天數依每張帳單〕）、Audience（All / Owner 負責人 / Admin）、LeadDays?
**NotificationPreference**（個人）：Category、Delivery（Push / Digest / Off）、QuietFrom、QuietTo、DigestTime、EveningTime?（前一天晚上提醒，預設 20:00）
**Notification**：UserId、Category、ModuleKey、Title、Body、SourceRef（物品／待辦／車輛…）、Action（主要動作代碼）、State（Open / Done / Snoozed / Dismissed）、ReadAt?、SnoozeUntil?
- 完成或略過時記下 Title、Body、Category、HandledAt（通知條件消失後仍可在「已處理」看到，保留 30 天）；略過的可「移回待處理」
- Maintenance 類別也含設備保固：到期前 30 天起提醒（固定 30 天，不用 LeadDays），內文附憑證是否齊全，主要動作「查看憑證」開設備頁；「不再提醒」、已丟棄或轉賣的不提醒
- 每則通知最多一個主要動作（標記已用完、完成、記錄保養、查看清單），另有「明天再提醒」（延到下次摘要時間）與「略過」，皆可復原
- 勿擾時段內只累積不推播；Digest 類別合併為每日一則摘要；有指定提醒時刻的（家庭計劃提醒、車輛預約、未還車）準時單獨推播，見「家庭計劃提醒」
- 依模組篩選、全部已讀；入口為各模組首頁的鈴鐺（有未讀時顯示紅點）

## 主動提醒（#109，建議卡）
依資料主動給「一鍵處理」的建議，不只是到期通知。全部在手機上依規則產生，不需伺服器、不送資料出去。
- 建議引擎：`@home/shared` `suggest.ts`（純函式：快照＋設定＋時間 → 建議清單）。App 端 `app/src/data/suggest.ts` 組快照、`suggestActions.ts` 執行一鍵動作、`features/SuggestCards.tsx` 呈現
- 不另寫一套規則：庫存、到期、保養、待辦、行程、預算、車輛、親友借用沿用通知中心的推導（NotifyCandidate，已套用「誰收到」、模組開關、通知中心的完成／略過）；生活資訊沿用「和你家有關」提醒（LifeTip，依生活資訊設定隱藏的類別）；保固快到期、停班停課、發票中獎由 App 整理成 SuggestFact
- 類別（SuggestKind）與一鍵動作：
  | 類別 | 來源 | 一鍵動作 |
  |---|---|---|
  | 庫存 stock | 低於安全存量、推估快用完、用完補登（已在採購清單的不建議） | 加入採購 |
  | 到期 expiry | 即將到期批次（依 Expiry 提前天數） | 標記用掉／丟棄 |
  | 保養與保固 care | 設備保養排程、保固 30 天內到期（未關閉保固提醒） | 記保養／查看設備 |
  | 家計簿預算 budget | 共用帳分類用到八成或超支 | 查看明細 |
  | 車輛 vehicle | 保養里程、稅費、保險、驗車、未還車、預約 | 新增保養行程／加入待辦（家庭計劃有開時，`mutations.vehicleTodo`）、查看 |
  | 家庭計劃 plan | 待辦（只給負責人）、行程提醒 | 完成、查看行程 |
  | 生活資訊 life | 降雨、大雨強風、油價調漲、空品、連假、停班停課、發票中獎 | 開啟詳情（生活提醒的加入待辦／採購經確認面板） |
  | 親友借用 loan | 借出／借入到期、別家申請 | 提醒歸還（開親友圈）／查看 |
- 用餐確認未回（#80）：見「用餐確認」；一鍵動作 `mealEat`／`mealSkip`（同一餐的通知與建議同一個來源，只留一張）
- 紀念日快到（#80）：見「紀念日」

- 繳費（#81）：固定支出的通知（類別 Bill）→ 類別 bill，一鍵「標記已繳」（帶入固定或上期金額記帳＋繳費紀錄，沒有金額時開輸入面板）；個人帳的標記 personal（家計簿上鎖時遮蔽）
- 不做的來源：防詐（#103 已決定不做）
- 排序：急迫度＝類別基準＋到期遠近（逾期 > 今天 > 明天 > 之後；大雨強風、停班停課最前面）
- 去重：key＝來源 id＋日期（通知 key 本身帶條件日期，例如批次＋到期日；生活提醒＝提醒 id＋當天）；同一個來源（物品、批次、排程…）只留最急的一張
- 呈現：今天頁（倉管首頁）頂端「建議」最多 3 張；「來人」面板空白（沒輸入、這次還沒對話）時顯示
- 每張卡：主要動作（＋次要動作）、「稍後」→ 今晚（晚上提醒時間，預設 20:00；過了只剩明天）、明天（摘要時間，預設 08:00）、不用了（移除這張）、不要再提醒這類；皆有「復原」
- 建議只顯示、不自動寫入；一鍵動作走 mutations，提示列「已…・復原」（復原同時讓建議回來）
- 上鎖遮蔽：上鎖且還沒解鎖的模組只顯示「家計簿有 1 則建議・已上鎖」＋解鎖；個人的（含個人發票的中獎）依家計簿是否看得到
- 推播（選用，預設關）：每類開關、每天最多 1／3／5 則（依急迫度挑）、勿擾時段延到結束；稍後提醒的到時間才推；只推給相關成員（有負責人的只推負責人）；通知中心已排或已送的不重複推；推播 key `sug:<key>`，上鎖模組文字改通用文字（`maskPush`）
- 只存裝置：設定 `suggest.prefs`（muted、push、pushKinds、dailyLimit、quietFrom、quietTo）、紀錄 `suggest.memory.<家庭>.<成員>`（handled、snoozed、pushed；已不存在的 14 天後清除）；不寫變更紀錄、不同步

## 今天頁（#63，跨模組首頁）
由現有資料計算，不新增資料表；規則在 `@home/shared` `today.ts`，App 端 `app/src/data/todayPage.ts` 整理來源。
- 快速動作 4 格：用掉、記帳、加採購、掃描；模組未開啟或上鎖時依序由入庫、加待辦、記保養補位（`quickActions`）
- 待處理來源：庫存差異、快用完／用完補登、庫存不足、效期待補、即將到期（14 天內）、保養（7 天內）、保固憑證待補、親友借用、要繳的帳單（逾期／今天／快到期）、金額待補、今天（含逾期）的家庭計劃待辦（依可見範圍）、3 天內預約採購、停班停課（生活資訊快取）；只收已開啟的模組
- 排序：急迫等級（逾期 > 今天 > 明天 > 7 天內 > 之後；沒到期日依類別預設，停班停課最前）→ 類別順序 → 到期日；最多 5 筆＋「全部」
- 去重：來源 id 與主動提醒同格式（`item:`、`batch:`、`schedule:`、`todo:`、`bill:`、`loan:`、`life:suspension:`），同來源只留最急一筆；已顯示成建議卡的來源不列；效期待補 2 件以上合併成一筆「一次補」
- 摘要卡（只顯示已開啟的模組）：家計簿本月支出＝共用＋自己的個人帳（別人的個人帳一律排除），預算剩餘只算共用帳；家庭計劃今天待辦數與前兩項；生活資訊天氣與本週油價（只讀快取）；車輛最近一項到期
- 上鎖遮蔽：上鎖且還沒解鎖的模組待處理只寫「家計簿有 N 筆待處理・已上鎖」，摘要卡只寫「已上鎖」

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
**一步記錄（#62，`app/src/data/quick.ts`）**
- 物品清單耗材 −／＋：用掉／入庫 1 個基本單位；「−」依 FEFO 扣批次，「＋」不填效期（追蹤效期的列入效期待補）
- 連按合併：同一物品、同一方向、距上一下 ≤ 3 秒、且上一筆還在 → 上一筆軟刪除、改寫成累計數量的一筆（沿用同一 operationId）；異動只增不改，不修改數量。超過 3 秒、換方向、上一筆被復原就另起一筆
- 用到 0 的提示：庫存 ≤ 0、清單上沒有待買、這次也沒有因低於安全存量自動加入 → Toast 顯示「加進採購清單」（不自動加入）
- 加採購（左滑、首頁、Toast 共用）：已有待買就不加、提示「已在採購清單」；數量與單位沿用上次買進，沒有時 1 個基本單位
- 採購建議：快用完＝耗材低於安全存量且不在清單；常買＝近 60 天（含今天）購買 ≥ 2 次（同一次採購算一次）且不在清單；快用完在前、常買依次數多到少，最多 8 個
- 一次補效期：多筆批次同一個 Mutation，批次記 `expiryOperationId`（不改批次原本的 operationId）；物品沒追蹤效期時一併開啟；復原一次還原全部
- 常用品項（「用掉」面板）：近 30 天 Use 次數（同一 operationId 算一次）最多的 8 個、只列有庫存的
- 快速記帳：記住上次的分類、付款方式、共用／個人存在裝置 `ui.lastEntry`（不同步、不寫變更紀錄）；最近 5 筆依建立時間新到舊，類型＋說明＋金額＋分類相同只列一次，金額待補不列；數字鍵不允許開頭 0、最多 8 位

## 桌面小工具（Android，issue #32）
`react-native-android-widget`（Expo config plugin）以 JSX 畫小工具；資料讀手機上的同步快照（快照＋本機變更紀錄，和 App 內用同一套規則：被移除裝置在移除之後的紀錄不套用，#52），不連網、不新增資料表。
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
| 電子寵物（#210） | 2×2 | 自己寵物的圖（依生理狀態的表情）、名字、一句狀態（病倒時「病倒了，快來照顧」）；沒領養「領養一隻寵物」、過世顯示紀念文字；寵物模組停用顯示未啟用；寵物模組上鎖只顯示「已上鎖・點開解鎖」（倉管上鎖不影響） | `/pet`（上鎖時 `/home`） |

- 「快用完」標籤：清單項目對應的物品低於安全存量，或推估 7 天內用完／已用完
- Android App Shortcuts（長按 App 圖示）：掃描、拍照問助手、採購清單（`app/plugins/withAppShortcuts.js` 產生 `res/xml/shortcuts.xml`）
- 全螢幕條碼頁 `/carrier`：白底大條碼＋號碼，進入時把這個畫面的亮度調到最高（`expo-brightness`，不改系統設定），離開還原；可切換成員；採購頁載具面板也有「全螢幕顯示」
- Code 39（`@home/shared` code39）：字元表、前後加 `*` 起止碼、字元間 1 個窄空、寬窄比 3；`code39Bars`／`code39Modules`／`code39Svg`（小工具用 SVG，顏色由呼叫端傳入）；`isValidCarrier` 驗證 `/` ＋ 7 碼 [0-9A-Z.+-]

## 第一次使用（Onboarding）
**流程**：使用聲明（#90）→ 歡迎 →（建立新的家：家庭名稱與稱呼（範例「甜蜜的家」）→ 選模組 → 資料存取設定 → 選空間 → 選常用物品，共 5 步）或（我有邀請碼：輸入 6 碼 → 確認家庭與稱呼）→ 完成 → 第一次的首頁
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
- 「設定 AI 助手」（#144）：首頁清單第 5 項，完成狀態在每台裝置判斷、不寫進 OnboardingTask（`onboardingTasksPatchSchema` 不接受 `ai`）：這台自己有線上模型、或收到家人分享的線上模型（#93，未關閉使用分享）、或本機 Gemini 可用且未關閉，任一成立即完成；等待家人分享時顯示「等待 ○○ 分享 AI 金鑰」並連到家人共用金鑰；其餘連到 Gemini 教學（`@home/shared` `aiTaskState`）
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

### 付費開放資料平台：自己的金鑰或訂閱線上平台

所有開放資料來源採一樣的限制（lifeFetcher：快取、每日預算、去重、退避、手動間隔）。平台方會收費的來源一律提供兩種方式（平台另有免費方案時，再加「免費方案」由使用者選擇）：

1. **使用者提供金鑰**（`byok`，免費）：金鑰加密存在裝置，請求從手機直接送到平台
2. **訂閱線上平台**（`subscription`，付費解鎖）：請求送到訂閱代理 `<extra.subscriptionUrl>/<平台>/<平台原路徑>`，帶 `x-unlock-code` 標頭，由代理帶平台金鑰轉送；App 內沒有平台金鑰。app.json 沒設定 `extra.subscriptionUrl`（或不是 https 網址）時顯示「訂閱平台尚未開通」

- 平台登記（`@home/shared` life/entitlement.ts `PAID_PLATFORMS`）：名稱、可解鎖功能、計費規則（例：TDX 1,500 次或 100 MB 為 1 點，取大者）、申請金鑰網址。目前付費平台：TDX（台鐵／高鐵時刻表、公車即時到站）；Open-Meteo（天氣預報、空氣品質：免費方案限非商業使用／自己的商用金鑰 customer-api.open-meteo.com＋apikey／訂閱，預設免費方案；訂閱路徑 `<訂閱網址>/openMeteo/api|air-quality-api/...`）。新增付費平台只要登記，設定頁「資料來源」自動出現兩種方式
- 使用方式存在 `life.settings.accessModes[平台]`（預設：有免費方案用免費，否則 byok；舊版 `tdxMode: 'provider'` 視為訂閱）
- 解鎖碼：`TDX1-<base64url(JSON)>.<base64url(Ed25519 簽章)>`，內容 `{ v:2, id, plan:'opendata', platforms: { 平台: [功能] }, exp }`（第一版 `{ v:1, plan:'tdx', features }` 仍接受）；App 用內建公鑰（`extra.unlockPublicKey`）離線驗證，加密存在裝置 `life.entitlement`。一組碼可解鎖多個平台；沒有綁定裝置，代理可依 `id` 統計與停用
- 簽發：`node app/scripts/unlock-code.js keygen`／`sign <編號> [到期日] [平台:功能,功能]`；私鑰只留在供應商電腦。之後接 Google Play 付款時，付款成功一樣換成解鎖碼
- 判斷（`resolveAccess`）：byok 有金鑰才查（否則 needKey）；subscription 要有效解鎖且含該功能（否則 locked）、且有訂閱網址（否則 subscriptionUnavailable）；不能查時不發請求
- 用量：訂閱請求依平台按月記在裝置 `life.subscriptionUsage`（次數、位元組），依平台計費規則估算，實際以平台帳單為準

### 裝置上的機密資料（加密保存）

- 手機版用 expo-secure-store（Android Keystore 加密）保存：家庭金鑰與同步設定 `household.<id>`、線上模型金鑰 `ai.online`、生活資訊金鑰 `life.keys`（TDX、氣象署）、TDX 解鎖碼 `life.entitlement`、Google Drive 權杖
- 舊版存在一般快取（SQLite 明文）的資料：第一次讀取時搬進加密區並刪除明文；加密區讀不出來（例：備份還原到新手機）時視為沒有資料
- Android 備份排除加密區（expo-secure-store 設定 `configureAndroidBackup`）
- 網頁版沒有加密儲存區，仍存在瀏覽器 localStorage
- 未加密：TDX 存取權杖快取（有效一天，可重新換；#93 起只存 Client ID 的雜湊，用家人分享的金鑰換來的權杖在分享撤銷時清除）、一般快取資料
- 家人分享的金鑰（#93）：`keyshare.in`（加密區；網頁版比照自備金鑰預設只存本次工作階段）、`keyshare`（要分享的服務、指紋的鹽）
- 診斷日誌 `diag.log` 與代號對照表 `diag.aliases`（#86）放加密區：不是機密，但不論安全等級一律加密
- 親友圈（#95）：`circles`（圈金鑰、唯讀權杖）放加密區；`circle.cache`（其他家庭的發布內容）放一般快取
- 加密備份（#112，內容版本 2，格式前綴仍為 `homeinvbak1:`）：匯出畫面讓擁有者勾選「自備金鑰（`ai.online`、`life.keys`）」與「親友圈（`circles`，只限這個家庭、去掉讀取錯誤）」，預設都勾；內容記 `included` 與 `extras`。App 內 PIN（`lock.pin`）、App 鎖與模組上鎖設定、`keyshare`／`keyshare.in` 一律不放
  - 還原：v2 勾選的項目寫回加密區（這台已有的自備金鑰不覆蓋、親友圈依 id 合併）；v1（舊版 App）照常還原；比這版新的內容版本提示「請先更新 App」
  - 還原後顯示一次「需要重新設定」：沒放入的自備金鑰／親友圈、App 鎖與模組上鎖與 PIN、分享給家人的金鑰（`restoreGaps`，存 `backup.restoreNotice`，按「知道了」清除）
  - 備份碼超過 2,000 字（QR 放不下）時不顯示 QR Code，改用分享或複製文字

## 使用教學（#144）
- 內容（`@home/shared` `guides.ts`，純資料、離線可看，不連開發者伺服器）：13 篇，分 AI 助手（Gemini、Claude、OpenAI、相容格式）、生活資訊（氣象署、TDX、Open-Meteo、手機條碼載具）、同步與家人（Google 雲端硬碟、家裡的伺服器、邀請家人、家人共用金鑰、親友圈）
- `Guide`：`id、group、title、summary、cost（free／freeTier／paid／depends）、minutes、needs、sendsTo?、steps（text、button?、code?）、links（https）、notes、verifiedAt（最後整理日期）、settingsHref、module?`
- 網址單一來源：線上模型用 `ONLINE_PROVIDERS.keyUrl`，生活資訊用 `PAID_PLATFORMS.signupUrl`／`KEY_SHARE_CONSOLE`；官網步驟由擁有者實機對照後修正並更新 `verifiedAt`
- 需要模組的教學（生活資訊、載具、親友圈）只在模組開啟時列出
- 設定狀態（`guideState`）只看「有沒有設定」：自己的 ＞ 家人分享的（顯示「已設定（○○分享）」）＞ 等待分享 ＞ 未設定；上鎖且未解鎖的模組只顯示「已上鎖」，不為了顯示狀態而解鎖；金鑰在 `features/useGuides.ts` 讀取，交給畫面的只有布林值與分享者
- 教學不送出任何網路請求；外部連結只在使用者點按時用瀏覽器開啟

## 回報問題與診斷日誌（#86）

詳見 docs/feedback.md、docs/security.md §9。全部只存在裝置：不寫變更紀錄、不同步、不自動上傳。

- **DiagEntry**（加密區 `diag.log`）：`at`（ISO 到秒）、`level`（error／warn／info）、`cat`（error／nav／sync／fetch／app）、`msg`（≤500 字，已模糊化）；最近 300 筆且 2 天內
- **代號對照表**（加密區 `diag.aliases`）：`{ v:1, salt, map: { 加鹽雜湊: 代號 }, next: { 種類: 最後編號 } }`；不存名稱本身。種類：家庭、成員、物品、待買、明細、位置、帳目、商店、車輛、計劃、地點、名稱
- 名稱來源（`@home/shared` `collectNames`）：各資料表的 name、displayName、title、description、note、freeText、text（全家訊息）、store、plate、label 等文字欄位（固定支出歸帳目；紀念日、出席調查、家常菜、用餐歸計劃；其他表歸名稱）（含已刪除的資料）＋自己解得開的個人帳說明＋生活資訊地點；金鑰與系統表不收；2 字以上
- 模糊化（`obfuscate`）：網址只留主機 → `redact()` → 名稱換代號 → UUID 前 4 碼 → IP（私有網段＝家用網路）／座標 → 檔案路徑去使用者目錄。寫入時一次、組裝回報時再一次
- 回報（`reportSections`／`renderReport`）：描述（必填）、重現步驟、環境（App 版本、系統、機型、目前畫面路徑）、日誌依類別；每段可刪；20 KB 上限從最舊的日誌截掉
- 裝置設定（一般快取，不同步）：`feedback.reportId`（隨機，只用在回報）、`feedback.sent`（送出時間，24 小時最多 5 次）、`feedback.mine`（issue 編號、時間、標題，最多 50 筆）
- 送出管道：分享／複製（不需要設定）；Apps Script → GitHub issue（`extra.feedbackUrl`／`EXPO_PUBLIC_FEEDBACK_URL`，只接受 https，沒設定就隱藏）。payload `{ v:1, client: SHA-256(回報 id), title, body, appVersion, key?, screenshot?: { mime, data(base64 ≤1 MB) } }`
- 狀態 JSON（`extra.feedbackStatusUrl`，選用）：`{ issues: { "<編號>": { state: open|fixed|closed, version? } } }`

## 支持開發、未來計畫、許願板（#55-A）

詳見 docs/feedback.md §7。App 功能全部免費，贊助不解鎖任何功能；入口只在「家庭與設定 → 其他 → 關於」，不主動跳提示、首頁不放橫幅。

- **公開 JSON**（`@home/shared` `parseSupportPublic`）：`{ v:1, updatedAt, wishes: [{ issue, title(≤80), votes, state: wish|evaluating|planned|done|declined, createdAt, note? }](≤200), goals: { relay|platforms|features: { raised, target } }, issues: { "<編號>": { state, version? } } }`；`issues` 與 #86 狀態 JSON 同格式，可共用同一個網址
- **讀取**：網址 `extra.supportPublicUrl`／`EXPO_PUBLIC_SUPPORT_PUBLIC_URL`（只接受 https，沒設定就只顯示內建內容）；打開相關畫面時讀，成功後 24 小時內不再讀、失敗後 6 小時內不重試；快取 `support.public`（一般快取，不寫變更紀錄、不同步）；只下載，不送出資料
- **自由贊助價格選項**（`SUPPORT_TIERS`）：NT$ 30～3,000 共 13 個，`nearestTier` 對應最接近（一樣近取較低）；Google Play 購買在 #55-B。網頁版顯示 GitHub Sponsors 連結（`SPONSOR_URL`），Android 不放外部贊助連結
- **集資目標**（`FUNDING_GOALS`，依序）：① 代理資料伺服器 ② 其他平台（iPhone、桌機、網頁正式版）③ 更多功能（許願板票數最高項目）；進度由擁有者手動更新 `feedback/goals.json`，沒公布時顯示「目標金額尚未公布」
- **未來計畫**（`ROADMAP`，內建、隨版本更新）：狀態 進行中／規劃中／集資後進行／考慮中／已完成；分頁 接下來（進行中→規劃中→集資後進行）／考慮中／已完成；項目可對應許願 issue 顯示票數
- **許願板排序**（`sortWishes`）：票數最多（不含已完成、暫不考慮；同票新的在前）／最新（全部）／已排入計畫（評估中、已排入、已完成）；每月評估 `topWish`（許願中票數最多）

## 使用聲明與法律文件（#90）
- **文件**：`app/assets/legal/terms.md`（服務條款與免責聲明）、`privacy.md`（隱私權政策），front matter 有 `title`、`version`（x.y.z）、`effective`（YYYY-MM-DD）；`npm run gen:legal -w app` 產生 `app/src/data/legal/docs.generated.ts` 與公開網址版本 `docs/legal/terms.md`、`privacy.md`（內容相同，單元測試比對是否最新）
- **程式授權**：根目錄 `LICENSE`（PolyForm Noncommercial License 1.0.0 英文全文，不改字）、`LICENSE.zh-TW.md`（中文說明，以英文版為準）、`NOTICE`（Required Notice）；各 workspace `package.json` 的 `license` 為 `PolyForm-Noncommercial-1.0.0`，`private: true`
- **同意（`@home/shared` legal.ts）**：同意紀錄 `{ terms, privacy, at }` 只存在這台裝置（persist `legal.consent`，依安全等級加密），**不寫變更紀錄、不同步、不放進邀請或備份碼；離開家庭也保留**（同意的是這台裝置的使用者）
  - 沒有紀錄、格式壞掉、或任一份文件的**主版本**比同意時新 → 需要（重新）同意；次版本、修訂號更新不提示（`docsNeedingConsent`）
  - 例外（#112）：次版本新增了資料分享對象或使用者之間的約定時，front matter 加 `reconsent: x.y.z`，同意的版本比它舊就要重新同意（1.2.0：親友圈、家人共用金鑰、模組上鎖與 App 內 PIN；兩份都 `reconsent: 1.2.0`）
  - 沒勾「我已閱讀並同意」不能產生紀錄（`acceptConsent`）
- **導向**（`app/src/app/_layout.tsx` Gate，`consentRedirect`）：需要同意時，除了 `consent`（使用聲明）、`legal`（文件全文）、`feedback`（回報問題）之外一律導到 `/consent`；首次設定（建立、加入家庭）都在使用聲明之後。主版本更新時已有家庭的使用者也會停在 `/consent`（標題「服務條款已更新」等），同意後回到原本的模組
- 不同意：停在使用聲明並說明（尚未建立資料可直接關閉或解除安裝；更新時資料仍保留）
- **入口**：家庭與設定 → 關於 → 回報問題、服務條款、隱私權政策、開放原始碼授權、程式授權；顯示這台裝置的同意版本與日期
- **開放原始碼授權清單**：`app/scripts/gen-licenses.js` 由 app 的 `postinstall` 執行（`npm install`／`npm ci`／EAS 建置時），從 `package-lock.json` 找 app 與 @home/shared 的正式相依（不含 devDependencies、略過只給特定作業系統／CPU 的預編譯執行檔），讀 node_modules 的 LICENSE／COPYING／NOTICE 檔，全文以雜湊去重 → `app/src/data/legal/licenses.json`（不提交）。分類：GPL／AGPL／LGPL 等＝強著作權保留、MPL／EPL／CDDL 等＝弱（檔案層級）；SPDX `OR` 取寬鬆、`AND` 取嚴格。`npm run gen:licenses -w app` 另外更新盤點報告 `docs/legal/dependency-licenses.md`（含 relay）
  - 畫面 `/legal/licenses`：搜尋名稱或授權（多個關鍵字都要符合）、點開看全文；「公開資料」分頁依 `LIFE_SOURCES` 列出來源與授權（不列權杖端點），另加內建的台鐵車站清單

