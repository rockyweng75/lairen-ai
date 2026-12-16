const { chromium } = require('playwright');
const { addEntry } = require('./lib/entry');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
// 用法：中繼（8787，RELAY_SECRET=test-secret）與網頁版（8081）啟動後執行 node e2e/m2.web.js <截圖資料夾>；需要 Playwright
const SHOTS = process.argv[2] ?? '.';
(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const A = await (await browser.newContext(phone)).newPage();
  const B = await (await browser.newContext(phone)).newPage();
  const errs = [];
  for (const [n, p] of [['A', A], ['B', B]]) p.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', n, String(e).slice(0, 200)); });
  const shot = (p, n) => p.screenshot({ path: `${SHOTS}/${n}.png` });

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
  await A.getByTestId('tab-items').first().waitFor();

  // 用掉衛生紙 → 低於安全存量自動加入採購清單
  await A.getByTestId('tab-items').click();
  await A.getByTestId('item-衛生紙-card').click();
  await A.getByTestId('tx-use').click();
  await A.getByTestId('tx-qty-input').fill('6');
  await A.getByTestId('tx-submit').click();
  await A.getByText('已用掉「衛生紙」6 包').waitFor();
  await A.goto('http://localhost:8081/shopping');
  await A.getByTestId('shop-衛生紙').waitFor();
  console.log('auto added:', (await A.getByTestId('shop-衛生紙-card').textContent()).replace(/\s+/g, ' '));
  await A.getByTestId('shop-input').fill('雞');
  await A.getByTestId('shop-suggest-雞蛋').click();
  await A.getByTestId('shop-input').fill('垃圾袋（中）');
  await A.getByTestId('shop-add').click();
  await A.getByTestId('shop-垃圾袋（中）').waitFor();
  await A.getByTestId('shop-衛生紙-card').click();
  await A.getByTestId('shop-雞蛋-card').click();
  await A.getByTestId('shop-垃圾袋（中）-card').click();
  await shot(A, 'p1-shopping');
  await A.getByTestId('complete-open').click();
  await A.getByTestId('meta-expand').click();
  await A.getByTestId('meta-store').fill('全聯');
  await A.waitForTimeout(300);
  await shot(A, 'p2-complete-sheet');
  await A.getByTestId('complete-submit').click();
  await A.getByText(/已完成採購・入庫 2 項・金額待補/).waitFor();
  console.log('list after purchase:', await A.getByTestId('shop-衛生紙').count());
  await A.getByTestId('toast-undo').click();
  await A.getByText('已復原').waitFor();
  // 完成採購後會進到這次採購的詳情頁；回到採購清單
  if (!/\/shopping/.test(A.url())) await A.goto('http://localhost:8081/shopping');
  await A.getByTestId('shop-衛生紙').waitFor();
  console.log('undo restored list');
  // 再完成一次（總額留空 → 待補）
  await A.getByTestId('complete-open').click();
  await A.getByTestId('complete-submit').click();
  await A.getByText(/已完成採購/).waitFor();

  // 首頁補金額
  if (!/\/shopping/.test(A.url())) await A.goto('http://localhost:8081/shopping');
  await A.getByTestId('tab-home').click();
  await A.getByTestId('home-pending-amount').waitFor();
  await A.getByText('補金額').click();
  await A.getByTestId('amount-input').fill('389');
  await A.getByTestId('amount-save').click();
  await A.getByText('已補上金額 NT$ 389').waitFor();
  console.log('amount filled from home');

  // 補登購買
  await A.getByTestId('tab-shopping').click();
  await A.getByTestId('purchase-add').click();
  await A.getByTestId('add-next').click();
  await A.getByText('請至少加入一個品項').waitFor();
  await A.getByTestId('add-line').click();
  await A.getByTestId('picker-白米').click();
  await A.getByTestId('add-line').click();
  await A.getByTestId('picker-search').fill('洋芋片');
  await A.getByTestId('picker-ledger-only').click();
  await A.locator('[data-testid^="line-amount-"]').nth(0).fill('250');
  await A.locator('[data-testid^="line-amount-"]').nth(1).fill('118');
  await A.locator('[data-testid$="-Promotion"]').first().click();
  await shot(A, 'p3-purchase-add');
  await A.getByTestId('add-next').click();
  await A.getByTestId('add-effects').waitFor();
  console.log('effects:', (await A.getByTestId('add-effects').textContent()).replace(/\s+/g, ' '));
  await shot(A, 'p4-confirm');
  await A.getByTestId('add-commit').click();
  // 確認寫入後直接開「這次採購」詳情頁
  await A.waitForURL(/\/purchase\/[^/]+/);

  // 家計簿
  await A.goto('http://localhost:8081/home');
  await A.getByTestId('module-switch').click();
  await A.getByTestId('module-open-ledger').click();
  await A.getByTestId('ledger-expense').waitFor();
  console.log('shared expense:', await A.getByTestId('ledger-expense').textContent());
  await addEntry(A, { amount: 150, note: '咖啡', personal: true });
  await A.getByText('已記一筆 餐飲 NT$ 150').waitFor();
  await addEntry(A, { amount: 860, note: '家庭晚餐' });
  await A.getByText('已記一筆 餐飲 NT$ 860').waitFor();
  console.log('shared expense after dinner:', await A.getByTestId('ledger-expense').textContent());
  await shot(A, 'p5-ledger');
  await A.getByTestId('ledger-scope-personal').click();
  console.log('personal expense:', await A.getByTestId('ledger-expense').textContent());

  // 載具
  await A.goto('http://localhost:8081/shopping');
  await A.getByTestId('carrier-open').click();
  await A.getByTestId('carrier-input').fill('/ab12c3d');
  await A.getByTestId('carrier-save').click();
  await A.getByTestId('carrier-barcode').waitFor();
  await shot(A, 'p6-carrier');
  await A.mouse.click(195, 40);

  // 同步給 B：個人帳看不到
  await A.goto('http://localhost:8081/household');
  await (await hh(A, 'sync')).getByTestId('setup-relay').click();
  await A.getByTestId('relay-url').fill('http://localhost:8787');
  await A.getByTestId('relay-secret').fill('test-secret');
  await A.getByTestId('relay-save').click();
  await A.getByText('已連上家裡的伺服器，開始同步').waitFor();
  await (await hh(A, 'family')).getByTestId('invite-open').click();
  const code = (await A.getByTestId('invite-text').textContent()).trim();
  await B.goto('http://localhost:8081/');
  await acceptConsent(B);
  await B.getByTestId('go-join').click();
  await B.getByTestId('join-code').fill(code);
  await B.getByTestId('join-name').fill('媽媽');
  await B.getByTestId('join-submit').click();
  await B.getByTestId('tab-home').waitFor({ timeout: 15000 });
  await B.goto('http://localhost:8081/ledger');
  await B.getByTestId('ledger-expense').waitFor();
  await B.waitForTimeout(1500);
  console.log('B shared expense:', await B.getByTestId('ledger-expense').textContent(), 'dinner visible:', await B.getByTestId('entry-家庭晚餐').count(), 'coffee visible:', await B.getByTestId('entry-咖啡').count());
  await B.getByTestId('ledger-scope-personal').click();
  console.log('B personal expense:', await B.getByTestId('ledger-expense').textContent());
  console.log('page errors:', errs.length ? errs : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
