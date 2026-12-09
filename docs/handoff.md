# 居家倉管 App — Claude Code 交接文件

> 搭配 `claude/data-model.md`（資料模型與規則）、「居家倉管」設計系統（tokens 與 15 個元件）、Claude Design 畫布（25 個可操作原型）一起使用。
> 本文件回答三件事：**先做什麼、每個畫面要接哪些 API／資料表、做到什麼程度才算完成**。

## 1. 範圍與里程碑

| 里程碑 | 內容 | 完成定義 |
|---|---|---|
| M0 骨架 | monorepo、認證、家庭與成員、模組開關、同步機制、設計系統 tokens | 兩支手機登入同一家庭，新增資料 3 秒內互相看到 |
| M1 倉管核心 | 第一次使用、物品、位置、批次與異動、耗材／設備詳情、保固憑證 | 能從零建立家庭並管理 20 項物品，離線新增後上線同步 |
| M2 採購與記帳 | 採購清單、完成採購（簡化）、補登購買、待補資料、家計簿總覽／記一筆 | 採購完成一次寫入庫存＋清單＋帳目，可復原 |
| M3 快速輸入 | 商品條碼、發票 QR、手機條碼載具、Android 小工具 | 掃發票 30 秒內完成入庫與記帳，重複發票被擋下 |
| M4 其他模組 | 家計簿報表／預算、家庭計劃（月曆／待辦／目標）、車輛（總覽／統計） | 各模組驗收條件全數通過 |
| M5 AI 助手 | 意圖 schema、確認卡片、Android 本機 Gemini＋內建規則退回（不接雲端） | 18 題測試集意圖正確 ≥ 90%，寫入前一律確認 |
| M6 通知 | 通知規則、個人偏好、勿擾、每日摘要、推播 | 規則改變後下一次提醒即生效 |

**暫不做**：智能設備、網路管理（無測試設備）、iOS 小工具、發票 API 直連（個人無法申請）。

## 2. 專案結構

```
lairen-ai/
├── CLAUDE.md                 # 見第 7 節草稿
├── app/                      # React Native（Expo，TypeScript）
│   ├── src/theme/tokens.ts   # 由設計系統 tokens.json 產生，禁止手寫色碼
│   ├── src/components/       # 15 個設計系統元件
│   ├── src/modules/{inventory,ledger,plans,vehicle,shared}/
│   ├── src/data/             # API client、SQLite 快取、同步佇列
│   └── modules/expo-local-ai/  # （M5）Gemini Nano 原生模組
├── api/                      # NestJS ＋ Drizzle ORM ＋ PostgreSQL（TypeScript）
│   ├── src/{auth,households,sync,realtime,db}/
│   └── test/
├── packages/shared/          # 共用型別、zod schema、業務規則（前後端共用）
└── docs/                     # data-model.md、handoff.md、gemini-poc.md
```

## 3. 共用約定

- **ID**：所有實體 `Guid`，由用戶端產生（離線可建立）。
- **多租戶**：每個請求帶 JWT，後端依 `Membership` 取得 `HouseholdId`，所有查詢強制過濾；個人帳目再依 `OwnerUserId` 過濾。
- **同步**：`GET /sync?since={cursor}` 回傳變更（含軟刪除）；寫入走一般 API，離線時進佇列依序重送；以 `UpdatedAt` 判斷衝突，衝突時保留伺服器版並回傳兩版給用戶端提示。
- **即時通知**：Socket.IO namespace `/household`（以 HouseholdId 分房），事件 `changed { entity, id }`，用戶端收到後拉增量。
- **復原**：刪除一律軟刪除；`POST /{resource}/{id}/restore` 用於提示列的「復原」（10 分鐘內有效）。複合動作（完成採購、掃發票）以 `operationId` 一次復原。
- **金額**：整數（新台幣元），`null` 表示待補。
- **時間**：存 UTC，顯示 Asia/Taipei；「日期」型欄位存 `DateOnly`。
- **錯誤**：RFC 7807 格式（`type`／`title`／`status`／`errors`），`errors` 依欄位回傳中文訊息（直接顯示在欄位下方）。

## 4. API 清單

| 資源 | 端點 | 說明 |
|---|---|---|
| 認證 | `POST /auth/register` `POST /auth/login` `POST /auth/refresh` | argon2 ＋ JWT（access 15 分、refresh 30 天） |
| 家庭 | `POST /households` `PATCH /households/{id}` `GET /households/current` | 建立時一併建立 Membership(Admin) |
| 邀請 | `POST /invitations` `DELETE /invitations/{id}` `POST /invitations/{code}/accept` `GET /invitations/{code}` | 6 碼、7 天、單次；預覽家庭名稱 |
| 成員 | `GET /members` `PATCH /members/{id}`（角色）`DELETE /members/{id}` `POST /members/leave` | 至少一位 Admin |
| 模組 | `GET /modules` `PUT /modules/{key}` | 啟用狀態 |
| 第一次使用 | `POST /onboarding/templates`（空間＋物品範本）`GET/PATCH /onboarding/tasks` | 一次建立 Location 與 Item |
| 位置 | `GET /locations`（樹）`POST` `PATCH /{id}`（改名／搬移）`DELETE /{id}?moveItemsTo=` | 4 層、防循環 |
| 物品 | `GET /items?type=&q=&locationId=` `GET /items/{id}` `POST` `PATCH` `DELETE` | 含 UnitConversion、Tags |
| 庫存異動 | `POST /items/{id}/transactions`（In/Use/Discard/Adjust）`GET /items/{id}/transactions` | Use 依 FEFO 扣批次 |
| 批次 | `PATCH /batches/{id}`（效期、ExpirySource） | 待補效期 |
| 設備 | `POST /assets/{id}/events` `GET /assets/{id}/events` `PUT /assets/{id}/schedules` | 保養完成更新 NextDueAt |
| 憑證 | `POST /assets/{id}/documents`（multipart）`DELETE /documents/{id}` | 私有物件儲存，簽章 URL |
| 採購清單 | `GET /shopping-list` `POST` `PATCH /{id}` `DELETE /{id}` | 低庫存自動加入 |
| 採購 | `POST /purchases`（lines、total?、shoppingListItemIds）`PATCH /purchases/{id}`（補金額） | 一次寫入：批次＋異動＋清單＋帳目 |
| 條碼 | `GET /barcodes/{code}` `POST /barcodes`（綁定）`GET /products/{code}`（商品資料庫） | 家庭內唯一 |
| 發票 | `POST /invoices/parse`（QR 字串）`POST /invoices`（含配對結果）`GET /invoices/{number}` | 發票號碼去重；寫入 ProductAlias |
| 帳目 | `GET /ledger?month=&scope=` `POST` `PATCH` `DELETE` `GET /ledger/pending` | scope=shared/me |
| 預算 | `GET /budgets?month=` `PUT /budgets?month=` `POST /budgets/copy?from=` | 建議值由後端計算 |
| 報表 | `GET /reports/ledger?months=6` `GET /reports/vehicle/{id}?months=6` | 已彙總，不在前端算 |
| 家庭計劃 | `GET /plans?from=&to=` `POST` `PATCH /{id}` `DELETE /{id}?scope=one|all&date=` `POST /plans/{id}/complete?date=` | 重複規則、例外、逐次完成 |
| 儲蓄目標 | `GET /goals` `POST` `PATCH` `DELETE` `POST /goals/{id}/deposits` | 存入寫入家計簿「儲蓄」轉帳 |
| 車輛 | `GET /vehicles` `POST` `PATCH /{id}`（含里程）`GET/POST /vehicles/{id}/records` `PATCH/DELETE /records/{id}` | 加油油耗、保養重設 |
| 通知 | `GET /notifications` `PATCH /notifications/{id}`（done/snooze/dismiss/read）`POST /notifications/read-all` `GET/PUT /notification-rules` `GET/PUT /notification-preferences` | 推播用 Expo Notifications |
| AI | `POST /ai/intent`（雲端解析，回傳意圖 JSON）`POST /ai/confirm`（依意圖呼叫上述 API） | 本機與雲端共用 schema |

