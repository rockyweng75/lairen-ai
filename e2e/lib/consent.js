// 使用聲明（#90）：首次開啟先勾「我已閱讀並同意」再按「同意並繼續」，之後才是首次設定的歡迎頁。
// 同一個瀏覽器環境（共用本機儲存）已經同意過就直接是歡迎頁，所以兩種都接受。
async function acceptConsent(page, { timeout = 30000 } = {}) {
  const check = page.getByTestId('consent-check');
  const welcome = page.getByTestId('go-create');
  await Promise.race([check.waitFor({ timeout }), welcome.waitFor({ timeout })]);
  if (await check.isVisible().catch(() => false)) {
    await check.click();
    await page.getByTestId('consent-accept').click();
    await welcome.waitFor({ timeout });
  }
}
module.exports = { acceptConsent };
