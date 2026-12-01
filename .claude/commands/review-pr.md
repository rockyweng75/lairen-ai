審查開著的 PR（不含 dependabot，除非我指定）。$ARGUMENTS 可指定 PR 編號。

> 雲端環境擋 GraphQL，一律用 `gh api` REST（repo：rockyweng75/lairen-ai），不要用 `gh pr`／`gh issue`。

1. 列出 PR：`gh api 'repos/rockyweng75/lairen-ai/pulls?state=open&per_page=100'`；PR 資訊 `…/pulls/{n}`、檔案 `…/pulls/{n}/files`；看 CI：`gh api repos/rockyweng75/lairen-ai/commits/{sha}/check-runs`（sha 取自 PR 的 head.sha），CodeQL 失敗可忽略
2. 對照 issue 規格（`gh api repos/rockyweng75/lairen-ai/issues/{N}` 與 `…/issues/{N}/comments`，留言中擁有者決定優先）與 CLAUDE.md 規則審查：安全（金鑰、加密區、§8 線上送出範圍、上鎖模組、外部輸入）、寫入走 mutations、tokens、台灣繁體中文介面
3. 取得 diff：`git fetch origin pull/{n}/head` 後 `git diff origin/main...FETCH_HEAD`；堆疊 PR 試合併檢查衝突（`git merge --no-commit` 後 abort）
4. 只跑相關測試：`npm test -w @home/shared`、`npm test -w app`、`cd app && npx tsc --noEmit`
5. 用表格精簡回報：每個 PR 的重點、問題、需要實機測試的項目；有問題直接修在 PR 分支並說明。**不要合併**，等我說「合併」
