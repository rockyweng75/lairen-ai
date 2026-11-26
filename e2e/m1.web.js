const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
// 用法：API(3000) 與網頁版(8081) 啟動後執行 node e2e/m1.web.js <截圖資料夾>；需要 Playwright
const SHOTS = process.argv[2] ?? '.';
const API = 'http://localhost:3000';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const ctxA = await browser.newContext(phone);
  const ctxB = await browser.newContext(phone);
  const A = await ctxA.newPage();
  const B = await ctxB.newPage();
  const errs = [];
  for (const p of [A, B]) p.on('pageerror', (e) => errs.push(String(e)));
  const stamp = Date.now();
  const shot = (p, n) => p.screenshot({ path: `${SHOTS}/${n}.png` });

  // ── A：完整建立流程 ──
  await A.goto('http://localhost:8081/register');
  await A.getByTestId('register-name').fill('爸爸');
  await A.getByTestId('register-email').fill(`dad${stamp}@example.com`);
  await A.getByTestId('register-password').fill('password123');
  await A.getByTestId('register-submit').click();
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('space-儲藏室').click();
  await shot(A, '01-spaces');
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('tpl-tissue').waitFor();
  await A.getByTestId('tpl-noodles').click();
  await shot(A, '02-items-template');
  await A.getByTestId('items-next').click();
  await A.getByTestId('finish').click();
  await A.getByTestId('onboarding-card').waitFor();
  await shot(A, '03-home-tasks');

  // 填數量
  await A.getByText('填寫常用物品的數量').click();
  await A.getByTestId('qty-衛生紙-plus').waitFor();
  for (let i = 0; i < 9; i++) await A.getByTestId('qty-衛生紙-plus').click();
  for (let i = 0; i < 2; i++) await A.getByTestId('qty-雞蛋-plus').click();
  await shot(A, '04-quantities');
  await A.getByTestId('qty-save').click();
  await A.getByTestId('tab-items').waitFor();
  console.log('onboarding done');

  // ── 物品：新增耗材（單位換算＋初始庫存） ──
  await A.getByTestId('tab-items').click();
  await A.getByTestId('item-衛生紙').waitFor();
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-name').fill('礦泉水');
  await A.getByTestId('item-unit').fill('瓶');
  await A.getByTestId('conv-add').click();
  await A.getByTestId('conv-unit-0').fill('箱');
  await A.getByTestId('conv-factor-0').fill('24');
  await A.getByTestId('item-safety').fill('12');
  await A.getByTestId('item-track-expiry').click();
  await A.getByTestId('item-qty').fill('2');
  await A.getByTestId('item-qty-unit-箱').click();
  await A.getByText('= 48 瓶').waitFor();
  await A.waitForTimeout(300);
  await shot(A, '05-item-sheet');
  await A.getByTestId('item-save').click();
  await A.getByText('已新增「礦泉水」・庫存 48 瓶・效期待補').waitFor();
  console.log('consumable created');

  // 其餘物品用 API 補到 20 項（驗收：管理 20 項物品）
  const token = await A.evaluate(() => localStorage.getItem('auth.access'));
  for (let i = 1; i <= 13; i++) {
    await fetch(`${API}/items`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ trackingType: 'Consumable', name: `測試品 ${String(i).padStart(2, '0')}`, baseUnit: '個', tags: ['測試'], initial: { quantity: i, unit: '個' } }) });
  }
  // ── 設備＋保固憑證 ──
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-kind-Asset').click();
  await A.getByTestId('item-name').fill('客廳冷氣');
  await A.getByTestId('asset-warranty').fill('2026-12-01');
  await A.getByTestId('item-save').click();
  await A.getByText('已新增「客廳冷氣」').waitFor();
  await A.getByTestId('items-filter-Consumable').waitFor();
  await A.waitForTimeout(1500);
  const consumableLabel = await A.getByTestId('items-filter-Consumable').textContent();
  const assetLabel = await A.getByTestId('items-filter-Asset').textContent();
  console.log('filters:', consumableLabel, assetLabel);
  await shot(A, '06-items');

  await A.getByTestId('items-filter-Asset').click();
  await A.getByTestId('item-客廳冷氣-card').click();
  await A.getByText('憑證缺 3 項').first().waitFor();
  const [chooser] = await Promise.all([A.waitForEvent('filechooser'), A.getByTestId('doc-WarrantyCard').click()]);
  await chooser.setFiles(require('path').join(__dirname, 'card.png'));
  await A.getByText('已上傳保固卡').waitFor({ timeout: 10000 });
  await A.getByText('保固憑證・缺 2 項').waitFor();
  await A.getByTestId('schedule-add').click();
  await A.getByTestId('schedule-title').fill('清洗濾網');
  await A.getByTestId('schedule-save').click();
  await A.getByTestId('maintenance-done').waitFor({ timeout: 10000 });
  await A.getByText('保固剩').first().waitFor();
  await shot(A, '07-asset');
  await A.getByTestId('maintenance-done').click();
  await A.getByTestId('event-save').click();
  await A.getByText(/已記錄清洗濾網・下次/).waitFor();
  console.log('asset ok');

  // ── 耗材詳情：FEFO、單位切換、復原 ──
  await A.goto('http://localhost:8081/items');
  await A.getByTestId('item-礦泉水-card').click();
  await A.getByTestId('stock-display').waitFor();
  await A.getByTestId('unit-箱').click();
  console.log('stock in 箱:', await A.getByTestId('stock-display').textContent());
  await A.getByTestId('tx-use').click();
  await A.getByTestId('tx-qty-plus').click(); // 2 瓶
  await A.getByTestId('tx-submit').click();
  await A.getByText('已用掉「礦泉水」2 瓶').waitFor();
  console.log('after use:', await A.getByTestId('stock-display').textContent());
  await A.getByText('復原').first().click();
  await A.getByText('已復原').waitFor();
  await A.waitForTimeout(800);
  console.log('after undo:', await A.getByTestId('stock-display').textContent());
  await A.getByTestId('tx-use').click();
  await A.getByTestId('tx-qty-input').fill('100');
  await A.getByTestId('tx-submit').click();
  console.log('insufficient:', await A.getByTestId('tx-error').textContent());
  await A.keyboard.press('Escape');
  await shot(A, '08-item-detail');

  // ── 位置：子位置、有物品時刪除需搬移 ──
  await A.goto('http://localhost:8081/locations');
  await A.getByTestId('loc-add-child-客廳').click();
  await A.getByTestId('loc-name').fill('電視櫃');
  await A.getByTestId('loc-save').click();
  await A.getByTestId('loc-電視櫃').waitFor();
  await A.getByTestId('loc-add-child-客廳').click();
  await A.getByTestId('loc-name').fill('電視櫃');
  await A.getByTestId('loc-save').click();
  await A.getByText('同一層已經有這個名稱').waitFor();
  await A.mouse.click(195, 40);
  await A.waitForTimeout(400);
  await shot(A, '09-locations');
  // 刪除廚房（有預設物品的批次）
  const card = A.getByTestId('loc-儲藏室-card');
  const box = await card.boundingBox();
  await A.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
  await A.mouse.down();
  for (let i = 1; i <= 10; i++) await A.mouse.move(box.x + box.width * 0.5 - i * 15, box.y + box.height / 2);
  await A.mouse.up();
  await A.waitForTimeout(300);
  await A.getByTestId('loc-儲藏室-action-1').click();
  await A.getByText(/這裡還有 \d+ 項物品/).waitFor();
  await A.getByTestId('loc-move-target-廚房').click();
  await A.getByTestId('loc-move-delete').click();
  await A.getByText(/已刪除「儲藏室」，物品搬到「廚房」/).waitFor();
  console.log('location delete+move ok');

  // ── B 加入家庭 ──
  const inv = await (await fetch(`${API}/invitations`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: '{}' })).json();
  await B.goto('http://localhost:8081/register');
  await B.getByTestId('register-name').fill('媽媽');
  await B.getByTestId('register-email').fill(`mom${stamp}@example.com`);
  await B.getByTestId('register-password').fill('password123');
  await B.getByTestId('register-submit').click();
  await acceptConsent(B);
  await B.getByTestId('go-join').click();
  await B.getByTestId('join-code').fill(inv.code);
  await B.getByTestId('join-check').click();
  await B.getByTestId('join-submit').click();
  await B.getByTestId('tab-items').click();
  await B.getByTestId('item-礦泉水').waitFor();
  console.log('B sees items');

  // ── 離線：A 新增物品並用掉，上線後同步到 B ──
  await A.goto('http://localhost:8081/items');
  await A.getByTestId('item-礦泉水').waitFor();
  await A.waitForTimeout(800);
  await ctxA.setOffline(true);
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-name').fill('離線新增的醬油');
  await A.getByTestId('item-unit').fill('瓶');
  await A.getByTestId('item-qty').fill('3');
  await A.getByTestId('item-save').click();
  await A.getByTestId('item-離線新增的醬油').waitFor();
  await A.getByText(/離線・\d+ 筆待送出/).first().waitFor({ timeout: 8000 });
  await A.waitForTimeout(800);
  const cached = await A.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('cache.')).map((k) => JSON.parse(localStorage.getItem(k)).outbox.length));
  console.log('outbox persisted while offline:', cached);
  await shot(A, '10-offline');
  const seenOffline = await B.getByTestId('item-離線新增的醬油').count();
  console.log('B sees offline item before reconnect:', seenOffline);
  const t0 = Date.now();
  await ctxA.setOffline(false);
  await B.getByTestId('item-離線新增的醬油').waitFor({ timeout: 15000 });
  console.log('B received offline item after reconnect in', Date.now() - t0, 'ms');
  await A.getByText('即時同步').first().waitFor({ timeout: 10000 });
  await shot(B, '11-member-sync');

  // 首頁待補資料：補效期
  await A.goto('http://localhost:8081/home');
  await A.getByTestId('home-expiry-missing').waitFor();
  await shot(A, '12-home');
  await A.getByText('補效期').first().click();
  await A.getByText('3 個月').click();
  await A.getByTestId('expiry-save').click();
  await A.getByText(/已補上「.*」的效期/).waitFor();
  console.log('expiry filled from home');
  console.log('page errors:', errs.length ? errs : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
