# 安全設計與威脅模型

> 範圍：App（Android／網頁版）、家裡自架同步中繼（`relay/`）、Google 雲端硬碟同步、開發與發布流程。
> 原則：**本機優先、不經開發者伺服器**（docs/sync-design.md）。開發者不保管任何使用者資料或金鑰；所有機密只在家人的裝置。
> 相關 issue：#45（移除裝置換個人帳金鑰）、#52（移除裝置或成員換家庭金鑰與同步權杖）、#55（回報問題）、#56（機密加密保存）、#57（App 鎖與畫面保護）、#58（本文件、CI）、#59（安全等級）、#86（回報問題與診斷日誌）、#94（模組上鎖）、#92（天氣目前位置）、#93（自備金鑰分享給家人）、#95（親友圈）、#112（新功能整合補強）。

## 1. 資產

| 資產 | 存在哪裡 | 誰看得到 | 外洩後果 |
|---|---|---|---|
| 家庭資料（物品、帳目、計劃、車輛、照片） | 每台裝置；同步管道上是家庭金鑰加密的密文 | 家人 | 生活隱私外洩 |
| 個人帳（個人帳目、私人備註） | 每台裝置；紀錄裡是個人帳金鑰加密的密文 | 本人的裝置 | 家人或他人看到個人收支 |
| 裝置私鑰（X25519） | 裝置 `profile.keys` | 只有這台 | 可冒充這台收下新家庭金鑰／個人帳金鑰（#45、#52） |
| 家庭金鑰（各版本） | 裝置 `household.<id>`、邀請 QR | 家人裝置 | 讀得到家庭所有同步資料 |
| 同步權杖（中繼） | 裝置 `household.<id>.sync`、邀請 QR；中繼只存雜湊 | 家人裝置 | 可讀寫中繼上的密文（看不懂內容，但可塞垃圾或刪不掉的批次） |
| 個人帳金鑰（各版本） | 裝置 `household.<id>`、`profile.personalKey` | 本人的裝置 | 讀得到本人個人帳 |
| 配對碼 | 原本裝置 `household.<id>.pairing`、「我的另一台裝置」QR | 本人 | 10 分鐘內可冒充本人的新裝置取得個人帳金鑰 |
| 使用者自備金鑰（線上模型 `ai.online`、生活資訊 `life.keys`、雲端硬碟授權 `gdrive.auth`） | 裝置 | 本人 | 他人用你的額度、讀寫你的雲端硬碟 |
| 家人分享的金鑰（#93：TDX、氣象署、Open-Meteo、線上模型、解鎖碼） | 擁有者裝置（原本的位置）；家人裝置加密區 `keyshare.in`；紀錄裡是逐裝置封裝的密文 | 擁有者與收到封裝的家人裝置（看不到內容，只用來查資料） | 他人用擁有者的額度；**被移除的家人或裝置可能保有當時那一版** |
| 親友圈金鑰、各家唯讀權杖（#95） | 加入的那台裝置加密區 `circles`；邀請碼與回覆碼 | 圈內各家庭 | 讀得到圈內各家分享的物品名稱與借用狀態（不含位置、價格、家計簿） |
| 親友圈快取（其他家庭的發布內容，#95） | 一般快取 `circle.cache`（標準等級加密） | 本人裝置 | 親友家分享的物品名稱 |
| 加密備份碼（#56；#112 起可含自備金鑰與親友圈） | 使用者自己保管（分享、截圖、紙本） | 持有備份碼＋通關密語的人 | 家庭金鑰、同步權杖、個人帳金鑰；勾選時另含自備金鑰與親友圈金鑰、唯讀權杖 |
| #86 回報 Apps Script 的 GitHub token、`FEEDBACK_KEY`、截圖資料夾；Google Play 服務帳號 | Apps Script 指令碼屬性、擁有者的雲端硬碟、CI secrets | 開發者 | 冒名發 issue、看到使用者截圖、上架惡意版本 |
| 診斷日誌與代號對照表（#86） | 裝置加密區 `diag.log`、`diag.aliases` | 本人的裝置 | 已模糊化；對照表只有加鹽雜湊，外洩也看不到名稱 |
| 簽署金鑰（Android upload key）、解鎖碼私鑰（PR #54） | 開發者電腦或密碼管理器（不進 repo） | 開發者 | 發布惡意更新、偽造解鎖碼 |

## 2. 威脅與防護

| # | 威脅 | 目前防護 | 已知限制／後續 |
|---|---|---|---|
| T1 | **手機遺失或被借用** | #56：機密進 Keystore、資料以 DEK 加密；#57：選用 App 鎖（生物辨識／PIN、背景逾時上鎖）、#94：各模組分別上鎖（App 內 PIN、摘要／推播／小工具遮蔽）、「加強」等級 DEK 綁生物辨識、敏感畫面 FLAG_SECURE | 解鎖狀態被拿走仍可操作；root 手機可讀記憶體 |
| T2 | **備份外流**（Google 雲端備份、`adb backup`、電腦備份） | 無（`app.json` 未關閉備份） | #56：關閉 Android 備份／排除資料庫與 SecureStore，改用「加密匯出家庭金鑰」 |
| T3 | **同 Wi-Fi 竊聽** | 同步內容全部以家庭金鑰 AES-256-GCM 加密；中繼只看到密文；#57：`http://` 只接受私有網段並在連線前提示、公網一律 HTTPS（App 內 `checkUrlPolicy`；Android 系統層預設放行區網明文，§8.6） | 用 `http://` 區網中繼時同步權杖仍是明文 → 建議 Tailscale 或自架 TLS（relay/README.md）；邀請 QR 含金鑰，只在面對面時出示 |
| T4 | **惡意家庭成員或被移除的裝置** | 移除成員或裝置時換家庭金鑰、同步權杖、個人帳金鑰（#45、#52）；被移除裝置之後的紀錄不收 | 已在對方裝置上的資料收不回；紀錄沒有簽章，輪換前可預先登記假裝置（docs/sync-design.md §4.3）→ #59 硬體證明與裝置簽章 |
| T5 | **中繼主機被入侵** | 中繼只存密文與權杖雜湊（SHA-256），不理解內容；換權杖 compare-and-swap；**基本限流**（每 IP 每分鐘請求上限、權杖錯誤上限，#58） | 入侵者可刪除或拒絕服務（家人裝置仍有完整資料，可換新中繼）；可看到流量與檔案大小等中繼資料 |
| T6 | **惡意 App 網址**（邀請連結、分享進來的網址、線上模型網址） | 邀請碼有固定前綴與格式檢查、15 分鐘期限與一次性（#57）；自備金鑰綁定服務主機，網址一改就要重新輸入（#57） | 舊版 App 產生的邀請沒有期限（先接受） |
| T7 | **相依套件被植入** | `package-lock.json` 必提交、CI 用 `npm ci`；`npm run audit`（high 以上失敗就擋；已評估的例外放 `scripts/audit-allow.json`，每筆寫理由與到期日）；Dependabot 每週更新；CodeQL 掃描（#58） | 稽核只抓已知漏洞；新增原生套件需在 PR 說明來源與權限（見 §3） |
| T8 | **開發者帳號外洩**（GitHub、Google Play、Google Cloud） | 兩步驟驗證、最小權限權杖、到期與定期更換（§4）；secret scanning＋push protection；提交前檢查（`scripts/check-secrets.js`） | 需擁有者在帳號與 repo 設定開啟（見 §4） |
| T9 | **機密寫進紀錄或錯誤訊息** | 規則：家庭金鑰、同步權杖、個人帳金鑰、自備金鑰只存在裝置加密區，不寫進變更紀錄、不傳給中繼明文；自備金鑰可選擇以逐裝置端對端加密分享給家人（CLAUDE.md、#93）；**不外洩測試**（§5）；#57：統一 `redact()` 套用 console、錯誤紀錄、推播 | — |
| T11 | **被移除的成員或裝置保有家人分享的金鑰**（#93） | 逐裝置封裝：之後的版本只封給有效裝置（被移除的收不到）；收件端發現自己被移除或分享撤銷就刪除副本；移除畫面提醒到服務商後台換新金鑰（附連結）；AAD 綁收件裝置、紀錄 id、版本、服務別 | 已在對方裝置上的那一版收不回，只能到服務商換金鑰；被改造的 App 可以不刪副本 |
| T9 | **機密寫進紀錄或錯誤訊息** | 規則：家庭金鑰、同步權杖、個人帳金鑰、自備金鑰只存在裝置，不寫進變更紀錄、不傳給中繼明文（CLAUDE.md）；**不外洩測試**（§5）；#57：統一 `redact()` 套用 console、錯誤紀錄、推播 | — |
| T12 | **親友圈成員濫用或被移出後仍讀取**（#95） | 只發布使用者標記的物品（名稱、狀態、備註）；內容以圈金鑰加密、中繼看不到；唯讀權杖不能寫入、不能讀家庭同步資料；移出時換圈金鑰（逐家封裝）並換唯讀權杖；封鎖只在本機隱藏 | 已看過的內容收不回；寬限期內被移出者讀得到解不開的密文；圈內成員可轉發假成員資訊 |
| T10 | **回報問題洩漏個資**（#86：日誌、回報內容、截圖） | 日誌寫入時就模糊化、組裝時再一次、Apps Script 再一次（§9）；名稱換代號、對照表只存加鹽雜湊；日誌存加密區、不同步、不自動上傳；送出前完整預覽、可刪段落；截圖存擁有者雲端硬碟不分享、issue 只寫檔名 | issue 是公開的：使用者自己在描述裡寫的、不在名稱表裡的個資（例：朋友的名字）只能靠預覽時自己刪；代號只防「看得懂名稱」，同一份回報裡的使用行為仍看得到 |