## 5. 畫面對照與驗收條件

格式：**畫面（原型 artboard）→ API → 資料表**，接著列驗收條件。原型中的假資料欄位已對齊資料表。

### 共用

**通知中心**（Notifications）→ notifications、notification-rules、notification-preferences → Notification、NotificationRule、NotificationPreference
- [x] 依模組篩選，數字即時更新；「全部已讀」後鈴鐺紅點消失
- [x] 主要動作執行對應 API 並顯示完成文字；明天再提醒、略過皆可復原
- [x] 管理者才能改「誰收到」；勿擾時段內不推播

**今天**（#63，跨模組首頁 `/home`；`@home/shared` today、`app/src/data/todayPage.ts`）
- [x] 標題「今天」＋日期（星期）＋家庭名稱與同步狀態；標題下拉仍是模組選單
- [x] 快速動作 4 格「用掉／記帳／加採購／掃描」；模組未開啟或上鎖時由下一個補位（入庫 → 加待辦 → 記保養），例：沒開家計簿 →「用掉／加採購／掃描／入庫」
- [x] 待處理：快用完、庫存不足、效期待補（2 件以上合併成「N 件效期待補・一次補」）、即將到期、保養到期、今天（含逾期）的家庭計劃待辦、3 天內預約採購、停班停課、要繳的帳單（#81）、親友借用（#95）、金額待補、庫存差異、保固憑證待補；依急迫排序（逾期 > 今天 > 明天 > 7 天內 > 之後，停班停課最前），最多 5 筆＋「全部」；每筆右側一個動作（加採購、補效期、一次補、已繳、補金額、完成、補回、查看）
- [x] 不重複主動提醒：已顯示成建議卡（最多 3 張）的來源不再列在待處理；用餐卡（#80）顯示時不出現同一餐的用餐詢問建議
- [x] 模組摘要卡（只顯示已開啟的模組，2 欄）：家計簿（本月支出、預算剩餘）、家庭計劃（今天待辦數與前兩項）、生活資訊（天氣與油價，只讀快取）、車輛（最近一項到期）；點卡片進該模組
- [x] 家計簿摘要只算家庭共用＋自己的個人帳（別人的個人帳一律排除）；上鎖模組摘要卡只寫「已上鎖」、待處理只寫「家計簿有 2 筆待處理・已上鎖」＋解鎖
- [x] 「開始使用」全部完成後自動收起
- 需實機：今天頁捲動與卡片點擊手感

**底部分頁與導覽**（#63，`app/(tabs)/_layout.tsx`、`components/ModuleTabBar.tsx`、`ModuleHeader` 分段）
- [x] 底部固定 5 格：今天／物品／來人（正中間）／採購／家計簿；未開啟的模組由家庭計劃 → 車輛 → 生活資訊補位（沒開倉管時物品、採購也由其他模組補位）
- [x] 原「位置」分頁移除；物品頁頂部「全部／依位置／快用完」，位置管理（新增、子位置、編輯、刪除、快速加入空間）在依位置檢視，物品列在所在位置底下、未指定位置另列
- [x] 家計簿、家庭計劃、車輛、生活資訊的子頁改為頁首分段切換，不再各自一組底部分頁；模組選單（標題下拉）保留，作為進其他模組與「家庭與設定、通知」的入口
- [x] 開 App 進「今天」；停用模組的畫面導回今天；倉管停用時今天頁照常
- [x] 深層連結全部可開（網址不變）：`/home`、`/due?filter=…`、`/shopping?action=…`、`/scan`、`/used-up`、`/ledger`、`/ledger/bills?pay=…`、`/ledger/budget`、`/ledger/report`、`/plans`、`/plans/todos`、`/plans/meals`、`/plans/goals`、`/vehicle?action=…`、`/vehicle/booking`、`/vehicle/insurance`、`/vehicle/stats`、`/life`、`/life/transit`、`/life/settings`、`/life/suspension`、`/life/invoice`、`/life/oil`、`/anniversaries`、`/polls`、`/notifications`、`/circles`、`/contacts`、`/history`；舊 `/locations` 導到依位置
- 需實機：分頁切換手感、Android 返回鍵（底部分頁依瀏覽紀錄返回）、桌面小工具與推播點開

