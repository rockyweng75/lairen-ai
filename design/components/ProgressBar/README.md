# ProgressBar

細長進度條，顯示「用了多少／還剩多少」，下方一定有一行文字說明。

## 三段狀態

| 使用率 | 填色 | 說明文字色 |
|---|---|---|
| < 80% | 該項目的分類色或模組主色 | `muted` |
| 80–99% | `caution` | `ledger-strong` |
| ≥ 100%（超過） | `danger` | `danger`，金額也改 `danger` |

- 庫存是反向的：低於安全存量時用 `warning` 填色（剩越少越危險）。
- 軌道高 6px（摘要卡內 8px）、`surface-subtle` 底、圓角 3px。
- 一定配一行文字（剩多少、超出多少），並加 `role="progressbar"` 與 `aria-valuenow`。
- `caution` 只用在圖形，不作為文字色。
