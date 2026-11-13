# Chip

可點的小膠囊，用於篩選、單選（取代下拉選單）與多選。

## 用法

- **篩選**：清單上方，`aria-pressed`；「全部」放第一個。
- **單選**：取代 `<select>`（付款方式、分類、提醒時間），`role="radio"` 放在 `role="radiogroup"` 內。選項 ≤ 8 個時一律用 chip，不用下拉。
- **多選**：成員、標籤，`aria-pressed`；「全家」與個別成員互斥。
- **成員**：前面加 8px 圓點，顏色用 `member-*`，文字一定要有名字。

## 樣式

- 高 36px（密集處 32px），`radius-pill`，左右 14px。
- 未選取：`surface` 底、`field-border` 框、`ink-2` 字。
- 選取：模組淡底（`inventory-tint` 等）、主色框、主色字、字重 500。
- 可點高度不足 44px 時，以 chip 之間的 `space-2` 間距與外圍留白補足觸控區域。