**主動提醒**（#109，今天頁頂端與「來人」面板）→ 建議只在手機上產生，設定只存裝置
- [x] 今天頁頂端「建議」最多 3 張、依急迫度排序；「來人」面板空白時顯示
- [x] 低庫存 → 「加入採購」一鍵加入，提示列「已把「牛奶」加入採購清單・復原」，復原後建議回來
- [x] 到期「標記用掉／丟棄」、保養「記保養」、待辦「完成」、車輛「新增保養行程」皆走 mutations 並可復原；生活提醒的寫入先經確認面板
- [x] 「稍後」：今晚／明天再提醒、不用了、不要再提醒這類（可在通知設定恢復）
- [x] 上鎖模組只寫「家計簿有 1 則建議・已上鎖」並可解鎖
- [x] 通知設定「主動建議」：每類顯示／推播、每天最多推播 1／3／5 則、勿擾時段；預設不推播
- 需實機：建議推播（每日上限、勿擾延後、稍後提醒到時間推播、上鎖模組通用文字）

**家庭成員**（Members）→ members、invitations → Membership、Invitation
- [ ] 邀請碼排除易混淆字元，重新產生後舊碼立即失效
- [ ] 降級、移除、離開時，若會使管理者為 0 則阻擋並說明
- [ ] 移除成員可在 10 分鐘內復原

**家人共用金鑰**（KeyShare，`/key-share`，#93）→ 本機加密區 `keyshare`／`keyshare.in` → KeyShare、KeyShareGrant
- [x] 每把自備金鑰（TDX、氣象署、Open-Meteo、線上模型、解鎖碼）有「分享給家人」開關（預設關），開啟前 ConfirmDialog 說明額度費用、移除後換金鑰、家人看不到內容；開關後提示列可復原
- [x] 家人只看到「由 爸爸 分享」；還沒收到時顯示「等待 爸爸 的裝置分享」；每台可關「使用家人分享的金鑰」，自己的金鑰優先
- [x] 停止分享或清除金鑰 → 家人裝置刪除副本；移除成員或裝置後提醒到服務商後台換新金鑰（附連結），被移除的裝置收不到之後的版本
- [x] 家庭金鑰、個人帳金鑰、同步權杖不在清單內

**親友圈**（Circles，`/circles`、`/circles/[id]`、物品頁「親友圈」，#95）→ 本機加密區 `circles`、圈快取 `circle.cache` → CircleListing、CircleLoan
- [x] 建立親友圈（名稱、我家暱稱）、出示邀請 QR（15 分鐘、一次性）、加入（貼上或掃描）後出示回覆碼、邀請者收下回覆碼；新成員由邀請者轉發給其他家庭
- [x] 物品頁「分享到親友圈」（可借；選圈、備註；只分享名稱、狀態、備註）、停止分享可復原、借出中顯示「借給 李家」
- [x] 圈內可借的物品 → 申請借用（歸還日、留言）可復原；物主同意／借出／婉拒／確認歸還；申請者看到狀態（已申請、已同意、借出中、已逾期、已歸還），可左滑取消
- [x] 成員左滑封鎖（本機隱藏）／移出（ConfirmDialog，換圈金鑰）；清除快取；退出（ConfirmDialog）
- [x] 沒有同步管道的家庭可加入瀏覽，畫面說明不能申請
- [x] 邀請碼與回覆碼是敏感畫面（FLAG_SECURE；App 鎖「只在敏感畫面」時先解鎖）（#112）
- [x] 親友圈屬於倉管模組：倉管上鎖時要驗證、倉管停用時不能進（#112）
- [x] 借用提醒：借出／借入到期前 1 天起（含逾期）、別家申請，進通知中心（類別「親友借用」）與倉管首頁「親友借用」；物品／設備頁上方「借給 王家・12/5 到期」（#112）
- [ ] 可送、徵求、合購（後續）

**來人啊的互動幽默**（#113，`@home/shared` ai/persona；設定 → 助手設定 → 管家語氣）
- [x] 桌面名稱改「來人啊」（`app.json` `expo.name`）；Play 名稱、`APP_NAME`、法律文件、網頁版標題不變
- [x] 開「來人」面板先打招呼，輪替不重複、依時段變化、連續開啟縮短為「在。」、可自訂家用口頭禪；語音叫出來（喚醒詞、按住中間按鈕、`lairen://ask?voice=1`）先念招呼再聆聽
- [x] 確認卡、查庫存、聽不懂、外部指令的開頭一句用管家口吻（內建規則、Gemini Nano、線上模型都一樣）；記帳後分類預算用了八成以上提醒
- [x] 嚴肅情境（錯誤、刪除、防詐、金鑰與安全、上鎖、送出同意）不出幽默句；Toast 照品牌規範；不用 emoji
- [x] 「管家語氣」開關（預設開）與稱呼（您、主子、老爺、夫人、暱稱），只存在這台裝置
- 需實機：「Hey Google，打開來人啊」、語音招呼播放（系統文字轉語音、台灣中文語音）、念完自動聆聽

**連結指令**（#110，`lairen://`；設定 → 進階 → 連結指令）
- [x] `ask?text=`（含 `voice=1` 直接聆聽、`photo=1` 開相機）、`record?text=`、`add-shopping?item=&qty=&unit=`、`search?q=`、`open/<家計簿 ledger、物品 items、採購 shopping、計劃 plans、車輛 vehicle、生活資訊 life、通訊錄 contacts（#106 起開啟通訊錄）>`、`life/<weather、air、oil、invoice、suspension、transit、holiday>`；App Links 形式（https 路徑）同一套解析
- [x] 一律只帶入：寫入類產生確認卡並標示「來自其他 App 的指令」；惡意或不認得的參數整個拒絕，只顯示原因
- [x] 長度上限、去除控制字元、不接受金鑰與同步設定類參數；上鎖模組先解鎖；個人帳不能由外部開啟
- [x] 長按圖示捷徑：記一筆、加入採購、問來人、拍照記帳
- [x] 說明頁列出所有指令與範例，可複製；日誌只記指令類型
- 需實機：`adb shell am start -d "lairen://ask?text=衛生紙還剩幾包"`、各指令、長按圖示捷徑、`lairen://ask?voice=1`

