# 資料同步設計：本機優先、不經開發者伺服器

> 決策（2026-11-13）：不維護雲端伺服器、不保管使用者資料。資料只存在家人的裝置，以及家人自己選擇的同步管道。
> 支援三種同步管道：**A 共用雲端資料夾**、**B 家裡自架**、**C 同網路直連**；沒有設定同步時，App 以單機模式使用。

## 1. 核心原則

1. **每台裝置的 SQLite 就是正式資料**，不是快取。離線是常態，不是例外。
2. **寫入一律記成「變更紀錄」（Op）**，畫面上的資料由變更紀錄依序套用而來。
3. **三種管道只負責搬運變更紀錄**，合併規則全部在 App 內，所以三種管道的結果一致，也可以同時使用。
4. **每台裝置只寫自己的紀錄檔**，不會有兩台裝置寫同一個檔案，雲端資料夾不會產生檔案衝突。

## 2. 變更紀錄（Op）

```ts
interface Op {
  id: string;          // ULID
  device: string;      // 裝置 id（安裝時產生）
  seq: number;         // 該裝置的流水號，從 1 連續遞增
  hlc: string;         // 混合邏輯時鐘，決定全家一致的先後順序
  author: string;      // 成員 id
  entity: string;      // item / batch / transaction / location / asset ...
  entityId: string;
  kind: 'create' | 'patch' | 'delete' | 'restore';
  fields?: Record<string, unknown>;  // create 的完整內容或 patch 的欄位
}
```

- **版本向量**：每台裝置記錄「已收到每台裝置到第幾號」（`{ deviceId: seq }`），同步時只交換對方缺的部分。三種管道共用這個協定。
- **快照**：紀錄累積到一定數量後，各裝置定期寫出快照檔，新裝置加入時先讀快照再補紀錄。

## 3. 合併規則

| 資料 | 規則 | 說明 |
|---|---|---|
| 一般欄位（名稱、位置、效期…） | **欄位層級，後寫者勝**（依 HLC） | 兩人同時改同一物品的不同欄位，兩個修改都保留 |
| 庫存異動 | **只增不改**，全部保留 | 數量 = 異動加總，兩人同時用掉不會互相覆蓋 |
| 同時用掉造成庫存變負數 | 保留兩筆，首頁顯示「庫存差異」 | 沒有伺服器可以擋，改成事後提示，一鍵盤點調整 |
| 刪除 vs 修改 | 刪除勝；10 分鐘內可復原 | 復原也是一筆變更紀錄 |
| 位置搬移造成循環或超過 4 層 | 較晚的搬移不套用，並提示 | 依 HLC 決定，每台裝置判斷結果一致 |
| 照片 | 依內容雜湊命名，只增不改 | 同一張照片不會重複上傳 |

FEFO 在建立「用掉」時就決定扣哪些批次，並寫進紀錄，其他裝置照紀錄套用，不會重新分配。

## 4. 家庭與身分（不需要帳號）

- **建立家庭**：產生家庭 id 與家庭金鑰（AES-256）。
- **加入家庭**：用已加入的手機出示 **QR Code**，內容是家庭 id、金鑰和同步設定；也可以分享連結。
- **成員**：成員 id、稱呼與裝置清單都是家庭資料的一部分，跟著同步。
- **加密**：存到雲端資料夾或自架伺服器的紀錄檔、照片都用家庭金鑰加密，保管空間的人（Google、NAS）只看得到密文。
- **本機加密**（#56，§4.4）：裝置上的機密（私鑰、家庭金鑰、權杖、自備金鑰）與本機資料以這台裝置的資料加密金鑰保護，不跟 Android 備份。
- **個人帳金鑰**：個人帳目用個人帳金鑰加密（只在本人的裝置）。同一人的第二台裝置用「加入我的另一台裝置」配對後，由原本的裝置轉交（見 §4.1）。
- **限制**：沒有中央伺服器，「管理者」只能由 App 自律（例如介面上只有管理者能移除成員），無法阻止持有金鑰的人寫入。移除成員或裝置時換新金鑰與同步權杖（§4.3），被移除者之後讀不到新資料、也寫不進中繼。

