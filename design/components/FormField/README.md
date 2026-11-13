# FormField

表單欄位：標籤在上、輸入框、下方一行說明或錯誤。

- 標籤 `label` 字級（13px/500，`ink-2`），必填加「 *」；用真正的 `<label for>`。
- 輸入框高 46px、`field-border` 外框、`radius-md`、內距 12px、`surface` 底。
- placeholder 給例子（「例：衛生紙、客廳冷氣」），不重複標籤。
- 單位放在框內右側（km、NT$ 放左側），顏色 `muted`。
- 說明：`caption`、`muted`；錯誤：`caption`、`danger`，並把外框改成 `danger`。錯誤在送出時才顯示，修改後即清除。
- 選項 ≤ 8 個用 Chip 取代下拉選單；日期用原生日期選擇器。
- 數字欄位設 `inputmode`（numeric／decimal），手機會跳出數字鍵盤。
- 代碼類欄位（手機條碼、邀請碼）用 `font-mono` 加字距，並即時檢查格式。
- 金額等關鍵欄位可用大字輸入框（24–28px 粗體，高 56–60px），放在面板第一位。