**「來人」統一入口**（#107，`features/Lairen.tsx`、`data/lairen.ts`；取代助手分頁與重複入口）
- [x] 底部分頁（#63 全 App 統一）正中間「來人」按鈕：點一下開半頁面板、按住直接說話；物品頁與設備頁頁首「問來人」
- [x] 萬用輸入列即時分區：快速指令（`QUICK_COMMANDS`，與 #108 共用）、搜尋結果（物品、設備、共用帳目、行程、車輛；本機搜尋）、問來人（本機 Gemini → 線上模型 → 內建規則）、最近（本機，長按釘選）
- [x] 輸入分流：看得懂的指令「問來人」排第一；有搜尋結果時搜尋排第一
- [x] 情境感知：家計簿 → 記一筆、車輛 → 加油、物品頁 → 問這個物品；情境標籤可移除
- [x] AI 確認卡在面板內確認寫入（mutations），面板內提示列完成式＋「復原」；「全頁對話」開 /assistant（同一份對話）
- [x] 入口整併：喚醒詞、分享進來（ShareIn）、掃描「改用收據辨識」、補登採購的收據照片、桌面小工具（`/ask?action=photo|type`）都開同一面板；移除模組選單的「助手」
- [x] 模組上鎖：上鎖模組不出現在搜尋結果、快速指令與最近指令；AI 回答涉及時先要求解鎖；個人帳不出現在搜尋
- [x] 對話方式呈現：來人的招呼與回覆在左（頭像＋泡泡）、自己說的在右；物品頁情境建議像快速回覆接在招呼下面；快速指令、最近、建議收進輸入列左邊的「選單」鈕（固定在輸入列上方），打字時只顯示即時的問來人、搜尋結果與符合的快速指令
- [x] 相機與語音鈕放在輸入框上（左相機、右麥克風），全頁對話一致
- 需實機：按住中間按鈕語音輸入、喚醒詞開面板、分享進來開面板、桌面小工具開面板、鍵盤與半頁面板的高度

**AI 助手意圖**（#108，`@home/shared` ai/intentCatalog、ai/intentRules）
- [x] 內建規則補記一筆、車輛、行程、用餐確認、繳費、生活資訊、聯絡、開畫面、親友圈借用、小工具；每個意圖 ≥5 正例＋易混淆反例（單元測試）
- [x] Gemini Nano 與線上模型共用同一份系統指令與 schema，poc IntentSchema.kt／Prompts.kt 同步；`parseIntentJson` 相容舊輸出
- [x] 寫入類產生確認卡，確認後經 mutations 寫入，Toast 可復原；生活資訊只讀快取回答
- [x] 上鎖模組先要求解鎖；個人帳預設不讀、明說才記
- [x] unknown 列出能做的事；快速指令來源與 #107 共用
- 需實機：Gemini Nano 對新意圖的判斷（新系統指令長度）、生活資訊快取回答

**模組切換**（Modules）→ modules → HouseholdModule
- [ ] 所有模組（含居家倉管）可停用，但至少保留一個模組；停用模組不刪資料，重新啟用資料仍在（#37）

**模組上鎖**（Security → 模組上鎖，#94；設定只存在裝置）
- [x] 每個模組（倉管、家計簿、家庭計劃、車輛、生活資訊）與助手各自開關「進入時需要驗證」；個人帳維持原有獨立鎖
- [x] 驗證用指紋／臉部／手機密碼或 App 內 PIN（4–6 碼、加密區只存雜湊＋鹽、錯 5 次冷卻 30 秒並逐次加倍）；兩者都沒有不能開；關閉上鎖、改逾時、變更或移除 PIN 前先驗證
- [x] 解鎖有效時間與 App 鎖共用（1／5／15 分鐘或直到離開 App），背景超過就重新上鎖
- [x] 上鎖未解鎖時：模組選單摘要「已上鎖」、待處理只寫「家計簿有 2 筆待處理」、助手先要求解鎖、生活資訊今天頁不列該模組內容
- [x] 推播改通用文字、桌面小工具「已上鎖・點開解鎖」、上鎖模組開啟 FLAG_SECURE
- [x] 忘記 PIN：裝置驗證後清除；都不能用時說明只能清除 App 資料
**使用聲明與關於**（#90）→ `/consent`、`/legal/[doc]`、`/legal/licenses` → 同意紀錄只在裝置（`legal.consent`）
- [x] 首次開啟先顯示使用聲明（重點條列＋全文連結＋「我已閱讀並同意」），沒勾不能繼續；不同意停在該頁並說明
- [x] 未同意時開首次設定、加入家庭或任何模組都回到使用聲明；可以看全文與回報問題
- [x] 同意紀錄只存在裝置（版本＋時間），不寫變更紀錄、不同步；離開家庭後不再要求同意
- [x] 文件主版本更新時下次開啟再提示同意（標示哪份已更新），小修正不提示
- [x] 家庭與設定 → 關於：服務條款、隱私權政策、開放原始碼授權（可搜尋、點開全文、公開資料來源與授權）、程式授權（中文說明＋英文全文）
- 需實機：Android 返回鍵在使用聲明頁的行為、長文件捲動與字級放大、外部連結開啟瀏覽器


**使用教學**（#144，`/guides`、`/guides/[id]`；`@home/shared` guides、`app/src/features/useGuides.ts`、`GuideSheet.tsx`）
- [x] 家庭與設定 → 關於 →「使用教學」：依 AI 助手／生活資訊／同步與家人分組，每項顯示費用、約幾分鐘、設定狀態；模組沒開的教學不列
- [x] 家庭與設定改為頁內分頁＋分組設定清單（SettingsGroup／SettingsRow）：頁首家庭卡（名稱、你的角色、管理者可改名）固定在分頁上方；分頁「家人」成員與邀請、「同步」同步方式、「模組」模組開關、「其他」通知與安全、親友與聯絡人、說明與回饋、關於、離開家庭（`?tab=` 指定、`?setup=` 切到同步）；每列圖示＋標題＋說明＋箭頭，取代一整排外框按鈕
- [x] 生活資訊設定頁內分頁（底線式 TabBar：一般｜地點｜車班｜資料來源，`?tab=` 指定、`?source=` 自動切到資料來源），各分頁內為分組清單：今天頁（自訂今天頁、降雨提醒開關）、天氣地點（目前位置、地點清單、新增地點）、常用車班（清單、新增火車路線／公車站牌）、常用油品、資料來源（各自圖示＋狀態徽章）
- [x] 教學頁：摘要、費用與要準備的東西、編號步驟（官網按鈕名稱、可選取的指令）、資料送到哪裡、注意事項、最後整理日期、開啟官網、「前往設定」開到對應欄位
- [x] 欄位旁「怎麼申請？」：線上模型金鑰（依所選服務）、氣象署、TDX、Open-Meteo、家裡的伺服器、Google 雲端硬碟、手機條碼載具；BottomSheet 直接顯示步驟與注意事項（不換頁，避免被原本的面板蓋住）
- [x] 家人分享的金鑰算「已設定」並標示分享者；等待分享顯示「等待 ○○ 分享」；上鎖模組只顯示「已上鎖」
- [x] 首頁「開始使用」多一項「設定 AI 助手」，完成狀態在每台判斷、不同步
- [x] 教學不送出網路請求（e2e 檢查）
- 需實機：外部連結開瀏覽器、「前往設定」深層連結、深色模式、返回鍵、本機 Gemini 可用時 AI 任務自動完成；官網步驟與費用請擁有者對照修正