### 4.1 個人帳金鑰轉交給本人的其他裝置（#26，需統籌確認）

變更紀錄沒有簽章，持有家庭金鑰的家人都能寫紀錄，所以「同一成員出現新公鑰」不足以信任；改用一次性配對碼證明。

1. 原本的裝置在家人頁按「加入我的另一台裝置」→ QR Code：一般邀請內容＋`member`（成員 id）＋`pair`（32 bytes 配對碼，10 分鐘有效、用一次；只存在原本裝置的 `household.<id>.pairing`）
2. 新裝置掃描後沿用該成員加入（不建立新成員），寫 `deviceClaim`（id＝deviceId，避免 `member.devices` 整欄覆蓋）：`{ member, deviceId, publicKey, proof }`，`proof = HMAC-SHA256(pair, householdId|member|deviceId|publicKey)`；配對碼本身不寫進紀錄
3. 原本的裝置同步到登記後，用本機配對碼驗證 proof，通過才封裝個人帳金鑰：sealed box（臨時 X25519 → HKDF-SHA256 → AES-256-GCM，AAD＝householdId|member|recipient），寫 `personalKeyGrant`（id＝`member:recipient`）：`{ member, recipient, publicKey, sealed }`
4. 新裝置找到給自己的封裝、解開後存進 `household.<id>.personalKey`（只在裝置）；之後封裝與解密個人帳都用這把，這台自己的舊金鑰保留作為解密備援
- 沒通過驗證的登記一律不封裝；配對碼用過或過期即刪除
- 金鑰明文、配對碼不寫進變更紀錄、不傳給中繼；中繼只看到家庭金鑰加密的批次
- 移除裝置時輪換個人帳金鑰見 §4.2；移除成員或裝置時換家庭金鑰見 §4.3

### 4.2 移除裝置時輪換個人帳金鑰（#45，需統籌確認）

家庭與設定 →「我的裝置」：列出本人已配對的裝置（名稱、加入時間、最後同步＝這台送來的最後一筆變更），左滑「移除這台裝置」→ ConfirmDialog。

1. **金鑰版本**：`household.<id>` 存 `personalKeys {版本: 金鑰}`、`personalVersion`（`personalKey`＝目前版本，舊程式相容）；既有資料視為版本 1。新帳目用最新版封裝；解密由新到舊逐把嘗試（最後是這台自己的舊金鑰），所以舊帳目不重新加密、密文格式不變
2. **持有證明** `personalKeyProof`（id＝`member:deviceId`）：持有目前金鑰的裝置自動寫 `{ member, deviceId, publicKey, version, proof, name }`，`proof = HMAC-SHA256(個人帳金鑰 vN, proof|householdId|member|deviceId|publicKey|vN)`。家人沒有金鑰寫不出來
3. **移除**（只能移除自己名下、不是目前這台的裝置，在 mutations 與 `planPersonalKeyRotation` 檢查）：產生 vN+1，只封裝給「本人其餘、且有 vN 有效證明、公鑰與成員資料一致」的裝置；沒有證明的列為「需要重新配對」。同一個 Mutation 寫：
   - `deviceRevoke`（id＝deviceId）：`{ member, deviceId, by, version }`
   - `member.devices` 拿掉被移除的裝置（之後換家庭金鑰不再包裝給它）
   - `personalKeyGrant`（id＝`member:recipient:vN+1`，v1 的 id 不變）：`{ member, recipient, publicKey, version, sealed }`；sealed box 的 AAD 收件人是 `recipient#vN+1`；明文 `{ key, version, auth }`，`auth = HMAC(前一版金鑰, rotate|householdId|member|recipient|vN+1|sha256(新金鑰))`
   - 新金鑰先存進這台的 `household.<id>`，再寫紀錄
