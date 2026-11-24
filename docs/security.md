# 安全設計與威脅模型

> 範圍：App（Android／網頁版）、家裡自架同步中繼（`relay/`）、Google 雲端硬碟同步、開發與發布流程。
> 原則：**本機優先、不經開發者伺服器**（docs/sync-design.md）。開發者不保管任何使用者資料或金鑰；所有機密只在家人的裝置。
> 相關 issue：#45（移除裝置換個人帳金鑰）、#52（移除裝置或成員換家庭金鑰與同步權杖）、#55（回報問題）、#56（機密加密保存）、#57（App 鎖與畫面保護）、#58（本文件、CI）、#59（安全等級）。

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
| #55 的 Apps Script 網址密鑰、GitHub token、Google Play 服務帳號 | 開發者的 Google／GitHub 帳號、CI secrets | 開發者 | 冒名發 issue、上架惡意版本 |
| 簽署金鑰（Android upload key）、解鎖碼私鑰（PR #54） | 開發者電腦或密碼管理器（不進 repo） | 開發者 | 發布惡意更新、偽造解鎖碼 |

## 2. 威脅與防護

| # | 威脅 | 目前防護 | 已知限制／後續 |
|---|---|---|---|
| T1 | **手機遺失或被借用** | 本機資料目前未加密；Android 螢幕鎖 | #56：機密進 Keystore、資料以 DEK 加密；#57：App 鎖（生物辨識）、畫面保護 |
| T2 | **備份外流**（Google 雲端備份、`adb backup`、電腦備份） | 無（`app.json` 未關閉備份） | #56：關閉 Android 備份／排除資料庫與 SecureStore，改用「加密匯出家庭金鑰」 |
| T3 | **同 Wi-Fi 竊聽** | 同步內容全部以家庭金鑰 AES-256-GCM 加密；中繼只看到密文 | 中繼若用 `http://`，同步權杖會以明文傳輸 → 建議走 Tailscale 或 HTTPS（#57 會在 App 提示）；邀請 QR 含金鑰，只在面對面時出示 |
| T4 | **惡意家庭成員或被移除的裝置** | 移除成員或裝置時換家庭金鑰、同步權杖、個人帳金鑰（#45、#52）；被移除裝置之後的紀錄不收 | 已在對方裝置上的資料收不回；紀錄沒有簽章，輪換前可預先登記假裝置（docs/sync-design.md §4.3）→ #59 硬體證明與裝置簽章 |
| T5 | **中繼主機被入侵** | 中繼只存密文與權杖雜湊（SHA-256），不理解內容；換權杖 compare-and-swap；**基本限流**（每 IP 每分鐘請求上限、權杖錯誤上限，#58） | 入侵者可刪除或拒絕服務（家人裝置仍有完整資料，可換新中繼）；可看到流量與檔案大小等中繼資料 |
| T6 | **惡意 App 網址**（邀請連結、分享進來的網址、線上模型網址） | 邀請碼有固定前綴與格式檢查；線上模型送出前範圍見 data-model §8；自備金鑰只送到使用者填的網址 | #57：網址白名單／警示、邀請碼過期 |
| T7 | **相依套件被植入** | `package-lock.json` 必提交、CI 用 `npm ci`；`npm audit --audit-level=high` 失敗就擋；Dependabot 每週更新；CodeQL 掃描（#58） | 稽核只抓已知漏洞；新增原生套件需在 PR 說明來源與權限（見 §3） |
| T8 | **開發者帳號外洩**（GitHub、Google Play、Google Cloud） | 兩步驟驗證、最小權限權杖、到期與定期更換（§4）；secret scanning＋push protection；提交前檢查（`scripts/check-secrets.js`） | 需擁有者在帳號與 repo 設定開啟（見 §4） |
| T9 | **機密寫進紀錄或錯誤訊息** | 規則：家庭金鑰、同步權杖、個人帳金鑰、自備金鑰只存在裝置，不寫進變更紀錄、不傳給中繼明文（CLAUDE.md）；**不外洩測試**（§5） | 錯誤回報功能（#55）上線時要加進不外洩測試 |

## 3. Repo 與相依套件

- **CI**（`.github/workflows/ci.yml`）：每個 PR 跑 `npm ci` → 機密檢查 → shared／relay／app 測試 → app 與 relay 型別檢查 → 網頁版建置 → `npm audit --audit-level=high`
- **CodeQL**（`.github/workflows/codeql.yml`）：JavaScript／TypeScript、`security-extended`，PR、main 與每週一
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
| GitHub fine-grained token（#55 Apps Script 建 issue） | 只限這個 repo、只有 Issues: Read and write | 90 天 | GitHub → Settings → Developer settings → Fine-grained tokens → Regenerate → 貼到 Apps Script「專案設定 → 指令碼屬性」→ 刪除舊的 |
| Apps Script 網頁應用程式密鑰（#55） | 只能呼叫回報端點 | 每次發版或外洩時 | Apps Script 指令碼屬性換新值 → App 設定（`extra`）換新值 → 發新版；舊版 App 回報會失敗，提示更新 |
| Google Play 服務帳號（CI 上架用，若有） | 只有「發布到內部測試軌」 | 金鑰 90 天 | Google Cloud → IAM → 服務帳號 → 新增金鑰 → 更新 CI secret → 刪除舊金鑰 |
| Google OAuth 用戶端 ID（雲端硬碟同步） | `drive` 範圍、只限家人測試帳號 | 不會過期（不是機密） | — |
| 解鎖碼簽章私鑰（PR #54） | 只用來簽發解鎖碼 | 外洩時 | `node app/scripts/unlock-code.js keygen` → 換 `app.json` 的 `unlockPublicKey` → 發新版（舊解鎖碼失效，需重新簽發） |

