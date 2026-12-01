把我描述的想法整理成 GitHub issue。$ARGUMENTS 是想法。

> 雲端環境擋 GraphQL，一律用 `gh api` REST（repo：rockyweng75/lairen-ai），不要用 `gh issue`／`gh label list`。

1. 先查現況（相關程式與 docs/INDEX.md 的章節），確認沒有重複的 issue（`gh api 'repos/rockyweng75/lairen-ai/issues?state=open&per_page=100'`，含 `pull_request` 欄位者是 PR，略過）
2. 寫 issue：擁有者需求（日期）、規格、安全與隱私（金鑰、§8、上鎖、個人帳）、驗收（單元測試、e2e、tsc、建置、需實機項目、要更新的文件）
3. 開 issue：`gh api repos/rockyweng75/lairen-ai/issues -f title=… -f body=… -f 'labels[]=待排程'`；需要決定的地方用問題列給我，不要自己假設重大取捨
4. 精簡回報 issue 編號與要我決定的事