4. **收件**：本人其他裝置依版本由小到大解開給自己的封裝，用自己持有的前一版驗證 `auth` 才收下（家人塞不了假金鑰）；收下後重寫新版的持有證明。離線很久的裝置可以依序收下 v2、v3
5. **被移除的裝置**：看到給自己的 `deviceRevoke` 後顯示「這台裝置已被移除」，不再登記公鑰、不寫證明、不轉交金鑰；之後的個人帳解不開
- 金鑰明文不寫進變更紀錄、不經中繼；紀錄裡只有收件裝置、公鑰、版本、HMAC 與密文
- **限制**：已經在被移除裝置上的資料無法收回；只換個人帳金鑰時（取消勾選「同時更換全家的同步金鑰」），被移除的裝置仍有**家庭金鑰與同步權杖**，讀得到共用資料（但它自己會停止同步）——預設會一併換家庭金鑰（§4.3）；若它被改成惡意 App，知道前一版金鑰，理論上可搶先偽造下一版封裝，沒有中央伺服器無法完全防止；本人兩台裝置同時各自移除裝置（兩個同版本個人帳金鑰）未處理

### 4.3 移除裝置或成員時換家庭金鑰與同步權杖（#52，需統籌確認）

移除本人的裝置（「我的裝置」ConfirmDialog 的「同時更換全家的同步金鑰（建議）」，預設勾選）或移除成員（有設定同步時一律換）時：

1. **封裝**（`@home/shared` `householdKey`）：新家庭金鑰 vN+1 與新同步設定封裝給每台有效裝置（含自己，App 被關掉時可從紀錄取回），寫 `householdKeyGrant`（id＝`epoch:recipient:rotation`）：`{ epoch, rotation, recipient, recipientPub, from, fromPub, sealed }`
   - 金鑰＝HKDF-SHA256(X25519(臨時私鑰, 收件公鑰) ‖ X25519(寄件裝置私鑰, 收件公鑰))：sealed box＋寄件裝置驗證
   - AAD＝`householdId|epoch|rotation|recipient|recipientPub|from|fromPub`；明文 `{ key, epoch, rotation, sync }`
   - `rotation`＝每次輪換的隨機 id（同時輪換時決定勝者）
2. **收件檢查**：寄件裝置要在成員資料裡、公鑰一致、成員沒被刪除，而且在這個版本之前沒被移除（`deviceRevoke.epoch` 大於這個版本才算之後被移除，離線很久的裝置補收舊版本時仍有效）；封裝欄位與內容一致。被移除的裝置、被移除成員的裝置、冒用別台 id、沒有私鑰、竄改欄位、別的家庭的封裝一律不收。#52 之前的 `keyring` 不再產生，仍收但套用同樣的寄件裝置檢查
3. **同一個 Mutation、同一個 operationId**（`mutations.rotateHouseholdKey`）：`deviceRevoke`（加 `publicKey`、`epoch`＝vN+1、`upToSeq`＝移除時已收到這台到第幾號；移除成員時他的每台裝置各一筆）、`member.devices`／刪除成員、個人帳金鑰封裝（移除本人裝置時）、`householdKeyGrant`、`householdRotation`（輪換摘要：版本、寄件裝置、排除與收件裝置，不含金鑰）
4. **送出順序**：新金鑰與新權杖先存進這台的 `household.<id>.pendingRotation` → 寫紀錄 → 用**舊金鑰**把紀錄送出（收件者只有舊金鑰）→ 中繼換權杖 → 切換新金鑰。離線時保留 pending，下次同步成功自動完成；未完成前不能再換
5. **收下**：其他裝置同步時解開給自己的封裝、切換金鑰與同步設定；舊權杖推送被拒（403）時也會先收封裝再重試。舊批次依版本用舊金鑰解（金鑰環），不重新加密
6. **被移除裝置的紀錄**：流水號超過 `upToSeq` 的一律不收、不套用（收到移除紀錄時重算本機資料，各裝置結果一致）——雲端硬碟無法撤銷寫入權限時的保護
7. **被移除的裝置**：看到自己的 `deviceRevoke`（或自己的成員被刪除）→ 首頁與「我的裝置」顯示「這台裝置已被移除」、同步狀態「已停止同步」、不再同步、登記公鑰、寫證明或轉交；本機資料保留，使用者自己選「離開家庭」
8. **兩台同時輪換**：中繼的換權杖是 compare-and-swap（只有目前的完整權杖能換、版本必須大於上次），只有一台成功；收件端用 `GET /rotation` 選中繼採用的那次。輸的那台放棄自己的、收下對方的；若對方那次的收件裝置包含已移除的裝置，自動再換一次（只換金鑰，已移除的裝置都不封裝）。雲端硬碟沒有仲裁者：同版本取 `rotation` 較小的，輸的金鑰留在金鑰環（`alt`）只用來解密
9. 換完列出「收到新同步金鑰的裝置」給使用者核對；沒有登記公鑰的成員列為「需要重新配對」
- 家庭金鑰、同步權杖只存在裝置 `household.<id>`（手機版存在加密儲存區 expo-secure-store／Android Keystore，不放一般快取）；紀錄裡只有裝置 id、公鑰、版本與密文；中繼只看到加密批次
- **中繼的通道 id 不換**：沿用家庭 id，只換權杖（換 id 要用伺服器管理密碼重新登記，移除者不一定有）
- **已知限制**：已在被移除裝置上的資料無法收回；紀錄沒有簽章，輪換**之前**仍能寫入的人可以預先登記假裝置（掛在任何成員底下），會收到新金鑰——緩解是換完列出收件裝置，且中繼換權杖後就無法再登記；雲端硬碟無法撤銷 Google 的分享（見 §5 A）；同時輪換在雲端硬碟上若對方那次包含要排除的裝置，不會自動發現；被移除裝置的私鑰若被複製到別台有效裝置就無法防止；移除前還沒同步到的那台裝置的紀錄（流水號超過 `upToSeq`）會被忽略