- 權杖只放在 GitHub Actions secrets、Apps Script 指令碼屬性或密碼管理器；**不寫進程式碼、issue、PR 或 e2e 腳本**
- 疑似外洩：先撤銷舊權杖，再換新；在 GitHub 安全通報（不是公開 issue）記錄

### repo 設定（需擁有者在 GitHub 開啟）
- Settings → Code security：**Dependabot alerts**、**Dependabot security updates**、**Secret scanning**、**Push protection**、**Private vulnerability reporting**
- Code scanning：使用 repo 內的 `codeql.yml`（不要同時開「Default setup」，會重複）；私人 repo 需要 GitHub Advanced Security（公開 repo 免費）
- Branch protection（main）：需要 PR、需要 CI 通過、禁止 force push

### 漏洞回報
- 見根目錄 `SECURITY.md`：用 GitHub「Report a vulnerability」私下回報，不要開公開 issue

## 5. 自動化安全測試

- **不外洩測試**（`e2e/no-leak.web.js`）：建立家庭 → 記家用帳與個人帳 → 設定自備金鑰 → 設定中繼 → 第二台加入並同步，之後掃描
  - 變更紀錄（`ops.<家庭>`）、中繼資料夾所有檔案、主控台錯誤與頁面錯誤
  - 要找的機密：家庭金鑰（各版本）、同步權杖、配對碼、裝置私鑰、個人帳金鑰、使用者自備金鑰；中繼另外檢查帳目文字
  - `STRICT_STORAGE=1` 時再檢查網頁 localStorage（#56 完成後啟用）
- **中繼**（`relay/test/relay.test.ts`）：沒有權杖／權杖錯誤／少一個字 401、舊權杖寫入 403、權杖錯誤超過上限 429（連正確權杖也暫時擋）、管理密碼猜錯計次、超量請求 429 與一分鐘後恢復
- **提交前檢查**（`scripts/check-secrets.test.js`）

## 6. 已知限制（彙整）

- 本機資料與機密目前是明文（手機 SQLite、網頁 localStorage）→ #56
- 沒有 App 鎖與畫面保護 → #57
- 紀錄沒有簽章；被移除者在輪換前可預先登記假裝置 → #59
- 中繼限流只在記憶體、以 IP 計算（同一個 Wi-Fi 的家人共用額度；放在反向代理後要設 `TRUST_PROXY=1`）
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

### 7.4 安全等級（#59 預留）
- `basic` 基本：資料不加密、機密仍加密；只限手機，且同步方式是自架中繼或未設定（Google 雲端硬碟不能選）
- `standard` 標準（預設）
- `enhanced` 加強、`highest` 最高：介面列出但「之後開放」（#57 生物辨識、#59 硬體身分金鑰）；`requireAuthentication` 目前關閉
- 切換：先改寫入模式，再就地轉換既有資料，可中斷；畫面用 ConfirmDialog 列出代價

### 7.5 備份排除
- `android.allowBackup: false`＋自訂 plugin `plugins/withBackupRules.js` 寫 `dataExtractionRules`（雲端備份與**裝置對裝置轉移**都排除全部網域）與 `fullBackupContent`
- expo-secure-store 的 `configureAndroidBackup` 設 false，避免兩組規則衝突
- Keystore 金鑰本來就不會跟著備份；即使備份被帶走，也只有解不開的密文

### 7.6 加密匯出家庭金鑰（換手機）
- 「家庭與設定 → 安全性 → 加密匯出家庭金鑰」：通關密語至少 10 字（NFKC 正規化，兩次一致）→ QR Code＋文字（可分享）
- 格式：`homeinvbak1:` + base64url(`{ v:1, kdf:{ name:'scrypt', N:32768, r:8, p:3, salt }, nonce, ct }`)；AES-256-GCM，AAD＝`homeinvbak1|scrypt|N|r|p|salt`（降低參數會解不開）；解密時拒絕超過 N=2^20、r/p=16、256 MB 的參數
- KDF 取捨：scrypt N=2^17 需要 128 MB，手機 JS 引擎可能撐不住；採 OWASP 建議組合中記憶體 32 MB 的一組（N=2^15、r=8、p=3），電腦約 0.3 秒、手機預估數秒（需實機確認）
- 內容：家庭 id、名稱、成員 id、家庭金鑰環、同步設定、個人帳金鑰環、原本裝置自己的個人帳金鑰；**不含裝置私鑰、配對碼、待完成的換金鑰**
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
