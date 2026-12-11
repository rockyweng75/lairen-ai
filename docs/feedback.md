# 回報問題與診斷日誌（#86）

> 使用者遇到問題時，在 App 內把「發生什麼事」加上已模糊化的日誌寄給開發者。不自架伺服器：先上線「分享／複製」，擁有者部署 Apps Script 後多一個「送出給開發者」（自動開 GitHub issue）。
> 方案與統籌確認：issue #86 留言。隱私與威脅模型見 docs/security.md §9。

## 1. 使用者看到的流程

1. 入口：「家庭與設定 → 關於 → 回報問題」；畫面出錯時的錯誤畫面「回報這個問題」（帶 `?from=error`）。搖一搖延後（需要感應器原生套件，之後另開）
2. 填寫：發生什麼事（必填）、怎麼重現（選填）、「附上日誌」（預設開）、截圖（只有 Apps Script 管道可用時顯示）
3. 預覽：實際要送出的內容分段顯示（描述、重現、環境、日誌依類別）；每段可「刪除」（提示列可復原），日誌段落預設只顯示最後 5 筆、可展開全部，「顯示要送出的全文」看最終文字
4. 送出：
   - **送出給開發者**（Apps Script，設定網址後才出現）：開 GitHub issue，成功後進「我的回報」
   - **分享**：系統分享面板（Email、LINE…），只分享文字；截圖請使用者自己附加（RN 的分享不能同時帶文字和圖片）。網頁版沒有 `navigator.share` 時不顯示
   - **複製**：`expo-clipboard`（網頁用 `navigator.clipboard`）
5. 「我的回報」：記住這台用 Apps Script 送出的 issue 編號（`feedback.mine`，最多 50 筆，只在裝置）；有設定狀態 JSON 時顯示「處理中／已修好・版本／已結案」

## 2. 日誌（`app/src/data/diagLog.ts`；規則在 `@home/shared` `feedback.ts`）

每筆只有四個欄位：`at`（ISO 到秒）、`level`（error／warn／info）、`cat`、`msg`（≤500 字，已模糊化）。

| cat | 來源 | 範例（模糊化後） |
|---|---|---|
| `error` | errorLog（`console.warn`／`error`、未捕捉例外、Promise rejection）、error boundary | `TypeError: 讀不到 物品#3 的庫存` |
| `nav` | `usePathname`（`features/DiagTracker.tsx`） | `/item/:id` |
| `sync` | `syncManager.runSync` 前後 | `同步完成・中繼・拉 3 推 1・820ms`／`同步失敗・雲端硬碟・HTTP 401・www.googleapis.com・1.2s` |
| `fetch` | `life.ts` 包裝 lifeFetcher 的 `request`（只讀快取與模組停用不記） | `外部資料 weather：fresh・320ms`／`error http-503` |
| `app` | 啟動、前景／背景、模組開關 | `App 啟動・1.0.0・android 34`、`進入背景`、`模組：inventory,ledger` |

- 保存：最近 300 筆且 2 天內（環狀）；加密區 `diag.log`（`SECRET_EXACT`，**不論安全等級一律加密**）；不寫變更紀錄、不同步、不自動上傳
- 寫入合併 2 秒一次、進背景立即寫入；加密區還沒準備好（開 App 中、「加強」等級還沒解鎖、DEK 失效）時先放記憶體，`prepareSecurity` 成功後 `attachDiagStorage` 合併寫入
- 「清除日誌」在回報畫面（ConfirmDialog）；代號對照表保留（同一名稱之後代號不變）

## 3. 模糊化

順序（寫入時一次、組裝回報時再一次；Apps Script 收到後再跑一次 `scrub`，沒有名稱表）：

