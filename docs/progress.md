# 開發進度

## M0 骨架（分支 m0-skeleton）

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