**第一次使用**（Onboarding、EmptyHome）→ households、invitations、onboarding → Household、Location、Item、OnboardingTask
- [ ] 建立路徑 5 步、加入路徑 2 步；物品與邀請可略過
- [ ] 範本建立第一層位置與數量 0 的物品；食品預設追蹤效期
- [ ] 首頁「開始使用」依完成狀態顯示，全部完成或隱藏後不再出現
- [ ] 每個空狀態說明「為什麼空」與「怎麼會有資料」

### 居家倉管

**首頁**（Main）→ #63 起改為跨模組「今天」（見「共用」）
- [x] 待補資料可就地補金額或效期，補完即從清單移除
- [x] 快速動作「用掉／記帳／加採購／掃描」：用掉開常用品項（近 30 天前 8 名＋搜尋），點一下用掉 1 個、可連點；記帳 3 步（記帳 → 金額 → 儲存）（#62）
- [x] 「庫存不足」列「加採購」一步寫入採購清單、Toast 可復原；「效期待補」2 件以上「一次補」：每列 +3／+7／+14 天／自訂、「全部」一次套用，補 3 件 4 步，同一 Mutation 可一次復原（#62）

**物品清單**（Items）→ items → Item、Batch、Asset、AssetDocument
- [ ] 搜尋名稱與標籤；耗材／設備分段切換
- [ ] 左滑露出編輯／刪除；刪除需確認，設備可改為丟棄並保留紀錄，皆可復原
- [x] 耗材每列 −／＋：「−」一步用掉 1 個基本單位（FEFO）、「＋」入庫 1 個（列入效期待補）；3 秒內連按合併成一筆（同一 operationId），Toast「已用掉 N 瓶鮮奶，剩 M 瓶」＋復原；用到 0 時 Toast 加「加進採購清單」（需點）；設備不顯示（#62）
- [x] 耗材左滑「加採購／編輯／刪除」；已在清單上提示「已在採購清單」（#62）
- [ ] 新增耗材可設定單位換算與初始庫存（換算預覽正確）；新增設備可拍三種保固憑證
- [ ] 類型建立後不可更改

**耗材詳情**（ItemDetail）→ items/{id}、transactions → Item、Batch、StockTransaction
- [ ] 單位切換（包／串／箱）顯示正確換算
- [ ] 使用時扣最早到期批次；異動紀錄標示來源（含 AI 對話）

**設備詳情**（AssetDetail）→ assets、events、schedules、documents → Asset、AssetEvent、MaintenanceSchedule、AssetDocument
- [ ] 「完成保養並記錄」新增事件並推算下次日期
- [ ] 必要憑證缺漏時顯示「缺 N 項」；照片僅家庭成員可存取
- [ ] 保固到期前 30 天通知並附憑證

**位置**（Locations）→ locations → Location；#63 起在物品頁「依位置」檢視（`features/LocationTree.tsx`），`/locations` 導到該檢視
- [ ] 最多 4 層；搬移時排除自己與子孫；同層名稱不重複
- [ ] 有子位置不能刪；有物品需選搬移目標；可復原

**採購清單**（Shopping）→ shopping-list、purchases → ShoppingListItem、Purchase、PurchaseLine、Batch、StockTransaction、LedgerEntry
- [ ] 低於安全存量自動加入且不重複
- [x] 輸入框上方建議 chips：快用完（低於安全存量且不在清單）、常買（近 60 天 ≥ 2 次），點了就加入、可復原；最多 8 個，只在本機計算（#62）
- [ ] 完成採購面板：只需確認數量；總額可留空（帳目標記待補）
- [ ] 一次寫入入庫、清單、帳目，提示列「復原」可整筆撤銷

**補登購買**（PurchaseAdd）→ purchases → 同上＋UnplannedReason
- [ ] 清單外品項必選非計畫原因；可加只記帳品項
- [ ] 確認頁列出所有連動結果

**掃描**（Scan）→ barcodes、products、invoices → ItemBarcode、Invoice、InvoiceLine、ProductAlias
- [ ] 已綁定條碼：入庫／用掉／加採購一次完成，支援連續掃描
- [ ] 新條碼可併到既有物品或建立新物品
- [ ] 發票自動配對、手動配對、記住對應；同發票號碼第二次掃描被擋下

**AI 助手**（Assistant）→ ai/intent、ai/confirm → Conversation、Message（SourceMessageId）
- [ ] 查詢類直接回答；寫入類一律產生待確認卡片，可修改欄位
- [ ] 缺必要欄位時阻擋並提示；取消不寫入任何資料
- [ ] 每則回覆標示引擎（本機／雲端）；本機不可用時自動改雲端

### 家計簿

**總覽**（Ledger）→ ledger、budgets → LedgerEntry、Budget
- [ ] 共用／個人分開，個人帳只有本人看得到
- [ ] 待補金額不計入合計，可直接補
- [x] 分類預算 ≥ 80% 黃、> 100% 紅並顯示超出金額
- [ ] 來自採購的帳目刪除時不影響庫存
- [x] 「＋」快速記帳（與倉管首頁「記帳」共用）：開啟即在金額、自訂數字鍵；分類、付款方式、共用／個人記住上次（只存在裝置，不同步、不寫變更紀錄）；最近 5 筆一鍵帶入可再改金額；日期預設今天、說明點「備註」才展開；儲存後可復原（#62）