### 4.4 本機儲存與機密加密（#56，需統籌確認）

同步密文的格式不變；這一節只管「資料在裝置上怎麼存」。詳細威脅與限制見 docs/security.md。

```
Android Keystore（不可匯出、不跟備份）── expo-secure-store：vault.dek（DEK，256-bit）＋ vault.meta（安全等級、資料模式）
  └─ DEK（AES-256-GCM）
       ├─ 機密區（一律加密）：SQLite home-cache.db 的 vault 表
       │    device.keys、device.personalKey、household.<id>、ai.online、life.keys、gdrive.auth、（PR #54）life.entitlement
       └─ 本機資料（「標準」加密、「基本」不加密）：home-cache.db 的 kv 表全部值、home-ops.db 的 ops.body
網頁版：DEK＝不可匯出的 WebCrypto CryptoKey（IndexedDB home-vault）；機密密文在 IndexedDB；localStorage 只有密文；
        自備金鑰預設存 sessionStorage（密文），「安全性」勾「記住」才存 IndexedDB
```

- **格式**：`enc1:<kid>:<base64url(nonce12 ‖ 密文＋tag)>`，AAD＝`d:<鍵名>`／`s:<鍵名>`／`o:<家庭>:<紀錄 id>`。讀取看前綴（明文照讀），所以加密與不加密可以並存，切換可中斷
- **程式**：所有機密讀寫集中在 `app/src/data/secrets.ts`（`readSecret`／`writeSecret`，底層 `secure`＝PR #54 的 `makeSecure` 介面）；`persist` 遇到機密鍵名直接丟錯；profile 拆成非機密部分＋`device.keys`／`device.personalKey`（`profileStore.ts`）
- **遷移**（啟動時）：建立 DEK（寫入後讀回）→ 舊版明文機密「複製 → 讀回比對 → 刪明文」→ 背景就地轉換資料（kv 逐筆 compare-and-swap、ops 每 200 筆一個交易），完成才標記 `done`。中斷後重跑即可
- **安全等級**：`vault.meta.level`＝`basic | standard | enhanced | highest`；開放「基本」（手機、自架中繼或未設定同步）、「標準」（預設）與「加強」（#57：DEK 改存 `vault.dek.auth`，SecureStore requireAuthentication，只限手機）；切換時先改寫入模式再轉換既有資料，DEK 保存方式切換寫入後讀回、可中斷（docs/security.md §8.1）
- **邀請（#57）**：邀請 QR 帶 `exp`（15 分鐘）與一次性 `nonce`，新成員資料寫 `inviteNonce`；配對碼 QR 也帶 `exp`（docs/security.md §8.7）
- **備份**：`allowBackup=false`＋`dataExtractionRules`／`fullBackupContent` 排除全部網域（含 Android 12+ 裝置對裝置轉移）
- **換手機**：「安全性 → 加密匯出家庭金鑰」產生備份碼（`homeinvbak1:`，scrypt N=2^15 r=8 p=3 → AES-256-GCM），內容是家庭金鑰環、同步設定、成員 id、個人帳金鑰環；**不含裝置私鑰**。新手機在「加入家庭」貼上備份碼與通關密語，以同一位成員加入並登記新的裝置公鑰
- **離開家庭**：刪除該家庭的機密、快照、變更紀錄（密文一起刪）

