審查開著的 PR（不含 dependabot，除非我指定）。$ARGUMENTS 可指定 PR 編號。

1. `gh pr list` 列出 PR；看 CI（`gh pr checks`），CodeQL 失敗可忽略
2. 對照 issue 規格（`gh issue view N --comments`，留言中擁有者決定優先）與 CLAUDE.md 規則審查：安全（金鑰、加密區、§8 線上送出範圍、上鎖模組、外部輸入）、寫入走 mutations、tokens、台灣繁體中文介面
3. 堆疊 PR 試合併檢查衝突（`git merge --no-commit` 後 abort）
4. 只跑相關測試：`npm test -w @home/shared`、`npm test -w app`、`cd app && npx tsc --noEmit`
5. 用表格精簡回報：每個 PR 的重點、問題、需要實機測試的項目；有問題直接修在 PR 分支並說明。**不要合併**，等我說「合併」
