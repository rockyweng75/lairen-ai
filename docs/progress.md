# 開發進度

> 只保留最近的紀錄；M0～#87 已封存到 docs/archive/progress-m0-to-87.md（平常不需要讀）。新紀錄加在最後，超過約 30 KB 時再封存較舊的段落。

## 回報問題與日誌蒐集（#86，需統籌確認）

- `@home/shared` `feedback.ts`（純函式）：日誌型別與環狀緩衝（`pruneDiag` 300 筆／2 天）、`sanitizeRoute`、模糊化（`stripUrls`、`obfuscate`、`scrub`）、代號對照表（`aliasHash` 加鹽 SHA-256、`aliasFor`）、`collectNames`、`reportSections`／`renderReport`（刪段落、再模糊化、20 KB）、`reportTitle`、`feedbackQuota`、`feedbackClient`、`feedbackPayloadProblem`、`feedbackStatusOf`、`syncDiagMessage`、`fetchDiagMessage`
- `redact()` 補強：20～39 字、同時有大寫小寫數字的 base64url 遮成 token（同步權杖 32 字原本漏掉，不外洩 e2e 抓到）
- App：`data/diagLog.ts`（寫入時模糊化、加密區 `diag.log`／`diag.aliases`、2 秒合併寫入、進背景寫入、加密區準備好前放記憶體）；`errorLog` 加 `onErrorCaptured`；`syncManager.runSync` 記開始／完成／失敗；`life.ts` 包裝 lifeFetcher `request` 記來源／狀態／耗時（不改 shared 的 lifeFetcher，避免和 #87 衝突）；`features/DiagTracker.tsx`（路由麵包屑、啟動、前景背景、模組、名稱來源）；`features/RootErrorBoundary.tsx`（expo-router ErrorBoundary）；`data/feedback.ts`（組裝、Apps Script 送出、我的回報、截圖壓縮）
- 畫面：`/feedback`（填寫 → 預覽：段落可刪可復原、日誌可展開、全文；送出給開發者／分享／複製）、`/feedback/mine`；入口「家庭與設定 → 關於 → 回報問題」、錯誤畫面「回報這個問題」；`feedback` 加進 READY_AREAS，沒有家庭時也能開
- 新套件：`expo-clipboard`（Expo 官方、不需權限）
- Apps Script `feedback/`（`Code.js`、`appsscript.json`）：驗證、大小上限、限流（每 client 每天 5 次＋全部合計）、`scrub` 再遮罩、截圖存雲端硬碟不分享、開 issue（`bug`、`待確認`）；`npm run test:feedback`（node --test，CI 新增一步）
- 測試：shared `feedback.test.ts`（34 項）＋`security.test.ts` 新增 3 項；app `feedback.test.ts`（11 項，含模擬一輪使用的不外洩）、`errorBoundary.test.tsx`；`feedback/test/code.test.js`（10 項）
- e2e：新增 `e2e/feedback.web.js`（觸發錯誤 → 回報 → 預覽已模糊化 → 刪段落／復原 → 複製；`diag.log` 加密且已模糊化；`FEEDBACK_DIST` 建置再測攔截 Apps Script 送出 → 我的回報與狀態）；`e2e/no-leak.web.js` 加掃回報內容與 `diag.log`
- 驗證：shared 420、app 324、relay 13、feedback 10；tsc、web 建置；e2e feedback（兩種建置）、no-leak（STRICT_STORAGE=1）、security57、storage-secrets、quick-record、modules、onboarding、calendar 通過
- 需擁有者：部署 Apps Script、GitHub fine-grained token、截圖資料夾、填 `extra.feedbackUrl`（docs/feedback.md §5）
- 需實機：系統分享面板（Email、LINE）、從相簿附截圖與壓縮大小、Android 機型與系統版本顯示、進背景時日誌寫入、「加強」等級解鎖前後的日誌合併、錯誤畫面「回報這個問題」導向


## 生活資訊：請求逾時、逐一更新卡片、不擋啟動（#87）

- 原因：`lifeFetcher` 呼叫 fetch 沒有逾時，任一來源卡住就一直等；`refreshLife` 用 `Promise.all` 等全部來源完成，`useLife` 在那之後才重讀畫面 → 最慢的來源決定畫面何時有東西；首次沒有快取時一直空白；回前景又觸發一次
- `@home/shared` life/fetcher：AbortController 逾時（預設 10 秒，連線＋下載一起算；`LIFE_SOURCES.calendar.timeoutMs` 20 秒；請求可帶 `timeoutMs`）；fetch 不理會 signal 也照樣在逾時結束；逾時錯誤 `timeout` 走既有退避；同時請求上限 3（`maxConcurrent`，排隊，逾時從送出才算）；`ready()` 為 false 回 `deferred` 不送；`parse` 可回傳 Promise；`concurrency()` 除錯用
- life/refresh：`refreshLife(…, hooks)` 的 `onStart`／`onResult`，各來源各自完成並通知，回傳各來源摘要；單一來源丟例外不影響其他
- life/schedule：`createLifeAutoRefresh`（ready 前只記下、ready 後補跑一次；模組停用不跑；30 秒去抖動；同時只跑一輪）
- life/calendar：`parseCalendarCsvChunked`（每 500 行讓出主執行緒）；oil、lottery 把 `deferred` 當作沒有送出（不記嘗試）
- App：`data/lifeRefresh.ts`（整個 App 一份進度與排程 `lifeAuto`、`runLifeRefresh`、`markLifeReady`、`whenLifeReady`、`afterInteractions`；`tdxAccessFor`／`meteoAccessFor` 搬到這裡，`useLife` 仍匯出）；`_layout.tsx` Gate 在任一模組畫面畫好、互動結束後才 `markLifeReady(true)`，回到首次設定時設回 false；`useLife` 先讀快取、每個來源完成就重讀（同時只讀一次，期間有新結果再讀一次）、`jobs` 給畫面；家庭計劃月曆等 `whenLifeReady()` 才補抓辦公日曆；今天頁天氣／油價／發票卡「更新中…」骨架與「暫時連不上・重試」，常用車班每列狀態；`lifeErrorText('timeout')`
- 解析耗時（Node 22／V8，筆電；手機 Hermes 估計慢 10–30 倍）：辦公日曆 CSV 一年（5.5 KB）0.17 ms、壓力測試 ×20 3.3 ms；天氣 9 天逐時 0.03 ms；台鐵時刻 200 班 0.14 ms；油價歷史、發票 RSS、停班課 HTML 各約 0.01–0.03 ms；快取讀回（9 天預報 JSON.parse）0.12 ms；台鐵 244 站清單在載入模組時建立 0.4 ms（含模組載入）。解析不是卡住的原因（是沒有逾時＋等全部完成），仍把辦公日曆改為分段解析防止未來檔案變大
- 測試：shared `lifeTimeout.test.ts`（假時鐘＋假 fetch：10 秒逾時與 abort、不理會 signal 的 fetch、下載內容卡住、連續 3 次逾時暫停、辦公日曆 20 秒與請求覆寫、同時上限 3 與排隊不逾時、卡住的請求逾時後釋出名額、天氣卡住 30 秒其他來源 2 秒內通知、單一來源例外、ready 前 deferred 不算預算、排程 ready 後補跑與模組停用、30 秒去抖動與併進同一輪、分段解析）；app `lifeRefresh.test.ts`（ready 前不送含辦公日曆、ready 後補跑並逐一回報、去抖動、模組停用、afterInteractions）；`planCalendar.test.ts` 加「ready 前不抓辦公日曆」
- e2e：新增 `e2e/life-timeout.web.js`（攔截所有外部請求：首次設定流程 0 個外部請求、首頁畫好後不抓生活資訊；天氣延遲 30 秒 → 油價卡約 5 ms 內出現、天氣卡「更新中…」、仍可切車班頁、約 10.2 秒後「暫時連不上・重試」、天氣只送 1 次）；life、life-more、calendar、modules、onboarding 回歸通過
- 需實機：首次安裝開啟不再卡住；弱網路（或開飛航後只開行動網路）下各卡片逐一出現；回前景 30 秒內不重抓；`requestIdleCallback` 在 Android 上的觸發時機（首頁畫好後約 1 秒內開始更新）

## 親友圈：家庭之間共享物品（#95，部分完成，需統籌確認）

- 擁有者決定管道「加入時交換」（issue #95 留言）；實作方案與假設留言於 #95
- `@home/shared` `sync/circle.ts`：發布內容加密（`sealFeed`／`openFeed`）、換圈金鑰逐家封裝（`planCircleRekey`／`openCircleRekey`）、邀請碼與回覆碼（`homeinv1:` 新類型 `circle`／`circleReply`，15 分鐘、一次性 nonce；家人邀請解析不會誤認）、`buildFeedItems`（只發布標記物品的名稱、狀態、備註）、`buildReplies`、借用狀態機 `nextLoanStatus`、`incomingRequests`、`outgoingStatus`、`mergeMembers`；`sync/circleChannel.ts`：中繼發布者（發布、唯讀權杖、刪除）、雲端硬碟發布者（建檔＋連結分享、同 id 更新、刪檔撤銷）、`fetchCircleFeed`
- relay：`/c/<家庭>/<圈>/feed`（PUT／GET／DELETE）、`/c/<家庭>/<圈>/reader`（PUT，寬限 ≤30 天）；寫入綁家庭目前完整權杖，唯讀權杖寫入 403、讀不到家庭同步資料；版本不能倒退
- App：`data/circles.ts`（加密區 `circles`、圈快取 `circle.cache`；建立、邀請、加入、收下回覆碼、發布、拉取、換圈金鑰、退出、`syncAllCircles`）；`mutations.markForCircle`／`unmarkCircle`／`undoCircleListing`／`restoreCircleListing`／`circleLoan`；`features/circles/CircleSync`（背景每分鐘、回前景、自家標記或借出變動後同步；沒有親友圈時不發請求）；離開家庭時刪除該家庭的圈與快取；家人邀請頁貼到親友圈碼時提示
- 畫面：`/circles`（建立、加入、回覆碼）、`/circles/[id]`（圈內物品與申請借用、親友的借用申請：同意／借出／婉拒／確認歸還、我的申請（左滑取消、逾期）、我家分享的物品、成員（左滑封鎖／移出）、邀請與收下回覆碼、清除快取、退出）；物品與資產頁「親友圈」段落（分享到親友圈、停止分享、借給 李家）；「家庭與設定 → 親友圈」；`circles` 加進 READY_AREAS
- 測試：shared `circle.test.ts`（10 項：加密與錯圈錯家、只發布標記物品且不含位置價格、狀態機、申請與回覆、回覆只給這個圈、邀請碼格式與期限、回覆碼 nonce、成員轉發、移出換金鑰、雲端硬碟模擬）；relay `circle.test.ts`（6 項）；app `circles.test.ts`（6 項：完整借用流程與資料不進自家紀錄、物主端規則、成員轉發、移出換金鑰與唯讀權杖、退出、中繼＋雲端硬碟（模擬）兩家互讀）
- e2e：新增 `e2e/circle.web.js`（兩個家庭各自中繼 namespace：建立 → 邀請 → 加入 → 回覆碼 → 標記可借 → 申請 → 同意 → 借出（借給 李家）→ 歸還；不外洩：中繼資料夾、對方變更紀錄、localStorage）；no-leak（STRICT_STORAGE=1）、storage-secrets、household-key-rotate、onboarding 回歸通過（`m1.web.js` 是本機優先前的舊流程 `register-name`，main 上本來就跑不過）
- 後續（issue 留言列出）：可送、徵求、合購（連動家計簿）、照片、到期提醒、同家其他裝置共用圈、隱私權政策（#90 合併後補）
- 需實機：雲端硬碟管道（連結分享權限、未登入 Google 的家庭讀取、網頁版 CORS）、兩支手機實際借用流程、背景同步頻率與耗電
## 自備金鑰分享給家人（#93，需統籌確認）

- 擁有者決定（issue #93 留言）：分享與更新一律**逐裝置點對點封裝**（每台收件裝置公鑰各封一份），不用家庭金鑰共同封裝；方案留言於 #93
- `@home/shared` `sync/keyShare.ts`：`sealKeyShare`／`openKeyShare`（臨時＋寄件裝置 X25519 → HKDF-SHA256 → AES-256-GCM；AAD 綁家庭、分享 id、服務別、版本、收件與寄件裝置）、`planKeyShare`（start／update／fill／stop）、`receiveKeyShares`、`shareRecipients`、`trustedOwner`、`hostsFor`／`validSharedSecret`（#57 主機白名單）、`keyFingerprint`、`SHAREABLE_SERVICES`（tdx、cwa、openMeteo、ai、unlock）
- `redact()` 補 `client_secret`／`clientSecret`（Apps Script `feedback/Code.js` 同步）；TDX 權杖快取只存 Client ID 雜湊；`collectNames` 略過 `keyShare`／`keyShareGrant`
- App：`data/keyShare.ts`（加密區 `keyshare`、`keyshare.in`；`reconcileKeyShares` 同步後收件／換版本／補封／停止；`toggleKeyShare`；`mergeLifeKeys`、`usableShares`）；`mutations.keyShare`（同一個 operationId、欄位白名單、只收可分享服務）；`session` 每次資料有變或自己的金鑰改了就整理一次，`setKeyShare`／`setKeyShareOptOut`；生活資訊用 `loadEffectiveLifeKeys`（設定表單只讀自己的）、助手用 `loadSharedOnline`、訂閱用 `loadSharedEntitlement`；撤銷時清掉用分享金鑰換來的 TDX 權杖
- 畫面：「家庭與設定 → 家人共用金鑰」（`/key-share`，加進 READY_AREAS）：各金鑰「分享給家人」開關＋ConfirmDialog、提示列可復原、收到的「由 爸爸 分享」、「等待 爸爸 的裝置分享」、「使用家人分享的金鑰」開關、服務商後台連結；TDX／氣象署／Open-Meteo 設定與助手設定顯示「正在使用 爸爸 分享的金鑰」；資料來源狀態「家人分享的金鑰」；移除成員或裝置後提醒換新金鑰
- 測試：shared `keyShare.test.ts`（13 項：封裝解封、錯裝置／家庭／版本／服務／寄件裝置／竄改、擁有者被移除、撤銷、換金鑰、移除裝置後收不到新版本、補封、不可分享種類、主機白名單、指紋、redact）；app `keyShare.test.ts`（8 項：收件、優先順序與關閉使用、停止分享、清除金鑰自動停止、換版本、新裝置補封、移除成員後刪副本與封裝、線上模型主機）、`lifeSources.test.tsx` 加狀態文字
- e2e：新增 `e2e/key-share.web.js`（中繼＋兩個瀏覽器，之後加入第三台：A 分享 TDX → B 不用填就查到台鐵（換權杖用的是 A 的金鑰）→ C 加入後補封 → A 停止分享 → B、C 刪除副本、資料來源回到需要金鑰、不再送 TDX 請求；不外洩：中繼資料夾、變更紀錄、localStorage、一般快取、回報日誌、主控台）；no-leak（STRICT_STORAGE=1）、household-key-rotate、life、storage-secrets 回歸通過
- 後續：家庭總用量提示（規格 6）、QR／區域網路直接交換
- 需實機：Android 加密區存取 `keyshare.in`、App 被關掉後重開仍收得到、擁有者裝置離線時新裝置的等待提示、服務商後台連結
## 生活資訊：天氣位置改用 GPS（#92）

- 規格：issue #92；設計見 docs/data-model.md「目前位置（#92）」、docs/security.md §8.13
- 送給天氣服務的座標：選「直接用最近鄉鎮區的中心點」（不用四捨五入的裝置座標）——天氣請求與手動選同一區完全一樣、可共用快取，裝置座標完全不離開手機
- `@home/shared` `life/gps.ts`（純函式）：`nearestDistrict`、`distanceKm`、`roundPoint`、`shouldLocate`（30 分鐘；失敗後 5 分鐘不重試）、`applyFix`（3 公里才換鄉鎮區）、`applyFailure`（沿用並標示）、`disableGps`、`normalizeGps`、`withGpsLocation`／`withoutGpsLocation`、`gpsStatusText`
- App
  - 新套件 `expo-location` ~58.0.22；app.json plugin 關閉背景／前景服務／動作辨識、iOS 預設概略精度；`blockedPermissions` 加 `ACCESS_FINE_LOCATION`、`ACCESS_BACKGROUND_LOCATION`、`FOREGROUND_SERVICE_LOCATION`
  - `data/gps.ts`：`life.gps`（裝置）、`Locator`（expo-location：只查權限不跳窗、`Accuracy.Low`、5 秒逾時）、`updateGps`、`enableGps`、`declineGps`、`turnOffGps`（連同該區天氣／空品快取）；日誌只記「定位成功／失敗」
  - `data/life.ts`：`loadLifeSettings` 把目前位置放第一個、`saveLifeSettings` 存回前拿掉
  - `useLife`：開啟或回前景時 `updateGps`，鄉鎮區變了等 App 準備好再查天氣
  - `features/GpsLocation.tsx`：今天頁首次詢問卡（說明用途）、拒絕說明、失敗標示；設定頁「目前位置」開關（顯示鄉鎮區、沒有權限時「開啟手機設定」）
- 測試：shared `gps.test.ts`（9 項：最近鄉鎮區、四捨五入、送中心點、30 分鐘、3 公里、失敗沿用、關閉即刪除、排第一與存回拿掉）；app `gps.test.ts`（7 項：同意／拒絕、30 分鐘、逾時與無權限沿用、3 公里、關閉刪除含快取、日誌不含位置）、`permissions.test.ts`＋1
- e2e：新增 `e2e/gps-weather.web.js`（模擬 geolocation 高雄新興區附近：詢問卡 → 允許 → 「目前位置・高雄市新興區」與該地天氣 → 請求只有 `latitude=22.63&longitude=120.31`、不含精確座標 → 位置只在 life.gps、日誌只有「定位成功」→ 關閉後刪除座標與快取、回到手動地點；未授權 → 拒絕說明、維持手動地點）
- 待 #90（PR #91）合併後：隱私權政策補「位置」段落（docs/security.md §8.13 最後一點）
- 需實機：權限視窗只出現「大概位置」、室內定位速度與逾時、權限被拒後「開啟手機設定」引導、移動超過 3 公里換區
## 各模組分別上鎖（#94）

- 規格：issue #94；設計與限制見 docs/security.md §8.12
- `@home/shared` `pinLock.ts`（純函式）：`pinProblem`（4–6 位數字、不可全部相同、確認一致）、`makePinRecord`／`hashPin`（PBKDF2-SHA256 20,000 次＋16 bytes 鹽，次數記在紀錄）、`checkPin`（冷卻中不比對；錯 5 次冷卻 30 秒、之後每錯一次加倍、上限 30 分鐘；答對歸零）、`pinCheckText`、`cooldownText`
- App
  - `data/moduleLock.ts`（純函式）：`lockableModules`（已開放模組＋助手）、`areaLockKey`、`moduleNeedsUnlock`／`hiddenModules`／`onModulesBackground`／`onModulesForeground`（逾時與 App 鎖共用，`effectiveTimeout`）、`toggleModuleLock`、遮蔽 `maskSummaries`／`maskNotices`／`visibleByCategory`／`maskPush`／`intentModule`／`filterByModule`、`lockMethodProblem`
  - `vaultCore`：`moduleLock` 存 vault meta（只在裝置）；App 鎖逾時加「直到離開 App」（`timeoutMin: 0`，`timedOut`）
  - `data/pin.ts`：加密區 `lock.pin`（加進 `SECRET_EXACT`）、`setPin`／`verifyPin`（錯誤次數寫回）／`clearPin`
  - `features/AppLock.tsx`：Provider 加模組上鎖狀態（`useModuleLocks`：`hidden`、`unlockWithDevice`、`unlockWithPin`、`reload`）；剛開啟的模組立即上鎖
  - `features/ModuleLock.tsx`：`ModuleGate`（`_layout` Gate 內，依路由蓋上解鎖面板、FLAG_SECURE、底下畫面 `aria-hidden`）、`ModuleLockScreen`（PIN／生物辨識、切換模組、忘記 PIN）、`ModuleUnlockSheet`（助手中途解鎖）、`useModuleVisible`
  - 安全性頁「模組上鎖」：各模組開關、解鎖有效時間（App 鎖開著時共用）、App 內 PIN 設定／變更／移除；關閉、改時間、改 PIN 前先驗證
  - 遮蔽：模組選單摘要、通知中心（待處理與已處理）、倉管首頁（金額待補、記帳、預約採購的行程名稱）、生活資訊今天頁、助手（先要求解鎖、倉管上鎖不送物品名稱給線上模型）、推播（`PushScheduler` 依通知 key 對應模組）、桌面小工具（`widgetData` 的 `lockedModules`、`LockedWidget`）
- 假設（issue 留言）：「今天頁」指倉管首頁（#63 前的今天頁）與模組選單的今日摘要；issue 列的「小工具」目前不是獨立模組（桌面小工具顯示倉管資料，跟著倉管的鎖）；App 沒有跨模組全域搜尋，先提供 `filterByModule`
- 測試：shared `pinLock.test.ts`（6 項）；app `moduleLock.test.ts`（14 項：每模組鎖狀態、逾時與直到離開 App、與 App 鎖共用、摘要／待處理／推播／小工具文字、助手與搜尋過濾）、`pin.test.ts`（加密區只存雜湊、冷卻寫回）、`widgets.test.ts`＋1、`online.test.ts`＋1
- e2e：新增 `e2e/module-lock.web.js`（網頁版用 PIN：設定 PIN → 鎖家計簿 → 選單摘要「已上鎖」、首頁不帶帳目 → 進家計簿被蓋住、PIN 錯誤提示 → 解鎖可記帳 → 背景 1 分鐘仍解鎖、超過 5 分鐘重新上鎖 → 設定與 PIN 不在本機資料、加密區只有雜湊 → 關閉要輸入 PIN）
- 需實機：生物辨識解鎖與自動跳出、PIN 數字鍵盤、FLAG_SECURE（最近使用畫面）、桌面小工具「已上鎖・點開解鎖」、推播通用文字、忘記 PIN 用裝置驗證重設
## 使用聲明、隱私權政策、開放原始碼授權清單、程式授權與首次同意（#90）

> 文件為草稿，建議擁有者請法律專業人士審閱。聯絡 Email、隱私權政策公開網址待擁有者決定。

- 程式授權：根目錄 `LICENSE`（PolyForm Noncommercial License 1.0.0 英文全文；雲端無法連 polyformproject.org，取自 npm `spdx-license-list@6.12.0` 的 SPDX 官方文字，與官方 Markdown 版相同，不改字）、`LICENSE.zh-TW.md`（中文說明，以英文版為準）、`NOTICE`（Required Notice）；四個 `package.json` 的 `license` 設 `PolyForm-Noncommercial-1.0.0`、`private: true` 維持；README 加授權段落
- 相依套件授權盤點（`docs/legal/dependency-licenses.md`）：app 742 個正式相依、shared 4、relay 1；著作權保留型只有 `lightningcss`（MPL-2.0，弱、檔案層級；Expo 網頁建置的 CSS 工具，不打包進 App）；`node-forge`（BSD-3-Clause OR GPL-2.0）可選 BSD；沒有 GPL／AGPL／LGPL
- App 內文件 `app/assets/legal/terms.md`、`privacy.md`（版本＋生效日期），依程式實際行為撰寫；`npm run gen:legal -w app` 產生 `app/src/data/legal/docs.generated.ts` 與公開網址版本 `docs/legal/terms.md`、`privacy.md`
- 開放原始碼授權清單：`app/scripts/licenses-lib.js`／`gen-licenses.js`，app 的 `postinstall` 從 package-lock.json＋node_modules 產生 `app/src/data/legal/licenses.json`（不提交）；偵測著作權保留型授權（SPDX OR／AND）
- `@home/shared` `legal.ts`：`docsNeedingConsent`（主版本更新才重新同意）、`acceptConsent`（沒勾不產生紀錄）；App `data/legal.ts`（同意狀態、`consentRedirect`、授權搜尋、公開資料來源）
- 畫面：`/consent`（使用聲明：重點條列、全文連結、核取方塊、不同意說明、主版本更新時「已更新」）、`/legal/[doc]`（服務條款、隱私權政策、程式授權）、`/legal/licenses`（套件搜尋與全文、公開資料來源）；`features/LegalMarkdown.tsx`（簡易 Markdown）；設定「關於」加四個入口與同意紀錄；Gate 未同意一律導到 `/consent`；`legal` 加進 READY_AREAS
- 測試：shared `legal.test.ts`（6 項）；app `legal.test.ts`（18 項：導向、同意紀錄只在裝置、主版本比對、front matter、產生結果最新、LICENSE 全文、隱私權政策列出第三方、Markdown、授權分類與產生、清單與 lockfile 一致、沒有強著作權保留、搜尋、公開資料來源）
- e2e：新增 `e2e/legal.web.js`（30 項）；`e2e/lib/consent.js` 的 `acceptConsent`，所有走首次設定的腳本（32 個）在「建立新的家／加入家人的家」前先同意
- 驗證：shared 439、app 346、relay 13、feedback 10；tsc、web 建置；e2e legal、onboarding、modules、quick-record、calendar、feedback、storage-secrets、security57、no-leak、due、household-key-rotate、invoice-match、life、life-more、life-timeout、local、m4、m6、personal-key、personal-key-rotate、photo-library、plan-push、records、relay、usedup、vehicle 通過；m0、m1（舊 API 註冊流程）、m2、m3、m5、rotate、drive（需 Google 用戶端 ID 的建置）在 main 上同樣失敗，與本次無關
- 需擁有者：聯絡 Email、隱私權政策公開網址（repo 公開時可用 GitHub Pages 的 `docs/legal/privacy.md`）、著作權人名稱（NOTICE）、準據法管轄法院、付費資料平台解鎖與「贊助不換取功能」的關係、ML Kit／Gemini Nano 是否傳送使用統計
- 需實機：使用聲明頁 Android 返回鍵、長文件捲動與字級放大、外部連結開啟瀏覽器、授權清單 742 筆的捲動效能

## AI 助手內建規則補意圖（#108）

- 規格：issue #108；資料模型見 docs/data-model.md §8「意圖目錄」
- `@home/shared`
  - `ai/intentCatalog.ts`：17 種意圖與欄位、`INTENT_DEFS`（標籤、所屬模組、例句、易混淆反例）、`NAV_TARGETS`、`LIFE_TOPIC_LABEL`、`intentModuleKey`、`helpText`、`QUICK_COMMANDS`／`quickCommandsFor`（#107 共用）
  - `ai/intentRules.ts`：開畫面、聯絡、小工具、生活資訊、親友圈、用餐、繳費、車輛、記一筆（倉管規則之前）、行程（倉管規則之後）
  - `ai/intentText.ts`：從 intent.ts 抽出的文字工具，新增 `futureDate`（明天、週六、下週三、3/5、10 號）、`timeOf`（下午三點半、19:30）
  - `ai/intent.ts`：`parseIntentJson` 解析新欄位與必要欄位（相容舊輸出）、`intentSystemPrompt` 列出全部意圖（線上模型同一份）、`ruleConfident` 新意圖條件；18 題測試集「今天天氣如何」改為 life_query
- App
  - `data/assistant.ts`：新卡片 entry／vehicle／plan／meal／billRemind／billPaid（`CARD_MODULE`）、`respond` 新意圖回覆、`confirmCard(…, ctx)`（成員、個人帳加密）、線上模型加送車名（車輛上鎖不送）
  - `data/mutations.ts` `undoCreates`：確認卡的「復原」
  - `data/lifeAnswer.ts`：生活資訊只讀快取回答（天氣、降雨、油價、發票、停班停課）
  - `features/AssistantCard.tsx`（確認卡欄位與分類、車種、重複切換，#107 面板共用）、`features/TimerNote.tsx`
  - `data/moduleLock.ts` `intentModule` 改用意圖目錄