### 4.5 自備金鑰分享給家人（#93，逐裝置點對點封裝，需統籌確認）

擁有者決定（issue #93 留言）：分享與之後的更新一律用**每台接收裝置的公鑰各封一份**（沿用 #45／#52 的裝置金鑰），不用家庭金鑰共同封裝。

1. **可分享**：`tdx`（Client ID／Secret）、`cwa`、`openMeteo`、`ai`（線上模型：服務、金鑰、模型、綁定主機）、`unlock`（訂閱解鎖碼）。家庭金鑰、個人帳金鑰、同步權杖、雲端硬碟授權不能分享（`isShareableService`、`mutations.keyShare` 擋）
2. **紀錄**（外層仍是家庭金鑰加密的同步批次）：
   - `keyShare`（id＝`<服務>:<擁有者裝置>`）：`{ service, owner, ownerDevice, ownerPub, version, hosts, active }`，不含金鑰、不含雜湊
   - `keyShareGrant`（id＝`<分享 id>:<收件裝置>:v<版本>`）：`{ share, service, version, recipient, recipientPub, from, fromPub, sealed }`
   - 封裝（`@home/shared` `sealKeyShare`）：臨時 X25519 ‖ 寄件裝置 X25519 → HKDF-SHA256（info `homeinv-keyshare-v1`，salt＝臨時公鑰‖收件公鑰‖寄件公鑰）→ AES-256-GCM；**AAD＝`keyshare|家庭 id|分享 id|服務別|版本|收件裝置|收件公鑰|寄件裝置|寄件公鑰`**；解開後再比對內容的分享 id、服務別、版本
   - 分享紀錄、封裝、刪除舊封裝在同一個 Mutation、同一個 operationId
3. **擁有者裝置**（`app/src/data/keyShare.ts` `reconcileKeyShares`，每次資料有變或自己的金鑰改了就跑）：
   - 收件清單：未刪除成員的每台有公鑰、沒有 `deviceRevoke` 的裝置（不含自己）
   - 開始分享：版本＋1，封裝給全部收件裝置
   - 換金鑰（本機金鑰的加鹽 HMAC 指紋與上次不同；鹽與指紋只存在擁有者加密區 `keyshare`）：版本＋1，只封裝給目前的收件裝置，舊版本封裝軟刪除 → **被移除的裝置收不到新版本**（不用等換家庭金鑰）
   - 補封：同一版本，有效裝置缺封裝（新加入、重新配對）就補一份；已移除或換了公鑰的裝置的封裝刪除
   - 停止分享、或擁有者清除了這把金鑰：`active=false`＋刪除全部封裝
