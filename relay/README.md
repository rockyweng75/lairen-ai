# 居家倉管 同步中繼（家裡自架）

只存放 App 用家庭金鑰加密過的變更紀錄與照片，**看不到任何內容**。

```bash
docker build -t home-relay relay
docker run -d --name home-relay -p 8787:8787 -v home-relay:/data -e RELAY_SECRET=自訂管理密碼 home-relay
```

- App：家庭 → 同步方式 → 家裡的伺服器，輸入 `http://<這台電腦的區網 IP>:8787` 與管理密碼
- 在外面使用：透過 Tailscale 等方式連回家
- 備份：備份 `/data` 這個 volume 即可（內容是密文）
