# 開發進度

## M0 骨架（PR #1，已合併）

### 已完成
- monorepo（npm workspaces）：`packages/shared`、`api`、`app`
- **shared**：zod 驗證 schema（中文欄位錯誤）、邀請碼產生與驗證、管理者保留規則、模組 registry、API DTO 型別
- **api**（NestJS ＋ Drizzle ＋ PostgreSQL）
  - 認證：註冊、登入、refresh token 輪替（argon2、JWT access 15 分／refresh 30 天）
  - 家庭：建立（同交易建立 Admin 與模組預設）、改名、目前家庭
  - 邀請：6 碼、7 天、單次；重新產生舊碼立即失效；撤銷；預覽家庭名稱
  - 成員：列表、改角色、移除（10 分鐘內可復原）、離開；至少保留一位管理者
  - 模組：列表、開關（居家倉管不可停用、未開放模組不可啟用、僅管理者）
  - 同步：`GET /sync?since=` 依家庭過濾、含軟刪除；Socket.IO `/household` 即時通知
  - 錯誤：RFC 7807 格式
- **app**（Expo SDK 58 ＋ Expo Router）
  - `design/tokens.json` → `src/theme/tokens.ts` 產生器，淺色／深色主題
  - 元件：Button、BottomSheet、Toast（含復原）、SwipeRow（含同群組只展開一列）、FormField
  - 畫面：登入、註冊、開始設定、建立家庭（名稱 → 模組 → 邀請）、加入家庭（邀請碼 → 確認稱呼）、M0 首頁（成員即時同步、邀請面板、模組狀態、離開家庭）

### 驗證
- shared 8 項、api 15 項（整合測試，含 3 秒內即時通知）、app 14 項測試全數通過
- 兩個瀏覽器（淺色／深色）跑 `e2e/m0.web.js`：建立家庭 → 邀請 → 加入，另一端約 0.15 秒內看到新成員；左滑移除後被移除者回到開始設定，復原後恢復

### 尚未完成（移到 M1）
- App 端 SQLite 離線快取與待送佇列（目前同步資料只存在記憶體）
- 衝突處理（伺服器版優先並回傳兩版）
- 建立路徑的「選空間」「選常用物品」步驟、OnboardingTask
- 模組切換畫面（目前首頁只顯示狀態）、家庭成員獨立頁面
- 忘記密碼、Noto Sans TC 字型載入
- 實機測試（Android／iOS）：雲端環境無模擬器，需在本機以 Expo Go 驗證

## M1 倉管核心（PR #2）

### 已完成
- **shared**：位置樹規則（4 層、防循環、同層不重複、搬移目標）、單位換算與預覽、FEFO 分配、低庫存、設備憑證缺漏、保養推算、保固狀態、空間與物品範本
- **api**
  - 第一次使用：`POST /onboarding/templates`（空間 → 第一層位置；物品範本 → 數量 0 的品項，食品預設追蹤效期）、`POST /onboarding/quantities`（建立入庫批次，安全存量預設一半）、`GET/PATCH /onboarding/tasks`
  - 位置：樹狀 CRUD；有子位置不能刪；有物品需 `moveItemsTo`（單一交易）；10 分鐘內可復原
  - 物品：耗材／設備（類型建立後不可改）、單位換算、標籤搜尋、樂觀鎖（409 附伺服器版本）、軟刪除與復原
  - 庫存異動：In／Use／Discard／Adjust，Use 依 FEFO 跨批次扣量（共用 operationId），庫存不足 409，整筆復原，用戶端 id 冪等重送
  - 批次：補效期（ExpirySource）
  - 設備：事件（保養推算下次日期、更換耗材扣庫存並記錄 AssetEventId、丟棄／轉賣保留紀錄）、保養排程、保固憑證上傳（私有儲存＋1 小時簽章 URL）
  - 同步：倉管資料全數進入 `GET /sync`
- **app**
  - 離線：同步快照與待送佇列存在 SQLite（手機）／localStorage（網頁）；寫入先套用到本機，連線後依序送出；伺服器拒絕或衝突時提示並改用伺服器版本
  - 底部選單：首頁／物品／位置／家庭（採購、助手於 M2、M5 加入）
  - 開始設定：選空間、選常用物品；首頁「開始使用」清單與快速填數量
  - 首頁：庫存不足、效期待補（就地補）、即將到期、保養提醒、保固憑證待補（不顯示其他模組資料）
  - 物品清單：搜尋名稱與 #標籤、耗材／設備切換、左滑編輯／刪除（設備可改為丟棄）、新增面板（單位換算預覽、初始庫存、三種保固憑證拍照）
  - 耗材詳情：單位切換、用掉／入庫／丟棄／盤點、批次（先用標示、補效期）、異動紀錄（來源標示、10 分鐘內復原）
  - 設備詳情：完成保養並記錄、新增紀錄、保養排程、保固憑證（缺 N 項）、保固到期提示、刪除或改為丟棄
  - 位置：樹狀清單、子位置、改名與搬移、刪除時選搬移目標、復原、快速加入空間

### 驗證
- shared 21 項、api 21 項、app 18 項測試全數通過；網頁與 Android 打包成功
- `e2e/m1.web.js`（兩個瀏覽器）：完整開始設定 → 管理 20 項耗材＋1 項設備 → 上傳保固卡、完成保養 → FEFO 用掉與復原 → 位置刪除搬移 → **離線新增物品（待送佇列已存檔）→ 上線後另一位家人約 0.1 秒內看到** → 首頁補效期

### 與規格的差異（實作上的簡化）
- UnitConversion 以 JSON 存在 Item 上、Tag 以字串陣列存在 Item 上（同步與離線較單純）；Category 尚未實作，暫以標籤分類
- 縮圖與原圖相同（未做影像縮放）；檔案存在 API 伺服器本機資料夾，正式部署需改用物件儲存

### 尚未完成
- 保固到期前 30 天、保養到期的推播（M6 通知）
- 低於安全存量自動加入採購清單（M2）
- 憑證照片離線拍攝後排隊上傳（目前需連線）
- 實機測試（Android／iOS）

## M1.5a 本機優先（PR #3）

> 決策：不維護雲端伺服器、不保管使用者資料（設計見 `docs/sync-design.md`）。

### 已完成
- **shared**：變更紀錄（Op）、混合邏輯時鐘（HLC）、欄位層級「後寫者勝」套用、版本向量與缺少紀錄計算
- **app**
  - 變更紀錄存在 SQLite（手機）／localStorage（網頁），啟動時套用成畫面資料；寫入全部改為產生變更紀錄（`data/mutations.ts`）
  - 不需要帳號：安裝時產生裝置 id 與成員 id；開始設定改為在本機建立家庭（名稱與稱呼 → 模組 → 空間 → 常用物品）
  - 保固憑證照片存在本機（依內容雜湊命名）
  - 家庭頁：成員角色與移除（保留至少一位管理者）、模組開關、修改家庭名稱、離開家庭（清除本機資料）
  - 合併衝突提示：同時用掉造成負庫存 →首頁「庫存差異」一鍵補回；同時搬移造成位置循環 → 暫時放回最上層
  - 移除帳號登入、API 呼叫、即時連線、待送佇列

### 驗證
- shared 26 項（含 30 種亂序套用結果一致）、app 20 項（含兩台裝置同時用掉、同時修改不同欄位、同時搬移位置的合併）
- `e2e/local.web.js`：不啟動任何伺服器完成開始設定、20 項耗材＋1 項設備、憑證照片、保養、FEFO；重新整理後資料仍在；**沒有任何對外連線**
- 網頁與 Android 打包成功


## M1.5b＋c 家庭金鑰、QR 加入、家裡自架同步（PR #4）

### 已完成
- **shared**：AES-256-GCM 家庭金鑰加密（純 JS，手機與網頁通用）、邀請碼編碼（`homeinv1:`）、同步引擎（三種管道共用：拉取缺少的批次 → 解密套用 → 推送管道缺少的批次 → 照片依雜湊補齊）、中繼傳輸
- **relay**（取代舊的 `api/`）：Node 單檔服務＋WebSocket，只依裝置與流水號存放**密文**批次與照片；登記家庭可設管理密碼；權杖比對用常數時間；Dockerfile
- **app**
  - 建立家庭時產生家庭金鑰（只存在裝置上，不進變更紀錄）
  - 家庭頁「同步方式」：設定家裡的伺服器（網址＋管理密碼）、上次同步時間、立即同步、停止同步
  - 「邀請家人」：出示 QR Code（含家庭 id、名稱、金鑰、同步設定），也可改用文字分享
  - 「加入家人的家」：掃描 QR Code（網頁版貼上文字）→ 輸入稱呼 → 先取得家裡資料再加入
  - 自動同步：寫入後 0.8 秒、收到中繼通知、每 30 秒、回到前景、網路恢復時；狀態顯示即時同步／同步中／離線／失敗
  - 照片在中繼上加密保存，家人裝置下載後解密顯示

### 驗證
- shared 30 項、relay 4 項（兩台裝置分批同步、只拉缺少、照片、中繼上看不到明文、錯誤金鑰解不開、WebSocket 通知）、app 20 項
- `e2e/relay.web.js`（兩個瀏覽器經中繼）：A 設定伺服器（錯誤密碼被擋）→ 出示 QR → B 貼上邀請碼加入 → A 立即看到新成員 → B 看得到 A 的保固照片 → A 新增物品 B 約 1 秒內看到 → **B 離線時兩邊同時用掉 → 恢復後首頁出現「庫存差異」→ 補回後兩邊一致**
- Android 打包成功

### 尚未完成
- 管道 A：Google 雲端硬碟共用資料夾（需要你建立 Google Cloud 專案與 OAuth 用戶端）
- 管道 C：同網路直連（需要開發版建置與實機）

## M1.5f 同步收尾：移除成員換金鑰、快照（PR #5）

### 已完成
- **裝置金鑰**：每台裝置一組 X25519 金鑰，私鑰只在裝置；公鑰登記在成員資料
- **移除成員**（有設定同步時）：
  1. 產生新家庭金鑰（版本 +1）與新中繼權杖，分別包裝給其餘成員的每台裝置
  2. 以舊金鑰送出「移除＋包裝」，被移除者讀得到包裝但沒有私鑰解不開
  3. 中繼換權杖：舊權杖改為唯讀 30 天（讓其他成員取得新金鑰），之後失效
  4. 其他成員同步時自動解開並切換新金鑰；舊批次仍可用舊金鑰讀取
- 被移除者：首頁與家庭頁提示「已被移出」；之後的資料讀不到，寫入被中繼拒絕
- **中繼強化**：批次與照片寫入後不可覆寫（防止被破壞）、換權杖端點、唯讀舊權杖
- **快照**：累積 500 筆紀錄後由任一裝置上傳加密快照；新裝置加入時先載入快照，只拉之後的批次
- 邀請碼帶上金鑰版本與舊金鑰，換過金鑰的家庭新成員也讀得到舊資料

### 驗證
- shared 31 項（含包裝只有收件裝置解得開）、relay 6 項（換權杖後舊權杖不能寫、批次不可覆寫、快照只拉之後的 1 筆）、app 20 項
- `e2e/rotate.web.js`（三個瀏覽器）：爸爸、媽媽、房客加入 → 爸爸移除房客並換金鑰 → 媽媽自動換金鑰並收到新物品 → 房客收不到新物品、顯示已被移出、寫入送不出去
- 既有兩台裝置 E2E 仍通過；Android 打包成功

### 已知限制
- 被移除者手機上「既有」的資料無法收回
- 換權杖與被移除者同時操作時，若被移除者搶先換權杖，需要重新設定伺服器（自架情境風險低）

## M2 採購與家計簿（PR #6）

### 已完成
- **採購清單**（底部選單「採購」）：低於安全存量自動加入（不重複；不同裝置同時加入只顯示一筆）、手動新增（可連結既有物品）、點一下放進購物車、左滑編輯／刪除（可復原）
- **完成採購**：只需確認數量；發票總額可留空（帳目標記待補）；日期／商店／付款方式／歸屬沿用上次並收合為一行；一次寫入入庫、劃掉清單、家計簿支出，提示列「復原」整筆撤銷（清單項目回到購物車）
- **補登購買**：可混合清單內、清單外（必選非計畫原因：衝動／促銷囤貨／臨時需要／其他）與只記帳品項；確認頁列出所有連動結果；完成後可再補一筆或撤銷
- **金額待補**：首頁與家計簿都提示，可直接補上；不計入合計
- **載具**：在採購清單出示手機條碼（Code 39），格式驗證
- **模組切換**：首頁「居家倉管 ▾」→ 列出已啟用的模組
- **家計簿總覽**：月份切換、家庭共用／我的個人帳、支出／收入／結餘、分類、明細左滑編輯刪除、記一筆（支出／收入、分類、付款方式、共用或個人）；來自採購的帳目刪除不影響庫存
- **個人帳隱私**：個人帳以只存在本人裝置的個人金鑰加密後才寫入變更紀錄，同步到家人裝置也解不開

### 驗證
- shared 32 項、relay 6 項、app 25 項（自動加入不重複、兩台裝置同時加入、完成採購與整筆復原、補登非計畫原因、刪帳不影響庫存、個人帳在家人裝置解不開）
- `e2e/m2.web.js`：用掉衛生紙 → 自動加入清單 → 加入雞蛋與垃圾袋 → 完成採購 → 復原 → 再完成（金額待補）→ 首頁補金額 → 補登白米（促銷）與洋芋片（只記帳）→ 家計簿共用 NT$ 1,617、個人 NT$ 150 → 設定載具 → 經中繼同步給媽媽：看得到共用帳、看不到個人帳
- Android 打包成功

### 尚未完成
- 預算設定與報表（M4）；目前總覽只列分類金額
- 個人帳金鑰只在建立的那台裝置；同一人有第二台裝置時看不到自己的個人帳（之後以裝置金鑰轉交）

## M3 快速輸入（分支 m3-quick-input）

### 已完成
- **商品條碼**：首頁與採購清單「掃描」→ 相機連續掃描（網頁版貼上代碼）
  - 已綁定：底部面板選「入庫／用掉／加採購」＋數量與單位，一次確認；開啟「連續掃描」後直接掃下一個；提示列可復原
  - 新條碼：歸到現有物品（選「掃一次＝1 串」等單位，合併庫存）或建立新物品並綁定
  - 條碼家庭內唯一（以條碼決定 id，兩台裝置同時綁定會合併成一筆）
- **電子發票 QR**：解析左側 QR（字軌、民國日期、總額、賣方統編、品項；UTF-8 與 Base64 品名），品項沒讀完時提示掃右側 QR 接續
  - 依「賣方＋品名」自動配對物品與每件數量；未配對預設「只記帳・非計畫」；手動配對時可「記住這個對應」
  - 同一賣方的商店名稱自動帶入
  - 以發票號碼去重：已登錄的發票擋下並顯示登錄時間與登錄者
  - 確認後一次完成：入庫、劃掉採購清單、家計簿支出（金額＝發票總額）；提示列「復原」整筆撤銷（撤銷後可重新登錄）
- 手機條碼載具已於 M2 完成

### 驗證
- shared 36 項（發票解析、Base64 品名、右 QR、民國日期、EAN 檢查碼）、relay 6 項、app 27 項（發票配對入庫、金額＝總額、記住對應、重複擋下、復原後可再登錄、條碼同時綁定合併）
- `e2e/m3.web.js`：新條碼綁定衛生紙（1 串）→ 入庫 → 連續掃描用掉 → 掃發票（手動配對＋記住）→ 重複發票擋下 → 第二張發票同賣方自動配對、商店自動帶入、右 QR 接續 → 庫存 45 包、家計簿 NT$ 412；發票流程自動化約 1 秒（人工操作遠低於 30 秒）
- Android 打包成功

### 尚未完成
- **Android 桌面小工具**：已於 issue #32（分支 issue-32-widgets）實作，見文末
- Big5 品名：依掃描器轉出的文字使用；無法辨識時提示手動配對
- 兩台裝置「離線時」同時登錄同一張發票：發票本身會合併成一筆，但採購會各記一次，需在家計簿刪除重複的一筆
- 商品資料庫查名稱：目前手動輸入（不連外部服務）

## M4 其他模組（分支 m4-modules）

