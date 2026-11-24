# 居家倉管 同步中繼（家裡自架）

只存放 App 用家庭金鑰加密過的變更紀錄與照片，**看不到任何內容**。

```bash
docker build -t home-relay relay
docker run -d --name home-relay -p 8787:8787 -v home-relay:/data -e RELAY_SECRET=自訂管理密碼 home-relay
```

- App：家庭 → 同步方式 → 家裡的伺服器，輸入 `http://<這台電腦的區網 IP>:8787` 與管理密碼
- 在外面使用：透過 Tailscale 等方式連回家
- 備份：備份 `/data` 這個 volume 即可（內容是密文）

## 環境變數

| 變數 | 預設 | 說明 |
|---|---|---|
| `PORT` | 8787 | 監聽埠 |
| `DATA_DIR` | `./data` | 資料夾（只有密文與權杖雜湊） |
| `RELAY_SECRET` | 無 | 登記新家庭需要的管理密碼（建議一定要設） |
| `RATE_LIMIT_PER_MIN` | 1200 | 每個來源 IP 每分鐘的請求上限（同一個 Wi-Fi 的家人共用一個 IP），0＝關閉 |
| `AUTH_FAIL_LIMIT_PER_MIN` | 30 | 每個來源 IP 每分鐘權杖或管理密碼錯誤的上限；超過後一分鐘內該 IP 全部回 429 |
| `TRUST_PROXY` | 未設 | 放在反向代理後面時設 `1`，改用 `X-Forwarded-For` 判斷來源 IP（沒有代理時不要設，否則可被偽造） |

限流只記在記憶體，重啟後歸零。安全設計見 `docs/security.md`。