4. **收件裝置**（`receiveKeyShares`）：分享有效、擁有者裝置在成員資料裡公鑰一致且沒被移除、目前版本有給這台（id 與公鑰一致）的封裝、解得開、內容通過主機白名單（`validSharedSecret`），才存進加密區 `keyshare.in`；否則刪除本機副本（撤銷、這台被移除、版本更新但沒給這台）。有效分享但還沒有封裝的列為「等待 爸爸 的裝置分享」
5. **使用**：自己的金鑰 ＞ 家人分享的；每台可關「使用家人分享的金鑰」。生活資訊用 `loadEffectiveLifeKeys`（設定表單只讀自己的，分享的不會被存成自己的）；線上模型 `loadSharedOnline`（綁定主機要等於服務的固定主機，送出前照舊 `canSendKey`）；解鎖碼 `loadSharedEntitlement`（用內建公鑰重新驗證）
6. **移除成員或裝置**：畫面提醒「被移除的裝置之後收不到更新，但可能還保有目前這把；建議到服務商後台換新金鑰」，「家人共用金鑰」頁有前往後台的連結；換好後在擁有者裝置更新，家人自動收到新版本
- 中繼與雲端硬碟只轉送密文；金鑰明文不寫進紀錄、快照、一般快取、回報日誌（`collectNames` 略過這兩種紀錄、`redact` 補 `client_secret`），用分享金鑰換來的 TDX 權杖在撤銷時清除，權杖快取只存 Client ID 雜湊
- **已知限制**：被移除的裝置手上已有的那一版無法收回（要到服務商換金鑰）；擁有者裝置離線時新裝置要等它上線才補封；擁有者那台被移除或遺失，分享就失效（別台要重新開啟分享）；家庭總用量提示、QR／區域網路直接交換列為後續

## 5. 三種管道

### A. 共用雲端資料夾（Google 雲端硬碟）

```
居家倉管-甜蜜的家/
├── household.json                     # 家庭 id、格式版本（不含金鑰）；防止選錯資料夾
├── b.<裝置>.<起始流水號>.<結束流水號>.json   # 加密批次，寫完不再修改
├── s.<涵蓋筆數>.<裝置>.json              # 加密快照（取涵蓋最多的；每台裝置只保留最新一份）
└── p.<sha256>.bin                     # 加密照片
```

- 實作：`@home/shared` 的 `gdriveTransport`（Drive REST v3），App 端 `app/src/data/gdriveAuth.ts`（`expo-auth-session` Google 登入）
- 檔案平放在同一層：一次列出就知道全部批次，API 呼叫最少；只新增、不覆寫，不會有檔案衝突
- 建立者在 App 內建立資料夾（或貼上既有資料夾連結），再到雲端硬碟分享給家人（編輯者）；家人用邀請 QR Code 加入時登入被分享的 Google 帳號
- **權限範圍用 `drive`**：`drive.file` 只能存取「自己用這個 App 建立或開啟」的檔案，看不到其他家人裝置上傳到同一資料夾的批次。App 只讀寫選定的資料夾
- 存取權杖只存在裝置（`gdrive.auth`），不寫進變更紀錄、不放進邀請碼；過期時以更新權杖換新，網頁版需重新登入（畫面出現「重新登入 Google」）
- **同步時機**：開啟 App、回到前景、寫入後、前景時每 30 秒；沒有即時通知，延遲約數秒到一分鐘
- 移除成員或裝置：換新金鑰（同一個資料夾，§4.3）後對方讀不到新資料，被移除裝置之後上傳的紀錄也會被忽略；但仍要在雲端硬碟手動取消分享（App 會提醒）。本人裝置與自己共用同一個 Google 帳號時無法取消分享，被移除的裝置仍能列出與上傳加密檔案
- iPhone、Android、網頁都能用

**建立 Google OAuth 用戶端（一次性，由你在 Google Cloud Console 操作）**
1. 建立專案 → 啟用「Google Drive API」
2. OAuth 同意畫面：外部、填 App 名稱；範圍加入 `.../auth/drive`；把家人的 Google 帳號加入測試使用者
   - 「測試中」狀態的更新權杖 7 天後失效，需要重新登入；要避免可改成「正式版」（未驗證的 App 會顯示警告畫面，家人按繼續即可，限 100 人）
3. 憑證 → 建立 OAuth 用戶端 ID：
   - Android：套件名稱 `tw.lairen.app`、填入簽署憑證的 SHA-1
   - 網頁（選用）：已授權的 JavaScript 來源與重新導向 URI 填網頁版網址
4. 把用戶端 ID 填到 `app/app.json` → `expo.extra.google`（`androidClientId`、`webClientId`），重新建置；開發時改完要用 `npx expo start -c` 清快取

