# 貢獻指南

謝謝你願意一起改善來人 AI。開始之前請先看這份文件。

## 授權

- 本專案依 **PolyForm Noncommercial License 1.0.0** 提供（見 [`LICENSE`](LICENSE)、中文說明 [`LICENSE.zh-TW.md`](LICENSE.zh-TW.md)），**禁止商業使用**。
- 送出貢獻即表示你同意該貢獻以相同授權釋出，且你有權提供這些內容。
- 每個 commit 請加上 DCO 簽署（[Developer Certificate of Origin](https://developercertificate.org/)）：`git commit -s`，訊息最後會出現 `Signed-off-by: 你的名字 <email>`。

## 環境

- Node 20.19 以上（建議 22）
- 根目錄 `npm install`（npm workspaces：`app`、`packages/shared`、`relay`）
- 建議安裝 git hooks（送出前檢查金鑰外流）：`npm run hooks:install`

```bash
npm start -w app            # Expo；手機用 Expo Go 掃描，網頁版按 w
npm test                    # shared ＋ relay ＋ app 測試
npm run typecheck
npm run dev -w relay        # 家裡自架同步中繼
```

Android 原生模組（本機 AI、桌面小工具）需要本機 Android 建置；只改畫面與資料層時，單元測試與 `npx expo export --platform web`（在 `app/`）即可驗證。

## 先讀

- [`docs/module-guide.md`](docs/module-guide.md)：新增功能＝新增模組（腳手架 `npm run new-module -- <key> --name 名稱`）
- [`CLAUDE.md`](CLAUDE.md)：全專案規則（介面、寫入、金鑰）
- [`docs/data-model.md`](docs/data-model.md)：資料模型與業務規則；[`docs/sync-design.md`](docs/sync-design.md)：本機優先與同步
- [`design/`](design)：tokens 與元件規格；[`design/brand.md`](design/brand.md)：介面語氣

## 流程

1. 先開 issue（功能或問題），說明問題、做法、驗收條件；大的改動先討論再實作
2. 從 `main` 開分支，一個 PR 解決一件事，PR 描述寫 `Closes #N`
3. 新業務規則要有單元測試；改到畫面時附上相關 e2e 的結果或截圖
4. 依 PR 範本的送審清單自我檢查；CI（GitHub Actions）全部通過後才會合併

## 不接受的內容

- 把家庭資料、金鑰或使用者輸入送到開發者伺服器或未經使用者同意的第三方
- 需要帳號、或讓 App 依賴開發者伺服器才能使用的設計
- 寫死色碼、「⋯」選單、未經使用者確認就寫入的 AI 資料