## 3. Repo 與相依套件

- **CI**（`.github/workflows/ci.yml`）：每個 PR 跑 `npm ci` → 機密檢查 → shared／relay／app 測試 → app 與 relay 型別檢查 → 網頁版建置 → `npm run audit`（high 以上擋下，例外清單 `scripts/audit-allow.json` 有理由與到期日，過期自動失敗）
- **CodeQL**（GitHub Default setup，2026-12-22 repo 公開後啟用）：JavaScript／TypeScript 與 GitHub Actions，PR、main 與每週；查詢組建議設為 Extended
- **間接相依套件強制升級**（根目錄 `package.json` 的 `overrides`）：上游還沒升級但修補版相容時使用；目前 `plist` 5.0.1（GHSA-rwwr-mcmf-whxp，Expo iOS prebuild 已驗證）、`css-what` 8.1.0（react-native-svg）、`minimatch` 11.0.21 與 `glob` 14.0.6（只限 @expo/fingerprint、jest、test-exclude 7；glob 7、test-exclude 6 仍用 minimatch 3.x 舊 API，不動）。上游跟上後移除
- **Dependabot**（`.github/dependabot.yml`）：npm 與 GitHub Actions 每週；Expo／React Native 套件成組升級，Expo 大版本手動升級
- **提交前檢查**：`npm run hooks:install` 啟用 `.githooks/pre-commit` → `scripts/check-secrets.js` 擋下 `.env`、金鑰與簽署檔、服務帳號 JSON、PEM 私鑰、常見 API 金鑰樣式、家庭邀請碼、e2e 截圖；CI 以 `--all` 檢查全部已追蹤檔案。確定不是機密的行加上 `check-secrets: allow`
- **e2e 截圖**一律寫到 repo 外（`E2E_SHOTS`／`SHOTS`，預設系統暫存資料夾）
- **鎖定版本**：`package-lock.json` 必提交；**新增原生套件**（含 Expo config plugin）要在 PR 說明：來源（npm 套件、維護者）、需要的 Android 權限、會不會連網、是否讀寫機密
- 2026-11-24 稽核：升級 `zod` 3 → 4（GHSA-mrhx-c7xc-m3w5）、`vitest` 2 → 5（tinypool、vite 漏洞，只在開發用）；其餘為 moderate（jest、expo CLI 開發工具鏈），等 Expo SDK 更新

## 4. 營運

### 帳號
- GitHub、Google（含 Google Cloud Console、Apps Script）、Google Play Console **全部啟用兩步驟驗證**（建議用通行金鑰或實體金鑰，不用簡訊）
- Google Play：上傳金鑰與 Play App Signing 分開；上傳金鑰存在密碼管理器，不進 repo、不放雲端硬碟明文

### 權杖最小權限與更換
| 權杖 | 權限 | 到期 | 更換步驟 |
|---|---|---|---|
| GitHub fine-grained token（#86 回報 Apps Script 建 issue，docs/feedback.md） | 只限這個 repo、只有 Issues: Read and write | 90 天 | GitHub → Settings → Developer settings → Fine-grained tokens → Regenerate → 貼到 Apps Script「專案設定 → 指令碼屬性」→ 刪除舊的 |
| Apps Script `FEEDBACK_KEY`（#86，選用；打包在 App 裡，不是真正的機密，只擋隨手亂送） | 只能呼叫回報端點 | 每次發版或外洩時 | Apps Script 指令碼屬性換新值 → App `extra.feedbackKey` 換新值 → 發新版；舊版 App 回報會失敗（「請更新 App」），仍可用分享／複製 |
| Google Play 服務帳號（CI 上架用，若有） | 只有「發布到內部測試軌」 | 金鑰 90 天 | Google Cloud → IAM → 服務帳號 → 新增金鑰 → 更新 CI secret → 刪除舊金鑰 |
| Google OAuth 用戶端 ID（雲端硬碟同步） | `drive` 範圍、只限家人測試帳號 | 不會過期（不是機密） | — |
| 解鎖碼簽章私鑰（PR #54） | 只用來簽發解鎖碼 | 外洩時 | `node app/scripts/unlock-code.js keygen` → 換 `app.json` 的 `unlockPublicKey` → 發新版（舊解鎖碼失效，需重新簽發） |

- 權杖只放在 GitHub Actions secrets、Apps Script 指令碼屬性或密碼管理器；**不寫進程式碼、issue、PR 或 e2e 腳本**
- 疑似外洩：先撤銷舊權杖，再換新；在 GitHub 安全通報（不是公開 issue）記錄

### repo 設定（需擁有者在 GitHub 開啟）
- Settings → Code security：**Dependabot alerts**、**Dependabot security updates**、**Secret scanning**、**Push protection**、**Private vulnerability reporting**
- Code scanning：使用「Default setup」（repo 內不再放 codeql.yml，避免重複）；私人 repo 需要 GitHub Advanced Security（公開 repo 免費）
- Branch protection（main）：需要 PR、需要 CI 通過、禁止 force push

### 漏洞回報
- 見根目錄 `SECURITY.md`：用 GitHub「Report a vulnerability」私下回報，不要開公開 issue

## 5. 自動化安全測試

- **不外洩測試**（`e2e/no-leak.web.js`）：建立家庭 → 記家用帳與個人帳 → 設定自備金鑰 → 設定中繼 → 第二台加入並同步，之後掃描
  - 變更紀錄（`ops.<家庭>`）、中繼資料夾所有檔案、主控台錯誤與頁面錯誤
  - 要找的機密：家庭金鑰（各版本）、同步權杖、配對碼、裝置私鑰、個人帳金鑰、使用者自備金鑰；中繼另外檢查帳目文字
  - `STRICT_STORAGE=1` 時再檢查網頁 localStorage（#56 完成後啟用）
- **中繼**（`relay/test/relay.test.ts`）：沒有權杖／權杖錯誤／少一個字 401、舊權杖寫入 403、權杖錯誤超過上限 429（連正確權杖也暫時擋）、管理密碼猜錯計次、超量請求 429 與一分鐘後恢復
- **金鑰分享給家人**（#93）：`e2e/key-share.web.js`（兩個瀏覽器＋中繼，之後加入第三台）掃中繼資料夾、變更紀錄、localStorage、一般快取、回報日誌、主控台；shared／app `keyShare.test.ts`
- **親友圈**（#95）：`relay/test/circle.test.ts`（唯讀權杖不能寫入、不能讀家庭資料、版本不能倒退、換權杖寬限、家庭換權杖後不能發布、中繼只存密文）；`e2e/circle.web.js` 掃中繼資料夾（物品名稱、留言、圈金鑰、唯讀權杖）、對方的變更紀錄、localStorage
- **提交前檢查**（`scripts/check-secrets.test.js`）
- **回報問題**（#86）：`no-leak.web.js` 最後由 A 觸發含所有機密與名稱的錯誤後產生回報，掃描預覽全文與解開後的 `diag.log`（機密、家庭／成員名稱、帳目說明、金額）；app `__tests__/feedback.test.ts` 單元版；`feedback/test` 確認 Apps Script 遮罩規則與 shared 相同

## 6. 已知限制（彙整）

- App 鎖只擋畫面；解鎖後被拿走仍可操作。「加強」等級在生物辨識變更後金鑰失效，只能重設再用備份碼或邀請重新加入（§8.1）
- 舊版 App 產生的邀請碼沒有期限（§8.7）；Android 無法在 OS 層只放行私有網段（§8.6）
- 紀錄沒有簽章；被移除者在輪換前可預先登記假裝置 → #59
- 中繼限流只在記憶體、以 IP 計算（同一個 Wi-Fi 的家人共用額度；放在反向代理後要設 `TRUST_PROXY=1`，以 `X-Forwarded-For` 最後一個位址計算，請求自己帶的假位址躲不過限流）
- 網頁版的安全性受瀏覽器與擴充功能影響，建議只在自己的電腦使用


## 7. 本機機密加密（#56）

### 7.1 金鑰階層

```
              ┌──────────────────────────────── 手機（Android） ────────────────────────────────┐
              │ Android Keystore（硬體／TEE，不可匯出、不跟備份）                                 │
              │   └─ expo-secure-store                                                         │
              │        ├─ vault.dek  ：{ v:1, kid, key }  ← 資料加密金鑰 DEK（256-bit）          │
              │        └─ vault.meta ：{ level, dataMode, done, rememberByok }                   │
              │ SQLite home-cache.db                                                           │
              │   ├─ vault 表：機密（DEK 加密，一律）                                             │
              │   └─ kv 表  ：一般資料（「標準」DEK 加密／「基本」明文）                            │
              │ SQLite home-ops.db：ops.body（同 kv 表）；id／裝置／流水號／HLC 留明文供索引          │
              └────────────────────────────────────────────────────────────────────────────────┘
              ┌──────────────────────────────── 網頁版 ─────────────────────────────────────────┐
              │ IndexedDB home-vault                                                           │
              │   ├─ meta.dek   ：不可匯出的 WebCrypto CryptoKey（AES-GCM 256）＋ kid              │
              │   ├─ meta.state ：同 vault.meta                                                 │
              │   └─ secrets    ：機密密文                                                       │
              │ sessionStorage vault.*：自備金鑰密文（沒勾「記住」時，關閉分頁即清除）               │
              │ localStorage：一般資料與變更紀錄的密文                                             │
              └────────────────────────────────────────────────────────────────────────────────┘
```

### 7.2 存放位置

