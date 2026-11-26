# 來人 AI（原「居家倉管」）

一家人共用的居家管理 App：居家倉管、家計簿、家庭計劃、車輛管理，結合 AI 助手對話與傳統表單。

- 技術：React Native（Expo, TypeScript）；本機優先，資料存在裝置（SQLite），不需要帳號與開發者伺服器
- 同步：共用雲端資料夾／家裡自架中繼／同網路直連（設計見 `docs/sync-design.md`）
- 規格：`docs/data-model.md`、`docs/handoff.md`
- 設計：`design/`（tokens 與 15 個元件）

## 雲端開發
1. claude.ai/code 選此 repo
2. 環境的 Setup script 貼上 `scripts/cloud-setup.sh`（啟動 PostgreSQL）
3. 第一個任務見 `docs/handoff.md` 第 8 節

## 本機開發
```bash
npm install
npm start -w app        # 手機用 Expo Go 掃描；網頁版按 w
npm test                # shared ＋ relay ＋ app 測試
npm run dev -w relay    # 家裡自架同步中繼（http://localhost:8787）
```
進度與未完成項目見 `docs/progress.md`。

## 授權
- 程式碼依 **PolyForm Noncommercial License 1.0.0**（非商業授權）提供：可檢視、個人或非營利使用與修改，**禁止商業使用**。全文見 [`LICENSE`](LICENSE)（以英文版為準），中文說明見 [`LICENSE.zh-TW.md`](LICENSE.zh-TW.md)，著作權聲明見 [`NOTICE`](NOTICE)。
- 相依套件授權盤點：[`docs/legal/dependency-licenses.md`](docs/legal/dependency-licenses.md)（`npm run gen:licenses -w app` 產生）。
- App 內文件（服務條款、隱私權政策）：`app/assets/legal/*.md`，公開網址版本 `docs/legal/terms.md`、`docs/legal/privacy.md`（`npm run gen:legal -w app` 產生）。
