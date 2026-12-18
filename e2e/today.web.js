// #63 今天頁（跨模組）：標題＋日期、快速動作補位、待處理（依急迫、效期待補合併、最多 5 筆＋全部）、模組摘要卡
// 用法：網頁版（8081）啟動後執行 node e2e/today.web.js；截圖寫到 E2E_SHOTS（預設系統暫存資料夾）
const { chromium } = require('playwright');
const path = require('path');
const { acceptConsent } = require('./lib/consent');

const SHOTS = process.env.E2E_SHOTS ?? require('os').tmpdir();
const { hh } = require('./lib/household');
const APP = 'http://localhost:8081';
(async () => {
  const b = await chromium.launch();
  const A = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) throw new Error(msg); };
  const ids = (prefix) => A.locator(`[data-testid^="${prefix}"]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));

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
  for (const [n, q] of [['衛生紙', 1], ['白米', 2], ['雞蛋', 6], ['鮮奶', 2]]) for (let i = 0; i < q; i++) await A.getByTestId(`qty-${n}-plus`).click();
  await A.getByTestId('qty-save').click();
  await A.getByTestId('home-quick').waitFor();

  // 標題「今天」＋日期＋家庭名稱
  check((await A.getByTestId('module-switch').innerText()).includes('今天'), '標題是「今天」');
  check(/\d+\/\d+（[日一二三四五六]）/.test(await A.getByTestId('header-subtitle').innerText()), '標題旁顯示日期與星期');
  // #232：今天頁首不擠家庭名稱（模組選單標題看得到），同步狀態只留圓點、點了用提示列說明
  check((await A.getByTestId('header-household').count()) === 0, '今天頁首不顯示被截斷的家庭名稱');
  await A.getByTestId('sync-status').first().click();
  check(await A.getByText('只存在這台裝置').first().isVisible(), '點同步圓點顯示狀態說明');
  // 快速動作 4 格
  const quick = (await ids('home-quick-')).concat(await ids('home-scan'));
  console.log('快速動作：', quick.join(','));
  check(quick.length === 4 && quick.includes('home-quick-entry'), '快速動作 4 格（含記帳）');

  // 待處理：效期待補合併成一筆「N 件效期待補・一次補」
  await A.getByTestId('today-pending').waitFor();
  const pend = await A.getByTestId('today-pending').innerText();
  console.log('待處理：', pend.replace(/\n+/g, ' | '));
  check(/\d+ 件效期待補/.test(pend) && pend.includes('一次補'), '效期待補合併成一筆並有「一次補」');
  // 模組摘要卡：家計簿、家庭計劃
  const cards = await ids('today-card-');
  console.log('摘要卡：', cards.join(','));
  check(cards.includes('today-card-ledger') && cards.includes('today-card-plans'), '摘要卡顯示已開啟的模組');
  check((await A.getByTestId('today-card-ledger').innerText()).includes('NT$'), '家計簿卡顯示本月支出');
  await A.screenshot({ path: path.join(SHOTS, 'today-1.png'), fullPage: true });

  // 點卡片進該模組
  await A.getByTestId('today-card-plans').click();
  await A.waitForURL((u) => u.pathname.startsWith('/plans'));
  check(true, '點家庭計劃卡進到 /plans');
  await A.goto(`${APP}/home`);

  // 停用家計簿 → 「記帳」由「入庫」補位，家計簿卡消失
  await A.goto(`${APP}/household`);
  await (await hh(A, 'modules')).getByTestId('module-toggle-ledger').click();
  await A.goto(`${APP}/home`);
  await A.getByTestId('home-quick').waitFor();
  const quick2 = (await ids('home-quick-')).concat(await ids('home-scan'));
  console.log('停用家計簿後快速動作：', quick2.join(','));
  check(!quick2.includes('home-quick-entry') && quick2.includes('home-quick-stockin') && quick2.length === 4, '沒開家計簿時「入庫」補位');
  check(!(await ids('today-card-')).includes('today-card-ledger'), '沒開家計簿時不顯示家計簿卡');
  await A.screenshot({ path: path.join(SHOTS, 'today-2.png'), fullPage: true });

  console.log('errors', errs);
  if (errs.length) throw new Error('page errors');
  console.log('today OK');
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