- poc：`IntentSchema.kt`（新意圖、欄位、必要欄位）、`Prompts.kt`、`TestCases.kt`
- 假設（issue 留言）：用餐確認與繳費提醒目前沒有獨立功能，先寫成家庭計劃行程／待辦；聯絡等 #106；親友圈借用引導到親友圈確認；計時只在畫面開著時倒數；匯率、金價目前沒有資料來源，回答說明
- 測試：shared `intents108.test.ts`（每個意圖例句、反例、欄位、日期時間、schema 相容、模組與快速指令）；app `assistant108.test.ts`（確認卡寫入與復原、個人帳、多台車、行程用餐繳費、不寫入意圖、上鎖模組、生活資訊回答）
- e2e：新增 `e2e/intents.web.js`（只用內建規則：各意圖確認卡、寫入與復原、生活資訊、開畫面、上鎖模組要求解鎖）
- 需實機：Gemini Nano 用新系統指令的準確度與速度、生活資訊快取回答

## 「來人」統一入口：底部中間按鈕＋萬用輸入列（#107）

- 規格：issue #107；設計見 docs/data-model.md §8「來人統一入口」
- App
  - `features/Lairen.tsx`：`LairenProvider`／`useLairen().open({ text, send, voice, photo, shared })`、`LairenHost`（根版面）、`LairenPanel`（萬用輸入列、快速指令、搜尋結果、問來人、最近與釘選、情境標籤、面板內確認卡與提示列、全頁對話）、`LairenTab`（分頁列正中間，點開面板、按住說話）
  - `features/useAssistantChat.ts`：從 assistant.tsx 抽出的對話邏輯（引擎、上鎖、確認寫入與復原、照片、同意），全頁與面板共用；`features/ChatMessageView.tsx` 一則對話的畫面
  - `data/lairen.ts`：`searchAll`、`routeInput`、`contextFromPath`、`itemSuggestions`、`pushRecent`／`togglePin`／`visibleRecent`
  - `app/ask.tsx`：桌面小工具開面板的路由（`/ask?action=photo|type|voice`），加進 READY_AREAS
  - 分頁列：(tabs) 改用 `ModuleTabBar`，「來人」放正中間（取代最後一格的「助手」）；模組選單移除「助手」；物品頁、設備頁頁首「問來人」
  - 入口改開面板：喚醒詞（`WakeListener`）、分享進來（`ShareIn` → `setSharedIn` 通知面板）、掃描「改用收據辨識」、補登採購收據照片、桌面小工具「拍照記帳」「記一筆」
  - 家計簿 `?action=add` 直接開快速記帳（快速指令「記一筆」）；`Toast` 匯出 `ToastView` 給面板內提示列
- 假設（issue 留言）：倉管首頁的「用掉／記帳／加採購」按鈕是模組內的捷徑，先保留；物品清單的搜尋框是清單篩選，先保留；「上拉成全頁」以面板上的「全頁對話」按鈕實作
- 測試：app `lairen.test.ts`（搜尋與個人帳、上鎖與停用過濾、輸入分流、情境建議、最近與釘選、上鎖時最近指令）
- e2e：新增 `e2e/lairen.web.js`（各模組中間按鈕與情境、搜尋物品並開啟、物品頁建議、快速指令記一筆、面板內確認卡寫入與復原、最近指令、上鎖模組不出現、全頁對話接續）；更新 `m5`（從中間按鈕進全頁對話）、`photo-library`（收據照片交給面板）
- 需實機：按住中間按鈕語音輸入、喚醒詞與分享進來開面板、桌面小工具開面板、鍵盤與面板高度、TalkBack 讀出「來人」

## 連結指令：lairen:// 讓捷徑、Tasker、其他 App 呼叫來人（#110）

- 規格：issue #110（含 2026-11-28 留言：`lairen://ask?voice=1`）；安全設計見 docs/security.md §13
- `@home/shared` `deeplink.ts`：`parseLairenLink`（白名單指令與參數、長度、控制字元、拒絕金鑰與同步設定類參數、App Links 形式）、`cleanLinkText`、`linkScreenHref`、`linkLogLabel`、`LINK_EXAMPLES`
- App
  - `+native-intent.tsx`：連結指令轉成 `/ask?link=…`（桌面小工具 `/ask?action=…` 與一般畫面照舊）
  - `app/ask.tsx`：解析、記日誌（只記類型）、開「來人」面板（`open({ external })`）
  - `features/Lairen.tsx`：外部指令橫幅「來自其他 App 的指令」／「已拒絕」；ask、record 送出後的確認卡標示來源；add-shopping 產生「加入採購」確認卡；search 帶入搜尋；open、life 開畫面；外部指令不記進最近
  - `data/assistant.ts`：`shopping` 確認卡（`shoppingCard`、確認時擋已在清單的物品）；`ChatMessage.external`
  - `app/link-commands.tsx`（設定 → 進階 → 連結指令，可複製；加進 READY_AREAS）
  - 長按圖示捷徑（`app.json` withAppShortcuts）：記一筆、加入採購、問來人、拍照記帳
- 假設（issue 留言）：Android「動態捷徑」以靜態 App Shortcuts 實作（長按圖示看到的一樣，不需新增原生套件）；捷徑用 App 內路由，不算外部指令；`record`、`add-shopping` 不帶文字時開快速記帳／採購清單的新增
- 測試：shared `deeplink.test.ts`（各指令、App Links、控制字元、拒絕情境、日誌、範例）；app `deeplink.test.ts`（系統連結轉址、加入採購確認卡、捷徑設定）
- e2e：新增 `e2e/deeplink.web.js`（網頁版以 `/ask?link=` 模擬：各指令開對的畫面與確認卡、確認後才寫入、惡意參數被拒、上鎖模組要求解鎖、說明頁）
- 需實機：`adb shell am start -d "lairen://…"` 各指令、長按圖示捷徑、`lairen://ask?voice=1` 直接聆聽

## 來人啊的互動幽默：桌面名稱、招呼、管家語氣（#113）

- 規格：issue #113；語氣規範見 design/brand.md「管家口吻」
- `@home/shared` `ai/persona.ts`（純資料＋選句函式）：`GREETINGS`（不分時段＋早上、用餐、深夜）、`greeting`（輪替不重複、連續開啟「在。」、自訂口頭禪、稱呼）、`BUTLER_LINES`／`PLAIN_LINES`、`butlerLine`（嚴肅情境回傳 null）、`isSerious`、`percentText`、`withAddress`、`normalizePersona`
- App
  - `app.json` `expo.name` 改「來人啊」（`web.name` 保持「來人 AI」，網頁版標題不變）
  - `data/persona.ts`：設定存 `persona.<成員>`（本機、不同步）、`decorateReply`（確認卡、外部指令、低庫存、查庫存、聽不懂、開畫面加開頭句；上鎖與同意不加）、`budgetNotice`（共用帳分類預算 ≥ 八成）、`cardSummary`
  - `features/useAssistantChat.ts`：所有引擎的回覆套同一個開頭句、記住上一句避免重複；記帳確認後預算提醒
  - `features/Lairen.tsx`：開面板顯示招呼；語音叫出來（喚醒詞、按住中間按鈕、`ask?voice=1`）先念再聽（`data/speech.ts`，`expo-speech`，4 秒逾時直接聆聽）
  - `features/PersonaSettings.tsx`：助手設定「管家語氣」開關、稱呼、暱稱、家用口頭禪
  - 新增原生套件 `expo-speech`（security.md §8.10），更新開放原始碼授權清單
- 假設（issue 留言）：招呼在每次開「來人」面板時顯示，語音只在用語音叫出來時念；「Hey Google，打開來人啊」只會開 App（Gemini 不能直接開面板）；喚醒詞仍是「來人啊」
- 測試：shared `persona.test.ts`（不連續重複、時段、連續開啟、稱呼與口頭禪、嚴肅情境、關閉後一般語氣、不用 emoji）；app `persona.test.ts`（回覆開頭句、外部指令、低庫存、聽不懂、上鎖與同意不加、預算提醒、啟動器名稱）
- e2e：新增 `e2e/persona.web.js`（招呼、連續開啟「在。」、確認卡開頭句、Toast 格式、換稱呼、關閉後一般語氣）
- 需實機：「Hey Google，打開來人啊」、語音招呼播放與念完聆聽、台灣中文語音

## 新功能整合補強（#112）

- 規格：issue #112（#86～#99 新功能加入後既有功能的配合調整）；Project 文件與 Dependabot 兩項由統籌處理
- 親友圈敏感畫面：`circles/index.tsx` 回覆碼、`circles/[id].tsx` 邀請碼與「還沒收下的回覆碼」改用 `useSensitiveScreen`／`SensitiveGate`（FLAG_SECURE；App 鎖「只在敏感畫面」時先解鎖）
- 模組上鎖：`modules.ts` `AREA_MODULE` 加 `circles: 'inventory'`（倉管上鎖時進親友圈要驗證、倉管停用時導回）；借用通知類別 Loan 歸倉管（通知中心、推播遮蔽）；倉管首頁的借用區塊在倉管畫面內
- 法律文件：隱私權政策 1.2.0（加密區新增項目、加密備份內容、3.3 線上 AI「一律不送」、3.6 親友圈、3.7 家人共用金鑰、3.8 模組上鎖與 App 內 PIN、刪除方式）、服務條款 1.2.0（第 6 條家人共用金鑰、第 9 條與 11.7.3 親友圈借用／贈送屬使用者之間的約定、開發者不是當事人、11.7.4 分享金鑰的費用）；使用聲明重點條列加兩點
  - 重新同意：#90 規則是「主版本更新才重新同意」，但本次指定版本 1.2.0 且要讓新增資料分享對象觸發重新同意 → 新增 front matter `reconsent: x.y.z`（同意的版本比它舊就要重新同意），`@home/shared` `legal.ts` `versionParts`／`compareVersion`、`docsNeedingConsent` 支援；`legal-lib.js` 驗證格式且不能比 version 新；兩份都 `reconsent: 1.2.0`（假設已在 issue 留言）
- 加密備份 v2：`@home/shared` `backup.ts` 內容版本 2（`included`、`extras`；前綴與信封不變）、`restoreGaps`、比這版新的內容提示更新 App；App `householdBackup.ts` `buildBackup(…, { parts, extras })`、`collectBackupExtras`、`applyBackupExtras`（不覆蓋已有自備金鑰、親友圈依 id 合併、一次性提示 `backup.restoreNotice`）；安全性頁匯出時兩個開關（自備金鑰、親友圈，預設開）與說明；備份碼超過 2,000 字不顯示 QR；`features/RestoreNotice.tsx`（還原後一次性 ConfirmDialog「已從備份還原」）；ConfirmDialog「知道了」加 `dialog-ok`
- §8 線上 AI 送出範圍：docs/data-model.md §8 明定親友圈資料、家人分享的金鑰（及其他金鑰）、目前位置一律不送；`@home/shared` `ai/onlineScope.ts`（`scrubOnlineRequest`、`secretStrings`）、App `data/onlineScope.ts`（`forbiddenFrom`、`collectOnlineForbidden`、`guardOnlineCall`），助手的線上模型呼叫（理解、分析、收據、照片）一律經過
- 借用提醒：`@home/shared` `notifications.ts` 新類別 Loan「親友借用」（全家、推播、提前 1 天）、`loanCandidates`（借出到期、借入到期、別家申請）、`lentLabel`；App `circles.ts` `loanSources`、`notifications.ts` `candidates`／`myNotifications` 接 loans、`useNotifications`／`PushScheduler` 帶入這台的圈資料、`notifyActions` `openCircle`；倉管首頁「親友借用」區塊；物品／設備頁上方 `LentBanner`「借給 王家・12/5 到期」（逾期警示色）；通知設定提前天數提示
- 測試：shared `loanNotify.test.ts`（6）、`onlineScope.test.ts`（5）、`backup.test.ts`＋5（v2、v1 還原、未勾不還原、新版提示）、`legal.test.ts`＋5（reconsent）；app `integration112.test.ts`（13：親友圈歸倉管、通知與推播遮蔽、敏感畫面原始碼檢查、借出／借入／申請提醒、封鎖與回覆後消失、備份 v2 建立與還原、v1 還原提示、不覆蓋已有金鑰、§8 過濾）、`legal.test.ts`＋1（1.2.0 重新同意與條文）
- e2e：`circle.web.js` 加今天頁借用申請、物品頁「借給 李家・到期日」、雙方通知中心到期提醒；`module-lock.web.js` 加「倉管上鎖時親友圈要 PIN」；`storage-secrets.web.js` 加還原提示、自備金鑰一併還原、提示只顯示一次；`circle`、`key-share`、`module-lock` 原本缺 #90 的使用聲明步驟（main 上同樣失敗），補上 `acceptConsent`
- 驗證：shared 498、app 401、relay 19；`tsc --noEmit`、web 建置；e2e circle、key-share、module-lock、storage-secrets、legal、no-leak、due、personal-key、onboarding、modules、quick-record、security57、relay 通過
- 需實機：親友圈邀請碼／回覆碼 FLAG_SECURE（截圖與最近使用畫面）、App 鎖「只在敏感畫面」的生物辨識解鎖、倉管上鎖時從家庭與設定進親友圈、借用到期推播（明天到期、逾期）與點開到親友圈、備份 v2 的 QR 掃描（含親友圈時長度可能超過 QR 容量改用文字）、新手機還原後自備金鑰（Android SecureStore）與親友圈繼續發布、舊手機同時開親友圈的情形

## 生活資訊用圖示取代部分文字（#102）

- 規格：issue #102；擁有者已看過的預覽方向（天氣卡「大圖示＋溫度」、指標列「圖示＋數值＋小字標籤」、其他卡片「彩色淡底圖示方塊＋粗體數值＋小字來源」）
- `@home/shared` `life/levels.ts`：`weatherKind`（WMO 代碼 → 圖示種類）、`uvLevel`（低／中／高／過量／危險）、`aqiTone`、`beaufort`／`windLevel`、`trendOf`、`lifeA11y`（螢幕閱讀器完整文字）；`weather.ts` 預報多抓 `uv_index`、`uv_index_max`、`wind_speed_10m`（舊快取沒有時不顯示）
- tokens：新增 `caution-tint`、`caution-strong`（caution 只能當圖形色，文字與圖示改用 strong）
- App：`components/Icon.tsx` 加天氣與指標圖示（lucide 線條）；`features/icons.ts` `WEATHER_ICON`、`TREND_ICON`、`LIFE_STAT_ICON`、`toneColors`；`features/LifeTiles.tsx`（`HeroStat`、`LevelPill`、`IconBox`、`TileHeader`）；今天頁天氣卡、逐 3 小時、未來一週、油價、車班、停班課、發票、回收卡片；油價頁漲跌箭頭
- 假設（issue 留言）：紫外線顯示「今天最高」（晚上目前這小時是 0）；匯率、國道卡片目前沒有，先不做，元件可沿用；節氣目前沒有資料來源
- 測試：shared `lifeLevels.test.ts`（7）；app `lifeIcons.test.tsx`（6：圖示對應、四種狀態色淡底對比 ≥ 4.5、天氣卡對比、HeroStat 標籤、等級文字、TileHeader）
- e2e：新增 `e2e/life-icons.web.js`（無障礙標籤、每個 svg 有標籤或隱藏、油價標籤、停班課圖示、淺色／深色截圖比對、可選基準比對）
- 需實機：TalkBack 唸法、小螢幕四格指標、深色模式圖示清晰度

## 家庭通訊錄（#106）

- 規格：issue #106；擁有者決定：不使用 RCS，簡訊只用一般 `sms:`；匯入預設「挑一位」
- `@home/shared` `contacts.ts`：`normalizePhone`（台灣手機、市話含區碼與分機、+／00／002／886 國際碼、短碼）、`telUrl`／`smsUrl`／`lineUrl`／`whatsappUrl`／`telegramUrl`／`messengerUrl`／`mailtoUrl`、`contactActions`、`actionFor`、`cleanContact`／`validateContact`、`contactSearchText`、`matchContactName`、`toVCard`／`parseVCard`
- 安全：`scrubOnlineRequest` 新增 `contacts`（名稱從附加內容移除）、`contactInfo`（電話、帳號、Email 兩邊都遮）；`redact` 補 tel:／sms: 連結、通訊軟體連結、沒有分隔的市話、+886 市話、886 開頭（feedback Apps Script 同步）
- App：`data/contacts.ts`（`contactViews`：成員卡、一般、私人；`filterContacts`、`emergencyContacts`、`linkedContacts`、`searchContacts`、`contactForbidden`）；mutations `saveContact`／`deleteContact`／`restoreContact`／`saveMemberContact`；畫面 `app/contacts/index.tsx`（分類篩選、展開動作列、SwipeRow、BottomSheet、貼上 vCard、分享 vCard）；`features/contacts/ContactActions.tsx`、`LinkedContacts.tsx`（設備頁、車輛頁、行程編輯面板、今天頁緊急撥號）；家庭與設定「通訊錄」按鈕；READY_AREAS 加 `contacts`
- 整合：統一入口 `searchAll` 搜聯絡人；`lairen://open/contacts` 開啟通訊錄；助手 `contact_action` 比對聯絡人回覆動作列；通訊錄獨立上鎖（LockKey `contacts`）；線上模型送出前過濾含聯絡人（`collectOnlineForbidden` 帶入本人的私人聯絡人）
- 隱私權政策 1.2.1：3.3 一律不送加通訊錄、新增 3.10 通訊錄資料、3.8 上鎖範圍加通訊錄（小版號，不重新同意）
- 假設（issue 留言）：Expo 系統聯絡人挑選器需要 READ_CONTACTS，改為手動輸入＋貼上 vCard；私人聯絡人與個人帳一樣以密文在本人裝置間同步；通訊錄獨立上鎖
- 測試：shared `contacts.test.ts`（17）；app `contacts.test.ts`（10）、`legal.test.ts`＋1、`moduleLock.test.ts`、`assistant108.test.ts` 更新
- e2e：新增 `e2e/contacts.web.js`（需中繼）；`intents.web.js` 聯絡改為通訊錄找不到時引導新增；`module-lock.web.js` 原本重複宣告 `acceptConsent`（main 上同樣無法執行），刪掉重複那行
- 需實機：tel:／sms: 開撥號與簡訊 App、各通訊軟體已安裝／未安裝、聯絡人 App 分享 vCard 文字、TalkBack

## 主動提醒（#109）

- 規格：issue #109；擁有者決定：防詐（#103）來源不做
- `@home/shared` `suggest.ts`：`buildSuggestions`（通知 NotifyCandidate＋LifeTip＋SuggestFact → 建議，同來源去重、急迫度排序）、`visibleSuggestions`、`maskSuggestions`、`snoozeUntil`／`snoozeChoices`、`markHandled`、`muteKind`、`pruneSuggestMemory`、`planSuggestionPushes`（每類開關、每日上限、勿擾、只推負責人、不和通知重複）、`normalizeSuggestPrefs`；`NotifyCandidate` 新增選填 `due`
- App
  - `data/notifications.ts`：各類通知帶 `due`；車輛通知 ref 帶項目（新增保養行程用）；庫存不足還沒在採購清單時動作改「加入採購清單」（原本文字寫「已加入採購清單」但其實沒有）
  - `data/suggest.ts`（快照、保固、生活資訊只讀快取：提醒、停班課、發票中獎；設定與紀錄只存裝置）、`data/suggestActions.ts`（沿用 `runNotifyAction`，另加丟棄、車輛待辦）
  - `features/SuggestCards.tsx`（`useSuggestions`、建議卡、「稍後」面板、上鎖列）：今天頁頂端、「來人」面板空白時
  - `features/SuggestSettings.tsx`：通知設定「主動建議」卡片
  - `PushScheduler`：建議推播（預設關），上鎖模組以 `maskPush` 遮蔽
- 沒做的來源（PR 說明）：繳費（#81 未實作）、生日與用餐確認（#80 未實作）；桌面小工具不顯示建議
- 測試：shared `suggest.test.ts`（15：各來源規則、排序、去重、已處理與復原、稍後提醒、不要再提醒、上鎖遮蔽、推播上限／勿擾／負責人／不重複）；app `suggest.test.ts`（6：低庫存加入採購與復原、丟棄與復原、負責人、保固、模組停用、上鎖推播遮蔽）；`notifications.test.ts` 配合庫存動作調整
- e2e：新增 `e2e/suggest.web.js`（低庫存 → 今天頁建議 → 加入採購 → 復原；來人面板；稍後；關閉某類後重新整理仍不出現、設定恢復）；跑過 lairen、persona、quick-record、usedup、module-lock
- 需實機：建議推播（每日上限、勿擾延後、稍後提醒到時間推播、上鎖模組通用文字）、今天頁與面板在小螢幕的版面、TalkBack 唸建議卡

## 家庭計劃：用餐確認（#80 ①）

- 規格：issue #80 第 1 段；堆疊在 #127（主動提醒）之上，後續 ② 出席調查、③ 紀念日、④ 手機月曆
- `@home/shared` `meals.ts`：`mealSummary`（回覆＞習慣＞未回覆）、`cookLine`、`mealReplyState`（截止前／截止後當天／已過）、`currentMeal`、`mealReminders`（截止前 30 分鐘、只給未回覆本人）、`mealChangeNotices`（截止後改變通知掌廚、不通知本人）、`normalizeMealSettings`、驗證
- `suggest.ts`：`SuggestSnapshot.mealAsks`、動作 `mealEat`／`mealSkip`；用餐提醒通知轉建議卡時同一來源
- App：`data/meals.ts`；mutations `replyMeal`／`saveMealSettings`／`saveMealHabit`（皆回傳 undo）；通知中心加用餐提醒與掌廚通知（`meal:` 只給本人／掌廚）；推播 `meal` 類別「吃」「不吃」按鈕（`notifyPush.native.ts`、`PushScheduler` 寫入回覆）；家庭計劃「吃飯」分頁 `app/plans/meals.tsx`；今天頁 `features/MealTodayCard.tsx`；`features/MealReply.tsx`（晚到時間面板、回覆按鈕）；建議卡一鍵回覆
- 晚餐轉盤（#65）尚未實作：份量連動略過，先留 `portionsFor`
- 測試：shared `meals.test.ts`（8）；app `meals.test.ts`（5：兩人回覆＋習慣、截止後通知掌廚、提醒只給本人、建議卡一鍵回覆與復原、設定復原）
- e2e：新增 `e2e/meal.web.js`（需中繼；兩位成員回覆 → 掌廚份量、今天頁卡片、復原、習慣）與共用 `e2e/lib/family.js`；跑過 suggest
- 需實機：推播內直接回答「吃／不吃」（Android 通知按鈕）、截止前提醒準時、截止後改變通知掌廚者推播

## 家庭計劃：出席意願調查（#80 ②）

- 規格：issue #80 第 2 段；堆疊在 ① 用餐確認之上
- `@home/shared` `polls.ts`：`validatePoll`、`validateVote`（截止後不能改、單選、待定、帶人）、`pollState`、`tallyPoll`（複選、帶人數、已移除成員不算）、`adoptedEvent`（採用 → 行程欄位，參加者）、`canNudge`（每天一次）、`pollNotices`（未回覆、提醒、採用通知）、`optionLabel`；`SourceRef.kind` 加 `poll`（③ 用的 `anniversary` 一起加）
- App：`data/polls.ts`；mutations `createPoll`／`votePoll`／`extendPoll`／`closePoll`／`adoptPoll`（行程＋調查同一 operationId）／`nudgePoll`／`deletePoll`／`restorePoll`；通知中心 `poll:` 只給 owners；畫面 `app/polls/index.tsx`、`app/polls/[id].tsx`；月曆頁首捷徑 `features/PlanShortcuts.tsx`；行程來源連結可點回調查；路由 `polls` 歸家庭計劃（READY_AREAS、AREA_MODULE）；Icon 加 poll、anniversary、calendarSync、gift
- 測試：shared `polls.test.ts`（5）；app `polls.test.ts`（4：投票→採用→行程與復原、截止／延長／結束、提醒未回覆、驗證）
- e2e：新增 `e2e/poll.web.js`（需中繼；發起 → B 收到通知並投票 → A 複選帶人 → 統計 → 採用 → 行程 → B 收到採用通知）
- 需實機：調查通知與採用通知推播

## 家庭計劃：紀念日（#80 ③）

- 規格：issue #80 第 3 段；堆疊在 ② 出席調查之上
- 農曆：雲端環境無法安裝新套件，改為零相依的查表換算 `@home/shared` `lunar.ts`＋`lunarData.ts`（1901–2099，2 KB），由 `scripts/gen-lunar-table.js` 以 Node 內建 ICU 產生；`lunar.test.ts` 逐日抽樣與 ICU 比對（24,000+ 天）。#64 可直接共用（`solarToLunar`、`lunarToSolar`、`leapMonthOf`、`lunarLabel`）
- `@home/shared` `anniversary.ts`：`validateAnniversary`、`occurrenceIn`（2/29 平年取 2/28；農曆閏月規則）、`nextAnniversary`、`nthLabel`、`sortAnniversaries`、`anniversariesInRange`、`anniversaryReminders`；`suggest.ts` 紀念日提醒與建議同一來源
- App：`data/anniversaries.ts`；mutations `saveAnniversary`／`deleteAnniversary`／`restoreAnniversary`／`anniversaryShopping`／`anniversaryEntry`；畫面 `app/anniversaries/index.tsx`（加採購、記帳確認面板）；家庭計劃月曆格子與清單標示（`AnnivRow`）；通知中心與預排推播；建議卡 `anniversaryFacts`；路由 `anniversaries` 歸家庭計劃
- 測試：shared `lunar.test.ts`（3）、`anniversary.test.ts`（5：國曆、2/29、農曆閏月、排序與區間、提醒）；app `anniversaries.test.ts`（4）
- e2e：新增 `e2e/anniversary.web.js`（新增農曆生日 → 清單還有 5 天、80 歲 → 月曆清單標示 → 左滑加採購 → 記帳帶入預算）
- 需實機：提醒推播時間、農曆生日跨年

## 家庭計劃：同步到手機月曆（#80 ④）

- 規格：issue #80 第 4 段；堆疊在 ③ 紀念日之上
- 新套件：`expo-calendar` ~58.0.8（Expo 官方）；app.json plugin 加月曆權限說明；`READ_CALENDAR`／`WRITE_CALENDAR` 只在開啟時請求；security.md 8.10 補上；`docs/legal/dependency-licenses.md` 重新產生
- `@home/shared` `calendarSync.ts`：`toRRule`、`simpleRecurrence`、`calendarItems`（行程我的＋全家、紀念日下兩次、預約採購、自己的車輛預約；複雜重複展開）、`diffCalendar`、`toIcs`／`icsItems`、`normalizeCalSync`
- App：`data/deviceCalendar.ts`（網頁版：不支援）／`deviceCalendar.native.ts`（`expo-calendar/legacy`：權限、可寫入月曆、建立／更新／刪除事件、讀取行程）；`data/calendarSync.ts`（設定與對照表只存裝置、`runCalendarSync`、`stopCalendarSync`、`exportIcsText`）；`features/CalendarSyncer.tsx`（根畫面，資料變動 3 秒後同步）；畫面 `app/calendar-sync.tsx`；`features/useExternalEvents.ts`＋家庭計劃月曆只讀列；路由 `calendar-sync` 歸家庭計劃
- 測試：shared `calendarSync.test.ts`（7：RRULE、簡單重複、項目、對照新增／修改／刪除、設定、.ics）；app `calendarSync.test.ts`（3：模擬手機月曆的新增／修改／重建／刪除、關閉時刪除或保留、.ics）、`permissions.test.ts`＋1
- e2e：新增 `e2e/calendar-sync.web.js`（網頁版說明＋匯出 .ics，檢查 VCALENDAR、紀念日日期與第幾年）
- 需實機：月曆權限、寫入 Google 月曆後雲端出現、修改與刪除同步、關閉時刪除、顯示手機月曆行程

