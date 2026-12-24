# 接手說明（給雲端 Claude Code session，2026-12-04）

> 以雲端開發為主（claude.ai/code 雲端 session），實機測試由擁有者在本機進行。開新 session 先讀本檔＋CLAUDE.md＋docs/INDEX.md，其他文件只讀相關章節。GitHub 操作一律用 `gh api`（REST）；雲端環境擋 GraphQL，`gh pr`／`gh issue` 等指令會失敗。

## 工作方式（擁有者偏好）
- 一律台灣繁體中文、回答精簡（除非要求，不超過 300 字）
- 新想法：先做預覽（HTML）→ 擁有者決定 → 開 GitHub issue（label `待排程`）→ 排開發
- 擁有者說「審 PR」才審；說「合併」才合併（不要自己合併或推 main）；合併衝突由統籌解決
- 堆疊 PR 依序合併，前一個合併後把下一個 base 改成 main
- 提交訊息結尾加 `Co-Authored-By: Claude <noreply@anthropic.com>`
- 不提交 e2e 截圖；金鑰與同步設定不進 repo
- 指令：`/review-pr`、`/merge-pr`、`/plan-issue`（.claude/commands/）
- 擁有者說「打包 APK」：照 docs/apk.md §2 觸發 workflow，完成後提供載點

