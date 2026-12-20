# NAS 當同步中繼（#105）

給家裡有 NAS（Synology、QNAP 或任何能跑 Docker 的電腦）的人：裝好後全家的手機經由 NAS 同步，資料不經過任何雲端。
中繼只存 App 用家庭金鑰加密過的資料，**看不到任何內容**。

## 1. 安裝（一次就好）

映像：`ghcr.io/rockyweng75/lairen-relay:latest`（amd64、arm64 都有）。內容就是 `relay/docker-compose.yml`：

```yaml
# 來人 AI 同步中繼（NAS 一鍵安裝，教學見 docs/nas-relay.md）
# Synology Container Manager／QNAP Container Station：建立專案，貼上這份內容即可
services:
  lairen-relay:
    image: ghcr.io/rockyweng75/lairen-relay:latest
    container_name: lairen-relay
    restart: unless-stopped
    # host 網路：App 才能在家裡網路自動找到中繼（mDNS），中繼直接用 NAS 的 8787 埠
    # 不想用 host 網路時：刪掉 network_mode，改成 ports: ["8787:8787"]（只能掃 QR Code 配對）
    network_mode: host
    volumes:
      - ./data:/data
    environment:
      - TZ=Asia/Taipei
      # 外出用網址（選填，例 Tailscale 的 https 網址）：會放進配對 QR Code
      # - PUBLIC_URL=https://nas.example.ts.net
      # 關閉區網廣播
      # - MDNS=0
```

`network_mode: host` 讓 App 在家裡網路自動找到中繼（mDNS 廣播只在 host 網路傳得出去）；不想用 host 網路就照註解改成 `ports`，配對改用掃 QR Code。

### Synology（DSM 7.2 以上，Container Manager）
1. 套件中心安裝「Container Manager」
2. File Station 在 `docker` 資料夾下建立 `lairen-relay` 資料夾
3. Container Manager →「專案」→「新增」：專案名稱 `lairen-relay`、路徑選剛建立的資料夾、來源選「建立 docker-compose.yml」，貼上上面的內容 → 下一步 → 完成
4. 等狀態變成「執行中」

### QNAP（Container Station 3）
1. App Center 安裝「Container Station」
2. Container Station →「應用程式」→「建立」：名稱 `lairen-relay`，貼上上面的內容 →「建立」

### 其他電腦
```bash
mkdir lairen-relay && cd lairen-relay
curl -O https://raw.githubusercontent.com/rockyweng75/lairen-ai/main/relay/docker-compose.yml
docker compose up -d
```

第一次啟動會自動產生管理密碼（`data/relay-secret`，平常用不到）與中繼代號（`data/relay-id`，8 碼，設定網頁與 App 都會顯示，核對是同一台）。

## 2. 用手機配對（每個家庭一次）

1. 手機連家裡的 Wi-Fi，用瀏覽器開 `http://<NAS 的 IP>:8787/setup`（NAS 的 IP 在 DSM／QTS 的「網路」設定裡，例如 192.168.1.10）
2. App：「家庭與設定 → 同步 → 家裡的伺服器 →『掃描中繼 QR Code』」對準網頁上的 QR Code
   - 或（Android 新版 APK）在同一個畫面的「家裡找到的伺服器」點選代號和設定網頁相同的那台，輸入網頁上的 8 碼配對碼
3. 看到「已連上家裡的伺服器，開始同步」就完成；之後用「邀請家人」加入的家人會自動用同一台中繼

- QR Code 只有中繼位址與一次性配對碼（10 分鐘、用一次就失效），**不含家庭金鑰**；過期就重新整理網頁
- 設定網頁只能在家裡網路直接開啟，經過反向代理、Tailscale serve 或 Cloudflare Tunnel 的請求一律拒絕
- 同一個 Wi-Fi 上的人也能廣播假的中繼，所以自動找到的也一定要輸入配對碼，並核對中繼代號
- 一定要用 IP 開網頁（不要用 `nas.local` 名稱），QR Code 上的位址手機才連得到

## 3. 外出也要同步

App 會同時記住「家裡網路」與「外出用」兩個位址，家裡網路連不上時自動改用外出用網址。外部網址一律要 **https**。