- 隱私權政策 1.2.2（2026-12-02）：新增 3.11「同步到手機月曆」（寫入內容、由月曆帳號服務處理、來人 AI 不經手、可關閉並刪除）、權限表加月曆、更正「不讀寫裝置行事曆」舊敘述；小版號不重新同意

## 固定支出與繳費提醒（#81）

- 規格：issue #81；堆疊在 #109（PR #127）之上，把「繳費」接成主動提醒的來源
- `@home/shared` `bills.ts`：期別與截止日（每月、每兩個月單／雙月、每季、每半年、每年、指定月份、截止月偏移）、`shiftDue`（辦公日曆順延，沒資料標示）、`openDues`、`monthBills`／`monthBillSummary`、`estimateAmount`、`remindStage`／`remindDates`、`validateBill`、`TAX_SCHEDULE`（稅費、營業稅、國民年金、健保自付，附出處與查詢日期）、`licenseTaxFor`／`fuelFeeFor`、`BILL_TEMPLATES`；通知類別 `Bill`、建議類別 `bill`（動作 `payBill`）；家計簿分類加居住、電信網路、保險、稅費、教育
- App：`data/bills.ts`（帳單與繳費紀錄、個人帳解密、通知與推播預排、車輛稅費去重）、`data/billCalendar.ts`（辦公日曆快取）；mutations `saveBill`／`pauseBill`／`deleteBill`／`restoreBill`／`payBill`／`skipBillPeriod`／`undoBillPayment`；車輛加排氣量與用途；`features/BillSheets.tsx`（新增／編輯、已繳面板、`useBills`）；`app/ledger/bills.tsx`（固定支出分頁）；家計簿總覽卡、今天頁「待繳費用」；通知、推播、建議卡帶入個人帳解密（`openPrivate`）
- 測試：shared `bills.test.ts`（21）；app `bills.test.ts`（8：已繳記帳與復原、上期估算、建議卡一鍵已繳、略過、個人帳隔離、牌照稅連車輛與去重、驗證與推播階段、暫停與刪除）
- e2e：新增 `e2e/bills.web.js`（範本加入電費與地價稅 → 今天頁 → 已繳 → 家計簿 → 復原）；dev 伺服器有既有的錯誤浮層（consent 頁 svg 警告），e2e 改用 `npx expo export --platform web` 的 dist 跑
- 假設（issue 留言）：稅費日期與金額表依已知官方規定整理（燃料費機車、營業用、小規模營業稅日期需確認）；國民年金依「次次月底」；EV 牌照稅免徵至 2030 年底
- 需實機：推播時間（前 7 天、前 1 天、逾期）、逾期顯示、TalkBack
- 2026-12-02 依擁有者同意的查證結果修正：公路養管費自用小客車費額（4,200cc 以下）、更名「公路養管費（原汽車燃料使用費）」、營業用車牌照稅分 4 月／10 月兩期（範本與車輛提醒）、健保自付截止日依繳款單為準、出處與查證日期；補級距邊界與兩期測試

## 首頁改為跨模組「今天」（#63 第 1 部分）

- 規格：issue #63 第 1 段；第 2 段（底部分頁統一）另開堆疊 PR
- `@home/shared` `today.ts`：`buildTodayPending`（同來源留最急一筆 → 去掉已顯示成建議卡的來源 → 效期待補合併 → 依急迫排序）、`pendingBucket`／`sortTodayPending`、`mergeExpiryMissing`、`maskTodayPending`（上鎖只算筆數）、`pendingPage`（最多 5 筆＋全部）、`quickActions`（補位順序：用掉、記帳、加採購、掃描、入庫、加待辦、記保養）、`ledgerCard`（共用＋自己的個人帳，排除他人個人帳；預算只算共用帳）
- App：`data/todayPage.ts`（`collectTodayPending` 從倉管、家計簿、家庭計劃、親友借用、繳費、停班停課整理；來源 id 與主動提醒同格式；`ledgerCardOf`／`plansCardOf`／`vehicleCardOf`）；`features/TodaySummaryCards.tsx`（生活資訊只讀快取）；`app/(tabs)/home.tsx` 改寫為今天頁；`SuggestCardsView`（今天頁與待處理共用同一份建議，用餐卡顯示時略過用餐詢問建議）；`ModuleHeader` 加 `subtitle`（日期）；底部分頁「首頁」改名「今天」
- 測試：shared `today.test.ts`（11：急迫等級、跨模組排序、同來源與建議卡去重、效期待補合併、最多 5 筆、上鎖遮蔽、快速動作補位 3 種、家計簿卡不含他人個人帳）；app `todayPage.test.ts`（5：跨模組收集與排序、模組未開與建議卡去重、上鎖家計簿只算筆數、摘要卡個人帳、家庭計劃卡）
- e2e：新增 `e2e/today.web.js`（標題日期、快速動作、效期待補合併、摘要卡、點卡片進模組、停用家計簿補位）；`quick-record`、`bills` 改為接受項目出現在建議卡或待處理（兩處都一步）；`suggest`、`usedup`、`meal` 通過；`m1`（`register-name` 已不存在）、`m2`（採購頁）在 main 上已失效，與本次無關
- 需實機：今天頁捲動與卡片點擊手感

## 底部分頁統一（#63 第 2 部分）

- 規格：issue #63 第 2 段；堆疊在第 1 部分（今天頁）之上
- 路由：`ledger`、`plans`、`vehicle`、`life` 移進 `app/(tabs)/`（網址不變）；`life/(tabs)` 拆掉；各模組 `_layout` 改為 Stack（保留模組主色、車輛選擇）
- `@home/shared` `bottomTabs`：今天／物品／採購／家計簿，未開啟由家庭計劃 → 車輛 → 生活資訊補位；`ModuleTabBar` 只畫 slots，正中間「來人」；Tabs `backBehavior="history"`
- 子頁：`data/modules.ts` `MODULE_SECTIONS`／`sectionsFor`，`ModuleHeader` 在模組子頁下方顯示分段切換（testID `tab-<子頁>`，沿用舊 e2e 名稱；只在聚焦的畫面顯示）
- 物品頁：頂部「全部／依位置／快用完」；`app/(tabs)/locations.tsx` 改為 `features/LocationTree.tsx`（依位置檢視，物品列在位置底下）；`app/locations.tsx` 導到 `/items?view=locations`
- 區域：`areaOf(segments)` 略過路由群組；`AREA_MODULE` 改列 items、shopping、locations；今天（home）是全家共用，倉管停用或上鎖時照常（倉管項目遮蔽）；`startRoute` 一律今天（移除 `ui.lastModule`／`useRememberModule`）；倉管模組入口改 `/items`；「來人」在今天頁不帶模組情境
- 測試：shared `today.test.ts`＋3（底部分頁補位）；app `modules.test.ts`（起始路由、倉管停用的區域、`areaOf`、`sectionsFor`）、`moduleLock.test.ts`、`lairen.test.ts` 更新
- e2e：新增 `e2e/nav.web.js`（底部 5 格、分頁切換、家計簿分段、依位置與位置管理、快用完、`/locations` 導向、停用家計簿補位、29＋4 個深層連結）；`modules`、`lairen`、`module-lock`、`circle` 依新導覽更新；`life`、`life-more`、`vehicle`、`deeplink`、`onboarding`、`plan-push`、`quick-record`、`contacts`、`calendar`、`anniversary`、`poll`、`usedup`、`suggest`、`bills`、`today`、`meal`、`records`、`m4`、`m5`、`relay`、`invoice-match`、`intents`、`gps-weather`、`due` 通過；`m1`、`m2`、`m3`、`m6` 在 main 上已失效（m6 以 main 建置驗證同樣失敗）
- 需實機：分頁切換手感、Android 返回鍵、桌面小工具與推播點開

## 安全等級「最高」與 v3 封裝（#59 第 1 部分）

- 規格：issue #59（含擁有者留言）；已有：基本／標準（#56、#61）、加強與 App 鎖（#57）；本 PR 做「最高」，relay 簽章、硬體證明家庭規則、信任的自架環境另開堆疊 PR
- `@home/shared` `sync/identity.ts`：P-256 身分（`signIdentity`／`verifyIdentity`／`identityMap`、軟體金鑰 `softwareSigner`、`derToCompact`、`verifyP256` 接受 high-S、`precomputeP256`）；`householdKey.ts` v3、`personalKey.ts` `alg:'p256'`（兩種並存，既有密文不改）；`planHouseholdKeyRotation` 加 `agree`／`exclude`
- 原生模組 `app/modules/expo-device-identity`（Kotlin）：support／generate（兩把金鑰、challenge、憑證鏈、StrongBox 退 TEE、拒絕軟體金鑰庫）／sign／ecdh／has／remove
- App：`data/identity.ts`（可注入的晶片介面）；`secrets.ts` 最高等級切換、`LEVEL_RANK`／`isDowngrade`、每級「不可復原的情況」；session 發布／刪除身分、v3 收件與換金鑰；安全性頁開放「最高」、往下切先驗證 App 鎖、身分金鑰失效提示
- 測試：shared `identity.test.ts`（9：身分自簽與綁定、high-S、v2／v3 並存、沒有晶片解不開、竄改、exclude、個人帳 p256 轉交與輪換）；app `security59.test.ts`（9：晶片替身產生／失效／失敗、切換最高↔加強↔標準、不能選的情況、降級驗證）
- 需實機：StrongBox／TEE 手機、Android 11 以下與無硬體金鑰庫手機、v3 封裝在兩台手機間收發、更換指紋後的復原

## 同步中繼的裝置簽章請求（#59 第 2 部分）

- 堆疊在第 1 部分（最高等級）之上
- `@home/shared` `sync/relaySign.ts`（簽章字串、`signRelayRequest`、`verifyRelayRequest`）；`relayTransport` 加 `sign`（所有請求、換權杖、輪換查詢、WebSocket 網址），新增 `relayDevices`／`registerRelayDevice`／`approveRelayDevice`／`removeRelayDevice`／`setRelaySignedOnly`
- relay：裝置公鑰登記（自簽或已登記裝置背書）、待核准、`/policy` 只接受簽章（要簽章才能改）、時間差 5 分鐘、nonce 防重放、WebSocket 查詢字串簽章、CORS 標頭
- App：`data/relayAuth.ts`（自動登記、舊版中繼不簽）、同步／換權杖／WebSocket 帶簽章、加入時待核准提示、移除裝置刪中繼公鑰、升降「最高」時舊金鑰背書新金鑰；安全性頁「同步簽章」（狀態、只接受簽章＋ConfirmDialog、核准新裝置）
- 測試：relay `sign.test.ts`（9：格式一致、自行登記、竄改 body／路徑、時間差、重放、只接受簽章、待核准與核准、WebSocket、移除與關閉）；app `relaySign59.test.ts`（6）
- e2e：新增 `e2e/relay-sign.web.js`（自動登記、開啟只接受簽章、只有權杖被拒、待核准→核准→加入）；`relay.web.js` 通過（兩台網頁版自動登記並簽章同步）
- 需實機：安全晶片簽章的同步速度（每個請求一次 ECDSA）、手機時間不準時的提示

## 硬體證明家庭規則與信任的自架環境（#59 第 3 部分）

- 堆疊在第 2 部分（relay 簽章）之上
- `@home/shared` `sync/attestation.ts`：DER／X.509 解析、ECDSA（P-256／384／521）與 RSA PKCS#1 驗章、KeyDescription、`verifyAttestationChain`／`verifyIdentityAttestation`、Google 根公鑰釘選、`revokedSerials`；`sync/householdSecurity.ts`：規則正規化、`selfHostEligible`、`basicLevelAllowed`、`deviceTrust`、`attestationExclusions`、`effectiveProtections`、延長邀請碼；`countdownText` 一小時以上顯示小時
- App：`data/householdRules.ts`（規則、變更者、標記為自架、撤銷清單快取）；mutations `setHouseholdRule`；session 換金鑰與個人帳轉交排除未驗證裝置、網址改公網時自動關閉信任的自架環境與「基本」回標準、延長邀請碼；`levelProblem` 基本限私有網段；安全性頁「家庭規則」「目前實際生效的保護」、邀請面板有效期限、信任時不再提示 http
- 隱私權政策 1.2.3（小版號）：3.12 裝置身分金鑰與硬體證明、同步簽章公鑰、家庭規則、Google 撤銷清單
- 測試：shared `attestation.test.ts`（6：TEE／StrongBox 通過、軟體／challenge／匯入／公鑰不符拒絕、竄改與過期與預設根、真的 Google 根自簽、身分兩條鏈、撤銷清單）、`householdSecurity.test.ts`（8）；app `householdRules59.test.ts`（5）
- e2e：新增 `e2e/security59.web.js`（網頁版只能標準、規則與 ConfirmDialog、信任的自架環境、保護清單、24 小時邀請碼）；`security57`、`relay-sign`、`relay`、`household-key-rotate` 通過
- 需實機：真實 StrongBox／TEE 憑證鏈、撤銷清單下載、NAS 主機名稱標記為自架

## 線上打包 Android APK（GitHub Actions）

- 新增 `.github/workflows/android-apk.yml`：`workflow_dispatch`（release／debug）或推 `v*` tag；Node 22、Java 17、setup-android、npm／Gradle 快取；`npm ci` → 建置 @home/shared → `expo prebuild -p android --clean --no-install` → `assembleRelease`／`assembleDebug`；tag 附到 GitHub Release，其餘上傳 artifact（14 天）
- 新增 `app/plugins/withReleaseSigning.js`（已在 app.json 註冊）：prebuild 後在 app/build.gradle 附加 release 簽署，讀 `ANDROID_KEYSTORE_PATH／PASSWORD、ANDROID_KEY_ALIAS／PASSWORD`；沒設環境變數維持原行為，部分缺少或 CI 要求簽署卻缺金鑰則建置失敗，不退回 debug 金鑰
- 測試：app `releaseSigning.test.ts`（4）
- 擁有者需設定四個 secret，步驟見 NEXT.md「擁有者待辦」

## App 內使用教學（#144）

- `@home/shared` `guides.ts`：13 篇教學（內容、費用、步驟、注意事項、最後整理日期、前往設定路徑）、`guideState`（設定狀態）、`aiTaskState`（首頁任務）
- App：`/guides` 總覽、`/guides/[id]` 教學頁、`GuideSheet`／`GuideLink`（欄位旁「怎麼申請？」）、`useGuides`（只回布林與分享者）；家庭與設定加入口；首頁「開始使用」加「設定 AI 助手」（本機判斷、不同步）；助手 `?action=settings`、生活資訊設定 `?source=` 直接開到欄位
- 決定：欄位旁的面板直接顯示完整步驟，不提供「看完整教學」換頁（巢狀 BottomSheet 換頁會被原面板蓋住）
- 測試：shared `guides.test.ts`（14）、app `guides.test.ts`（4：路由都存在、狀態不含金鑰、關閉使用分享、不寫 onboarding）
- e2e：新增 `e2e/guides.web.js`（17 項通過）
- 需實機：見 handoff「使用教學」；官網步驟（最低儲值、TDX 審核、載具申請）請擁有者對照官網修正

## 電子寵物（#147）

- 擁有者決定見 issue #147；互動 demo 在 `poc/pet-demo/index.html`
- `@home/shared` `pet.ts`：部位與背景選項（含解鎖等級）、台灣動物外型、`checkPet`／`normalizePet`、`petStatus`（飽足、心情、乾淨、分級）、`petExp`（協作、同日去重、每日上限、連續加成、週完成率加成）、`petLevel`、最愛食物、動作與台詞；`petArt.ts`：寵物、背景、擺設、手、食物、球、特效的 SVG 產生器（顏色由呼叫端傳入）
- tokens：design/tokens.json 新增 `pet` 區段（10 組身體配色＋插圖用色），`gen:tokens` 產生 `petColors`
- App：模組 `pet`（預設關閉、可上鎖）；`data/pet.ts`（全家狀態、家事紀錄→經驗值、全家寵物）；mutations `savePet`／`undoPet`、成員移除時軟刪除寵物；`/pet`（舞台、狀態與建議、等級、互動、家人的寵物、自訂 BottomSheet）；今天頁寵物卡
- 舞台：`app/pet-stage/engine.js`＋petArt → `npm run gen:pet-stage -w app` 產生 `src/features/pet/stageHtml.ts`；手機用 react-native-webview（**新增原生套件，需 `npx expo prebuild --clean` 重建 APK**），網頁版用 sandbox iframe；音效 WebAudio 合成
- 測試：shared `pet.test.ts`（17）、`petArt.test.ts`（6，所有選項組合都畫得出來）；app `pet.test.ts`（8，含舞台檔是否最新）
- e2e：新增 `e2e/pet.web.js`（6 項通過）
- 需實機：見 handoff「電子寵物」

## 帶寵物出門（#147 延伸，相機疊圖 AR）

- 擁有者決定：相機疊圖（不用 ARCore）；合照、出門地點紀念、寵物互動、散步記步數四項都做
- shared：`PetChoreKind` 加 `walk`、`checkPetWalk`、`petWalkExp`（1000 步 10 點、每天最多 30）；`petArt.petFrameSvg`（合照用，透明背景）
- App：`/pet-ar`（CameraView＋透明舞台 `ar` 模式＋DeviceMotion 錨定；合照 view-shot 合成存相簿；Pedometer 計步；概略定位→鄉鎮區）；`features/pet/ar.ts`（姿態→方位仰角、位置、照片座標）、`places.ts`（本機 `pet.places`）；mutations `recordPetWalk`／`deletePetWalk`；`/pet` 加「帶出門」卡（最近散步、出門紀念）
- 新增原生套件 expo-sensors、expo-media-library、react-native-view-shot（**需 `npx expo prebuild --clean` 重建 APK**）；app.json 加 motionPermission、擋 `READ_MEDIA_VISUAL_USER_SELECTED`／`ACCESS_MEDIA_LOCATION`
- 隱私權政策 1.2.4（小版號，不需重新同意）：新增 3.13、權限表加體能活動與存相簿
- 測試：shared pet 19 項；app pet 11 項（散步驗證與作者檢查、每日上限、地點、疊圖數學）；e2e `pet.web.js` 10 項通過
- 需實機：見 handoff「電子寵物」最後兩項

## 寵物外觀細節（#147 延伸）

- `petArt.petSvg`：所有寵物加鼻子、身體光澤與陰影（底部、手臂下）、毛流線（呆毛／蓬鬆）、圓眼與亮晶晶眼的眼皮、睫毛與虹膜反光、開心時腮紅斜線、腳掌反光、貓耳內毛、長尾高光與環紋、捲尾尾尖
- 台灣動物特徵：石虎額頭白紋＋耳朵白斑＋尾巴環紋、台灣藍鵲黑頭＋紅嘴紅腳＋白尾尖、台灣獼猴粉紅臉、台灣黑熊淺色口鼻（tokens 新增 `pet.art.pet26`）、梅花鹿／狗／熊耳淺色口鼻
- 舞台已重新產生（`gen:pet-stage`）；shared `petArt.test.ts` 加細節測試
- 外形依習性調整（擁有者回饋：穿山甲、獼猴看不出來）：穿山甲＝沿身體外框的鱗甲鋸齒邊＋大片覆瓦鱗、上寬下尖的頭與長吻、淺色肚子、寬扁鱗片尾、白色長爪（取代花紋）；獼猴＝頭側圓耳、頭頂深色毛帽與毛流、心形粉紅臉、眉骨、鼻孔、白色口鼻、臉頰側毛、粉紅手掌；梅花鹿＝耳朵選「沒有」時畫橫向鹿耳、白色斑點；圓／水滴／方三種身體都適用
- 擁有者回饋「要身形特徵」：還原外框裝飾版，改為**身體外框本身依習性變形**（`PET_SHAPES`：頭橢圓＋身體橢圓＋脖子平滑接合，正面 Q 版坐姿）：貓／石虎頭身分明、狗胸前飽滿、兔下半身寬、倉鼠圓胖幾乎沒脖子、鳥／藍鵲蛋形上寬下窄、黑熊壯碩、穿山甲尖頂圓甲殼、獼猴小頭大身、梅花鹿細長脖子最高
- 「身體」選項改名「體型」：標準／修長／圓胖（存的值不變，只微調胖瘦）；腳改畫在身體前面
- 擁有者回饋「藍鵲改細腳、翅膀 NG」：鳥／藍鵲身體離地、細腳三趾（藍鵲紅腳），手臂改成貼身收起的翅膀（覆羽、飛羽線，藍鵲翅尖白；揮手動作沿用同一組 id）；不再畫背後的白色小翅膀（藍鵲預設外型不套用小翅膀）；藍鵲身形較瘦長、長尾三根往後下垂（黑帶白尖）
- 擁有者回饋「翅膀後收、眼睛過大」：鳥／藍鵲翅膀改畫在身體後面，只露出側邊與翅尖（仍是同一組 id，可拍動）；所有動物眼睛縮小為原本的 74%
- 擁有者決定眼睛走簡單風格（不走水汪汪）：實心黑眼＋一個小亮點，拿掉睫毛、眼皮線、虹膜、星星反光；選項改名「圓點眼／豆豆眼／亮眼」（存的值不變）
- 擁有者回饋「安裝後找不到寵物入口」：今天頁寵物卡移到用餐卡之後（原本在最下面）；在「家庭與設定」開啟任一模組後，提示列多一個「前往」直接進入該模組
- 狗的細節：耳朵依選項變成狗耳（貓耳→立耳〔台灣犬／柴犬〕、兔耳→長垂耳、熊耳→折耳，垂耳畫在頭前面）；白色口鼻與臉頰、大黑鼻＋人中線、麻呂眉（眼睛上方淺色圓點）、白色胸口；前腳改成站立的直腿＋腳掌（揮手動作沿用同一組 id）、後腳往兩側；紅項圈＋金吊牌（配件選圍巾或領結時不畫）

