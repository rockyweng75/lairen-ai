const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const SHOTS = process.argv[2] ?? '.';
const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
(async () => {
  const browser = await chromium.launch();
  const A = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', String(e).slice(0, 200)); });
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });
  const swipe = async (id) => {
    await A.waitForTimeout(1500);
    await A.getByTestId(id + '-card').scrollIntoViewIfNeeded();
    const box = await A.getByTestId(id + '-card').boundingBox();
    await A.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
    await A.mouse.down();
    for (let i = 1; i <= 10; i++) await A.mouse.move(box.x + box.width - 20 - i * 15, box.y + box.height / 2);
    await A.mouse.up();
    await A.waitForTimeout(400);
    console.log('swipe transform', id, await A.getByTestId(id + '-card').evaluate((e) => getComputedStyle(e).transform + ' / ' + getComputedStyle(e.parentElement).transform));
  };
  const act = (id, i) => A.getByTestId(`${id}-action-${i}`).click();

  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('module-vehicle').click(); // 車輛管理預設不開；停用的模組畫面會導回起始模組（#37）
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-next').click();
  await A.getByText('填寫常用物品的數量').click();
  await A.getByTestId('qty-衛生紙-plus').click();
  await A.getByTestId('qty-save').click();
  await A.getByTestId('home-scan').waitFor();

  // ── 家庭計劃：行程（每週）、只刪這一次 ──
  await A.goto('http://localhost:8081/plans');
  await A.getByTestId('cal-month').waitFor();
  await A.getByTestId(`cal-${today}`).click();
  await A.getByTestId('plan-add').click();
  await A.getByTestId('plan-title').fill('倒垃圾');
  await A.getByTestId('plan-repeat-Weekly').click();
  await A.getByTestId('plan-save').click();
  await A.getByTestId('plan-倒垃圾').waitFor();
  const next = addDays(today, 7);
  await swipe('plan-倒垃圾');
  await act('plan-倒垃圾', 1);
  await A.getByTestId('dialog-alternative').click();
  await A.getByText(/這一次/).last().waitFor();
  console.log('today after skip:', await A.getByTestId('plan-倒垃圾').count());
  if (next.slice(0, 7) === today.slice(0, 7)) {
    await A.getByTestId(`cal-${next}`).click();
    console.log('next week still there:', await A.getByTestId('plan-倒垃圾').count());
  }
  await shot('p1-calendar');

  // ── 待辦：每月重複，完成後排下一次 ──
  await A.getByText('待辦').last().click();
  await A.getByTestId('todo-add').click();
  await A.getByTestId('plan-title').last().fill('繳電費');
  await A.getByTestId('plan-repeat-Monthly').last().click();
  await A.getByTestId('plan-save').last().click();
  await A.getByTestId('todo-繳電費').waitFor();
  console.log('todo group today:', await A.getByTestId('todo-group-today').count());
  await A.getByTestId('todo-繳電費').click();
  await A.getByText('已完成「繳電費」，下一次已排好').waitFor();
  console.log('moved to later:', await A.getByTestId('todo-group-later').count(), 'today group:', await A.getByTestId('todo-group-today').count());
  await shot('p2-todos');

  // ── 目標：存入寫入家計簿轉帳 ──
  await A.getByText('目標').last().click();
  await A.getByTestId('goal-add').click();
  await A.getByTestId('goal-name').fill('暑假旅行');
  await A.getByTestId('goal-amount').fill('60000');
  await A.getByTestId('goal-date').fill(addDays(today, 240));
  await A.getByTestId('goal-save').click();
  await A.getByTestId('goal-暑假旅行').click();
  await A.getByTestId('deposit-amount').fill('10000');
  await A.getByTestId('deposit-save').click();
  await A.getByText(/已存入「暑假旅行」/).waitFor();
  console.log('goal:', await A.getByTestId('goal-detail-暑假旅行').textContent());
  await shot('p3-goals');

  // ── 車輛 ──
  await A.goto('http://localhost:8081/vehicle');
  await A.getByTestId('vehicle-empty').waitFor();
  await A.getByText('新增車輛').click();
  await A.getByTestId('vehicle-name').fill('家裡的車');
  await A.getByTestId('vehicle-odometer').fill('50000');
  await A.getByTestId('vehicle-save').click();
  await A.getByTestId('vehicle-odo').waitFor();
  const fuel = async (date, odo, liters, amount, full = true) => {
    await A.getByTestId('quick-Fuel').click();
    await A.getByTestId('record-amount').fill(String(amount));
    await A.getByTestId('record-date').fill(date);
    await A.getByTestId('record-odometer').fill(String(odo));
    await A.getByTestId('record-liters').fill(String(liters));
    if (!full) await A.getByTestId('record-full').click();
    await A.getByTestId('record-save').click();
    await A.getByText('已記錄加油，並記入家計簿「交通」').last().waitFor();
    await A.waitForTimeout(300);
  };
  await fuel(addDays(today, -60), 50100, 40, 1200);
  await fuel(addDays(today, -45), 50300, 10, 300, false);
  await fuel(addDays(today, -30), 50600, 30, 900); // 500/40 = 12.5
  await fuel(addDays(today, -10), 50900, 40, 1200); // 300/40 = 7.5 偏低
  console.log('odo:', await A.getByTestId('vehicle-odo').textContent(), 'eff:', await A.getByTestId('vehicle-eff').textContent(), 'year:', await A.getByTestId('vehicle-year').textContent());
  // 保養：補登保養（#38 保養項目，各自重新起算）
  await A.getByTestId('shortcut-service').click();
  await A.getByTestId('logsvc-item-機油').click();
  await A.getByTestId('logsvc-odo').fill('51000');
  await A.getByTestId('logsvc-amount').fill('2500');
  await A.getByTestId('logsvc-save').click();
  await A.getByText('已補登保養（1 項），並記入家計簿「交通」').waitFor();
  console.log('service:', await A.getByTestId('svcitem-detail-機油').textContent());
  // 里程（快速里程）：倒退擋下、+5,000 需確認
  const typeKm = async (n) => { await A.getByTestId('qodo-key-clear').click(); for (const k of String(n)) await A.getByTestId(`qodo-key-${k}`).click(); };
  await A.getByTestId('odo-update').click();
  await typeKm(40000);
  await A.getByTestId('qodo-save').click();
  await A.getByText(/里程不可小於/).waitFor();
  await typeKm(57000);
  await A.getByTestId('qodo-save').click();
  await A.getByText(/這次增加 6,000 km/).waitFor();
  await A.getByText('確定更新').click();
  await A.getByText('已更新「家裡的車」里程 57,000 km').waitFor();
  await A.waitForTimeout(800); await shot('v1-overview');
  // 刪除紀錄 → 家計簿一併刪除
  const recId = `rec-Service-${today}`;
  await swipe(recId);
  await act(recId, 1);
  await A.getByText(/已刪除保養紀錄/).waitFor();

  await A.getByText('統計').last().click();
  await A.getByTestId('stat-total').waitFor();
  for (const id of ['stat-total', 'stat-cpk', 'stat-eff', 'stat-monthly', 'eff-summary']) console.log(id, await A.getByTestId(id).textContent());
  await A.waitForTimeout(800); await shot('v2-stats');

  // ── 家計簿：交通（車輛）與儲蓄轉帳 ──
  await A.goto('http://localhost:8081/ledger');
  await A.getByTestId('ledger-expense').waitFor();
  console.log('ledger expense this month:', await A.getByTestId('ledger-expense').textContent());
  await A.goto('http://localhost:8081/ledger/report');
  await A.getByTestId('report-expense').waitFor();
  await shot('l1-report');
  await A.goto('http://localhost:8081/ledger/budget');
  await A.getByTestId('budget-month').waitFor();
  await shot('l2-budget');

  console.log('page errors:', errs.length);
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message.slice(0, 1500)); process.exit(1); });
