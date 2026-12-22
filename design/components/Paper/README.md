# Paper（主紙）

便條紙風格（issue 223～226）的主角：每個模組首頁最上方那張「家裡會出現的紙」，取代原本的深色摘要卡（HeroCard）。元件在 `app/src/components/Paper.tsx`。

| 變體 | 模組 | 長相 | 底色 token |
|---|---|---|---|
| `note` | 居家倉管（物品頁，有快用完的耗材才貼） | 黃便條，上緣一顆模組色磁鐵 | `paper-note` |
| `receipt` | 家計簿 | 發票收據：下緣鋸齒、虛線分隔、最後一行合計 | `paper-receipt`、`paper-rule` |
| `notepad` | 家庭計劃（包住月曆） | 線圈記事本：上緣線圈、橫線（月曆自帶格線時關掉 `lines`） | `paper-notepad`、`paper-notepad-line`、`paper-ring` |
| `tag` | 車輛管理 | 牛皮紙保養吊牌：左側粗邊金屬圈＋綁繩（不可做成細邊空心圓，會像單選鈕，issue 246）、右側圓角 | `paper-tag`、`paper-tag-edge` |
| `clipping` | 生活資訊（天氣） | 剪報，上緣兩段膠帶 | `paper-clipping`、`paper-tape` |
| `polaroid` | （保留，寵物頁已不用） | 拍立得：白框、下緣手寫說明 | `paper-polaroid` |

- 每頁最多一張，放在標題（與分頁切換）下方。清單、表單、BottomSheet 不用紙張造型，保持平整好填。
- 文字一律用紙上墨色 `paper-ink`／`paper-muted`（深色主題自動改淺色字）；不要用模組 hero 的白字。
- 手寫感字體（`hand-display`、`hand-title`、`hand-body`）只用在紙上的標題與說明；**數字、金額、里程、條碼、輸入框**用一般字級（`display`、`body-strong`），確保好讀。元件提供 `PaperText`（kind：display／title／body／muted／label／number）。
- 歪斜：預設 note −1.5°、tag 1.5°、clipping −1°、polaroid −2°，最多 2°；收據與記事本平放。系統開啟「減少動態效果」或字級放大到 1.3 倍以上時一律平放（`paperTiltAllowed`）。可以摸、拖的內容（寵物舞台）傳 `tilt={0}`。
- 落影只用 `shadow-paper`（note、receipt、tag、polaroid）；notepad 用 1px 外框，clipping 不加。
- 收據鋸齒、吊牌孔要挖成頁面底色：傳 `pageBg`（例：家計簿 `ledger-bg`）。
- 裝飾（磁鐵、線圈、膠帶、孔）對輔助工具隱藏；可點的主紙外面包 Pressable 並寫清楚 `accessibilityLabel`（例：「今天記得：3 樣快用完，看清單」）。
