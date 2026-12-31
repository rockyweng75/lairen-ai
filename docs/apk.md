# 打包 APK 與安裝教學

## 1. 擁有者：下載與安裝
1. 開啟固定載點（直接是 .apk）：每次手動打包都覆蓋成最新版，可存成書籤
   - **設定了公開的下載專用 repo（見 §3）**：不用登入
     - debug：https://github.com/rockyweng75/lairen-ai-releases/releases/download/debug-latest/lairen-ai-debug.apk
     - release：https://github.com/rockyweng75/lairen-ai-releases/releases/download/release-latest/lairen-ai-release.apk
   - **還沒設定**：發布在本 repo，要用已登入 GitHub 的瀏覽器開（未登入顯示 404）
     - debug：https://github.com/rockyweng75/lairen-ai/releases/download/debug-latest/lairen-ai-debug.apk
     - release：https://github.com/rockyweng75/lairen-ai/releases/download/release-latest/lairen-ai-release.apk
   - 同一次打包也會留一份 Artifact（zip，解壓後才是 .apk，保留 14 天）
   - 網頁版一起打包：同一個 Release 裡的 `lairen-ai-web.zip`（同一個 commit），解壓後放到任何靜態網站主機；Artifact 與 `v*` Release 也有
   - 正式版本推 `v*` tag，APK 附在該版本的 GitHub Release
2. 手機直接用瀏覽器開固定載點下載；或用電腦下載後安裝：`adb install -r lairen-ai-debug.apk`
3. 手機點 APK → 允許「安裝不明來源的應用程式」→ 安裝
4. 測試版 Release 頁面（Releases →「測試版（debug）」）寫有 commit、打包時間與執行紀錄

### 能不能覆蓋安裝？
| 手機上的版本 | 要裝的版本 | 結果 |
|---|---|---|
| release（同一把 keystore） | release | 直接覆蓋，資料保留 |
| release | debug（或相反） | 簽章不同，**必須先解除安裝** |
| 任一 | 不同 keystore 簽的 release | 簽章不同，**必須先解除安裝** |

- 解除安裝會清除本機資料：**先在 App 內做加密備份**，裝好後再還原
- 只想試功能：裝在另一台手機，不影響現有資料
- debug 版只含 arm64，release 版含全部架構
- debug 版也是正式建置（JS 已打包進 APK，不需要電腦上的開發伺服器），只是用 debug 金鑰簽署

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
   - 只有 `ref=main` 會更新固定載點（`<類型>-latest`）；用開發分支打包驗證時只留 Artifact
   - 擁有者要求「含手機 AI」時另加 `-f 'inputs[appFunctions]=true'`（＃111-B，Android 16 以上的 AppFunctions，實驗中；預設不打包）
2. 找到執行 ID 並追蹤（約 20～40 分鐘；用 Monitor 或 send_later，不要 sleep 輪詢）：
   ```bash
   gh api 'repos/rockyweng75/lairen-ai/actions/workflows/android-apk.yml/runs?per_page=3' --jq '.workflow_runs[] | "\(.id) \(.status) \(.conclusion) \(.created_at)"'
   ```
3. 成功後確認測試版 Release 已更新（commit 與打包時間）：
   ```bash
   gh api repos/rockyweng75/lairen-ai/releases/tags/debug-latest --jq '.name, .body, (.assets[] | "\(.name) \(.size)")'
   ```
4. 回報固定載點 `https://github.com/rockyweng75/lairen-ai/releases/download/<類型>-latest/lairen-ai-<類型>.apk`，附上：類型、commit、大小，並提醒能否覆蓋安裝（見上表）；網頁版載點同一個 Release 的 `lairen-ai-web.zip`；Artifact 連結（zip）可附為備用
5. 失敗時：release 缺 secret 會在第一步失敗並列出缺少的 secret 名稱，請擁有者到 Settings → Secrets and variables → Actions 補上（設定方式見 docs/NEXT.md「擁有者待辦」）
- 推 `v*` tag 會推到開發分支以外，每次先問擁有者（`debug-latest`／`release-latest` 由 workflow 自動更新，不用問）
- 雲端下載不到 Artifact 與 Release 檔案（儲存主機被代理擋），無法在雲端檢查 APK 內容
- 雲端讀不到 secrets 清單（代理禁止），無法事先確認是否設好

## 3. 擁有者：設定公開的下載專用 repo（不用登入就能下載）
原始碼維持私人，只把 APK 放到一個公開 repo 的 Release。
1. 建立公開 repo：GitHub 右上「＋」→ New repository → 名稱 `lairen-ai-releases`、選 **Public**、勾選「Add a README file」（Release 需要至少一個 commit）
2. 建立只能寫入該 repo 的權杖：頭像 → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token
   - Repository access：Only select repositories → 只選 `lairen-ai-releases`
   - Permissions → Repository permissions → **Contents：Read and write**（其他都不用）
   - 到期日依需要設定，到期後重建並更新 secret
3. 到 `lairen-ai` repo → Settings → Secrets and variables → Actions：
   - **Secrets** 分頁新增 `RELEASES_TOKEN`＝上一步的權杖
   - **Variables** 分頁新增 `RELEASES_REPO`＝`rockyweng75/lairen-ai-releases`
4. 之後每次手動打包，APK 都發布到 `lairen-ai-releases`；兩個沒設齊時自動改發布到本 repo（打包紀錄會出現警告）
- 公開 Release 只放 APK 與 commit 編號、打包時間，不含原始碼或執行紀錄連結
- 雲端 session 回報載點前先確認：`gh api repos/rockyweng75/lairen-ai-releases/releases/tags/debug-latest`（公開 repo 不需權限）

## 4. 擁有者：讓 APK 用現畫的寵物（只要設一次）
繪圖核心在私有的 `code-art`，建置時用一把**只能讀、只能用在這個 repo** 的鑰匙（deploy key）去取。沒設定也能打包，寵物用原本的 SVG。
1. 在自己的電腦產生一對鑰匙（不要設密碼）：
   ```bash
   ssh-keygen -t ed25519 -N "" -C "lairen-ai pet art" -f pet-art-key
   ```
2. `code-art` repo → Settings → Deploy keys → Add deploy key：貼上 `pet-art-key.pub` 的內容，**不要**勾 Allow write access
3. `lairen-ai` repo → Settings → Secrets and variables → Actions → New repository secret：名稱 `PET_ART_KEY`，貼上 `pet-art-key` 的全部內容（含開頭與結尾兩行）
4. 刪掉電腦上的兩個檔案。鑰匙不要貼到聊天、issue 或 repo 裡
- 確認：打包紀錄「取得寵物的繪圖核心」出現「寵物用現畫的」
- 要停用：刪掉 code-art 的那把 Deploy key，或刪掉 Secret
- APK 裡會有混淆過的核心，花工夫拆得開；網頁版 `lairen-ai-web.zip` 不帶
