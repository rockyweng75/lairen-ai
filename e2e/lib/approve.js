// issue 253：新家庭連上中繼後自動「只接受裝置簽章」，新裝置用邀請碼加入時要家人在安全性頁核准。
// joinApproved(joiner, approver, doneTestId)：按「加入」→ 出現待核准就由 approver 核准 → 再按一次「加入」
async function joinApproved(joiner, approver, done = 'tab-home', timeout = 20000) {
  await joiner.getByTestId('join-submit').click();
  const pending = joiner.getByText('已送出這台的加入要求', { exact: false });
  const home = joiner.getByTestId(done);
  const first = await Promise.race([
    pending.waitFor({ timeout }).then(() => 'pending', () => null),
    home.waitFor({ timeout }).then(() => 'done', () => null),
  ]);
  if (first === 'done') return;
  if (first !== 'pending') throw new Error(`加入逾時：沒有看到 ${done} 也沒有待核准提示`);
  const back = approver.url();
  await approver.goto(new URL('/security', back).toString());
  const approve = approver.locator('[data-testid^="relay-approve-"]');
  await approve.first().waitFor({ timeout: 15000 });
  await approve.first().click();
  await approver.getByText('已核准', { exact: false }).waitFor();
  await approver.goto(back);
  await joiner.getByTestId('join-submit').click();
  await home.waitFor({ timeout });
}

module.exports = { joinApproved };