1. 網址 → 只留主機（私有網段＝`家用網路`），不留路徑、查詢、權杖、帳密
2. `redact()`：API 金鑰、權杖、私鑰、邀請／備份碼、發票號碼、Email、電話、金額；**#86 新增**：20～39 字、同時有大小寫與數字的 base64url（同步權杖 24 bytes＝32 字原本漏掉，不外洩 e2e 抓到）
3. 名稱 → 代號：家庭名稱、成員稱呼、物品／待買／採購明細、位置、帳目說明（含自己解得開的個人帳）、商店、車輛名稱與車牌、計劃標題、生活資訊地點 → `家庭#1`、`成員#2`、`物品#3`…（2 字以上、長的先換、不分大小寫）
4. UUID → 前 4 碼 `a1b2…`；16～39 字的 hex id 同樣截斷
5. IP：私有網段 → `家用網路`、其他 → `[IP]`；座標 → `[座標]`
6. 檔案路徑：`/data/user/0/<套件>`、`/storage/emulated/0`、`/Users/x`、`/home/x`、`C:\Users\x`、`file://` → `~`

**代號對照表**（加密區 `diag.aliases`）：`{ v:1, salt, map: { 加鹽雜湊: 代號 }, next }`。雜湊＝SHA-256(`鹽 \0 種類 \0 正規化名稱`) 前 32 hex；**不存名稱本身**，鹽值不送出。開發者看到 `物品#3` 無法反查；使用者自己也只能靠 App 內的名稱重算。

### 模糊化後的回報範例

```
[回報] 成員#1 加了 物品#1 之後畫面卡住，記帳 [已遮蔽:amount]

## 發生什麼事
成員#1 加了 物品#1 之後畫面卡住，記帳 [已遮蔽:amount]

## 怎麼重現
打開 家庭#1 的物品頁

## 環境
App 版本：1.0.0
系統：android 34
機型：Google Pixel 8
目前畫面：/household

## 日誌：錯誤與警告（3 筆）
11-26 01:47:58 E TypeError: 讀不到 物品#1 的庫存，成員#1 在 家庭#1 記了 [已遮蔽:amount] 帳目#1
11-26 01:47:58 E Error: 同步失敗 家用網路
11-26 01:47:58 E Error: 線上模型失敗 Bearer [已遮蔽:token]，[已遮蔽:amount] 帳目#2

## 日誌：畫面切換（4 筆）
11-26 01:47:51 I /home
11-26 01:47:54 I /ledger
11-26 01:47:58 I /household
11-26 01:47:58 I /feedback

## 日誌：同步（2 筆）
11-26 01:47:40 I 同步開始・中繼
11-26 01:47:41 W 同步失敗・中繼・HTTP 401・家用網路・1.2s

## 日誌：App 狀態（2 筆）
11-26 01:47:49 I App 啟動・1.0.0・android 34
11-26 01:47:51 I 模組：inventory,ledger,plans
```

（原文：「爸爸 加了 黑松沙士…記帳 NT$ 320」、`http://192.168.1.20:8787/households/…/ops?token=…`、`Bearer sk-ant-…`、「150 元 巷口咖啡」。）

## 4. 組裝與限制

- `reportSections`（分段）→ 使用者刪段落 → `renderReport`（再模糊化一次）；文字上限 20 KB（UTF-8），超過從最舊的日誌截掉，錯誤與警告最後才截
- 標題：`[回報] ` + 描述第一行（模糊化後最多 60 字）
- 限流：每台 24 小時最多 5 次（裝置 `feedback.sent`）；Apps Script 端每個 client 每天 5 次、全部合計 `DAILY_LIMIT`（預設 50）
- `client`＝SHA-256(`lairen-feedback:` + 隨機回報 id)；回報 id（`feedback.reportId`）只用在回報，和同步用的裝置 id 無關

## 5. Apps Script（`feedback/`）