- 擁有者回饋「項圈跑到手上方、加入名犬特徵」：狗的前腳改從項圈下方開始（腳頂藏在項圈後面）；習性選狗時花紋對應名犬：白肚＝柴犬（白臉頰、白胸腹、白麻呂眉）、斑點＝大麥町（全身黑斑）、條紋＝台灣犬（虎斑紋）、胸前白 V＝哈士奇（深色頭罩＋額頭白 V、深色身側）、鱗片＝貴賓（捲毛、頭頂毛球、腳踝毛球）、沒有＝米克斯；自訂畫面花紋選項顯示犬種名（`DOG_PATTERN_BREED`）；狗新增預設外型（柴犬）
- 擁有者回饋「哈士奇不 ok」：改成深色頭罩＋白色臉部面罩（眉心深色倒 V 往下）、深色眼上白點、藍眼、耳朵外深內白、深色身側＋白胸腹
- 擁有者要求調整貴賓：沿身體輪廓排一圈捲毛（蓬鬆雲朵邊，身體改單色）、耳朵一律換成三顆捲毛球垂耳、頭頂毛球改五顆、身上捲毛改稀疏
- 擁有者回饋貴賓「換一種風格」，選定泰迪熊剪：圓頭畫在身體前面、圓垂耳（不論耳朵選項）、同色系口鼻、身體平順只在邊緣與頭頂畫細捲毛線；拿掉雲朵邊、頭頂毛球、腳踝毛球
- 擁有者調整米克斯（狗＋花紋「沒有」）：比較三版後選定「修長獵犬身形的黃土狗」：小頭、長脖子、深胸細腰、長腿（HOUND_SHAPE），長口鼻＋黑嘴、淺色胸口，後腳掌放在兩側
- 擁有者回饋米克斯「走虎斑、頭型太像吉娃娃」：加上全身虎斑紋（身側與頭側深色波浪紋）；頭改窄長（頭寬 0.5）、眼睛縮小並往上移、口鼻拉長變窄（黑嘴改成長吻形）、耳朵縮小、麻呂眉下移
- 擁有者回饋米克斯「頭上寬下窄、斑紋要裂紋」：頭改楔形（頭寬 0.64、下半收窄 0.6，脖子加寬避免凹折）；虎斑改成鋸齒狀、會分岔的深色裂紋（固定亂數，畫面不跳動）
- 擁有者要求米克斯虎斑紋改方向：裂紋改成從身體兩側往中間橫向裂開（身側 7 條、頭側 2 條短紋，不碰到眼睛）
- 擁有者回饋虎斑「太制式」：裂紋改成不規則：每側 6～8 條、隨機略過、間距與起點錯開、長短 1～5 節、粗細與深淺不一、分岔位置與方向隨機、整條略帶斜度，左右不對稱（固定亂數，畫面不跳動）
- 擁有者否決寫實比例版（已退回上一版 Q 版楔形頭），比較扁平／手繪／線稿畫風後改為重新設計虎斑；三版（細密直紋、火焰紋、碎斑）中選定細密直紋：兩端尖的深色細長毛紋，以錯開的網格不規則散布全身（略過胸口白斑），額側與前腳也有（固定亂數，畫面不跳動）
- 擁有者要求米克斯虎斑「加密集、改火焰」：改成火焰紋：每側 22 層、每層主紋＋副紋（約一半再加第三條），從身側往上、往中間竄；額側 4 條；前腳 6 條由腳掌往上的尖紋
- 擁有者要求米克斯虎斑「身體分布、手腳也調整」：身體改用錯開網格平均鋪滿（從項圈下方開始、略過胸口白斑），每條往上並依左右位置斜向中線；前腳依腿長平均分布、左右交錯；後腳掌加 3 條短紋
- 擁有者提供台灣犬虎斑實照要求模仿：米克斯虎斑改成密集、細、會斷開的深色波浪直紋（每 4.2 單位一欄，由項圈下往腹側流，粗細深淺不一），身體底色加深成斑駁、不再留白胸口；額頭與臉頰細直紋（避開眼睛）；前腳改成稀疏、斷續的斜向折線紋
- 擁有者比較四種虎斑顏色（目前、近黑、深咖啡、淺褐）後選淺褐：花紋色改為底色加深 45%，較柔和
- 擁有者要求調整大麥町：改成白底（不論所選顏色），斑點大小不一、旋轉的不規則橢圓散布全身與頭部（避開眼睛與口鼻），顏色依所選色加深（灰黑或肝紅）；耳朵改深色；前後腳白色加斑點；長尾白底深色斑；拿掉麻呂眉
- 擁有者要求加入拉不拉多與黃金獵犬：花紋新增「純色短毛」（solid＝拉不拉多：寬頭、三角垂耳、粗水獺尾、同色口鼻、淺色胸口）與「長飾毛」（feather＝黃金獵犬：飾毛垂耳、胸前鋸齒飾毛、身側飾毛、前腳後側飾毛、羽狀尾）；兩者不論耳朵／尾巴選項都用犬種的耳尾；其他動物選這兩個花紋時不畫花紋
- 擁有者回饋「金毛神情沒掌握」：黃金獵犬改成溫柔眼神（杏仁圓眼＋暖褐眼圈＋淺色眉丘）與招牌大笑臉（嘴角上揚張口、吐舌）；心情低於 34 時恢復一般嘴型
- 擁有者回饋「長毛表現方式錯誤」：黃金獵犬飾毛從尖刺改成柔軟往下垂的波浪毛束（身側每邊 4 束、往外下方垂、內有毛流線）；胸前改成柔和往下流的毛尖＋毛流線；前腳後側改成柔軟長毛束；羽狀尾改成平滑下垂的長毛輪廓
- 擁有者回饋「長毛不應該用外疊方式繪畫」：黃金獵犬拿掉外疊的毛束，長毛改成直接長在身體外框上（shapeOutline 的 feather 參數：脖子以下到地面前，外框每 9.5 單位一束往下垂的柔軟毛尖）；前腳外側長毛也直接畫在腳的外框上
- 寵物：黃金獵犬退回身體長毛併入外框版（不加頭部、下巴長毛）；shared 765 測試通過
- 寵物：貓的花紋對應品種（賓士、三花、虎斑、暹羅、玳瑁、純色、長毛、米克斯），外觀設定花紋標示品種；shared 766 測試、e2e pet.web.js 通過
- 寵物：貓耳優化（外側飽滿、耳尖微圓、耳根藏進頭後、內耳毛；暹羅大耳、長毛貓小耳蓬毛）；shared 766 測試通過
- 寵物：貓「長飾毛」改為布偶貓（長毛外框、重點色漸層臉、白倒 V、白胸白手套、藍眼）；暹羅也改藍眼；shared 766 測試通過
- 寵物：家貓頭型優化（頭較寬、頭頂較平、兩頰蓬毛長在外框上）；shared 766 測試通過
- 寵物：家貓鼻子與口鼻（粉紅倒三角鼻、重點色貓深色鼻、鬍鬚墊與鬍鬚點、三根鬍鬚）；shared 766 測試通過
- 寵物：布偶貓兩頰蓬毛加大（較寬、較長、柔軟下垂毛束，長在外框上）；shared 766 測試通過
- 寵物：布偶貓胸前鬃毛（白色蓬毛片，兩側與下緣柔軟下垂毛束、不規則毛紋）；shared 766 測試通過
- 寵物：兔子優化（套用預設兔耳＋棉花尾、梨形坐姿、大後腳、Y 形粉紅鼻＋門牙＋鬍鬚墊；花紋對應品種：荷蘭兔、英國斑點兔、野兔色、喜馬拉雅兔、雷克斯兔、純色兔、獅子兔、米克斯）；品種名改由 PET_PATTERN_BREED 統一提供；shared 767 測試通過
- 寵物：兔子外形優化（外框加入圓後腿 hip 橢圓：頭圓、肩窄、下方兩團圓臀腿，腿線沿臀腿）；shared 767 測試通過
- 寵物：耳朵新增「垂耳」選項（從頭頂兩側垂到臉頰旁、頭頂冠毛，畫在頭前面；狗選垂耳沿用狗的下垂耳；所有習性都可選）；shared 767 測試通過
- 寵物：垂耳改為「一支立耳、一支在露出部分三分之一處折下往外垂」（取代兩耳垂到臉旁的版本；狗仍是下垂狗耳）；shared 767 測試通過
- 寵物：垂耳重新構圖（避免像斷耳）：沿中心曲線取樣的一條連續耳朵，從耳根直立、約三分之一處柔軟彎過去往外下垂，內耳粉紅只在直立段、垂下段是耳背；shared 767 測試通過
- 寵物：兔的「兔耳」改為一支直立微外翻、一支柔軟彎垂；「垂耳」恢復第一版（兩耳垂到臉頰旁＋頭頂冠毛）；shared 767 測試通過
- 寵物：倉鼠優化（套用預設小圓耳＋短尾、飯糰身形＋頰囊、抱胸小前腳、粉紅腳掌、粉紅鼻＋門牙＋鬍鬚墊；花紋對應品種：黃金鼠、三線鼠、公婆鼠、布丁鼠、熊貓鼠、純色鼠、長毛鼠、米克斯）；shared 768 測試通過
- 寵物：三線鼠、公婆鼠拉開差異（三線鼠整體淡霜色＋細背線；公婆鼠上半身加深、粗背線、白肚三弧分界線）；shared 768 測試通過
- 寵物：鳥優化（套用預設鳥嘴＋無耳＋長尾、圓頭水滴身形；依品種換嘴：文鳥紅色粗嘴、金絲雀小尖嘴、鸚鵡鉤嘴，張嘴露舌；花紋對應品種：文鳥、玄鳳鸚鵡、虎皮鸚鵡、愛情鳥、和尚鸚鵡、金絲雀、鳳頭鸚鵡、米克斯；玄鳳、鳳頭有冠羽）；台灣藍鵲不受影響；shared 769 測試通過
- 寵物：鳥的「沒有」花紋由米克斯改為鷹（白頭、深色身體＋胸前羽紋、黃色大鉤嘴、黃眼、眉骨、白尾）；shared 769 測試通過
- 寵物：鷹做出外形區分（直挺長身、小平頭、寬肩、大翅膀、長白尾、羽毛褲＋黃腳利爪、深色眉骨）；shared 769 測試通過
- 寵物：新增習性「猛禽」（鷹類直挺長身＋大翅膀＋羽毛褲利爪；貓頭鷹大圓頭＋大眼＋臉盤；花紋對應：大冠鷲、領角鴞、鳳頭蒼鷹、白頭海鵰、倉鴞、遊隼、雪鴞、褐林鴞；預設領角鴞；習性動作與叫聲）；鳥的「沒有」改回米克斯；shared 770、app 522 測試通過
- 寵物：熊優化（習性名稱改為「熊」；大圓頭寬肩身形、圓耳、大口鼻黑鼻、厚腳掌肉墊；花紋對應：馬來熊、貓熊、小熊貓、台灣黑熊（預設）、眼鏡熊、棕熊、北極熊、泰迪熊）；shared 771、app 522 測試通過
- 寵物：石虎習性改名「貓科」並優化（頭略寬身形、白口鼻白肚、粗長尾依種類環紋與尾尖；花紋對應：獵豹、石虎（預設）、老虎、山貓、花豹、美洲獅、獅子、雲豹）；梅花鹿鹿耳測試改為直接檢查；shared 772、app 522 測試通過
- 穿山甲：花紋對應 8 種（中華〔外耳、鱗間毛〕、馬來、印度〔大鱗〕、菲律賓〔淺鱗緣〕、白腹〔三尖鱗〕、黑腹〔長尾〕、巨地〔大體型大鱗〕、南非地〔圓鱗短尾〕），鱗片大小、形狀、顏色、臉色與尾長各自不同；新增測試。
- 穿山甲：黑腹穿山甲重畫（臉與身體同色系不再灰暗，長尾改為上翹避免超出畫面）。
- 台灣藍鵲：花紋對應 8 種鵲鳥（台灣藍鵲〔預設，黑頭紅嘴長尾〕、星鴉〔白斑短尾〕、松鴉〔頂紋、鬍紋、藍翼斑〕、喜鵲〔黑頭白腹〕、綠鵲〔黑眼罩〕、樹鵲〔黑臉灰頸〕、紅嘴藍鵲〔白頭頂〕、灰喜鵲〔黑帽淺身藍尾〕），嘴腳顏色、尾長與尾尖各自不同；新增測試。
- 台灣藍鵲：重畫以抓鳥種神韻（顏色依鳥種固定、設定頁隱藏顏色；鴉科粗長嘴〔星鴉最長〕、身體兩側收合翅膀〔松鴉藍色橫紋翼斑、喜鵲白肩、綠鵲栗色翅〕、階梯狀長尾、台灣藍鵲黃眼、紅嘴藍鵲橘眼）。
- 台灣獼猴：花紋對應 8 種猴（台灣獼猴〔預設〕、日本獼猴〔紅臉蓬毛短尾〕、環尾狐猴〔尖耳黑眼圈、黑白環紋長尾、橘眼〕、金絲猴〔藍臉朝天鼻、金色鬃毛〕、紅毛猩猩〔頰墊、無尾〕、黑猩猩〔大耳、淺臉〕、松鼠猴〔白臉黑嘴、黑尾尖〕、白掌長臂猿〔白臉框、白手、無尾〕）；毛色依猴種固定，設定頁隱藏顏色。
- 梅花鹿：花紋對應 8 種鹿（台灣梅花鹿〔預設，兩側成排白點、白臀黑紋尾、四叉角〕、白尾鹿〔白喉白眼圈、往前彎的角、舉起的白旗尾〕、山羌〔額頭黑 V 線、毛柄短角、眼下腺、小獠牙〕、馴鹿〔白頸鬃、大型後掃角與眉鏟〕、駝鹿〔寬大掌狀角、大垂鼻、喉下垂肉〕、水鹿〔大圓耳、深色頸鬃、粗三叉角〕、獐〔無角、圓耳、長獠牙〕、鼷鹿〔無角、喉部白色 V 紋、細尾白尖〕）；毛色依鹿種固定，設定頁隱藏顏色。
- 梅花鹿：移除獐與鼷鹿（花紋「長飾毛」「沒有」在梅花鹿不顯示；PET_HIDDEN_PATTERNS／fixPetPattern：換習性或舊資料自動改成台灣梅花鹿，checkPet 擋下）。
- 寵物自訂面板：預覽圖、寵物／背景切換與錯誤提示固定在標題下方，不隨選項捲動（BottomSheet 新增 header）；名字欄只在「寵物」分頁顯示
- 寵物自訂改為分頁：寵物／背景下再分「名字與習性、體型…花紋、配件、顏色」與「時段…地面、擺設」，一次只顯示一類；全專案底部保留 Android 虛擬按鍵空間（BottomSheet、Toast 加 safe area insets；聯絡人、紀念日、投票、行事曆同步頁加 bottom edge；jest 改用 safe-area-context 內建 mock）
- 寵物領養改為兩步：先選寵物類型（選了直接套用該動物預設外型），按「下一步」再分頁自訂；編輯時直接進自訂，可按「換類型」回第 1 步
- 寵物自訂改為展示窗：類型、各部位、顏色以三欄卡片顯示套用後的寵物縮圖；背景各項與擺設以兩欄卡片顯示場景縮圖（背景分頁的上方預覽改為整個場景）；未解鎖的卡片變淡並標示「Lv.N 解鎖」
- 寵物移動與動作動畫：每種動物的左右腳分組（petArt `pfl`／`pfr`），走路左右腳交替抬起、眼睛看前進方向並微微前傾；潛行、跳跳走、跳舞也會抬腳，騰空的動作（跳、彈跳、撲擊…）兩腳收起；新增通用動作「小跑步」（跑到舞台另一側、揚起塵土，心情好時會自己跑）
- 寵物側面走路圖：正面圖當作坐姿；走路、小跑步、潛行、跳跳走時改用側面圖（petArt `petSideSvg`，12 種動物依習性決定體型與步態，耳朵、尾巴、花紋、配件、顏色沿用坐姿設定），面向前進方向；四腳獸對角腿同步擺動、兔子前後腳成對跳、鳥類兩腳交替，頭會輕點、尾巴搖、翅膀拍；配色抽成 `petPalette` 共用
- 寵物側面圖修正：穿山甲頭部下移接在身體前端；鳥尾重新構圖（由臀部往後下方展開的尾羽：藍鵲長短漸層＋黑白羽端、猛禽寬扇形＋橫斑、其他鳥三片扇尾）；腿改為大腿＋小腿兩段（後腿大腿較粗、跗關節後斜，大腿上緣與身體接成一體），往前收腳時膝蓋彎曲；鳥的大腿藏在肚子下
- 寵物側臉改為一筆畫的側面輪廓（頭頂→額頭→鼻樑凹陷→鼻尖→下巴→下顎），依動物調整吻長、鼻樑高、額頭凹陷與臉頰：貓短吻、狗與熊中長吻、梅花鹿細長吻、穿山甲長錐形吻、倉鼠鼓臉頰、獼猴粉紅臉；吻部淺色區、鼻子、嘴線、貓科鬍鬚都在輪廓內
- 寵物側面圖再調整：熊改寬短吻、吻部顏色與坐姿一致（台灣黑熊淺棕等）、小眼睛、耳朵在頭頂偏後；狗吻部改方、額頭凹陷加深並加短脖子；獼猴耳朵移到頭側、粉紅臉依輪廓、加眉骨、扁鼻子；梅花鹿加長脖子（喉部白斑）、耳朵往後斜並有粉紅內耳
- 寵物側面圖：狗脖子縮短、吻部改短而圓鈍（鼻尖圓角依吻部高度放大）；嘴線改畫在臉的輪廓內（剪裁），梅花鹿不再有凸出下巴像牙的線，並移除喉部白斑
- 寵物側面圖細節：吻端改鈍圓且曲線切線連續（鼻尖不再有凹折），鼻子改為貼著吻端的鼻頭（含高光），嘴改為人中＋沿下唇到嘴角（狗、熊、鹿嘴角較後）；兩隻耳朵都畫（遠側往後錯開、較深色，獼猴從後腦露出），耳朵加內耳色、耳毛、垂耳摺線；加眉毛、臉頰絨毛、胸前絨毛、腳趾縫，熊與穿山甲有爪、鹿蹄分趾
- 寵物側面圖眉毛改與坐姿一致：不再固定加眉毛，只在心情低落（mood < 34）時畫八字眉；鷹類（猛禽非鴞類）有眉骨
- 寵物表情與肢體語言：側面圖眼睛有開心、閉眼、驚訝、難過（下垂眼皮）五種；心情低落時走路夾尾巴、耳朵往後貼、低頭、步伐變慢；新增動作「炸毛」（貓、貓科：跳起、背毛豎起、尾巴豎直變粗、驚訝眼，下雨下雪時會自己出現）與「夾尾巴」（狗：低頭慢走、耳朵後貼，心情低落時會自己出現）
- 寵物肢體語言：坐姿也會表達——心情低落時尾巴往下收（夾尾巴）、受驚或貓洗澡時耳朵往後貼（左右耳以耳根為軸）；炸毛改為弓身：側面圖換成拱背、背部與兩端輪廓本身呈蓬起毛邊的身體（不是外加尖刺），尾巴豎直成毛邊輪廓，四腳打直、頭壓低、眼睛睜大
- 寵物炸毛表情：眼睛改為炸毛專用的兇眼（瞳孔放大、琥珀色眼圈、眼皮往鼻子方向壓），嚇到之後張嘴哈氣露出尖牙

- 寵物側面圖：耳朵改為寫實側面（外側毛色為主、近側耳只在前緣露細內耳、遠側耳不露內耳、耳形變薄）

- 寵物側面圖：遠側耳改為略小、稍往前錯開，只從近側耳旁露出、不超出頭部輪廓；耳朵在頭側的動物（獼猴、垂耳兔、穿山甲）只畫一耳

- 寵物側面圖：遠側耳改以不同朝向區分（尖耳、兔耳往後斜，鹿耳較立起，圓耳往前錯開）

- 「來人」面板改為對話方式：招呼以頭像＋泡泡呈現、物品頁建議變快速回覆；快速指令、最近、建議收進輸入列左邊的選單鈕；相機與語音鈕放進輸入框（全頁對話一致）；e2e lairen／suggest 更新

- 寵物頁狀態改為給玩家猜：移除飽足／心情／乾淨數值條，改「牠怎麼了？」四選一（petGuess），猜對才顯示原因與連結；今天頁卡片與開場台詞只說大概（petTeaser、petMoodLine）；e2e pet 更新

- 寵物互動改為遊戲式操作列（PetActionBar：分頁圖示＋道具托盤，點食物直接餵、點球直接丟、少文字）；移除猜猜看（petGuess），狀態只由寵物行為呈現；e2e pet 更新

- 寵物生理需求（petVitals、PetCare 照顧紀錄、PetMemorial 紀念冊）：飢餓／清潔／精力／心情隨時間下降，照顧有效、沒效果或過量反效果；健康歸零病倒、24 小時沒救回過世，可重新領養；家人可照顧；領養後鎖定種類、名字、天生外型；寵物不說話（移除台詞列，AR 也是）

- 寵物頁隱藏等級資訊（等級卡、家人與紀念冊的 Lv、今天頁卡片標題）與出門卡片；相機改為操作列的小按鈕（家人的寵物沒有）

- 寵物舞台加高到畫面高度一半（比 4:3 高時左右裁切，engine 鏡頭跟著寵物平移 viewBox）

- 寵物舞台 360 度環景：左右拖曳環顧（場景原圖＋鏡像每 800 一圈，用 <use> 接續），放手 6 秒或互動時回到寵物；自訂畫面未解鎖選項改為只顯示鎖頭（提示文字也不顯示等級）

## 2026-12-08 Google 登入與雲端硬碟：打包帶入用戶端 ID
- app.json scheme 加上 `tw.lairen.app`（expo-auth-session 原生登入回跳 `tw.lairen.app:/oauthredirect`，原本沒有對應的 intent filter，登入後回不到 App）
- android-apk.yml：repo 變數 `GOOGLE_ANDROID_CLIENT_ID`／`GOOGLE_WEB_CLIENT_ID` 打包時寫入 `extra.google`；debug 與 release 都在執行摘要印出簽署 SHA-1／SHA-256
- docs/NEXT.md 擁有者待辦：Google Cloud 建用戶端步驟
- 需實機：登入回跳、權杖更新、雲端硬碟同步

## 2026-12-08 設定頁重構
- 新元件 `SettingsGroup`／`SettingsRow`（components/SettingsList.tsx）：分組卡片、分隔線、圖示＋標題＋說明＋右側（數值、開關、箭頭）
- household.tsx：頁首家庭卡（改名改成鉛筆鈕 `household-rename`）、邀請與裝置併入成員區、同步方式改清單列、模組開關附圖示、入口依「通知與安全／親友與聯絡人／說明與回饋／關於」分組、離開家庭獨立成危險列；testID 全部保留
- 驗證：tsc、web 建置；e2e modules、relay、security57 通過

## 2026-12-08 生活資訊設定重構
- life/settings.tsx 改用 SettingsGroup／SettingsRow：降雨提醒由兩個 Chip 改為開關（`life-push-toggle`），併入「今天頁」；新增地點、新增路線／站牌由標題列小按鈕改為清單列（testID 保留）；地點與車班列加圖示
- SourcesSection：每個來源一列，依來源給圖示，右側狀態徽章＋箭頭
- 驗證：tsc、web 建置；e2e life、life-more、gps-weather 通過
- 依使用者習慣改為頁內分頁：新元件 `TabBar`（底線式，避免和模組頁首的分段切換疊成兩條）；一般（今天頁、常用油品）｜地點｜車班｜資料來源；`?tab=`、`?source=`；車班空狀態「新增常用車班」直接到車班分頁
- e2e life、key-share、gps-weather 改用 `?tab=` 或點分頁；life、life-more、gps-weather、key-share 通過

## 2026-12-08 家庭與設定分頁
- household.tsx 加 TabBar（家人｜同步｜模組｜其他），家庭卡與提示固定在上方；`?tab=`、`?setup=drive|relay` 自動切到同步；邀請家人未開放時的說明改指向「同步」分頁
- e2e：新增 `e2e/lib/household.js` 的 `hh(page, tab)`（在家庭與設定頁才切分頁，不在就略過），25 支腳本點這頁元素前先經過它
- e2e：21 支通過；drive、m0、m2、rotate 在設定頁之前就失敗（同意畫面、舊註冊流程、復原提示重複），與本次無關

## 2026-12-08 寵物狀態表情（#147 延伸）
- shared：`petFace`（生理需求 → 單一主要表情，依優先順序）、`petFaceOf`（沒有生理需求時依全家狀態）、`petEmoteSvg` 心情小圖示；作圖的眼睛、眉毛、嘴巴、腮紅改由主要表情決定，不再疊加（移除 mood＜20 的眼淚）
- App：今天頁卡片、家人的寵物縮圖改用各自的生理需求表情＋小圖示；舞台小圖示定時冒出、待機動作跟著表情、病倒轉圈圈眼
- 測試：petFace.test.ts；舞台以 Playwright 跑過無 JS 錯誤
- 狀態的對應動作：`PET_FACE_MOTIONS`（shared）＋舞台 9 個新動作（bounce、hum、lick、scratch、doze、sigh、kick、shiver、sneeze）；待機依表情加權穿插、表情改變時先播一次；App 測試檢查每個動作舞台都有實作
- 躺姿與側面動作：側面圖新增趴下姿勢（`meta.lie`／`lieHead`、轉圈圈眼 `dizzy`），睡覺、病倒、打瞌睡、嘆氣、發抖改用趴姿；抓癢、撥地板改用側面站姿；12 種習性都以 Playwright 截圖確認
- 互動改用側面圖：摸頭（趴）、搔癢（翻肚）、擊掌（後腳站）、餵食、洗澡、玩球（側面追球；狗叼、貓趴撥、其他趴抱）；手、食物、球依側面圖位置（`meta.hx／hr／bt／bb`）計算，面向左時手左右翻轉
- 鳥類搔癢改為原地拍翅膀與跳躍（不翻肚）
- 動作手感：跳躍蓄力與落地回彈、坐姿↔側面淡入淡出、側面轉身過渡、慢慢趴下
- 修正正面轉側面比例：側面圖依習性放大（SIDE.sz，依實測面積比），切換時大小一致
- 側面改大頭比例：SIDE.hs 放大頭（線寬除回），重新依面積調整 SIDE.sz；互動、躺姿的位置跟著頭的倍數換算
- 側面圖加入細節：品種花紋（白襪、重點色、背鞍、斑點、鬃毛、冠羽、臉部花紋等，和坐姿對照一致）與共通質感（虹膜色、雙亮點、鼻頭反光、毛流、肚子陰影）
- 側面圖加入陰影（身體／頭／腿的暗面、頭的接觸陰影、額頭亮面、側面地面影子拉長）與鵲鳥、鹿的品種細節
- 台灣犬側面特徵：精瘦長腿、立耳、楔形頭、鐮刀尾、細碎虎斑
- 台灣犬側面頭部加入虎斑紋（頭頂到臉頰、吻部上緣）
- 台灣犬虎斑改成破碎紋：每條斷成兩端尖的碎片、段間留空隙並錯位
- 台灣犬虎斑改回線條紋，約七成在中段留小缺口（碎片版較差，撤回）
- 台灣犬虎斑每條方向隨機偏斜（±25°）
- 台灣犬虎斑線條加密（身體 26、頭 14、大腿 6、小腿 3 條）
- 台灣犬虎斑約一成五的線條加粗（2.1 倍）
- 台灣犬虎斑改成不等寬筆觸（中段粗、兩端收尖，缺口兩段各自收尖）
- 台灣犬側臉、下顎、額前補上虎斑
- 台灣犬腿部虎斑補滿（大腿分上下兩區、小腿分四區，小腿紋路剪裁在腿內）
- 側面紋路改用不等寬筆觸：虎斑貓、老虎條紋（身體、腿、頭），虎斑貓捲尾環紋，花豹梅花斑
- 虎斑貓、老虎頰紋改成放射狀（不再平行像「王」字），拿掉眼角線
- 老虎側面重做：厚實大頭、小圓耳、黑色楔形條紋、白肚與白臉頰、尾巴黑環
- 老虎側面加入琥珀色眼睛、眼線、粉鼻、鬍鬚斑點、頰後鬃毛、大腳掌
- 老虎嘴部特徵：鬍鬚墊、黑色長唇線、犬齒尖
- 老虎拿掉頭部左下的波浪（頰後鬃毛與頸下毛簇線）
- 貓科側面改扁臉（吻部縮短、加厚），老虎更扁、嘴部厚實內縮（鬍鬚墊加大、唇線縮短往內）
- 老虎身上條紋改為放射狀展開（11 道）
- 老虎條紋改為依身體中心分散，臉部改為同心圓弧（圓環狀）
- 老虎身上條紋加長到接近肚子
- 老虎身上條紋改成外端圓鈍、寬度均勻、內端收尖的帶狀（不走三角形）
- 老虎身上條紋改成寬度略有差異的線條（兩端圓頭）
- 老虎身上 2 道條紋改成中段分岔再合併
- 老虎腿部細節：繞腿環紋（前粗後尖）、小腿白色內側毛、後大腿肌肉線、大腳掌趾頭鼓起
- 老虎腿與身體連結處：近側大腿上緣漸隱（填色短、框線長），加淡肌肉弧線
- 老虎連結處改法：身上條紋畫在近側腿之上、跨過大腿上緣；大腿環紋移到身體下方，取消填色漸隱
- 老虎連結處：跨過大腿的條紋只畫在大腿上半並往下漸隱，不再伸到肚子
- 老虎連結處：取消跨大腿重畫，改成臀部 4 道條紋縮短一半
- 老虎臀部條紋改成延伸到後大腿中線再多一點，裁在大腿內不超出
- 老虎肩部 4 道條紋同樣延伸到前大腿中線再多一點，裁在大腿內
- 老虎腿與身體連結處線條降低：大腿框線上半段不畫、往下漸現，拿掉肌肉弧線
- 老虎正面對齊側面：小圓耳、琥珀眼、額頭同心弧、身上放射條紋、手臂環紋、黑尾環
- 其他大型貓科對齊：獵豹、花豹、美洲獅、獅子、雲豹改小圓耳、琥珀眼、無翹毛；側面補上獵豹黑點、花豹梅花斑、淺色肚子
- 熊對齊：正面拿掉翹毛；側面補胸前斑紋（黑熊 V 字、馬來熊黃斑、眼鏡熊胸紋＋眼圈）、泰迪熊縫線布塊、小熊貓白耳與臉部白斑淚痕
- 靈長類對齊：正面拿掉翹毛；側面移除通用斑點條紋、補狐猴眼斑、紅毛猩猩頰墊與長毛、長臂猿白臉框；猿類側面不畫尾巴
- 靈長類耳朵對齊：側面依正面隱藏或改形（狐猴尖耳、黑猩猩大耳、松鼠猴小白耳）
- 鹿對齊：側面鹿角依品種與顏色畫（只在選鹿角時）、正面拿掉翹毛、側面移除山羌條紋與駝鹿鱗片、補白尾鹿眼圈與山羌獠牙、馴鹿白鬃加寬
- 兔對齊：側面白底品種、遠側垂耳、背上斑點與色塊、荷蘭兔額帶、獅子兔鬃毛與短耳、尾巴顏色，正面拿掉翹毛
- 荷蘭兔側臉修正：白色只在臉前緣、吻部與下巴，眼睛周圍維持深色（同正面）
- 倉鼠對齊：側面白底品種、熊貓鼠黑帶與眼斑、三線鼠與公婆鼠分界與背線、布丁鼠色調、頰囊，正面拿掉翹毛
- 鳥對齊：側面嘴型與顏色依品種、頭部配色（文鳥黑頭、玄鳳黃臉、虎皮喉斑、愛情鳥紅臉、和尚灰白臉）、眼圈，正面拿掉翹毛
- 虎皮鸚鵡側面修正：頭頂波浪橫紋、黃色面罩與喉斑位置同正面，背上與翅膀改波浪紋
- 猛禽對齊：側面頭部配色（臉盤、頭罩、冠羽）、身體花紋、嘴色、雪鴞白翅白尾、貓頭鷹短尾，正面拿掉翹毛
- 特徵「小角」修正：正面原本被耳朵與頭擋住、側面被耳朵擋住，改畫在額頭上，兩面同色同形
- 猛禽品種特徵：黃腳黑爪、貓頭鷹覆羽腳、游隼／大冠鷲黃眼圈、大冠鷲黃色裸皮、領角鴞白領環
- 猛禽頭型依品種區分（RAPTOR_HEAD，正側面一致）
- 藍鵲對齊：側面嘴腳、翅膀、尾巴、腹部與頭部配色依品種與正面一致
- 藍鵲細節：飛羽、羽鱗、腳鱗、嘴脊鼻孔、喜鵲尾羽光澤、側面翹羽
- 松鴉外觀柔化：細頭頂紋、淚滴鬍鬚紋、圓角細紋藍翼斑
- 穿山甲對齊：側面鱗片、臉腹色、耳朵、鱗間毛、體型與尾巴依品種與正面一致
- 穿山甲尾巴與身體接合處順化（尾根內收、鱗片剪裁）
- 穿山甲側面身形：拱背高圓頂＋背上鋸齒鱗片、圓頭短嘴，與正面一致
- 貓對齊：側面身形、耳朵、各品種底色與花紋與正面一致
- 虎斑貓紋路改仿老虎（正側面）
- 狗對齊：側面項圈、身形、垂耳、哈士奇頭罩、品種尾巴、米克斯毛紋與正面一致
- 貴賓蓬鬆捲毛輪廓、哈士奇白色面罩與身體配色修正
- 貴賓身體輪廓改為圓弧捲毛邊、哈士奇後腿整條深色
- 哈士奇身體上方與身側整片深色接到白腹
- 2026-12-09 哈士奇側面：前腿前緣深色、後腿前緣淺色、尾巴深色＋內側淺色（與正面一致）
- 2026-12-09 哈士奇側面：腿與身體接縫優化（框線漸隱、後腿淺色帶尖頭起始、前腿深色圓肩）、尾巴改淺色＋捲內側深色
- 2026-12-09 哈士奇側面：前腿深色圓肩縮小，淺色露出較多
- 2026-12-09 哈士奇側面：腿上深淺分界羽化（同色塊微移疊淡色）
- 2026-12-09 黃金獵犬側面：奶油色胸毛、胸前與肚下飾毛、尾巴下緣飾毛、吐舌，與坐姿一致
- 2026-12-09 柴犬側面：裏白（吻部、臉頰下半到喉嚨、前胸、肚子白）、麻呂眉、捲尾內側白，與坐姿一致
- 2026-12-09 台灣犬／米克斯坐姿對調，台灣犬坐姿加鐮刀尾、側面黑吻移到台灣犬，正側一致
- 2026-12-09 台灣犬側面比例同坐姿：頭小、身窄、腿長、脖子長，耳朵短寬
- 2026-12-09 布偶貓側面：面罩、白吻、白胸毛、長飾毛輪廓、腿色與白手套，與坐姿一致
- 2026-12-09 賓士貓側臉：倒 V 白斑沿鼻樑往下接吻部、下巴、喉嚨，與坐姿一致
- 2026-12-09 暹羅側臉：面罩橢圓包住眼睛到吻部＋外圈暈開，與坐姿一致
- 2026-12-09 三花側臉：白臉白吻、橘色塊包眼後上方、後腦深色塊、遠側深色耳，與坐姿一致
- 2026-12-09 玳瑁側臉：不規則橘色斑駁＋鼻樑漸細橘斑，與坐姿一致
- 2026-12-09 玳瑁側臉：拿掉鼻樑三角橘斑（正面沒有）
- 2026-12-09 貓側臉改短吻：鼻子較低較小、粉紅鼻（重點色深鼻）、下巴前收，與坐姿一致
- 2026-12-09 玳瑁側面：尾巴改淺棕＋捲內側奶油色、吻部縮成小鬍鬚墊，與坐姿一致
- 2026-12-09 玳瑁側面腿色：前腿淺橘、小腿腳掌淺棕，與坐姿一致
- 2026-12-09 暹羅側臉：鼻下淺色鬍鬚墊，與坐姿一致

