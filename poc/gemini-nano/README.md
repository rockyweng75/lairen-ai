# Gemini Nano 本機 AI 驗證（PoC）

驗證「AI 助手本機優先」架構在真實 Android 手機上是否可行：
裝置端 Gemini Nano 能不能**穩定、夠快、夠準**地完成倉管 App 的意圖解析與影像辨識，
以及什麼情況該退回雲端 Claude。

> 這是獨立的原生 Android App（Kotlin＋Compose），只用來量測。
> 通過驗證後，`ai/` 資料夾的程式碼直接包成 Expo Module 給 React Native 使用。

## 要回答的問題

| # | 問題 | 怎麼量 | 通過標準 |
|---|------|--------|----------|
| 1 | 哪些手機能用？ | 「裝置」分頁：狀態、模型版本、下載 | 記錄每台手機的結果 |
| 2 | 中文指令解析準不準？ | 「批次」分頁 24 題（含中文金額、加入採購、待辦、存錢目標） | 意圖正確 ≥ 90%、JSON 有效 ≥ 95% |
| 3 | 夠不夠快？ | 「批次」延遲統計 | P90 ≤ 3 秒（第一題含冷啟動另計） |
| 4 | 收據／效期辨識可用嗎？ | 「影像」分頁＋人工核對 | 總額正確 ≥ 80%、效期日期正確 ≥ 80% |
| 5 | 退回雲端的規則合理嗎？ | 「意圖」分頁三種模式 | 分析類問題正確轉雲端、失敗不會卡住 |

## 環境需求

- Android Studio（Ladybug 以上）、JDK 17
- 支援 Gemini Nano 的實機（模擬器不行）。目前以 **Pixel 10 系列**效果最好，其他機型請查官方支援清單
- 手機需有 **Android AICore**，bootloader 不能解鎖
- 要測 **Gemini Nano 4 預覽版**（影像辨識較強）：需先在 AICore 加入開發者預覽，App 內打開「使用預覽版模型」

## 執行

```bash
# 用 Android Studio 開啟此資料夾，接上手機後 Run
# 或命令列：
./gradlew installDebug
```

第一次開啟若顯示「可下載」，按「下載 Gemini Nano」；顯示「不支援」時看畫面上的可能原因。

## 測試流程（每台手機約 15 分鐘）

1. **裝置**：檢查本機模型 → 必要時下載 → 暖機，記下模型版本與暖機耗時
2. **批次**：執行全部測試 → 匯出 CSV（貼到共用試算表，一台手機一份）
3. **影像**：準備 10 張發票／收據（含電子發票證明聯、手寫收據、傳統發票）與 10 張商品效期照片，逐張辨識並人工核對
4. **意圖**：分別用三種模式各送 3 句（一般、分析類、無關），確認路由結果
5. （選做）切換預覽版模型重跑 2、3，比較差異

## 專案結構

```
app/src/main/java/tw/home/poc/
├── ai/
│   ├── LocalGeminiEngine.kt   # ML Kit Prompt API 封裝：狀態、下載、暖機、文字／影像推論、計時
│   ├── Prompts.kt             # 意圖解析、收據、效期的系統指令（與雲端共用 schema）
│   ├── IntentSchema.kt        # 意圖資料格式＋JSON 擷取與驗證（缺欄位視為失敗）
│   └── EngineRouter.kt        # 本機優先路由：不可用／逾時／格式錯／分析類 → 雲端
├── bench/
│   ├── TestCases.kt           # 24 題中文測試集（日期依執行當天計算）
│   └── BenchRunner.kt         # 評分、統計、CSV 匯出
└── ui/MainActivity.kt         # 四個分頁：裝置、意圖、影像、批次
```

## 設計重點

- **共用 schema**：本機與雲端輸出同一種意圖 JSON，App 只認 schema，不管是哪個引擎
- **不信任模型輸出**：先擷取 JSON、檢查 intent 合法與必要欄位，不合格一律退回雲端
- **指令要短**：Gemini Nano 輸入上限約 4000 tokens，系統指令控制在約 400 字
- **低溫度**（0.1）＋限制輸出長度，讓結果穩定
- **圖片長邊縮到 1024px**、使用軟體 bitmap

## 已知限制（官方文件）

- Prompt API 目前為 **beta**（`genai-prompt:1.0.0-beta5`），API 可能變動
- AICore 對每個 App 有推論配額，超過會回傳錯誤 → 路由會退回雲端
- 單次請求最多 10 張圖片；不適合長輸出（> 4K tokens）
- AICore 更新後可能需數分鐘到數小時才可用
- PoC **未串接雲端**，轉雲端只顯示原因

## 驗證通過後的下一步

1. 把 `ai/` 包成 Expo Module（`expo-local-ai`），對 JS 暴露：
   `getStatus()`、`download()`（進度事件）、`warmup()`、`parseIntent(text)`、`readReceipt(uri)`、`readExpiry(uri)`
2. JS 端實作同一套 `EngineRouter`，雲端改呼叫 Claude API（Tool Use，同一份 schema）
3. iOS 與不支援的 Android 直接走雲端

## 參考

- [Get started with Prompt API（Google ML Kit）](https://developers.google.com/ml-kit/genai/prompt/android/get-started)
- [ML Kit GenAI 官方範例](https://github.com/googlesamples/mlkit/tree/master/android/genai)