### 已完成
- **家計簿報表**：近 6 個月長條，點長條切換月份，指標（支出、較上月）、分類分布、提示同步；提示由 shared 規則產生（大增分類、超支、非計畫購買）
- **家計簿預算**：分類預算，建議值＝近 3 月平均取整 500；沿用上月；未儲存時顯示提示列；總覽預算條 ≥ 80% 黃、> 100% 紅並顯示超出金額
- **家庭計劃・月曆**：成員篩選（某人＋全家）、多天行程整段標示、重複（每週／每月／每年，月底自動取最後一天）、重複項刪除可選「只刪這一次」或「刪除所有重複」，皆可復原
- **家庭計劃・待辦**：逾期／今天／7 天內／之後／已完成分組；重複待辦逐次完成、自動排下一次；左滑延到明天
- **家庭計劃・目標**：每月需存＝剩餘 ÷ 剩餘月數，進度低於時間比例 90% 標示「落後」；存入寫入家計簿「儲蓄」轉帳（不計支出），復原一起撤銷；刪除目標後已存金額轉為「未分配」
- **車輛・總覽**：多車切換、里程更新（不可倒退，+5,000 km 需確認）、平均油耗（只用加滿到加滿，低於平均 90% 標紅）、今年花費、下次保養（里程或時間先到者）、牌照稅／燃料費（電動車免）／強制險／驗車提醒、快速記錄、紀錄篩選與左滑編輯／刪除
  - 每筆紀錄同步寫入家計簿「交通」支出，修改同步、刪除一併刪除；定期保養重設下次保養
- **車輛・統計**：近 6 個月總花費、每公里成本、平均油耗、月均里程（只算完整月份，以里程內插）、每月花費堆疊長條（點選看明細）、油耗趨勢、花費組成、自動提示（保養佔比、近 3 次偏低、季節差異、多車每公里成本比較）
- 隱私修正：個人帳的採購金額不再以明文存在共用紀錄

### 驗證
- shared 52 項（含重複規則、目標、油耗、保養、固定提醒、每公里成本與月均里程）、relay 6 項、app 38 項（計劃逐次完成／只刪單次／延到明天、存入轉帳與復原、車輛記帳連動、里程驗證、保養重設）
- `e2e/m4.web.js`：每週行程只刪本次（下週仍在）→ 每月待辦完成移到「之後」→ 目標存入 NT$ 10,000（每月需存 6,250）→ 新增車輛、4 筆加油（含未加滿）平均 10 km/L、7.5 標紅 → 定期保養重設 → 里程倒退擋下、+6,000 需確認 → 刪除保養紀錄（家計簿一併刪除）→ 統計與家計簿數字一致；無頁面錯誤
- Android 打包成功

### 已知限制
- 網頁版剛關閉面板的約 1 秒內左滑無反應（面板關閉動畫的遮罩），手機上不影響操作
- 提醒（保養、稅費、待辦）目前只顯示在畫面，推播於 M6 通知中心實作
- 車輛紀錄一律記入共用帳（不支援個人帳）

## M6 通知中心（分支 m6-notifications）

### 已完成
- **本機推導通知**：沒有伺服器，通知由家裡的資料即時算出：庫存不足、即將到期、設備保養、待辦、預算（≥ 80%／超支）、車輛（保養、牌照稅、燃料費、強制險、驗車）；停用的模組不通知
  - 每則有固定 key（例：到期以批次、待辦以「項目＋日期」、庫存不足以最後一次入庫），條件改變會產生新的一則，不會被舊的「略過」擋住
- **通知中心**：鈴鐺紅點與未讀數、依模組篩選（數字即時更新）、全部已讀
  - 每則一個主要動作：標記已用完（寫入庫存異動）、完成保養（推算下次日期）、完成待辦、查看清單／預算／車輛
  - 「明天再提醒」延到下次摘要時間、「略過」；主要動作、明天再提醒、略過都可復原
  - 已讀、略過等狀態是個人的（依成員同步，同一人換裝置也一致，不影響其他家人）
- **規則（家庭）**：每類「誰收到」（全家／負責人／管理者）與提前天數，只有管理者能改，改完下一次提醒即生效
- **偏好（個人）**：每類推播／每日摘要／關閉、勿擾時段（跨午夜）、摘要時間
- **推播**：`expo-notifications` 本機排程；推播類每則一個、摘要類合併成一則；勿擾內延到結束；已送出的不重送；點推播打開通知中心。網頁版只有通知中心

### 驗證
- shared 56 項（對象、狀態、勿擾跨午夜、摘要時間、推播計畫）、relay 6 項、app 46 項（推導、對象與規則生效、已讀／明天再提醒／略過復原、標記已用完與完成保養的復原、待辦）
- `e2e/m6.web.js`：鈴鐺 3 則未讀 → 模組篩選 → 完成待辦並復原 → 明天再提醒、略過、標記已用完各自復原 → 查看清單導頁 → 全部已讀後紅點消失 → 管理者改「誰收到」、勿擾時間格式驗證；無頁面錯誤
- Android 打包成功

### 尚未驗證（需實機）
- 推播權限、實際送達時間、勿擾延後、點推播開啟：雲端沒有模擬器，需要開發版或 EAS 建置在手機上測
- App 完全關閉時不會重算通知；推播依上次開啟時排定的時間送出（之後資料有變，下次開 App 才更新）

## M5 AI 助手（分支 m5-assistant）

### 決策
- 只用 **Android 上的 Gemini Nano**，不接雲端 Claude；沒有 Gemini 時用內建規則解析，兩者都不送出資料

### 已完成
- **意圖 schema**（`@home/shared` ai/intent，與 PoC 相同）：JSON 擷取、驗證（intent 合法、必要欄位、日期格式、不可為負），不合格一律不採用
- **原生模組 `app/modules/expo-local-ai`**（Kotlin，由 PoC 的 LocalGeminiEngine 移植）：狀態、下載（進度事件）、暖機、推論；`expo-build-properties` 把 minSdk 設為 26
- **內建規則解析**：中文數字、單位、金額、常見商店、相對日期（昨天、上週六、11/10），並以家裡現有物品與設備名稱比對；18 題測試集全對
- **路由**：本機 Gemini → 未下載、逾時 8 秒、錯誤、輸出不合格式時自動退回內建規則，並在訊息下方註明原因
- **助手頁**：所有模組底部選單最後一格「助手」；建議句、查庫存直接回答（數量、位置、安全存量、最早到期）
  - 採購、使用、丟棄、設備保養維修產生**確認卡片**：可改欄位、列出「確認後會：」的連動（入庫、劃掉清單、記帳、扣最早到期批次）；缺金額時欄位標紅、助手提示、卡片不關閉；取消不寫入
  - 寫入的異動、採購、設備紀錄、帳目都記錄 `sourceMessageId`
  - 分析類問題引導到報表頁；對話只存在這台裝置
  - 設定：Gemini 狀態與下載、解析方式（優先本機／只用內建規則）、清除對話
- 修正：設備保養維修的費用現在會同步記入家計簿「居家維護」

### 驗證
- shared 63 項（schema 驗證、18 題測試集在三個不同日期全對、物品名稱比對）、relay 6 項、app 53 項（路由：合格／格式錯／逾時／錯誤／未下載；查庫存；採購缺金額擋下、入庫＋劃清單＋記帳＋來源對話；使用與丟棄；設備費用記帳）
- `e2e/m5.web.js`（網頁版走內建規則）：底部「助手」→ 查庫存 → 使用確認寫入 → 採購缺金額擋下、補金額後寫入 → 丟棄取消 → 分析類與無關問題 → 重新整理後對話仍在 → 家計簿出現 NT$ 589；無頁面錯誤
- Android JS 打包成功；原生模組已被自動連結

### 尚未驗證（需實機）
雲端沒有 Android SDK，也連不到 Google Maven，原生模組**還沒編譯過**。實機測試步驟：
1. 支援 Gemini Nano 的 Android 手機（AICore；Pixel 10 系列效果最好）
2. 在 `app/` 執行 `npx expo run:android`（或 EAS 開發版建置）；Expo Go 不能載入原生模組
3. 助手 → ⚙：狀態顯示「可下載」時按「下載 Gemini Nano」，完成後顯示「可使用」
4. 送 18 題測試句，訊息下方應顯示「本機 Gemini・離線處理」；退回時會註明原因
5. 若編譯錯誤，多半是 `genai-prompt` beta 版 API 名稱變動，對照 PoC 修正 `ExpoLocalAiModule.kt`

## M1.5d 同步管道 A：Google 雲端硬碟（分支 m15d-gdrive）

### 已完成
- `@home/shared` `gdriveTransport`：家人共用一個資料夾；加密批次、快照、照片平放，只新增不覆寫；上傳中斷重送不重複；權杖過期自動更新一次再重試；列表分頁
- `prepareDriveFolder`：空資料夾寫入 `household.json`；別的家庭的資料夾、已有其他資料的資料夾拒絕
- App：`家庭 → 同步方式 → Google 雲端硬碟`：登入 Google → 建立新資料夾或貼上分享連結 → 開始同步；失敗時顯示原因，登入過期出現「重新登入 Google」
- 加入家庭：邀請碼是雲端硬碟時，先登入 Google 才能加入
- 移除成員：換金鑰後提醒到雲端硬碟取消分享
- 權杖只存在裝置；範圍用 `drive`（原因見 sync-design §5A）

### 驗證
- shared 69 項（含雲端硬碟 6 項：連結解析、資料夾標記、兩台裝置同步＋照片、重送不重複、權杖更新、快照保留）、relay 6 項、app 53 項
- `e2e/drive.web.js`：以模擬的 Google 雲端硬碟（攔截 googleapis 請求）跑兩台瀏覽器：A 建立資料夾並同步 → 檔案裡沒有明文 → B 用邀請碼加入 → A 看到新成員 → 權杖失效時顯示「重新登入 Google」；無頁面錯誤
- 既有 `e2e/relay.web.js` 回歸通過

### 需要你做
- 依 docs/sync-design.md §5A 建立 Google OAuth 用戶端，把 ID 填到 `app/app.json` → `expo.extra.google`
- 用真的 Google 帳號實測：登入、分享資料夾給家人、家人加入

## 線條圖示（分支 icons）

- 新增 `Icon` 元件（lucide-react-native，依 design/brand.md：24 格線、筆畫 1.8／小尺寸 2、圓角端點、顏色跟隨文字），以用途命名（`edit`、`delete`、`expiry`…），換圖只改 `components/Icon.tsx`
- 取代所有拿 emoji／符號字元當圖示的地方：底部選單、模組選單、頁首返回與操作、左滑動作、FAB、數量增減、勾選框、月份切換、連結箭頭、通知鈴鐺、車輛紀錄
- 新增圖示：物品列（耗材／設備）、帳目列與分類／付款方式、通知卡片與通知設定、模組清單、首頁各區塊標題、同步方式、空白狀態、按鈕（掃描、送出、新增）
- `Button`、`Chip`、`EmptyState`、`Section`、`Fab` 支援 `icon`；類別對應集中在 `features/icons.ts`
- 規則測試：src 內不得再用 emoji 或符號字元當圖示
- 驗證：app 54 項、shared 69 項測試通過；m4／m5／m6／relay 端到端回歸通過；成品庫網頁版已更新

## 品項圖示（分支 item-icons）

- `@home/shared` `itemIcon`：約 80 種家用品與家電的關鍵字對照（6 類），依名稱、再依標籤配對，最長關鍵字優先；配不到時耗材用箱子、設備用插頭；完全離線
- Item 新增 `icon` 欄位：新增／編輯物品時可展開挑選，挑過就不再自動換，也可改回「自動配對」
- 顯示位置：物品清單、物品頁、設備頁、首頁提醒、採購清單、填寫數量
- 修正：app 的 `tsconfig` 排除 `dist`（網頁打包檔被當成 JS 型別檢查，造成 tsc 堆疊溢位）
- 驗證：shared 73、app 55 項測試通過；挑圖示的端到端測試與 m4／m5／m6 回歸通過；成品庫網頁版已更新

## 用完再補登（分支 used-up）

- 平常不用記，用完了再補登：物品清單「用完了」、物品頁「用完了」、跟助手說「洗衣精上週用完了」
  - 可選「用完 1 個基本單位」（衛生紙一包一包報）或「全部用完」；日期可選今天、昨天、前天、一週前或自訂
  - 全部用完時歸零並加入採購清單（沿用上次買進的數量與單位）；復原一起撤銷（一般用掉自動加入的採購項目也一併撤銷）
- `@home/shared` `usage`：依買進與補登用完推估剩幾天（至少 2 次紀錄、7 天內為快用完、丟棄不算）；`StockTransaction.occurredOn` 記錄實際用完日
- 所有預估一律標示「推估」與依據：物品清單與物品頁「推估約 N 天後用完（依近 N 次紀錄）」、首頁「該補貨了」、通知「推估：衛生紙約 7 天後用完」＋「依近 N 次用完紀錄推算，實際可能不同」，主要動作「加入採購清單」
- 物品頁「用掉」改為次要的「用掉指定數量」，主要按鈕改「用完了」
- 驗證：shared 78、app 59 項測試通過；`e2e/usedup.web.js`（清單補登兩次 → 推估出現 → 物品頁全部用完 → 首頁與採購清單）與 m4／m5／m6／relay 回歸通過；成品庫網頁版已更新

## 線上模型、分享進 App、App 內拍照（分支 ai-online）

- 線上模型（自備 API 金鑰）：Google Gemini、Anthropic Claude、OpenAI、OpenAI 相容自訂網址；助手設定「測試並開啟」；金鑰只存在裝置
- 路由：本機 Gemini → 線上模型 → 內建規則；每則回覆標示用了哪個引擎、送出了什麼
- 分析類問題：先給使用者看要送出的彙總數字，同意才送
- App 內拍照：助手相機按鈕 → 收據帶入補登購買、效期標籤產生「補效期」卡片、商品給快速回覆
- 分享進 App：Android 分享選單（Gemini、智慧鏡頭、相機、相簿）→ 助手（`expo-share-intent`）
- 驗證：shared 84、app 65 項測試通過；`e2e/online.js`（以攔截模擬 Gemini：設定 → 文字解析 → 分析同意 → 收據照片 → 採購單）與 m4／m5／m6／used-up／item-icon 回歸通過
- 需要重新打包 APK 才能用分享與相機；成品庫網頁版無法連線上模型（成品庫限制對外連線）

## 紀錄與總覽（分支 history-views）

- 物品頁「紀錄」：全家異動紀錄（類型、成員篩選，自己 24 小時內左滑撤銷）、丟棄與替換（換新對應、使用時間、修理花費、丟掉耗材推估金額）
- 設備丟棄／轉賣可選「換成哪一台」；可恢復使用；物品清單不再顯示已丟棄的設備
- 到期總覽：效期、保養、保固依已過期／7 天內／30 天內分組（首頁卡片「全部」進入）
- 採購清單「已買」、通知「已處理」、儲蓄目標存入明細、物品頁條碼與發票品名管理
- 驗證：app 72 項、shared 84 項測試通過；`e2e/history.js` 與 m4／m5／m6／used-up／item-icon／online 回歸通過


## 採購紀錄、免費辨識、到期總覽入口（分支 purchase-records）

- 採購紀錄與入庫結果（預覽 https://claude.ai/artifact/4ikQ1nZeV2bACP8qbb4QUh）
  - `mutations.purchase` 記錄來源（發票、收據照片、補登、採購清單、助手）與原始品名；舊資料推算來源
  - `/purchase` 採購紀錄：搜尋商店／品項／發票號碼，篩選電子發票、待補金額、有只記帳品項，按月分組附月總額
  - `/purchase/[id]` 這次採購：完成式提示列（可復原）、抬頭、每項入庫位置與庫存前後、未填效期、採購清單已完成、設備保固；補效期（+3／+7／+14 天／自訂）、只記帳品項對應物品並入庫或不再詢問、修改金額或分類（開帳目編輯）、撤銷整筆（已用掉的數量會提示，撤銷後可在同一頁復原）
  - 掃發票、補登購買、完成採購、助手確認採購後直接開「這次採購」
  - 入口：採購頁「採購紀錄」、首頁「金額待補」、家計簿採購帳目、物品頁「購買紀錄」（單價長條圖、比平均、各店最低價、多久買一次推估）與「買進」異動
- 免費辨識
  - `@home/shared` `expiryFromText`、`looksLikeReceipt`、`receiptTextSystemPrompt`
  - 助手照片分層：讀 QR／條碼 → 手機上文字辨識（Android ML Kit 中文）→ 收據只送文字 → 最後才送照片（寬 768、JPEG 0.6）；回覆標示用了哪一層、送出了什麼
  - 新原生套件 `@react-native-ml-kit/text-recognition`，需要重新打包 APK