## 2026-12-09 電子寵物手指互動（#156）
- 互動改用手指：摸頭、搔癢、餵食、洗澡、玩球、擊掌（`app/pet-stage/engine.js`）；預覽 `poc/pet-touch` 確認後搬進正式版並刪除
- 玩球物理抽成 `app/pet-stage/physics.js`（嵌進舞台 HTML、單元測試）；各球種與地面參數
- 白點動作教學、第一次自動示範（`pet.prefs.demo`）、操作列「結束」與暫停、舞台上方提示
- 照顧紀錄改為完成才記；沒效果、過量直接播反應並記（`careStart`、`careDone`）
- 新增 `expo-haptics`（舞台送 `haptic` 事件）；需 `npx expo prebuild --clean` 重建 APK
- 舞台事件新增 `hint`、`busy`、`grab`、`haptic`；指令新增 `cancel`、`tutorial`
- e2e `pet.web.js` 更新；單元測試 `petTouch.test.ts`


## 2026-12-09 電子寵物背景優化（#158）
- 背景分層（`petSceneLayers`）：天空固定，日月星、雲、遠景、中景、近景、地面依視差位移；每層畫成 800 寬一圈，拿掉鏡像拼接（`gen-pet-stage.js`、`engine.js placeLayers`）
- 新遠景：海邊、森林（Lv3）、街景（Lv5，騎樓、鐵窗、招牌、水塔、電線、機車）；「窗邊」改為「室內」（沿用 window key）；新地面沙灘、紅磚（球物理參數）
- 清晨時段只在「依現在時間」5–7 點出現；大氣透視、暗角、清晨黃昏長影子、夜晚光源
- 雨天地面倒影、水窪、漣漪；雪天積雪；室內雨雪只在窗外；CSS 背景動畫在減少動態時停止
- 新增背景色 tokens（`pet.art.bg*`），移除不再使用的舊場景色；`checkPet` 檢查場景等級；自訂畫面顯示鎖頭、換遠景帶入地面
- 預覽 https://claude.ai/artifact/Dvj7fFVo7hDNvuQAkvoyJb；單元測試（所有組合、等級、清晨）與 e2e（解鎖、帶入地面、視差）

## 2026-12-09 寵物動作轉場優化
- 坐姿↔側面改用過渡動作（`engine.js`）：坐→走先蹲低蓄力再換側面、從半蹲站起；走→坐側面後腳坐下往後仰（趴著的先撐起）再換正面、坐好回彈；換圖只交疊 0.06 秒
- 摸頭、搔癢、擊掌、餵食改為正面坐姿（`IA_SIDE` 只剩洗澡、玩球）；餵食走過去時加起步門檻避免一直轉身
- 側面圖依習性縮放（`SIDE_K`，依實測正側高度比），切換時大小一致

## 2026-12-10 寵物坐↔走四格轉身（#160、#161）
- `petTurnSvg`（第 1–4 格）、`petSvg` 轉頭／只畫頭選項、`petSideSvg` 只畫身體／只畫頭、眼睛位置 meta；`PET_TURN_HEAD` 量測表與 `petTurnHeadScale`
- 舞台 `#pt` 播放轉身格，只用在坐↔走（邊轉邊走、走→坐倒播），減少動態時不播
- 補畫（#161）：猛禽、梅花鹿頭寬不小於側臉；穿山甲用變窄側面頭；鳥類轉角頭不畫耳朵（#161 待決問題先採此做法）
- 預覽 https://claude.ai/artifact/UJsPR4FDcSo7jvLWeEcXGt；單元測試（所有習性 × 4 格、頭寬規則、只畫頭／身體）

## 2026-12-10 帶寵物出門 AR 優化
- `features/pet/ar.ts`：`arFocal`（cover 裁切後的焦距）、`arAnchor`／`arFoot` 透視投影（轉到背後放畫面外）、`arDepthScale` 遠近縮放、`oneEuro`／`arSmoother` 濾波（yaw 跨 ±180° 連續）
- `pet-ar.tsx`：放下時記世界方向與遠近倍數；DeviceMotion 20ms；合照預覽時 `CameraView active=false` 並取消感測訂閱
- 單元測試 3 則；待實機確認（handoff「電子寵物」）
- AR 表情與狀態：`pet-ar.tsx` 改用 `petVitalsLook`（原本是全家平均、表情固定）、ready 後 `update`／`sleep` 同步舞台；狀態標籤 `pet-ar-status`；合照表情 `AR_PHOTO_EYES`／`arPhotoEye`（`pet-ar-eye-*`）

## 2026-12-10 修正：幼年／少年期轉身時頭身分離
- `petSvg` 的 `headOnly` 裁切框沒乘成長階段縮放 `k`（0.62／0.82），頭被切掉下半部、看起來浮在身體上；成年 k＝1 沒事。所有動物都受影響（擁有者回報熊）
- 裁切 rect／ellipse 加 `transform="scale(k)"`；單元測試；重新產生 stageHtml

## 2026-12-10 日常小工具第 1 批（#65-A）
- 排程：#65-A → #65-B → #64-A → #64-B → #55（docs/NEXT.md「待排程 issue」）
- `@home/shared` `tools.ts`：`compareOffers`／`offerPerItemBase`／`versusHistory`（比價）、`splitBill`（分帳）、`TAIPOWER_TIERS`／`monthlyBill`／`estimatePower`（電費，台電網站雲端連不到，`TAIPOWER_CHECKED` 待擁有者查證）、`TIMER_PRESETS`／`timerLeft`
- App：`/tools`（index、compare、split、power、timers）、今天頁入口 `home-tools`、`READY_AREAS` 加 `tools`；`asset.powerW` 與 `mutations.setAssetPower`；`features/tools/store.ts`（裝置資料）；`notifyPush` 加 `scheduleTimer`／`cancelTimer`，排定提醒改成只取消非 `timer-*`
- 油耗沿用車輛統計；計時器連設備記使用次數未做（需新設備事件類型）
- 測試：shared `tools.test.ts`（8）、app `tools.test.ts`（1）；e2e `tools.web.js` 全過（雲端用靜態匯出＋SPA 伺服器跑；`expo start` 開發伺服器在建立家庭步驟會卡住）

## 2026-12-10：電費試算改為新設備耗電評估（#65-A）
- 全家電費需要每台電器的功率與時數，沒有智慧家電很難填準；改成買新電器前評估：`checkDevice`／`deviceMonthKwh`／`evaluateDevice`／`compareDevices`（累進電價差額、N 年總花費、回本年數），移除 `estimatePower`
- 移除 `asset.powerW` 與 `mutations.setAssetPower`（尚未合併，無舊資料）；`tools.power` 改存 {base, years, candidates}
- e2e `tools.web.js` 改測兩台冷氣比較

## 2026-12-10：用餐統計平日／假日設定＋臨時統計（飲料、宵夜）
- `@home/shared` meals：新增早餐；`MealSettings.holidayMeals`、`cutoffs`；`mealsOn`／`allMeals`／`cutoffOf`／`weekendOff`；`currentMeal` 今天不統計回傳 null；`mealReplyState` 依餐別截止；`mealReminders` 接 `isOff`
- 臨時統計：`validateRound`／`validateRoundReply`／`roundOpen`／`roundSummary`／`roundOrderText`／`roundNotices`；App `mutations.createRound`／`replyRound`／`closeRound`／`deleteRound`／`restoreRound`，`features/MealRounds.tsx`
- App：`mealDayOff`（辦公日曆快取，補班算平日）；用餐設定表單改平日／假日＋各餐截止；今天頁卡片當天不統計時隱藏；通知 `round:` 只給本人
- e2e：`lib/family.js` 跟上家庭與設定分頁（先切到同步／家人分頁）；`meal.web.js` 加假日設定與臨時統計

## 2026-12-10：新設備耗電評估移除電費，只算度數
- 擁有者指示：移除台電電價（`TAIPOWER_*`、`monthlyBill`、`isSummerMonth`）、家裡每月用電、售價、N 年總花費與回本年數；改 `deviceYearKwh`、`compareDevices`（最省電、一年多幾度）
- `tools.power` 只存 {candidates}；e2e `tools.web.js` 改測一年多幾度

## 2026-12-10：日常小工具第 2 批（#65-B）晚餐轉盤、家常菜庫、我的菜色、剩食料理
- `@home/shared` `dishes.ts`＋`data/dishes.json`（83 道，zod 驗證；tsconfig 開 resolveJsonModule）：`nameScore`／`findItem`、`checkIngredients`、`dishAllowed`／`dishWeight`／`pickWeighted`、`leftoverDishes`、`frequentEateries`、`validateDish`、`recipeSearchUrl`
- App：`data/dishes.ts`（`myDishes`／`allDishes`／`stockItems`／`expiringNames`）；mutations `saveDish`／`deleteDish`／`restoreDish`／`dinnerShopping`／`cookDish`；畫面 `/tools/dinner`、`/tools/dishes`、`/tools/leftovers`；裝置 `tools.dinner`
- 測試：shared `dishes.test.ts`、app `dinner.test.ts`；e2e `tools.web.js` 加我的菜色 → 轉盤 → 加採購 → 復原 → 剩食料理
- 未做：AI 產生材料

## 2026-12-10：#65 收尾：AI 產生材料、剩食問 AI、計時器連設備
- `features/useTextModel.ts`：小工具共用文字模型（手機上的 AI 優先、線上模型經 guardOnlineCall；助手「只用內建規則」時不提供）
- `@home/shared` dishes：`DISH_AI_SYSTEM`／`parseDishAi`、`LEFTOVER_AI_SYSTEM`／`parseLeftoverAi`／`leftoverAiInput`（只送菜名或食材名稱）
- 設備事件新增 `Use`（使用一次）、`usesSinceMaintenance`、`TIMER_ASSET_KEYWORDS`；mutations `assetUse`；計時器 `RunningTimer.assetId`、「記一次使用」；設備詳情顯示上次保養後使用次數

## 2026-12-10：車輛驗車週期提醒
- `@home/shared` vehicle：`inspectionEveryMonths`、`suggestInspectionMonths`（台灣規定）、`nextInspectionDue`、`validateInspectionEvery`
- mutations：`saveVehicle` 驗證週期、`completeInspection`／`undoInspection`；`completeVehicleTodo` 完成驗車待辦時排下一次
- 車輛表單「驗車週期」chips 與建議說明；總覽「接下來」驗車左滑「完成驗車」；e2e vehicle.web.js 補驗車流程
- 保單一鍵續保：mutations `quickRenewPolicy`／`undoRenewPolicy`；「接下來」左滑「已續保」；完成續保待辦自動續保（金額當新保費）
- 驗車改只選月份（存月底，`inspectionMonthEnd`）；週期預設智慧判讀（`autoInspectionStep`，null＝自動、0＝不重複）；表單改月份選擇器
- 驗車改選固定月份（`inspectionMonth`，chips 1–12 月），下一期由 `inspectionDueFromMonth` 算出，不再選年月
- 保單多種期數：表單 1／2／3 年期 chips（`policyEndFor`、`policyTermYears`），續保依原期數順延（`renewalDraft` 整月期）
- 審 PR #164：晚餐轉盤、剩食料理、計時器在居家倉管上鎖或未開啟時不讀庫存／設備（剩食不送食材給 AI）；家計簿上鎖時不列外食常去

## 2026-12-10：生活資訊資料來源標示（#100）
- `LIFE_SOURCES` 加 attribution、licenseName／licenseUrl、checkedAt、processing、privacyName、active；`sourceCredit`、`sourceAttribution`
- `SourceCredit` 元件：今天頁天氣、一週、車班、發票、油價卡片與油價／發票／停班停課／車班頁底部來源列
- 開放原始碼授權「公開資料」與設定「資料來源」明細列出授權連結、App 的處理、查證日期；單元測試對齊隱私權政策 §3.2
- e2e：life.web.js、legal.web.js 補來源列與授權欄位檢查
- 審 PR #166：空品加 Copernicus CAMS 標示「Generated using Copernicus Atmosphere Monitoring Service Information [年份]」（`sourceAttributions`，擁有者提供文字）

## 2026-12-10：生活資訊分類、日出日落、節氣與農民曆（#64-A）
- `@home/shared` life/categories（分類開關、排序、TDX 鎖定、`lifeSections`）、life/almanac（節氣、干支、建除宜忌、節日）；`refreshLife` 關閉分類不請求
- weather 加 sunrise／sunset、`sunscreenWindow`；rules 加 uv／sunset／festival 提醒（`addTodo` 可帶時間）
- App：頁首分類列（ModuleHeader 生活資訊改橫向 Chip＋自訂）、油價／發票／停班停課頁改模組頁首、`/life/almanac`、自訂面板加分類與宜忌開關、今天頁節氣卡與日出日落
- 空品改預設關閉（CAMS 標示只在開空品時出現）；e2e life、life-more、life-icons、life-timeout 對應調整
- 擁有者指示：分類列移除車班（`rail` 無 href），車班頁從今天頁車班卡進入

## 2026-12-10：NAS 當同步中繼（#105-A）
- relay 0.2.0：`/health` 加版本與剩餘空間；`/setup` 設定網頁（只限家裡網路直接連線，配對 QR＋一次性配對碼 10 分鐘）；登記家庭可用 `X-Relay-Pair` 代替管理密碼；`AUTO_SECRET` 自動產生管理密碼；`PUBLIC_URL`
- Docker：Dockerfile 加 qrcode、HEALTHCHECK、AUTO_SECRET；`relay/docker-compose.yml`；workflow `relay-image.yml`（PR 只建置、main 發布 GHCR amd64＋arm64）
- `@home/shared` sync/relayPairing：QR 編解碼、健康檢查、區網／外網位址自動切換（relayTransport、relayHealth）；`SyncConfig.alt`
- App：家裡的伺服器「掃描中繼 QR Code」（也可貼上配對內容）、外出用網址欄位與修改、伺服器狀態（經由哪個網路、版本、剩餘空間、過舊／空間不足提示）
- 測試：relay pairing.test.ts、shared relayPairing.test.ts、app relayAlt.test.ts；e2e `nas-pair.web.js`（relay、relay-sign 回歸通過）
- 雲端 Docker Hub 回 429，映像未能在本機建置；已用 tsc 產物實跑確認，CI workflow 會建置
- 文件：docs/nas-relay.md、security §8.7.1、relay/README、sync-design

## 2026-12-11：NAS 中繼區網自動找到（#105-B）
- relay 0.3.0：mDNS 廣播 `_lairen._tcp`（bonjour-service，TXT：版本、中繼代號、設定網頁路徑）、中繼代號 `DATA_DIR/relay-id`（設定網頁、`/health` 顯示）、`MDNS=0` 關閉；docker-compose 改 `network_mode: host`
- `@home/shared` `foundRelays`（只收私有網段 IPv4、代號正確、去重、過舊標示）、`normalizePairCode`
- 原生模組 `app/modules/expo-lan-discovery`（Android NsdManager、MulticastLock、依序解析）；App「家裡找到的伺服器」：點選 → 輸入 8 碼配對碼 → 配對
- 測試：relay mdns.test.ts（含同機廣播搜尋，CI 略過）、shared foundRelays、app relayDiscovery.test.tsx；原生模組需實機

## 2026-12-11：助手生活查詢（#64-B，僅助手查詢）
- 意圖主題加 `uv`、`sun`、`almanac`、`festival`；`holiday` 改為讀辦公日曆快取回答（下一個連假、補班、某天放假與否）
- 規則：紫外線從空氣品質拆出；節日須問「哪天／幾號／什麼時候」才算（問放假仍歸放假）；問句判斷加「什麼、哪」
- 農曆表修正：ICU 在新月接近午夜時差一天，用 Meeus 新月公式比對 1901–2099，修正 8 個月份（2027 春節 2/6、2030 春節 2/3 等；1929 年前與 2057-09 不修），見 scripts/gen-lunar-table.js
- 匯率與金價從 #64 移除（意圖主題 fx、gold 刪除）；國道路況也移除（高公局資料庫在雲端連不上、TDX 需金鑰，擁有者決定不做）

## 2026-12-11：支持開發、未來計畫、許願板（#55-A）
- `@home/shared` support.ts：自由贊助價格選項與 `nearestTier`、公開 JSON 解析與讀取時機、許願排序、集資目標、內建未來計畫
- `feedback/public.js`＋workflow `support-public.yml`：每天把許願票數、回報狀態、集資進度（`feedback/goals.json`）發布到 GitHub Pages
- App：設定「關於」加支持開發、未來計畫；`/support`（自由贊助：網頁版 GitHub Sponsors、Android 顯示準備中；集資目標與進度；評分、回報、分享）、`/support/roadmap`、`/support/wishes`（唯讀）
- 隱私權政策 1.2.5（次版本，不需重新同意）：補 3.14 下載公開 JSON 與 GitHub Sponsors 連結
- #55-B 待做：Google Play 自由贊助（滑桿與金額對應已備好）、贊助者許願與投票（Apps Script 驗證 purchaseToken）

## 2026-12-11：車輛電動機車、新車建議、保費分期（#165-A）
- `@home/shared`：車種 `EMotorcycle`（`isElectric`、`isMotorcycle`、`inspectionExempt`；驗車、燃料費、牌照稅、保養清單）；`newVehicleSuggestion`、`validateMadeMonth`；保費分期 `PayPlan`、`payPlansFor`、`installmentsFor`；固定支出 `endDate`、`firstAmount`（`estimateAmount` 帶期別）
- App：車輛表單加電動機車與出廠月份；新增車輛後「要新增強制險嗎？」提示卡；保單表單「繳費方式」與每期金額；`savePolicy`／`deletePolicy`／`restorePolicy` 連動固定支出
- 電動機車牌照稅沿用電動車規定（使用牌照稅法第 5 條至 2030-12-31，#81 時的查證），官方網站雲端連不到，未重新查證
- #165-B 待做：強制險過期警示、車輛停用／已出售

## 2026-12-11：寵物球撿起來再丟（#174-A）
- `pet-stage/physics.js`：`petBallCanPick`、`petBallPickUp`、`petBallIdleEnd`（`PET_BALL_IDLE_SEC`＝20）、`petBallFirstCatch`
- `engine.js`：玩球新增 `rest` 階段（球留在地上、寵物看著球）；`gestureDown` 按到球撿回 `hold`；點場景球擺設開始玩球（考慮 ±800 的擺設複本）；`interacted` 一次玩球只送一次；按「結束」把球擺設放回球的位置（修正飛行中結束時球擺設消失）
- 單元測試 `petTouch.test.ts`（撿球條件、閒置結束、只記一次）；e2e `pet.web.js`（再丟、結束、點擺設球）

## 2026-12-11：帶寵物出門指定位置走過去（#174-B）
- `features/pet/ar.ts`：`arWalkPlan`（走／跑、秒數、面向；畫面外、太遠、幾乎沒動回 null＝直接移過去）、`arWalkAt`（yaw 走短邊）、`arOnScreen`
- `pet-ar.tsx`：第一次點放下、之後走過去（requestAnimationFrame 內插世界方向、遠近縮放、落點 `pet-ar-target`）；沒有轉動感測時以手機不動換算（`ZERO`），之後有感測重算
- 舞台指令 `walkTo`（`goto`／`gorun` 原地走或跑、回到中間，轉身方向跟 face）
- 修正：網頁版點畫面沒有 `locationX`，改退回 `offsetX`（原本網頁版點畫面放不下）
- 單元測試 `pet.test.ts`、e2e `pet.web.js`（放下、走過去、落點消失）
- #174-C 待做：AR 丟到畫面任一點、寵物跑過去叼回

## 2026-12-12：修正「記下這裡」鄉鎮區錯誤
- 原因：內建鄉鎮區只有 107 個（全台 368），用「最近中心點」換算，抽樣只有 26% 判對
- `@home/shared`：`districts.ts` 補齊 368 鄉鎮區代表點（小數 3 位）；新增 `townBounds.ts` 簡化界線（約 110 KB）與 `districtAt`，`nearestDistrict` 先判斷落在哪個區界內（抽樣 99%），海上或縫隙才用最近代表點
- 資料：內政部國土測繪中心「鄉鎮市區界線」（政府資料開放授權），TGOS 下載被網站拒絕，改用 taiwan-atlas（2021.9.20）的 TopoJSON；`scripts/gen-districts.mjs` 可重產
- 舊的天氣地點 id 全部保留；天氣請求仍只送鄉鎮區代表點（小數 2 位）
- 測試：shared gps.test.ts（368 個、代表點在自己界內、區界附近、海上）；e2e gps-weather.web.js 測試點改在新興區界內（原本 120.301 實際在前金區）
- 未做：定位精度。Android 只開了概略位置（ACCESS_FINE_LOCATION 在 blockedPermissions），要更準需改權限與隱私權政策，待擁有者決定

## 2026-12-12：帶寵物出門找不到寵物
- `ar.ts`：`arLost`（畫面外時邊緣位置、箭頭角度、方位文字：左邊／右邊／左後方／右後方／上面／腳邊）、`arRecallFrom`
- `pet-ar.tsx`：邊緣箭頭（Animated 跟著轉手機移動）、提示列顯示方位；點箭頭叫回來（從那一側跑到畫面中間偏下，共用走路動畫 `walkBetween`）
- 不做「自動跟上」（擁有者決定先試箭頭）
- 單元測試 `pet.test.ts`；網頁版沒有轉動感測，箭頭只能實機測

## 2026-12-13：強制險過期警示、車輛停用（#165-B）
- `@home/shared`：`compulsoryLapse`、`lapseReminderDay`（當天、每 3 天、30 天後每週）；車輛 `retired`／`retiredAt`、`isActiveVehicle`、`RETIRED_LABEL`；強制險過期不出建議卡
- App：`activeVehicles`、`compulsoryLapses`、`lapseHint`；`mutations.retireVehicle`／`reactivateVehicle`（可復原）；通知 `veh:lapse:*` 取代同一張強制險的到期提醒；首頁置頂 `VehicleLapseCards`（續保、左滑已出售／不再使用）；保險頁 `?vehicle=&renew=` 直接開續保表單；預約表單提示；車輛編輯可停用、總覽「恢復使用」；停用的車不出現在調配、助手、首頁摘要、歷程到期項目
- 單元測試 shared／app `vehicle165.test.ts`；e2e `vehicle.web.js`

## 2026-12-13：用餐統計沒有成員加入時預設不開
- `@home/shared`：`MealSettings.enabled`（null＝自動）、`mealStatsEnabled`（沒設定時成員 >1 才開）
- App：`mealStatsOn`；首頁用餐卡、用餐提醒、改變回覆通知、用餐建議都依開關；吃飯頁未開啟時顯示說明與「開啟用餐統計」（管理者）；用餐設定加開關；臨時統計不受影響
- #95 親友圈後續（贈送、徵求、合購）擁有者決定不做，issue 關閉

## 2026-12-13：家庭訊息（#104-A）
- `@home/shared`：`messages.ts`（對話、未讀、已讀、推播）、`sync/messageSeal.ts`（私訊逐裝置封裝 `sealDirect`／`openDirect`、`directRecipients`、`trustedMessageSender`）
- App：`/messages`（對話清單、對話、附上物品或行程、長按收回）、首頁頁首 `MessageButton`；`mutations.sendMessage`／`retractMessage`／`markThreadRead`；`session.sealDirect`／`openDirect`（解開的只在記憶體）；`PushScheduler` 新訊息推播
- 文件：sync-design §4.6.1、security §15、data-model §11.1、handoff
- 單元測試 shared／app `messages.test.ts`；e2e `messages.web.js`

## 2026-12-13：寵物動作與轉場
- 進化動畫：蓄力、白色剪影在新舊大小間閃爍、最亮時換外型、星星爆開（`@home/shared` `petEvolveShape`、`PET_STAGE_K`；舞台濾鏡 `#evo`）；修正 App 先送新階段導致進化前外型從沒出現（`celebrate` 帶 `from`）
- 換場景、自動時段：舊背景複製一份淡出 0.8 秒（複製品內 id 改名避免取到新漸層）；自動時段只在時段變了才重畫
- 換配件彈一下冒煙；睡覺先走到床邊再躺下（示範手勢時不走）
- 單元測試 shared `petEvolve.test.ts`；e2e `pet.web.js` 通過


