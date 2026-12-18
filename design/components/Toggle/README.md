# Toggle

開關（app/src/components/Toggle.tsx）。App 內一律用 Toggle，不直接用 React Native 的 `Switch`（規則測試檢查，issue 239）。

- 開啟：軌道 `accent`（跟著模組主色）、圓鈕 `on-accent`
- 關閉：軌道 `field-border`、圓鈕 `muted`
- 一定要有 `accessibilityLabel`；說明文字放在開關左側
