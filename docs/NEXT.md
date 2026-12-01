# 接手說明（給本機 Claude Code，2026-12-01）

> 從 claude.ai 的長對話移轉到本機 Claude Code。開新對話先讀本檔＋CLAUDE.md＋docs/INDEX.md，其他文件只讀相關章節。

## 工作方式（擁有者偏好）
- 一律台灣繁體中文、回答精簡（除非要求，不超過 300 字）
- 新想法：先做預覽（HTML）→ 擁有者決定 → 開 GitHub issue（label `待排程`）→ 排開發
- 擁有者說「審 PR」才審；說「合併」才合併（不要自己合併或推 main）；合併衝突由統籌解決
- 堆疊 PR 依序合併，前一個合併後把下一個 base 改成 main
- 提交訊息結尾加 `Co-Authored-By: Claude <noreply@anthropic.com>`
- 不提交 e2e 截圖；金鑰與同步設定不進 repo
- 指令：`/review-pr`、`/merge-pr`、`/plan-issue`（.claude/commands/）

## 目前狀態
- main 已含 #86～#118（回報問題、法律文件、GPS 天氣、模組上鎖、家人共用金鑰、親友圈、整合補強、助手意圖、統一入口、連結指令、來人啊語氣）
- 待審 PR：#120（#102 生活資訊圖示）、#122（#106 家庭通訊錄）
- Dependabot：#66～#76、#119；@noble 1→2 為大版本，需驗證加密相容（舊資料可解密）後才合併
- CodeQL 檢查在私人 repo 會失敗，可忽略（repo 公開後恢復）

## 待排程 issue
#111 AppFunctions（Gemini）・#109 主動提醒・#105 NAS 中繼・#104 家庭訊息・#100 資料來源標示・#95 親友圈後續（贈送、徵求、合購）・#81 固定支出與繳費・#80 家庭計劃用餐與出席・#65 日常小工具・#64 生活資訊擴充・#63 首頁與分頁統一・#59 安全等級・#55 贊助與許願板
（開工前先確認 issue 是否已部分完成，看 docs/progress.md 與相關 PR）

## 擁有者待辦
- repo 公開（之後用 GitHub Pages 發布 docs/legal/ 的隱私權政策網址）
- Play Console：建立 App（tw.lairen.app）、資料安全、內容分級、封閉測試
- Google Drive 同步：用開發者帳號建立 Android OAuth 用戶端（tw.lairen.app＋簽署 SHA-1）
- Apps Script 回報問題：部署後把網址填入 app.json `extra.feedbackUrl`
- 新套件名稱：`npx expo prebuild --clean` 重建 APK；安裝前先加密備份
- 實機測試清單：見各 PR 的「需要實機測試」與 docs/progress.md 最後幾節

## 本機才做得到的事（雲端做不到）
- Android 建置與模擬器、Gemini Nano（app/modules/expo-local-ai）、指紋與 PIN、FLAG_SECURE、定位權限、捷徑與 `adb shell am start -d "lairen://..."`