## 2026-12-14：左滑提示改用卡片外型
- SwipeRow 卡片右側加握把（兩條淡色直線）與錯開的疊層，開始滑動疊層淡出、展開時動作區貼齊卡片；所有左滑清單一次套用（含原本沒有提示的計畫、存錢目標、生活設定、菜色、用電、計時器）
- 拿掉所有「向左滑可…」文字提示與 SwipeHint；物品清單保留「−」「＋」用法說明
- 調查清單：只有發起人或管理者看到可左滑的卡片（握把與疊層），其他人是一般卡片

## 2026-12-14：安全設定頁精簡說明文字
- Section 新增 `hint`：固定說明收在標題旁的資訊圖示，點了才展開；狀態類文字（使用中、最近一次變更、錯誤）照常顯示
- 安全設定頁的安全等級、家庭規則、同步簽章、App 鎖、模組上鎖、錯誤紀錄、換手機改用 `hint`，預設少了 8 段說明
- 原本列的「六個清單補 SwipeRow」查證後已經都有，不用改

## 2026-12-14：剩餘優化項目
- 長按：自己的訊息旁加「收回」圖示、來人按鈕加麥克風角標，拿掉行事曆長按文字說明
- 物品清單改用 FlatList（只畫看得到的部分）
- 9 個開關補 accessibilityLabel（只有圖示的按鈕原本都有名稱）
- session.tsx 拆出 sessionTypes.ts（對外型別）與 useKeyShares.ts（#93 金鑰分享）；家庭規則區塊與換金鑰流程互相依賴，暫不拆
- 修正：SwipeRow 卡片加 `userSelect: 'none'`，網頁版拖過換行文字會選取文字並中斷滑動（household-key-rotate e2e 抓到）
- e2e 已知失敗（改動前即失敗）：nav.web.js 找不到 tab-transit

## 2026-12-15 寵物正面坐姿外型
- 貓、貓科、獼猴、梅花鹿：前腳改成從胸口直落地面、在中間併攏的腳柱＋腳掌（原本是掛在肚子兩側的小橢圓）；肩膀高度依鼻子位置，圓胖體型不會碰到嘴巴；轉軸在腳柱圓頂，擊掌、洗臉舉腳時黏在肩上
- 後腳往外側擺，身體兩側加大腿弧線（含狗），看得出是坐著
- 賓士、三花等白底品種前腳是白襪、暹羅深色腳掌；穿山甲維持抱胸前腳
- 舞台動作改寫（落地前腳 data-leg）：踩踩＝左右腳輪流抬起；舔毛洗臉＝右前腳斜舉到嘴邊舔、再沿臉頰搓；母雞蹲＝前腳收進胸下；獼猴撿東西前腳彎起；前腳上端不描邊，從胸口長出來
- 待實機：舞台的擊掌、踩踩、洗臉、母雞蹲動作順不順
- 全部動作逐格檢查（12 種習性 × 全部動作，瀏覽器實播截圖）後修正：
  - 狗腳也標記為落地前腳；長前腳往外舉時自動縮短（像彎手肘），不再是直棍
  - 跳、蹦跳、轉圈、撲擊：空中把前腳收到下巴前，不往兩側張開；狗的趴下邀玩前腳往前平放
  - 原地轉圈、兔子扭身：轉到側面保留三成厚度，不會縮成一條線
  - 梅花鹿前後腳改成深色分趾的蹄
  - 白底品種前腳外側加淡灰陰影（白腳在白胸口上看得出來）；石虎前腳加斑點
  - 手指互動（模擬觸控實播）：搔癢時前腳輪流往上踢，不往內交叉；擊掌舉起的前腳不自動縮短；摸頭、洗澡、餵食（拖到嘴邊咬）、丟球（側面追球、撥球）看過正常

## 2026-12-15 #174-C 帶出門丟球叼回
- AR「丟球」：點畫面任一處把球丟過去（拋物線、依深度縮放），寵物跑去叼起、跑回畫面中間放下；可連續丟，20 秒沒丟或按「結束」結束；一輪只記一次照顧
- 舞台新增 `carry` 指令：走路／跑步時把球畫在嘴邊（側面在口鼻前、正面在下巴）
- ar.ts：`arThrowAt`（拋物線）、`arFetchLeg`（一律用跑、0.5～2.5 秒、跨 ±180° 方向正確），有單元測試
- 待實機：轉動手機時球是否固定在地上、跑去叼的路徑與縮放

## 2026-12-15 #111-A 讓手機 AI 使用來人（函式層）
- 查證：`androidx.appfunctions` 1.0.0 已正式版（compileSdk 37、AGP 9.1+，專案相容）；alpha→1.0 API 大改、註冊改由 KSP 產生；結果留言在 issue
- `@home/shared` ai/appFunctions：9 個函式定義、輸入驗證、逐模組授權、最小欄位快照（去金額）、唯讀回答、寫入轉待確認、收件匣重新驗證、AI 存取紀錄（18 個測試）
- App：設定頁 `/phone-ai`、`PhoneAiSync`（資料變動重寫快照、回到前景取收件匣）、「來人」面板顯示手機 AI 待確認、隱私權政策 1.2.6（3.15）、security.md §16
- 原生橋接 `appFnBridge` 先是空殼（supported=false）；111-B 需實機：原生註冊與 Kotlin 回答邏輯

## 2026-12-15 #181 @noble 2.x 遷移
- @noble/hashes、ciphers、curves 一起升到 2.5（shared、app）；import 改 `.js` 子路徑（`sha256`／`sha512`→`sha2.js`、`p256`／`p384`／`p521`→`nist.js`）
- API 差異：ECDSA 簽章與驗證明確帶 `prehash: false, lowS: false`（2.x 預設會再雜湊一次並強制 low-S；安全晶片可能產生 high-S）；DER 改 `Signature.fromBytes(der, 'der')`；`isValidSecretKey`、`randomSecretKey`、`Point.fromBytes`
- 相容回歸 `test/nobleCompat.test.ts`：fixtures/noble-v1.json 由 1.x 以固定亂數產生（同步密文、家庭金鑰 v2／v3、個人帳、金鑰分享、私訊、親友圈、備份 scrypt、PIN、解鎖碼 ed25519、身分與中繼簽章、各雜湊），2.x 逐位元組相同且能解開、驗證
- App Jest 轉譯 `@noble`（2.x 只有 ESM）；shared 仍輸出 CommonJS，Node 需 20.19+（require ESM），engines 改 `>=20.19`
- 驗證：shared 949、app 607、relay 39、tsc、web export；e2e security59、household-key-rotate、key-share、messages
- 需實機：Hermes 載入、同步配對、加密備份還原、Key Attestation、PIN 解鎖

## 2026-12-16 #182 TypeScript 7 與開發工具
- typescript 升到 7.0.2（shared、relay 由 5.6、app 由 6.0），vitest 5.1.2、@testing-library/react-native 14.1.1；型別檢查三個 workspace 無新錯誤
- shared tsconfig 補 `rootDir: "src"`（TS 6 起建置必填，TS5011）
- TS 7 不再提供 JS API：`gen-pet-stage.js` 改用 esbuild（app 明列 devDependency）移除型別；舞台 HTML 重新產生，四段 script 語法檢查通過
- CI 與 APK workflow 建置 shared 改 `npm run build -w @home/shared`（root 的 `npx tsc` 會用到其他套件帶進來的 5.6）
- relay Dockerfile 維持 TS 5.6：TS 7 編譯器放在 optional 平台套件，`--omit=optional` 會裝不到；relay 開發用 ts-node 自帶 5.6
- @types/node 維持 22（與 Node 22 一致），dependabot 忽略 @types/node 大版
- 驗證：shared 949、app 607、relay 39、三個 tsc、web export、e2e pet

## 2026-12-16 #197 寵物天氣與時段反應
- shared `petWeather.ts`：WMO 代碼→舞台天氣、現在這個小時的天氣（台北時間、體感溫度優先）、`resolvePetScene`（auto 換實際天氣＋冷熱）、`petWeatherMoods`、`PET_WEATHER_MOTIONS`；Scene.Weather 加 `auto`（跟著現在）
- App `features/pet/weather.ts`：只讀生活資訊快取（不另外抓網路），生活資訊停用或上鎖時當作沒有天氣；`PetSceneImage` 與寵物頁舞台都先換成實際天氣
- 舞台：躲雨（先走到窩，鳥翅膀遮頭）、抖水、看窗外、撲雪花、聞雪、雪地腳印、喘氣、貼地趴、縮成一團、夢泡泡；動作可串接（`act.next`）
- 新寵物預設天氣維持「晴」（#197 待擁有者決定是否改為「跟著現在」）
- 驗證：shared 955、app 607、tsc、web export、e2e pet 全部通過；舞台天氣動作截圖檢查

## 2026-12-16 #198 寵物成長比例與領養紀念日
- petArt：`PET_STAGE_HEAD`（1.14／1.06／1）放大正面頭的寬高與側面頭倍數，`PET_STAGE_LEG`（0.8／0.9／1）縮短側面腿；轉身頭沿用同一組比例，截圖確認接得起來
- petVitals：`petMilestoneOn`、`petMilestones`（台北日期；滿月、每 100 天、每週年，2/29 平年在 2/28）
- 寵物頁：紀念日當天第一次打開播慶祝（`pet.milestone` 記在裝置）、提示列「今天是◯◯來家裡 1 週年！」、蛋糕小圖示；紀念冊列出陪伴中的紀念日；今天頁卡片文字
- 紀念日推播、幼體設計稿：#198 待擁有者決定，這版不推播
- 驗證：shared 963、app 607、tsc、web export、e2e pet 全部通過

## 2026-12-16 #199 寵物對家事的即時反應
- shared `petReact.ts`：寫入→反應（待辦／採購／丟棄／保養，同一次只取一個）、5 分鐘節流、最多累積 3 件
- App：session commit 呼叫 `recordPetReact`（只在記憶體）；寵物頁打開補播、開著即時播（模組停用或上鎖不播）；今天頁卡片只讓寵物跳（`petCardSvg` 新增 dy，背景不動）
- 舞台：`react` 指令（跑到中間後跳、購物袋、皺鼻子、歪頭），動作串接沿用 `act.next`
- 家人做的家事不反應（#199 待擁有者決定）
- 驗證：shared 967、app 610、tsc、web export、e2e pet、today 通過；舞台反應截圖檢查

## 2026-12-16 #200 家人寵物串門子與狀態推播
- shared `petPush.ts`：`petForecast`（沒人照顧時的生病、病倒時間，每 3 小時粗找再逐小時細找）、`petPushes`（自己的生病／病倒／剩 6 小時，家人的病倒／剩 6 小時；72 小時內、12 小時節流、勿擾）
- App：PushScheduler 加入寵物推播（key `pet:` 開頭，模組 pet 上鎖時遮蔽內容）；通知設定新增「電子寵物」卡（裝置設定，改變後重排）
- 舞台：`friend` 指令，第二隻寵物（正面坐、側面走、趴著）由畫面邊走進來，隨機一起聞、跳、追、休息；寵物頁「找朋友來玩」BottomSheet 與「送回家」
- 驗證：shared 973、app 610、tsc、web export、e2e pet 通過；串門子流程截圖檢查

## 2026-12-16 #201 寵物個性與親近的家人
- shared `petPersona.ts`：`petPersona`（id 雜湊）、`PET_PERSONAS`、`PET_PERSONA_IDLE`、`petCloseMember`（14 天內照顧最多）
- 舞台：`personaIdle` 加入待機池；`snuggle` 指令（翻肚＋愛心）
- App：寵物頁顯示個性與「最常陪牠的是◯◯」，最親近的家人摸頭有效時撒嬌；自訂畫面顯示個性說明
- 驗證：shared 個性測試、app 610、tsc、web export、e2e pet 通過

## 2026-12-16 #202 散步日記卡
- `places.ts`：`PetPlace` 加 `minutes?`／`balls?`（舊資料相容）、合併取較大；`petDiary`／`petDiaryDay`（月份分組、同日合併、貼紙）
- `PetDiary.tsx`：日記卡（可截圖存相簿）與寵物頁日記清單；`/pet-ar` 結束散步後顯示卡片並寫入當天地點
- 驗證：app 單元測試（含 petDiary）、tsc、web export、e2e pet（記下地點→寵物頁日記）通過；實機待測：計步、日記卡存圖

## 2026-12-16 #204～#211 電子寵物第三批
- #204 寵物提醒家事（`petNag`、`petNagCandidates`、`pet.nag`）；#205 照顧時間軸（`petTimeline`）；#206 作息與勿擾（`petRoutine`、舞台 routine）；#207 節日裝扮（`petFestival`、`petFestivalSvg`）
- #208 小遊戲躲貓貓、接零食（舞台 `game` 指令、`petGame`）；#209 收集冊（`petCollection`）；#210 桌面小工具 PetStatus（`petWidgetView`、預覽圖）；#211 無障礙描述（`petA11y`）
- 驗證：shared 995、app 617、tsc、web export、e2e pet／today 通過；舞台節日擺設與小遊戲截圖檢查
- 實機待測：桌面小工具（需 prebuild）、TalkBack、勿擾時段睡覺、節日裝扮、小遊戲手感

## 2026-12-16 #213～#221 介面檢討與統一
- #213 手機條碼頁跟隨深淺色主題，只有條碼卡維持白底；#214 模組頁首標題與日期不縮，家庭名稱、同步狀態空間不夠時省略
- #215 `fabClearance(t)` 統一有 Fab 頁面的底部留白；#216 返回頁與模組頁頁首距上緣 24px（22 頁修正）
- #217 有 Fab 的頁面空白狀態不再放新增按鈕；#218 生活資訊分頁標題用分類名稱（5 項以上依規格維持 Chip 列）
- #219 新元件 `HeaderAction`（圖示＋短文字）：物品、採購頁首最多 2 個，家庭計劃捷徑移到頁內；#220 通知時間與提前天數失焦即存、可復原；#221 SwipeRow 移除握把線、空白提示靠上
- 規則寫進 design/brand.md 與 Fab、EmptyState、SwipeRow README
- 驗證：app 617、tsc、web export、e2e 新增 layout（全部通過）、anniversary、calendar-sync、life、life-more、modules、plan-push、poll、contacts、today、nav、m6（修正過時的低庫存導頁步驟）通過、m2（改為完成採購後進詳情頁的新流程）

## 2026-12-16 #223～#226 便條紙風格
- 品牌改為便條紙基調、每個模組一種紙（擁有者從三種提案選定）：倉管便條＋磁鐵、家計簿收據、家庭計劃線圈記事本、車輛吊牌、生活資訊剪報、寵物拍立得
- #223 tokens：暖白 `bg`、紙張色（含深色）、`shadow-paper`、`pet` 主色、手寫字級 hand-*；字體 LXGW WenKai TC（OFL）常用字子集 3.9 MB（Big5 常用字＋App 內用字，約 6,000 字），expo-font 執行期載入、缺字退回系統字體；授權清單加入打包字型（`BUNDLED_ASSETS`）
- #224 brand.md「便條紙風格」章節、Paper README／preview；HeroCard 標註由 Paper 取代
- #225 `Paper`／`PaperText` 元件（6 種變體、減少動態效果或大字時不歪斜）；SwipeRow 左側模組色條
- #226 六個模組首頁套用主紙；寵物頁改用寵物主色
- 驗證：app 622、tsc、web export、深淺色截圖；e2e layout、life、life-icons、life-more、bills、calendar、plan-push、m6、nav、modules、pet、vehicle 通過；m1、m3 為舊架構過時腳本（需 API 伺服器／已移除的發票提示），與本次無關

## 2026-12-17 整理過時 e2e
- 刪除 `e2e/m1.web.js`：本機優先之前的帳號＋API 伺服器流程（`/register`、localhost:3000），已無法執行；離線新增與家人同步由 relay.web.js、local.web.js 涵蓋，效期與保固由 due.web.js 涵蓋
- 更新 `e2e/m3.web.js`（條碼入庫／用掉、掃發票配對、重複發票、同賣方自動配對）：存發票後改為進入採購詳情頁、提示列「已完成採購・…」；發票日期改用今天；改成逐項檢查並在失敗時回傳非 0（通過）

## 2026-12-17 寵物背景與配件優化、自己設計
- 配件：側面（走路、帶出門）的配件改成與正面同色同造型（原本全變粉紅、領結幾乎看不到）；小花加大加葉子；領結、圍巾加細節。新增鈴鐺、圓眼鏡、毛線帽、小皇冠；聖誕節日配件改為毛線帽
- 自己設計：配件顏色可自選（8 色，自訂畫面「配件顏色」）；傢俱新增地墊、玩具箱、坐墊、沙發、貓跳台、魚缸、鞦韆；擺設可左右移動、放回原位（「擺設」分頁的「擺放位置」），窩移了之後睡覺會走過去
- 背景：海邊夜晚燈塔光束改成漸淡的光，不再是灰色色塊
- 驗證：shared 1003、app 622、tsc、web export；e2e pet 通過（新增配件顏色、擺設移動、舞台位置檢查）
- 加細節：傢俱都有地面陰影；沙發縫線與抱枕、貓跳台劍麻繩紋與小屋、魚缸底砂與兩條魚、玩具箱木紋與骨頭、地墊菱形花紋與流蘇、坐墊流蘇；窩、碗、盆栽、路燈也加細節。夜晚魚缸亮燈、路燈照亮地面；鞦韆與貓跳台玩具輕晃、魚缸冒泡（開「移除動畫」時停）。小皇冠加寶石；側面派對帽依頭的大小縮放
- 再加元素：配件蝴蝶結髮夾、領巾、耳機、草帽（皆可換色）；傢俱小書櫃、氣球、帳篷、戲水池、小鋼琴（皆可移動）
- 再加元素（二）：配件領帶、太陽眼鏡、廚師帽、天使光環；傢俱信箱、長椅、落地鐘（鐘擺會擺）、吊床（會晃）、望遠鏡（星星閃爍）

## 安全性檢查與修復（2026-12-17）
- 範圍：同步中繼（全部端點、WebSocket、配對網頁）、App 的 WebView／iframe、外部連結、深層連結、金鑰儲存、CI 權限、npm audit
- 中繼修復：WebSocket 訊息上限 1 KB（原預設 100 MB，登入後可吃光記憶體）；權杖不是字串或過長回 400（原本會讓伺服器出錯）；格式錯誤的 JSON 回 400 且不寫錯誤紀錄（避免灌爆紀錄）；版本向量只取非負整數、拒絕非物件、不汙染原型；批次清單項目必須是物件；回應加 nosniff、no-store；舊權杖期限改用同一個時鐘。新增 relay/test/hardening.test.ts
- 相依套件：terser 更新到 5.51.4（sourcemap 洩漏原始碼）。css-what（react-native-svg 內，只解析 App 自己產生的 SVG）、glob／minimatch（jest、expo 建置工具）目前沒有不破壞相容的修正版，暫不處理
- 已確認無需修改：寵物舞台 WebView 只載入內嵌 HTML、資料跳脫 `<`；網頁 iframe sandbox 且驗證訊息來源；深層連結拒絕金鑰類參數；召回公告網址只接受 http(s)；聯絡人連結只產生 tel／sms／mailto 與指定網域；設定網頁只限區網並擋 DNS rebinding；CI 權限最小化
- 建議（未改）：中繼 Docker 映像以 root 執行；改成非 root 需處理既有 /data 權限，留待之後

## 隱私權政策 1.2.7（2026-12-18）
- 依 PR #229 同步文字：3.13 寵物同步內容補「配件與配件顏色、擺設與擺放位置」；3.12 補自架中繼 0.3.1 起直接拒絕格式不正確的請求、不寫進錯誤紀錄；中繼版本升到 0.3.1（PR #229 的安全強化，App 會提示更新）
- 小版號更新，沒有新增收集資料或分享對象，不觸發重新同意（reconsent 維持 1.2.0）；服務條款不需修改

## 法律文件頁版面（2026-12-18）
- 服務條款、隱私權政策：拿掉本文重複的「# 標題」與「版本…生效日期」（頁首已顯示）；開頭的「X.Y.Z 更新」段落收成「這一版更新」卡片，過去的更新按「看過去的更新（N）」展開；新增目錄（二級章節），點了跳到該章節（點擊時才量位置，展開更新紀錄後仍準確）
- 新增 `app/src/features/legalBody.ts`（splitLegalBody）與單元測試；Screen 新增 `scrollRef`；e2e legal 增加 5 項（36 項通過）
- 文件來源（app/assets/legal）不變，程式授權頁不變

## 2026-12-18 #232～#237 介面檢討（二）
- #232 今天頁首有日期時不顯示家庭名稱（模組選單標題看得到），同步狀態只留圓點，點了用提示列說明（`SyncStatus compact`）
- #233 家庭計劃：成員篩選與月曆／清單切換併成一排，390×844 月份標題約在 249px
- #234 家計簿總覽、固定支出的「家庭共用／我的個人帳」改用 Chip（`LedgerScope`），分頁下方只剩一條分段切換
- #235 報表近 6 個月都沒有支出時收起長條圖與支出分布，只顯示空白提示
- #236 固定支出總額卡改用收據紙（`Paper receipt`），與總覽一致
- #237 空白提示統一為「狀態。例：…。按右下 ＋ 新增。」，寫進 EmptyState README；SegmentedControl README 補「頁內不疊第二條分段切換」
- 驗證：app 626、tsc、web export、深淺色截圖；e2e layout（新增 6 項檢查）、today、calendar、bills、modules、anniversary、poll、plan-push、m2、personal-key、nav 通過
- relay 開發指令修復：relay 已升到 TypeScript 7（沒有 JS API），ts-node 會在啟動時出錯；`npm run dev -w relay` 改為先 tsc 編譯再執行 `dist/main.js`，移除 ts-node；`npm start -w relay` 原本指到 `dist/server.js`（只匯出、不會啟動），改為 `dist/main.js`（與 Dockerfile 相同）

## 2026-12-18 #239～#242 介面檢討（三）
- #239 新元件 `Toggle`：開啟時軌道與圓鈕跟著模組主色、關閉為中性色；全 App 44 處 `Switch` 換成 Toggle，規則測試禁止直接用 `Switch`
- #240 儲蓄目標顏色選項加色塊（`Chip swatch`），加「顏色」標題與 radiogroup
- #241 我的菜色、新設備耗電評估、帶寵物出門改用 EmptyState；新增入口統一虛線主色按鈕（新元件 `DashedAction`）
- #242 新增固定支出：範本收成「從範本選」一列（選了自動收合並帶入），名稱與週期在第一屏
- 驗證：app 627、tsc、web export、深淺色截圖；e2e layout（新增 7 項）、bills（改為先展開範本）、tools、pet、m4、calendar-sync、anniversary 通過

## 2026-12-19 #244～#246 介面檢討（四）
- #244 車輛統計近 6 個月沒有花費時收起「每月花費」長條圖與圖例，改顯示空白提示
- #245 預算頁分類旁顯示「本月已花 NT$ …」，參考值改為「建議 NT$ …（前 3 個月平均）」／「前 3 個月沒有支出」（`budgetRowHint`，有單元測試）
- #246 車輛吊牌圓孔改成粗邊金屬圈＋綁繩，不再像沒勾選的單選鈕；Paper README、preview 同步
- 驗證：app 629、tsc、web export、深淺色截圖；e2e layout（預算說明）、vehicle（吊牌綁繩、統計空白）、bills、records 通過

## 2026-12-19 模組外掛化（一）issue 248
- shared：`ModuleManifest`（加 icon、entities）、`CORE_ENTITIES`、`entityModule`、`checkModuleRegistry`＋測試
- app：`src/modules/types.ts`（AppModule／ModuleUi）、`registry.ts`、`ui.ts`、`builtin.ts`（倉管、家計簿、計劃、車輛、生活資訊的相容定義，issue 250 搬遷後刪除）
- 電子寵物搬進 `src/modules/pet/`（components、data、screens、module.ts、ui.tsx、widget.ts）；`app/pet.tsx`、`pet-ar.tsx` 只轉出畫面
- 核心改讀註冊表：模組入口、路由區域（_layout READY_AREAS、moduleLock）、模組選單摘要與子頁、圖示、模組色（寵物改用寵物色）、首頁卡片、通知設定、推播排程與遮蔽、桌面小工具資料（`WidgetData.modules`）
- 規則測試：核心不可引用 modules/pet 或用 'pet' 判斷（例外：mutations.ts 待 issue 249）
- 驗證：app 635 測試、tsc、web 匯出；e2e pet、modules、today、nav、layout

## 2026-12-19 模組外掛化（二）issue 249
- `data/mutationKit.ts`：Mutation 與 create／patch／del／restore、withOperation；`data/mutations.ts` 改用
- 寵物寫入搬到 `modules/pet/mutations.ts`（`petMutations`）；成員移除改走模組 `onMemberRemoved` 掛勾
- AppModule 新增 `onlineNames`（線上 AI 可附帶的名稱，預設不送）、`assistHelp`；`understand` 的 hideItems／hideVehicles 改成 `hidden`（上鎖模組集合）
- 助手：意圖所屬模組停用時不回應（`disabledModuleReply`）；shared `IntentModule = ModuleKey`、`helpText` 可帶模組說明（`DEFAULT_HELP_LINES`）
- 測試：寫入的資料表都已登記、模組只寫自己的資料表、核心不寫已搬遷模組的資料表；掛勾、線上範圍、停用不回應、說明；shared 意圖模組都在註冊表
- 驗證：app 642、shared 1010 測試、tsc、web 匯出；e2e pet、records、m4、modules、intents、lairen、module-lock、no-leak、household-key-rotate

## 2026-12-19 模組外掛化（三）issue 250
- 倉管、家計簿、家庭計劃、車輛、生活資訊搬進 `src/modules/<key>/`（100 項；36 個路由檔改成只轉出畫面）；`modules/builtin.ts` 刪除，各模組有 `module.ts`、`ui.tsx`
- 寫入拆分：`data/coreMutations.ts`（家庭、成員、金鑰、通知、訊息、通訊錄、載具）＋各模組 `mutations.ts`；`modules/mutations.ts` 用 Proxy 彙整，呼叫端 `mutations.xxx` 不變
- 新擴充點：`Background`、`onAppReady`、`HomeAlert`、`useSections`、`sectionPages`、`sectionChips`、`onHouseholdCreated`；_layout、首頁、頁首、建立家庭不再寫死模組
- shared 清單加 `uses`（模組依賴）與檢查；`DEFAULT_ACCENT`
- 規則測試：核心只用 registry／ui／types／mutations（INTEGRATION 白名單註明原因）、核心不用模組 key 字串、模組只引用 uses 的模組、模組只寫自己或 uses 模組的資料表、核心不寫模組資料表、寫入方法不重複
- 驗證：app 646、shared 1010、tsc、web 匯出；e2e 40 支通過（layout、today、modules、vehicle、bills、calendar、records、tools、pet、life、life-more、nav、onboarding、meal、poll、anniversary、circle、usedup、quick-record、invoice-match、plan-push、calendar-sync、m2、m3、m5、m6、contacts、messages、deeplink、due、intents、lairen、module-lock、persona、phone-ai、feedback、gps-weather、no-leak、personal-key、storage-secrets、photo-library）；guides、legal、support 在 main 也失敗（既有，與本次無關）
- 注意：自帶伺服器的 e2e 預設讀 `app/dist`（舊版），要設 `E2E_DIST` 指到這次的 web 匯出

