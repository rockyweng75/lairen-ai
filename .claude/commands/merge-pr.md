合併已審過的 PR。$ARGUMENTS 可指定 PR 編號（預設：剛審過的）。

> 雲端環境擋 GraphQL，一律用 `gh api` REST（repo：rockyweng75/lairen-ai），不要用 `gh pr`／`gh issue`。

1. 依序合併（堆疊 PR 從最底層開始）：`gh api -X PUT repos/rockyweng75/lairen-ai/pulls/{n}/merge -f merge_method=merge`
2. 下一個堆疊 PR：`gh api -X PATCH repos/rockyweng75/lairen-ai/pulls/{n} -f base=main`，把 main 合進該分支、解決衝突（文件雙方內容都保留、章節編號不要撞）、跑相關測試與 tsc，推上去再合併
3. 確認對應 issue 已關閉（`gh api repos/rockyweng75/lairen-ai/issues/{N}`）；更新 docs/NEXT.md 的「目前狀態」
4. 精簡回報：合併了哪些、處理了哪些衝突、需要實機測試的項目