**固定支出**（LedgerBills，#81）→ recurringBill、billPayment
- [x] 快到期（依順延後截止日）、本月待繳、全部清單（左滑編輯／暫停／刪除）；新增用 BottomSheet＋範本 chips（期間與金額可改）
- [x] 已繳：帶入金額（固定或上期，可改；沒有上期要求輸入）→ 記一筆支出＋繳費紀錄同一個 Mutation，提示列可復原；略過這期可復原
- [x] 截止日遇假日順延（辦公日曆）；沒有日曆資料時不順延並標示
- [x] 牌照稅、燃料費依車輛排氣量估算；連車輛的稅費已繳時同時記車輛稅費紀錄，車輛不重複提醒
- [x] 個人帳的固定支出只在本人裝置顯示與提醒（個人金鑰加密）
- [x] 家計簿總覽顯示本月固定支出合計與待繳數；今天頁「待繳費用」顯示快到期與逾期（逾期持續到已繳或略過）
- [x] 推播：前 7 天、前 1 天、逾期各一次（摘要時間），未來 14 天預排；主動提醒「繳費」一鍵標記已繳
- [ ] 實機：推播時間、逾期顯示

**報表**（LedgerReport）→ reports/ledger
- [x] 點長條切換月份，下方指標與分布同步
- [x] 提示由後端規則產生（大增分類、超支、非計畫購買）

**預算**（LedgerBudget）→ budgets
- [x] 建議值＝近 3 月平均取整 500；沿用上月；未儲存時顯示提示列

### 家庭計劃

**月曆**（Plans）→ plans → PlanEvent、PlanException、PlanCompletion
- [x] 成員篩選：選某人顯示他的＋全家的
- [x] 多天行程整段標示；重複項可只刪單次
- [x] 重複待辦逐次完成
- [x] #83 格子顯示活動短標題（最多 2 筆＋「+N」）、多天行程跨格色條、已完成淡化；長按格子新增那天的行程
- [x] #83 月曆／清單切換（清單：本月與之後 30 天，依日期分組）
- [x] #83 人事行政總處辦公日曆：國定假日名稱、補班、放假日假日色＋淡底、星期列日六假日色；沒有資料時只把週末當假日並顯示「假日資料未更新」；生活資訊沒開也會抓（一年 ≤ 2 次）
- [x] #83 連假提示列（≥ 3 天）；停班停課公告當天標「停班課」並可點開
- [ ] #83 實機：小螢幕（≤ 375pt）兩行標題可讀性、深色模式假日色對比、長按手感

**待辦**（PlanTodos）→ plans（kind=todo）
- [x] 逾期／今天／7 天內／之後／已完成分組
- [x] 完成重複待辦自動排下一次；左滑延到明天

**吃飯**（PlanMeals，#80 ①）→ mealCheck、mealHabit、mealSettings
- [x] 吃／晚到（選時間）／不吃人數；每人一筆、只回覆自己的；提示列可復原
- [x] 沒回覆時依習慣計入（家庭設定可關）；我的習慣依星期幾設定
- [x] 掌廚者看到「準備 N 人份、M 份留到幾點」；用餐設定（餐別、截止時間、掌廚成員）由管理者調整
- [x] 截止後仍可改並通知掌廚者；過了那天不能回覆
- [x] 今天頁卡片：人數＋自己一鍵回覆
- [x] 截止前 30 分鐘提醒未回覆者；主動提醒建議卡一鍵回覆
- [ ] 實機：推播內直接回答「吃／不吃」、提醒準時、小螢幕三顆按鈕寬度
- 晚餐轉盤（#65）尚未實作，份量連動略過

**出席調查**（Polls，#80 ②）→ poll、pollVote → PlanEvent
- [x] 發起：標題、選項（日期時段或自由文字）、截止、單／複選、待定、帶人數
- [x] 每人一筆回覆，結果全家可見（不提供匿名，畫面說明）；截止後不能改
- [x] 統計：複選、帶人數；最多人的選項建議採用
- [x] 採用 → 建立行程（參加者）並通知參加者；同一 Mutation，可復原
- [x] 發起人：提醒未回覆（每天一次）、延長截止、提前結束、左滑刪除（可復原）
- [ ] 實機：調查與採用通知推播、BottomSheet 鍵盤遮擋

**紀念日**（Anniversaries，#80 ③）→ anniversary
- [x] 新增／編輯：類型、國曆或農曆（閏月）、年份（幾歲／第幾年）、成員、提醒天數、禮物預算
- [x] 清單依下一次日期排序，顯示還有幾天與幾歲／第幾年；左滑刪除可復原
- [x] 家庭計劃月曆與清單標示
- [x] 加採購、記帳都經確認面板才寫入，可復原
- [x] 提前 N 天與當天提醒；主動提醒「紀念日快到」
- [ ] 實機：提醒推播時間（摘要時間）、農曆生日跨年

**同步到手機月曆**（CalendarSync，#80 ④）→ 裝置設定 `calsync.prefs`、對照表 `calsync.map.<家庭>`
- [x] 選擇要寫入的手機月曆；權限只在開啟時請求
- [x] 單向寫入行程（我的＋全家）、紀念日、預約採購、車輛預約；新增、修改、刪除同步更新；重複規則轉 RRULE
- [x] 對照表只存這台手機、不同步；每台各自開啟
- [x] 關閉時詢問是否刪除已寫入的事件；設定頁說明標題會存進月曆帳號
- [x] 選用：家庭計劃月曆顯示手機月曆行程（只讀）
- [x] 網頁版：匯出 .ics
- [ ] 實機：月曆權限、寫入後 Google 月曆雲端出現、修改刪除同步、顯示手機月曆行程

**目標**（PlanGoals）→ goals、deposits → SavingsGoal、SavingsDeposit、LedgerEntry
- [x] 每月需存與「落後」判斷正確；存入寫入家計簿轉帳（不計支出）

### 車輛管理

