# 打包 APK 與安裝教學

## 1. 擁有者：下載與安裝
1. 用**已登入 GitHub 的瀏覽器**開啟 Claude 給的載點（repo 私人，未登入會顯示 404）
2. 下載的是 zip（`lairen-ai-release-apk` 或 `lairen-ai-debug-apk`），解壓後得到 `.apk`
3. 把 APK 傳到手機（USB、Google 雲端硬碟、LINE 傳給自己皆可），或用電腦安裝：`adb install -r <檔名>.apk`
4. 手機點 APK → 允許「安裝不明來源的應用程式」→ 安裝
5. Artifact 保留 14 天；要永久保存請推 `v*` tag，APK 會附在 GitHub Release

### 能不能覆蓋安裝？
| 手機上的版本 | 要裝的版本 | 結果 |
|---|---|---|
| release（同一把 keystore） | release | 直接覆蓋，資料保留 |
| release | debug（或相反） | 簽章不同，**必須先解除安裝** |
| 任一 | 不同 keystore 簽的 release | 簽章不同，**必須先解除安裝** |

- 解除安裝會清除本機資料：**先在 App 內做加密備份**，裝好後再還原
- 只想試功能：裝在另一台手機，不影響現有資料
- debug 版只含 arm64，release 版含全部架構

### 常見問題
- 「應用程式未安裝」：多半是簽章不同，見上表
- 「套件似乎無效」：zip 沒解壓，或下載不完整，重新下載
- 新增原生模組後（例 #133、#139）不需另外處理，線上打包每次都會 `expo prebuild`

## 2. 雲端 session：打包並提供載點
擁有者說「打包 APK」時：
1. 觸發 workflow（預設 release；擁有者指定才用 debug）：
   ```bash
   gh api -X POST repos/rockyweng75/lairen-ai/actions/workflows/android-apk.yml/dispatches -f ref=main -f 'inputs[buildType]=release'
   ```
   若被代理擋下，請擁有者到 Actions → Android APK → Run workflow 手動觸發，後續照常
2. 找到執行 ID 並追蹤（約 20～40 分鐘；用 Monitor 或 send_later，不要 sleep 輪詢）：
   ```bash
   gh api 'repos/rockyweng75/lairen-ai/actions/workflows/android-apk.yml/runs?per_page=3' --jq '.workflow_runs[] | "\(.id) \(.status) \(.conclusion) \(.created_at)"'
   ```
3. 成功後取得 artifact：
   ```bash
   gh api repos/rockyweng75/lairen-ai/actions/runs/<執行ID>/artifacts --jq '.artifacts[] | "\(.id) \(.name) \(.size_in_bytes) \(.expires_at)"'
   ```
4. 回報載點 `https://github.com/rockyweng75/lairen-ai/actions/runs/<執行ID>/artifacts/<artifactID>`，附上：類型、commit、大小、到期日，並提醒能否覆蓋安裝（見上表）
5. 失敗時：release 缺 secret 會在第一步失敗並列出缺少的 secret 名稱，請擁有者到 Settings → Secrets and variables → Actions 補上（設定方式見 docs/NEXT.md「擁有者待辦」）
- 推 `v*` tag 會推到開發分支以外，每次先問擁有者
- 雲端讀不到 secrets 清單（代理禁止），無法事先確認是否設好