## 2026-12-19 模組外掛化（四）issue 251
- 腳手架 `npm run new-module -- <key> --name 名稱 [--accent 既有模組色] [--dev-only] [--dry-run]`（`scripts/new-module.js`）：產生模組資料夾、路由檔、單元測試、e2e 範本，並在 shared 清單與 App 三個註冊表的 `new-module:` 標記處登記；沒給 `--accent` 時新增模組色並重產 tokens
- shared：`devOnly`、`setDevModules`、`isModuleOpen`；建立家庭、模組設定、首次設定改用 `isModuleOpen`
- 範例模組 `modules/sample`（腳手架產物，只在開發版）：清單、新增 BottomSheet、左滑刪除可復原、今天頁卡片
- 文件：`CONTRIBUTING.md`（授權、DCO、流程）、`docs/module-guide.md`、README 開發者段落與架構圖、CLAUDE.md 連結、`.github` issue／PR 範本
- 驗證：app 649、shared 1010、tsc、web 匯出；腳手架另以不帶 accent 的模組試產生（tsc、測試通過後丟棄）；e2e sample（`EXPO_PUBLIC_DEV_MODULES=1` 匯出）、modules、onboarding、layout、today 通過；正式版不出現範例模組
- 未做：AI 意圖（NavTarget 仍是 shared 固定清單）與 AppFunctions 尚未開放模組註冊，之後另開 issue


## 2026-12-20 中繼權杖證明取代權杖 #253
- 中繼 0.4.0：`/health` 宣告 `features: ["token-proof"]`；簽章請求可不帶 `Authorization`，改帶 `X-Lairen-Proof`＝HMAC-SHA256(SHA-256(權杖), 簽章字串)（WebSocket 查詢字串 `proof`）；舊權杖雜湊算出的證明只能讀；登記家庭、換權杖、親友圈唯讀權杖接受 `tokenHash`；舊版 App 照舊送權杖
- shared：`relayTokenHash`、`relayTokenProof`、`RelaySigner.proof`、`parseRelayHealth().proof`；relayTransport／circleChannel／relayWsUrl 在 proof 時不送權杖本身
- App：`relaySupportsProof`（/health，結果放記憶體）；設定中繼時只送雜湊，第一台裝置登記後自動開啟「只接受簽章」（決定 C；已在使用的家庭不自動開）；http 提示文字更新
- 移除成員或裝置：中繼公鑰改成退役 30 天只能讀（被移除的裝置仍收得到移除紀錄並停止同步）；舊權杖期間重送自己的登記只當確認；`meta.json` 原子寫入（修同時讀寫偶爾回 unauthorized）；App 身分金鑰建立改成單一進行（設定中繼與背景同步同時建立會產生兩把）；即時通知在簽章就緒前不以權杖連線
- 隱私權政策 1.2.8（3.12 補權杖證明與移除裝置公鑰保留 30 天；小版號不需重新同意）；中繼升 0.4.0（Docker 映像需重新建置發布）
- e2e：relay-sign 檢查請求與 WebSocket 都沒有權杖本身；新增 e2e/lib/approve.js（加入時待核准就由家人核准），套用到使用中繼的 11 支；rotate 改成每人各自產生邀請碼（邀請碼只能用一次）
- 文件：relay/README.md（權杖證明、沒有網域與憑證的做法比較表、NAS 免費網域、DuckDNS＋Caddy DNS 驗證）、docs/nas-relay.md、docs/security.md §14.2、docs/sync-design.md §4.3
- 驗證：relay 56（新增 proof.test.ts 10 項）、shared 1011、app 651、tsc、check:secrets；e2e relay-sign（連跑 5 次）、household-key-rotate（3 次）、rotate、relay、personal-key、personal-key-rotate、key-share、contacts、m2、vehicle、poll、meal、messages、circle、nas-pair、no-leak、storage-secrets、security57、security59
- 待實機：Android 在家 http 中繼同步與即時通知、最高等級（安全晶片簽章）、新版 App＋舊版中繼、舊版 App＋新版中繼、新家庭加入第二台裝置的核准流程、Synology／QNAP 免費網域與 DuckDNS 步驟

## 2026-12-20 寵物配件 50 個與八種個性
- 新增 packages/shared/src/petAccArt.ts：50 個配件依位置（頭頂、漂浮、耳邊、眼部、頸部）只畫一次，正面、側面套錨點；舞台產生器把它包進 stageHtml
- 個性 5 → 8 種（好奇、害羞、愛現），5/8 的舊寵物個性不變；每種個性 4 個動作各有動作細節台詞、最愛配件與擺設；舞台：換上最愛配件冒愛心說話、待機走向最愛擺設
- 自訂畫面標示「（最愛）」與最愛清單
- 配件美術加細節：共用漸層立體感（顏色由 tokens 混出）、反光、投影、縫線、毛絨邊、葉脈、寶石切面；鍊條、珠子反光、項圈縫線
- 測試：shared 1017、App 651（新增 petPersona8）、e2e pet.web.js 全過
- 待實機：Android 舞台上新配件的外觀與動作台詞頻率

## 2026-12-20 背景裝置 30 種與傢俱 30 種
- 新增 packages/shared/src/petPropArt.ts：背景裝置（室外 25、室內牆面 3、兩者皆可 2）畫在場景各層，隨季節、下雪、夜晚變化；傢俱 30 種畫在擺設層、可左右移動
- 舞台打包（gen-pet-stage）一併包進 petPropArt；新增 `.spin` 動畫（風車、電風扇），減少動態時停止
- 自訂畫面擺設分成「傢俱與玩具」「背景裝置」兩組；室外／室內限定的背景裝置預覽換成看得到的場景
- 測試：shared 1026（新增 petPropArt.test）、App 651、tsc、e2e pet.web.js 全過
- 待實機：Android 舞台上背景裝置與傢俱的外觀、風車與電風扇轉動、多個擺設重疊時的觀感


## 2026-12-21：AI 助手補新功能意圖
- 新意圖 `shopping_add` 加入採購清單（「記得買牛奶」「要買衛生紙兩包」「把洗衣精加到採購清單」「醬油快沒了」），沿用加入採購確認卡；「買了…元」仍是記採購
- 新意圖 `todo` 新增待辦（「提醒我倒垃圾」「別忘了明天收包裹」「待辦：換床單」），新確認卡「新增待辦」，確認後寫入家庭計劃待辦（沒說日期預設今天，可選重複）；有幾點仍是行程，「提醒我 10 分鐘」仍是計時
- 開畫面新增：電子寵物、吃飯、目標、出席調查、紀念日、固定支出、車輛保險、小工具、掃描、我的裝置（「去吃飯」不算開畫面）
- 快速指令加「新增待辦」；說明文字補上加入採購、待辦與寵物；線上模型與 Gemini PoC 的 schema、提示同步
- 測試：shared 1039、App 655、tsc 全過
- 待實機：本機 Gemini Nano 對新意圖的判斷準確度

## 2026-12-21：AI 助手存錢目標與中文金額
- 新意圖 `goal` 存錢目標：存入（「存 500 到旅遊基金」「日本旅遊存了三千」）、新增（「新增存錢目標 換車 30萬 明年底」「三個月內存到 2萬 買手機」）、問進度（「旅遊基金存多少了」「買車還差多少」）
- 存入、新增產生確認卡（存入目標、新增存錢目標），確認後才寫入；存入同時記家計簿儲蓄轉帳，多個目標沒說名稱要選；問進度直接回答已存、還差、每月約存
- 目標日說法：年底、明年 6 月、2027/6、6 月底、半年後；沒說預設一年後
- 內建規則看得懂中文金額（「午餐一百二」「薪水五萬二」「花了一千八」）；「十二點」「兩包」「千萬別忘了」不受影響
- 日期說法補強：大前天、下個月 5 號、月底（前）、只說下週（＝下週一）；句尾兩位數中文金額（「早餐八十五」）；「提醒我繳費」不再被當成帳單名稱
- 口語補強：「幫我記午餐 120」是記一筆（不是待辦）、「每週三倒垃圾」標題不殘留「每」、「後天去全聯買雞蛋」是加入採購、「從採購清單刪掉」開採購清單、「牛奶快過期了」查庫存（不是丟棄）、「這個月存了多少」回答全部目標
- 快速指令加「存錢」；說明文字、線上模型與 Gemini PoC 的 schema、提示同步
- 測試：shared 1055、App 658、tsc、e2e intents.web.js（新增存錢目標、待辦、加入採購步驟）全過
- Gemini PoC 測試集 18 → 24 題（新增中文金額、加入採購、待辦、存錢目標各句），內建規則全對
- 待實機：PoC「批次」分頁跑 24 題，看 Gemini Nano 對新意圖的判斷（確認卡外觀已在網頁版確認）

## 2026-12-21：沒有 AI 模型時的助手
- 物品同義說法約 80 組（`ITEM_ALIASES`）：紙類清潔、個人清潔、嬰幼兒寵物、食品飲料調味、家用雜貨（面紙↔衛生紙、鮮乳↔牛奶、豆腐砂↔貓砂、沙拉油↔食用油、濾芯↔濾心…）；單字（米、鹽、糖、麵）限制前後文，「米粉」「糖果」不會誤判；說得越長越準，「尿布墊」對寵物尿布墊不對尿布，內建規則與確認卡比對家裡物品都適用
- 動詞同義說法（`VERB_ALIASES`，解析前統一）：購入／網購了→買了、添購→買、用光／見底了→用完了（「快見底」仍是加入採購）、扔掉／報廢／酸掉→丟棄、清理好了→清洗好了、報修→找師傅修、繳交→繳、致電／聯絡→打給、叫我／通知我→提醒我、出借給→借給、剩餘→還剩多少、攢了／存進→存
- 看不懂時提出建議說法（`ruleSuggestions`）：依句中的物品、金額、日期改寫（「面紙」→「衛生紙還剩多少／記得買衛生紙／衛生紙用完了」、「衛生紙 200」→「買了衛生紙 200 元」），每句都再用內建規則驗證有把握才列，沒有時用字面最像的例句；顯示成快速回覆，點了直接送出
- 測試：shared 1058、App 659、tsc、e2e intents.web.js 全過
- 名詞同義說法再擴充：蔬果肉品台灣說法（土豆＝花生、洋芋＝馬鈴薯、包心菜＝高麗菜、起士＝起司…，單字「蔥」「蒜」限制前後文）；商店統一名稱（`STORE_ALIASES`：全聯福利中心→全聯、Costco→好市多、小七→7-11，「OK繃」不算 OK 超商）；帳單統一名稱（`BILL_ALIASES`：台電→電費、寬頻→網路費、租金→房租、卡費→信用卡費）；家計簿分類詞（火鍋、消夜、台鐵、YouBike、健身房、Spotify、牙醫、有線電視…）；通訊錄稱謂（`CONTACT_ALIASES`：老媽→媽媽、先生→老公、警衛室→管理室）
- 測試：shared 1063、App 659、tsc 全過
- 再擴充：物品加藥品保健（普拿疼→退燒藥）、文具雜項、飲料零食乾貨、調味料、寵物嬰兒用品（主食罐→貓罐頭），共約 170 組；商店加小北、特力屋、無印、大創、PChome…（好事多→好市多）；帳單加房屋稅、補習費、串流訂閱、雲端空間；口語動詞加敗了／下單了→買了、沒了／空了→用完了、沒了嗎／還有嗎→還剩多少、發臭→壞掉、拿去修→送修、交了…費→繳了、打個電話給→打給、幫我記住→提醒我；「記一筆」不會對到原子筆
- 測試：shared 1064、App 659、tsc 全過

## 2026-12-21：助手追問（缺什麼就問一句）
- 缺必要欄位不再直接出空白確認卡：先追問一句並附快速回覆（`followUpFor`，@home/shared ai/followUp）：「買了衛生紙」→「衛生紙花了多少錢？」、「牛奶用了」→「用了多少？（1／全部用完）」、「繳電費」→「已經繳了，還是要設定提醒？」、「打給」→「要打給誰？（通訊錄名字）」
- 只說片段也先猜意圖再追問（`fragmentIntent`）：午餐、繳費、打給、存錢、提醒我、明天、買了、記帳
- 下一句補上那一格（`fillFollowUp`）：先照答案形狀填（金額、數量、選項、名稱）；本身是完整新指令就當新指令；和原句合起來再解析（「明天」＋「下午三點看牙醫」→ 行程）；「不用填」直接出卡、「算了」取消；還缺別的再問，最多 3 次；追問 10 分鐘後失效
- 只用內建規則補欄位，不呼叫模型；模組沒開不追問；上鎖模組先要求解鎖；寫入仍要按確認卡
- 測試：shared 1070、App 663、tsc、e2e intents.web.js（午餐→一百二、繳費→點電費→算了）全過

## 2026-12-21：助手對話優化（查詢問句、接續、改卡片、一句多筆）
- 修正查詢問句被當成寫入：「今天要做什麼」「明天有什麼行程」不再出行程卡、「電費繳了沒」不再記成已繳、「車子什麼時候保養」不再出保養卡、「這個月花了多少」不再當查庫存；改開對應畫面（行程、待辦、採購清單、固定支出、車輛、物品、快到期、報表）
- 更多說法：物品＋金額直接記採購（「牛奶 2 瓶 130」「全聯 衛生紙 199」）；「媽媽給紅包」「還我 500」算收入；「幫我設 10 分鐘」「10 分鐘後叫我」計時
- 對話輔助（`ai/intentTalk`，App `data/assistantTalk.ts`，只讀本機資料）：
  - 閒聊：謝謝、你好、掰掰、你會做什麼 → 友善回覆，不說「沒有聽懂」
  - 接續上一句：「衛生紙還剩多少」→「那牛奶呢？」；「今天會下雨嗎」→「明天呢？」
  - 改上一張還沒確認的卡片：「改成 150」「日期改昨天」「數量改 3 瓶」；「剛剛那筆取消」
  - 一句多筆：「買了牛奶 65 和雞蛋 80」「午餐 120 晚餐 200」「記得買牛奶和雞蛋」拆成多張卡（每筆都有把握才拆，共用店名、日期、動詞）
  - 直接回答：「這個月花了多少」（共用帳合計與前三分類，不含個人帳）、「什麼快過期」（7 天內）、「什麼快用完」、「冰箱有什麼」；家計簿或倉管上鎖時先要求解鎖
- 測試：shared 1078、App 666、tsc、e2e intents.web.js 全過

## 2026-12-21：帶寵物出門（AR）貼地優化
- 只能站在地上：點到地平線以上改放到遠處地面（`arGroundAnchor`），提示一次；放下、走過去、丟球、叫回來都適用
- 大小上下限：0.18～1.1 倍畫面寬（原本「大」＋很近會到 1.7 倍）
- 腳底影子：橢圓、跟著遠近縮放、越遠越淡（只用 tokens 的 ink＋透明度）
- App 切到背景時關相機與轉動感測，回來再開（省電）
- 測試：App 667（pet.test.ts 新增貼地、大小、影子）、tsc、e2e pet.web.js 全過；待實機（handoff「電子寵物」）
- 側傾修正：手機往左右歪時，寵物位置依側傾角換算、寵物與影子以腳底為軸轉正（對齊地平線），找不到寵物的箭頭方向也跟著轉；側傾角用 One-Euro 濾波；合照記下側傾與影子，照片裡寵物也站直、腳底有影子
- 測試：App 668（pet.test.ts 新增側傾：繞螢幕法線轉 θ 得到 roll＝θ、鏡頭方向不變、畫面點與世界方向互換、轉正後腳底不動、箭頭角度跟著轉）、tsc、e2e pet.web.js 全過
- 自己走動：放下後一陣子沒操作，寵物在附近慢慢走一小段（只在地面、不走出畫面）；跑出畫面超過 20 秒自己跑回來；互動、丟球、合照、病倒、減少動態時不動（點寵物身上原本就由舞台處理摸頭與搔癢，不另外加）
- 測試：App 669、tsc、e2e pet.web.js 全過


## 2026-12-21 寵物 AR 合照動作
- AR 相機畫面加「動作」一排：坐好、揮手、舉雙手、跳起來、歪頭、比愛心、睡覺；選了寵物先在舞台做一次，合照拍下同一個姿勢，看合照時也能換
- shared `PET_PHOTO_POSES`、`petPoseEye`、`petPoseFrameSvg`（轉手臂、整體位移與旋轉、愛心、Zzz）；合照圖本身已含影子，移除重複的照片影子
- 順手修正 petSvg 一般腳模板多出的殘字（`14)">`），重新產生 stageHtml
- 測試：shared 1081（petPose.test.ts）、App 669、tsc、e2e pet.web.js 全過

## 2026-12-23 寵物使用傢俱的動作與美術修正
- 看、聽、玩的 24 種傢俱改站在旁邊、面向傢俱（不再擋住電視、魚缸、鋼琴…），位置依傢俱實際寬度計算
- 鞦韆：寵物與座板擺動方向相反 → 同方向，坐在座板上；滑梯、彈跳床、翹翹板不再疊加 hop 的跳躍（原本飛出畫面）；基礎動作的位移跟著用傢俱時的大小縮小
- 翹翹板坐在一端、板子真的翹；帳篷加前緣與加高門洞，躲在裡面探頭；隧道整條蓋住，從入口爬進去（壓低身體）、另一頭走出來
- 鞦韆加寬（座板 34→58，繩距、支架跟著放寬），寵物坐上去不再比座板寬
- 面對傢俱做事的 21 種傢俱改用側面圖、臉朝傢俱（低頭吃喝、抬腳彈琴、輪流敲鼓、歪頭看電視、側身溜滑梯）
- 用完走回前景改成往離開傢俱的方向走（原本固定往畫面中間走，可能停在傢俱正前方）
- 背景分成前景與遠景：傢俱整排擺到遠景（往後 14、分界以上），窩和碗留在前景；寵物去用傢俱時邊縮小邊走進遠景，用完走回前景
- 上下傢俱的過場：先走到旁邊再跳上去（彈跳床、沙發、浴缸、鞦韆…），用完跳下來；每種動物用不同方式上去（飛、爬、連跳、蓄力一躍），對水的態度、彈跳幅度、台詞也不同（`PET_FURN_HABITS`）
- 傢俱的小把戲：魚缸站起來貼在缸壁上（只有鳥會停到缸蓋上）、鋼琴伸手按或跳上琴鍵亂踩、書櫃／書桌／小圓桌跳上去弄掉書筆杯子、冰箱電視伸爪拍、鳥籠嚇得小鳥掉羽毛（依動物能不能跳上去）；修正用傢俱時的特效沒跟著遠景的問題
- 吉他、畫架、鼓重做：吉他在琴身旁撥弦、鼓兩隻前腳輪流敲在鼓面上、畫架站起來在畫布上點顏料（畫布真的出現色點）；站位改依傢俱左右各自的寬度
- 小鼓改成跳上去踩出聲音（落下時鼓面下壓、「咚」＋音符）；鼓棒改成靠在鼓邊、平放地上，不再浮空
- 吉他改成平放在地上，跳上去來回亂踩、每一步叮噹響
- 氣球改成側面跳起來往上搆（碰到會晃）；衣櫃門會打開、探頭進去翻衣服；信箱站起來聞；貓抓板前腳輪流抓、掉木屑
- 傢俱小細節：玩具箱丟出玩具、仙人掌扎到往後彈、飲水機濺水、餵食器掉飼料與碎屑、望遠鏡會轉、坐墊先踩踩
- 立燈撥拉繩燈一亮一暗、電風扇吹出風、暖爐旁趴著睡、沙發躺下前轉圈
- 懶骨頭越陷越深、收音機跟著節拍彈、長椅晃腳張望、海灘傘被風吹、地墊翻身打滾；長椅、椅子改坐在座面上（原本浮著或陷進去）
- 鳥用立燈、信箱改成飛上去停在燈罩、信箱頂；幼體、穿山甲、獼猴檢查過新動作位置
- 搖椅、吊床：寵物原本蓋住傢俱，改成座板扶手、布兜蓋在寵物前面（坐進去、躺進去），前緣跟著晃
- 椅子椅背加高（原本被寵物整個擋住、像板凳）；其他可坐躺的傢俱檢查過沒有蓋住的問題
- 搖椅、搖籃：寵物原本保持水平不動，改成跟椅子繞同一個支點一起搖
- 吊床：躺著的寵物跟布兜繞吊點一起晃；蹺蹺板、鞦韆原本就有跟著動
- 待實機：Android 上帳篷／隧道前緣、前景遠景分界、側面用傢俱、翹翹板、站旁邊的位置


## 2026-12-24 代碼整理與缺漏補齊
- 移除沒有任何地方使用的程式：`useForm.ts`、`resetKeyShareCache`、`getLiveSession`、`emptySync`、`billMd` 轉出、`isLifeNetworkReady`、`lifeCategoriesNow`、`tomorrowOf`、`moduleUi`（knip 掃描＋全 repo 搜尋確認）
- 補 design/components/Toggle/preview.html（其他元件都有預覽，只缺 Toggle）
- NEXT.md 更新過時項目：repo 已公開、#182 TS 7 已關閉、Actions 大版更新已合併
- 待實機：無（不影響畫面行為）

## 2026-12-24 檢視後來功能造成的落後
- 統一入口搜尋：補共用固定支出、紀念日、寵物名字（原本只有物品、帳目、行程、車輛、聯絡人；個人固定支出不搜）
- 助手開畫面：新增「家庭訊息」（「開訊息」；「傳訊息給媽媽」仍是聯絡）
- 連結指令 `lairen://open/`：補 pet、tools、messages
- 家庭訊息推播原本無法關閉：通知設定新增「家庭訊息」，全家對話、私訊分開開關（裝置 `message.prefs`，可復原）
- 隱私權政策 1.2.9：第 2 節補家庭訊息（私訊逐裝置加密）、3.8 上鎖清單補電子寵物、3.15 手機 AI 不提供家庭訊息；不需重新同意
- Gemini PoC（IntentSchema.kt、Prompts.kt）：生活資訊主題拿掉已移除的匯率與金價、補紫外線／日出日落／農民曆／節日；開畫面目標補齊
- 待實機：通知設定「家庭訊息」開關、關閉後不再收到推播；法律文件顯示 1.2.9 且已同意者不跳同意畫面

## 2026-12-24 落後檢視（第二輪）
- 離開家庭：手機月曆同步（#80 ④）比離開家庭晚做，離開後寫入的事件會留在手機月曆、不再更新；新增模組掛勾 `onLeaveHousehold`，家庭計劃刪掉事件與對照表；主動建議紀錄 `suggest.memory.<家庭>.<成員>` 一起刪
- 回報問題的診斷日誌：名稱代號補全家訊息文字（`text`），固定支出歸帳目，紀念日、出席調查、家常菜、用餐歸計劃
- 助手「我可以幫你」補通訊錄聯絡（#106 之後沒加進說明）
- 建議（未做，需擁有者決定）：~~家庭訊息可上鎖~~（已做）；手機月曆加入固定支出與車輛到期；「快到期」頁加入固定支出；手機 AI 與連結指令的生活資訊加入紫外線、日出日落、農民曆
- 待實機：開啟手機月曆同步後離開家庭，月曆裡的家庭行程被刪除

## 2026-12-24 家庭訊息上鎖
- LockKey 新增 `messages`（與通訊錄、助手一樣不屬於模組，`CORE_LOCKS`）：安全性 → 模組上鎖多一項「家庭訊息」
- 還沒解鎖：`/messages` 被解鎖面板蓋住（含防截圖）；助手「開訊息」先要求解鎖；推播（`msg:`，`coreLockOfPushKey`）改「家庭訊息有新的提醒」並開通知中心；首頁訊息圖示只顯示圓點、不顯示未讀數
- 隱私權政策 1.2.9 的 3.8 一併補上家庭訊息（尚未合併，不另升版）
- 測試：moduleLock.test.ts；e2e module-lock.web.js 加家庭訊息上鎖與解鎖
- 待實機：鎖定畫面推播文字、首頁圓點、TalkBack 讀出「家庭訊息（已上鎖）」

## 2026-12-24 落後檢視（第三輪）
- 移除成員（`onMemberRemoved` 掛勾比共用車預約、指派、掌廚晚做）：車輛取消他還沒結束的預約（不然一直佔住共用車）；家庭計劃行程與待辦的負責人拿掉他、只指派給他的改成全家（不然沒人看得到），掌廚名單拿掉他
- 服務條款 1.2.1：資料來源表拿掉已移除的國道路況、匯率金價（#64 移除時留下的）；不需重新同意
- 手機 AI 搜尋列與本機搜尋同範圍：補共用固定支出、紀念日（寵物仍不提供）；隱私權政策 1.2.9 的 3.15 一併寫明
- 待實機：移除成員後共用車預約已取消、他的待辦全家看得到、掌廚提醒改送其他掌廚

## 2026-12-24 落後檢視（第四輪）
- 車輛停用（#165-B）比固定支出、預約晚做：綁停用或已刪除車輛的固定支出（牌照稅、燃料費等）不提醒、不列待繳，本月合計只算已繳；固定支出頁標示「車輛已出售，不提醒」。帳單的暫停狀態不動，車恢復使用即照常
- 停用或已刪除車輛的預約不再送「開始前」「可能還沒還」提醒，也不寫入手機行事曆、生活「接下來」（`activeBookings`）
- 待實機：把有牌照稅帳單的車標記已出售，確認固定支出頁與通知

## 2026-12-24 落後檢視（第五輪）
- 修正：沒設定同步時移除成員（`mutations.removeMember`）沒有跑模組的 `onMemberRemoved`（只有換金鑰那條路有），寵物、共用車預約、負責人、掌廚都沒處理；兩條路共用 `memberRemovedOps`
- 家庭訊息比移除成員晚做：私訊對象被移出後，名字只顯示「家人」、送出時錯誤訊息是「請對方更新 App」；改為名字加註「（已移出）」、輸入列換成提示、不能再傳
- 待實機：未設同步的家庭移除成員後，他的待辦全家看得到；和已移出成員的私訊顯示提示

## 2026-12-24 落後檢視（第六輪）
- 檢查：備份只含金鑰（資料走同步），沒有漏；模組停用時通知、推播、建議卡、手機行事曆都已排除
- 修正：到期頁（`dueViews`）在車輛的牌照稅、燃料費已有共用固定支出時仍列出，和繳費提醒重複；桌面小工具、手機 AI「近期」也一起受影響。改為與通知中心相同規則（帳單暫停時改回車輛提醒）。個人帳的稅費帳單在純函式解不開，仍會在到期頁出現（小）
- 待實機：設了牌照稅帳單的車，4 月時到期頁與小工具只出現一次

## 2026-12-24 落後檢視（第七輪）
- 檢查：刪除物品後親友圈不再發布；丟棄／轉賣的設備不提醒保養與保固；分期保費帳單帶車輛 id，停用車輛時一併不提醒；助手導覽目標涵蓋新畫面
- 萬用輸入列搜尋：補出席調查（開到那份調查）、存錢目標（不顯示金額）；待辦結果直接打開那一筆、行程跳到那一天（原本一律開計劃首頁）；已出售／不再使用的車標示狀態
- 待實機：搜尋待辦、調查、目標並點開

## 2026-12-24 落後檢視（第八輪）
- 檢查：建立家庭的模組選單直接讀模組清單（新模組自動出現）；紀錄頁只彙整倉管異動，不需補
- 修正：連結指令 `lairen://open/<畫面>` 沒檢查模組開關（`life/` 有），可以開到家裡已關閉模組的畫面；改為所屬模組沒開啟時提示「◯◯模組沒有開啟」
- 連結指令畫面補 `due`（快到期）、`notifications`（通知），方便捷徑與小工具
- 待實機：關閉電子寵物後點 `lairen://open/pet` 顯示提示

