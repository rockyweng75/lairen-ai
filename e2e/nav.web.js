// #63 底部分頁統一：今天／物品／來人／採購／家計簿（補位）、模組子頁分段切換、物品「依位置」與位置管理、所有深層連結
// 用法：網頁版（8081）啟動後執行 node e2e/nav.web.js；截圖寫到 E2E_SHOTS（預設系統暫存資料夾）
const { chromium } = require('playwright');
const path = require('path');
const { acceptConsent } = require('./lib/consent');

const SHOTS = process.env.E2E_SHOTS ?? require('os').tmpdir();
const { hh } = require('./lib/household');
const APP = process.env.E2E_URL ?? 'http://localhost:8081';
(async () => {
  const b = await chromium.launch();
  const A = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) throw new Error(msg); };
  const tabs = () => A.locator('[role="tablist"] [data-testid^="tab-"]:visible').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  const bottom = async () => (await A.locator('[data-testid^="tab-"]:visible').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).filter((x) => ['tab-home', 'tab-items', 'tab-shopping', 'tab-ledger', 'tab-plans', 'tab-vehicle', 'tab-life', 'tab-lairen'].includes(x));
  const visible = (id) => A.locator(`[data-testid="${id}"]:visible`).first();

  await A.goto(`${APP}/`);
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
  await A.getByTestId('qty-衛生紙-plus').click();
  await A.getByTestId('qty-save').click();
  await A.getByTestId('home-quick').waitFor();

  // ── 底部固定 5 格：今天、物品、來人（中間）、採購、家計簿 ──
  const b1 = await bottom();
  console.log('底部分頁：', b1.join(','));
  check(b1.join(',') === 'tab-home,tab-items,tab-lairen,tab-shopping,tab-ledger', '底部固定今天／物品／來人／採購／家計簿');
  check(!b1.includes('tab-locations'), '沒有「位置」分頁');

  // ── 分頁切換 ──
  await visible('tab-ledger').click();
  await A.waitForURL((u) => u.pathname === '/ledger');
  await visible('ledger-switch').waitFor();
  // 家計簿子頁改為頁首分段切換
  const segs = await A.locator('[data-testid^="tab-"]:visible').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')).filter((x) => ['tab-index', 'tab-bills', 'tab-report', 'tab-budget'].includes(x)));
  check(segs.join(',') === 'tab-index,tab-bills,tab-report,tab-budget', `家計簿頁首分段：總覽／固定支出／報表／預算（${segs.join(',')}）`);
  await visible('tab-report').click();
  await A.waitForURL((u) => u.pathname === '/ledger/report');
  check((await bottom()).includes('tab-ledger'), '子頁仍顯示同一組底部分頁');
  await A.screenshot({ path: path.join(SHOTS, 'nav-ledger-report.png') });
  await visible('tab-shopping').click();
  await A.waitForURL((u) => u.pathname === '/shopping');
  await visible('tab-home').click();
  await A.waitForURL((u) => u.pathname === '/home');
  check(true, '分頁切換：家計簿 → 報表 → 採購 → 今天');

  // ── 物品：全部／依位置／快用完；位置管理在依位置檢視 ──
  await visible('tab-items').click();
  await visible('items-view').waitFor();
  await visible('items-view-locations').click();
  await visible('loc-tree').waitFor();
  await visible('loc-add').click();
  await A.getByTestId('loc-name').fill('儲藏室');
  await A.getByTestId('loc-save').click();
  await visible('loc-儲藏室').waitFor();
  await visible('loc-add-child-儲藏室').click();
  await A.getByTestId('loc-name').fill('上層');
  await A.getByTestId('loc-save').click();
  await visible('loc-上層').waitFor();
  check(true, '依位置檢視：新增位置與子位置');
  check((await A.locator('[data-testid="loc-unplaced"]:visible').count()) === 1, '未指定位置的物品列在依位置檢視');
  await A.screenshot({ path: path.join(SHOTS, 'nav-items-locations.png') });
  await visible('items-view-low').click();
  await A.getByText(/衛生紙/).first().waitFor();
  check(true, '快用完檢視列出衛生紙（剩 1、安全存量 2）');
  // 舊的 /locations 連結導到依位置
  await A.goto(`${APP}/locations`);
  await A.waitForURL((u) => u.pathname === '/items');
  await visible('loc-tree').waitFor();
  check(true, '/locations 導到物品「依位置」');

  // ── 開啟車輛、生活資訊；停用家計簿 → 家庭計劃補位 ──
  await A.goto(`${APP}/household`);
  for (const k of ['vehicle', 'life']) await (await hh(A, 'modules')).getByTestId(`module-toggle-${k}`).click();
  await (await hh(A, 'modules')).getByTestId('module-toggle-ledger').click();
  await A.goto(`${APP}/home`);
  await A.getByTestId('home-quick').waitFor();
  const b2 = await bottom();
  console.log('停用家計簿後：', b2.join(','));
  check(b2.join(',') === 'tab-home,tab-items,tab-lairen,tab-shopping,tab-plans', '沒開家計簿 → 家庭計劃補位');
  // 不在底部的模組從今天頁卡片進入
  await A.getByTestId('today-card-vehicle').click();
  await A.waitForURL((u) => u.pathname.startsWith('/vehicle'));
  check(true, '車輛不在底部：今天頁卡片可進入');

  // ── 深層連結（桌面小工具、推播、連結指令） ──
  const links = [
    ['/home', 'home-quick'], ['/due?filter=expiry', 'due-filter'], ['/due?filter=maintenance', 'due-filter'], ['/shopping', 'tab-shopping'], ['/shopping?action=add', 'shop-input'],
    ['/scan', null], ['/used-up', null], ['/plans', 'plans-switch'], ['/plans/todos', 'tab-todos'], ['/plans/meals', 'tab-meals'], ['/plans/goals', 'tab-goals'],
    ['/vehicle', 'tab-insurance'], ['/vehicle/booking', 'tab-booking'], ['/vehicle/insurance', 'tab-insurance'], ['/vehicle/stats', 'tab-stats'], ['/vehicle?action=odometer', null],
    ['/life', 'life-today'], ['/life/transit', 'life-transit'], ['/life/settings', 'life-settings'], ['/life/suspension', null], ['/life/invoice', null], ['/life/oil', null],
    ['/anniversaries', null], ['/polls', null], ['/notifications', null], ['/items?view=locations', 'loc-tree'], ['/circles', null], ['/contacts', null], ['/history', null],
  ];
  for (const [url, id] of links) {
    await A.goto(`${APP}${url}`);
    const want = url.split('?')[0];
    await A.waitForURL((u) => u.pathname === want, { timeout: 15000 }).catch(() => {});
    if (id) await visible(id).waitFor({ timeout: 15000 });
    else await A.waitForTimeout(800);
    const at = new URL(A.url()).pathname;
    check(at === want, `深層連結 ${url} → ${at}`);
  }
  // 家計簿停用時，家計簿連結導回今天；重新開啟後可開
  await A.goto(`${APP}/ledger/bills`);
  await A.waitForURL((u) => u.pathname === '/home', { timeout: 15000 });
  check(true, '家計簿停用時 /ledger/bills 導回今天');
  await A.goto(`${APP}/household`);
  await (await hh(A, 'modules')).getByTestId('module-toggle-ledger').click();
  for (const [url, id] of [['/ledger', 'ledger-switch'], ['/ledger/bills', 'tab-bills'], ['/ledger/budget', 'tab-budget'], ['/ledger/report', 'tab-report']]) {
    await A.goto(`${APP}${url}`);
    await visible(id).waitFor({ timeout: 15000 });
    check(new URL(A.url()).pathname === url, `深層連結 ${url}`);
  }

  console.log('errors', errs);
  if (errs.length) throw new Error('page errors');
  console.log('nav OK');
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