### B. 家裡自架（同步中繼）

- 一個很小的 Docker 服務：只負責儲存和轉發加密的變更紀錄與照片（`POST /ops`、`GET /ops?vector=`、WebSocket 通知），**不理解資料內容**。
- 取代現在的 NestJS 業務 API；業務規則全部移到 App。
- 有即時通知；在外面需要透過 Tailscale 等方式連回家。
- QR Code 內含伺服器網址與存取權杖。
- 換權杖（§4.3）：`POST /rotate { token, epoch, rotation }` 只接受目前的完整權杖，版本必須大於上次（否則 409），中繼記下採用的輪換（`GET /rotation`）；重送同一次輪換視為成功。舊權杖之後**寫入一律 403**，30 天內只能讀換權杖當下已有的批次與輪換紀錄（讓離線的家人拿到新金鑰封裝），快照、照片、即時通知都拒絕

### C. 同網路直連

- 同一個 Wi-Fi 下用 mDNS 互相發現，直接交換版本向量與缺少的紀錄。
- 適合沒有設定 A 或 B 的家庭，或在家時加快同步。
- 尚未實作；之後直連交換紀錄時沿用 §4.3 的收件與忽略規則（沒有權杖可換，只換金鑰）。
- 需要原生模組，不能用 Expo Go，要改用開發版建置（EAS 或本機建置）。

## 6. 對既有程式的影響

| 保留 | 改寫 | 移除 |
|---|---|---|
| shared 業務規則（FEFO、位置樹、換算、憑證、保養） | App 資料層：API 呼叫改成本機寫入＋變更紀錄 | NestJS 業務 API、PostgreSQL |
| App 畫面與元件 | 開始設定：建立家庭、QR 加入、選同步方式 | 帳號註冊、登入、JWT、邀請碼 |
| 待送佇列的概念（變成變更紀錄） | 憑證照片：本機檔案＋同步上傳 | 簽章 URL |

AI 助手：本機 Gemini 優先；雲端備援改為使用者自行填寫 Claude API 金鑰，金鑰只存在裝置上。

## 7. 實作順序（取代原 M2 之前插入）

1. **M1.5a 本機優先**：變更紀錄、HLC、套用與合併、SQLite 正式資料庫；先以單機模式跑通 M0、M1 所有功能。
2. **M1.5b 家庭與加密**：建立家庭、QR 加入、家庭金鑰、成員。
3. **M1.5c 管道 B 自架中繼**：最容易測試，Docker 一行啟動。
4. **M1.5d 管道 A Google 雲端硬碟**：需要你建立 Google Cloud 專案與 OAuth 用戶端。
5. **M1.5e 管道 C 同網路直連**：需要開發版建置與實機測試。

驗收：兩台裝置各自離線新增、修改、用掉同一物品，恢復同步後兩邊資料完全一致（以自動化的合併測試驗證）。

## 8. 實作狀態（2026-11-13）

- 完成：M1.5a 本機優先、M1.5b 家庭金鑰與 QR 加入、M1.5c 家裡自架中繼（`relay/`）、M1.5f 移除成員換金鑰（X25519 包裝、權杖輪換、舊權杖唯讀 30 天）與快照、M1.5d Google 雲端硬碟（程式完成，待填 OAuth 用戶端 ID 後實測）
- 2026-11-17：個人帳金鑰轉交（§4.1，分支 issue-26-personal-key-grant，待統籌確認）
- 2026-11-19：移除裝置時輪換個人帳金鑰（§4.2，已合併 #48）
- 2026-11-20：移除裝置或成員時換家庭金鑰與同步權杖（§4.3，分支 issue-52-household-key-rotate，待統籌確認）
- 2026-11-24：本機機密加密、備份排除、加密匯出家庭金鑰（§4.4，分支 issue-56-secrets-keystore，待統籌確認）
- 2026-11-26：自備金鑰分享給家人（§4.5，分支 issue-93-key-share，待統籌確認）
- 待做：M1.5e 同網路直連

## 9. 待確認

- 家裡是否有 iPhone（影響 A 是否只做 Google 雲端硬碟）。