| 資料 | 鍵名 | 位置 | 基本 | 標準 |
|---|---|---|---|---|
| 資料加密金鑰 DEK | `vault.dek` | SecureStore（Keystore 包裝）／IndexedDB 不可匯出 CryptoKey | — | — |
| 裝置私鑰與公鑰 | `device.keys` | 加密區 | 加密 | 加密 |
| 這台自己的個人帳金鑰 | `device.personalKey` | 加密區 | 加密 | 加密 |
| 家庭金鑰環、同步權杖、個人帳金鑰環、配對碼、待完成換金鑰 | `household.<id>` | 加密區 | 加密 | 加密 |
| 線上模型設定與金鑰 | `ai.online` | 加密區（網頁預設 sessionStorage） | 加密 | 加密 |
| 生活資訊金鑰 | `life.keys` | 加密區（網頁預設 sessionStorage） | 加密 | 加密 |
| 雲端硬碟授權 | `gdrive.auth` | 加密區 | 加密 | 加密 |
| 購買憑證（PR #54） | `life.entitlement` | 加密區 | 加密 | 加密 |
| 診斷日誌、代號對照表（#86） | `diag.log`、`diag.aliases` | 加密區 | 加密 | 加密 |
| 金鑰分享設定（要分享的服務、指紋的鹽，#93） | `keyshare` | 加密區 | 加密 | 加密 |
| 家人分享給這台的金鑰（#93） | `keyshare.in` | 加密區（網頁預設 sessionStorage） | 加密 | 加密 |
| 使用聲明同意紀錄（#90，只有版本與時間） | `legal.consent` | 一般快取 | 明文 | 加密 |
| 親友圈金鑰環、圈私鑰、唯讀權杖、我的申請（#95） | `circles` | 加密區 | 加密 | 加密 |
| 親友圈快取（其他家庭的發布內容，#95） | `circle.cache` | 一般快取 | 明文 | 加密 |
| profile 非機密部分（裝置 id、成員 id、家庭 id、流水號） | `profile` | 一般快取 | 明文 | 加密 |
| 家庭資料快照、照片快取、對話、設定、生活資訊快取 | 其他鍵 | 一般快取 | 明文 | 加密 |
| 變更紀錄內容 | `ops.body`／網頁 `ops.<家庭>` | ops 表／一般快取 | 明文 | 加密 |

- 加密格式：`enc1:<kid>:<base64url(nonce12 ‖ 密文＋tag16)>`，AES-256-GCM；AAD＝`d:<鍵名>`（資料）、`s:<鍵名>`（機密）、`o:<家庭>:<紀錄 id>`（紀錄），密文不能被搬到別的鍵使用
- `kid` 不符或驗證失敗 → 當作沒有資料（例如還原到新手機），App 不會壞；同步時會從家人那邊再取得
- 機密寫入後**讀回比對**才算成功；`persist` 遇到機密鍵名直接丟錯，單元測試掃描原始碼不得用 `persist` 存取機密、只有資料層能碰 localStorage／SecureStore

### 7.3 遷移（交易式、可中斷、不遺失）
1. 取得或建立 DEK（寫入後讀回）；SecureStore **讀取丟錯**時重試 3 次後放棄，不會重建 DEK（避免把現有資料變成解不開）
2. 舊版明文機密：複製到加密區 → 讀回比對 → 刪明文；中斷時明文還在，下次重做。PR #54 版本直接存在 SecureStore 的機密，第一次讀取時搬進 vault 表
3. profile 內的明文金鑰：搬進 `device.keys`／`device.personalKey` 並讀回確認後，才改寫 profile
4. 資料：背景就地轉換（kv 逐筆 compare-and-swap，App 同時寫入的新值不會被蓋掉；ops 每 200 筆一個 SQLite 交易），完成才標記 `done`

### 7.4 安全等級（#59）
- `basic` 基本：資料不加密、機密仍加密；只限手機，且未設定同步或同步到**私有網段**的自架中繼（或這台標記為自架，§14.4）；Google 雲端硬碟、公網中繼不能選。同步網址改成公網時自動回到「標準」並重新加密本機資料
- `standard` 標準（預設）
- `enhanced` 加強（#57，§8.1）：DEK 綁生物辨識；`highest` 最高（#59，§14.1）：加強＋安全晶片內的裝置身分金鑰
- 切換：先改寫入模式，再就地轉換既有資料，可中斷；畫面用 ConfirmDialog 列出代價與「不可復原的情況」；往下切先驗證 App 鎖（沒有生物辨識或螢幕鎖的手機照舊切換）

### 7.5 備份排除
- `android.allowBackup: false`＋自訂 plugin `plugins/withBackupRules.js` 寫 `dataExtractionRules`（雲端備份與**裝置對裝置轉移**都排除全部網域）與 `fullBackupContent`
- expo-secure-store 的 `configureAndroidBackup` 設 false，避免兩組規則衝突
- Keystore 金鑰本來就不會跟著備份；即使備份被帶走，也只有解不開的密文

### 7.6 加密匯出家庭金鑰（換手機）
- #112 內容版本 2（前綴仍是 `homeinvbak1:`，信封與 KDF 不變）：擁有者勾選「自備金鑰（`ai.online`、`life.keys`）」「親友圈（`circles`，只限這個家庭）」是否放入，預設都勾；**App 內 PIN、App 鎖與模組上鎖設定、`keyshare`／`keyshare.in` 不放**。v1 照常還原；還原後一次性提示需要重新設定的項目；還原時不覆蓋新手機已有的自備金鑰
- 取捨：備份本身已用通關密語（scrypt＋AES-256-GCM）加密，多放自備金鑰與圈金鑰不改變威脅模型（拿到備份碼＋通關密語本來就拿得到家庭金鑰與同步權杖）；但外洩影響範圍變大（他人額度、親友圈內容），所以讓擁有者可以不勾
- 備份碼超過 2,000 字（QR Code 放不下）只提供分享與複製文字
- 「家庭與設定 → 安全性 → 加密匯出家庭金鑰」：通關密語至少 10 字（NFKC 正規化，兩次一致）→ QR Code＋文字（可分享）
- 格式：`homeinvbak1:` + base64url(`{ v:1, kdf:{ name:'scrypt', N:32768, r:8, p:3, salt }, nonce, ct }`)；AES-256-GCM，AAD＝`homeinvbak1|scrypt|N|r|p|salt`（降低參數會解不開）；解密時拒絕超過 N=2^20、r/p=16、256 MB 的參數
- KDF 取捨：scrypt N=2^17 需要 128 MB，手機 JS 引擎可能撐不住；採 OWASP 建議組合中記憶體 32 MB 的一組（N=2^15、r=8、p=3），電腦約 0.3 秒、手機預估數秒（需實機確認）
- 內容：家庭 id、名稱、成員 id、家庭金鑰環、同步設定、個人帳金鑰環、原本裝置自己的個人帳金鑰（v2 另有勾選的自備金鑰與親友圈）；**不含裝置私鑰、配對碼、待完成的換金鑰、App 內 PIN**
- 匯入：「加入家庭」貼上或掃描備份碼 → 通關密語 → 以同一位成員加入（不建立新成員），登記新手機的公鑰，直接持有個人帳金鑰；舊手機之後可在「我的裝置」移除

### 7.7 網頁版
- 不可匯出的 CryptoKey：拿不走金鑰本身；機密不再以明文放在 localStorage
- 自備金鑰預設只存本次工作階段（sessionStorage 密文），「安全性」可勾「在這台電腦記住」
- 設定頁標示「網頁版較不安全，建議只在自己的電腦使用」；網頁只能選「標準」
- 非安全來源（http 區網 IP，沒有 `crypto.subtle`）退回純 JS、原始金鑰存 IndexedDB，並標示「加密較弱」；沒有 IndexedDB 時金鑰只在記憶體

### 7.8 已知限制
- 不可匯出只防「把金鑰複製走」：同網域的惡意腳本或擴充功能仍能叫用金鑰解密（e2e 的 `e2e/lib/local.js` 就是這樣讀資料）
- 手機被 root、或在解鎖狀態被拿走，仍可透過 App 看到資料 → #57 App 鎖
- Keystore 金鑰失效（重設手機、部分廠商系統更新、#59 加強等級更換指紋）時本機資料解不開，只能靠家人同步或加密匯出還原
- 遷移前已被 Android 備份帶走的舊明文無法收回（需使用者到 Google 帳戶刪除舊備份）
- 快照每次寫入都整份加密：資料量大時（數 MB）約零點幾秒，需實機確認效能；網頁 localStorage 加密後體積約增加三分之一，照片多時可能接近瀏覽器容量上限
- 備份碼加通關密語＝家庭金鑰與同步權杖；通關密語太弱仍可被離線猜測


## 8. App 鎖、畫面保護、自備金鑰防護、記錄遮罩、網路與邀請碼（#57，需統籌確認）

設計方案與討論：issue #57 留言。設定都在「家庭與設定 → 安全性」（與 #59 共用）。

### 8.1 「加強」等級：DEK 綁生物辨識
- 只限手機（網頁版只能「標準」）、手機要有設定生物辨識
- DEK 位元組不變，只換保存方式（`app/src/data/dekStore.ts`）：標準 `vault.dek`（SecureStore，不需驗證）；加強 `vault.dek.auth`（SecureStore `requireAuthentication: true`，Keystore 金鑰要通過生物辨識才能用，新增或刪除指紋／臉部時失效）
- 切換（兩個方向一樣，可中斷重試）：`meta.pendingLevel`＝目標 → 讀出 DEK → 寫到目標位置 → 讀回比對（加強會跳一次生物辨識）→ `meta.level`＝目標、清掉 `pendingLevel` → 最後才刪舊位置。開 App 時若有 `pendingLevel` 先完成；加強等級若還留著不需驗證的副本會補刪
- 往加強：先把資料轉成加密（基本 → 加強），再綁生物辨識；離開加強：先把 DEK 搬回標準，再改資料模式
- 金鑰失效：`meta.hasDek` 且加強位置讀到 null → `DekLostError`，**不默默重建**；畫面說明並提供「重設加密金鑰」（回到標準、新 DEK，舊資料當作沒有，之後用備份碼或邀請重新加入）
- 加強等級強制 App 鎖「開 App 時」。DEK 取出後留在記憶體直到 App 結束；逾時重新上鎖用 LocalAuthentication，不重讀 DEK（避免背景同步時跳出生物辨識）

