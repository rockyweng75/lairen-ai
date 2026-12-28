# 程式作圖：工具庫與作品集

專案裡的插畫都是程式產生的 SVG，不用外部圖檔。這裡說明共用的工具庫，並把畫過的作品累積在一起。

## 新增一件作品

```bash
npm run art -- new <名稱> --title 標題
```

會產生 `works/<名稱>.js` 範本。畫好後重畫並更新下面的作品表：

```bash
npm run art
```

要看 PNG（2 倍大小，放 repo 外、不提交）：

```bash
npm run art -- png /tmp/art
```

規則：

- 顏色一律從 tokens 拿（`color`、`pet.art`），不寫色碼；要深淺變化用 `mix`、`darken`、`tone`
- 亂數用 `seeded(種子)`，不用 `Math.random`，同一件作品每次畫出來才會一樣
- 不放文字（看圖的裝置不一定有字型），需要字的地方用線條代替
- 同一張圖裡重複使用寵物或漸層時，id 前綴要不同
- 反覆用到的畫法搬進工具庫，加上說明與測試

`gallery/` 是畫好的 SVG。改了寵物或 logo 的畫法不會自動更新，執行 `npm run art` 才會重畫；想保留舊樣子就先另存成新作品。

## 工具庫（`packages/shared/src/draw.ts`）

純函式、不含顏色。App 內從 `@home/shared` 拿 `draw`；作品的 `draw()` 會直接收到。

| 類別 | 函式 |
|---|---|
| 數字、亂數 | `r1` 取一位小數、`seeded` 固定種子亂數 |
| 顏色 | `mix` 混色、`darken` 調暗、`tone` 立體漸層（亮面、暗面）、`verticalGradient` 直向漸層 |
| 路徑 | `starPath` 星星、`heartPath` 愛心、`smoothPath` 把點接成圓滑外框、`linePath` 折線、`ridgePts`／`ridgeAt` 稜線 |
| 位置 | `place` 移動＋旋轉＋縮放、`mirror` 左右對稱 |
| 質感 | `inked` 錯版墨線、`outline` 粗外框、`highlight` 反光、`stitch` 縫線、`groundShadow` 投影、`handFilter` 手繪抖動（只能用在圖檔） |
| 小元件 | `sparkle` 閃光、`cloud` 雲、`leaf` 葉子、`flower` 花、`gem` 寶石、`pom` 毛球、`fluff` 毛邊 |

用工具庫畫的東西（都從 `@home/shared` 匯出，作品裡用 `lib` 拿）：

| 檔案 | 畫什麼 |
|---|---|
| `petArt.ts` | 寵物正面、側面、轉身、表情、場景、手、食物、球、特效 |
| `petAccArt.ts` | 配件 |
| `petPropArt.ts` | 傢俱與背景裝置 |
| `logoArt.ts` | logo（圖示檔由 `npm run gen:brand -w app` 產生） |

`code39.ts`（條碼）與 `app/scripts/widget-previews.js`（小工具預覽圖）各有用途，不屬於插畫，沒有併進來。

改了 `draw.ts` 或寵物畫法，要執行 `npm run gen:pet-stage -w app` 更新寵物舞台。

## 作品

<!-- 作品表開始（npm run art 產生，勿手改） -->
共 10 件，新的在前。

| | |
|---|---|
| <img src="gallery/fridge-notes.svg" width="380" alt="冰箱門"><br>**冰箱門**（2026-12-28）<br>便條、發票、月曆、保養吊牌、天氣剪報與寵物拍立得，六個模組的紙貼在同一扇門上。<br>`fridge-notes`・插畫、便條紙 | <img src="gallery/logo-owl.svg" width="380" alt="Logo「貓頭鷹管家」"><br>**Logo「貓頭鷹管家」**（2026-12-28）<br>白色心形臉的倉鴞，戴金色單片眼鏡與領結；右邊是 Android 主題圖示用的單色剪影。<br>`logo-owl`・logo |
| <img src="gallery/owl-night-watch.svg" width="380" alt="守夜"><br>**守夜**（2026-12-28）<br>大家睡了，管家還醒著：月亮、屋脊、幾盞沒關的燈，用 logo 的錯版墨線畫法。<br>`owl-night-watch`・插畫、貓頭鷹管家 | <img src="gallery/pet-treats.svg" width="380" alt="點心、球與手"><br>**點心、球與手**（2026-12-24）<br>餵食、丟球、摸頭、搔癢、擊掌時畫面上的小東西。<br>`pet-treats`・寵物、小物 |
| <img src="gallery/pet-accessories.svg" width="380" alt="頭上的配件"><br>**頭上的配件**（2026-12-20）<br>帽子、髮箍與頭上漂浮的小東西；顏色由原色混出亮面與暗面，再加縫線、毛邊與反光。<br>`pet-accessories`・寵物、配件 | <img src="gallery/pet-furniture.svg" width="380" alt="三十種傢俱"><br>**三十種傢俱**（2026-12-17）<br>寵物小窩的傢俱，全部以地面中央為原點，框色是底色調暗 35%。<br>`pet-furniture`・寵物、擺設 |
| <img src="gallery/pet-family.svg" width="380" alt="十二種寵物"><br>**十二種寵物**（2026-12-15）<br>家裡的寵物與台灣動物：頭與身體用超橢圓接合成圓滑外框，再依動物長出耳朵、尾巴與花紋。<br>`pet-family`・寵物、角色 | <img src="gallery/pet-side.svg" width="380" alt="側面走路圖"><br>**側面走路圖**（2026-12-15）<br>同一隻寵物換成側面：貓狗四腳走、兔子跳、鳥用兩隻細腳，造型和正面坐姿一致。<br>`pet-side`・寵物、角色 |
| <img src="gallery/pet-scenes.svg" width="380" alt="四季場景"><br>**四季場景**（2026-12-09）<br>山丘、城市、森林、海邊、街景、室內：遠近六層分開畫，顏色隨季節、時段與天氣混合。<br>`pet-scenes`・寵物、場景 | <img src="gallery/pet-faces.svg" width="380" alt="八種表情"><br>**八種表情**（2026-12-08）<br>開心、普通、無聊、想睡、髒髒、肚子餓、不舒服、病倒，各有眼睛嘴巴與頭上的小圖示。<br>`pet-faces`・寵物、表情 |
<!-- 作品表結束 -->