## 目前狀態
- main 已含 #86～#141（回報問題、法律文件、GPS 天氣、模組上鎖、家人共用金鑰、親友圈、整合補強、助手意圖、統一入口、連結指令、來人啊語氣、生活資訊圖示 #102、家庭通訊錄 #106、主動提醒 #109、家庭計劃用餐／調查／紀念日／手機月曆 #80、固定支出 #81、隱私權政策 1.2.2 補手機月曆、首頁「今天」與底部分頁統一 #63、安全等級「最高」／中繼裝置簽章／硬體證明／信任的自架環境 #59、線上打包 APK #143、App 內使用教學 #144、debug APK 打包進 JS、電子寵物與帶寵物出門 #147／PR #146、寵物手指互動 #156／PR #157、寵物背景與轉場 #158、四格轉身 #160／#161（PR #159）、AR 優化與寵物表情狀態（PR #162）、轉身頭身分離修正＋小工具第 1 批 #65-A＋用餐平日／假日設定與臨時統計（PR #163）、小工具第 2 批 #65-B＋驗車固定月份與智慧判讀＋保單一鍵續保與 1／2／3 年期（PR #164，#65 已關閉））
- PR #167 已合併：#64-A 生活資訊分類、日出日落、節氣與農民曆＋#105-A NAS 中繼；PR #170 #64-B 助手生活查詢已合併，#64 已關閉（匯率與金價、國道路況已移除；法律文件資料來源表仍列，改需升版）；PR #168 #105-B 已合併；#100 已關閉；PR #171 #55-A 支持開發、未來計畫、唯讀許願板、公開 JSON 已合併（#55 待 55-B；擁有者：開 Pages＋變數 SUPPORT_PAGES、填 supportPublicUrl、建標籤 wish／評估中／已排入、填集資目標金額、確認 Sponsors 網址）；PR #172 #165-A 電動機車、新車建議、保費分期已合併（#165 待 165-B）；PR #173 中繼安全性（親友圈遵守「只接受簽章」、TRUST_PROXY 限流取代理加上的來源 IP）已合併，NAS 需更新中繼映像
- #105 映像第一次發布到 GHCR 後，擁有者需到 GitHub Packages 把 `lairen-relay` 設為公開
- 待確認：#165 電動機車牌照稅沿用電動車免徵（使用牌照稅法第 5 條至 2030-12-31），官方網站雲端連不到未重新查證；#81 未查證：養管費汽車 4201cc 以上、機車、營業用，小規模營業稅期間（官方網站雲端連不到）
- 個人帳發票中獎推播在個人帳上鎖時仍顯示金額（既有行為，#109 審查時發現），之後一併改為通用文字
- #105-B 新增原生模組 expo-lan-discovery（app/modules）、#133 新增 expo-calendar、#139 新增原生模組 expo-device-identity、#147 新增 react-native-webview、expo-sensors、expo-media-library、react-native-view-shot、#156 新增 expo-haptics：需 `npx expo prebuild --clean` 重建 APK
- #147 電子寵物與帶寵物出門：已合併；待實機確認舞台動畫、AR 轉動方向與比例、合照位置、計步與定位（見 handoff「電子寵物」）。改了 `packages/shared/src/petArt.ts` 或 `app/pet-stage/engine.js` 要執行 `npm run gen:pet-stage -w app`
- #156 寵物手指互動：已合併；待實機確認舞台與頁面捲動的手勢協調、震動、擊掌位置、甩球手感、AR 手勢（見 handoff「電子寵物」#156）
- PR #162 AR 優化（透視投影、遠近縮放、One-Euro 濾波、看合照時暫停相機）與表情狀態（自己寵物的生理狀態、病倒躺著、合照選表情）：已合併；待實機確認（見 handoff「電子寵物」）
- #158／#160／#161 寵物背景、轉場與四格轉身（PR #159 已合併）：待實機確認低階手機拖曳環景與下雨時的流暢度、各場景在小螢幕是否清楚；坐↔走四格轉身的手感與速度（125 ms／格）、各品種轉角頭是否自然；鳥類轉角頭不畫耳朵（擁有者可再決定）
- #155 寵物美術正側一致（各品種造型、側面動作與躺姿）：已合併；待實機確認舞台側面走路、躺姿與互動動作、各品種在小尺寸下是否清楚
- PR #175 已合併（2026-12-14）：#174-A／B 寵物丟球與 AR 指定位置、記下這裡鄉鎮區、#165-B 強制險過期與車輛停用（#165 已關閉）、用餐統計預設、#104-A 家庭訊息、寵物動作與轉場、安全設定頁說明收合、長按改圖示提示、物品清單 FlatList、session.tsx 拆分；待實機：進化發光濾鏡與換場景淡出在低階手機的流暢度、左滑握把與訊息收回圖示。#104 待 104-B
- PR #176 已合併（2026-12-15）：寵物正面坐姿（前腳落地併攏、後腳外擺加大腿弧線、鹿蹄、白腳陰影、石虎腳斑點）與全部動作美術（落地前腳 data-leg：踩踩、洗臉、母雞蹲、搔癢、跳躍收腳、外舉自動縮短；轉圈保留厚度）；待實機：擊掌掌心高度、搔癢節奏、低階手機流暢度
- PR #177 已合併（2026-12-15）：#174-C AR 丟球到任一點、寵物跑去叼回（#174 已關閉）；待實機：轉手機時球固定在地上、跑去叼的路徑與縮放、連丟與 20 秒自動結束
- PR #178 已合併（2026-12-15）：#111-A 讓手機 AI 使用來人（AppFunctions 函式層、設定 /phone-ai、存取紀錄、收件匣確認卡、隱私權政策 1.2.6）；#111 待 111-B 原生註冊（androidx.appfunctions 1.0.0＋KSP、建置旗標、Kotlin 回答邏輯，需實機）
- e2e nav.web.js 已修（PR #196；生活資訊 #64-A 拿掉分段切換後改等 life-today／life-transit／life-settings）
- PR #203 已合併（2026-12-16）：電子寵物 #197 天氣跟著現在、#198 成長比例與紀念日、#199 家事反應、#200 串門子與狀態推播、#201 個性與親近的家人、#202 散步日記卡（皆已關閉）；待實機：天氣動作、寵物推播實際送達、計步與日記卡存圖
- PR #212 已合併（2026-12-16）：電子寵物 #204 提醒家事、#205 照顧紀錄、#206 作息與勿擾、#207 節日裝扮、#208 小遊戲、#209 收集冊、#210 桌面小工具 PetStatus、#211 無障礙描述（皆已關閉）；app.json 新增小工具需 `npx expo prebuild --clean` 重建 APK；待實機：桌面小工具、TalkBack、勿擾時段睡覺、小遊戲手感
- PR #222 已合併（2026-12-16）：介面檢討 #213～#221（手機條碼頁深色、頁首截斷、Fab 底部留白 `fabClearance`、頁首位置統一、新增入口只留 Fab、生活資訊分頁標題、`HeaderAction`、通知時間失焦即存、移除清單握把線；皆已關閉）；新增 e2e `layout.web.js`，修正 m2、m6 過時步驟；待實機：手機條碼頁深色外觀、家庭計劃捷徑列與採購頁首在小螢幕的排列
- PR #227 已合併（2026-12-17）：便條紙風格 #223～#226（tokens 紙張色與暖白底、寵物主色、手寫字體 LXGW WenKai TC 常用字子集 3.9 MB、`Paper`／`PaperText` 主紙元件、SwipeRow 模組色條、六個模組首頁套用主紙；皆已關閉）；待實機：手寫字體顯示與缺字退回、APK 增加大小、主紙歪斜與「移除動畫」時平放、寵物拍立得排版
- PR #228 已合併（2026-12-17）：刪除過時 e2e m1（舊帳號＋API 流程）；m3 改用現行發票流程（進採購詳情頁、發票日期用今天、逐項檢查）
- PR #229 已合併（2026-12-18）：寵物配件 21 種（可換色）、傢俱 25 種（可左右移動擺放）；同步中繼安全強化（WebSocket 訊息上限、權杖與 JSON 驗證、安全標頭）、terser 更新；待實機：新配件走路／轉身、擺放按鈕小螢幕排列、動畫與夜晚燈光、多傢俱擁擠、中繼更新後同步與即時通知
- PR #230 已合併（2026-12-18）：隱私權政策 1.2.7（寵物配件顏色與擺放位置、中繼 0.3.1 起拒絕格式錯誤請求；不需重新同意）；中繼升版 0.3.1（Docker 映像需重新建置發布）；待實機：法律文件顯示 1.2.7、已同意者不再跳同意畫面、舊版中繼提示更新
- PR #231 已合併（2026-12-18）：法律文件頁（服務條款、隱私權政策）不重複標題與版本、「這一版更新」＋過去更新收合、章節目錄可跳轉（螢幕閱讀器焦點跟著移動）；待實機：目錄跳轉位置、TalkBack 焦點、長文件捲動與字級放大
- PR #238 已合併（2026-12-18）：介面檢討（二）#232～#237（今天頁首不擠家庭名稱、同步狀態圓點；家庭計劃篩選與月曆／清單同一排；家計簿共用／個人帳改 Chip `LedgerScope`；報表無支出收起長條圖；固定支出收據紙；空白提示統一「按右下 ＋ 新增。」；皆已關閉）；relay `npm run dev` 改為 tsc＋node（TS 7 不支援 ts-node）、`npm start` 改指 `dist/main.js`；待實機：同步圓點點擊與 TalkBack、家庭計劃篩選列小螢幕橫向捲動、固定支出收據紙深色
- PR #243 已合併（2026-12-18）：介面檢討（三）#239～#242（共用開關 `Toggle`，44 處換掉、規則測試禁止直接用 Switch；儲蓄目標顏色色塊；小工具與帶寵物出門用 EmptyState＋虛線按鈕 `DashedAction`；新增固定支出範本收合；皆已關閉）；待實機：Android 各模組開關顏色（深淺色）、固定支出「從範本選」展開收合與捲動
- PR #252 已合併（2026-12-20）：模組外掛化 #248～#251（shared `ModuleManifest`＋App 註冊表；六個模組搬進 `app/src/modules/<key>`、寫入拆成 coreMutations＋各模組；界線規則測試；腳手架 `npm run new-module`、開發版範例模組 `sample`、`CONTRIBUTING.md`、`docs/module-guide.md`、issue／PR 範本；皆已關閉）；待實機：Android 各模組入口、首頁卡片、背景同步（月曆、親友圈、車輛遷移）、寵物推播與小工具不變，開發版看得到範例模組、正式版看不到；之後另開：AI 意圖與 AppFunctions 開放模組註冊
- #144 使用教學：官網步驟與費用待擁有者實機對照修正（`packages/shared/src/guides.ts`，改完更新 `verifiedAt`）
- #59 硬體證明：部分手機的葉憑證有效期間異常，實機若驗證失敗先看「憑證已過期或尚未生效」
- PR #179 已合併（2026-12-15）：Expo 58.1 小版更新（RN 0.88.2 等 14 項）與 lucide 1.88，取代並關閉 Dependabot #169、#71；待實機：Android 建置、寵物合照存相簿（view-shot 6.4）、圖示外觀
- 依賴遷移 issue：~~#181 @noble 2~~（PR #188 已合併，#185／#187 已關閉）、~~#182 TypeScript 7 與開發工具~~（已關閉，app／shared／relay 皆為 TS 7.0）
- PR #183（Expo 群組：expo-camera、media-library、router 58.1、secure-store）已合併；待實機：相機掃描、相簿、加密區、路由返回鍵
- react／react-dom 19.3.1 一起升（取代 #186：只升 react-dom 會出現兩份 React）
- PR #190（@types/node 22.20.8）、#191（ws 8.23.2）、#193（lucide 1.91）已合併；待實機：圖示外觀、中繼 WebSocket；PR #195 @types/react 19.3.4 已合併（取代 #194）
- PR #255 已合併（2026-12-20）：寵物配件第二批 50 個（頭頂、漂浮、耳邊、眼部、脖子五類，細節美術）、八種個性（新增好奇、害羞、愛現，各有動作細節與最愛的配件／擺設；現有寵物約 3/8 個性會改變）；穿山甲配件位置修正（帽子在臉上緣、側面脖子配件在後頸、正面披風往上往後揚起）；待實機：Android 配件外觀、個性台詞頻率、走向最愛擺設的動作；DCO Signed-off-by 未補
- PR #256 已合併（2026-12-21）：寵物場景背景裝置 30 種（室外 25、室內牆面 3、都可 2，隨季節／下雪／夜晚變化）與傢俱 30 種（可左右移動），自訂畫面擺設分成傢俱與背景裝置兩組；待實機：Android 外觀、風車與電風扇轉動、多擺設重疊；DCO Signed-off-by 未補
- PR #257 已合併（2026-12-21）：AI 助手新意圖加入採購 `shopping_add`、待辦 `todo`、存錢目標 `goal`（存入／新增／問進度），開畫面多 10 個畫面，內建規則看得懂中文金額與更多日期口語；待實機：Gemini PoC「批次」24 題、確認卡在手機上的外觀；DCO Signed-off-by 未補
- PR #258 已合併（2026-12-21）：沒有 AI 模型時的助手：物品同義說法約 170 組、動詞同義說法、商店與帳單統一名稱、家計簿分類詞、通訊錄稱謂，看不懂時回覆驗證過的建議說法（快速回覆）；待實機：無；DCO Signed-off-by 未補
- PR #259 已合併（2026-12-21）：AI 助手追問（缺欄位或只說片段先問一句，下一句補上）、查詢問句改開畫面不出卡、「那牛奶呢」接續、「改成 150」改卡片、一句多筆拆卡、花費與快過期／位置清單直接回答；待實機：追問快速回覆與多張卡片的外觀；DCO Signed-off-by 未補
- PR #260 已合併（2026-12-22）：寵物 AR 只站地面、大小上下限、腳底影子、側傾對齊地平線、閒著自己走動與跑遠自動回來、合照可選 7 種動作；待實機：側傾、走動、各品種合照姿勢；DCO Signed-off-by 未補
- 2026-12-22 repo 改公開：開啟 Secret scanning＋Push protection、Private vulnerability reporting、Dependabot alerts／security updates、CodeQL Default setup（刪除 codeql.yml）；合併 Actions 升級 #67 #68 #153 #154、關閉 #66；Dependabot 7 個漏洞（plist、css-what、minimatch、glob）上游鎖版無法自動修，皆為建置工具或不處理外部輸入，建議標記可容忍
- PR #261 已合併（2026-12-22）：CodeQL 改用 Default setup（刪除 codeql.yml）、CI 相依套件稽核改 `npm run audit`（high 以上擋下，plist、parse5 列入 scripts/audit-allow.json，2027-03-31 到期重新評估）；repo 公開後 CI 首次全綠
- PR #262 已合併（2026-12-22）：修正 CodeQL 警示 24 筆（同步紀錄 applyOp 擋原型鍵、寵物舞台只收外層視窗指令與只取自有鍵、trimTrailing 取代尾端正規式、JSON 擷取改 indexOf）；其餘 41 筆為測試、e2e、政府網站解析或誤判，建議在 GitHub Dismiss；待實機：寵物舞台動作與音效
- PR #263 已合併（2026-12-22）：停班停課、發票 RSS、中油牌價解析改用 `life/markup.ts` 線性時間標籤擷取（CodeQL #46 等）；剩餘 ReDoS 警示（ocr、intentText、invoiceMatch、onlineScope）只處理使用者自己的短輸入，建議 Dismiss；待實機：生活資訊卡照常顯示
- PR #264 已合併（2026-12-22）：CodeQL 預設規則剩餘 26 筆修到 0（e2e/static.js 路徑限制、stripHtmlComments／stripTags／decodeEntities、TIME_RE 等 ReDoS、new-module 字串比對、測試網址比對）；security-extended 剩 9 筆（測試、開發腳本、中繼已防護）；待實機：法律文件頁、停班停課與發票卡
- PR #265 已合併（2026-12-22）：overrides 升級 plist 5.0.1、css-what 8.1.0（Dependabot #5–#8），稽核例外只剩 parse5；minimatch、glob 3 筆因有 3.x 舊 API 使用者暫不升級，建議標記可容忍；待實機：Android APK 建置與 SVG 顯示
- PR #266 已合併（2026-12-22）：overrides 升級 minimatch 11.0.21、glob 14.0.6（Dependabot #1、#3、#4），Dependabot 全部清空，npm audit 只剩已放行的 parse5；已觸發 release APK 打包；待實機：APK 安裝、SVG 顯示
- PR #277 已合併（2026-12-22）：寵物頁舞台放大（直向約 48%）並與操作列固定在上方、移除拍立得外框、個性移到標題副標、下方資訊預設收起（PetFold）、操作列新增「遊戲」分頁、躲貓貓箱子依舞台寬度排列且可拖曳、寵物頁支援橫向（expo-screen-orientation，需重新打包 APK）；待實機：Android 轉向與離開後鎖回直向、小螢幕舞台高度、躲貓貓拖曳
- PR #278 已合併（2026-12-24）：寵物缺需求推播與每隻不同的生活節奏（台北 12/24 起生效）、天氣系統與室內／戶外兩個空間、47 種傢俱專屬動作與點傢俱使用、前景／遠景、上下傢俱過場與 12 種動物差異、側面圖、小把戲（弄掉東西、魚缸鋼琴吉他鼓）、逐件細節、搖椅搖籃吊床前緣與一起搖、domutils 4.1.2 overrides；待實機：推播準時與勿擾、Android 傢俱動作效能、前緣與遠景縮放在不同螢幕比例下的位置
- 2026-12-24 落後內容補齊（分支 claude/brave-feynman-9z57pn）：統一入口搜尋補固定支出、紀念日、寵物；助手「開訊息」；連結指令補 pet／tools／messages；家庭訊息推播開關；隱私權政策 1.2.9（不需重新同意）；Gemini PoC 意圖清單同步；待實機：訊息推播開關、法律文件 1.2.9
- PR #254 已合併（2026-12-21）：中繼 0.4.0 權杖證明（請求簽章取代權杖，關閉 #253）；待實機：Android 在家 http 中繼同步與即時通知（不帶權杖）、最高等級（安全晶片）簽章、新舊版 App 與中繼混用、新家庭第二台裝置核准流程、被移除裝置顯示「已被移出」、Synology／QNAP 免費網域與 DuckDNS 步驟；中繼 Docker 映像需重新建置發布 0.4.0；DCO Signed-off-by 未補
- Actions 大版更新 #67／#68／#153／#154 已合併、#66 已關閉（2026-12-22）；CodeQL 改用 Default setup（repo 已公開）
- CI 只改文件不跑；APK 只在擁有者要求時打包（repo 公開後 Actions 分鐘數不再受私人 repo 2,000 分鐘限制）
- 節省 token：docs/INDEX.md 章節索引，只讀相關章節；docs/progress.md 舊紀錄已封存