### 8.2 App 鎖（`app/src/data/appLock.ts`、`app/src/features/AppLock.tsx`）
- `expo-local-authentication`（指紋／臉部／裝置 PIN）；設定存在 `vault.meta.appLock`（SecureStore，不同步、不寫變更紀錄）
- 模式：開 App 時（整個 App 顯示鎖定畫面）／只在敏感畫面（個人帳、備份碼、邀請碼與配對碼、親友圈邀請碼與回覆碼、自備金鑰的「顯示」）
- 背景超過 1／5／15 分鐘（預設 5）或「直到離開 App」（#94，一進背景就上鎖）回前景重新上鎖；開啟或修改設定前先驗證一次；這個時間與模組上鎖（§8.12）共用
- 沒有生物辨識硬體或螢幕鎖的手機、網頁版不能開；不開時維持現狀

### 8.3 畫面保護（FLAG_SECURE）
- `expo-screen-capture` 的 `preventScreenCaptureAsync`，**只在敏感畫面開啟、離開就關**（巢狀計數）：邀請碼／配對碼面板、加密匯出家庭金鑰面板、線上模型設定、生活資訊金鑰表單、家計簿「我的個人帳」、親友圈邀請碼（含圈金鑰）與回覆碼（含唯讀權杖，#112；App 鎖「只在敏感畫面」時先解鎖）
- 同時讓最近使用的 App 畫面不顯示內容（Android）

### 8.4 自備金鑰主機白名單
- 每把金鑰存 `boundHost`（協定＋主機＋埠，小寫）。內建服務是固定主機（`KEY_HOSTS`：Gemini、Claude、OpenAI、TDX、氣象署、Open-Meteo 商用）；相容服務是使用者填的網址
- 送出前 `canSendKey(boundHost, url)`：協定、主機、埠完全相同才送（不接受子網域、不同埠、http/https 互換）；不符就不發請求
- 設定畫面換服務或網址 → 金鑰清空、要重新輸入；已存的金鑰只顯示末 4 碼（`maskSecret`），「顯示」要先驗證（App 鎖或裝置驗證；網頁版直接顯示），可「刪除金鑰」
- 生活資訊金鑰的端點寫死在程式裡，單元測試確認都在白名單
- #106 通訊錄：`redact()` 另遮 tel:／sms: 連結、LINE／WhatsApp／Telegram／Messenger 連結、沒有分隔的市話與 +886 市話；聯絡人資料不送線上模型（`scrubOnlineRequest` contacts／contactInfo）；私人聯絡人與沒分享的成員卡用個人帳金鑰加密；動作只用系統連結，不要求電話、簡訊、通訊錄權限
- 測試連線的失敗訊息經過 `redact()`；金鑰不進變更紀錄、不同步、不放邀請碼（沿用 #56）

### 8.5 私有網段判斷（`@home/shared` `isPrivateHost`）
- IPv4 `10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`127.0.0.0/8`；IPv6 `::1`；`localhost`
- 不算私有：主機名稱（`nas.local` 等，DNS 可被改到公網）、`169.254.0.0/16`、`100.64.0.0/10`（CGNAT／Tailscale）、`fe80::`
- `checkUrlPolicy(url, 'key' | 'sync')`：HTTPS 一律可以；`http://` 只限私有網段並回傳警告（金鑰會明文傳送／同步：中繼 0.4 以上不送權杖本身，仍建議 HTTPS）；其他協定、網址含帳密都拒絕。用在線上模型設定與送出、同步中繼設定

### 8.6 Android `network_security_config`（`app/plugins/withNetworkSecurity.js`）
- 只信任系統 CA（不信任使用者自行安裝的憑證）
- Android 的設定只能列網域或單一 IP，不能寫網段，也不能在執行時開關。為了自架 NAS／家中中繼（`http://192.168.x.x`）與 LM Studio，**`extra.allowLanCleartext` 預設 `true`**（擁有者決定，PR #78）：OS 層 `base-config cleartextTrafficPermitted="true"`
- 真正的把關在 App 內：所有使用者輸入的網址（同步中繼、相容服務）都經過 `checkUrlPolicy`——**公網一律 HTTPS**；`http://` 只限私有網段（§8.5），設定畫面在按「連線」／「測試」之前就顯示警告（同步權杖或金鑰會明文傳送）；內建服務的主機都是 HTTPS 寫死在程式裡
- 要在 OS 層完全禁止明文（例：只用 HTTPS 的發行版）：設 `extra.allowLanCleartext: false` 重新打包，例外只剩 `localhost`、`127.0.0.1`、`10.0.2.2`
- 自架 TLS 做法：relay/README.md「自架 TLS」（Tailscale serve、Caddy、NAS 反向代理）

### 8.7 邀請碼與配對碼
- 家人邀請 QR（`InvitePayload`）加 `exp`（產生後 15 分鐘，`INVITE_QR_TTL_MS`）與 `nonce`；打開「邀請家人」時產生，畫面倒數，逾時或被用過自動換新
- 加入時：過期（含 exp 比現在晚超過 16 分鐘的竄改）拒絕；拉到家庭資料後若已有成員帶同一個 `inviteNonce` 拒絕（一次性）；新成員資料寫 `inviteNonce`（只有 nonce，不含金鑰）
- 配對碼（加入我的另一台裝置）維持 10 分鐘、用過即刪；QR 也帶 `exp`，畫面倒數，過期後不再顯示
- 舊版 App 產生的邀請沒有 `exp`：**1.0 前接受**（過渡，避免家人沒更新就加不進來），**1.0 起拒收**（擁有者決定，PR #78；程式 `inviteFreshness` 留 `TODO(1.0)`）
- 限制：邀請 QR 本身含家庭金鑰，期限只擋住「事後才拿到截圖或文字的人」；兩人同時用同一組加入（還沒同步到對方）都會成功；真正的防線仍是面對面出示＋移除成員時換金鑰（#52）

