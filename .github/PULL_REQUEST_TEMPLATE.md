Closes #

## 做了什麼

## 驗證
<!-- 單元測試、typecheck、web 匯出、跑了哪些 e2e -->

## 待實機
<!-- 需要在手機上確認的項目；沒有就寫「無」 -->

## 送審清單
- [ ] commit 都有 `Signed-off-by`（`git commit -s`），同意以 PolyForm Noncommercial 授權釋出
- [ ] 新業務規則有單元測試；`npm test`、`npm run typecheck` 通過
- [ ] 介面：繁體中文、只用 tokens、清單用 SwipeRow、新增編輯用 BottomSheet、刪除可復原
- [ ] 寫入都透過 mutations（軟刪除）；AI 產生的資料經使用者確認才寫入
- [ ] 金鑰與家庭資料不外流；模組上鎖時不顯示內容
- [ ] 新功能做成模組且沒有改核心檔（docs/module-guide.md）；資料表已寫進 docs/data-model.md
