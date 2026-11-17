# 待實作：採購紀錄、免費辨識、到期總覽入口

> 狀態：三項已在分支 `purchase-records` 實作完成（見 docs/progress.md）；需要在 Android 實機 實機測拍照、QR 讀取與文字辨識。

分支 `purchase-records`（從 `history-views` 開出，PR #17 尚未合併；#17 合併後改以 main 為 base）。
依 CLAUDE.md 規則實作，每項完成後補單元測試、更新 docs/data-model.md 與 docs/progress.md。

## 1. 採購紀錄與入庫結果（預覽已確認：https://claude.ai/artifact/4ikQ1nZeV2bACP8qbb4QUh）

### 資料
- `mutations.purchase` 的 input 加 `source?: 'Invoice' | 'Receipt' | 'Manual' | 'Shopping' | 'Assistant'`，寫入 purchase；lines 加 `sourceName?`（發票或收據上的原始品名）寫入 purchaseLine
  - saveInvoice → Invoice＋sourceName＝發票品名；purchase-add 從收據草稿進來 → Receipt＋sourceName；購物清單完成採購 → Shopping；助手確認卡 → Assistant；其他補登 → Manual
  - 舊資料沒有 source 時推算：同 operationId 有 invoice → Invoice；line 有 sourceMessageId → Assistant；有 shopping.boughtBy＝operationId → Shopping；其餘 Manual
- 新增 `app/src/data/purchases.ts`（全部由快照計算，不加資料表）
  - `purchaseViews(s, name)`：日期、商店、總額（null＝待補金額）、品項數、入庫數、設備數、只記帳數、來源、發票號碼、建立者；依月分組並附月總額
  - `purchaseDetail(s, id, name)`：抬頭（商店、總額、日期時間、發票號碼、付款、歸屬、帳目 id 與分類）＋每行入庫結果
    - 耗材：同 operationId＋itemId 的 transaction(In) → 數量、batch 位置、入庫前後庫存（前＝入庫後現有量扣掉這次數量的推算值即可，標示依目前庫存）、是否未填效期、是否劃掉採購清單
    - 設備：同 operationId 的 asset → 保固、連到設備頁
    - 只記帳（itemId null）
  - `itemPurchaseHistory(s, itemId)`：每基本單位價格（近 6 次，給長條圖）、這次 vs 平均、各店最低單價與次數、購買間隔推估（≥2 次才顯示，標示「推估」）
- 新 mutations（可復原、同一 operationId）
  - `setPurchaseExpiry(s, purchaseOp, itemId, date)`：這次入庫的 batch 補效期，必要時開啟 trackExpiry
  - `mapPurchaseLine(s, lineId, target)`：只記帳品項對應到物品並入庫（新建耗材或選現有物品），patch line.itemId，產生 transaction(In)；也可選「維持只記帳，以後不要問」（line 標記 `noStock: true`）
  - 撤銷整筆沿用 `undoPurchase`；加 `restorePurchase(s, operationId)` 供復原

### 畫面
- `app/src/app/purchase/index.tsx` 採購紀錄：搜尋（商店、品項、發票號碼）、篩選 全部／電子發票／待補金額／有只記帳品項，按月分組
- `app/src/app/purchase/[id].tsx` 這次採購：完成式提示列、抬頭卡、品項與入庫結果、「補效期」BottomSheet（+3/+7/+14 天/自訂）、「對應到物品並入庫」BottomSheet、修改金額或分類（開帳目編輯）、撤銷（ConfirmDialog，Toast 可復原）
- 入口
  - scan.tsx 存發票、purchase-add 完成、購物清單完成採購、助手收據流程 → 完成後 `router.push('/purchase/<id>')`（取代只跳提示列／done 畫面）
  - 採購頁上方「採購紀錄」；首頁「待補金額」待辦；家計簿 source＝Purchase 的帳目點進去；物品頁異動紀錄的「買進」與新增的「購買紀錄」區塊
- `_layout.tsx` 的 `READY_AREAS` 要加 `'purchase'`（漏加會被導回首頁）

## 2. 免費辨識（不呼叫線上模型的先做）
- `@home/shared` 新增 `expiryFromText(text, today)`：從標籤文字抓日期（2026.12.01、2026/12/01、115.12.01 民國年、EXP 12/26、有效日期／保存期限／賞味期限 後的日期；只有月/年時取月底；多個日期取標示「有效」者，否則取最晚且不早於今天-1年者），附完整單元測試
- 助手照片流程改分層（`assistant.tsx` sendPhoto）：
  1. `expo-camera` 的 `scanFromURLAsync(uri, ['qr','ean13','ean8','code128'])`：讀到電子發票左右 QR → 走既有 `parseInvoiceQr` 帶入 scan 的發票確認；讀到商品條碼 → 比對 itemBarcode 給快速回覆
  2. 手機上文字辨識：加 `@react-native-ml-kit/text-recognition`（Chinese script），Android 才啟用；網頁版略過。用 `expiryFromText` 抓到日期 → 補效期卡片
  3. 收據照片：把辨識出的文字（不送圖片）送線上模型整理成品項
  4. 以上都不行且線上模型已開啟 → 才送照片（寬度縮到 768、JPEG 0.6）；回覆標示用了哪一層、送出了什麼
- 原生套件需重新打包 APK，雲端環境只驗證網頁版與單元測試

## 3. 到期總覽入口
- 目前只有首頁「即將到期」「保養提醒」卡片的「全部」能進 `/due`；只有保固快到期時沒有入口。物品頁標題列「紀錄」旁加「到期」按鈕（有到期項目時顯示數字）

## 驗證
- `npm test -w @home/shared`、`npm test -w app`、`npx tsc --noEmit`、`npx expo export --platform web`
- 有 Android 環境時：`npx expo prebuild -p android --clean` 後 `./gradlew assembleRelease`，在 Android 實機測分享進 App、拍照、ML Kit 文字辨識與 QR 讀取
