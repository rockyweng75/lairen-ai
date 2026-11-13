# SwipeRow

可左滑的清單列：向左滑露出「編輯」「刪除」兩個動作，取代「⋯」選單。

## 行為

- 向左拖動超過 64px 放開 → 停在展開（位移 `size-swipe`，144px）；不足則彈回。
- 上下滑動優先給捲動：水平位移小於垂直位移時不啟動。
- 同時只展開一列；滑開另一列或點其他地方時，原本展開的收合。
- 展開時點卡片本身 → 只收合，不觸發進入詳情（避免誤觸）。
- 拖動後放開不觸發 click。
- 鍵盤 Tab 到隱藏的動作按鈕時自動展開。

## 樣式

- 卡片：`surface` 底、`border` 外框、`radius-lg`、最小高 `size-row`、內距 10px 14px。
- 動作：左「編輯」`info` 底，右「刪除」`danger` 底，各 72px，`on-accent` 色 icon（20px）＋ 13px 文字。
- 依情境替換動作：待辦用「延到明天」（`ledger`）＋刪除；成員用「設為管理者」＋「移除」。
- 刪除一律接 ConfirmDialog 或直接刪除後顯示可「復原」的 Toast。
- 清單上方放一行提示：「← 向左滑可編輯或刪除」（`caption`）。

## 動畫

- 收合／展開 `transform 0.22s ease`；拖動中不加 transition。尊重 `prefers-reduced-motion`。