- 到期總覽入口：物品頁標題列「紀錄」旁加「到期」（有到期項目時顯示數字）
- 驗證：shared 103、app 86 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過
- 需要你在 Android 實機測：拍照、QR 讀取（電子發票左右 QR、商品條碼）、ML Kit 文字辨識（效期標籤、收據）、分享進 App

## Android 桌面小工具與全螢幕載具條碼（issue #32，分支 issue-32-widgets）

- 五個小工具（`react-native-android-widget` 0.26）：今日摘要＋快速動作（4×2）、採購清單（4×3，可捲動勾選）、賣場模式（4×4，清單＋載具條碼、切換成員、完成採購）、載具條碼（4×1）、掃描捷徑（1×1）；Android App Shortcuts：掃描、拍照問助手、採購清單
- 資料組裝純函式 `app/src/data/widgets.ts`（摘要數字與到期總覽／首頁一致，不含金額）；首頁「該補貨」抽成 `restockViews` 共用
- 寫入：小工具勾選走 `mutations.toggleShopping`；App 沒開時由 `localStore.commitLocal` 附加到本機變更紀錄
- 更新：App 寫入或同步後重畫；Android 每 30 分鐘更新
- 網頁版不載入小工具模組（`*.android.ts` 分檔，`app/index.ts` 進入點先登記背景工作再載入 expo-router）
- 新畫面：`/carrier` 全螢幕條碼（亮度最高，離開還原，可切換成員）、`/used-up` 選物品後用完補登；`/due?filter=`、`/assistant?action=photo|type`、`/shopping?action=add|checkout|carrier`
- 載具：設定時驗證格式（mutations 內）；新增「讓家人在賣場模式出示我的載具」（ShareCarrier）；採購頁載具面板加「全螢幕顯示」
- `@home/shared` code39：Code 39 編碼與 SVG（App 的 Barcode39 改用它），`isValidCarrier` 移到這裡
- 驗證：shared 109、app 100 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web`（網頁版不含小工具與亮度模組）通過；`npx expo export --platform android` JS 打包通過；`expo prebuild -p android` 產生 5 個 widget provider 與 shortcuts.xml
- 需要你在 Android 實機測：`npx expo prebuild -p android --clean` ＋ `./gradlew assembleRelease` 後加入五個小工具；勾選、切換成員、各按鈕開對應畫面、App 捷徑、條碼頁亮度與掃描
## 移除裝置時輪換個人帳金鑰（issue #45，分支 issue-45-personal-key-rotate，需統籌確認）

- `@home/shared` `personalKey`：`PersonalKeyRing`（依版本保存）、持有證明 `possessionProof`／`verifyPossession`、`planPersonalKeyRotation`（只封裝給本人其餘且有目前版本證明的裝置；不能移除目前這台或別人的裝置）、`receiveRotatedKeys`（依版本用前一版驗證 auth 才收下）
- App：家庭與設定 →「我的裝置」（`/devices`，已加進 READY_AREAS）：名稱、加入時間、最後同步；左滑「移除這台裝置」→ ConfirmDialog → 寫 `deviceRevoke`、從 `member.devices` 拿掉、`personalKeyGrant`（`member:recipient:vN`），新金鑰先存在這台的 `household.<id>`
- 工作階段：自動發布 `personalKeyProof`、收下新版金鑰；解密由新到舊逐把嘗試（舊帳目不重新加密）；被移除的裝置顯示「這台裝置已被移除」、不再登記公鑰／寫證明／轉交，也不顯示「加入我的另一台裝置」
- 金鑰明文不進變更紀錄、不經中繼；限制（被移除的裝置仍有家庭金鑰、惡意改造 App 的搶先偽造）見 docs/sync-design.md §4.2，待統籌確認是否另外換家庭金鑰
- 驗證：shared 200、app 156、relay 6 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過；新增 `e2e/personal-key-rotate.web.js`（中繼＋三個瀏覽器：爸爸手機移除平板 → 新個人帳平板解不開、舊帳仍可讀、手機都看得到、媽媽看不到；平板顯示已被移除；中繼上沒有 v1／v2 金鑰與備註明文）通過；`e2e/personal-key.web.js` 通過
- 需要你在實機測：兩台手機配對後在「我的裝置」移除其中一台，確認被移除的手機看不到之後的個人帳、其餘裝置看得到
## 移除裝置或成員時換家庭金鑰與同步權杖（issue #52，分支 issue-52-household-key-rotate，需統籌確認）

- `@home/shared` `householdKey`：`sealHouseholdKey`／`openHouseholdKey`（sealed box＋寄件裝置 static X25519，AAD 綁家庭 id、版本、輪換 id、收寄件裝置與公鑰）、`trustedSender`、`planHouseholdKeyRotation`、`receiveHouseholdKeys`（同版本多次輪換：中繼採用的優先，否則 rotation 較小的；輸的金鑰放 `alt` 只解密）、`revokedOpFilter`；同步引擎解密時也試 `altKeys`
- 中繼：`POST /rotate` 帶版本與輪換 id（compare-and-swap、409、重送同一次視為成功）、新增 `GET /rotation`；舊權杖寫入 403，只讀得到換權杖當下已有的批次，快照／照片／即時通知拒絕
- App：`mutations.rotateHouseholdKey`（移除裝置／移除成員／只換金鑰，同一個 operationId）；工作階段的 `pendingRotation`（先送出、再換權杖、才切換；離線下次自動完成）、收下新金鑰（舊權杖被拒時先收再重試）、被移除的裝置停止同步、忽略被移除裝置之後的紀錄並重算；「我的裝置」ConfirmDialog 選項「同時更換全家的同步金鑰（建議）」（預設勾選），換完列出收到新金鑰的裝置與需要重新配對的；首頁顯示「這台裝置已被移除」；同步狀態「已停止同步」
- 修好 `e2e/rotate.web.js`、`e2e/relay.web.js`（模組選單改版後改用網址開「家庭與設定」與物品頁、左滑距離），`personal-key-rotate.web.js` 取消勾選換全家金鑰只測個人帳
- 驗證：shared 276、app 182、relay 8 項測試通過；`npx tsc --noEmit`、`EXPO_OFFLINE=1 npx expo export --platform web` 通過；新增 `e2e/household-key-rotate.web.js`（中繼 8787＋三個瀏覽器、對 dist 跑：爸爸手機移除平板並換金鑰 → 平板顯示已被移除、停止同步、新物品送不出去、舊權杖直接寫中繼 403、看不到之後的共用物品；手機與媽媽雙向正常同步並換到 v2；中繼資料夾沒有金鑰、權杖、物品明文）通過；`rotate`、`relay`、`personal-key-rotate`、`personal-key` e2e 通過
- 安全設計與限制見 docs/sync-design.md §4.3（待統籌確認）
- 需要你在實機測：兩台手機＋一台平板經自架中繼，移除平板並換金鑰後平板停止同步、其餘裝置自動換金鑰；一台離線時移除，連線後自動完成；雲端硬碟管道換金鑰（需 OAuth 用戶端）
## 家庭計劃提醒推播：待辦、預約採購、車輛預約（issue #44，分支 issue-44-plan-push）

- `@home/shared` `planRemind`：`remindAt`（不提醒／準時／開始前 N 分鐘／前一天／前一天晚上，跨午夜）、`reminderBody`（「今天 10:00 採購・6 項」）、`planReminders`（待辦目前那一次、行程每次出現，14 天內）、`bookingReminders`（預約開始前 30 分鐘）、`upcomingPushes`（未來的先預排，勿擾延後、已送出／已處理／類別關閉不排）
- 推播計畫 `planDeliveries`：通知帶指定時刻（`at`）時準時單獨送（類別是每日摘要也一樣，關閉不送），`at: null`＝不提醒不推播；`PlannedPush.url` 點擊開對應畫面
- App：`PushScheduler` 合併目前通知與預排提醒（只排給這台裝置的成員：負責人、「全家」依「誰收到」、預約只給預約人）；點推播依網址開待辦（`/plans/todos?open=`，預約採購開即時清單）、月曆那天（`/plans?date=`）或調配
- 通知中心：有提醒的待辦到提醒時刻才出現、行程到提醒時刻出現且結束後消失、預約提醒只給預約人；未還車通知偵測到立即推播
- 通知設定新增「前一天晚上提醒時間」（預設 20:00）；家庭計劃提醒「開始前」可選 10／30／60 分鐘
- 修正：通知設定關閉勿擾後，讀回時被預設值 22:00–07:00 蓋掉
- 驗證：shared 208、app 159、relay 6 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過；新增 `e2e/plan-push.web.js`（預約週六 10:00 採購 → 假時鐘週六 09:59 沒有、10:00 出現「今天 10:00 採購・1 項」→ 完成）；`m6`、`modules`、`vehicle` e2e 通過
- 需要你在實機測：推播送達時間（前一天晚上、當天 10:00、勿擾延後）、App 關著時預排推播是否準時、點推播開待辦／預約採購清單／調配
## 生活資訊模組：天氣、車班、油價（issue #46，分支 issue-46-life-info）

- `@home/shared` life：資料來源常數 `LIFE_SOURCES`（正式網址、授權、官方限制、每日預算、查詢日期 2026-11-19）、統一請求排程器 `createLifeFetcher`（快取、預算 80% 停自動、去重、Retry-After／指數退避、連續失敗暫停 15 分鐘、離線與停用不發請求、手動 ≥ 60 秒）
- 解析：Open-Meteo Forecast、TDX 台鐵 v3／高鐵 v2 當日時刻（免金鑰）、公車到站（BYOK，`$select` 只取需要欄位）、TDX 權杖快取到過期前／401 才換、中油牌價（汽柴油零售 92／95／98／超柴）、氣象署特報（BYOK，寬鬆解析）
- 油價時程 `oilFetchDue`：週日 12:30 後抓一次、拿到整週不抓、週日沒抓到週一補抓（每週 ≤ 2 次）；近 8 週走勢只用每週結果累積
- 提醒規則 `lifeTips`／`weatherPushes`：降雨 ≥ 60% 改期、大雨強風防災物品、曬棉被、連續潮濕、寒流高溫、漲價前加油
- App：新模組 `life`（預設停用，主色 tokens `life*`）、`/life` 今天／車班／設定、`/life/oil`；設定、金鑰、快取只存在裝置（`life.settings`、`life.keys`）
- 連動：`mutations.reschedulePlan`、`mutations.rescheduleBooking`（按確認才寫、可復原）、防災物品與除濕盒加採購清單、曬棉被加待辦、行程建議出門時間與設提醒、車輛加油「依當週牌價估算」；推播沿用 #44 的 `PushScheduler`（早上預報算出、摘要時間送、同日不重送）
- 請求次數（假時鐘一週：每天開 App 5 次、車班頁 10 分鐘、小工具每 30 分鐘只讀快取；2 地點、2 路線、1 站牌）：免金鑰每天 天氣 10、TDX 時刻表 2（預算 20）、油價整週 2（週一首次開 App 1、週日 1）；BYOK 另加 公車 21／天、權杖 1／天
- 驗證：shared 239、app 165、relay 6 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過；新增 `e2e/life.web.js`（攔截模擬 API、不填金鑰 → 今天頁天氣與油價卡 → 降雨提醒改期 → 車班時刻表；天氣、台鐵、油價各只請求 1 次、沒帶權杖）；`modules` e2e 通過
- 需要你在實機測：Open-Meteo、TDX 非會員（不帶權杖是否可呼叫、50 次是否以 IP 計）、中油端點的實際連線與格式；網頁版 CORS；更新頻率與耗電；推播送達
## 生活資訊擴充：發票對獎、停班課、行事曆、回收警示、空品（issue #49，分支 issue-49-life-more）

- `@home/shared` life：`lottery`（中獎比對各獎項與增開六獎、期別／開獎日／領獎期間、開獎時程 `drawFetchDue`、RSS 解析）、`suspension`（全部縣市解析、狀態、排序、有／無公告 30 分鐘／6 小時、內容雜湊推播）、`calendar`（data.gov.tw 詮釋資料找 CSV、連假、補班、一年一次）、`recall`（寬鬆解析、正規化比對、不是這個）、`airQuality`（Open-Meteo AQI、等級、每日白天最高）；提醒規則新增空品、口罩、連假
- App：今天頁停班課橫幅、空品、中獎卡、回收警示卡；`/life/invoice`、`/life/suspension`；採購紀錄標示中獎；已領獎記家計簿收入（共用發票，確認後）；回收「丟棄全部」與「不是這個」；推播：中獎、領獎期限前 14 天、停班課新公告
- 停水停電：查不到可確認免申請的端點，設定頁標示尚未支援
- 請求次數（假時鐘兩個月，含三天颱風、颱風期間每 15 分鐘開 App）：天氣 335、空品 335、停班課 261（平常每天 3、颱風每天 29，預算 48）、回收 61（每天 1）、發票 1、行事曆 2（詮釋資料＋CSV）、油價 9
- 驗證：shared 260、app 169、relay 6 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過；新增 `e2e/life-more.web.js`（中獎卡 → 中獎發票 → 採購紀錄標示中獎 → 已領獎記收入；回收警示丟棄；停班課橫幅 → 縣市列表 → 防災物品加採購清單、當天預約改期）；`e2e/life.web.js` 通過
- 需要你在實機測：財政部 invoice.xml、人事總處停班課頁、data.gov.tw 詮釋資料與 CSV 編碼、食藥署資料集的實際連線與格式（樣本都是依文件整理）；網頁版 CORS
## 車輛管理改版：保險保單、保修項目、共用車調配（issue #38，分支 issue-38-vehicle）

- `@home/shared` `vehicleCare`：保單狀態與續保（`policyStatus`、`renewalDraft`、`currentPolicies`）、保養項目先到為準與「快到了」規則（`serviceItemStatus`）、保固、總覽「接下來」（`upcomingFor`）、舊資料移轉（`legacyVehicleDrafts`）、快速里程補位（`completeOdometer`）、預約驗證與空檔建議（`checkBooking`、`nextAvailable`、`bookingState`、`overdueForNext`）；車種新增機車
- mutations：`savePolicy`／`renewPolicy`／`deletePolicy`（保費＝車輛保險紀錄＋家計簿交通）、理賠、保養項目、`logService`（里程金額選填，沒填金額之後補）、`saveBooking`（備註用個人金鑰加密另存 bookingNote）、`cancelBooking`、`returnVehicle`、`migrateVehicles`、`vehicleTodo`／`completeVehicleTodo`；Session 新增 `sealPrivate`／`openPrivate`
- 畫面：車輛底部選單「總覽、保險、調配、統計」；總覽快捷（快速里程、補登保養、加油、預約用車）、現在誰在用、接下來（左滑轉成待辦）、保修（進度條）；保險頁（續保、理賠、歷年保單）；調配頁（週曆、這週清單、保養停用、已還車）；新增車輛可設共用車、保固、依車種勾保養項目
- 連動：通知中心（保單依自己的提醒天數、保養快到了、未還車只通知下一位）、到期總覽「車輛」、待辦完成時記支出、家庭計劃行程「預約用車」、助手「家用車 48500」開快速里程確認、桌面小工具「記里程」
- 舊資料移轉：開 App 自動把強制險到期轉成強制險保單、保養週期轉成「定期保養」項目（固定 id，舊欄位保留）
- 驗證：shared 193、app 151 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過；新增 `e2e/vehicle.web.js`（經中繼兩個瀏覽器：新增車 → 保單 → 續保；補登保養勾兩個項目；快速里程只打後三碼；媽媽預約和爸爸重疊被提示並套用建議時段，媽媽看不到爸爸的備註）；`e2e/m4.web.js` 改用補登保養與快速里程，`e2e/modules.web.js`、`e2e/m6.web.js` 通過
- 需要你在實機測：快速里程數字鍵盤手感、保單照片拍照、桌面小工具「記里程」連結、週曆在小螢幕的可讀性

## 模組選單統一、居家倉管可停用、模組關聯（issue #37，分支 issue-37-modules）

- 模組選單：所有模組（含居家倉管）頁首改用 `ModuleHeader`（名稱 ▾＋右側家庭名稱），切換改成 BottomSheet：已啟用模組附今日摘要（`app/src/data/modules.ts` `moduleSummaries`）、全家共用入口「家庭與設定」「通知」「助手」；移除 `/modules` 頁
- 居家倉管底部選單移除「家庭」（首頁、物品、採購、位置＋助手）；`(tabs)/family.tsx` 搬到全家共用 `/household`（加進 READY_AREAS），新增「通知設定」入口
- 居家倉管可停用：registry `required: false`；`checkModuleToggle(key, enable, enabledKeys)` 改成至少保留一個模組（`mutations.toggleModule` 內驗證）；`startModule`／`startRoute` 開 App 進上次使用的模組（`ui.lastModule`）；停用模組的畫面導回起始模組（`areaAllowed`）
- 首次設定：模組步驟不再標示核心、至少選一個；沒選居家倉管時略過空間與常用物品（共 3 步）；同步設定改導到 `/household?setup=`
- 預約採購：採購清單「預約」→ 家庭計劃待辦（SourceRef＝shopping）；待辦點開即時顯示清單、「買好了：完成採購」；完成採購時待辦一起打勾（同 operationId，撤銷採購一起取消），每週重複排下一次；採購清單顯示已預約橫幅
- 其他關聯：快用完「加到下次採購」、保養排程左滑「轉成待辦」、保固到期轉成待辦、行程「要準備的東西」加進採購清單；待辦顯示「來自…」，可點回來源（來源模組停用時只顯示文字）
- 驗證：shared 177、app 140 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過；新增 `e2e/modules.web.js`（底部選單沒有家庭、模組選單、停用居家倉管後家計簿與家庭計劃可用且重開回到上次模組、最後一個模組不能停用、預約週六採購 → 家庭計劃待辦 → 完成採購後排到下週）；`e2e/onboarding.web.js`、`e2e/local.web.js` 通過；其他 e2e 的「家庭」分頁改走模組選單 → 家庭與設定
- 留給 #38：車輛驗車／保養轉成待辦、完成時記支出
- 需要你在實機測：模組選單 BottomSheet 的手勢、重開 App 回到上次使用的模組

## 紀錄畫面依月份與日期分組＋期間篩選（issue #36，分支 issue-36-date-groups）

- `@home/shared` period：`dayTitle`（今天／昨天／M/D（週））、`monthTitle`、`groupByDay`、`groupByMonth`（筆數、金額、日期分組）、`periodRange`（本週週一起算、本月、上個月、自訂）、`filterByPeriod`、`periodText`、`taipeiDay`
- 共用元件 `MonthHeader`（網頁版吸頂）、`DayHeader`、`PeriodFilter`（全部期間、本週、本月、上個月、自訂期間 BottomSheet）
- 套用：採購紀錄、丟棄與替換（月份＋日期、期間）；異動紀錄、已買（加月份標題與期間）；通知已處理（日期）；存入明細、物品頁購買紀錄（月份）
- 驗證：shared 172、app 129 項測試通過（新增 `period.test.ts`：跨月、跨年、閏年、週一起算、時區）；`npx tsc --noEmit`、`npx expo export --platform web` 通過；新增 `e2e/records.web.js`（四張不同日期的假發票：月份與日期標題、本月／上個月／本週／自訂期間、異動紀錄與已買）通過；`invoice-match`、`onboarding`、`local`、`usedup`、`due` 通過
- 需要你在 Android 實機測：手機版月份標題不吸頂（只在網頁版吸頂），確認捲動時好不好讀；自訂期間輸入日期的鍵盤
## 發票配對：自動建議、整批快捷、可搜尋配對面板（issue #35，分支 issue-35-invoice-match）

- `@home/shared` invoiceMatch：`suggestMatch`（記住的對應 → 家裡物品名稱／別名 → 範本關鍵字，回傳建議物品與信心分數）、`parsePack`（x12包、10入、24瓶/箱、1.5kg）、`perUnitFor`、`rankItems`、`matchTemplate`、`guessNewItem`
- 登錄發票：摘要列（已配對／有建議／新品項）、整批快捷（全部套用建議、新品項都新增成物品、其餘只記帳）、每行建議 chip 一鍵套用、「＋ 新增『○○』」依範本推測單位、空間、效期
- 配對面板：搜尋框預填品名關鍵字；建議 → 最近買過 → 其他；最下方「新增物品」與「只記帳」
- 建議不自動寫入；按確認後 `mutations.saveInvoice` 一次寫入（新物品與採購同一個 operationId，撤銷整筆一起撤銷），套用過的對應記住（productAlias）
- Item 新增選填 `templateKey` 型別（首次設定已在寫）
- 驗證：shared 164、app 129 項測試通過（新增 `invoiceMatch.test.ts`，含 15 個以上真實發票品名）；`npx tsc --noEmit`、`npx expo export --platform web` 通過；新增 `e2e/invoice-match.web.js`（假發票 QR：建議、配對面板搜尋、整批快捷、新增物品、第二張自動配對）通過
- 需要你在 Android 實機測：用真的電子發票掃描，看建議是否合理（品名格式各家不同，可回報配錯的品名加進範本關鍵字）
## 首次設定：通用字眼、資料存取設定、72 項常用物品（issue #34，分支 issue-34-onboarding）

- 通用字眼：家庭名稱範例改「甜蜜的家」（畫面、單元測試、e2e、docs/sync-design.md 資料夾範例）；設計規範成員色範例與 Chip 預覽改「爸爸」（第 3 位改「奶奶」避免重複）、design-system.json 作者改「居家倉管」；docs 的實機型號改「Android 實機」
- 首次設定改 5 步：名稱 → 功能 → **資料存取設定** → 空間 → 物品
  - 資料存在哪裡（只存在這支手機／Google 雲端硬碟／家裡自架同步服務）；選後兩者完成後自動開家庭頁對應的同步設定（`/family?setup=drive|relay`，只帶一次）
  - 手機權限：相機、通知、相簿開關，開＝現在請求系統權限、被拒時自動關回並提示；網頁版只顯示說明（`app/src/data/permissions*.ts`）
  - AI：只在手機上處理（預設開）、允許線上模型（預設關）；兩個都關＝助手「只用內建規則」；助手設定新增「使用手機上的模型」開關
  - 選擇只存在裝置（`device.access`、`assistant.mode`、`onboarding.syncSetup`），不寫進變更紀錄（`app/src/data/access.ts`）
- 常用物品範本 15 → 72 項、9 組（`@home/shared` templates）：每項有基本單位、包裝換算、預設空間、是否追蹤效期、比對用關鍵字（給 #35 發票配對）；既有 key 不變（`battery-aa` 改名「電池（3 號）」並移到日用品）
- 畫面：搜尋框（名稱與關鍵字，忽略全半形）、每組「全選／取消全選」；預設勾 6 項
- 驗證：shared 124、app 123 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過；新增 `e2e/onboarding.web.js`（5 步、72 項、搜尋、整組全選、選雲端硬碟後開同步設定）、`e2e/local.web.js` 通過；其他 e2e 腳本加上第 3 步
- 需要你在 Android 實機測：資料存取設定的三個權限開關會跳出系統權限對話框，拒絕時開關自動關回
## 個人帳金鑰轉交給本人的其他裝置（分支 issue-26-personal-key-grant，#26，需統籌確認）

- `@home/shared` `personalKey`：sealed box（臨時 X25519＋HKDF＋AES-GCM）、配對碼 HMAC 證明、`planPersonalKeyGrants`、`receivePersonalKey`
- 家人頁「加入我的另一台裝置」QR（10 分鐘、一次）→ 新裝置沿用成員加入、寫 `deviceClaim` → 原本的裝置驗證後寫 `personalKeyGrant` → 新裝置解封存在 `household.<id>`
- 沒有配對碼證明的公鑰（例如家人登記到我名下）不封裝；金鑰明文與配對碼不進紀錄、不經中繼
- 驗證：shared 108、app 87、relay 6 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過；`e2e/personal-key.web.js`（爸爸手機＋平板＋媽媽三個瀏覽器經中繼：平板看得到爸爸個人帳、媽媽看不到、中繼資料夾沒有金鑰、配對碼與備註明文）通過
- 移除裝置時輪換個人帳金鑰：見 #45
- 需要你在實機測：兩台手機掃 QR 配對，確認個人帳出現
## 到期總覽左滑（分支 issue-25-due-swipe，#25）

- `/due` 清單改用 SwipeGroup／SwipeRow：效期「已用完／丟棄」（整批，只扣這一批）、保養「延後 7 天／略過這次」、保固「不再提醒」，提示列皆可復原
- mutations：`batchOut`、`postponeSchedule`、`skipSchedule`、`setScheduleDue`、`setWarrantyReminder`；`dueViews` 過濾 `warrantyReminderOff`
- 過期批次的「丟棄」按鈕改為只丟這一批（原本走 FEFO 可能扣到別批）
- 驗證：shared 103、app 89 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過；`e2e/due.web.js`（網頁版滑鼠拖曳左滑五種動作與復原）通過
## 照片辨識結果快取（分支 issue-24-photo-cache，#24）

- `app/src/data/photoCache.ts`：以內容雜湊（SHA-256）快取線上辨識結果，存在裝置 `ai.photoCache`，最多 50 筆、30 天過期，不同步
- `photoPipeline`：收據文字（第 3 層）與照片（第 4 層）送出前先查快取，命中標示「使用先前的辨識結果，沒有傳送資料」
- 助手設定「清除對話紀錄」一併清除快取
- 驗證：shared 103、app 90 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過
## 助手先用內建規則（分支 issue-23-rules-first，#23）

- `understand()` 順序改為 本機 Gemini → 內建規則 → 線上模型：規則有把握（`@home/shared` `ruleConfident`：意圖明確、必要欄位齊全）就不呼叫線上模型；看不懂或缺欄位才送；線上失敗退回規則並說明
- 助手設定與線上模型說明文字同步更新
- 驗證：shared 105、app 88、relay 6 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過
## 採購清單輸入自動連到物品（分支 issue-22-shopping-match，#22）

- 採購清單輸入框按「加入」或送出：與現有物品同名（忽略前後空白、全半形、英文大小寫）時自動帶 itemId 與基本單位，完成採購後入庫；不完全相同時維持建議清單
- 建議清單也改用同樣的正規化比對；重複判斷涵蓋同名的自由文字項目
- 比對規則 `app/src/data/shoppingMatch.ts`（`normalizeItemName`、`exactItemMatch`、`resolveShoppingInput`），單元測試 `app/__tests__/shoppingMatch.test.ts`
- 驗證：shared 103、app 92 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過

## 安全：機密加密保存、本機資料加密、備份排除、加密匯出（分支 issue-56-secrets-keystore，#56，需統籌確認）

- 金鑰階層：DEK（256-bit）存 expo-secure-store（Android Keystore 包裝）；機密以 DEK 加密存 SQLite vault 表，一般資料存 kv 表、變更紀錄存 ops.body（「標準」加密、「基本」明文）；格式 `enc1:<kid>:…`、AES-256-GCM、AAD 綁鍵名
- 機密區 `app/src/data/secrets.ts`（底層沿用 PR #54 介面 `secureCore.ts`／`secure.ts` 的 `makeSecure`）：裝置私鑰、`household.<id>`、`ai.online`、`life.keys`、`gdrive.auth`、購買憑證；`persist` 遇到機密鍵名丟錯；profile 拆成非機密部分＋`device.keys`／`device.personalKey`（`profileStore.ts`）
- 遷移：啟動時舊版明文機密「複製 → 讀回比對 → 刪明文」，資料背景就地轉換（compare-and-swap、每 200 筆一個交易），可中斷重試
- 安全等級欄位（#59 預留）：「基本／標準」可切換並就地轉換，「加強／最高」顯示之後開放
- 備份：`allowBackup=false`＋`plugins/withBackupRules.js`（雲端備份與裝置對裝置轉移都排除）
- 新畫面「家庭與設定 → 安全性」（`/security`）：安全等級、本機資料加密狀態、網頁版提醒與「記住自備金鑰」、加密匯出家庭金鑰（scrypt＋AES-GCM 備份碼，QR／分享）；「加入家庭」可貼上備份碼還原（同一位成員）
- 網頁版：不可匯出的 WebCrypto CryptoKey 存 IndexedDB、機密密文在 IndexedDB、localStorage 只剩密文、自備金鑰預設只存本次工作階段
- 離開家庭：刪除該家庭的機密、快照、變更紀錄
- e2e：新增 `e2e/storage-secrets.web.js`（localStorage／IndexedDB 不含機密明文、舊明文搬移、自備金鑰工作階段、加密匯出與還原、離開家庭清除）；既有 e2e 改用 `e2e/lib/local.js` 讀加密後的本機資料
- 需實機：Keystore、備份排除（`adb backup`／自動備份／裝置對裝置轉移）、換手機匯入加密備份、scrypt 與快照加密的速度、背景小工具讀取加密資料
## 安全：威脅模型、CI 與相依套件稽核、不外洩測試（分支 issue-58-security-ci，#58）

- `docs/security.md`：資產、威脅（遺失、備份、竊聽、惡意成員、中繼被入侵、惡意網址、套件植入、帳號外洩、機密寫進紀錄）與對應防護、營運（兩步驟驗證、權杖最小權限與更換步驟、repo 設定）；`SECURITY.md` 私下回報管道
- CI（`.github/workflows/ci.yml`）：`npm ci`、機密檢查、shared／relay／app 測試、tsc、網頁版建置、`npm audit --audit-level=high`；CodeQL、Dependabot 設定檔
- 相依套件：`zod` 3 → 4（high）、`vitest` 2 → 5（critical，開發用）；稽核 high 以上歸零
- 提交前檢查 `scripts/check-secrets.js`（`.githooks/pre-commit`，`npm run hooks:install`）；`.gitignore` 加金鑰檔、e2e 截圖；移除已提交的 `shots-due/` 截圖，e2e 截圖預設寫到系統暫存資料夾
- 中繼：每 IP 每分鐘請求上限（預設 1200）與權杖／管理密碼錯誤上限（預設 30），超過 429＋Retry-After；管理密碼改常數時間比較；App 端顯示「同步太頻繁，請稍後再試」
- 不外洩 e2e `e2e/no-leak.web.js`：完整走過建立家庭、個人帳、自備金鑰、中繼、第二台加入後，掃描變更紀錄、中繼資料夾、主控台
- 需要擁有者開啟：Dependabot alerts／security updates、secret scanning＋push protection、CodeQL（私人 repo 需 Advanced Security）、private vulnerability reporting、main 分支保護
## 生活資訊實際連線修正

- 實際連線驗證（2026-11-20）：天氣、空品、發票、辦公日曆、停班課可抓可解析
- 油價：中油 `牌價生效日期` 實際是 `1151116`（沒有分隔的民國日期），`normalizeDate` 補上；之前每次都解析失敗
- TDX 台鐵／高鐵時刻：不帶權杖回 401「Valid API Key Required」，改為需要 TDX 金鑰（與公車共用），沒有金鑰不發請求並提示
- 食品回收：資料集 62 的 json 匯出實際是 12 MB 以上的 ZIP，暫停抓取並列入「尚未支援」
- lifeFetcher：只讀快取不再參與去重（畫面讀快取與更新同時發生時，更新會被吞掉）；第一次同時讀取狀態共用同一次讀取（用量與失敗紀錄不再互相覆蓋）
- 驗證：shared 278、app 182 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過
## 車班重新設計（台鐵站點）

- 問題：台鐵只有 17 個常用站，且南港站碼錯（0990 實為松山，南港是 0980），沒有金鑰也查不到時刻
- 車站：改用臺鐵車站基本資料集（data.gov.tw 33425）的全部 244 個營業站（`@home/shared` life/traStations.ts，依縣市分組；不含調車場與「臺北-環島」虛擬站）；`searchStations` 台／臺不分
- 新增路線畫面（`features/RailSheet.tsx`）：起站／迄站兩格、對調、搜尋站名、依縣市挑站；選好起站自動跳到迄站
- 時刻來源：台鐵、高鐵都用 TDX 金鑰（曾試過免金鑰的臺鐵每日時刻表，依需求移除）；車站清單內建在程式，執行時不抓
- 重新產生車站清單：下載資料集 33425 的 JSON，依地址取縣市，產生 traStations.ts
- 驗證：shared 281、app 192 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過
## TDX 車班付費解鎖（解鎖機制，付款之後再接）

- 設定頁「TDX 車班」：自己的金鑰（免費）／供應商服務（付費）切換；自己的金鑰可測試連線、前往 TDX 註冊；供應商服務可輸入解鎖碼、顯示到期日與本月用量（約幾點）、移除解鎖（可復原）；「購買」按鈕先標示即將推出
- `@home/shared` life/entitlement.ts：解鎖碼簽發與驗證（Ed25519）、`resolveTdxAccess`、用量與點數估算；tdx.ts 的時刻表與公車改用同一套存取方式（自己的金鑰／供應商代理／不能查的原因）
- 目前 app.json 的公鑰是測試用；正式上架前用 `node app/scripts/unlock-code.js keygen` 產生正式金鑰並替換公鑰
- 尚未完成：供應商代理伺服器（驗證解鎖碼、帶供應商金鑰轉送 TDX、依 id 停用）、Google Play 付款
- 驗證：shared 291、app 195 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過
## 機密資料加密保存

- 新增 `app/src/data/secure.ts`（網頁）／`secure.native.ts`（expo-secure-store）與 `secureCore.ts`（舊明文自動搬移、讀不出來視為沒有資料）
- 改用加密保存：家庭金鑰 `household.<id>`、線上模型 `ai.online`、`life.keys`、`life.entitlement`、Google Drive 權杖
- 驗證：app 201 項測試通過（含搬移、讀寫失敗情境）；`npx tsc --noEmit`、`npx expo export --platform web` 通過
## 生活資訊設定頁重構（開放資料來源）

- 頁面改為三區：我的地點與常用（天氣地點、常用車班、常用油品）→ 通知 → 資料來源
- 「資料來源」合併原本的「選用金鑰」「今天已用請求」「資料來源與授權」：每個來源一列（狀態標籤＋今天用量），點進去看授權、限制、官方說明連結；氣象署授權碼與 TDX 車班（自己的金鑰／供應商服務）在明細裡設定
- 狀態判斷 `app/src/data/lifeSources.ts`（純函式，有單元測試）；畫面拆成 `features/lifeSettings/`（LocationSheet、BusSheet、SourcesSection、SourceSheet、CwaKeyForm、TdxPlanForm），設定頁由 217 行減為 107 行
- 驗證：app 204、shared 291 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過
## 付費開放資料平台共同規則

- 所有平台方會收費的開放資料來源都採兩種方式：使用者提供金鑰（免費）或訂閱線上平台；目前付費平台為 TDX
- `@home/shared` entitlement.ts 改為通用：`PAID_PLATFORMS` 登記、`resolveAccess`、多平台解鎖碼（v2，相容 v1）、各平台用量與計費估算、`accessModeOf`（相容舊 tdxMode）
- 訂閱代理路徑改為 `<subscriptionUrl>/<平台>/...`；app.json `tdxProviderUrl` 改為 `subscriptionUrl`
- 設定頁：資料來源明細的付費平台共用 `PlatformPlanForm`（模式切換、解鎖、用量），各平台只提供自己的金鑰表單（TDX：`TdxKeyForm`）
- 驗證：shared 296、app 204 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過
## 天氣與空品也由使用者選擇（Open-Meteo）

- Open-Meteo 登記為付費平台並有免費方案：免費（非商業，預設）／自己的商用金鑰（`MeteoKeyForm`，測試連線成功才儲存）／訂閱線上平台
- `@home/shared` openMeteo.ts：依使用方式改寫網址（商用主機加 apikey、訂閱走代理）；`fetchWeather`／`fetchAirQuality` 接受使用方式；`refreshLife` 的第 6 個參數改為 `{ rail, weather, air }`
- 設定頁「資料來源」天氣與空品合併為一列「天氣與空品」
- 商用端點依官方說明撰寫，尚未以實際金鑰驗證
- 驗證：shared 300、app 206 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過
## 油價漲跌

- 問題：漲跌只用手機自己每週抓到的牌價比較，新安裝要等第二週才看得到
- 中油 ListPriceWebService `getCPCMainProdListPrice_Historical`（prodid 1＝92、2＝95、3＝98、4＝柴油；1999 年至今，每種約 280 KB）：手機上的歷史不足兩週時補抓一次（失敗 7 天後再試），之後每週照常累積；週歷史保留 26 週
- `oilChanges`／`oilChangeText`／`lastOilChange`：今天頁油價卡與油價頁直接寫「下週汽油漲 0.2 元、柴油跌 0.1 元」或「下週不調整」，漲用警示色、跌用綠色；不調整時附「上次調整」日期與幅度
- 2026-11-22 實測：11/23 起汽柴油不調整；上次調整 09/14（95 漲 0.7、柴油漲 0.6）
- 驗證：shared 304、app 208 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過
## 產品名稱與 Logo

- 名稱改為「家說」（標語：一家人的生活助手）；`@home/shared` brand.ts 的 `APP_NAME`／`APP_TAGLINE` 為唯一來源，app.json `expo.name` 同步；「居家倉管」保留為庫存模組名稱
- Logo「家的對話」：門是對話框（先確認的助手）、右上圓點是生活資訊；`AppLogo` 元件（歡迎頁）、`app/assets/brand/logo.svg`
- `npm run gen:brand -w app`：從 tokens 產生 icon、自適應圖示前景／背景／單色、啟動畫面、favicon；app.json 加上 splash 設定
- 上架前建議到智慧財產局查詢「家說」商標
## 換日沒更新（週日還顯示週五）

- 原因：各畫面的「今天」在建立時算一次；分頁畫面常駐，App 在背景跨日後回來沒有重新計算；家庭計劃月曆的選取日也停在開啟當天
- `app/src/data/today.ts`：`useToday()`（回到前景、跨過台北午夜時更新）、`useFollowToday()`（選取日／月份停在舊的今天時跟著移動）
- 套用到家庭計劃（月曆、待辦、目標）、首頁、物品、採購、到期、歷史、採購紀錄、車輛、家計簿月份、油價、停班課與日期元件
- 驗證：app 211 項測試通過（含週五開啟、週日回到前景的情境）；`npx tsc --noEmit`、`npx expo export --platform web` 通過
## 改名「來人 AI」與管家 logo

- 名稱改為「來人 AI」（標語：喊一聲，家裡大小事就辦好）；只改 brand.ts 的 `APP_NAME`／`APP_TAGLINE` 與 app.json `expo.name`，AI 提示詞、Drive 資料夾名、小工具標籤自動跟著變（既有 Drive 資料夾不改名，用 folderId 連線不受影響）
- Logo 改為「單片眼鏡管家」：圓臉、八字翹鬍、燕尾服、金領結與單片眼鏡；不再使用房子／對話框
- `AppLogo` 匯出 `LOGO_PATHS`；`scripts/brand-assets.js` 重新產生 icon、自適應圖示、單色主題圖示、啟動畫面、favicon
- 上架前建議到智慧財產局查詢「來人 AI」商標
## 語音喚醒「來人啊」（模組 A 第一步）

- `@home/shared` ai/wake：`matchWakeWord`（句首喚醒詞、同音字、簡體、拼音，回傳後面的指令）、`isFillerOnly`、`WAKE_FOLLOW_UP_MS`
- 原生模組 `app/modules/expo-voice`：Android SpeechRecognizer（優先裝置端離線辨識），事件 start／partial／final／error／end；RECORD_AUDIO 權限
- `app/src/data/voice.ts`：喚醒聆聽迴圈、語音輸入、接續聆聽 5 秒、退避重試、前景／背景暫停（可注入原生層，單元測試）
- `app/src/features/voice.tsx`：`WakeListener` 掛在根版面，喚醒後開助手（`?q=` 直接送出、`?voice=1` 接續聆聽）；助手設定開關、輸入列麥克風鍵
- 尚未做：背景常駐喚醒（前景服務）、自訂喚醒詞引擎（Porcupine／openWakeWord）、台語辨識；需實機驗證辨識率與提示音
- 驗證：shared 309、app 218 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過；Kotlin 待 APK 建置驗證
## 生活資訊：自訂今天頁

- `@home/shared` life/layout：`LIFE_CARDS`、`lifeCards`（正規化順序、補新卡片）、`toggleLifeCard`、`moveLifeCard`、`lifeCardOn`、`mainLifeCards`、`LIFE_TIP_GROUPS`、`filterTips`；`LifeSettings.cards`／`hiddenTips`
- 今天頁依設定的順序與開關顯示卡片；新增「常用車班」卡（預設關）；右上「自訂」
- `CardsSheet`：開關、上移下移、提醒分組、恢復預設；設定頁「今天頁顯示」
- 驗證：shared 314、app 222 項測試通過；`npx tsc --noEmit`、`npx expo export --platform web` 通過
## 安全：App 鎖、畫面保護、自備金鑰防護、記錄遮罩、網路與邀請碼（#57，需統籌確認）

- 方案先在 issue #57 留言，詳細設計見 docs/security.md §8
- `@home/shared` security：`redact`、`maskSecret`、`isPrivateHost`、`checkUrlPolicy`、`hostOf`／`canSendKey`／`KEY_HOSTS`、`inviteFreshness`／`INVITE_QR_TTL_MS`／`countdownText`；`InvitePayload` 加 `exp`、`nonce`
- 「加強」等級：`app/src/data/dekStore.ts`（DEK 標準 `vault.dek` ↔ 加強 `vault.dek.auth`，寫入後讀回、`pendingLevel` 中斷可續、金鑰失效丟 `DekLostError` 不重建）；`secrets.setSecurityLevel` 支援往返、`setAppLock`、`resetAfterDekLost`
- App 鎖：`appLock.ts`（判斷純函式＋LocalAuthentication）、`features/AppLock.tsx`（`AppLockProvider` 包在 SessionProvider 外：先取 DEK、開 App 鎖定畫面、金鑰失效畫面；`useSensitiveScreen`、`useSecureScreen`、`SensitiveGate`）；設定在「安全性」
- FLAG_SECURE：邀請碼／配對碼、備份碼、線上模型設定、生活資訊金鑰、個人帳
- 自備金鑰：`boundHost` 主機白名單、換網址要重新輸入、只顯示末 4 碼、「顯示」先驗證、「刪除金鑰」、失敗訊息遮蔽；`http://` 只限私有網段並提示
- 網路：同步中繼網址同一套政策；`plugins/withNetworkSecurity.js`（預設禁止明文、只信任系統 CA、`extra.allowLanCleartext` 才放行）；relay/README.md 補「自架 TLS」
- 記錄：`errorLog.ts`（`installLogGuards`：正式版移除 log／info／debug、warn／error 遮蔽後輸出；全域錯誤擷取；記憶體 50 筆；「安全性 → 錯誤紀錄」預覽）；推播內容遮蔽
- 邀請：15 分鐘、一次性、倒數、自動換新；配對碼倒數
- 語音喚醒只用離線辨識（`requireOffline`、`isOnDeviceAvailable`），沒有就停用並說明；開啟前 ConfirmDialog；麥克風鍵沒有離線辨識時提示會送到語音服務
- 新增原生套件：`expo-local-authentication`、`expo-screen-capture`（來源與權限見 docs/security.md §8.10）
- 測試：shared `security.test.ts`（redact、私有網段、網址政策、主機白名單、邀請期限、生活資訊端點白名單）；app `dekStore.test.ts`（切換、中斷續做、金鑰失效）、`security57.test.ts`（App 鎖判斷、錯誤紀錄與 console 遮罩、主機白名單）、`networkSecurity.test.ts`、`secrets.test.ts`（加強往返）、`voice.test.ts`（離線喚醒）；e2e `e2e/security57.web.js`（BYOK 改網址需重新輸入、只顯示末 4 碼、錯誤紀錄預覽不含金鑰）
- 需實機：生物辨識（加強等級開 App、切換、更換指紋後的失效畫面）、FLAG_SECURE、背景自動上鎖、離線語音喚醒、`network_security_config`
- 審查修正（擁有者決定，PR #78）：`extra.allowLanCleartext` 預設 **true**（自架 NAS／家中中繼可用 `http://192.168.x.x`；App 內 `checkUrlPolicy` 強制 http 只限私有網段並在連線前提示，公網一律 HTTPS）；沒有 `exp` 的舊邀請碼 1.0 前接受（`TODO(1.0)` 起拒收）；`android.blockedPermissions` 移除 `READ_MEDIA_IMAGES`、`READ_MEDIA_VIDEO`，保留 `READ_EXTERNAL_STORAGE`（maxSdkVersion 32）；新增 `permissions.test.ts`
- 驗證：shared 370、app 278、relay 13；tsc、web 建置；e2e security57、storage-secrets 通過
## 相片：保固書、發票、收據可從相簿選取，移除不必要的相片權限（#79）

