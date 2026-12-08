const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
// 用法：網頁版（8081）啟動後執行 node e2e/modules.web.js <截圖資料夾>
// issue #37：統一模組選單、家庭與設定、停用居家倉管、預約採購 → 家庭計劃待辦 → 完成採購後打勾
const SHOTS = process.argv[2] ?? '.';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  const errs = [];
  A.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', String(e).slice(0, 200)); });
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });

  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  // 模組步驟：居家倉管不再標示核心，可以取消
  console.log('inventory caption:', await A.getByTestId('module-inventory').textContent());
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-skip').click();
  await A.getByTestId('home-scan').waitFor();

  // ── 底部選單（#63）：今天、物品、來人、採購、家計簿（沒有「位置」「家庭」）──
  const tabs = await A.locator('[data-testid^="tab-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  console.log('tabs:', tabs.join(','));
  console.log('header household:', await A.getByTestId('header-household').textContent());

  // ── 模組選單（BottomSheet）：模組＋今日摘要＋全家共用入口 ──
  await A.getByTestId('module-switch').click();
  await A.getByTestId('module-sheet').waitFor();
  console.log('modules in sheet:', await A.locator('[data-testid^="module-open-"]').count(), 'inventory summary:', await A.getByTestId('module-summary-inventory').textContent());
  await A.waitForTimeout(600);
  await shot('md1-sheet');
  await A.getByTestId('household-open').click();
  await (await hh(A, 'modules')).getByTestId('module-section').waitFor();
  await shot('md2-household');

  // ── 停用居家倉管：家計簿與家庭計劃仍可用 ──
  await (await hh(A, 'modules')).getByTestId('module-toggle-inventory').click();
  await A.getByText('已停用居家倉管（資料保留）').waitFor();
  // #63：今天是跨模組首頁，停用倉管仍可進；倉管畫面（物品）導回今天
  await A.goto('http://localhost:8081/items');
  await A.waitForURL((u) => u.pathname === '/home', { timeout: 10000 });
  console.log('after disable, /items →', new URL(A.url()).pathname);
  const tabsNoInv = await A.locator('[role="tablist"]:visible:has([data-testid="tab-lairen"]) [data-testid^="tab-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  console.log('tabs without inventory:', tabsNoInv.join(','));
  if (tabsNoInv.includes('tab-items') || !tabsNoInv.includes('tab-ledger')) throw new Error('停用倉管後底部分頁沒有補位');
  await A.goto('http://localhost:8081/ledger');
  await A.getByTestId('ledger-switch').waitFor();
  await A.getByTestId('ledger-switch').click();
  console.log('modules after disable:', (await A.locator('[data-testid^="module-open-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).join(','));
  await A.getByTestId('module-open-plans').click();
  await A.getByTestId('plans-switch').waitFor();
  await shot('md3-plans-without-inventory');
  // 重新整理：#63 起一律回到「今天」
  await A.goto('http://localhost:8081/');
  await A.waitForURL((u) => u.pathname === '/home', { timeout: 10000 });
  console.log('reopen →', new URL(A.url()).pathname);

  // 只剩兩個模組時，停用到剩一個後不能再停用
  await A.goto('http://localhost:8081/household');
  await (await hh(A, 'modules')).getByTestId('module-toggle-ledger').click();
  await (await hh(A, 'modules')).getByTestId('module-toggle-plans').click();
  console.log('last module blocked:', await A.getByText('至少要保留一個模組').count());
  await (await hh(A, 'modules')).getByTestId('module-toggle-ledger').click();
  await (await hh(A, 'modules')).getByTestId('module-toggle-inventory').click();
  await A.waitForTimeout(300);

  // ── 預約週六採購 → 家庭計劃出現待辦 → 完成採購後打勾 ──
  await A.goto('http://localhost:8081/shopping');
  await A.getByTestId('shop-input').fill('雞蛋');
  await A.getByTestId('shop-add').click();
  await A.getByTestId('shop-雞蛋').waitFor();
  await A.getByTestId('trip-open').click();
  await A.getByTestId('trip-day-sat').click();
  console.log('trip date:', await A.getByTestId('trip-date-text').textContent());
  await A.getByTestId('trip-weekly').click();
  await A.waitForTimeout(600);
  await shot('md4-trip-sheet');
  await A.getByTestId('trip-save').click();
  await A.getByTestId('trip-banner').waitFor();
  console.log('banner:', await A.getByTestId('trip-banner').textContent());
  await A.getByTestId('trip-banner').click();
  await A.getByTestId('todo-每週六採購').waitFor();
  console.log('todo:', await A.getByTestId('todo-每週六採購').textContent());
  await A.getByTestId('todo-每週六採購').click();
  await A.getByTestId('trip-detail').waitFor();
  console.log('trip shows list:', await A.getByTestId('trip-item-雞蛋').count());
  await A.waitForTimeout(600);
  await shot('md5-trip-detail');
  await A.getByTestId('trip-checkout').click();
  await A.getByTestId('complete-sheet').waitFor();
  await A.getByTestId('complete-submit').click();
  await A.waitForURL(/\/purchase\//, { timeout: 10000 });
  await A.goto('http://localhost:8081/plans/todos');
  await A.getByTestId('todo-每週六採購').waitFor();
  console.log('after purchase, todo:', await A.getByTestId('todo-每週六採購').textContent());
  await shot('md6-todo-next');

  console.log('errors:', errs.length ? errs : 'none');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
