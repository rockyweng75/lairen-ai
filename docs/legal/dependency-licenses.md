# 相依套件授權盤點（自動產生）

> 由 `npm run gen:licenses -w app` 從 package-lock.json 產生，只含正式相依（dependencies／optionalDependencies／已安裝的 peerDependencies），不含 devDependencies。請勿手動修改。

## 各 workspace 授權統計

- app（759 個套件）：MIT（669）、ISC（35）、BSD-3-Clause（15）、BSD-2-Clause（11）、BlueOak-1.0.0（10）、Apache-2.0（7）、(MIT OR CC0-1.0)（3）、Unlicense（2）、Python-2.0（1）、CC-BY-4.0（1）、(MIT OR Apache-2.0)（1）、0BSD（1）、MPL-2.0（1）、CC0-1.0（1）、(BSD-3-Clause OR GPL-2.0)（1）
- @home/shared（4 個套件）：MIT（4）
- relay（36 個套件）：MIT（29）、ISC（7）

## 著作權保留型授權

| 套件 | 版本 | 授權 | 類型 | 使用的 workspace |
|---|---|---|---|---|
| lightningcss | 1.33.0 | MPL-2.0 | 弱著作權保留（檔案層級） | app |

## 可選擇寬鬆授權的雙授權套件

- node-forge 1.4.5：(BSD-3-Clause OR GPL-2.0)（選用非 GPL 的授權即可）