**總覽**（Vehicle）→ vehicles、records → Vehicle、VehicleRecord、LedgerEntry
- [x] 里程不可倒退，單次 > 5,000 km 需確認
- [x] 油耗只用加滿到加滿計算；保養項目先到為準、補登保養各自重新起算（#38）
- [x] 每筆紀錄同步記帳，刪除時一併刪除
- [x] 接下來：保單、保養項目、驗車、牌照稅、燃料費、保固依日期排序；快速里程可只打後幾碼（#38）

**保險**（VehicleInsurance）→ VehiclePolicy、VehicleClaim
- [x] 保單到期狀態、續保順延一年；保費記入家計簿「交通・保險」；舊的強制險到期移轉成保單（#38）

**調配**（VehicleBooking）→ VehicleBooking、BookingNote
- [x] 預約只要時間；重疊即時提示並建議下一個時段；保養停用、同一人同時段一台；家人只看得到誰、哪個時段（#38）

**統計**（VehicleStats）→ reports/vehicle/{id}
- [x] 每公里成本＝期間總花費 ÷ 里程；月均里程不含未滿月

### 生活資訊

**今天**（life/(tabs)/index）→ 本機快取（life.cache.*），不經 mutations
- [x] #102 天氣卡：大圖示（依天氣代碼：晴、多雲、陰、霧、毛毛雨、雨、大雨、雪、雷雨）＋溫度；下方一排「圖示＋數值＋小字標籤」：降雨、紫外線（今天最高＋等級文字）、空氣品質（AQI＋等級文字，推估）、風（m/s＋蒲福級）
- [x] #102 逐 3 小時與未來一週改用天氣圖示（標籤唸天氣文字）；降雨機率附傘圖示
- [x] #102 油價、車班、停班課、發票、回收卡片：彩色淡底圖示方塊＋粗體數值＋小字來源；油價漲跌用箭頭＋數字，不只靠顏色（油價頁同）
- [x] #102 等級顏色只用 danger／warning／caution／info（caution 文字用 `caution-strong`、淡底 `caution-tint`），淡底上文字對比兩種主題 ≥ 4.5:1
- [x] #102 每個圖示都有 accessibilityLabel（例「紫外線指數 7，高」）或標記為裝飾；數值與小字不重複唸
- [x] #102 e2e `life-icons.web.js`：無障礙標籤、淺色／深色截圖比對（可給基準資料夾逐像素比對，截圖不提交）
- [ ] #102 實機：TalkBack 唸法、小螢幕（≤ 360dp）四格指標換行、深色模式圖示清晰度；匯率、國道卡片尚未推出（之後沿用同一組 TileHeader）

### 通訊錄（#106）

**通訊錄**（contacts）→ Contact
- [x] 分類篩選（全部＋有聯絡人的分類：家人、親戚、醫療、學校、維修、物業、緊急、其他）
- [x] 點一下展開動作圖示列（撥號 tel:、簡訊 sms:、LINE、WhatsApp、Telegram、Messenger、Email，只顯示有填的）；地址、備註、連結、分享 vCard
- [x] 左滑編輯／刪除（SwipeRow）；刪除可復原；新增、編輯用 BottomSheet
- [x] 私人聯絡人只存在本人的個人帳（密文），家人看不到；家庭成員自動出現，聯絡方式本人填寫、預設不分享
- [x] 從手機聯絡人匯入：貼上 vCard（不要求 READ_CONTACTS）；設備／車輛／行程可連結；緊急聯絡人在今天頁一鍵撥號
- [x] 統一入口搜尋聯絡人、`lairen://open/contacts`、助手「打給陳師傅」「傳 LINE 給媽媽」；通訊錄獨立上鎖
- [x] e2e `contacts.web.js`：新增 → 動作列連結 → 家人裝置看到（私人看不到）、成員卡分享
- [ ] 實機：tel:／sms: 開撥號與簡訊 App、LINE／WhatsApp／Telegram／Messenger 已安裝與未安裝、Android 聯絡人 App 分享 vCard 文字、TalkBack 唸動作列

### 電子寵物（#147）

