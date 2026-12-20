# 居家倉管 同步中繼（家裡自架）

只存放 App 用家庭金鑰加密過的變更紀錄與照片，**看不到任何內容**。

**NAS 一鍵安裝與手機配對：見 [docs/nas-relay.md](../docs/nas-relay.md)**（映像 `ghcr.io/rockyweng75/lairen-relay`、`docker-compose.yml`）。

```bash
docker compose -f relay/docker-compose.yml up -d    # 或自行建置：docker build -t lairen-relay relay
```

- 配對：在家裡網路用瀏覽器開 `http://<IP>:8787/setup`，App「家庭與設定 → 同步 → 家裡的伺服器 → 掃描中繼 QR Code」
- 也可手動：App 輸入網址與管理密碼（`data/relay-secret` 或 `RELAY_SECRET`）。**建議用 HTTPS**（見下方「自架 TLS」）
- `http://` 只接受家裡的網路（`192.168.x.x`、`10.x.x.x`、`172.16–31.x.x`、`127.0.0.1`），App 會提示不是 HTTPS；外部網址（公網）一律要 HTTPS。正式版 Android 預設放行區網明文（app.json `extra.allowLanCleartext: true`），由 App 內檢查只允許私有網段；想在系統層完全禁止明文可改成 `false` 重新打包（#57、PR #78）
- 在外面使用：透過 Tailscale 等方式連回家
- 備份：備份 `/data` 這個 volume 即可（內容是密文）

## 環境變數

| 變數 | 預設 | 說明 |
|---|---|---|
| `PORT` | 8787 | 監聽埠 |
| `DATA_DIR` | `./data` | 資料夾（只有密文與權杖雜湊） |
| `RELAY_SECRET` | 無 | 登記新家庭需要的管理密碼（優先於自動產生的） |
| `AUTO_SECRET` | 映像 `1` | 沒設 `RELAY_SECRET` 時自動產生管理密碼存 `DATA_DIR/relay-secret`（權限 600） |
| `PUBLIC_URL` | 無 | 外出用網址（https），放進配對 QR，App 在家裡網路連不上時自動改用 |
| `SETUP_PAGE` | 開啟 | `0`＝關閉設定網頁 `/setup`（只限家裡網路直接連線） |
| `MDNS` | 開啟 | `0`＝關閉區網廣播 `_lairen._tcp`（Docker 需 `network_mode: host` 才廣播得到家裡網路） |
| `RATE_LIMIT_PER_MIN` | 1200 | 每個來源 IP 每分鐘的請求上限（同一個 Wi-Fi 的家人共用一個 IP），0＝關閉 |
| `AUTH_FAIL_LIMIT_PER_MIN` | 30 | 每個來源 IP 每分鐘權杖或管理密碼錯誤的上限；超過後一分鐘內該 IP 全部回 429 |
| `TRUST_PROXY` | 未設 | 放在反向代理後面時設 `1`，改用 `X-Forwarded-For` 的最後一個位址（代理加上的）判斷來源 IP；前面的位址可被偽造，不採用（沒有代理時不要設） |

限流只記在記憶體，重啟後歸零。安全設計見 `docs/security.md`。

## 裝置簽章（#59）

- App 第一次同步時自動登記這台的簽章公鑰（`meta.json` 的 `devices`，只有公鑰）；之後每個請求帶 `X-Lairen-Device`、`X-Lairen-Ts`、`X-Lairen-Nonce`、`X-Lairen-Sig`
- 家人可在 App「安全性 → 同步簽章」開啟「只接受裝置簽章」（`meta.json` 的 `signedOnly`）：只有權杖的請求一律 401；新裝置自行登記後進入 `pending`，由已登記的裝置核准
- 所有已登記的裝置都遺失時：管理者停掉中繼、把該家庭 `meta.json` 的 `"signedOnly": true` 改成 `false` 再啟動
- 中繼需要大致正確的時間（與手機相差 5 分鐘內）

## 權杖證明（0.4.0 起，#253）

