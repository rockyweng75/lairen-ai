合併已審過的 PR。$ARGUMENTS 可指定 PR 編號（預設：剛審過的）。

1. 依序合併（堆疊 PR 從最底層開始）：`gh pr merge N --merge`
2. 下一個堆疊 PR：`gh pr edit N --base main`，把 main 合進該分支、解決衝突（文件雙方內容都保留、章節編號不要撞）、跑相關測試與 tsc，推上去再合併
3. 確認對應 issue 已關閉；更新 docs/NEXT.md 的「目前狀態」
4. 精簡回報：合併了哪些、處理了哪些衝突、需要實機測試的項目