- 「從相簿選擇」（共用 `pickPhoto('library')`）：設備頁保固憑證、ItemSheet 新增設備的保固憑證（`PhotoLibraryLink`）、車輛保單照片；新增 `features/ReceiptPhoto.tsx`（縮圖＋拍照＋從相簿選擇）用在補登保養與一般車輛紀錄（加油／充電除外），收據照片雜湊寫進 `vehicleRecord.photo`（mutations `addRecord`／`updateRecord`／`logService`）
- 採購補登：「有收據嗎？」拍收據／從相簿選擇 → 交給助手的分層辨識（手機文字辨識 → 線上模型）→「開啟採購單確認」帶回補登頁逐項確認
- 掃發票：「從相簿選擇」→ `readInvoiceFromImage`（`scanFromURLAsync` 讀左右 QR）→ 既有 `parseInvoiceLeft` 發票確認；只有商品條碼照掃描處理；讀不到（或只有右側）提示並提供「改用收據辨識」
- 權限：`photoPermission.ts` `photoPermissionNeeded`——Android 13（API 33）以上不請求任何相片權限，首次設定「相片」開關只記錄偏好；12 以下請求 `READ_EXTERNAL_STORAGE`；`android.blockedPermissions` 移除 `READ_MEDIA_IMAGES`、`READ_MEDIA_VIDEO`（PR #78）
- 測試：`photoLibrary.test.ts`（權限依 Android 版本分流、模擬 `scanFromURLAsync` 從圖片讀發票 QR、車輛收據照片）、`permissions.test.ts`；e2e `e2e/photo-library.web.js`（setInputFiles；假 BarcodeDetector）
- 需實機：Android 13+ 與 12 以下各一台從相簿選照片、確認沒有跳出相片權限視窗；相簿裡的電子發票照片讀 QR（ML Kit）
- 驗證：shared 370、app 292、relay 13；tsc、web 建置；e2e photo-library、security57、storage-secrets、invoice-match、local、vehicle 通過
## 記錄速度（#62）

