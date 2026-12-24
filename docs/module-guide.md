# 模組開發指南

來人 AI 的功能以「模組」組成（居家倉管、家計簿、家庭計劃、車輛管理、生活資訊、電子寵物）。新增功能時優先做成模組，不改核心檔。
本文件是人類與 AI 共用的模組規則；全專案規則以 [`CLAUDE.md`](../CLAUDE.md) 為準，資料模型與業務規則以 [`docs/data-model.md`](data-model.md) 為準。

## 1. 快速開始

```bash
npm run new-module -- garden --name 園藝
npm run build -w @home/shared
npm test -w app -- gardenModule moduleRegistry
```

腳手架（`scripts/new-module.js`）會產生一個能開啟的模組：一張清單、新增面板（BottomSheet）、左滑刪除（可復原）、今天頁卡片、單元測試與 e2e 範本，並登記到所有註冊表。

| 參數 | 說明 |
| --- | --- |
| `<key>` | 英文小寫開頭，也是路由 `/<key>` 與資料表前綴 |
| `--name` | 中文名稱（模組設定、模組選單顯示） |
| `--accent <既有模組>` | 沿用既有模組色；沒給時在 `design/tokens.json` 新增 `<key>`、`<key>-tint`，之後換成設計好的顏色 |
| `--dev-only` | 只在開發版出現（正式版當作不存在） |
| `--dry-run` | 只列出會寫入的檔案 |

範例模組 [`app/src/modules/sample`](../app/src/modules/sample) 就是 `npm run new-module -- sample --name 範例模組 --accent inventory --dev-only` 的產物，只在開發版出現。
要在網頁版看到它：`EXPO_PUBLIC_DEV_MODULES=1 npx expo export --platform web`，再跑 `node e2e/sample.web.js`。

## 2. 模組的組成

| 位置 | 內容 |
| --- | --- |
| `packages/shared/src/modules.ts` | `ModuleManifest`：key、名稱、預設啟用、排序、圖示、**擁有的資料表 `entities`**、依賴 `uses`、`devOnly` |
| `app/src/modules/<key>/module.ts` | `AppModule`（純資料與函式，可在測試直接載入）：入口路由、路由區域 `areas`、模組色、子頁、摘要、推播前綴、桌面小工具資料、成員移除、建立家庭與離開家庭（清掉裝置上的家庭資料）的掛勾、引用的照片（`photos`：同步與離開家庭時刪除）、線上 AI 範圍、助手說明 |
| `app/src/modules/<key>/ui.tsx` | `ModuleUi`（畫面）：今天頁卡片 `HomeCard`、置頂警示 `HomeAlert`、背景元件 `Background`、通知設定區塊、推播排程、小工具畫面、動態分段 |
| `app/src/modules/<key>/mutations.ts` | 寫入（產生 OpDraft 變更紀錄），驗證在這裡做 |
| `app/src/modules/<key>/data.ts` | 只讀的查詢與推算 |
| `app/src/modules/<key>/components/`、`screens/` | 元件與畫面 |
| `app/src/app/<key>.tsx` | 路由檔，只轉出 `modules/<key>/screens` 的畫面 |

註冊表（腳手架會自動插入，位置以 `new-module:` 註解標記，請保留）：

- `@home/shared` 的 `MODULE_KEYS`、`MODULE_REGISTRY`
- `app/src/modules/registry.ts`（AppModule）、`ui.ts`（ModuleUi）、`mutations.ts`（寫入彙整，方法名稱不可重複）

擴充點的完整說明在 [`app/src/modules/types.ts`](../app/src/modules/types.ts)。缺少需要的擴充點時，先開 issue 討論新增擴充點，不要在核心檔寫 `if (key === '你的模組')`。

## 3. 界線（規則測試會檢查）

`app/__tests__/moduleRegistry.test.ts`：

- 核心（模組以外的程式）只透過 `modules/registry`、`modules/ui`、`modules/types`、`modules/mutations` 使用模組，也不用模組 key 字串判斷。少數彙整畫面（今天頁、通知、搜尋、助手…）列在 `INTEGRATION` 白名單並註明原因；新模組不要加進白名單。
- 模組只引用自己、核心，以及 `uses` 宣告的模組。對方可能停用，畫面要自己判斷（`isModuleOn`）。
- 一個資料表只屬於一個模組；模組只寫自己或 `uses` 模組的資料表；核心資料表（`CORE_ENTITIES`）只透過核心寫入。
- 寫入的方法名稱全專案不可重複。

## 4. 必守規則

摘自 [`CLAUDE.md`](../CLAUDE.md)，以該檔為準：

- 介面文字一律台灣繁體中文；按鈕用動詞；提示列用完成式並提供「復原」
- 顏色、字級、間距只用 tokens（`useTheme()`），禁止寫死色碼；模組色用 `ThemeProvider module=...`
- 清單項目用 `SwipeRow`（左滑），不用「⋯」選單；新增、編輯用 `BottomSheet`；刪除用 `ConfirmDialog` 或可復原的 Toast
- 寫入一律透過 `mutations.xxx` 產生變更紀錄；刪除一律軟刪除（delete／restore）；複合動作放在同一個 Mutation（`withOperation`）
- 沒有伺服器可擋：驗證在 mutations 內完成，失敗回傳中文訊息
- AI 產生的資料必須經使用者確認才寫入；線上 AI 預設不送模組資料（要送只能用 `onlineNames`，只送名稱，見 data-model §8）
- 金鑰只存在裝置加密區（`data/secrets.ts`），不可寫進變更紀錄或桌面小工具快取；模組上鎖時（`useModuleLocks().hidden`）卡片、推播、小工具不顯示內容
- 圖示只用 `components/Icon.tsx`，不用 emoji；開關用 `Toggle`

## 5. 測試

- 單元測試（jest，`app/__tests__/`）：每條新業務規則都要有測試；腳手架的 `<key>Module.test.ts` 示範用記憶體裡的變更紀錄套用 mutations
- 平台無關的規則放 `packages/shared`（vitest）
- e2e（Playwright，`e2e/<key>.web.js`）：對 web 匯出跑，只跑與改動相關的腳本；完整測試交給 GitHub Actions
- 送審前：`npm test`、`npm run typecheck`、`npx expo export --platform web`（在 `app/`）

## 6. 送審清單

- [ ] 模組資料夾與路由檔齊全，註冊表已登記（`moduleRegistry.test.ts` 通過）
- [ ] 沒有改核心檔；需要新擴充點時已開 issue 討論
- [ ] 新增的資料表寫進 `docs/data-model.md`，業務規則有單元測試
- [ ] 介面符合第 4 節規則（tokens、BottomSheet、SwipeRow、復原、繁體中文）
- [ ] 上鎖、停用、沒有資料時的畫面都看過
- [ ] 不送出金鑰或家庭資料到外部；用到網路的公開資料有說明來源
- [ ] e2e 範本已改成真正的流程並通過
