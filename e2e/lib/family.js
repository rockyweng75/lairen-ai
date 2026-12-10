// 兩位成員的家（#80 共用）：爸爸 A 建立家庭並連上中繼，媽媽 B 用邀請碼加入。
// family(browser, { app, relay, modules }) → { A, B, errs }
const { acceptConsent } = require('./consent');
const { hh } = require('./household');

const BLOCK = ['https://api.open-meteo.com/**', 'https://air-quality-api.open-meteo.com/**', 'https://vipmbr.cpc.com.tw/**', 'https://data.gov.tw/**', 'https://www.dgpa.gov.tw/**', 'https://invoice.etax.nat.gov.tw/**', 'https://data.fda.gov.tw/**'];

async function family(browser, { app, relay, clock } = {}) {
  const errs = [];
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  async function page(name) {
    const ctx = await browser.newContext(phone);
    for (const host of BLOCK) await ctx.route(host, (r) => r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: '' }));
    const p = await ctx.newPage();
    if (clock) await p.clock.install({ time: clock });
    p.on('pageerror', (e) => errs.push(`${name}: ${String(e).slice(0, 200)}`));
    return p;
  }
  const [A, B] = [await page('A'), await page('B')];
  await A.goto(`${app}/`);
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-skip').click();
  await A.getByTestId('home-scan').waitFor();
  await A.goto(`${app}/household`);
  await (await hh(A, 'sync')).getByTestId('setup-relay').click();
  await A.getByTestId('relay-url').fill(relay);
  await A.getByTestId('relay-secret').fill('test-secret');
  await A.getByTestId('relay-save').click();
  await A.getByText('已連上家裡的伺服器，開始同步').waitFor();
  await A.goto(`${app}/household`);
  await (await hh(A, 'family')).getByTestId('invite-open').click();
  const code = (await A.getByTestId('invite-text').textContent()).trim();
  await A.mouse.click(195, 40);
  await B.goto(`${app}/`);
  await acceptConsent(B);
  await B.getByTestId('go-join').click();
  await B.getByTestId('join-code').fill(code);
  await B.getByTestId('join-name').fill('媽媽');
  await B.getByTestId('join-submit').click();
  await B.getByTestId('tab-home').waitFor({ timeout: 20000 });
  return { A, B, errs };
}

/** 等到條件成立（同步需要幾秒） */
async function until(fn, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    try { if (await fn()) return true; } catch { /* 重試 */ }
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 500));
  }
}

module.exports = { family, until };