- `app/src/data/quick.ts`（純函式，寫入一律回傳 Mutation）
  - `quickStep`：物品清單「−」用掉 1 個基本單位（FEFO）、「＋」入庫 1 個（不填效期，列入效期待補）；3 秒內同一物品同一方向連按合併成同一個 operationId——上一筆軟刪除後改寫成累計數量的一筆（異動只增不改），紀錄上只有一筆「用掉 N 瓶」，復原一次撤銷全部；上一筆被復原或刪掉就不合併
  - `shouldOfferShopping`：用到 0、清單上沒有、這次也沒自動加入（低於安全存量）時，Toast 才出現「加進採購清單」（不自動加）
  - `addItemToShopping`：物品左滑「加採購」、首頁「庫存不足」列「加採購」、用到 0 的 Toast 共用；數量單位沿用上次買進；已在清單上提示「已在採購清單」
  - `shoppingSuggestions`：採購清單輸入框上方 chips——快用完（低於安全存量且不在清單）＋常買（近 60 天 ≥ 2 次採購，同一次採購算一次）；快用完排前面、最多 8 個；只在本機計算
  - `fillExpiries`：一次補效期，同一個 Mutation、同一個 operationId（記在批次的 `expiryOperationId`，不動批次原本的 operationId，採購整筆撤銷不受影響）；`revert` 一次還原（含順便開啟的效期追蹤）
  - `frequentUsed`：近 30 天用掉次數最多的 8 個耗材（只列有庫存的）
  - 快速記帳：`recentEntries`（最近 5 筆，相同內容只列一次、待補金額不列）、`applyAmountKey`（自訂數字鍵）、`loadLastEntry`／`saveLastEntry`（分類、付款方式、共用／個人存在裝置 `ui.lastEntry`，不同步、不寫變更紀錄；不合法的值退回預設）
