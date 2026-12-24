const { chromium } = require('playwright');
// 用法：網頁版（8081）啟動後執行 node e2e/local.web.js <截圖資料夾>；不需要任何伺服器；需要 Playwright
const path = require('path');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
const SHOTS = process.argv[2] ?? '.';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  const errs = [];
  const external = [];
  A.on('pageerror', (e) => errs.push(String(e)));
  A.on('request', (r) => { const u = new URL(r.url()); if (u.host !== 'localhost:8081' && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob')) external.push(r.url()); });
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png` });

  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await shot('l01-welcome');
  await A.getByTestId('name-next').click();
  await A.getByText('請輸入稱呼').waitFor();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('space-儲藏室').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('tpl-noodles').click();
  await A.getByTestId('items-next').click();
  await A.getByTestId('onboarding-card').waitFor();
  await shot('l02-home');
  await A.getByText('填寫常用物品的數量').click();
  for (let i = 0; i < 9; i++) await A.getByTestId('qty-衛生紙-plus').click();
  await A.getByTestId('qty-save').click();
  await A.getByTestId('tab-items').first().waitFor();
  console.log('onboarding ok');

  await A.getByTestId('tab-items').click();
  await A.getByTestId('item-衛生紙').waitFor();
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-name').fill('礦泉水');
  await A.getByTestId('item-unit').fill('瓶');
  await A.getByTestId('conv-add').click();
  await A.getByTestId('conv-unit-0').fill('箱');
  await A.getByTestId('conv-factor-0').fill('24');
  await A.getByTestId('item-track-expiry').click();
  await A.getByTestId('item-qty').fill('2');
  await A.getByTestId('item-qty-unit-箱').click();
  await A.getByTestId('item-save').click();
  await A.getByText('已新增「礦泉水」・庫存 48 瓶・效期待補').waitFor();
  for (let i = 1; i <= 13; i++) {
    await A.getByTestId('items-add').click();
    await A.getByTestId('item-name').fill(`測試品 ${String(i).padStart(2, '0')}`);
    await A.getByTestId('item-qty').fill(String(i));
    await A.getByTestId('item-save').click();
    await A.getByText(`已新增「測試品 ${String(i).padStart(2, '0')}」`).waitFor();
  }
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-kind-Asset').click();
  await A.getByTestId('item-name').fill('客廳冷氣');
  await A.getByTestId('asset-warranty').fill('2026-12-01');
  const [chooser] = await Promise.all([A.waitForEvent('filechooser'), A.getByTestId('new-doc-WarrantyCard').click()]);
  await chooser.setFiles(path.join(__dirname, 'card.png'));
  await A.waitForTimeout(300);
  await A.getByTestId('item-save').click();
  await A.getByText('已新增「客廳冷氣」・憑證 1/3').waitFor();
  console.log('filters:', await A.getByTestId('items-filter-Consumable').textContent(), await A.getByTestId('items-filter-Asset').textContent());
  await shot('l03-items');

  await A.getByTestId('items-filter-Asset').click();
  await A.getByTestId('item-客廳冷氣-card').click();
  await A.getByText('保固憑證・缺 2 項').waitFor();
  const [c2] = await Promise.all([A.waitForEvent('filechooser'), A.getByTestId('doc-Receipt').click()]);
  await c2.setFiles(path.join(__dirname, 'card.png'));
  await A.getByText('保固憑證・缺 1 項').waitFor();
  await A.getByTestId('schedule-add').click();
  await A.getByTestId('schedule-title').fill('清洗濾網');
  await A.getByTestId('schedule-save').click();
  await A.getByTestId('maintenance-done').click();
  await A.getByTestId('event-save').click();
  await A.getByText(/已記錄清洗濾網・下次/).waitFor();
  // 標記維修中 → 標籤變成「維修中」；提示列復原改回使用中
  await A.waitForTimeout(500);
  await A.getByTestId('asset-repairing').click();
  await A.getByText(/維修中，修好後記一筆維修/).waitFor();
  await A.getByTestId('asset-repairing').getByText('改回使用中', { exact: true }).waitFor();
  await A.getByTestId('toast-undo').click();
  await A.getByTestId('asset-repairing').getByText('標記維修中', { exact: true }).waitFor();
  await A.waitForTimeout(500);
  await shot('l04-asset');
  console.log('asset ok');

  await A.goto('http://localhost:8081/items');
  await A.getByTestId('item-礦泉水-card').click();
  await A.getByTestId('tx-use').click();
  await A.getByTestId('tx-qty-plus').click();
  await A.getByTestId('tx-submit').click();
  await A.getByText('已用掉「礦泉水」2 瓶').waitFor();
  console.log('after use:', await A.getByTestId('stock-display').textContent());

  // 重新整理後資料仍在（存在本機）
  await A.reload();
  await A.getByTestId('stock-display').waitFor();
  console.log('after reload:', await A.getByTestId('stock-display').textContent());
  await A.goto('http://localhost:8081/items');
  await A.getByTestId('item-客廳冷氣').count();
  console.log('items after reload:', await A.getByTestId('items-filter-Consumable').textContent());
  await A.goto('http://localhost:8081/household');
  await (await hh(A, 'family')).getByTestId('member-爸爸').waitFor();
  await shot('l05-family');
  const local = await require('./lib/local').readLocal(A); // #56：本機資料加密，用 App 的金鑰解密
  const opsCount = Object.keys(local.data).filter((k) => k.startsWith('ops.')).map((k) => JSON.parse(local.data[k]).length);
  console.log('ops stored:', opsCount);
  console.log('requests to other hosts:', external.length ? external : 'none');
  console.log('page errors:', errs.length ? errs : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