**寵物**（pet）→ Pet
- [x] 模組 `pet` 預設關閉、Admin 開關（開啟後提示列「前往」直接到 `/pet`）；今天頁寵物卡放在用餐卡之後、開始使用卡之前（自己的寵物＋一句狀態），點進 `/pet`；上鎖時只寫「已上鎖」
- [x] 領養與自訂用 BottomSheet：名字、習性（含台灣黑熊、石虎、穿山甲、台灣藍鵲、台灣獼猴、梅花鹿與「套用外型」）、身體、毛髮、耳朵、特徵、眼睛、嘴巴、尾巴、花紋、配件、顏色、背景（時段、季節、天氣、遠景、地面、擺設）；未解鎖的選項標示等級；儲存後 Toast 復原
- [x] 舞台：程式作圖、待機動作、10 種表情、3 個成長階段、天氣與季節動態、合成音效（可關）；點頭摸頭、點肚子搔癢；摸頭只有手形＋一點手腕，在頭頂淡入淡出
- [x] 生理需求（飢餓、清潔、精力、心情、健康）隨時間變化，照顧有效／效果小／沒效果／過量反效果；不顯示數值、寵物不說話，只由行為呈現；全家狀態影響照顧效果與下降速度
- [x] 健康歸零病倒（顯示剩餘小時），24 小時沒救回過世；過世後可重新領養，舊的進紀念冊
- [x] 家人的寵物點進去可以照顧（不能換配件）；領養後只能換配件與背景
- [x] 寵物頁不顯示等級資訊（升級、進化仍播慶祝動畫）；帶出門改為操作列的相機小按鈕
- [x] 舞台佔畫面高度一半；比 4:3 高時鏡頭跟著寵物左右平移
- [x] 舞台可左右拖曳環顧（360 度環景，場景原圖＋鏡像每 800 一圈無縫接續）；放手 6 秒或有互動時鏡頭回到寵物；拖曳不會誤觸摸頭
- [x] 自訂畫面未解鎖的選項只顯示鎖頭，不顯示等級
- [x] 互動改為遊戲式操作列（`PetActionBar`）：分頁圖示（互動／餵食／玩球／動作）＋道具托盤，點食物直接餵、點球直接丟，最愛食物有星星徽章；睡覺、音效、手的膚色為圖示鈕，文字只留小標籤
- [x] 經驗值與等級由家事紀錄推算（協作每人全額），顯示本週做了哪些家事與連續天數；升級、進化慶祝只播一次
- [x] 互動（摸頭、搔癢、擊掌、餵食 5 種＋最愛、洗澡、玩球 5 種、動作、睡覺）不影響狀態、不同步；不推播
- [x] 家人的寵物：縮圖、等級、這週家事件數
- [x] e2e `pet.web.js`：開啟模組 → 今天頁卡片 → 領養 → 互動 → 自訂背景與復原
- [x] 帶寵物出門（`/pet-ar`，從 `/pet`「帶出門」進入）：相機畫面疊上寵物（背景透明），點畫面放下、轉動手機寵物留在原地；大小 3 段；摸頭、擊掌、餵食（最愛）、丟球
- [x] 合照：拍照→預覽（照片＋寵物）→「存到相簿」（只寫入；網頁版提示不支援）／「重拍」
- [x] 散步：開始／結束、即時步數與分鐘；結束後記錄 PetWalk 並 Toast 復原；每 1000 步經驗值 +10、每天最多 30；離開畫面自動記錄；不支援計步或沒權限時提示
- [x] 記下這裡：概略定位→只存縣市與鄉鎮區在這台裝置；Toast 復原；`/pet` 顯示最近散步與出門紀念
- [x] e2e `pet.web.js`：AR 畫面畫出寵物、不畫背景、互動台詞、網頁版不支援計步
- [x] #156 互動改為手指操作：摸頭（頭上來回摸、摸著趴下）、搔癢（肚子上快速搓、翻肚）、餵食（拖食物到嘴邊咬三口）、洗澡（海綿搓到全身泡沫）、玩球（拖著甩出去，放手速度＝力道）、擊掌（點掌心連續三次；鳥點翅膀）
- [x] #156 玩球物理（`app/pet-stage/physics.js`）：重力、空氣阻力、彈跳摩擦轉成旋轉、滾動阻力；各球種與地面（草地、地毯、木地板）不同；撞到寵物彈開、狗空中接球、落地壓扁、飛出畫面箭頭；滾出擺設範圍會叼回
- [x] #156 動作教學：互動開始後沒碰就有白點示範；第一次打開寵物頁自動示範摸頭；互動分頁「示範摸頭」「示範搔癢」
- [x] #156 進行中的格子變「結束」（收手不記照顧）、其他格暫停；照顧完成才記（見 data-model）；提示顯示在舞台上方
- [x] #156 碰到寵物或互動中不捲動頁面（舞台攔截 touchstart，App 收 `grab`／`busy` 暫停 ScrollView）；震動用 expo-haptics；減少動態時沿用固定動作、不示範、不震
- [x] #156 帶出門的摸頭、擊掌、餵食、丟球也用手指（進行中按鈕變「結束」）
- [x] #156 e2e `pet.web.js`：第一次示範、摸頭手勢完成、餵食結束、甩球追回、AR 結束；單元測試 `petTouch.test.ts`（物理、放手速度、完成才記）
- [ ] #156 實機：ScrollView 與舞台手勢協調（上下捲動、左右環顧、搓肚子不被捲走）、震動強弱、各品種擊掌位置、小螢幕甩球手感、AR 手勢與放下寵物不衝突（需 `npx expo prebuild --clean` 重建 APK）
- [ ] 實機：WebView 動畫順暢度與耗電、音效（靜音模式）、TalkBack、減少動態效果
- [ ] 實機（帶寵物出門）：相機疊圖時寵物跟手機轉動的方向與比例（DeviceMotion 慣例）、合照位置是否與預覽一致、存到相簿、計步權限（體能活動）與步數、概略定位、WebView 透明背景

### Android 小工具（Widget）
- [ ] 一鍵用掉、勾選採購清單不開 App；記帳與加油以小視窗輸入
- [ ] 每次記錄後提供復原

## 6. 測試重點

- **後端**：每條「衍生規則」各一組單元測試（FEFO、自動加入清單、油耗、預算建議、重複規則、管理者保留、發票去重、位置循環）。
- **整合**：完成採購、掃發票、刪除位置搬移物品等複合動作需在單一交易內，並能整筆復原。
- **同步**：兩台裝置同時編輯同一物品、離線新增 10 筆後上線。
- **前端**：元件快照測試（兩種主題）；SwipeRow、BottomSheet 的手勢與鍵盤操作。

## 7. CLAUDE.md 草稿

```markdown
# 居家倉管

一家人共用的居家管理 App（React Native Expo + NestJS，全 TypeScript）。

## 必讀
- docs/data-model.md：資料模型與所有業務規則（以此為準）
- docs/handoff.md：API 清單、畫面對照、驗收條件
- 設計系統：app/src/theme/tokens.ts 與 app/src/components（來源：Claude 設計系統「居家倉管」）

## 規則
- 介面文字一律台灣繁體中文；按鈕用動詞，提示列用完成式並提供「復原」
- 顏色、字級、間距只能用 tokens，禁止寫死色碼
- 不使用「⋯」選單：清單項目用 SwipeRow（左滑編輯／刪除）
- 新增、編輯用 BottomSheet；刪除用 ConfirmDialog 或可復原的 Toast
- 所有查詢必須依 HouseholdId 過濾；個人帳目再依 OwnerUserId
- 刪除一律軟刪除；複合動作包在單一交易並記錄 operationId
- AI 產生的資料必須經使用者確認才寫入

## 指令
- app：`npx expo start`、`npm test`
- api：`npm run dev -w api`、`npm test -w api`

## 完成定義
- 對照 docs/handoff.md 該畫面的驗收條件全部打勾
- 新增的業務規則有單元測試
```

## 8. 給 Claude Code 的第一個任務（建議）

> 讀 docs/data-model.md 與 docs/handoff.md。建立 M0：monorepo 骨架、NestJS 專案（JWT 認證、Household／Membership／Invitation／HouseholdModule 的 Drizzle schema 與 migration、對應 API 與測試）、Expo 專案（依設計系統 tokens 產生 theme、實作 Button／BottomSheet／Toast／SwipeRow 四個元件、登入與建立／加入家庭畫面）。完成後列出未完成項目。