- 元件：`SwipeRow` 支援三個動作（216px，最右預設 danger）；`Toast` 可加一個後續動作（`action`）；`QuickStepper`（清單列 −／＋，32px 按鈕、44px 點擊範圍）；`Icon` 加 `chevronUp`、`backspace`。design/components 的 SwipeRow、Toast 說明與預覽已更新
- 畫面
  - 物品清單：耗材每列 −／＋；左滑「加採購／編輯／刪除」（設備維持「編輯／刪除」、不顯示 −／＋）
  - 首頁（#63 改成「今天」之前就是今天頁）：快速動作「用掉／記帳／加採購／掃描」（家計簿停用時不顯示記帳）；「庫存不足」列加「加採購」；「效期待補」2 件以上顯示「一次補」
  - `QuickUseSheet`：常用品項＋搜尋，點了用掉 1 個、可連點；BottomSheet 會蓋住 Toast，所以面板內顯示結果與「復原」，關閉時把最後一則交給 Toast
  - `QuickEntrySheet`：家計簿「＋」與首頁「記帳」共用；開啟即在金額（自訂數字鍵，不叫出系統鍵盤）、最近 5 筆 chips、分類精簡 4 個＋「更多…」、說明點「備註」才展開、日期點「今天」才展開；設定列（支出・家庭共用・行動支付）點開可改；儲存後 Toast 可復原。編輯既有帳目仍用原本的完整表單
  - `BatchExpirySheet`：所有效期待補批次，每列 +3／+7／+14 天／自訂，上方「全部」一次套用，「儲存 N 筆」
  - 採購清單：建議 chips；加入後 Toast 可復原
- e2e：`e2e/quick-record.web.js` 依 issue 表格走過並斷言點擊次數 ≤ 目標（用掉 1、記帳 3、加採購 1、補 3 件效期 4；數字鍵輸入一個金額算一步）；另驗證連按合併、用到 0 的 Toast 按鈕、左滑三個動作、記住上次只在裝置（`ui.lastEntry` 存在、變更紀錄沒有）。`e2e/lib/entry.js` 共用記一筆流程，m2／no-leak／personal-key／personal-key-rotate／storage-secrets 改用
- 驗證：app 單元測試新增 `quick.test.ts`（16 項）與元件測試 2 項；`npx tsc --noEmit`、`npx expo export --platform web` 通過
- 需實機：數字鍵手感、連按合併（3 秒窗）、左滑三個動作的手勢與寬度

## 家庭計劃月曆：格子顯示活動標題、國定假日與補班、清單檢視（#83）

- `@home/shared` `planCalendar.ts`（純函式）：`compareEntries`／`cellEntries`（排序、最多 2 筆＋N）、`layoutWeek`（多天跨格色條、跨週切段、每格 +N）、`monthGrid`、`listRange`、`officeCalendar`／`dayInfo`（放假、補班、假日名稱、有無資料）、`monthLongHolidays`（連假提示）、`suspensionDates`（停班課標在哪天）
- 辦公日曆不論生活資訊是否開啟都抓：`createLifeFetcher` 新增 `alwaysOn`（App 設 `['calendar']`）；`refreshCalendar` 同一個 fetcher 同時只跑一次（避免月曆與生活資訊同時觸發多記嘗試）；仍是一年最多 2 次、快取到年底、走 calendar 預算
- 新 token `plans-holiday`（淺 #C0261B、深 #FF8F80）、`plans-holiday-tint`（淺 #FDEEEC、深 #2E1715）：在 surface 與淡底上淺色 ≥ 5.2:1、深色 ≥ 7:1；`npm run gen:tokens -w app`
- 畫面：`features/PlanMonthGrid.tsx`（格子、色條疊層不接收點擊、無障礙標籤含假日與項目標題）；`plans/index.tsx` 加月曆／清單切換、「假日資料未更新」、連假提示列、停班停課公告 BottomSheet；`app/src/data/planCalendar.ts`（行程 → 格子項目、讀辦公日曆與停班課快取）；`DayHeader` 可指定日期顏色
- 測試：shared `planCalendar.test.ts`（排序與 +N、跨格切段、放假判斷含補班與彈性放假、無資料年度、連假提示、停班課日期、模組停用整年模擬每年度嘗試 ≤ 2 次、同時觸發只算一次）；app `planCalendar.test.ts`（多天只算一筆與分色、生活資訊停用仍抓辦公日曆且不查其他來源）
- e2e：新增 `e2e/calendar.web.js`（不開生活資訊、攔截模擬辦公日曆：格子標題、多天跨格、長按新增、國定假日名稱與假日色、補班一般色、星期列、連假提示、清單日期標題、深色假日色、無資料年度提示、CSV 只請求 1 次且不查其他來源）；`e2e/life.web.js` 跟上車班改版（沒有 TDX 金鑰時檢查「需要金鑰」提示，原本仍斷言時刻表，在 main 上就會失敗）
- 驗證：shared 383、app 312、relay 13；tsc、web 建置；e2e calendar、modules、life、life-more、quick-record、onboarding、m4、plan-push 通過
- 需實機：小螢幕（≤ 375pt）兩行標題可讀性、深色模式假日色對比、長按格子手感、停班停課當天標示

## 回報問題與日誌蒐集（#86，需統籌確認）

- `@home/shared` `feedback.ts`（純函式）：日誌型別與環狀緩衝（`pruneDiag` 300 筆／2 天）、`sanitizeRoute`、模糊化（`stripUrls`、`obfuscate`、`scrub`）、代號對照表（`aliasHash` 加鹽 SHA-256、`aliasFor`）、`collectNames`、`reportSections`／`renderReport`（刪段落、再模糊化、20 KB）、`reportTitle`、`feedbackQuota`、`feedbackClient`、`feedbackPayloadProblem`、`feedbackStatusOf`、`syncDiagMessage`、`fetchDiagMessage`
- `redact()` 補強：20～39 字、同時有大寫小寫數字的 base64url 遮成 token（同步權杖 32 字原本漏掉，不外洩 e2e 抓到）
- App：`data/diagLog.ts`（寫入時模糊化、加密區 `diag.log`／`diag.aliases`、2 秒合併寫入、進背景寫入、加密區準備好前放記憶體）；`errorLog` 加 `onErrorCaptured`；`syncManager.runSync` 記開始／完成／失敗；`life.ts` 包裝 lifeFetcher `request` 記來源／狀態／耗時（不改 shared 的 lifeFetcher，避免和 #87 衝突）；`features/DiagTracker.tsx`（路由麵包屑、啟動、前景背景、模組、名稱來源）；`features/RootErrorBoundary.tsx`（expo-router ErrorBoundary）；`data/feedback.ts`（組裝、Apps Script 送出、我的回報、截圖壓縮）
- 畫面：`/feedback`（填寫 → 預覽：段落可刪可復原、日誌可展開、全文；送出給開發者／分享／複製）、`/feedback/mine`；入口「家庭與設定 → 關於 → 回報問題」、錯誤畫面「回報這個問題」；`feedback` 加進 READY_AREAS，沒有家庭時也能開
- 新套件：`expo-clipboard`（Expo 官方、不需權限）
- Apps Script `feedback/`（`Code.js`、`appsscript.json`）：驗證、大小上限、限流（每 client 每天 5 次＋全部合計）、`scrub` 再遮罩、截圖存雲端硬碟不分享、開 issue（`bug`、`待確認`）；`npm run test:feedback`（node --test，CI 新增一步）
- 測試：shared `feedback.test.ts`（34 項）＋`security.test.ts` 新增 3 項；app `feedback.test.ts`（11 項，含模擬一輪使用的不外洩）、`errorBoundary.test.tsx`；`feedback/test/code.test.js`（10 項）
- e2e：新增 `e2e/feedback.web.js`（觸發錯誤 → 回報 → 預覽已模糊化 → 刪段落／復原 → 複製；`diag.log` 加密且已模糊化；`FEEDBACK_DIST` 建置再測攔截 Apps Script 送出 → 我的回報與狀態）；`e2e/no-leak.web.js` 加掃回報內容與 `diag.log`
- 驗證：shared 420、app 324、relay 13、feedback 10；tsc、web 建置；e2e feedback（兩種建置）、no-leak（STRICT_STORAGE=1）、security57、storage-secrets、quick-record、modules、onboarding、calendar 通過
- 需擁有者：部署 Apps Script、GitHub fine-grained token、截圖資料夾、填 `extra.feedbackUrl`（docs/feedback.md §5）
- 需實機：系統分享面板（Email、LINE）、從相簿附截圖與壓縮大小、Android 機型與系統版本顯示、進背景時日誌寫入、「加強」等級解鎖前後的日誌合併、錯誤畫面「回報這個問題」導向


## 生活資訊：請求逾時、逐一更新卡片、不擋啟動（#87）

- 原因：`lifeFetcher` 呼叫 fetch 沒有逾時，任一來源卡住就一直等；`refreshLife` 用 `Promise.all` 等全部來源完成，`useLife` 在那之後才重讀畫面 → 最慢的來源決定畫面何時有東西；首次沒有快取時一直空白；回前景又觸發一次
- `@home/shared` life/fetcher：AbortController 逾時（預設 10 秒，連線＋下載一起算；`LIFE_SOURCES.calendar.timeoutMs` 20 秒；請求可帶 `timeoutMs`）；fetch 不理會 signal 也照樣在逾時結束；逾時錯誤 `timeout` 走既有退避；同時請求上限 3（`maxConcurrent`，排隊，逾時從送出才算）；`ready()` 為 false 回 `deferred` 不送；`parse` 可回傳 Promise；`concurrency()` 除錯用
- life/refresh：`refreshLife(…, hooks)` 的 `onStart`／`onResult`，各來源各自完成並通知，回傳各來源摘要；單一來源丟例外不影響其他
- life/schedule：`createLifeAutoRefresh`（ready 前只記下、ready 後補跑一次；模組停用不跑；30 秒去抖動；同時只跑一輪）
- life/calendar：`parseCalendarCsvChunked`（每 500 行讓出主執行緒）；oil、lottery 把 `deferred` 當作沒有送出（不記嘗試）
- App：`data/lifeRefresh.ts`（整個 App 一份進度與排程 `lifeAuto`、`runLifeRefresh`、`markLifeReady`、`whenLifeReady`、`afterInteractions`；`tdxAccessFor`／`meteoAccessFor` 搬到這裡，`useLife` 仍匯出）；`_layout.tsx` Gate 在任一模組畫面畫好、互動結束後才 `markLifeReady(true)`，回到首次設定時設回 false；`useLife` 先讀快取、每個來源完成就重讀（同時只讀一次，期間有新結果再讀一次）、`jobs` 給畫面；家庭計劃月曆等 `whenLifeReady()` 才補抓辦公日曆；今天頁天氣／油價／發票卡「更新中…」骨架與「暫時連不上・重試」，常用車班每列狀態；`lifeErrorText('timeout')`
- 解析耗時（Node 22／V8，筆電；手機 Hermes 估計慢 10–30 倍）：辦公日曆 CSV 一年（5.5 KB）0.17 ms、壓力測試 ×20 3.3 ms；天氣 9 天逐時 0.03 ms；台鐵時刻 200 班 0.14 ms；油價歷史、發票 RSS、停班課 HTML 各約 0.01–0.03 ms；快取讀回（9 天預報 JSON.parse）0.12 ms；台鐵 244 站清單在載入模組時建立 0.4 ms（含模組載入）。解析不是卡住的原因（是沒有逾時＋等全部完成），仍把辦公日曆改為分段解析防止未來檔案變大
- 測試：shared `lifeTimeout.test.ts`（假時鐘＋假 fetch：10 秒逾時與 abort、不理會 signal 的 fetch、下載內容卡住、連續 3 次逾時暫停、辦公日曆 20 秒與請求覆寫、同時上限 3 與排隊不逾時、卡住的請求逾時後釋出名額、天氣卡住 30 秒其他來源 2 秒內通知、單一來源例外、ready 前 deferred 不算預算、排程 ready 後補跑與模組停用、30 秒去抖動與併進同一輪、分段解析）；app `lifeRefresh.test.ts`（ready 前不送含辦公日曆、ready 後補跑並逐一回報、去抖動、模組停用、afterInteractions）；`planCalendar.test.ts` 加「ready 前不抓辦公日曆」
- e2e：新增 `e2e/life-timeout.web.js`（攔截所有外部請求：首次設定流程 0 個外部請求、首頁畫好後不抓生活資訊；天氣延遲 30 秒 → 油價卡約 5 ms 內出現、天氣卡「更新中…」、仍可切車班頁、約 10.2 秒後「暫時連不上・重試」、天氣只送 1 次）；life、life-more、calendar、modules、onboarding 回歸通過
- 需實機：首次安裝開啟不再卡住；弱網路（或開飛航後只開行動網路）下各卡片逐一出現；回前景 30 秒內不重抓；`requestIdleCallback` 在 Android 上的觸發時機（首頁畫好後約 1 秒內開始更新）

## 親友圈：家庭之間共享物品（#95，部分完成，需統籌確認）

- 擁有者決定管道「加入時交換」（issue #95 留言）；實作方案與假設留言於 #95
- `@home/shared` `sync/circle.ts`：發布內容加密（`sealFeed`／`openFeed`）、換圈金鑰逐家封裝（`planCircleRekey`／`openCircleRekey`）、邀請碼與回覆碼（`homeinv1:` 新類型 `circle`／`circleReply`，15 分鐘、一次性 nonce；家人邀請解析不會誤認）、`buildFeedItems`（只發布標記物品的名稱、狀態、備註）、`buildReplies`、借用狀態機 `nextLoanStatus`、`incomingRequests`、`outgoingStatus`、`mergeMembers`；`sync/circleChannel.ts`：中繼發布者（發布、唯讀權杖、刪除）、雲端硬碟發布者（建檔＋連結分享、同 id 更新、刪檔撤銷）、`fetchCircleFeed`
- relay：`/c/<家庭>/<圈>/feed`（PUT／GET／DELETE）、`/c/<家庭>/<圈>/reader`（PUT，寬限 ≤30 天）；寫入綁家庭目前完整權杖，唯讀權杖寫入 403、讀不到家庭同步資料；版本不能倒退
- App：`data/circles.ts`（加密區 `circles`、圈快取 `circle.cache`；建立、邀請、加入、收下回覆碼、發布、拉取、換圈金鑰、退出、`syncAllCircles`）；`mutations.markForCircle`／`unmarkCircle`／`undoCircleListing`／`restoreCircleListing`／`circleLoan`；`features/circles/CircleSync`（背景每分鐘、回前景、自家標記或借出變動後同步；沒有親友圈時不發請求）；離開家庭時刪除該家庭的圈與快取；家人邀請頁貼到親友圈碼時提示
- 畫面：`/circles`（建立、加入、回覆碼）、`/circles/[id]`（圈內物品與申請借用、親友的借用申請：同意／借出／婉拒／確認歸還、我的申請（左滑取消、逾期）、我家分享的物品、成員（左滑封鎖／移出）、邀請與收下回覆碼、清除快取、退出）；物品與資產頁「親友圈」段落（分享到親友圈、停止分享、借給 李家）；「家庭與設定 → 親友圈」；`circles` 加進 READY_AREAS
- 測試：shared `circle.test.ts`（10 項：加密與錯圈錯家、只發布標記物品且不含位置價格、狀態機、申請與回覆、回覆只給這個圈、邀請碼格式與期限、回覆碼 nonce、成員轉發、移出換金鑰、雲端硬碟模擬）；relay `circle.test.ts`（6 項）；app `circles.test.ts`（6 項：完整借用流程與資料不進自家紀錄、物主端規則、成員轉發、移出換金鑰與唯讀權杖、退出、中繼＋雲端硬碟（模擬）兩家互讀）
- e2e：新增 `e2e/circle.web.js`（兩個家庭各自中繼 namespace：建立 → 邀請 → 加入 → 回覆碼 → 標記可借 → 申請 → 同意 → 借出（借給 李家）→ 歸還；不外洩：中繼資料夾、對方變更紀錄、localStorage）；no-leak（STRICT_STORAGE=1）、storage-secrets、household-key-rotate、onboarding 回歸通過（`m1.web.js` 是本機優先前的舊流程 `register-name`，main 上本來就跑不過）
- 後續（issue 留言列出）：可送、徵求、合購（連動家計簿）、照片、到期提醒、同家其他裝置共用圈、隱私權政策（#90 合併後補）
- 需實機：雲端硬碟管道（連結分享權限、未登入 Google 的家庭讀取、網頁版 CORS）、兩支手機實際借用流程、背景同步頻率與耗電
## 自備金鑰分享給家人（#93，需統籌確認）

