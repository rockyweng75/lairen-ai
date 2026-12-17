const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
// 用法：網頁版（8081）啟動後執行 node e2e/m3.web.js <截圖資料夾>；不需要伺服器；需要 Playwright
const SHOTS = process.argv[2] ?? '.';
const hex = (n) => n.toString(16).toUpperCase().padStart(8, '0');
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// 發票日期用今天（民國年 YYYMMDD），家計簿本月才看得到這兩筆
const now = new Date();
const roc = `${now.getFullYear() - 1911}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
const fails = [];
const check = (ok, msg) => { console.log(ok ? '✓' : '✗', msg); if (!ok) fails.push(msg); };
const left = (number, items, count = items.length, enc = 1, totalOverride) => {
  const total = totalOverride ?? items.reduce((n, [, q, p]) => n + q * p, 0);
  return `${number}${roc}${'5678'}${hex(Math.round(total / 1.05))}${hex(total)}00000000${'22099131'}${'B'.repeat(24)}:**********:${items.length}:${count}:${enc}:` + items.map(([n, q, p]) => `${enc === 2 ? b64(n) : n}:${q}:${p}`).join(':');
};
(async () => {
  const browser = await chromium.launch();
  const A = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', String(e).slice(0, 200)); });
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png` });
  const scan = async (text) => { await A.getByTestId('scan-input').fill(text); await A.getByTestId('scan-submit').click(); };

  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-next').click();
  await A.getByText('填寫常用物品的數量').click();
  for (let i = 0; i < 9; i++) await A.getByTestId('qty-衛生紙-plus').click();
  await A.getByTestId('qty-save').click();
  await A.getByTestId('home-scan').waitFor();

  // 新條碼 → 歸到衛生紙（掃一次＝1 串）→ 入庫
  await A.getByTestId('home-scan').click();
  await scan('4710088432018');
  await A.getByTestId('fresh-sheet').waitFor();
  await A.getByTestId('fresh-bind-衛生紙-串').click();
  await A.getByTestId('barcode-confirm').waitFor();
  await A.waitForTimeout(300);
  await shot('s1-barcode-sheet');
  await A.getByTestId('barcode-confirm').click();
  await A.getByText('已入庫「衛生紙」1 串（12 包）').waitFor();
  // 連續掃描：用掉
  await A.getByTestId('scan-continuous').click();
  await scan('4710088432018');
  await A.getByTestId('barcode-action-Use').click();
  await A.getByTestId('barcode-confirm').click();
  await A.getByText('已用掉「衛生紙」1 串（12 包）').last().waitFor();
  console.log('barcode in/use ok');

  // 庫存低於安全存量 → 清單；掃發票
  const inv1 = left('AB12345678', [['衛生紙12捲', 2, 89], ['洋芋片', 1, 95]]);
  const t0 = Date.now();
  await scan(inv1);
  await A.getByTestId('invoice-head').waitFor();
  await A.getByTestId('invoice-match-0').click();
  await A.getByTestId('match-衛生紙-12').click();
  await A.getByTestId('invoice-store').fill('全聯');
  await shot('s2-invoice');
  await A.getByTestId('invoice-save').click();
  // 存好直接開「這次採購」詳情頁，提示列用完成式（可復原）
  await A.waitForURL(/\/purchase\/[^/?]+/);
  await A.getByText(/已完成採購・入庫 1 項・記帳 NT\$ 273/).waitFor();
  console.log('invoice saved in', Math.round((Date.now() - t0) / 1000), 's (automation)');

  // 重複發票擋下
  await A.goto('http://localhost:8081/scan');
  await scan(inv1);
  check((await A.getByTestId('scan-notice').textContent()).includes('不會重複記帳'), '重複發票擋下');
  await shot('s3-duplicate');

  // 第二張發票：同賣方自動配對、右 QR 接續
  const inv2 = left('CD87654321', [['衛生紙12捲', 1, 89]], 2, 2, 139);
  await scan(inv2);
  await A.getByText('品項還沒讀完，請掃描發票右側的 QR Code。').waitFor();
  check(await A.getByTestId('invoice-store').inputValue() === '全聯', '同賣方自動帶入商店');
  await A.getByTestId('scan-input').last().fill(`**${b64('可樂')}:2:25`);
  await A.getByTestId('scan-submit').last().click();
  await A.getByTestId('invoice-line-1').waitFor();
  console.log('line0:', (await A.getByTestId('invoice-line-0').textContent()).replace(/\s+/g, ' '));
  await shot('s4-auto-match');
  await A.getByTestId('invoice-save').click();
  await A.waitForURL(/\/purchase\/[^/?]+/);
  await A.getByText(/已完成採購・入庫 1 項・記帳 NT\$ 139/).waitFor();

  await A.goto('http://localhost:8081/items');
  await A.getByTestId('item-衛生紙-card').click();
  check((await A.getByTestId('stock-display').textContent()).includes('45 包'), '衛生紙庫存 45 包');
  await A.goto('http://localhost:8081/ledger');
  check((await A.getByTestId('ledger-expense').textContent()).includes('NT$ 412'), '家計簿本月支出 NT$ 412');
  check(!errs.length, `沒有頁面錯誤${errs.length ? `：${errs[0]}` : ''}`);
  await browser.close();
  if (fails.length) { console.error(`FAILED ${fails.length} 項`); process.exit(1); }
  console.log('全部通過');
})().catch((e) => { console.error('FAILED', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
