const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
// 用法：中繼（8787，RELAY_SECRET=test-secret）與網頁版（8081）啟動後執行 node e2e/vehicle.web.js <截圖資料夾>
// issue #38：新增車 → 保單 → 續保；補登保養勾兩個項目；快速里程只打後三碼；兩位成員預約重疊被提示（預約只選時間）
const SHOTS = process.argv[2] ?? '.';
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const A = await (await browser.newContext(phone)).newPage();
  const B = await (await browser.newContext(phone)).newPage();
  const errs = [];
  for (const [n, p] of [['A', A], ['B', B]]) p.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', n, String(e).slice(0, 300)); });
  const shot = (p, n) => p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });

  // ── 建立家庭（開啟車輛管理）──
  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('module-vehicle').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-skip').click();
  await A.getByTestId('home-scan').waitFor();

  // ── 新增車：共用車、依車種勾選保養項目 ──
  await A.goto('http://localhost:8081/vehicle');
  await A.getByTestId('vehicle-empty').getByRole('button').click();
  await A.getByTestId('vehicle-name').fill('家用車');
  await A.getByTestId('vehicle-odometer').fill('48210');
  await A.getByTestId('vehicle-preset-wiper').click(); // 加選雨刷（預設已勾機油、機油濾芯、輪胎）
  await A.getByTestId(`vehicle-insp-m${Number(today.slice(5, 7))}`).click(); // 驗車月份：本月
  await A.getByTestId('vehicle-insp-12').click(); // 每年驗車
  await A.waitForTimeout(400);
  await shot(A, 'v1-vehicle-sheet');
  await A.getByTestId('vehicle-save').click();
  await A.getByTestId('vehicle-odo').waitFor();
  // issue 165：新增車輛後建議新增強制險（頁面內提示，不擋操作）
  await A.getByTestId('vehicle-ask-compulsory').waitFor();
  console.log('ask compulsory:', await A.getByTestId('vehicle-ask-compulsory').isVisible());
  await A.getByTestId('vehicle-ask-compulsory-no').click();
  // issue 246：吊牌有綁繩（圓孔不像單選鈕）；issue 244：還沒有花費時統計不顯示空白長條圖
  if (!(await A.locator('[data-testid$="-string"]').count())) throw new Error('吊牌沒有綁繩');
  console.log('PASS 吊牌有綁繩');
  await A.goto('http://localhost:8081/vehicle/stats');
  await A.getByTestId('vstats-empty').waitFor();
  if (await A.getByTestId('vstats-chart').count()) throw new Error('沒有花費仍顯示長條圖');
  console.log('PASS 沒有花費時收起每月花費圖表');
  await A.goto('http://localhost:8081/vehicle');
  await A.getByTestId('vehicle-odo').waitFor();
  console.log('service items:', await A.locator('[data-testid^="svcitem-detail-"]').count());
  // ── 驗車週期：完成後自動排下一次（＋1 年），可復原 ──
  {
    await A.getByTestId('upcoming-inspection-驗車-card').scrollIntoViewIfNeeded();
    const box = await A.getByTestId('upcoming-inspection-驗車-card').boundingBox();
    await A.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
    await A.mouse.down();
    for (let i = 1; i <= 16; i++) await A.mouse.move(box.x + box.width * 0.7 - i * 15, box.y + box.height / 2);
    await A.mouse.up();
    await A.waitForTimeout(400);
  }
  await A.getByTestId('upcoming-inspection-驗車-action-0').focus();
  await A.waitForTimeout(400);
  await shot(A, 'v1b-inspection-swipe');
  await A.getByTestId('upcoming-inspection-驗車-action-0').click();
  console.log('inspection done:', await A.getByText(/已完成驗車，下次/).textContent());
  await A.getByText('復原').click();
  await A.getByText(/年 [0-9]+ 月底前/).first().waitFor(); // 復原後回到本月

  // ── 保單 → 續保 ──
  await A.getByTestId('tab-insurance').click();
  await A.getByTestId('policy-add').click();
  await A.getByTestId('policy-insurer').fill('富邦產險');
  await A.getByTestId('policy-no').fill('A123456');
  await A.getByTestId('policy-start').fill(addDays(today, -340));
  await A.getByTestId('policy-end').fill(addDays(today, 24));
  await A.getByTestId('policy-premium').fill('900');
  await A.getByTestId('policy-save').click();
  await A.getByTestId('policy-強制險').waitFor();
  console.log('policy:', await A.getByTestId('policy-period-強制險').textContent());
  await shot(A, 'v2-policy');
  await A.getByTestId('policy-renew-強制險').click();
  await A.getByTestId('policy-sheet').waitFor();
  console.log('renew prefill:', await A.getByTestId('policy-start').inputValue(), '→', await A.getByTestId('policy-end').inputValue(), 'insurer', await A.getByTestId('policy-insurer').inputValue());
  await A.getByTestId('policy-premium').fill('950');
  await A.getByTestId('policy-save').click();
  await A.getByText(/已續保強制險/).waitFor();
  console.log('after renew:', await A.getByTestId('policy-period-強制險').textContent(), '| policies shown:', await A.locator('[data-testid="policy-強制險"]').count());

  // ── issue 165：任意險季繳 → 固定支出 ──
  await A.getByTestId('policy-add').click();
  await A.getByTestId('policy-kind').getByText('任意險').click();
  await A.getByTestId('policy-insurer').fill('國泰產險');
  await A.getByTestId('policy-term-1').click();
  await A.getByTestId('policy-premium').fill('12001');
  await A.getByTestId('policy-plan-Quarterly').click();
  console.log('plan hint:', await A.getByTestId('policy-plan-hint').textContent());
  await A.waitForTimeout(300);
  await shot(A, 'v2b-policy-plan');
  await A.getByTestId('policy-save').click();
  console.log('plan toast:', await A.getByText(/季繳已加入固定支出/).textContent());
  await A.goto('http://localhost:8081/ledger/bills');
  await A.getByText(/家用車 任意險保費/).first().waitFor();
  console.log('bill listed:', await A.getByText(/家用車 任意險保費/).count() > 0);
  await A.goto('http://localhost:8081/vehicle');
  await A.getByTestId('vehicle-odo').waitFor();

  // ── 補登保養：勾兩個項目 ──
  await A.getByTestId('tab-index').click();
  await A.getByTestId('shortcut-service').click();
  await A.getByTestId('logsvc-sheet').waitFor();
  await A.getByTestId('logsvc-day-yesterday').click();
  await A.getByTestId('logsvc-item-機油').click();
  await A.getByTestId('logsvc-item-雨刷').click();
  await A.waitForTimeout(400);
  await shot(A, 'v3-log-service');
  await A.getByTestId('logsvc-save').click();
  await A.getByText('已補登保養（2 項）').waitFor();
  console.log('機油:', await A.getByTestId('svcitem-detail-機油').textContent());
  console.log('records:', await A.locator('[data-testid^="rec-Service-"]').count(), 'amount pending:', await A.getByText('（金額待補）').count());

  // ── 快速里程：只打後三碼 ──
  await A.getByTestId('shortcut-odo').click();
  await A.getByTestId('qodo-sheet').waitFor();
  for (const k of ['5', '0', '0']) await A.getByTestId(`qodo-key-${k}`).click();
  console.log('typed 500 →', await A.getByTestId('qodo-value').textContent());
  await A.getByTestId('qodo-key-del').click();
  await A.getByTestId('qodo-key-del').click();
  await A.getByTestId('qodo-key-del').click();
  for (const k of ['1', '0', '0']) await A.getByTestId(`qodo-key-${k}`).click();
  console.log('typed 100 →', await A.getByTestId('qodo-value').textContent());
  await A.getByTestId('qodo-key-clear').click();
  for (const k of ['5', '0', '0']) await A.getByTestId(`qodo-key-${k}`).click();
  await A.waitForTimeout(400);
  await shot(A, 'v4-quick-odometer');
  await A.getByTestId('qodo-save').click();
  await A.getByText(/已更新「家用車」里程/).waitFor();
  console.log('odometer:', await A.getByTestId('vehicle-odo').textContent());
  await shot(A, 'v5-overview');

  // ── issue 165-B：強制險過期 → 首頁置頂警示、續保、預約提示、左滑已出售（可復原）──
  await A.getByTestId('vehicle-add').click();
  await A.getByTestId('vehicle-name').fill('舊機車');
  await A.getByTestId('vehicle-kind').getByText('機車', { exact: true }).click();
  await A.getByTestId('vehicle-odometer').fill('30000');
  await A.getByTestId('vehicle-save').click();
  await A.getByTestId('vehicle-ask-compulsory-yes').click();
  await A.getByTestId('policy-start').fill(addDays(today, -370));
  await A.getByTestId('policy-end').fill(addDays(today, -6));
  await A.getByTestId('policy-save').click();
  await A.waitForTimeout(400);
  await A.goto('http://localhost:8081/home');
  await A.getByTestId('home-lapse-舊機車').waitFor();
  console.log('lapse card:', await A.getByTestId('home-lapse-舊機車').textContent());
  await shot(A, 'v5b-lapse-card');
  await A.getByTestId('home-lapse-renew-舊機車').click();
  await A.getByTestId('policy-sheet').waitFor();
  console.log('lapse renew prefill:', await A.getByTestId('policy-start').inputValue(), '→', await A.getByTestId('policy-end').inputValue());
  await A.getByTestId('policy-sheet-scrim').click({ position: { x: 20, y: 20 } });
  await A.goto('http://localhost:8081/vehicle/booking');
  await A.getByTestId('booking-add').click();
  await A.getByTestId('booking-vehicle-舊機車').click();
  console.log('booking lapse hint:', await A.getByTestId('booking-lapse').textContent());
  await A.getByTestId('booking-sheet-scrim').click({ position: { x: 20, y: 20 } });
  await A.goto('http://localhost:8081/home');
  {
    const card = A.getByTestId('home-lapse-舊機車-card');
    await card.waitFor();
    const box = await card.boundingBox();
    await A.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
    await A.mouse.down();
    for (let i = 1; i <= 16; i++) await A.mouse.move(box.x + box.width * 0.7 - i * 15, box.y + box.height / 2);
    await A.mouse.up();
    await A.waitForTimeout(400);
  }
  await A.getByTestId('home-lapse-舊機車-action-0').click();
  console.log('retired toast:', await A.getByText(/標記為已出售/).textContent());
  console.log('card gone:', (await A.getByTestId('home-lapse-舊機車').count()) === 0);
  await A.getByText('復原').click();
  await A.getByTestId('home-lapse-舊機車').waitFor();
  console.log('undo → card back: true');
  // 從車輛編輯停用，之後的預約只剩家用車
  await A.goto('http://localhost:8081/vehicle');
  await A.getByTestId('vehicle-舊機車').click();
  await A.getByLabel('編輯 舊機車').click();
  await A.getByTestId('vehicle-retire-sold').click();
  await A.getByTestId('vehicle-retired').waitFor();
  console.log('retired banner:', await A.getByTestId('vehicle-retired').textContent());
  await A.goto('http://localhost:8081/home');
  await A.getByTestId('home-quick').waitFor();
  console.log('no lapse after sold:', (await A.getByTestId('home-lapse-舊機車').count()) === 0);

  // ── 經中繼邀請媽媽 ──
  await A.goto('http://localhost:8081/household');
  await (await hh(A, 'sync')).getByTestId('setup-relay').click();
  await A.getByTestId('relay-url').fill(RELAY);
  await A.getByTestId('relay-secret').fill('test-secret');
  await A.getByTestId('relay-save').click();
  await A.getByText('已連上家裡的伺服器，開始同步').waitFor();
  await (await hh(A, 'family')).getByTestId('invite-open').click();
  const code = (await A.getByTestId('invite-text').textContent()).trim();
  await A.mouse.click(195, 40);
  await B.goto('http://localhost:8081/');
  await acceptConsent(B);
  await B.getByTestId('go-join').click();
  await B.getByTestId('join-code').fill(code);
  await B.getByTestId('join-name').fill('媽媽');
  await B.getByTestId('join-submit').click();
  await B.getByTestId('tab-items').waitFor({ timeout: 15000 });

  // ── 爸爸預約週六 09:00 起 3 小時（只選時間）──
  const sat = addDays(today, (6 - new Date(`${today}T00:00:00Z`).getUTCDay() + 7) % 7 || 7);
  await A.goto('http://localhost:8081/vehicle/booking');
  await A.getByTestId('booking-add').click();
  await A.getByTestId('booking-date').fill(sat);
  await A.getByTestId('booking-time').fill('09:00');
  await A.getByTestId('booking-dur-3h').click();
  await A.getByTestId('booking-note').fill('載阿公看醫生');
  await A.getByTestId('booking-save').click();
  await A.getByText(/已預約「家用車」/).waitFor();
  await A.waitForTimeout(1500); // 等同步

  // ── 媽媽預約重疊 → 即時提示並建議下一個時段 ──
  await B.goto('http://localhost:8081/vehicle/booking');
  await B.getByTestId('booking-add').waitFor({ timeout: 15000 });
  for (let i = 0; i < 20 && !(await B.locator(`[data-testid^="booking-爸爸-${sat}"]`).count()); i++) await B.waitForTimeout(500);
  console.log('B sees 爸爸 booking:', await B.locator(`[data-testid^="booking-爸爸-${sat}"]`).count(), '| note hidden from B:', (await B.getByText('載阿公看醫生').count()) === 0);
  await B.getByTestId('booking-add').click();
  await B.getByTestId('booking-date').fill(sat);
  await B.getByTestId('booking-time').fill('10:00');
  await B.getByTestId('booking-dur-1h').click();
  await B.getByTestId('booking-conflict').waitFor();
  console.log('conflict:', await B.getByTestId('booking-conflict').textContent());
  await B.waitForTimeout(400);
  await shot(B, 'v6-booking-conflict');
  await B.getByTestId('booking-save').click();
  console.log('save blocked:', await B.getByTestId('booking-sheet').isVisible());
  await B.getByTestId('booking-suggest').click();
  await B.getByTestId('booking-save').click();
  await B.getByText(/已預約「家用車」/).waitFor();
  await B.waitForTimeout(400);
  await shot(B, 'v7-week');
  console.log('A sees own note:', await A.reload().then(() => A.getByText('載阿公看醫生').first().waitFor({ timeout: 10000 }).then(() => true, () => false)));

  console.log('errors:', errs.length ? errs : 'none');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