| 方式 | 優點 | 缺點 | 建議 |
|---|---|---|---|
| **Tailscale** | 免開 port、自動 https 憑證、不用網域、只有自己裝置連得到 | 全家手機都要裝 Tailscale App | **建議（首選）** |
| NAS 免費網域（`synology.me`／myQNAPcloud） | 不用買網域、NAS 內建 Let's Encrypt 與反向代理 | 外出要轉 port | 沒網域、家人不想裝 App 時 |
| Cloudflare Tunnel | 免開 port、家人不用裝東西 | 需要自己的網域；網址公開在網路上（仍需同步權杖） | 有網域時 |
| 路由器轉 port＋DDNS | 不依賴第三方 | 要自己處理 https 憑證（NAS 內建 Let's Encrypt＋反向代理），對外開 port 風險較高 | 不建議 |

### Tailscale（建議）
1. NAS 安裝 Tailscale（Synology 套件中心、QNAP App Center 都有），登入
2. 在 NAS 的終端機執行 `tailscale serve --bg --https=443 http://localhost:8787`，記下 `https://<NAS 名稱>.<tailnet>.ts.net`
3. 在 `docker-compose.yml` 加 `PUBLIC_URL=https://<NAS 名稱>.<tailnet>.ts.net` 後重新啟動：之後設定網頁的 QR Code 就會帶外出用網址
4. 已經配對過的手機：「家裡的伺服器 →『設定外出用網址』」填入同一個網址
5. 全家手機安裝 Tailscale App，登入同一個 tailnet（或用 Tailscale 的分享功能）

### Cloudflare Tunnel
1. Cloudflare 後台「Zero Trust → Networks → Tunnels」建立通道，在 NAS 以 Docker 執行 cloudflared
2. Public hostname（例 `relay.example.com`）指向 `http://<NAS 的 IP>:8787`
3. 中繼加環境變數 `TRUST_PROXY=1`（限流以真實來源 IP 計算），`PUBLIC_URL=https://relay.example.com`

### NAS 免費網域（沒有網域、沒有憑證）
1. Synology：「控制台 → 外部存取 → DDNS」新增 Synology 的 `<名稱>.synology.me`，勾選 Let's Encrypt 憑證；「登入入口 → 進階 → 反向代理」把 `https://<名稱>.synology.me:8443` 轉到 `http://localhost:8787`
2. QNAP：myQNAPcloud 註冊 `<名稱>.myqnapcloud.com` 並安裝 Let's Encrypt 憑證，「網頁伺服器 → 反向代理」轉到 `http://localhost:8787`
3. 中繼加 `TRUST_PROXY=1` 與 `PUBLIC_URL`；外出用要在路由器只轉那一個 port
4. 只在家裡用也可以不開 port：路由器要支援 NAT loopback，或用 relay/README.md 的「DuckDNS＋Caddy DNS 驗證」

> 只在家裡用 `http://` 也可以：中繼 0.4.0 起裝置不再送出同步權杖本身（權杖證明，relay/README.md），同一個 Wi-Fi 的人只看得到連線時間與流量大小。

### 路由器轉 port＋DDNS
1. NAS 申請 DDNS 與 Let's Encrypt 憑證，用 NAS 的反向代理把 `https://relay.<你的 DDNS>` 轉到 `http://localhost:8787`
2. 路由器只轉 443 到 NAS；中繼加 `TRUST_PROXY=1` 與 `PUBLIC_URL`

## 4. 狀態與更新

- App「家裡的伺服器」顯示目前經由家裡網路或外網、中繼版本、剩餘空間；版本較舊或空間不足 1 GB（或 5%）時提示
- 更新：Container Manager／Container Station 的專案按「停止 → 拉取映像（或重新建置）→ 啟動」，或 `docker compose pull && docker compose up -d`
- 備份：備份 `data` 資料夾即可（內容是密文與權杖雜湊）

## 5. 環境變數

見 `relay/README.md`。NAS 相關：`PUBLIC_URL`（外出用網址，放進 QR）、`SETUP_PAGE=0`（關閉設定網頁）、`MDNS=0`（關閉區網廣播）、`AUTO_SECRET`（映像預設 1）、`RELAY_SECRET`（自訂管理密碼，優先於自動產生的）。

## 6. 需擁有者實機確認

- Synology／QNAP 安裝步驟與畫面名稱、host 網路下的區網廣播、Tailscale serve
- Android「家裡找到的伺服器」（新增原生模組 `expo-lan-discovery`，需 `npx expo prebuild --clean` 重新打包）：各廠牌手機搜尋、Wi-Fi 省電模式
- 映像第一次發布後在 GitHub Packages 設為公開（已完成可略過）
