// 記一筆（#62 快速記帳）：家計簿「＋」開快速記帳，自訂數字鍵輸入金額，「備註」展開說明。
// 「記住上次」會沿用上一次的共用／個人，所以每次明確選一次。
async function addEntry(page, { amount, note = '', personal = false }) {
  await page.getByTestId('entry-add').click();
  await page.getByTestId('quick-entry-settings').click();
  await page.getByTestId(personal ? 'quick-entry-personal' : 'quick-entry-shared').click();
  for (const d of String(amount)) await page.getByTestId(`key-${d}`).click();
  if (note) {
    await page.getByTestId('key-note').click();
    await page.getByTestId('quick-entry-note').fill(note);
  }
  await page.getByTestId('key-save').click();
  await page.getByTestId('quick-entry').waitFor({ state: 'detached' }).catch(() => {});
}
module.exports = { addEntry };
