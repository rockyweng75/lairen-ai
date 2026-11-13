# 居家倉管

一家人共用的居家管理 App：居家倉管、家計簿、家庭計劃、車輛管理，結合 AI 助手對話與傳統表單。

- 技術：React Native（Expo, TypeScript）＋ NestJS ＋ Drizzle ORM ＋ PostgreSQL ＋ Socket.IO（全 TypeScript）
- 規格：`docs/data-model.md`、`docs/handoff.md`
- 設計：`design/`（tokens 與 15 個元件）

## 雲端開發
1. claude.ai/code 選此 repo
2. 環境的 Setup script 貼上 `scripts/cloud-setup.sh`（啟動 PostgreSQL）
3. 第一個任務見 `docs/handoff.md` 第 8 節

## 本機開發
```bash
npm install
bash scripts/cloud-setup.sh        # 啟動 PostgreSQL 並建立 home / home_inventory（本機可自行準備）
npm run db:migrate -w api
npm run dev -w api                 # http://localhost:3000
EXPO_PUBLIC_API_URL=http://<電腦區網 IP>:3000 npm start -w app   # 手機用 Expo Go 掃描
```
進度與未完成項目見 `docs/progress.md`。