- `Code.js`：`doPost` → 解析 JSON → 驗證（格式、文字 20 KB、截圖 1 張 1 MB、JPEG／PNG）→ `FEEDBACK_KEY`（選用）→ 限流 → `scrub` 再遮罩一次 → 截圖存雲端硬碟（**不分享**）→ 用 GitHub token 開 issue（標 `bug`、`待確認`）→ 回傳 `{ ok, issue }`
- 截圖：存到 `DRIVE_FOLDER_ID` 資料夾，檔名 `fb-<UTC 時間>-<client 前 8 碼>.jpg`，不呼叫 `setSharing`（維持僅限擁有者）；issue 內只寫「已附截圖（僅開發者可見）：`檔名`」，**不放連結**。沒設定資料夾就不收截圖
- 遮罩規則與 `@home/shared` 同步：`feedback/test/code.test.js` 對同一組字串比對 `redact` 與 `scrub` 輸出完全相同（改 shared 的規則時要一起改 `Code.js`，測試會擋）
- 測試：`npm run test:feedback`（`node --test`，注入模擬的 `PropertiesService`、`LockService`、`UrlFetchApp`、`DriveApp`、`Utilities`；CI 也跑）

### 部署步驟（擁有者操作）

1. **GitHub token**：GitHub → Settings → Developer settings → Fine-grained tokens → Generate
   - Repository access：Only select repositories → `rockyweng75/lairen-ai`
   - Permissions：Issues → Read and write（其他都不要）；到期 90 天（更換步驟見 docs/security.md §4）
   - 確認 repo 有 `bug` 與 `待確認` 兩個標籤（沒有的話 GitHub 會自動建立，但建議先建好顏色）
2. **建立 Apps Script**：用擁有者的 Google 帳號開 https://script.google.com → 新專案「來人 AI 回報」
   - 把 `feedback/Code.js` 貼進 `程式碼.gs`；專案設定勾「在編輯器中顯示 appsscript.json」，內容換成 `feedback/appsscript.json`
3. **指令碼屬性**（專案設定 → 指令碼屬性）：
   - `GITHUB_TOKEN`＝第 1 步的 token（**只放這裡**，不要寫進程式碼、issue、PR 或聊天）
   - 選填：`GITHUB_REPO`（預設 `rockyweng75/lairen-ai`）、`DAILY_LIMIT`（預設 50）、`FEEDBACK_KEY`（任意字串；App 端 `extra.feedbackKey` 要相同，只擋隨手亂送，不是真正的機密）
4. **截圖資料夾**（選用）：在編輯器選函式 `setupScreenshotFolder` → 執行 → 授權。會建立「來人 AI 回報截圖（不要分享）」資料夾並存進 `DRIVE_FOLDER_ID`。不要分享這個資料夾
   - `appsscript.json` 用 `drive.file` 範圍（只能碰指令碼自己建立的檔案）；若授權或建檔失敗，改成 `https://www.googleapis.com/auth/drive` 再試（需實際部署確認）
5. **部署**：部署 → 新增部署作業 → 類型「網頁應用程式」→ 執行身分「我」、存取權「所有人」→ 複製網址（`https://script.google.com/macros/s/…/exec`）
6. **填進 App**：`app/app.json` 的 `expo.extra.feedbackUrl`（或建置時設 `EXPO_PUBLIC_FEEDBACK_URL`），重新打包；只接受 `https://`。沒設定時 App 隱藏「送出給開發者」與截圖
7. **狀態 JSON**（選用）：放一個公開的 JSON（例：repo 的 GitHub Pages 或 raw 檔）`{ "issues": { "123": { "state": "fixed", "version": "1.0.3" } } }`，`state` 為 `open`／`fixed`／`closed`；網址填 `extra.feedbackStatusUrl`（或 `EXPO_PUBLIC_FEEDBACK_STATUS_URL`）。沒設定時「我的回報」只顯示編號
8. 驗證：用網頁版或手機送一筆測試回報，確認 issue 標籤、內文沒有名稱與金額、截圖在資料夾且未分享

## 6. 測試