- 擁有者決定（issue #93 留言）：分享與更新一律**逐裝置點對點封裝**（每台收件裝置公鑰各封一份），不用家庭金鑰共同封裝；方案留言於 #93
- `@home/shared` `sync/keyShare.ts`：`sealKeyShare`／`openKeyShare`（臨時＋寄件裝置 X25519 → HKDF-SHA256 → AES-256-GCM；AAD 綁家庭、分享 id、服務別、版本、收件與寄件裝置）、`planKeyShare`（start／update／fill／stop）、`receiveKeyShares`、`shareRecipients`、`trustedOwner`、`hostsFor`／`validSharedSecret`（#57 主機白名單）、`keyFingerprint`、`SHAREABLE_SERVICES`（tdx、cwa、openMeteo、ai、unlock）
- `redact()` 補 `client_secret`／`clientSecret`（Apps Script `feedback/Code.js` 同步）；TDX 權杖快取只存 Client ID 雜湊；`collectNames` 略過 `keyShare`／`keyShareGrant`
- App：`data/keyShare.ts`（加密區 `keyshare`、`keyshare.in`；`reconcileKeyShares` 同步後收件／換版本／補封／停止；`toggleKeyShare`；`mergeLifeKeys`、`usableShares`）；`mutations.keyShare`（同一個 operationId、欄位白名單、只收可分享服務）；`session` 每次資料有變或自己的金鑰改了就整理一次，`setKeyShare`／`setKeyShareOptOut`；生活資訊用 `loadEffectiveLifeKeys`（設定表單只讀自己的）、助手用 `loadSharedOnline`、訂閱用 `loadSharedEntitlement`；撤銷時清掉用分享金鑰換來的 TDX 權杖
- 畫面：「家庭與設定 → 家人共用金鑰」（`/key-share`，加進 READY_AREAS）：各金鑰「分享給家人」開關＋ConfirmDialog、提示列可復原、收到的「由 爸爸 分享」、「等待 爸爸 的裝置分享」、「使用家人分享的金鑰」開關、服務商後台連結；TDX／氣象署／Open-Meteo 設定與助手設定顯示「正在使用 爸爸 分享的金鑰」；資料來源狀態「家人分享的金鑰」；移除成員或裝置後提醒換新金鑰
- 測試：shared `keyShare.test.ts`（13 項：封裝解封、錯裝置／家庭／版本／服務／寄件裝置／竄改、擁有者被移除、撤銷、換金鑰、移除裝置後收不到新版本、補封、不可分享種類、主機白名單、指紋、redact）；app `keyShare.test.ts`（8 項：收件、優先順序與關閉使用、停止分享、清除金鑰自動停止、換版本、新裝置補封、移除成員後刪副本與封裝、線上模型主機）、`lifeSources.test.tsx` 加狀態文字
- e2e：新增 `e2e/key-share.web.js`（中繼＋兩個瀏覽器，之後加入第三台：A 分享 TDX → B 不用填就查到台鐵（換權杖用的是 A 的金鑰）→ C 加入後補封 → A 停止分享 → B、C 刪除副本、資料來源回到需要金鑰、不再送 TDX 請求；不外洩：中繼資料夾、變更紀錄、localStorage、一般快取、回報日誌、主控台）；no-leak（STRICT_STORAGE=1）、household-key-rotate、life、storage-secrets 回歸通過
- 後續：家庭總用量提示（規格 6）、QR／區域網路直接交換
- 需實機：Android 加密區存取 `keyshare.in`、App 被關掉後重開仍收得到、擁有者裝置離線時新裝置的等待提示、服務商後台連結
## 生活資訊：天氣位置改用 GPS（#92）

- 規格：issue #92；設計見 docs/data-model.md「目前位置（#92）」、docs/security.md §8.13
- 送給天氣服務的座標：選「直接用最近鄉鎮區的中心點」（不用四捨五入的裝置座標）——天氣請求與手動選同一區完全一樣、可共用快取，裝置座標完全不離開手機
- `@home/shared` `life/gps.ts`（純函式）：`nearestDistrict`、`distanceKm`、`roundPoint`、`shouldLocate`（30 分鐘；失敗後 5 分鐘不重試）、`applyFix`（3 公里才換鄉鎮區）、`applyFailure`（沿用並標示）、`disableGps`、`normalizeGps`、`withGpsLocation`／`withoutGpsLocation`、`gpsStatusText`
- App
  - 新套件 `expo-location` ~58.0.22；app.json plugin 關閉背景／前景服務／動作辨識、iOS 預設概略精度；`blockedPermissions` 加 `ACCESS_FINE_LOCATION`、`ACCESS_BACKGROUND_LOCATION`、`FOREGROUND_SERVICE_LOCATION`
  - `data/gps.ts`：`life.gps`（裝置）、`Locator`（expo-location：只查權限不跳窗、`Accuracy.Low`、5 秒逾時）、`updateGps`、`enableGps`、`declineGps`、`turnOffGps`（連同該區天氣／空品快取）；日誌只記「定位成功／失敗」
  - `data/life.ts`：`loadLifeSettings` 把目前位置放第一個、`saveLifeSettings` 存回前拿掉
  - `useLife`：開啟或回前景時 `updateGps`，鄉鎮區變了等 App 準備好再查天氣
  - `features/GpsLocation.tsx`：今天頁首次詢問卡（說明用途）、拒絕說明、失敗標示；設定頁「目前位置」開關（顯示鄉鎮區、沒有權限時「開啟手機設定」）
- 測試：shared `gps.test.ts`（9 項：最近鄉鎮區、四捨五入、送中心點、30 分鐘、3 公里、失敗沿用、關閉即刪除、排第一與存回拿掉）；app `gps.test.ts`（7 項：同意／拒絕、30 分鐘、逾時與無權限沿用、3 公里、關閉刪除含快取、日誌不含位置）、`permissions.test.ts`＋1
- e2e：新增 `e2e/gps-weather.web.js`（模擬 geolocation 高雄新興區附近：詢問卡 → 允許 → 「目前位置・高雄市新興區」與該地天氣 → 請求只有 `latitude=22.63&longitude=120.31`、不含精確座標 → 位置只在 life.gps、日誌只有「定位成功」→ 關閉後刪除座標與快取、回到手動地點；未授權 → 拒絕說明、維持手動地點）
- 待 #90（PR #91）合併後：隱私權政策補「位置」段落（docs/security.md §8.13 最後一點）
- 需實機：權限視窗只出現「大概位置」、室內定位速度與逾時、權限被拒後「開啟手機設定」引導、移動超過 3 公里換區
## 各模組分別上鎖（#94）

- 規格：issue #94；設計與限制見 docs/security.md §8.12
- `@home/shared` `pinLock.ts`（純函式）：`pinProblem`（4–6 位數字、不可全部相同、確認一致）、`makePinRecord`／`hashPin`（PBKDF2-SHA256 20,000 次＋16 bytes 鹽，次數記在紀錄）、`checkPin`（冷卻中不比對；錯 5 次冷卻 30 秒、之後每錯一次加倍、上限 30 分鐘；答對歸零）、`pinCheckText`、`cooldownText`
- App
  - `data/moduleLock.ts`（純函式）：`lockableModules`（已開放模組＋助手）、`areaLockKey`、`moduleNeedsUnlock`／`hiddenModules`／`onModulesBackground`／`onModulesForeground`（逾時與 App 鎖共用，`effectiveTimeout`）、`toggleModuleLock`、遮蔽 `maskSummaries`／`maskNotices`／`visibleByCategory`／`maskPush`／`intentModule`／`filterByModule`、`lockMethodProblem`
  - `vaultCore`：`moduleLock` 存 vault meta（只在裝置）；App 鎖逾時加「直到離開 App」（`timeoutMin: 0`，`timedOut`）
  - `data/pin.ts`：加密區 `lock.pin`（加進 `SECRET_EXACT`）、`setPin`／`verifyPin`（錯誤次數寫回）／`clearPin`
  - `features/AppLock.tsx`：Provider 加模組上鎖狀態（`useModuleLocks`：`hidden`、`unlockWithDevice`、`unlockWithPin`、`reload`）；剛開啟的模組立即上鎖
  - `features/ModuleLock.tsx`：`ModuleGate`（`_layout` Gate 內，依路由蓋上解鎖面板、FLAG_SECURE、底下畫面 `aria-hidden`）、`ModuleLockScreen`（PIN／生物辨識、切換模組、忘記 PIN）、`ModuleUnlockSheet`（助手中途解鎖）、`useModuleVisible`
  - 安全性頁「模組上鎖」：各模組開關、解鎖有效時間（App 鎖開著時共用）、App 內 PIN 設定／變更／移除；關閉、改時間、改 PIN 前先驗證
  - 遮蔽：模組選單摘要、通知中心（待處理與已處理）、倉管首頁（金額待補、記帳、預約採購的行程名稱）、生活資訊今天頁、助手（先要求解鎖、倉管上鎖不送物品名稱給線上模型）、推播（`PushScheduler` 依通知 key 對應模組）、桌面小工具（`widgetData` 的 `lockedModules`、`LockedWidget`）
- 假設（issue 留言）：「今天頁」指倉管首頁（#63 前的今天頁）與模組選單的今日摘要；issue 列的「小工具」目前不是獨立模組（桌面小工具顯示倉管資料，跟著倉管的鎖）；App 沒有跨模組全域搜尋，先提供 `filterByModule`
- 測試：shared `pinLock.test.ts`（6 項）；app `moduleLock.test.ts`（14 項：每模組鎖狀態、逾時與直到離開 App、與 App 鎖共用、摘要／待處理／推播／小工具文字、助手與搜尋過濾）、`pin.test.ts`（加密區只存雜湊、冷卻寫回）、`widgets.test.ts`＋1、`online.test.ts`＋1
- e2e：新增 `e2e/module-lock.web.js`（網頁版用 PIN：設定 PIN → 鎖家計簿 → 選單摘要「已上鎖」、首頁不帶帳目 → 進家計簿被蓋住、PIN 錯誤提示 → 解鎖可記帳 → 背景 1 分鐘仍解鎖、超過 5 分鐘重新上鎖 → 設定與 PIN 不在本機資料、加密區只有雜湊 → 關閉要輸入 PIN）
- 需實機：生物辨識解鎖與自動跳出、PIN 數字鍵盤、FLAG_SECURE（最近使用畫面）、桌面小工具「已上鎖・點開解鎖」、推播通用文字、忘記 PIN 用裝置驗證重設
## 使用聲明、隱私權政策、開放原始碼授權清單、程式授權與首次同意（#90）

> 文件為草稿，建議擁有者請法律專業人士審閱。聯絡 Email、隱私權政策公開網址待擁有者決定。

- 程式授權：根目錄 `LICENSE`（PolyForm Noncommercial License 1.0.0 英文全文；雲端無法連 polyformproject.org，取自 npm `spdx-license-list@6.12.0` 的 SPDX 官方文字，與官方 Markdown 版相同，不改字）、`LICENSE.zh-TW.md`（中文說明，以英文版為準）、`NOTICE`（Required Notice）；四個 `package.json` 的 `license` 設 `PolyForm-Noncommercial-1.0.0`、`private: true` 維持；README 加授權段落
- 相依套件授權盤點（`docs/legal/dependency-licenses.md`）：app 742 個正式相依、shared 4、relay 1；著作權保留型只有 `lightningcss`（MPL-2.0，弱、檔案層級；Expo 網頁建置的 CSS 工具，不打包進 App）；`node-forge`（BSD-3-Clause OR GPL-2.0）可選 BSD；沒有 GPL／AGPL／LGPL
- App 內文件 `app/assets/legal/terms.md`、`privacy.md`（版本＋生效日期），依程式實際行為撰寫；`npm run gen:legal -w app` 產生 `app/src/data/legal/docs.generated.ts` 與公開網址版本 `docs/legal/terms.md`、`privacy.md`
- 開放原始碼授權清單：`app/scripts/licenses-lib.js`／`gen-licenses.js`，app 的 `postinstall` 從 package-lock.json＋node_modules 產生 `app/src/data/legal/licenses.json`（不提交）；偵測著作權保留型授權（SPDX OR／AND）
- `@home/shared` `legal.ts`：`docsNeedingConsent`（主版本更新才重新同意）、`acceptConsent`（沒勾不產生紀錄）；App `data/legal.ts`（同意狀態、`consentRedirect`、授權搜尋、公開資料來源）
- 畫面：`/consent`（使用聲明：重點條列、全文連結、核取方塊、不同意說明、主版本更新時「已更新」）、`/legal/[doc]`（服務條款、隱私權政策、程式授權）、`/legal/licenses`（套件搜尋與全文、公開資料來源）；`features/LegalMarkdown.tsx`（簡易 Markdown）；設定「關於」加四個入口與同意紀錄；Gate 未同意一律導到 `/consent`；`legal` 加進 READY_AREAS
- 測試：shared `legal.test.ts`（6 項）；app `legal.test.ts`（18 項：導向、同意紀錄只在裝置、主版本比對、front matter、產生結果最新、LICENSE 全文、隱私權政策列出第三方、Markdown、授權分類與產生、清單與 lockfile 一致、沒有強著作權保留、搜尋、公開資料來源）
- e2e：新增 `e2e/legal.web.js`（30 項）；`e2e/lib/consent.js` 的 `acceptConsent`，所有走首次設定的腳本（32 個）在「建立新的家／加入家人的家」前先同意
- 驗證：shared 439、app 346、relay 13、feedback 10；tsc、web 建置；e2e legal、onboarding、modules、quick-record、calendar、feedback、storage-secrets、security57、no-leak、due、household-key-rotate、invoice-match、life、life-more、life-timeout、local、m4、m6、personal-key、personal-key-rotate、photo-library、plan-push、records、relay、usedup、vehicle 通過；m0、m1（舊 API 註冊流程）、m2、m3、m5、rotate、drive（需 Google 用戶端 ID 的建置）在 main 上同樣失敗，與本次無關
- 需擁有者：聯絡 Email、隱私權政策公開網址（repo 公開時可用 GitHub Pages 的 `docs/legal/privacy.md`）、著作權人名稱（NOTICE）、準據法管轄法院、付費資料平台解鎖與「贊助不換取功能」的關係、ML Kit／Gemini Nano 是否傳送使用統計
- 需實機：使用聲明頁 Android 返回鍵、長文件捲動與字級放大、外部連結開啟瀏覽器、授權清單 742 筆的捲動效能

## AI 助手內建規則補意圖（#108）

- 規格：issue #108；資料模型見 docs/data-model.md §8「意圖目錄」
- `@home/shared`
  - `ai/intentCatalog.ts`：17 種意圖與欄位、`INTENT_DEFS`（標籤、所屬模組、例句、易混淆反例）、`NAV_TARGETS`、`LIFE_TOPIC_LABEL`、`intentModuleKey`、`helpText`、`QUICK_COMMANDS`／`quickCommandsFor`（#107 共用）
  - `ai/intentRules.ts`：開畫面、聯絡、小工具、生活資訊、親友圈、用餐、繳費、車輛、記一筆（倉管規則之前）、行程（倉管規則之後）
  - `ai/intentText.ts`：從 intent.ts 抽出的文字工具，新增 `futureDate`（明天、週六、下週三、3/5、10 號）、`timeOf`（下午三點半、19:30）
  - `ai/intent.ts`：`parseIntentJson` 解析新欄位與必要欄位（相容舊輸出）、`intentSystemPrompt` 列出全部意圖（線上模型同一份）、`ruleConfident` 新意圖條件；18 題測試集「今天天氣如何」改為 life_query
- App
  - `data/assistant.ts`：新卡片 entry／vehicle／plan／meal／billRemind／billPaid（`CARD_MODULE`）、`respond` 新意圖回覆、`confirmCard(…, ctx)`（成員、個人帳加密）、線上模型加送車名（車輛上鎖不送）
  - `data/mutations.ts` `undoCreates`：確認卡的「復原」
  - `data/lifeAnswer.ts`：生活資訊只讀快取回答（天氣、降雨、油價、發票、停班停課）
  - `features/AssistantCard.tsx`（確認卡欄位與分類、車種、重複切換，#107 面板共用）、`features/TimerNote.tsx`
  - `data/moduleLock.ts` `intentModule` 改用意圖目錄