### 8.7.1 NAS 中繼配對（#105）
- 中繼設定網頁 `/setup` 只回應家裡網路的直接連線：來源 IP 必須是私有網段，且不能帶 `X-Forwarded-For`、`Forwarded`、`X-Real-IP`、`CF-Connecting-IP`、`True-Client-IP`、`Tailscale-User-Login`（反向代理、Cloudflare Tunnel、Tailscale serve 在本機轉送時來源是 127.0.0.1，靠這些標頭擋掉）；`SETUP_PAGE=0` 可關閉
- 配對 QR＝中繼位址（Host 為私有 IP 才產生）＋選填外網位址＋一次性配對碼；**不含家庭金鑰、同步權杖、管理密碼**
- 配對碼 8 碼（去掉易混淆字元）、10 分鐘、用一次就失效、只放記憶體（重啟失效）、同時最多 5 組；錯誤計入權杖錯誤限流（每 IP 每分鐘 30 次）。它的權限只等於「用管理密碼登記一個新家庭」，不能讀寫任何已登記的家庭
- 管理密碼：`RELAY_SECRET` 優先；Docker 映像預設 `AUTO_SECRET=1`，自動產生 24 bytes 隨機值存 `DATA_DIR/relay-secret`（權限 600），不顯示在網頁
- 設定網頁：`Cache-Control: no-store`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`、CSP `default-src 'none'`（不載入外部資源）
- 外網位址（`alt`）存在同步設定（裝置 `household.<id>`），跟邀請碼給家人；同樣套用 §8.5 網址政策（外網一律 https）。連不上時依序試兩個位址，請求每次重新簽章
- `/health` 公開回傳版本與剩餘空間（不含家庭數）；家庭數只顯示在設定網頁

- #105-B 區網廣播（mDNS `_lairen._tcp`）：TXT 只有版本、中繼代號（8 碼，`DATA_DIR/relay-id`）與設定網頁路徑，不含密碼或配對碼；`MDNS=0` 關閉。App 只收私有網段 IPv4（`foundRelays`）。**同一個 Wi-Fi 上的人可廣播假的中繼**：自動找到的仍要輸入設定網頁上的配對碼並核對代號；即使連到假的中繼，它只拿到家庭金鑰加密的密文與這個家庭的同步權杖（看不到內容），風險是資料不同步，不是外洩
- Android 原生模組 `expo-lan-discovery` 新增一般權限 `ACCESS_WIFI_STATE`、`CHANGE_WIFI_MULTICAST_STATE`（搜尋期間持有 MulticastLock，結束即釋放），不需要位置權限

### 8.8 記錄與錯誤遮罩（`@home/shared` `redact()`、`app/src/data/errorLog.ts`）
- `redact()` 遮成 `[已遮蔽:種類]`：`sk-…`、`Bearer`、`AIza…`、JWT、GitHub／Slack 權杖、PEM 私鑰、`homeinv1:`／`homeinvbak1:`、網址或 JSON 的 `token=`／`key=`／`apikey=`／`secret=`／`password=`、40 字以上的 base64url／hex 長字串、電子發票號碼、Email、台灣手機與市話、金額（`NT$`、`$`、`元`）；可用 `keep` 保留特定種類
- `installLogGuards()`（開 App 時）：正式版 `console.log`／`info`／`debug` 不輸出；`warn`／`error` 遮蔽後才輸出並記錄；全域錯誤（手機 `ErrorUtils`、網頁 `error`／`unhandledrejection`）也記錄
- 錯誤紀錄只在記憶體、最多 50 筆，「安全性 → 錯誤紀錄」可預覽與清除；#86 每一筆經 `onErrorCaptured` 進診斷日誌（§9）
- #86 補強：20～39 字、同時有大寫、小寫、數字的 base64url 也遮成 token（同步權杖 24 bytes＝32 字原本漏掉）；UUID 與 hex id 沒有大寫不受影響
- 推播（本機通知）標題與內容先 `redact()`（會出現在鎖定畫面）

### 8.9 語音喚醒（依 #57 補充）
- 原生模組 `isOnDeviceAvailable()`、`requireOffline`：喚醒聆聽一律 `createOnDeviceSpeechRecognizer`，沒有離線辨識就回報 `offline` 錯誤，不退回一般辨識；設定頁停用開關並說明
- 麥克風鍵（單句）沒有離線辨識時用一般辨識，輸入列提示「這句話會送到手機的語音服務辨識」
- 開啟喚醒前 ConfirmDialog 說明：App 開著時麥克風持續聆聽、聲音只在手機上辨識、不送出也不存檔

### 8.10 新增的原生套件
| 套件 | 來源 | Android 權限 | 連網 | 機密 |
|---|---|---|---|---|
| `expo-local-authentication` ~58.0.3 | Expo 官方（npm `expo-local-authentication`） | `USE_BIOMETRIC`、`USE_FINGERPRINT` | 否 | 不讀寫機密，只回傳驗證成功與否 |
| `expo-clipboard` ~58.0.4（#86） | Expo 官方（npm `expo-clipboard`） | 無 | 否 | 否（只寫入使用者按「複製」的回報文字） |
| `expo-location` ~58.0.22（#92） | Expo 官方（npm `expo-location`） | 只留 `ACCESS_COARSE_LOCATION`（FINE、BACKGROUND、FOREGROUND_SERVICE_LOCATION 以 blockedPermissions 移除） | 否 | 否（座標只存一般快取 `life.gps`） |
| `expo-screen-capture` ~58.0.6 | Expo 官方（npm `expo-screen-capture`） | `DETECT_SCREEN_CAPTURE`（34+）；套件另外宣告 `READ_EXTERNAL_STORAGE`（≤32）、`READ_MEDIA_IMAGES`（33）給截圖偵測用：`READ_MEDIA_IMAGES` 已用 app.json `android.blockedPermissions` 移除（連同 `READ_MEDIA_VIDEO`）；`READ_EXTERNAL_STORAGE`（maxSdkVersion 32）保留，Android 12 以下從相簿選照片要用（#79） | 否 | 否 |
| `expo-speech` ~58.0.4（#113） | Expo 官方（npm `expo-speech`） | 無（只宣告查詢系統文字轉語音服務） | 否（用手機的語音引擎；是否連網依使用者選的引擎） | 否（只念招呼語，不念帳目或金鑰） |
| `expo-calendar` ~58.0.8（#80 ④） | Expo 官方（npm `expo-calendar`） | `READ_CALENDAR`、`WRITE_CALENDAR`（只在使用者開啟「同步到手機月曆」或「顯示手機月曆行程」時請求） | 否（寫入手機的 Calendar Provider，由手機的帳號同步；App 不連網） | 否；行程標題會存進使用者選的月曆帳號（設定頁說明）；對照表 `calsync.map.<家庭>` 只存裝置、不同步 |

### 8.11 Android 權限最小化（PR #78、#79）
- app.json `android.blockedPermissions`：`android.permission.READ_MEDIA_IMAGES`、`android.permission.READ_MEDIA_VIDEO`（套件帶進來但 App 用不到；Android 13 以上選照片走系統相片挑選器，不需要權限）
- 保留 `READ_EXTERNAL_STORAGE`（maxSdkVersion 32）：Android 12 以下選照片要用
- 單元測試 `app/__tests__/permissions.test.ts` 確認 blockedPermissions 設定

### 8.12 模組上鎖（#94，`app/src/data/moduleLock.ts`、`app/src/data/pin.ts`、`@home/shared` `pinLock.ts`、`app/src/features/ModuleLock.tsx`）
- 「安全性 → 模組上鎖」：倉管、家計簿、家庭計劃、車輛、生活資訊（已開放的模組，之後新增的模組自動出現）與助手，各自開關「進入時需要驗證」；個人帳維持原有獨立鎖（§8.2 敏感畫面）
- 親友圈（#112）：`/circles` 歸在**倉管**（`AREA_MODULE`）——倉管上鎖時進親友圈要驗證、倉管停用時導回起始模組；借用通知類別 Loan 歸倉管（通知中心只寫「居家倉管有 N 筆待處理」、推播改通用文字）；倉管首頁的「親友借用」區塊在倉管畫面內，跟著被蓋住
- 設定存 `vault.meta.moduleLock`（`{ modules, timeoutMin }`，只在這台裝置，不同步、不寫變更紀錄）；鎖只影響這台裝置的顯示與操作，不影響同步
- 驗證：生物辨識／裝置密碼（沿用 #57 `authenticate`），或 App 內 PIN；兩者都沒有（網頁版沒設 PIN）不能開。開啟不需驗證；**關閉、改逾時、變更或移除 PIN 前先驗證**（有 PIN 用 PIN，否則用生物辨識）
- App 內 PIN：4–6 位數字（不可全部同一數字）；加密區 `lock.pin` 只存 PBKDF2-SHA256（20,000 次，次數記在紀錄裡）雜湊＋16 bytes 隨機鹽；連續錯 5 次冷卻 30 秒，之後每錯一次冷卻加倍（上限 30 分鐘），答對歸零；錯誤次數與冷卻寫回加密區，重開 App 仍有效
- 忘記 PIN：用生物辨識或裝置密碼驗證後清除 PIN（之後在安全性設定新的）；兩者都不能用時只能清除 App 資料，再用備份碼或家人邀請重新加入（解鎖畫面說明）
- 解鎖各模組分開計算；逾時與 App 鎖共用（App 鎖開著用 App 鎖的時間，設定頁同時寫兩邊），背景超過時間回前景全部重新上鎖；剛開啟上鎖的模組立即上鎖
- 不外露（「看不到」＝已上鎖且這次還沒解鎖）：
  - 模組畫面：整個被解鎖面板蓋住，底下畫面對輔助工具隱藏（`aria-hidden`／`no-hide-descendants`）
  - 模組選單摘要顯示「已上鎖」；通知中心待處理只寫「家計簿有 2 筆待處理」，已處理不列上鎖模組；倉管首頁「金額待補」改成「家計簿有 N 筆待處理」、隱藏「記帳」快速動作（會帶出最近帳目），預約採購不提行程名稱
  - 生活資訊今天頁：倉管上鎖不列物品相關提醒與回收警示、家庭計劃上鎖不提行程、家計簿或倉管上鎖不對發票
  - 助手：意圖用到上鎖模組（查庫存、記採購／使用／丟棄／設備 → 倉管；分析 → 家計簿；快速里程 → 車輛；照片 → 倉管）先要求解鎖才回答；倉管上鎖時不把物品名稱送給線上模型
  - 全域搜尋：App 目前沒有跨模組的全域搜尋；`filterByModule` 留給之後的搜尋使用
- App 外（不管有沒有解鎖，只要上鎖）：推播標題改「家計簿有新的提醒」、內容「解鎖後查看內容」、點開到通知中心（不帶 id）；同一則摘要混了上鎖模組就整則通用。桌面小工具（顯示倉管資料）倉管上鎖時今日摘要、採購清單、賣場模式只顯示「已上鎖・點開解鎖」（載具條碼不屬於模組，照常）
- FLAG_SECURE：所在模組有上鎖就開啟（截圖與最近使用畫面預覽都不顯示內容），離開就恢復
- 限制：鎖只擋畫面，資料在本機仍依安全等級加密，不是另外加密；被拿走時若模組已解鎖仍可操作；網頁版 PIN 的保護受 §7.8 限制

### 8.13 位置（#92，天氣「目前位置」）
- 用途：只用來找最近的鄉鎮區、顯示當地天氣；使用者在生活資訊首次開啟時選擇要不要用（說明用途），之後可在生活資訊設定關閉
- 精度與時機：`expo-location` `Accuracy.Low`、只在前景（開啟生活資訊或回前景，30 分鐘內不重複定位）；不在背景定位、沒有定位前景服務
- Android 權限：只有 `ACCESS_COARSE_LOCATION`；app.json `android.blockedPermissions` 擋掉 `ACCESS_FINE_LOCATION`、`ACCESS_BACKGROUND_LOCATION`、`FOREGROUND_SERVICE_LOCATION`（expo-location 套件 manifest 會帶 FINE）；config plugin 關閉背景、前景服務、動作辨識與 iOS 完整精確度（`isIosReducedAccuracyByDefault`）
- 不上傳：座標只存在這台裝置的 `life.gps`（小數 3 位），不同步、不寫變更紀錄；回報日誌只記「定位成功／定位失敗」
- 天氣服務（Open-Meteo）只收到**最近鄉鎮區的中心點**（districts.ts 內建的概略座標），不是裝置座標；e2e `gps-weather.web.js` 檢查請求不含精確座標
- 關閉即刪除座標、鄉鎮區與該鄉鎮區的天氣／空品快取（手動地點也在用的保留）
- 新增原生套件：`expo-location` ~58.0.22（Expo 官方，npm `expo-location`）；Android 權限如上（只留 COARSE）；本身不連網（網頁版用瀏覽器 geolocation）；不讀寫機密
- 隱私權政策 1.1.0 已補「概略位置」權限：用途、精度（概略、前景）、不上傳、只送鄉鎮區中心點給天氣服務、可隨時關閉並刪除

## 9. 回報問題與診斷日誌（#86，需統籌確認）

設計與部署：docs/feedback.md；方案與統籌確認：issue #86 留言。

### 9.1 資料流
```
畫面／同步／生活資訊／錯誤 ──寫入時模糊化──▶ diagLog（記憶體）──2 秒合併──▶ 加密區 diag.log（不同步、不上傳）
                                                     │
                     使用者按「預覽」 ◀────────────────┘
                          │ reportSections（模糊化）→ 刪段落 → renderReport（再模糊化、20 KB）
                          ▼
         分享／複製（使用者自己選對象）     或     Apps Script（HTTPS）──scrub 再遮一次──▶ GitHub issue（公開）
                                                        └─ 截圖 ─▶ 擁有者雲端硬碟資料夾（不分享），issue 只寫檔名
