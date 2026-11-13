# 居家倉管

一家人共用的居家管理 App（React Native Expo + NestJS，全 TypeScript，npm workspaces）。

## 必讀
- docs/data-model.md：資料模型與所有業務規則（以此為準）
- docs/handoff.md：API 清單、畫面對照、驗收條件
- design/tokens.json：設計 tokens 來源，產生 app/src/theme/tokens.ts（禁止手寫色碼）
- design/components/*/README.md 與 preview.html：15 個元件的規格與外觀參考
- design/brand.md：品牌與介面語氣
- poc/gemini-nano：本機 Gemini PoC（M5 才接入，雲端環境無法建置 Android）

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
- 安裝：根目錄 `npm install`
- app：`npm start -w app`、`npm test -w app`
- api：`npm run dev -w api`、`npm test -w api`、`npm run db:migrate -w api`
- shared：`npm test -w @home/shared`

## 完成定義
- 對照 docs/handoff.md 該畫面的驗收條件全部打勾
- 新增的業務規則有單元測試

## 雲端環境
- Node 22、PostgreSQL 16 已內建，不需額外安裝；ORM 用 Drizzle（純 JS，不需下載原生引擎）
- 測試資料庫：`service postgresql start` 後使用本機 PostgreSQL
- 無 Android 模擬器：App 以單元測試與 `npx expo export --platform web` 驗證，實機測試由使用者在本機進行