- poc：`IntentSchema.kt`（新意圖、欄位、必要欄位）、`Prompts.kt`、`TestCases.kt`
- 假設（issue 留言）：用餐確認與繳費提醒目前沒有獨立功能，先寫成家庭計劃行程／待辦；聯絡等 #106；親友圈借用引導到親友圈確認；計時只在畫面開著時倒數；匯率、金價目前沒有資料來源，回答說明
- 測試：shared `intents108.test.ts`（每個意圖例句、反例、欄位、日期時間、schema 相容、模組與快速指令）；app `assistant108.test.ts`（確認卡寫入與復原、個人帳、多台車、行程用餐繳費、不寫入意圖、上鎖模組、生活資訊回答）
- e2e：新增 `e2e/intents.web.js`（只用內建規則：各意圖確認卡、寫入與復原、生活資訊、開畫面、上鎖模組要求解鎖）
- 需實機：Gemini Nano 用新系統指令的準確度與速度、生活資訊快取回答

## 「來人」統一入口：底部中間按鈕＋萬用輸入列（#107）

- 規格：issue #107；設計見 docs/data-model.md §8「來人統一入口」
- App
  - `features/Lairen.tsx`：`LairenProvider`／`useLairen().open({ text, send, voice, photo, shared })`、`LairenHost`（根版面）、`LairenPanel`（萬用輸入列、快速指令、搜尋結果、問來人、最近與釘選、情境標籤、面板內確認卡與提示列、全頁對話）、`LairenTab`（分頁列正中間，點開面板、按住說話）
  - `features/useAssistantChat.ts`：從 assistant.tsx 抽出的對話邏輯（引擎、上鎖、確認寫入與復原、照片、同意），全頁與面板共用；`features/ChatMessageView.tsx` 一則對話的畫面
  - `data/lairen.ts`：`searchAll`、`routeInput`、`contextFromPath`、`itemSuggestions`、`pushRecent`／`togglePin`／`visibleRecent`
  - `app/ask.tsx`：桌面小工具開面板的路由（`/ask?action=photo|type|voice`），加進 READY_AREAS
  - 分頁列：(tabs) 改用 `ModuleTabBar`，「來人」放正中間（取代最後一格的「助手」）；模組選單移除「助手」；物品頁、設備頁頁首「問來人」
  - 入口改開面板：喚醒詞（`WakeListener`）、分享進來（`ShareIn` → `setSharedIn` 通知面板）、掃描「改用收據辨識」、補登採購收據照片、桌面小工具「拍照記帳」「記一筆」
  - 家計簿 `?action=add` 直接開快速記帳（快速指令「記一筆」）；`Toast` 匯出 `ToastView` 給面板內提示列
- 假設（issue 留言）：倉管首頁的「用掉／記帳／加採購」按鈕是模組內的捷徑，先保留；物品清單的搜尋框是清單篩選，先保留；「上拉成全頁」以面板上的「全頁對話」按鈕實作
- 測試：app `lairen.test.ts`（搜尋與個人帳、上鎖與停用過濾、輸入分流、情境建議、最近與釘選、上鎖時最近指令）
- e2e：新增 `e2e/lairen.web.js`（各模組中間按鈕與情境、搜尋物品並開啟、物品頁建議、快速指令記一筆、面板內確認卡寫入與復原、最近指令、上鎖模組不出現、全頁對話接續）；更新 `m5`（從中間按鈕進全頁對話）、`photo-library`（收據照片交給面板）
- 需實機：按住中間按鈕語音輸入、喚醒詞與分享進來開面板、桌面小工具開面板、鍵盤與面板高度、TalkBack 讀出「來人」

## 連結指令：lairen:// 讓捷徑、Tasker、其他 App 呼叫來人（#110）

- 規格：issue #110（含 2026-11-28 留言：`lairen://ask?voice=1`）；安全設計見 docs/security.md §13
- `@home/shared` `deeplink.ts`：`parseLairenLink`（白名單指令與參數、長度、控制字元、拒絕金鑰與同步設定類參數、App Links 形式）、`cleanLinkText`、`linkScreenHref`、`linkLogLabel`、`LINK_EXAMPLES`
- App
  - `+native-intent.tsx`：連結指令轉成 `/ask?link=…`（桌面小工具 `/ask?action=…` 與一般畫面照舊）
  - `app/ask.tsx`：解析、記日誌（只記類型）、開「來人」面板（`open({ external })`）
  - `features/Lairen.tsx`：外部指令橫幅「來自其他 App 的指令」／「已拒絕」；ask、record 送出後的確認卡標示來源；add-shopping 產生「加入採購」確認卡；search 帶入搜尋；open、life 開畫面；外部指令不記進最近
  - `data/assistant.ts`：`shopping` 確認卡（`shoppingCard`、確認時擋已在清單的物品）；`ChatMessage.external`
  - `app/link-commands.tsx`（設定 → 進階 → 連結指令，可複製；加進 READY_AREAS）
  - 長按圖示捷徑（`app.json` withAppShortcuts）：記一筆、加入採購、問來人、拍照記帳
- 假設（issue 留言）：Android「動態捷徑」以靜態 App Shortcuts 實作（長按圖示看到的一樣，不需新增原生套件）；捷徑用 App 內路由，不算外部指令；`record`、`add-shopping` 不帶文字時開快速記帳／採購清單的新增
- 測試：shared `deeplink.test.ts`（各指令、App Links、控制字元、拒絕情境、日誌、範例）；app `deeplink.test.ts`（系統連結轉址、加入採購確認卡、捷徑設定）
- e2e：新增 `e2e/deeplink.web.js`（網頁版以 `/ask?link=` 模擬：各指令開對的畫面與確認卡、確認後才寫入、惡意參數被拒、上鎖模組要求解鎖、說明頁）
- 需實機：`adb shell am start -d "lairen://…"` 各指令、長按圖示捷徑、`lairen://ask?voice=1` 直接聆聽

## 來人啊的互動幽默：桌面名稱、招呼、管家語氣（#113）

- 規格：issue #113；語氣規範見 design/brand.md「管家口吻」
- `@home/shared` `ai/persona.ts`（純資料＋選句函式）：`GREETINGS`（不分時段＋早上、用餐、深夜）、`greeting`（輪替不重複、連續開啟「在。」、自訂口頭禪、稱呼）、`BUTLER_LINES`／`PLAIN_LINES`、`butlerLine`（嚴肅情境回傳 null）、`isSerious`、`percentText`、`withAddress`、`normalizePersona`
- App
  - `app.json` `expo.name` 改「來人啊」（`web.name` 保持「來人 AI」，網頁版標題不變）
  - `data/persona.ts`：設定存 `persona.<成員>`（本機、不同步）、`decorateReply`（確認卡、外部指令、低庫存、查庫存、聽不懂、開畫面加開頭句；上鎖與同意不加）、`budgetNotice`（共用帳分類預算 ≥ 八成）、`cardSummary`
  - `features/useAssistantChat.ts`：所有引擎的回覆套同一個開頭句、記住上一句避免重複；記帳確認後預算提醒
  - `features/Lairen.tsx`：開面板顯示招呼；語音叫出來（喚醒詞、按住中間按鈕、`ask?voice=1`）先念再聽（`data/speech.ts`，`expo-speech`，4 秒逾時直接聆聽）
  - `features/PersonaSettings.tsx`：助手設定「管家語氣」開關、稱呼、暱稱、家用口頭禪
  - 新增原生套件 `expo-speech`（security.md §8.10），更新開放原始碼授權清單
- 假設（issue 留言）：招呼在每次開「來人」面板時顯示，語音只在用語音叫出來時念；「Hey Google，打開來人啊」只會開 App（Gemini 不能直接開面板）；喚醒詞仍是「來人啊」
- 測試：shared `persona.test.ts`（不連續重複、時段、連續開啟、稱呼與口頭禪、嚴肅情境、關閉後一般語氣、不用 emoji）；app `persona.test.ts`（回覆開頭句、外部指令、低庫存、聽不懂、上鎖與同意不加、預算提醒、啟動器名稱）
- e2e：新增 `e2e/persona.web.js`（招呼、連續開啟「在。」、確認卡開頭句、Toast 格式、換稱呼、關閉後一般語氣）
- 需實機：「Hey Google，打開來人啊」、語音招呼播放與念完聆聽、台灣中文語音

## 新功能整合補強（#112）

- 規格：issue #112（#86～#99 新功能加入後既有功能的配合調整）；Project 文件與 Dependabot 兩項由統籌處理
- 親友圈敏感畫面：`circles/index.tsx` 回覆碼、`circles/[id].tsx` 邀請碼與「還沒收下的回覆碼」改用 `useSensitiveScreen`／`SensitiveGate`（FLAG_SECURE；App 鎖「只在敏感畫面」時先解鎖）
- 模組上鎖：`modules.ts` `AREA_MODULE` 加 `circles: 'inventory'`（倉管上鎖時進親友圈要驗證、倉管停用時導回）；借用通知類別 Loan 歸倉管（通知中心、推播遮蔽）；倉管首頁的借用區塊在倉管畫面內
- 法律文件：隱私權政策 1.2.0（加密區新增項目、加密備份內容、3.3 線上 AI「一律不送」、3.6 親友圈、3.7 家人共用金鑰、3.8 模組上鎖與 App 內 PIN、刪除方式）、服務條款 1.2.0（第 6 條家人共用金鑰、第 9 條與 11.7.3 親友圈借用／贈送屬使用者之間的約定、開發者不是當事人、11.7.4 分享金鑰的費用）；使用聲明重點條列加兩點
  - 重新同意：#90 規則是「主版本更新才重新同意」，但本次指定版本 1.2.0 且要讓新增資料分享對象觸發重新同意 → 新增 front matter `reconsent: x.y.z`（同意的版本比它舊就要重新同意），`@home/shared` `legal.ts` `versionParts`／`compareVersion`、`docsNeedingConsent` 支援；`legal-lib.js` 驗證格式且不能比 version 新；兩份都 `reconsent: 1.2.0`（假設已在 issue 留言）
- 加密備份 v2：`@home/shared` `backup.ts` 內容版本 2（`included`、`extras`；前綴與信封不變）、`restoreGaps`、比這版新的內容提示更新 App；App `householdBackup.ts` `buildBackup(…, { parts, extras })`、`collectBackupExtras`、`applyBackupExtras`（不覆蓋已有自備金鑰、親友圈依 id 合併、一次性提示 `backup.restoreNotice`）；安全性頁匯出時兩個開關（自備金鑰、親友圈，預設開）與說明；備份碼超過 2,000 字不顯示 QR；`features/RestoreNotice.tsx`（還原後一次性 ConfirmDialog「已從備份還原」）；ConfirmDialog「知道了」加 `dialog-ok`
- §8 線上 AI 送出範圍：docs/data-model.md §8 明定親友圈資料、家人分享的金鑰（及其他金鑰）、目前位置一律不送；`@home/shared` `ai/onlineScope.ts`（`scrubOnlineRequest`、`secretStrings`）、App `data/onlineScope.ts`（`forbiddenFrom`、`collectOnlineForbidden`、`guardOnlineCall`），助手的線上模型呼叫（理解、分析、收據、照片）一律經過
- 借用提醒：`@home/shared` `notifications.ts` 新類別 Loan「親友借用」（全家、推播、提前 1 天）、`loanCandidates`（借出到期、借入到期、別家申請）、`lentLabel`；App `circles.ts` `loanSources`、`notifications.ts` `candidates`／`myNotifications` 接 loans、`useNotifications`／`PushScheduler` 帶入這台的圈資料、`notifyActions` `openCircle`；倉管首頁「親友借用」區塊；物品／設備頁上方 `LentBanner`「借給 王家・12/5 到期」（逾期警示色）；通知設定提前天數提示
- 測試：shared `loanNotify.test.ts`（6）、`onlineScope.test.ts`（5）、`backup.test.ts`＋5（v2、v1 還原、未勾不還原、新版提示）、`legal.test.ts`＋5（reconsent）；app `integration112.test.ts`（13：親友圈歸倉管、通知與推播遮蔽、敏感畫面原始碼檢查、借出／借入／申請提醒、封鎖與回覆後消失、備份 v2 建立與還原、v1 還原提示、不覆蓋已有金鑰、§8 過濾）、`legal.test.ts`＋1（1.2.0 重新同意與條文）
- e2e：`circle.web.js` 加今天頁借用申請、物品頁「借給 李家・到期日」、雙方通知中心到期提醒；`module-lock.web.js` 加「倉管上鎖時親友圈要 PIN」；`storage-secrets.web.js` 加還原提示、自備金鑰一併還原、提示只顯示一次；`circle`、`key-share`、`module-lock` 原本缺 #90 的使用聲明步驟（main 上同樣失敗），補上 `acceptConsent`
- 驗證：shared 498、app 401、relay 19；`tsc --noEmit`、web 建置；e2e circle、key-share、module-lock、storage-secrets、legal、no-leak、due、personal-key、onboarding、modules、quick-record、security57、relay 通過
- 需實機：親友圈邀請碼／回覆碼 FLAG_SECURE（截圖與最近使用畫面）、App 鎖「只在敏感畫面」的生物辨識解鎖、倉管上鎖時從家庭與設定進親友圈、借用到期推播（明天到期、逾期）與點開到親友圈、備份 v2 的 QR 掃描（含親友圈時長度可能超過 QR 容量改用文字）、新手機還原後自備金鑰（Android SecureStore）與親友圈繼續發布、舊手機同時開親友圈的情形

## 家庭通訊錄（#106）

- 規格：issue #106；擁有者決定：不使用 RCS，簡訊只用一般 `sms:`；匯入預設「挑一位」
- `@home/shared` `contacts.ts`：`normalizePhone`（台灣手機、市話含區碼與分機、+／00／002／886 國際碼、短碼）、`telUrl`／`smsUrl`／`lineUrl`／`whatsappUrl`／`telegramUrl`／`messengerUrl`／`mailtoUrl`、`contactActions`、`actionFor`、`cleanContact`／`validateContact`、`contactSearchText`、`matchContactName`、`toVCard`／`parseVCard`
- 安全：`scrubOnlineRequest` 新增 `contacts`（名稱從附加內容移除）、`contactInfo`（電話、帳號、Email 兩邊都遮）；`redact` 補 tel:／sms: 連結、通訊軟體連結、沒有分隔的市話、+886 市話、886 開頭（feedback Apps Script 同步）
- App：`data/contacts.ts`（`contactViews`：成員卡、一般、私人；`filterContacts`、`emergencyContacts`、`linkedContacts`、`searchContacts`、`contactForbidden`）；mutations `saveContact`／`deleteContact`／`restoreContact`／`saveMemberContact`；畫面 `app/contacts/index.tsx`（分類篩選、展開動作列、SwipeRow、BottomSheet、貼上 vCard、分享 vCard）；`features/contacts/ContactActions.tsx`、`LinkedContacts.tsx`（設備頁、車輛頁、行程編輯面板、今天頁緊急撥號）；家庭與設定「通訊錄」按鈕；READY_AREAS 加 `contacts`
- 整合：統一入口 `searchAll` 搜聯絡人；`lairen://open/contacts` 開啟通訊錄；助手 `contact_action` 比對聯絡人回覆動作列；通訊錄獨立上鎖（LockKey `contacts`）；線上模型送出前過濾含聯絡人（`collectOnlineForbidden` 帶入本人的私人聯絡人）
- 隱私權政策 1.2.1：3.3 一律不送加通訊錄、新增 3.10 通訊錄資料、3.8 上鎖範圍加通訊錄（小版號，不重新同意）
- 假設（issue 留言）：Expo 系統聯絡人挑選器需要 READ_CONTACTS，改為手動輸入＋貼上 vCard；私人聯絡人與個人帳一樣以密文在本人裝置間同步；通訊錄獨立上鎖
- 測試：shared `contacts.test.ts`（17）；app `contacts.test.ts`（10）、`legal.test.ts`＋1、`moduleLock.test.ts`、`assistant108.test.ts` 更新
- e2e：新增 `e2e/contacts.web.js`（需中繼）；`intents.web.js` 聯絡改為通訊錄找不到時引導新增；`module-lock.web.js` 原本重複宣告 `acceptConsent`（main 上同樣無法執行），刪掉重複那行
- 需實機：tel:／sms: 開撥號與簡訊 App、各通訊軟體已安裝／未安裝、聯絡人 App 分享 vCard 文字、TalkBack
