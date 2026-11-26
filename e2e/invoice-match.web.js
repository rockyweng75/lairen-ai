const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
// 用法：網頁版（8081）啟動後執行 node e2e/invoice-match.web.js <截圖資料夾>；發票配對建議與整批快捷（issue #35），用假發票 QR
const SHOTS = process.argv[2] ?? '.';
const hex = (n) => n.toString(16).toUpperCase().padStart(8, '0');
const left = (number, items) => {
  const total = items.reduce((n, [, q, p]) => n + q * p, 0);
  return `${number}1151117${'5678'}${hex(Math.round(total / 1.05))}${hex(total)}00000000${'22555003'}${'B'.repeat(24)}:**********:${items.length}:${items.length}:1:` + items.map(([n, q, p]) => `${n}:${q}:${p}`).join(':');
};
const ITEMS = [['舒潔抽取式衛生紙100抽x12包', 1, 219], ['光泉鮮乳936ml', 2, 95], ['義美蛋10入', 1, 69], ['好市多咖啡豆1.13kg', 1, 70], ['購物袋', 1, 2]];
(async () => {
  const browser = await chromium.launch();
  const A = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e)));
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });
  const scan = async (text) => { await A.getByTestId('scan-input').fill(text); await A.getByTestId('scan-submit').click(); };
  const txt = async (id) => (await A.getByTestId(id).textContent()).replace(/\s+/g, ' ').trim();

  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('媽媽');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('space-儲藏室').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-next').click(); // 預設 6 項：衛生紙、洗衣精、洗碗精、白米、雞蛋、鮮奶
  await A.getByTestId('onboarding-card').waitFor();

  await A.getByTestId('home-scan').click();
  await scan(left('AB00000001', ITEMS));
  await A.getByTestId('invoice-head').waitFor();
  console.log('summary:', await txt('invoice-summary'));
  console.log('line1:', await txt('invoice-line-1'));
  console.log('line3:', await txt('invoice-line-3'));
  await shot('i1-invoice');

  // 配對面板：搜尋框預填關鍵字，建議排最前面
  await A.getByTestId('invoice-match-1').click();
  await A.getByTestId('match-sheet').waitFor();
  console.log('search prefill:', await A.getByTestId('match-search').inputValue());
  console.log('first option:', await A.locator('[data-testid^="match-"][data-testid$="-1"]').first().getAttribute('data-testid'));
  await shot('i2-sheet');
  await A.getByTestId('match-search').fill('洗');
  console.log('search 洗:', await A.locator('[data-testid^="match-洗"]').count(), 'options');
  await A.keyboard.press('Escape');
  await A.mouse.click(195, 60);
  await A.getByTestId('match-sheet').waitFor({ state: 'hidden' }).catch(() => {});

  await A.getByTestId('invoice-apply-all').click();
  await A.getByTestId('invoice-new-3').click();
  await A.getByTestId('invoice-rest-ledger').click();
  console.log('after bulk:', await txt('invoice-summary'));
  console.log('line3 after:', await txt('invoice-line-3'));
  console.log('save:', await txt('invoice-save'));
  await shot('i3-bulk');
  await A.getByTestId('invoice-save').click();
  await A.waitForURL(/purchase\//);
  console.log('purchase page:', new URL(A.url()).pathname.startsWith('/purchase/'));

  // 第二張：同一賣方、同樣品名 → 直接配對（記住的對應）
  await A.goto('http://localhost:8081/scan');
  await scan(left('AB00000002', ITEMS.slice(0, 4)));
  await A.getByTestId('invoice-head').waitFor();
  console.log('2nd summary:', await txt('invoice-summary'));
  console.log('2nd line3:', await txt('invoice-line-3'));
  console.log('errors:', errs.length ? errs : 'none');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
