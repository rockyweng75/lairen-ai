# 來人 AI（原「家說」「居家倉管」）

一家人共用的居家管理 App（React Native Expo，全 TypeScript，npm workspaces）。**本機優先**：不經開發者伺服器、不需要帳號，同步設計見 docs/sync-design.md。

## 必讀（節省 token：先看索引，只讀相關章節）
- **docs/NEXT.md**：雲端 session 接手說明（工作方式、目前狀態、待排程、擁有者待辦、需本機實機的事）；指令 `/review-pr`、`/merge-pr`、`/plan-issue`
- **docs/INDEX.md**：各文件章節目錄（L 行號）與大小；先從這裡找到相關章節，再只讀那一段，不要整份讀完。文件改完章節後執行 `node scripts/gen-docs-index.js`
- docs/progress.md 只保留最近紀錄（新紀錄加在最後）；docs/archive/ 是封存，平常不需要讀
- e2e：只跑與本次改動相關的腳本；完整測試交給 GitHub Actions
- docs/data-model.md：資料模型與所有業務規則（以此為準；依任務讀相關章節，§8 為線上 AI 送出範圍）
- docs/sync-design.md：本機優先與同步設計（變更紀錄、合併規則、三種同步管道）
- docs/handoff.md：畫面對照、驗收條件（API 清單為舊架構，僅供參考）
- design/tokens.json：設計 tokens 來源，產生 app/src/theme/tokens.ts（禁止手寫色碼）
- design/components/*/README.md 與 preview.html：元件的規格與外觀參考（含 Paper 主紙）
- design/brand.md：品牌與介面語氣
- design/art/README.md：程式作圖工具庫（`@home/shared` draw）與作品集；要畫插圖先看這裡，新作品用 `npm run art -- new <名稱> --title 標題`，畫好執行 `npm run art`
- docs/module-guide.md：模組開發指南（新功能做成模組、界線規則、送審清單；腳手架 `npm run new-module -- <key> --name 名稱`）；與本檔規則互相引用，改規則時兩邊一起改
- poc/gemini-nano：本機 Gemini PoC；正式版在 app/modules/expo-local-ai（原生模組，雲端環境無法建置 Android）
- AI 助手：本機 Gemini Nano → 使用者自選的線上模型（自備金鑰，只存在裝置加密區 `ai.online`，可選擇分享給家人）→ 內建規則（@home/shared ai/intent）；送出線上前的範圍見 docs/data-model.md §8

## 規則
- 介面文字一律台灣繁體中文；按鈕用動詞，提示列用完成式並提供「復原」
- 顏色、字級、間距只能用 tokens，禁止寫死色碼
- 不使用「⋯」選單：清單項目用 SwipeRow（左滑編輯／刪除）
- 新增、編輯用 BottomSheet；刪除用 ConfirmDialog 或可復原的 Toast
- 寫入一律透過 app/src/data/mutations.ts 產生變更紀錄（OpDraft），不直接改資料
- 沒有伺服器可擋：驗證在 mutations 內完成；合併後的衝突（負庫存、位置循環）在畫面提示
- 刪除一律軟刪除（delete／restore 紀錄）；複合動作放在同一個 Mutation 並記錄 operationId
- AI 產生的資料必須經使用者確認才寫入
- 親友圈（#95）：對方家庭的資料只存本機圈快取（`circle.cache`），不寫入自家變更紀錄；圈金鑰與唯讀權杖只存在加密區 `circles`；只發布使用者標記的物品（不含位置、價格、家計簿）
- 家庭金鑰與同步設定只存在裝置（`household.<id>`），不可寫進變更紀錄或傳給中繼明文
- 金鑰只存在裝置加密區（app/src/data/secrets.ts）；使用者可選擇以逐裝置端對端加密分享自備金鑰給家人（#93，`keyShare`／`keyShareGrant` 只含密文）；家庭金鑰、個人帳金鑰、同步權杖不可分享

## 指令
- app：`npx expo start`、`npm test`
- 安裝：根目錄 `npm install`
- app：`npm start -w app`、`npm test -w app`
- relay：家裡自架同步中繼 `npm run dev -w relay`（PORT、DATA_DIR、RELAY_SECRET）、`npm test -w relay`
- shared：`npm test -w @home/shared`
- 作品集：`npm run art`（重畫 design/art/gallery 與作品表）、`npm run art -- png <資料夾>`

## 完成定義
- 對照 docs/handoff.md 該畫面的驗收條件全部打勾
- 新增的業務規則有單元測試

## 雲端環境
- Node 22 已內建；App 與 shared 測試不需要資料庫
- 無 Android 模擬器：App 以單元測試與 `npx expo export --platform web` 驗證，實機測試由使用者在本機進行