```

### 9.2 不記與不送
- 不記：網址路徑與查詢（只留主機，私有網段＝家用網路）、權杖、回應內容、名稱（換代號）、金額（redact）、資料 id（UUID 前 4 碼）、路由裡的 id 與查詢參數、使用者目錄
- 對照表 `diag.aliases` 只存「加鹽雜湊 → 代號」，鹽值與對照表都不送出
- `client`＝SHA-256(隨機回報 id)，和同步用的裝置 id、成員 id 無關；限流只靠這個值
- GitHub token 只放 Apps Script 指令碼屬性；App 端沒有任何 GitHub 權杖。Apps Script 網址沒設定時隱藏該管道
- 截圖：選填、送出前預覽、只走 Apps Script；存擁有者雲端硬碟（`drive.file` 範圍、指令碼自己建立的資料夾）不分享

### 9.3 已知限制
- issue 是公開的：使用者自己在描述裡打的、不在本機資料裡的名字或個資，模糊化認不出來 → 預覽畫面提示並可刪段落
- 名稱要 2 個字以上才換；單一字元的名稱（例：成員叫「我」）不換
- 刻意寫成「看起來像權杖」的長字串（20 字以上、大小寫加數字）會被遮掉，可能遮到無害的識別字
- 網頁版日誌存在 IndexedDB 加密區，仍受 §7.8 限制（同網域腳本可叫用金鑰解密）
- 搖一搖回報延後（需要感應器原生套件）

## 10. 自備金鑰分享給家人（#93，需統籌確認）

設計：docs/sync-design.md §4.5；方案：issue #93 留言（擁有者決定逐裝置點對點封裝）。

- **不經開發者、中繼看不到**：封裝在擁有者裝置完成，用每台收件裝置的 X25519 公鑰各封一份；同步管道只轉送（外層家庭金鑰加密的）密文
- **AAD**：家庭 id、分享紀錄 id、服務別、版本、收件裝置 id 與公鑰、寄件裝置 id 與公鑰——錯裝置、錯家庭、錯版本、錯服務、冒用寄件裝置、竄改都解不開（shared `keyShare.test.ts`）
- **收件檢查**：擁有者裝置要在成員資料裡、公鑰一致、成員沒被刪除、裝置沒被移除；內容通過主機白名單（#57）；分享紀錄的主機被改也不收
- **可撤銷**：停止分享或清除金鑰 → 封裝全部刪除，各裝置刪副本；換金鑰 → 新版本只封給目前有效裝置
- **不可分享**：家庭金鑰、個人帳金鑰、同步權杖、雲端硬碟授權（型別、`isShareableService`、`mutations.keyShare`）
- **不外洩**：`e2e/key-share.web.js` 掃中繼資料夾、三台裝置的變更紀錄（解密後）、localStorage 原始值、一般快取、`diag.log`、主控台；`redact()` 補 `client_secret`／`clientSecret`（App 與 Apps Script 同步）；TDX 權杖快取只存 Client ID 雜湊，分享撤銷時清除用分享金鑰換來的權杖
- **已知限制**：被移除者手上已有的那一版無法收回 → 提醒到服務商後台換新金鑰；改造過的 App 可以保留副本；擁有者裝置離線時新裝置要等它上線才補封

## 11. 親友圈（#95，需統籌確認）

設計：docs/sync-design.md §4.6；方案：issue #95 留言。

- **不經開發者**：各家只寫自己的管道（自架中繼的圈 namespace 或自己的雲端硬碟檔案），內容以圈金鑰端對端加密
- **最小揭露**：只發布使用者在物品頁標記的物品名稱、狀態、備註與家庭暱稱；位置、價格、購買資訊、序號、家計簿、未標記物品不發布（單元測試掃描）
- **資料歸屬**：對方家庭的內容只存本機圈快取（可清除），不寫入自家變更紀錄；e2e 檢查對方物品不在自家紀錄
- **權杖**：中繼唯讀權杖只存雜湊、不能寫入、不能讀家庭同步資料；寫入綁家庭目前的完整權杖（#52 換權杖後舊的不能發布）
- **邀請**：15 分鐘、一次性；回覆碼以圈金鑰加密且綁邀請 nonce
- **移出**：圈金鑰逐家封裝換新、唯讀權杖換新（寬限 7 天）
- **已知限制**：見 §6 與 docs/sync-design.md §4.6；雲端硬碟「知道連結的人」分享需實機確認
- **#112 補強**：邀請碼／回覆碼敏感畫面（§8.3）；歸入倉管模組上鎖（§8.12）；線上模型一律不送親友圈資料（§12）；加密備份可含圈狀態（§7.6，還原後舊手機不要再開親友圈）；借用到期提醒與申請進通知中心（類別 Loan，歸倉管遮蔽）

## 12. 線上模型送出範圍的最後過濾（#112）

規格：docs/data-model.md §8「一律不送」。

- 一律不送：親友圈資料（其他家庭的暱稱、物品名稱、備註、留言）、家人分享的金鑰與自己的其他金鑰（`keyshare.in`、`ai.online`、`life.keys`、圈金鑰環、圈私鑰、唯讀權杖、邀請／回覆碼）、目前位置（`life.gps` 座標與鄉鎮區）
- 做法：所有線上模型呼叫（助手理解、分析、收據文字、照片）都經過 `guardOnlineCall`（App `data/onlineScope.ts`），每次送出前讀加密區與快取組出清單（`forbiddenFrom`），交給 `@home/shared` `scrubOnlineRequest`
  - 金鑰（只收機密欄位底下 8 字以上的字串，`secretStrings`）與座標（小數 3 位以上、以及「緯度,經度」樣式）在使用者的話與附加內容都遮成 `[已移除:…]`
  - 親友圈資料與鄉鎮區只從 App 附加的內容移除；自家物品同名或包含它時保留（避免把自家「電鑽組」挖掉）
  - 使用者自己打的其他字照送（使用者明確要問的內容）
- 家人分享的線上模型金鑰只用作該服務的驗證標頭，`canSendKey` 主機白名單照舊
- 測試：shared `onlineScope.test.ts`；app `integration112.test.ts`（模擬組裝 prompt 時誤帶親友圈、金鑰、位置，送出內容都不含；實際助手流程只送自家物品名稱）
- 限制：照片無法過濾（照片本來就只在手機辨識不出來時才送，畫面標示）；使用者把親友家的物品名稱自己打進問題會照送

## 13. 連結指令與外部輸入（#110，`@home/shared` `deeplink.ts`、`app/src/app/+native-intent.tsx`、`app/src/app/ask.tsx`）

其他 App、捷徑、Tasker 可以用 `lairen://` 呼叫來人。連結內容一律視為不可信的外部輸入：

- **只帶入、不自動寫入**：`+native-intent` 把連結指令轉成 `/ask?link=…`，`parseLairenLink` 解析驗證後交給「來人」面板；寫入類（記一筆、採購、加入採購…）一律產生確認卡，卡片與面板標示「來自其他 App 的指令」，使用者按「確認寫入」才經 mutations 寫入
- **白名單**：只接受 `ask`、`record`、`add-shopping`、`search`、`open/<畫面>`、`life/<來源>`，每個指令只接受列出的參數；不認得的指令、參數、畫面、重複參數一律整個拒絕（不嘗試忽略），面板只顯示「已拒絕」與原因，不顯示內容
- **長度與字元**：整個連結 ≤ 1024 字、文字 ≤ 200、品項 ≤ 40、搜尋 ≤ 60、數量 1–9999；去除控制字元、零寬與方向控制字元（避免畫面欺騙）
- **不接受金鑰與同步設定**：參數名稱含 key、token、secret、password、auth、relay、sync、household、invite、seed、backup、pin… 或值像 API 金鑰、JWT、長串 base64／hex 都整個拒絕；連結不能設定同步、加入家庭或匯入金鑰
- **模組開關**：`open/<畫面>`、`life/<來源>` 所屬模組沒開啟時不開，只顯示「◯◯模組沒有開啟」（`linkScreenModule`）
- **上鎖與個人帳**：上鎖模組先要求解鎖（面板沿用 #94 流程，模組畫面由 ModuleGate 蓋住）；`open/ledger` 只開共用帳，沒有參數可以切到個人帳
- **最近指令**：外部指令不記進「最近」，避免其他 App 塞內容
- **日誌**：診斷日誌只記 `link:<類型>` 或 `link:rejected`，不記參數內容
- **長按圖示捷徑**（`app/plugins/withAppShortcuts.js`）：記一筆、加入採購、問來人、拍照記帳，使用 App 內路由（不是外部指令），仍經各畫面的確認流程
- 已知限制：自訂 scheme 任何 App 都能呼叫（Android 不驗證來源）；所以設計上不讓連結有任何不經確認的寫入。日後有網域時可改用驗證過的 App Links