- shared `test/feedback.test.ts`：環狀緩衝與保存期限、路由、網址只留主機、UUID／hex 截斷、金額與權杖、私有 IP 與座標、路徑、名稱代號（固定、長的先換、對照表不含名稱）、收集名稱、分段與刪段落、再模糊化、20 KB 截斷、限流、client、payload 檢查、狀態 JSON、同步與外部資料訊息格式
- app `__tests__/feedback.test.ts`：寫入時模糊化、500 字、errorLog 接入、加密區合併與對照表只有雜湊、2 秒合併寫入、重開後代號不變、清除；**不外洩**（建家庭、加物品、記帳含個人帳、同步失敗、自備金鑰）；Apps Script 送出、本機限流、錯誤處理。`__tests__/errorBoundary.test.tsx`
- `feedback/test/code.test.js`：規則同步、驗證、開 issue、token 只在標頭、`FEEDBACK_KEY`、限流與隔天重算、截圖不分享且只寫檔名、沒資料夾不收、GitHub 失敗
- e2e `e2e/feedback.web.js`（兩種建置）、`e2e/no-leak.web.js` 加掃回報內容與 `diag.log`

## 7. 支持開發、未來計畫、許願板（#55）

#55-A（本次）：畫面與公開 JSON；#55-B：Google Play 自由贊助、贊助者在 App 內許願與投票（Apps Script 用 Play Developer API 確認憑證）。

### 公開 JSON

- 產生：`feedback/public.js`（`buildPublic`）讀 repo 有 `wish` 或 `bug` 標籤的 issue（含已關閉）＋`feedback/goals.json`，只輸出編號、標題、票數、狀態、建立時間與版本，**不含內文、留言與帳號**
- 許願狀態：開著＋標籤「評估中」→ evaluating、「已排入」→ planned、其他 → wish；關閉（完成）→ done、關閉（不處理）→ declined；標題去掉 `[許願] ` 前綴
- 票數：issue 內文的 `<!-- lairen-votes: N -->`（#55-B 由 Apps Script 更新；現在可手動改）
- 回報狀態：`bug` 標籤的 issue；開著 → open、關閉（完成）→ fixed（版本取里程碑名稱）、關閉（不處理）→ closed
- 發布：`.github/workflows/support-public.yml` 每天台灣時間 03:17、手動執行、或 main 改了 `feedback/goals.json`／`public.js` 時，發布到 GitHub Pages（`https://<owner>.github.io/lairen-ai/public.json`）
- 測試：`feedback/test/public.test.js`（狀態對應、不含內文、分頁去重、token 只在標頭、輸出可被 App 解析）

### 擁有者操作

1. Settings → Pages → Build and deployment → Source 選「GitHub Actions」（**私人 repo 需付費方案**；repo 公開後免費）；Settings → Secrets and variables → Actions → Variables 新增 `SUPPORT_PAGES`＝`true`（沒設定時每日排程不執行，避免 Pages 沒開時每天失敗），再到 Actions 手動執行「支持開發公開 JSON」一次
2. 把網址填進 `app/app.json` 的 `expo.extra.supportPublicUrl`（或建置時設 `EXPO_PUBLIC_SUPPORT_PUBLIC_URL`）；也可以同時填進 `feedbackStatusUrl`，「我的回報」共用同一份
3. 建立標籤：`wish`、`評估中`、`已排入`
4. 集資進度：每月改 `feedback/goals.json`，例如 `{ "relay": { "raised": 1500, "target": 30000 } }`（三項 `relay`、`platforms`、`features`；目標金額由擁有者決定，未填的顯示「目標金額尚未公布」）
5. 每月評估：挑許願板「許願中」票數最多的一項，加「評估中」或「已排入」標籤，並更新 `@home/shared` `support.ts` 的 `ROADMAP`
6. GitHub Sponsors：開通後確認 `SPONSOR_URL`（`@home/shared` `support.ts`）
