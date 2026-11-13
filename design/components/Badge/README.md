# Badge

不可點的狀態標籤，用文字＋顏色同時表達狀態。

| 語意 | 顏色 | 例子 |
|---|---|---|
| 中性 | `surface-subtle` / `ink-2` | 耗材、設備、已丟棄 |
| 正常 | `inventory-tint` / `inventory` | 使用中、已寫入、已達成 |
| 注意 | `warning-tint` / `warning` | 低庫存、即將到期 |
| 提醒 | `info-tint` / `info` | 保養提醒、設備 |
| 待處理 | `ledger-tint` / `ledger-strong` | 金額待補、待確認、非計畫購買 |
| 錯誤 | `danger-tint` / `danger` | 超支、逾期、已超過 |
| 標籤 | `field-border` 框 / `muted` | #大量採購（使用者自訂標籤，前面加 #） |

- 字級 `micro`（11px，字重 500），`radius-pill`，左右 8px。
- 文字要能單獨理解狀態，不能只靠顏色。
- 放在清單列標題旁或右側金額下方，一列最多 3 個。