## 14. 安全等級（#59，需統籌確認）

### 14.1 「最高」：安全晶片內的裝置身分金鑰（`app/modules/expo-device-identity`、`app/src/data/identity.ts`、`@home/shared` `sync/identity.ts`）
- 兩把 P-256，在 Android Keystore 產生（StrongBox 優先，StrongBox 不支援時兩把都改 TEE；軟體金鑰庫一律拒絕）：`lairen.identity.sign`（ECDSA SHA-256）、`lairen.identity.agree`（ECDH，`PURPOSE_AGREE_KEY` 需 Android 12 以上）；私鑰不可匯出，JS 只拿到公鑰、DER 簽章、ECDH 的 x 座標
- 產生時帶 attestationChallenge＝SHA-256(`attest|v1|家庭|裝置|X25519 公鑰`)，回傳 Key Attestation 憑證鏈（家庭規則驗證用，§14.3）
- 不設 user-authentication-required（背景同步要簽章）；資料加密金鑰照「加強」綁生物辨識，App 鎖一律開 App 時
- 加密區 `device.identity`：硬體只存別名與公鑰；`deviceIdentity` 紀錄（id＝裝置）只有公鑰、自簽（綁家庭、成員、裝置、X25519 公鑰、時間）、StrongBox 與憑證鏈
- 封裝格式（家庭金鑰 `HouseholdKeyGrant.v=3`、個人帳金鑰 `PersonalKeyGrant.alg='p256'`）：收件裝置有**硬體**身分時，金鑰＝HKDF(原本的 X25519 ‖ P-256(寄件端臨時金鑰, 收件晶片的 agree 金鑰))，AAD 加上收件 agree 公鑰。沒有安全晶片算不出來（只偷到加密區的 X25519 私鑰也解不開）。寄件端不需要晶片；寄件裝置驗證沿用 v2 的 X25519 static-static
- v2／v3 並存：沒有硬體身分的裝置照舊 v2，既有密文不改；收件端依版本處理（v3 先把臨時公鑰交給晶片算 ECDH，再同步解封裝）；個人帳 p256 封裝另存一筆（id 加 `:p256`），不蓋掉 X25519 那筆
- 切換：往上＝先在晶片產生並發布身分（失敗就不動任何設定）→ 照加強流程；往下＝驗證 App 鎖 → 搬回 DEK → 最後刪身分（中斷時下次開 App 補刪）。家人裝置之後換家庭金鑰、轉交或輪換個人帳金鑰時自動用 v3（目前這版家庭金鑰這台本來就有，不另外重新封裝）
- 失效：晶片內的金鑰不見（重設、清除資料）時設定頁提示，可再選一次「最高」重新產生；之後寄來的 v3 封裝在重新產生前解不開，要用備份碼或家人邀請
- 已知限制：假的 `deviceIdentity`（持有家庭金鑰的人可寫）頂多讓寄給那台的 v3 解不開（DoS），寫的人也沒有那台的 X25519 私鑰；目前 v2 期間已收到的金鑰不受晶片保護；`#93` 金鑰分享維持 X25519
- 需實機：StrongBox／TEE 手機產生與 ECDH、Android 11 以下與無硬體金鑰庫手機（應不能選）、更換指紋後的復原流程

### 14.2 同步中繼的裝置簽章請求（`@home/shared` `sync/relaySign.ts`、`relay/src/server.ts`、`app/src/data/relayAuth.ts`）
- 簽章字串：`lairen-relay-v1\nMETHOD\n路徑（從 /h/ 起，含查詢字串）\nSHA-256(body) hex\n時間戳 ms\nnonce\n裝置 id`；ECDSA P-256（r‖s，接受 high-S）。最高等級由安全晶片簽，其他等級用加密區 `device.identity` 的軟體金鑰（網頁版也能簽）
- 中繼：時間差 > 5 分鐘拒絕（`clock skew`）；nonce 在 10 分鐘內只能用一次（記憶體，重啟後靠時間差擋）；帶了簽章但驗不過一律 401，不退回只用權杖；簽章證明裝置、權杖證明家庭
- 權杖證明（#253，中繼 0.4.0）：`/health` 有 `features: ["token-proof"]` 時，簽章請求不帶 `Authorization`，改帶 `X-Lairen-Proof`＝HMAC-SHA256(SHA-256(權杖), 簽章字串)（WebSocket 放查詢字串 `proof`，不帶 `token`）。中繼用存的權杖雜湊驗證；換權杖前的舊權杖雜湊（唯讀期間）算出的證明只能讀。登記家庭、換權杖、親友圈唯讀權杖只送雜湊（`tokenHash`）。證明沒有簽章不算數（只在簽章字串驗得出時比對），所以外洩 `meta.json` 也不能偽造；權杖本身完全不經網路。舊版 App 仍可送權杖本身（相容）
- 新家庭（#253 決定 C）：設定中繼時中繼支援權杖證明，第一台裝置登記完成就自動開啟「只接受簽章」；已在使用的家庭不自動開啟（在「安全性 → 同步簽章」自行開）
- 登記：第一次同步自行登記（請求由那把金鑰自己簽）→ 未開「只接受簽章」直接生效；已開進入待核准，由已登記裝置在「安全性 → 同步簽章」核准。換身分金鑰（升降「最高」）時舊金鑰替新金鑰背書，不用重新核准
- 「只接受簽章」（全家共用，存在中繼）：開與關都要已登記裝置簽章（只有權杖的人關不掉）；開啟前 ConfirmDialog 列出代價、關閉前驗證 App 鎖。開啟後只有權杖的請求、WebSocket（簽章放查詢字串）、換權杖、刪除裝置、親友圈 `/c/` 的發布與換唯讀權杖（用自家完整權杖時）一律要簽章；別家用圈唯讀權杖讀取不需要簽
- 陌生裝置：未開「只接受簽章」前，持有權杖的人可以先登記自己的假裝置；「安全性 → 同步簽章」會列出中繼上已登記、但不是家人成員裝置的公鑰（`unknownRelayDevices`），開啟前可逐一移除
- 混合相容：沒開時舊版 App 照舊用權杖；舊版中繼（沒有 `/devices`）App 不簽
- 移除裝置或成員時讓它在中繼的公鑰退役（#253，`DELETE /devices/<id>?retire=1`，盡力而為）：30 天內只能讀退役當下凍結的批次（沒換權杖、它還拿著目前權杖時也一樣；讓它收到自己被移除的紀錄後停止同步），不能寫、不能改公鑰、不能被代為登記回來、不列在裝置清單；過期後一律拒絕。「安全性」頁手動移除陌生裝置照舊立刻刪除
- 舊權杖（唯讀期間）的已登記裝置重開 App 時重送自己的登記只當確認，不退回只用權杖；換權杖時還沒登記過的家人裝置可用舊權杖自行登記（只限沒登記過的裝置 id，只接受簽章時進待核准），角色仍是唯讀，才拿得到新權杖；中繼的 `meta.json` 改成先寫暫存檔再改名（同時讀寫不會讀到半個檔案）
- 已知限制：未開「只接受簽章」時，持有權杖的人可以替某台裝置登記另一把公鑰（讓那台的簽章請求失敗，下次同步會重新登記）；所有已登記裝置都遺失時要由中繼管理者手動關閉（relay/README.md）

### 14.3 家庭規則「新裝置加入需要硬體證明」（`@home/shared` `sync/attestation.ts`、`sync/householdSecurity.ts`、`app/src/data/householdRules.ts`）
- 規則紀錄 `householdRule/security`（`requireAttestation`、`trustedSelfHost`、`allowUnverified`、`changedBy`），任一成員可設，經 mutations 寫進變更紀錄；預設關閉。開啟前 ConfirmDialog 列出目前「未驗證」的裝置；降低保護（關閉、標記仍然信任、開啟信任的自架環境）先驗證 App 鎖
- 驗證（手機上離線）：憑證鏈逐張驗簽（ECDSA P-256／P-384／P-521、RSA PKCS#1 v1.5 ≥2048 位元）、issuer／subject 連續、有效期（容許 1 天誤差）、根憑證公鑰釘選 Google 硬體證明根（RSA-4096 與 ECDSA P-384 兩把，`GOOGLE_ATTESTATION_ROOTS`）、只有葉憑證可有證明擴充；KeyDescription 的 attestation／KeyMint 安全等級都是 TEE 或 StrongBox、challenge＝§14.1 的值（綁家庭、裝置、X25519 公鑰）、hardwareEnforced origin＝GENERATED、葉公鑰＝身分紀錄的公鑰；簽章與金鑰協商兩條鏈都要通過。rootOfTrust（開機鎖定、驗證開機）只回報不強制
- 撤銷清單：規則開啟且有網路時下載 `https://android.googleapis.com/attestation/status`（快取 24 小時，只下載公開清單），序號在清單上（REVOKED／SUSPENDED）就改成未驗證；離線用舊快取，沒有就只做離線驗證
- 效果：換家庭金鑰（`planHouseholdKeyRotation` 的 `exclude`）、轉交個人帳金鑰（過濾 `deviceClaim`）時，未驗證且沒有人標記「仍然信任」的裝置拿不到新金鑰——擋掉 #52 已知限制（被移除或惡意裝置預先登記的假裝置）。設定頁列出全家裝置的驗證狀態（獨立安全晶片／手機安全區／未驗證與原因）
- 測試樣本：`packages/shared/test/fixtures/attestation/gen.js` 用 openssl 產生的假憑證鏈（測試根 RSA → EC 中間 → 葉：TEE、StrongBox、軟體、challenge 錯、匯入的金鑰），測試另外變造（竄改位元組、換葉、過期、預設根）；真的 Google 根憑證只驗自簽與釘選公鑰
- 已知限制：邀請 QR 本身含家庭金鑰，規則無法阻止「拿到邀請碼的人」讀到目前這版資料（§8.7），只影響之後的換金鑰；Google 根憑證輪換時要更新釘選；撤銷清單要有網路；推播通知類別未新增（規則變更經變更紀錄同步，設定頁顯示最近一次由誰、何時變更）
- 需實機：StrongBox／TEE 手機的真實憑證鏈（RSA 與 ECDSA 中間憑證）、無硬體金鑰庫手機（應不能選「最高」，規則開啟後列為未驗證）