## 待排程 issue
**排程實作中（2026-12-10 擁有者指示，依序各開一個 PR）**
1. ~~#65-A 小工具入口＋賣場比價、分帳、新設備耗電評估、計時器~~（PR #163 已合併；待實機：耗電評估畫面、計時器通知）
2. ~~#65-B 晚餐轉盤、家常菜庫、我的菜色、剩食料理、AI 產生材料、計時器連設備；驗車固定月份、保單一鍵續保與期數~~（PR #164 已合併；待實機：轉盤動畫、計時器通知與記一次使用、驗車月份與左滑完成、一鍵續保、倉管上鎖時三個小工具）
3. ~~#100 生活資訊資料來源標示~~（PR #166 已合併；#64-B 新增臺灣銀行來源時要補齊同樣欄位並查證條款）
4. ~~#64-A 生活資訊分類擴充、紫外線與日出日落、節氣與農民曆~~（PR #167 已合併；待實機：分類列捲動、收衣服提醒、節日採購提醒）
5. ~~#105-A NAS 中繼~~（PR #167 已合併；待實機：Synology／QNAP 安裝、掃描配對、Tailscale 外出切換）（擁有者 2026-12-10 指示提前）：Docker 映像發布到 GHCR（CI workflow）＋docker-compose.yml、首次啟動自動產生 RELAY_SECRET 存 DATA_DIR、`/health` 加版本與剩餘空間、區網限定設定網頁顯示配對 QR（位址＋一次性配對碼 10 分鐘，不含家庭金鑰）、App 掃描加入中繼、區網／外網兩組位址自動切換、App 中繼狀態與過舊提示、docs/nas-relay.md（Synology／QNAP、Tailscale／Cloudflare Tunnel／轉 port＋DDNS）、docs/security.md
6. ~~#105-B mDNS~~（PR #168 已合併，#105 已關閉；待實機：Android 搜尋、NAS host 網路廣播）：relay 廣播 `_lairen._tcp`（雲端可做＋單元測試）；App「家裡找到的中繼」需原生 NSD 模組（雲端無法建置，實機驗證）；Synology／QNAP 安裝、Tailscale 需擁有者實機
7. ~~#64-B 助手查詢意圖~~（PR #170 已合併，#64 已關閉；待實機：模組關閉時問農民曆／節日／放假、紫外線與日出日落回答、2027 春節前後農曆紀念日）
8. ~~#55-A 支持開發畫面、集資目標、未來計畫、唯讀許願板、公開 JSON~~（PR #171 已合併；待實機：Android 顯示準備中、評分與分享）；#55-B Google Play 自由贊助與贊助者許願投票（Apps Script 驗證；需擁有者建商品與服務帳號）
9. ~~#165-B 強制險過期警示、車輛停用／已出售~~（PR #175 已合併；待實機：首頁警示卡左滑、通知重複提醒頻率）
10. ~~#95 親友圈後續：贈送、徵求、合購~~（擁有者 2026-12-13 決定不做，issue 已關閉；借用維持）
11. ~~#104-A 家庭訊息（走現有同步、端對端加密、已讀、私訊）~~（PR #175 已合併；待實機：推播、鍵盤、雲端硬碟延遲）；#104-B 區網直連／Nearby 需原生模組與實機，另開 PR
12. #111-B Android AppFunctions 原生註冊（111-A 已完成；`appFnBridge` 接原生模組，實機驗證）
13. ~~#181 @noble 2 遷移~~（PR #188 已合併；待實機：Hermes 載入、同步配對、備份還原、Key Attestation、PIN）；~~#182 TypeScript 7 遷移~~（已關閉）

