const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
// 用法：網頁版（8081）啟動後執行 node e2e/records.web.js <截圖資料夾>；紀錄畫面的月份＋日期分組與期間篩選（issue #36）
const SHOTS = process.argv[2] ?? '.';
const hex = (n) => n.toString(16).toUpperCase().padStart(8, '0');
const taipei = (offsetDays = 0) => new Date(Date.now() + 8 * 3600e3 + offsetDays * 86400e3).toISOString().slice(0, 10);
const roc = (iso) => `${Number(iso.slice(0, 4)) - 1911}${iso.slice(5, 7)}${iso.slice(8, 10)}`;
const left = (number, iso, items) => {
  const total = items.reduce((n, [, q, p]) => n + q * p, 0);
  return `${number}${roc(iso)}${'5678'}${hex(Math.round(total / 1.05))}${hex(total)}00000000${'22555003'}${'B'.repeat(24)}:**********:${items.length}:${items.length}:1:` + items.map(([n, q, p]) => `${n}:${q}:${p}`).join(':');
};
(async () => {
  const browser = await chromium.launch();
  const A = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e)));
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });
  const scan = async (text) => { await A.getByTestId('scan-input').fill(text); await A.getByTestId('scan-submit').click(); };
  const days = async () => A.locator('[data-testid^="purchase-day-"]').evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, ' ')));
  const months = async () => A.locator('[data-testid^="purchase-month-"] > div:first-child').evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, ' ')));

  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('媽媽');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-next').click();
  await A.getByTestId('onboarding-card').waitFor();

  const today = taipei();
  const lastMonth = (() => { const y = +today.slice(0, 4); const m = +today.slice(5, 7); return m === 1 ? `${y - 1}-12-15` : `${y}-${String(m - 1).padStart(2, '0')}-15`; })();
  const invoices = [['AB00000011', today, [['光泉鮮乳936ml', 1, 95]]], ['AB00000012', today, [['義美蛋10入', 1, 69]]], ['AB00000013', taipei(-1), [['白蘭洗衣精', 1, 199]]], ['AB00000014', lastMonth, [['池上米3kg', 1, 350]]]];
  for (const [no, d, items] of invoices) {
    await A.goto('http://localhost:8081/scan');
    await scan(left(no, d, items));
    await A.getByTestId('invoice-head').waitFor();
    await A.getByTestId('invoice-store').fill('全聯');
    if (await A.getByTestId('invoice-apply-all').isEnabled().catch(() => false)) await A.getByTestId('invoice-apply-all').click();
    await A.getByTestId('invoice-save').click();
    await A.waitForURL(/purchase\//);
  }

  await A.goto('http://localhost:8081/purchase');
  await A.getByTestId('purchase-period-all').waitFor();
  console.log('months:', await months());
  console.log('days:', await days());
  await shot('r1-purchases');
  await A.getByTestId('purchase-period-month').click();
  console.log('本月 days:', await days());
  await A.getByTestId('purchase-period-lastMonth').click();
  console.log('上個月 days:', await days());
  await A.getByTestId('purchase-period-week').click();
  console.log('本週 count:', await A.locator('[data-testid^="purchase-全聯"]').count());
  await A.getByTestId('purchase-period-custom').click();
  await A.getByTestId('purchase-period-from').fill(taipei(-1));
  await A.getByTestId('purchase-period-to').fill(taipei(-1));
  await A.getByTestId('purchase-period-apply').click();
  console.log('自訂 chip:', await A.getByTestId('purchase-period-custom').textContent(), 'days:', await days());
  await shot('r2-custom');

  // 異動紀錄：月份標題＋期間
  await A.goto('http://localhost:8081/history');
  await A.getByTestId('act-period-all').waitFor();
  console.log('activity months:', await A.locator('[data-testid^="act-month-"]').count());
  await A.getByTestId('act-period-lastMonth').click();
  console.log('activity 上個月（採購入庫以登錄日計）:', await A.locator('[data-testid^="act-month-"]').evaluateAll((els) => els.map((e) => e.textContent.slice(0, 40))));
  await shot('r4-activity');
  // 已買
  await A.goto('http://localhost:8081/shopping');
  await A.getByTestId('shop-view').getByText('已買').click();
  console.log('bought months:', await A.locator('[data-testid^="bought-month-"]').count());
  await A.getByTestId('bought-period-month').click();
  console.log('bought 本月 months:', await A.locator('[data-testid^="bought-month-"]').count());
  await shot('r3-bought');
  console.log('errors:', errs.length ? errs : 'none');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