### 14.4 信任的自架環境（`householdRule.trustedSelfHost`）
- 只有這台的同步目的地是自架才可開啟、才生效：家裡的中繼且網址是私有網段（§8.5 `isPrivateHost`），或這台把主機名稱網址（例 `nas.local`）**標記為自架**（只存在這台的 `selfhost.mark.<家庭>`，不同步）；同步網址只存在裝置，不寫進紀錄
- 放寬（只影響傳輸與驗證）：私有網段 `http://` 設定時不再提示（仍禁止公網 http）；不要求硬體證明（§14.3 排除失效）；同步簽章顯示「不要求」（「只接受簽章」仍由家人決定）；邀請碼可選 15 分鐘／1 小時／24 小時（邀請內容加 `long`，加入端以 24 小時上限檢查）
- 維持不變：本機加密（標準以上）、同步資料端對端加密、自備金鑰主機白名單、記錄遮罩
- 偵測：某台發現網址不是私有網段也沒標記時，自動寫一筆關閉規則的紀錄（通知全家）並在設定頁提示；「基本」等級同時自動回到「標準」並重新加密
- 設定頁「目前實際生效的保護」列出本機加密、金鑰加密、端對端加密、安全晶片、只接受簽章、硬體證明、HTTPS、邀請碼期限、網頁版
- 已知限制：標記為自架是使用者的判斷（主機名稱可能被 DNS 改到公網）；24 小時的邀請碼外流風險較高

## 15. 家庭訊息（issue 104-A）
- 全家訊息與其他資料一樣在家庭金鑰加密的同步批次裡；中繼與雲端硬碟只看到密文
- 私訊逐裝置封裝（docs/sync-design.md §4.6.1），只有對話雙方的裝置解得開；同家庭的第三位成員、拿到家庭金鑰的人都解不開；AAD 綁家庭、訊息、對話、寄件與收件裝置，搬到別的對話或竄改都會解密失敗
- 解開的私訊只在記憶體（`session.openDirect` 快取），不寫進本機資料庫明文、不進回報日誌、不送線上 AI
- 推播：全家訊息顯示前 60 字；私訊在鎖定畫面只顯示「◯◯傳了私訊」
- 已知限制：家人裝置上已解開的內容收不回；新裝置看不到加入前的私訊

## 16. 讓手機 AI 使用來人（issue 111，Android AppFunctions；`@home/shared` `ai/appFunctions.ts`、`app/src/data/appFunctions.ts`、`app/src/features/PhoneAiSync.tsx`）
- **新的外部存取面**：手機系統 AI（Gemini 等）經 Android AppFunctions 呼叫來人。呼叫端要有系統權限 `EXECUTE_APP_FUNCTIONS`（一般 App 拿不到）；全程在手機上，不經伺服器
- **預設關閉**：設定 → 讓手機 AI 使用來人（總開關＋逐模組授權，預設倉管、生活資訊、家庭計劃；家計簿共用帳、車輛、通訊錄要另外開）。個人帳、電子寵物不提供；**模組上鎖（設定開著就算，不看暫時解鎖）一律不提供**；「助手」上鎖時全部不提供。設定只存在裝置（persist `appfn.settings`），不寫變更紀錄、不同步
- **原生殼不碰資料庫與金鑰**：App 開著時把 `buildAppFnSnapshot` 過濾後的快照交給原生殼（資料變動、設定或上鎖變更 3 秒後重寫；關閉時寫空快照）。快照只含最小欄位：物品名稱、數量、單位、位置；搜尋列（帳目只有名稱與日期、聯絡人只有名稱與分類）；30 天內的事；已下載的生活資訊一句話。`appFnStripMoney` 再去一次金額
- **唯讀**從快照回答（`answerAppFn`，原生 Kotlin 版需與此對齊）；**寫入**只追加到收件匣，打開 App 後 `importAppFnInbox` 不信任內容：重新驗證參數、總開關、授權、上鎖、時間（1 天內），轉成 #110 連結指令再經 `parseLairenLink` 驗證，在「來人」面板顯示確認卡（標示「手機 AI 送來 N 件待確認」），按確認才經 mutations 寫入；一次最多 5 筆
- **輸入驗證**：只接受定義過的參數；文字去控制字元、限長（同連結指令）；數字、日期、時間、列舉限格式；金鑰類參數名稱或看起來像金鑰的值整個拒絕
- **AI 存取紀錄**：本機 `appfn.log`，只記函式名、時間、呼叫者套件、結果，最多 200 筆；可關閉、可清除
- **已知限制**：快照以 App 私有檔案存放（不受「標準」等級的資料加密保護，因原生殼要在 App 沒開時讀），內容已最小化；手機 AI 拿到回答後的處理依該服務的政策；快照只在 App 開過後更新，關閉 App 期間的資料變動要等下次打開
- **原生殼（111-B，`app/modules/expo-app-functions`）**：`AppFunctionService`（`androidx.appfunctions` 1.0.0，KSP 產生 `LairenAppFunctionService` 與 `assets/lairen_app_functions.xml`）宣告 `android:permission="android.permission.BIND_APP_FUNCTION_SERVICE"`，只有系統綁得到；Android 16（API 36）以上才有。快照、收件匣、紀錄三個檔案放在 `noBackupFilesDir/appfn`（App 私有、不進雲端備份）；快照上限 2 MB、收件匣最多 20 行（App 一次取 5 筆）、紀錄最多 200 行；App 與服務同一個行程、同一把鎖
- **Kotlin 與 shared 對齊**：驗證與回答在 `AppFnCore.kt`；對照案例 `android/src/test/resources/appfn-cases.json` 由 App 單元測試用 `answerAppFn` 產生並比對（`appFunctionsNative.test.ts`），Kotlin `AppFnCoreTest` 跑同一份（線上打包時執行）。錯誤對應：參數錯→`AppFunctionInvalidArgumentException`、沒有這個功能→`AppFunctionFunctionNotFoundException`、未開放／未授權／上鎖→`AppFunctionDeniedException`、查不到→正常回覆（ok＝false）
- **呼叫者**：`AppFunctionService` 不把呼叫者套件交給函式，存取紀錄的呼叫者一律記為「手機 AI」
- **建置旗標**：預設不打包（主 manifest 沒有服務，`registered=false`，App 不寫快照）；線上打包勾選 `appFunctions`（`LAIREN_APPFN=1` → `plugins/withAppFunctions` 加 KSP 與 `lairen.appFunctions=true`）才打包，打包時檢查 APK 有兩個描述檔
- **狀態**：111-A 函式層與 111-B 原生殼完成；需實機確認系統 AI 實際呼叫（Android 16 以上、Gemini 對第三方 App 開放的情況）

## 17. 可疑權限健檢（#292，`@home/shared` `ai/phoneSecurity.ts`、`app/src/data/phoneSecurity.ts`、`app/src/features/SecurityCheckCard.tsx`、原生 `app/modules/expo-phone-settings`）
- **目的**：防家人誤裝木馬或監控 App；只找拿了危險權限的陌生 App，不列出全部已安裝 App、不做黑名單（一般 App 做不到阻擋安裝）
- **讀什麼**：已開啟的無障礙服務、裝置管理員、預設簡訊／電話 App、USB 偵錯與開發人員選項、（讀得到時）通知存取；每個 App 的名稱、安裝者套件、是否系統 App、安裝日期、簽章 SHA-256
- **套件可見性**：不申請 `QUERY_ALL_PACKAGES`；`<queries>` 只宣告無障礙服務、裝置管理員、通知監聽、簡訊、撥號的 intent；看不到的 App 只顯示套件名稱（當成不明來源）
- **分級**（`assessSecurity`）：不明來源（直接裝 APK、瀏覽器、通訊軟體安裝）＋任一危險權限＝高風險；Play 或已知廠商商店的陌生 App＝注意；手機內建（系統 App、TalkBack 等）與「我認得」不提醒；認得過但簽章變了＝高風險（可能被冒名）；USB 偵錯開著＝注意
- **讀不到的**（上層顯示、安裝不明應用程式、相機／麥克風／位置、讀不到時的通知存取）：只給大字步驟開系統畫面自己看
- **資料**：檢查結果不存檔；「我認得」只存在裝置 `security.known`（套件、簽章、名稱，最多 200 筆、存讀都驗證），不同步、不寫變更紀錄；不送線上模型（意圖 `phone_security` 只用內建規則）、不進診斷日誌
- **已知限制**：不是防毒；卡片固定寫「只看得到拿了這幾種權限的 App」並提供 165 反詐騙專線；通知存取的設定鍵不是公開 API，新版 Android 可能讀不到；Google Play 對 `<queries>` 宣告的審查待送審確認