- 用餐平日／假日設定與臨時統計（飲料、宵夜）已合併（PR #163）；待實機：假日早餐提醒、臨時統計推播與複製清單、補班／國定假日判斷

- 寵物居家環境（使用者自己打造）後續缺口（2026-12-23 盤點；室內／戶外分開、牆面、室內地板、門、各空間擺設清單已完成）：
  1. 只有一個房間＋一個院子（沒有多房間、二樓、切換房間）
  2. 擺設只能左右移動（沒有前後深度、上下、翻轉、疊放）；同一種擺設只能放一個
  3. ~~牆上裝飾可移動~~（已完成）；其他背景裝置仍固定
  4. 房間格局固定（窗戶數量與樣式、窗簾顏色、天花板燈、地板花色細分）
  5. 戶外沒有自由組合的路面、籬笆範圍、花園格子
  6. ~~傢俱專屬動作、點傢俱互動、玩傢俱清單（螢幕閱讀器可用）~~（已完成）
  7. ~~擺設取得途徑：小窩點數兌換~~（已完成）；之後可加節日限定、朋友贈送
  8. ~~串門子可以一起去朋友家~~（已完成）；之後可擴到親友圈的寵物

（開工前先確認 issue 是否已部分完成，看 docs/progress.md 與相關 PR）
- 已決定不做：#103 防詐（實用性不大）；#95 親友圈贈送、徵求、合購（2026-12-13）

