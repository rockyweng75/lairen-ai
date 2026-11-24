# 安全設計

> 威脅模型、CI 與營運安全見 #58（PR #60）的同名文件；兩個 PR 都合併時，把本文件的「本機機密加密」各節接在 #58 版本後面（§7 起），並把 #58 版本 §6「已知限制」中「本機資料與機密目前是明文」一項改為指向本節。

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