## 2026-12-24 落後檢視（第九輪）
- 檢查：電子寵物小工具已遵守模組開關與上鎖；快速指令依模組開關；手機 AI 快照遵守通訊錄、助手上鎖；通知設定依分類清單（含借用、繳費）
- 修正：桌面小工具在只剩已出售／不再使用的車時仍顯示「記里程」，改為只看使用中的車（`activeVehicles`）

## 2026-12-24 落後檢視（第十輪）
- 聯絡人「連結到設備、車輛或行程」：選項只列模組有開的、車輛只列使用中的；已連結但不在選項的（停用的車、已刪除）仍列出，才取消得掉
- 親友圈借出中的物品被刪除：照樣提醒歸還（東西還在對方那裡），名稱改用刪除前的紀錄，不再只顯示「物品」

## 2026-12-24 落後檢視（第十一輪）
- 先前記為「main 上也失敗」的 e2e：`legal` 現在通過（36 項）；`support` 用腳本開頭的建置方式（`EXPO_PUBLIC_SUPPORT_PUBLIC_URL`＋`SUPPORT_DIST`）通過，不是壞掉；`guides` 檢查的是 #105 之前的中繼教學（`docker run`、`RELAY_SECRET`），改為檢查映像名稱與設定網頁 `:8787/setup`，通過
- CI 只跑單元測試、型別檢查與網頁建置，e2e 一直是本機或雲端 session 依改動挑著跑（不是落後）

## 2026-12-24 落後檢視（第十二輪：e2e 全部跑一輪）
- 60 支 e2e 依現在的網頁建置全部跑過；需要中繼的與自帶伺服器的分開跑
- 修正 `storage-secrets.web.js`：#253 新家庭只接受簽章後，從備份還原的裝置是新裝置，要家人在安全性頁核准再按一次（App 行為正確，腳本落後）
- 修正 `m5.web.js`：採購缺金額改為助手追問「◯◯花了多少錢？」（followUp），不再出確認卡錯誤；腳本改為回答金額後確認
- 刪除 `m0.web.js`：本機優先之前的帳號註冊＋API 伺服器＋6 碼邀請流程（同 m1），邀請加入由 onboarding、relay 涵蓋
- 仍過時：`drive.web.js`（需要填 Google 用戶端 ID 的建置；登入資料已改存加密區，不能用 localStorage 預先寫入），待改寫；`sample.web.js` 需 `EXPO_PUBLIC_DEV_MODULES=1` 建置（設計如此）
- 其餘通過：deeplink、due、feedback、gps-weather、intents、lairen、legal、module-lock、no-leak、persona、personal-key、phone-ai、anniversary、bills、calendar-sync、calendar、circle、contacts、guides、household-key-rotate、invoice-match、key-share、layout、life-icons、life-more、life-timeout、life、local、m2、m3、m4、m6、meal、messages、modules、nas-pair、nav、onboarding、personal-key-rotate、pet、photo-library、plan-push、poll、quick-record、records、relay-sign、relay、rotate、security57、security59、suggest、today、tools、usedup、vehicle、support（另外建置）

## 2026-12-24 落後檢視（第十三輪）
- 改寫 `e2e/drive.web.js`：原本用 localStorage 預先寫入 Google 登入資料（#57 後改存加密區，失效）、用舊導覽（module-switch／household-open）、資料夾名「居家倉管-」。改為攔截 accounts.google.com 登入視窗、導回帶模擬權杖（網頁版 implicit 流程），A 從設定頁登入並建立資料夾、B 加入時登入；檢查雲端只有密文（有明文就失敗）、權杖失效顯示「重新登入 Google」。通過
- App：網頁版 Google 用戶端 ID 可在建置時用 `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` 提供（app.json 有填時優先），e2e 不必改 app.json

## 2026-12-24 落後檢視（第十四輪）
- `sample.web.js` 以 `EXPO_PUBLIC_DEV_MODULES=1` 建置後通過：e2e 全部 60 支都能依現在的版本跑
- docs/handoff.md 驗收條件：更新已與現行設計不符的舊規格並打勾（6 碼邀請碼→QR／文字邀請碼 15 分鐘失效與核准新裝置；移除成員「10 分鐘內復原」→不能復原並換金鑰；助手缺欄位改追問；引擎順序改為本機→自選線上模型→內建規則）；有測試或 e2e 佐證的舊項目一併打勾（管理者至少一位、模組停用、個人帳、待補金額、採購帳目刪除、位置層數、自動加入採購、非計畫原因）。其餘未打勾的多為需實機或尚待逐項核對

## 2026-12-24 落後檢視（第十五輪）
- 補業務規則測試：同一張發票號碼第二次登錄被擋下（說明誰登錄過，撤銷後可重新登錄）原本沒有單元測試
- 「類型建立後不可更改」原本只靠 TypeScript 型別，`updateItem` 改為執行時也略過 trackingType（驗證在 mutations 內）
- handoff 驗收條件再勾 8 項（建立／加入路徑、範本、類型不可改、FEFO 與來源、位置刪除、發票、助手確認卡），拿掉已移除的匯率、國道卡片字樣；剩 47 項（多為實機、後續功能）

## 2026-12-24 落後檢視（第十六輪）
- 設備保固到期前 30 天提醒（data-model 寫了但通知中心沒有）：歸 Maintenance 類別，內文附憑證是否齊全，點開設備頁；不再提醒、丟棄、轉賣不提醒
- 「改為丟棄並保留紀錄」與新增設備紀錄的提示列補「復原」：`assetEvent` 回傳 `undo`（隱藏新增的紀錄、還原狀態與排程）；通知「完成保養」改用同一份
- 首頁「開始使用」全部完成時記成隱藏，之後家人被移出或換 AI 金鑰不會再跑出來
- 首頁憑證待補也提醒送修中的設備；移除沒用到的 `homeSummary.maintenanceDue`；`photos.ts` 過時註解（照片已加密同步）
- handoff 再勾 13 項（物品清單、新增物品、設備詳情、採購、補登、掃描），剩 34 項（多為實機、後續功能）

## 2026-12-24 落後檢視（第十七輪）
- 設備「維修中」狀態原本沒有入口（資料模型有、記維修會改回使用中，但無法設定）：設備頁加「標記維修中／改回使用中」（`setRepairing`，可復原）
- 「恢復使用」提示列補復原（`reinstateAsset().undo`）
- 通知類別「設備保養」改名「設備保養與保固」（第十六輪起含保固）
- 空狀態逐一檢查：通知中心改列現有的通知種類；我的裝置、未來計畫、家計簿分類補「怎麼會有資料」；handoff 再勾 1 項，剩 33 項

## 2026-12-24 落後檢視（第十八輪）
- 車輛收據、保單照片（#79）原本沒有同步給家人：同步只搬保固憑證的照片。新增模組掛勾 `photos`（倉管：憑證；車輛：紀錄與保單照片），同步依這份清單
- 離開家庭時依同一份清單刪掉裝置上的照片（隱私權政策「清除這台裝置上這個家庭的資料」原本沒做到照片）
- 採購清單狀態 `Cancelled` 從未使用（移除＝軟刪除），型別與 data-model 改成實際行為

## 2026-12-24 落後檢視（第十九輪）
- 修正第十六輪的副作用：保固通知（保養類別）轉成建議卡時被當成保養排程（來源 `schedule:undefined`、按鈕「記保養」）。改為和 App 保固建議同一個來源 `wty:<設備>`，只留一張，按鈕「查看設備」（suggest 測試）

## 2026-12-24 落後檢視（第二十輪）
- 「未來計畫」內建清單過時：車輛補強（PR #175）、家庭訊息（104-A）改為已完成；親友圈贈送／徵求／合購（擁有者決定不做）移除；手機助理快捷操作改為進行中（App 端完成，等原生）；更新日期 2026-12-24
- 親友圈分享面板拿掉「可送、徵求、合購之後開放」；服務條款 1.2.1（未發布）同一處拿掉「之後開放的徵求、合購」
- data-model：親友圈「後續」改為已決定不做；主動提醒「不做的來源」拿掉已實作的繳費、紀念日、用餐確認；handoff 對應項目劃掉（剩 32 項）
- `photoHashesOf` 移到 import 之後

## 2026-12-24 落後檢視（第二十一輪）
- 畫面上的「即將推出」與未來計畫對齊：同一個 Wi-Fi 同步改「考慮中」、生活資訊訂閱購買改「集資達標後開放」（對應「代理資料伺服器」）
- 過時說明：`vaultCore` 的「最高：之後開放」（已開放）；data-model、handoff 的「晚餐轉盤尚未實作」（已用 `portionsFor` 帶入今晚人數）

## 2026-12-24 落後檢視（第二十二輪）
- 助手跟上紀念日（#80）：「結婚紀念日 6/12」「新增紀念日 爸爸生日 8/8」原本建成每年重複的一般行程（和紀念日重複、不會算幾歲），改出「新增紀念日」確認卡（名稱、日期），確認後寫入 Anniversary（提前 7 天與當天提醒），標題去掉口語動詞；一般行程不受影響（assistant108 測試）
- 檢查：連結指令說明由 `LINK_SCREENS` 產生、刪除類提示都有復原（不可逆的移除成員／裝置除外）、只有圖示的按鈕都有無障礙標籤、隱私權政策照片描述與現況一致
- PR 說明補上第十五到二十一輪

## 2026-12-24 落後檢視（第二十三輪）
- 助手跟上出席調查（#80 ②）：「週六家庭聚餐誰能來」原本建成標題叫「家庭聚餐誰能來」的行程；改建議發起出席調查，連到 `/polls?new=1&title=&date=`，調查頁直接開發起表單並帶入標題與第一個選項日期（assistant108 測試、e2e poll）

## 2026-12-24 落後檢視（第二十四輪）
- 助手跟上家庭訊息（104-A）：「打給爸爸」而家人沒分享電話或 LINE 時，原本只叫你去通訊錄；改連到和他的私訊對話（contacts 測試）

## 2026-12-24 落後檢視（第二十五輪）
- 修第二十二輪紀念日卡的缺漏：「奶奶生日農曆 3/5」原本會記成國曆、名稱帶「農曆」；改為標成農曆 3/5、名稱「奶奶生日」
- 助手跟上家庭訊息：「跟全家說今晚吃火鍋」原本建成行程；改開全家對話並帶入草稿（訊息頁接受 `text` 參數，按送出才傳；e2e messages）

## 2026-12-24 落後檢視（第二十六輪）
- 助手查詢問句跟上固定支出（#81）與保固：「這週有什麼要繳的」「這個月要繳什麼」「看繳費」開固定支出；「冷氣保固什麼時候到期」開到期總覽（原本都判斷不出來；intentTalk 測試）

## 2026-12-24 落後檢視（第二十七輪）
- 助手「我可以幫你」說明跟上第二十二～二十五輪：家庭計劃補上紀念日、出席調查（「媽媽生日 5/20」「週六聚餐誰能來」），全家共用補上「跟全家說今晚吃火鍋」

## 2026-12-24 落後檢視（第二十八輪）：助手 40 句整體掃過
- 「下週末」原本算成下週一、「週末」沒有日期：改為這週六／下週那一週的週六；「明年 1/1 跨年」標題不再帶「明年」，明年＋月日一定算明年
- 「結婚 10 週年 3/14」原本被當成記帳 10 元：改為每年的紀念日
- 「冷氣洗好了」原本判斷不出來：已登錄的設備＋洗好／洗完記保養；「上次加油什麼時候」原本產生加油卡：改開車輛畫面（intentTalk 測試）

## 2026-12-24 落後檢視（第二十九輪）：助手第二批 40 句
- 「空氣品質」「雞蛋放哪裡」原本判斷不出來：已修正
- 「把梯子還給王大哥」「王大哥把電鑽還回來了」原本判斷不出來：新增歸還（direction return，只認已加入的親友圈），說明由借出方在親友圈按「確認已歸還」並連到親友圈

## 2026-12-24 落後檢視（第三十輪）：助手第三批 40 句
- 助手的繳費跟上固定支出（#81）：「管理費 2000 每月 10 號」原本建成家庭計劃待辦，改建家庭共用固定支出（每月／每兩個月／每年，類型分類依名稱，同名不重複）；「繳了管理費」對到固定支出時帶入這期金額，確認後標記這期已繳（不再提醒）；卡片重複選項改為一次／每月／每兩個月／每年（assistant108、e2e intents）
- 「明天會冷嗎」原本建成行程、「公車還有多久」變查庫存、「冰箱什麼時候買的」變空的採購卡：已修正；另補「高鐵時刻」「冷氣該洗了嗎」「衛生紙還能用多久」「發起調查」、驗車記交通、紀念日標題去掉「我們的…是」
- 「跟大家說我晚點到」「告訴家人我到家了」原本判斷不出來：「跟全家說…」一律開全家對話帶入草稿，不追問
- 已知不支援：每天重複（行程只有每週／每月／每年）

## 2026-12-24 落後檢視（第三十一輪）：助手第四批 40 句
- 「保養 3500 里程 50000」原本被當成設備保養、金額記成 50000：有里程的保養歸車輛
- 「保費每年 3 月 15 號」「12 / 31 跨年」月日中間有空格時日期錯或變記帳：日期與金額判讀允許空格；記帳標題先去掉日期（「計程車 230 12/3」標題不再帶「/」）
- 「車子下次保養」原本產生空的保養卡：改開車輛畫面；補「統一發票中了沒」「下一個連假」「冰箱的保固」

## 2026-12-24 落後檢視（第三十二輪）：助手第五批 40 句
- 「明天上班嗎」原本建成標題「上班嗎」的行程：改問停班停課；問句（結尾「嗎／？」）不再建行程
- 「待辦 有哪些」（中間有空格）原本建成待辦：查詢問句判讀忽略空格、待辦不吃「有哪些」；補「空氣好不好」

## 2026-12-24 落後檢視（第三十三輪）：助手第六批 40 句
- 「加油 1100 公升 35」原本金額與公升對調：數字寫在「公升」後面時正確判讀
- 補「外面冷嗎」（天氣）、「晚餐吃啥」（今天吃什麼）

## 2026-12-24 落後檢視（第三十四輪）：助手第七批 40 句
- 記帳分類跟上家計簿細分：「房租」「電話費」「保費」「房屋稅」「學費」原本落到其他或水電瓦斯，改為居住、電信網路、保險、稅費、教育（內建規則與 AI 模型提示都更新）；補「中餐」
- 「清單加牛奶」原本判斷不出來：已修正

## 2026-12-24 落後檢視（第三十五～三十六輪）
- 第三十五輪：掃過寫死記帳分類的地方（發票中獎、分帳、車輛、快速記帳），都用現有分類（車輛稅費保險記交通是設計），沒有問題
- 第三十六輪（第八批 40 句）：單位補「根、粒、雙」（「丟掉 2 根香蕉」原本記成 1）；「香蕉爛了丟三根」原本判斷不出來；補「發票號碼」
- 第三十七輪（第九批 40 句）：「午餐 135 個人帳」的「個」原本被當單位；「今晚不吃」「明天中午不回家」原本建成行程，改為用餐確認；「加入採購 洗髮精」「回家路上買麵包」原本當成已買，改為加入採購；補「紫外線指數」
- 第三十八輪（第十批 40 句）：38 句正確；補「寒流」（天氣）、「清明連假」（放假）
- 第三十九輪（第十一批 40 句）：全部正確，助手說法掃描告一段落

## 2026-12-24 落後檢視（第四十輪）
- 第十二批 40 句判讀全部正確；另把 20 句跑完整回覆（卡片與摘要），只有一處：沒登記的物品「用了 2 包衛生紙」使用卡摘要是空的，改為說明沒有登記（確認時本來就會擋）
- 第四十一輪：放進物品、設備、車輛、目標後跑 25 句完整回覆，只有一處：設備登錄為「客廳冷氣」時「冷氣洗好了 1800」原本記成一般支出，改為比對登錄名的一部分，記保養
- 第四十二輪：放進資料後 18 句「出卡→確認→寫入」完整跑過（庫存、採購、設備保養、加油、記帳、存錢目標、固定支出建立並連續標記兩期已繳、紀念日含農曆、用餐、採購清單），全部正確，不需修改
- 2026-12-24 寵物手部美術重畫（`petHandSvg`）：每層先畫外框再填色，合成乾淨輪廓、手指之間有分隔；摸頭改成四指分開彎著貼頭＋拇指、搔癢改成握拳伸食指＋拇指扣在彎著的手指上、擊掌五指張開＋指節與掌紋、拿著／洗澡改成四指包住物品＋拇指扣上；全部加淺藍袖口（tokens `hand9`／`hand10`）；三種膚色都套用；之後簡化線條：拿掉掌紋、指節、袖口條紋，擊掌手指與手掌合成一個輪廓，摸頭後面三指合一，搔癢彎著的手指併進拳頭，握住改三指；再簡化：拿掉指甲與亮光，摸頭四指合成一塊，拿著／洗澡改成拳頭＋拇指；餵食、拿球不畫手（只畫物品）、洗澡只畫海綿球；原點與方向不變，舞台動作不用改；操作列圖示 viewBox 跟著調整；待實機：小螢幕操作列圖示是否清楚、摸頭時手在頭上的位置
- 2026-12-24 寵物操作：互動中改按別的互動（摸頭、搔癢、擊掌、洗澡、餵食、玩球、示範，帶出門的摸頭／擊掌／餵食／丟球也是）直接結束目前的並換成新的，不用先按「結束」；沒完成的不記照顧；洗澡 12 秒沒碰海綿自己結束；舞台新增 `cancel` 的 `now`（立刻結束不播收尾）；e2e pet 通過；待實機：連續換互動時手勢與提示是否正確
- 2026-12-24 寵物互動做完就自己結束：摸頭摸夠 6 下後 1.2 秒收手、搔癢笑過後 1.5 秒停、擊掌擊到一次就放下（原本連續三次）、玩球叼回放下 1.5 秒沒碰就結束（`PET_BALL_DONE_SEC`，原本等 20 秒可再丟）、帶出門丟球叼回放下 1.5 秒後結束（`AR_FETCH_DONE`）；餵食、洗澡原本就會結束；e2e pet 通過；待實機：各互動結束的時機是否自然、按著手指時自己收手的感覺
- 2026-12-26 #284 背景散步：寵物頁「散步」開關（預設關閉）→「去散步」後手機可以關螢幕，開始／回家各讀一次內建計步器相減，有 Health Connect 授權時步數取大、距離以 HC 為準（否則步數×0.7 標「約」）；散步中舞台戶外原地走路、只能按「回家」，常駐通知有「回家」；回到 App 時 1 小時沒新步數自動結束（記到最後有步數）、最長 10 小時；重開機改用 HC，沒有就標不完整；PetWalk 加選填 Meters；AR 移除開始散步（散步中撿球記進日記）；新原生模組 `app/modules/expo-walk-sensor`（雲端無法建置，待實機）；隱私權政策 1.2.10、App 內教學「背景散步與 Health Connect」

## 2026-12-28 Logo 重新設計「貓頭鷹管家」
- 取代「單片眼鏡管家」：倉鴞白色心形臉＋大頭小身體、金色單片眼鏡與領結，手繪墨線風格（擁有者從畫布提案選定 M4，芥末黃配色）
- 新增 tokens `brand-paper`／`brand-ink`／`brand-gold`（深淺色相同）；`AppLogo`、`scripts/brand-assets.js` 改用新路徑（viewBox 100），重新產生 icon、自適應圖示（前景、背景、單色）、啟動畫面、favicon、`brand/logo.svg`
- app.json：自適應圖示底色改米色、通知顏色改墨色
- 驗證：tsc、app 測試 704 項、expo export web、網頁版 onboarding 畫面看過；實機圖示（各啟動器裁切、單色主題圖示、啟動畫面）待擁有者確認；上架前查商標相似度

## 2026-12-28 #289 手機設定小幫手
- 新意圖 `phone_check`（`@home/shared` ai/phoneCheck）：依症狀查 14 項（音量、勿擾、藍牙、亮度、字的大小、顏色、自動旋轉、飛航模式、網路、省電、手電筒、輸入法、定位、儲存空間）；一律內建規則、不送模型、不用管家口吻
- 健檢卡 `PhoneCheckCard`：直接調（音量、勿擾、亮度、旋轉、手電筒、輸入法選單）與引導（系統設定頁＋大字步驟，回 App 自動重查）；提示列可復原；兩個特殊權限被拒後改引導
- 助手設定「手機設定小幫手」：正常值（預設音量 70%、自動亮度）、權限狀態；只存裝置
- 新原生模組 `app/modules/expo-phone-settings`（Android，WRITE_SETTINGS、ACCESS_NOTIFICATION_POLICY），需重新打包 APK；雲端無法建置，待實機
- 隱私權政策 1.2.11（1.2.10 已用於 #284；不需重新同意）
- 驗證：shared 1222 項、app 713 項、tsc、expo export web、e2e intents（網頁版顯示不支援）

## 2026-12-28 #291 看與聽
- 新意圖 `read_aloud`（`@home/shared` ai/readAloud）與開畫面 `magnifier`：一律內建規則、不送模型；「字太小看不到」放大鏡、「手機的字太小」仍是手機設定；「念一下今天行程」開家庭計劃
- 念給我聽卡：拍照或相簿 → 手機上文字辨識 → 整理段落（雜訊、斷行、民國日期）→ 大字＋重點底色 → 手機語音念（念慢一點、字再大一點、再拍一張）；字太少請重拍；沒有中文語音引導下載；照片辨識完刪除
- 放大鏡畫面 `/magnifier`（加進 CORE_AREAS）：2／4／8 倍、開燈、停住畫面（雙指放大）、念停住的畫面；小工具與統一入口搜尋也有入口
- app 加 `expo-file-system` 依賴（expo 內建，已在 APK 內，刪暫存照片用）；隱私權政策 1.2.11 一併補 3.17（尚未發布）
- 驗證：shared 1243 項、app 724 項、tsc、expo export web、e2e intents／tools／lairen

## 2026-12-28 #292 可疑權限健檢
- 新意圖 `phone_security`（`@home/shared` ai/phoneSecurity）：「有沒有木馬」「手機被監控嗎」；一律內建規則、不送模型；「手機怪怪的」不含；新開畫面目標 `security`（「打開安全設定」）
- 健檢卡：無障礙、裝置管理員、預設簡訊／電話、通知存取（讀得到時）、USB 偵錯；分級（不明來源＝高風險、商店＝注意、內建與我認得不提醒、簽章變了重新提醒）；怎麼移除、我認得（可復原）、讀不到的權限給步驟、165 反詐騙專線
- 助手設定「手機安全」：我認得清單左滑取消；只存裝置 `security.known`
- 原生 expo-phone-settings 加 `getSecurityState`、`openAppInfo`、安全相關設定頁；`<queries>` 不申請 QUERY_ALL_PACKAGES；待實機
- 隱私權政策 1.2.11 補 3.18、security.md §17
- 驗證：shared 1257 項、app 731 項、tsc、expo export web、e2e intents

## 2026-12-28 重構：session.tsx 拆分（行為不變）
- `app/src/data/session.tsx` 999 → 292 行，只留載入、寫入、收紀錄、建立／離開家庭與組成 `useSession()`；對外型別與匯入路徑不變
- 共用核心 `sessionCore.ts`（本機資料、寫入、祕密的 ref 與小工具）；各部分：`useSessionSync`、`useSyncSettings`、`useJoinHousehold`、`useInvites`、`usePersonalKeys`、`useKeyRotation`、`useHouseholdSecurity`、`useDeviceIdentity`、`useDirectMessages`
- 12-14 暫不拆的「家庭規則與換金鑰互相依賴」：排除裝置的判斷抽成 `useDeviceExclusions` 先建立，兩邊共用
- 注意：session.tsx 內 hook 的呼叫順序＝效果執行順序，不要任意調換；`openPersonal`／`openPrivate`／`openDirect` 每次重算要換新識別（畫面以它們為 memo 相依）
- 新增 `session.test.tsx` 5 項（重構前的版本也通過）
- 驗證：app 737 項、tsc、expo export web；同步、金鑰、加入、安全相關 e2e 17 支，重構前後輸出一致

## 2026-12-28 #111-B 讓手機 AI 使用來人（原生殼）
- 新原生模組 `app/modules/expo-app-functions`：`ExpoAppFunctions`（registered、sdk、writeSnapshot、takeInbox、takeLog）、`AppFnStore`（noBackupFilesDir/appfn 三個檔案）、`AppFnCore`（驗證與回答，與 shared `answerAppFn` 對齊）
- `src/appfn`（建置旗標才編譯）：`BaseLairenAppFunctionService` 9 個 `@AppFunctionDeclaration`、`LairenReply`；KSP 產生 `LairenAppFunctionService` 與 `assets/lairen_app_functions.xml`（v1 另產生 `-v1.xml`）
- 建置旗標：`plugins/withAppFunctions`（`LAIREN_APPFN=1` → 根 build.gradle 加 KSP 2.2.0-2.0.2、gradle.properties `lairen.appFunctions=true`）；APK workflow 新增 `appFunctions` 選項、原生單元測試、檢查 APK 有描述檔、Release 說明標示
- `appFnBridge` 接上原生模組（Android 16 以上且有打包才 supported）；設定頁依原因顯示不支援說明
- 驗證：對照案例 44 個（App jest 產生並比對 shared；kotlinc 2.2.0 跑 `AppFnCoreTest` 通過，故意改壞會失敗）；Service、Store、Core 對 androidx.appfunctions 1.0.0＋android-37 編譯通過；KSP2 命令列跑 appfunctions-compiler 1.0.0 產生服務與 XML 並編譯通過（9 個函式、選填參數正確）；`expo prebuild` 開／關旗標各一次確認產物；app jest、tsc、web export、e2e phone-ai
- 需實機：見 handoff「讓手機 AI 使用來人」

## 2026-12-28 修正：桌面小工具顯示被移除裝置之後的紀錄
- App 關閉時小工具（`localStore.ts` 的 `loadLocal`）直接套用全部紀錄，沒有套用 #52「被移除裝置在移除之後的紀錄不收」，數字和待買清單可能比 App 內多
- 改成和 App 內共用 `sessionCore.ts` 的 `materializeLocal`；從小工具勾選時也看不到那些項目
- 測試：`widgets.test.ts` 加 2 項（移除紀錄在本機紀錄裡／只在快照裡），修正前會失敗

## 2026-12-29 隱私權政策 1.2.12
- 擁有者決定：「讓手機 AI 使用來人」存取紀錄的呼叫者改寫「手機 AI」（Android 不提供呼叫者，程式本來就這樣記）；3.15 與設定頁 /phone-ai 說明同步修改
- 小版號，不觸發重新同意；`legal.test.ts` 版本改 1.2.12

## 2026-12-30 修正：Android 無法登入 Google（雲端硬碟同步）
- 原因：Android 用授權碼流程，expo-auth-session 的 Google hook 在 effect 裡換權杖，但 `promptAsync` 回傳的是換之前的結果（沒有 `authentication`），所以 Android 一律拿不到權杖；網頁版是隱含流程直接帶權杖，e2e 沒抓到
- 修正：`shouldAutoExchangeCode: false`，由 `googleSignInResult.ts`（純函式）用 code＋PKCE 自己換；Google 回錯誤（access_denied 等）時顯示原因，不再當成取消
- 驗證：`googleSignInResult.test.ts` 5 項、app 750 項、tsc；e2e drive.web.js 通過
- 擁有者除錯紀錄：「已封鎖存取 access_denied」→ OAuth 同意畫面加測試使用者；「未經 Google 驗證」→ 進階 → 前往，並勾選雲端硬碟權限
- 需實機：Android 登入 Google、建立資料夾、家人加入、隔天自動換新權杖