## 擁有者待辦
- ~~repo 公開~~（2026-12-22 已公開）；用 GitHub Pages 發布 docs/legal/ 的隱私權政策網址
- Play Console：建立 App（tw.lairen.app）、資料安全、內容分級、封閉測試
- Google Drive 同步（程式已完成，只差用戶端 ID）：
  1. Google Cloud Console 建專案 → 啟用 Google Drive API → OAuth 同意畫面（外部、範圍 `drive`、`openid`、`email`；未發布前把測試帳號加進「測試使用者」）
  2. 憑證 → 建立 OAuth 用戶端「Android」：套件 `tw.lairen.app`、SHA-1 看 Actions「Android APK」執行摘要（debug 固定是 `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`）（debug 與 release 金鑰不同，各建一個用戶端，或先只建 debug）；進階設定開啟「自訂 URI 配置」（登入回跳 `tw.lairen.app:/oauthredirect`）
  3. 網頁版另建「網頁應用程式」用戶端（已授權來源填網頁版網址）
  4. repo Settings → Variables 新增 `GOOGLE_ANDROID_CLIENT_ID`（選填 `GOOGLE_WEB_CLIENT_ID`），重新打包即帶入；本機打包則填 app.json `extra.google`
- Apps Script 回報問題：部署後把網址填入 app.json `extra.feedbackUrl`
- 新套件名稱：`npx expo prebuild --clean` 重建 APK；安裝前先加密備份
- 線上打包 APK（`.github/workflows/android-apk.yml`）：
  1. 把 keystore 轉 base64：`base64 -w0 your.keystore`
  2. repo Settings → Secrets and variables → Actions 新增四個 secret：`ANDROID_KEYSTORE_BASE64`（上一步輸出）、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`
  3. 到 Actions → Android APK → Run workflow（選 release／debug），APK 在該次執行的 Artifacts（保留 14 天）；推 `v*` tag（例 `v1.0.1`）則附到 GitHub Release
  4. **簽章必須與手機上現有版本同一把金鑰**才能覆蓋安裝，否則要先解除安裝（本機資料會消失，先備份）
  - release 缺任何 secret 會直接失敗並提示，不會用 debug 金鑰簽；debug 不需要 secret。簽署由 `app/plugins/withReleaseSigning.js` 讀環境變數，本機打包沒設環境變數時行為不變

## 實機測試（重點）
- #59：「最高」等級（有／無 StrongBox、無硬體金鑰庫的手機）、Key Attestation 驗證、更換指紋後的復原、中繼「只接受簽章」與新裝置核准、陌生裝置移除
- #63：今天頁各區塊、底部 5 格分頁切換手感與返回鍵、物品頁「依位置」、小工具與推播深層連結（/due、/ledger、/plans/todos、/vehicle…）
- 新版：桌面名稱「來人啊」與「Hey Google，打開來人啊」、底部「來人」按鈕與按住語音、招呼語、長按圖示捷徑、`adb shell am start -d "lairen://..."`
- 法律文件 1.2.0 重新同意、備份還原後自備金鑰與親友圈
- 模組上鎖（生物辨識、PIN）、GPS 定位權限（只出現概略位置）、兩台手機分享金鑰、親友圈（中繼與 Google Drive）
- 既有待測：分享進 App、推播、桌面小工具、機密加密區升級、App 鎖、相簿選取、月曆、深色模式、生活資訊連線與耗電、Google 雲端硬碟同步
- AI 助手（PR #257）：Gemini PoC「批次」分頁跑 24 題（含中文金額、加入採購、待辦、存錢目標），看本機 Gemini Nano 意圖正確 ≥ 90%、JSON 有效 ≥ 95%
- 其他細項見各 PR 的「需要實機測試」與 docs/progress.md 最後幾節

## 需擁有者在本機／實機做的事（雲端做不到）
- 請擁有者在本機進行：Android 建置與模擬器、Gemini Nano（app/modules/expo-local-ai）、指紋與 PIN、FLAG_SECURE、定位權限、捷徑與 `adb shell am start -d "lairen://..."`