同步內容本來就是家庭金鑰加密的密文。0.4.0 起，已在中繼登記簽章公鑰的裝置**不再送出同步權杖本身**：每個請求帶裝置簽章（方法、路徑、body 雜湊、時間、nonce）加上權杖證明 `X-Lairen-Proof: HMAC-SHA256(SHA-256(權杖), 簽章字串)`。
- 走 `http://` 被同一個 Wi-Fi 的人看到也不能重用：時間差超過 5 分鐘拒絕、nonce 只能用一次、證明綁在路徑與內容上
- 中繼只存權杖雜湊；登記家庭、換權杖、設定親友圈唯讀權杖時 App 也只送雜湊
- 換權杖後舊的證明立刻只剩唯讀（被移除的裝置就算公鑰還留在中繼也不能寫）；偷到中繼的 `meta.json` 也偽造不了，因為還要裝置私鑰簽章
- App 依 `/health` 的 `features: ["token-proof"]` 判斷；舊版中繼照舊送權杖，舊版 App 照舊可用
- 家人移除成員或裝置時，那台的公鑰退役 30 天：只能讀到移除當下為止的紀錄（收到自己被移除的通知），之後失效
- 新建的家庭在第一台裝置登記後自動開啟「只接受簽章」，之後新裝置要家人在「安全性 → 同步簽章」核准；已在使用的家庭不自動開啟
- 仍看得到的：連線時間、流量大小、家庭 id。介意的話照下方改用 HTTPS

## 自架 TLS（建議）

改用 HTTPS 可以連流量一起加密。沒有網域、沒有憑證也有免費做法，依難易度：

| 做法 | 要買網域 | 家人要裝東西 | 外出可用 | 對外開 port | 難度 |
|---|---|---|---|---|---|
| **Tailscale** | 不用 | 要（Tailscale App） | 可以 | 不用 | 最簡單（**首選**） |
| NAS 免費網域＋Let's Encrypt | 不用（`synology.me`／myQNAPcloud） | 不用 | 可以（要轉 port）或只在家用 | 外出才要 | 中 |
| 免費 DDNS（DuckDNS）＋Caddy DNS 驗證 | 不用 | 不用 | 只在家用（不開 port） | 不用 | 中 |
| Caddy＋自己的網域 | 要 | 不用 | 看設定 | 看設定 | 中 |
| 只在家用 `http://` | 不用 | 不用 | 不行 | 不用 | 最簡單（權杖證明已保護權杖） |

1. **Tailscale（最簡單）**：中繼主機與手機都裝 Tailscale，主機上執行 `tailscale serve --bg --https=443 http://localhost:8787`，App 填 `https://<主機名>.<tailnet>.ts.net`。憑證由 Tailscale 自動申請與更新，在外面也能用
2. **Caddy 反向代理**（有網域名稱時）：`Caddyfile` 寫
   ```
   relay.example.com {
     reverse_proxy localhost:8787
   }
   ```
   Caddy 自動申請 Let's Encrypt 憑證；中繼加 `TRUST_PROXY=1`。只在家裡用可用 DNS 驗證（`tls { dns <你的 DNS 服務> }`），不必對外開 port
3. **NAS 內建反向代理**（Synology／QNAP）：在 NAS 的「反向代理」把 `https://relay.<你的網域>` 轉到 `http://localhost:8787`，套用 NAS 申請的 Let's Encrypt 憑證
4. **NAS 免費網域**（沒有網域時）：
   - Synology：「控制台 → 外部存取 → DDNS」新增，服務供應商選 Synology，取得 `<名稱>.synology.me`，勾選「從 Let's Encrypt 取得憑證」；再到「控制台 → 登入入口 → 進階 → 反向代理」把 `https://<名稱>.synology.me:8443` 轉到 `http://localhost:8787`
   - QNAP：myQNAPcloud 註冊 `<名稱>.myqnapcloud.com`，在「myQNAPcloud → SSL 憑證」下載安裝 Let's Encrypt 憑證，「控制台 → 網頁伺服器 → 反向代理」轉到 `http://localhost:8787`
   - 只在家用：路由器要支援 NAT loopback（或在家裡 DNS 把網域指到 NAS 的內網 IP）；外出用才需要轉 port（建議用非 443 的 port，只轉這一個）
   - 中繼加 `TRUST_PROXY=1`
5. **免費 DDNS＋Caddy DNS 驗證**（不開任何 port）：到 duckdns.org 申請 `<名稱>.duckdns.org` 與 token，DNS 指到中繼主機的內網 IP（例 `192.168.1.10`）。用含 DuckDNS 外掛的 Caddy 映像（例 `xcaddy build --with github.com/caddy-dns/duckdns`），`Caddyfile`：
   ```
   <名稱>.duckdns.org {
     tls {
       dns duckdns {env.DUCKDNS_TOKEN}
     }
     reverse_proxy localhost:8787
   }
   ```
   Let's Encrypt 用 DNS 驗證發憑證，不需要對外開 port；App 填 `https://<名稱>.duckdns.org`（只在家裡網路連得到）。中繼加 `TRUST_PROXY=1`。DuckDNS token 只放在 Caddy 主機的環境變數，不要放進 App

自簽憑證 Android 預設不信任（App 只信任系統憑證），不建議使用。
