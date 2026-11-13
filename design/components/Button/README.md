# Button

按鈕觸發一個明確的動作，文字用動詞說清楚會發生什麼。

## 種類

| 種類 | 用途 | 樣式 |
|---|---|---|
| primary | 畫面或面板上最主要的一個動作（儲存、完成採購、確認寫入） | 模組主色底、`on-accent` 字 |
| outline | 與主要動作並列的次要動作（入庫、存入、記錄維修） | `surface` 底、主色框與字 |
| secondary | 取消、還原、知道了 | `surface-subtle` 底、`ink` 字 |
| danger | 確認刪除、離開家庭 | `danger` 底、`on-accent` 字 |
| danger-outline | 危險但較輕的選項（只刪除這一次、刪除此物品） | `danger-border` 框、`danger` 字 |

## 尺寸

- `lg`：高 `size-button`（52px），面板與表單底部的主按鈕，通常滿版寬。
- `md`：高 48px，對話框裡的按鈕，直向排列。
- `sm`：高 40px，卡片內的次要動作；可點區域仍需 ≥ `size-touch`。

## 規則

- 一個畫面（或一個面板）只有一個 primary。
- 主色依模組切換：倉管 `inventory`、家計簿 `ledger`、家庭計劃 `plans`、車輛 `vehicle`。
- 按鈕文字可帶結果：「入庫並記帳 NT$ 865」「先入庫，金額稍後補」。
- 不能按時用 disabled（透明度 45%），並在附近說明原因；表單驗證則讓按鈕可按，按下後在欄位顯示錯誤。
- 圓角 `radius-lg`（sm 用 `radius-md`），不用陰影。
