// 介面一致性（issue 213–221）：頁首位置一致、標題與日期不被截斷、手機條碼頁深色可讀、Fab 不蓋住最後一列、
// 家庭計劃捷徑在頁內、生活資訊標題用分類名稱、通知時間失焦即存、清單列沒有握把線
// 用法：網頁版（8081）啟動後執行 node e2e/layout.web.js
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');

const APP = 'http://localhost:8081';
(async () => {
  const b = await chromium.launch();
  const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) throw new Error(msg); };
  const setup = async (scheme) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, colorScheme: scheme });
    const A = await ctx.newPage();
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
    for (const n of ['衛生紙', '白米', '雞蛋']) await A.getByTestId(`qty-${n}-plus`).click();
    await A.getByTestId('qty-save').click();
    await A.getByTestId('home-quick').waitFor();
    return A;
  };
  const A = await setup('light');
  await A.goto(`${APP}/household`);
  for (const k of ['vehicle', 'life']) { await (await hh(A, 'modules')).getByTestId(`module-toggle-${k}`).click(); await A.waitForTimeout(300); }

  // issue 216：返回頁與模組頁的頁首都距上緣 24px
  const headerTop = () => A.evaluate(() => {
    const el = [...document.querySelectorAll('[aria-label="返回"],[aria-label$="切換模組"]')].find((e) => e.offsetParent !== null);
    return el ? Math.round(el.getBoundingClientRect().top) : null;
  });
  const routes = ['/home', '/ledger', '/plans', '/plans/goals', '/life', '/life/oil', '/life/almanac', '/vehicle', '/carrier', '/due', '/history', '/contacts', '/anniversaries', '/polls', '/calendar-sync', '/assistant', '/notifications', '/notification-settings', '/messages', '/used-up', '/purchase', '/scan', '/tools', '/household'];
  const off = [];
  for (const r of routes) {
    await A.goto(`${APP}${r}`);
    await A.waitForTimeout(900);
    const y = await headerTop();
    if (y !== 24) off.push(`${r}=${y}`);
  }
  check(!off.length, `頁首距上緣 24px（${off.join(', ') || routes.length + ' 頁一致'}）`);

  // issue 214：今天頁日期、家庭計劃標題不被截斷
  const clipped = (sel) => A.locator(sel).first().evaluate((e) => e.scrollWidth > e.clientWidth + 1);
  await A.goto(`${APP}/home`);
  await A.getByTestId('header-subtitle').waitFor();
  check(/^\d+\/\d+（[日一二三四五六]）$/.test(await A.getByTestId('header-subtitle').innerText()) && !(await clipped('[data-testid="header-subtitle"]')), '今天頁日期完整顯示');
  await A.goto(`${APP}/plans`);
  await A.getByTestId('plans-switch').waitFor();
  check(!(await clipped('[data-testid="plans-switch"] div[dir="auto"]')), '家庭計劃標題完整顯示');
  // issue 219：家庭計劃捷徑移到頁內，圖示＋文字
  const sc = await A.getByTestId('plans-shortcuts').innerText();
  check(sc.includes('紀念日') && sc.includes('出席調查') && sc.includes('同步月曆'), '家庭計劃捷徑在頁內並有文字');
  // issue 219：採購頁首最多 2 個操作
  await A.goto(`${APP}/shopping`);
  await A.getByTestId('shop-scan').waitFor();
  check((await A.getByTestId('trip-open').count()) === 1 && (await A.getByTestId('shop-purchases').count()) === 1, '採購：預約與採購紀錄放在頁內捷徑');

  // issue 218：生活資訊分頁標題用分類名稱
  for (const [r, title] of [['/life/oil', '油價'], ['/life/almanac', '節氣'], ['/life/settings', '設定']]) {
    await A.goto(`${APP}${r}`);
    await A.locator('[aria-label$="切換模組"]').first().waitFor();
    await A.waitForTimeout(600);
    const labels = await A.locator('[aria-label$="切換模組"]').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.getAttribute('aria-label')));
    check(labels.includes(`${title}，切換模組`), `${r} 標題為「${title}」（${labels.join(',')}）`);
  }

  // issue 217：有 Fab 的頁面，空白狀態不再有新增按鈕
  await A.goto(`${APP}/plans/goals`);
  await A.getByTestId('goal-add').waitFor();
  check((await A.getByText('新增目標', { exact: true }).count()) === 0, '儲蓄目標只剩一個新增入口（Fab）');

  // issue 215：捲到底時最後一列不被 Fab 蓋住
  await A.goto(`${APP}/items`);
  await A.locator('[data-testid^="item-"]').first().waitFor().catch(() => {});
  await A.mouse.move(195, 400);
  for (let i = 0; i < 10; i++) { await A.mouse.wheel(0, 2000); await A.waitForTimeout(100); }
  await A.waitForTimeout(500);
  const overlap = await A.evaluate(() => {
    const fab = document.querySelector('[aria-label="新增物品"]') ?? [...document.querySelectorAll('[role="button"]')].find((e) => getComputedStyle(e).position === 'absolute' && e.getBoundingClientRect().width === 56);
    if (!fab) return 'no-fab';
    const f = fab.getBoundingClientRect();
    const rows = [...document.querySelectorAll('[data-testid$="-card"]')].map((e) => e.getBoundingClientRect()).filter((r) => r.bottom > 0 && r.top < innerHeight);
    const last = rows.sort((a, b) => b.bottom - a.bottom)[0];
    return last ? last.bottom > f.top && last.right > f.left : 'no-row';
  });
  check(overlap === false, `物品捲到底最後一列不被 Fab 蓋住（${overlap}）`);
  // issue 221：清單列沒有握把線
  const grips = await A.locator('[data-testid$="-card"]').first().evaluate((e) => [...e.querySelectorAll('div')].filter((d) => { const s = getComputedStyle(d); return s.width === '2px' && s.height === '16px'; }).length);
  check(grips === 0, '清單列不再有握把線');

  // issue 220：通知時間失焦即存，可復原
  await A.goto(`${APP}/notification-settings`);
  check((await A.getByTestId('ns-save').count()) === 0, '通知設定沒有「儲存時間」按鈕');
  await A.getByTestId('ns-digest').fill('09:00');
  await A.getByTestId('ns-digest').blur();
  await A.getByText('已更新通知時間').waitFor();
  check(true, '摘要時間失焦即存');
  await A.getByText('復原').click();
  await A.waitForTimeout(500);
  check((await A.getByTestId('ns-digest').inputValue()) === '08:00', '復原後回到 08:00');

  // issue 232：今天頁首不出現被截斷的家庭名稱、同步狀態只留圓點
  await A.goto(`${APP}/home`);
  await A.getByTestId('header-subtitle').waitFor();
  check((await A.getByTestId('header-household').count()) === 0 && (await A.getByTestId('sync-status').first().getAttribute('aria-label')) === '只存在這台裝置', '今天頁首不擠家庭名稱，同步狀態只留圓點');
  // issue 233：家庭計劃月曆月份標題在畫面上半部、切換與成員篩選同一排
  await A.goto(`${APP}/plans`);
  await A.getByTestId('cal-month').waitFor();
  const calY = await A.getByTestId('cal-month').evaluate((e) => e.getBoundingClientRect().top);
  check(calY < 422 && (await A.getByTestId('plans-filter-row').getByTestId('plans-view-list').count()) === 1, `家庭計劃月份標題在上半部（${Math.round(calY)}px）`);
  // issue 234：家計簿分頁下方只剩一條分段切換
  const heroBg = {};
  for (const r of ['/ledger', '/ledger/bills']) {
    await A.goto(`${APP}${r}`);
    await A.getByTestId(r === '/ledger' ? 'ledger-scope-personal' : 'bills-scope-personal').waitFor();
    heroBg[r] = await A.getByTestId(r === '/ledger' ? 'ledger-hero' : 'bills-hero').evaluate((e) => getComputedStyle(e).backgroundColor);
    // 底部分頁列也是 tablist，只算畫面上半部
    const tl = await A.locator('[role="tablist"]').evaluateAll((els) => els.filter((e) => { const b = e.getBoundingClientRect(); return e.offsetParent !== null && b.width > 0 && b.left >= 0 && b.left < 390 && b.top < 400; }).length);
    check(tl === 1, `${r} 只有一條分段切換（${tl}）`);
  }
  // issue 236：固定支出總額卡用收據紙
  check(heroBg['/ledger'] === heroBg['/ledger/bills'], `固定支出總額卡與總覽同為收據紙（${heroBg['/ledger/bills']}）`);
  // issue 235：沒有支出時報表不顯示空白長條圖
  await A.goto(`${APP}/ledger/report`);
  await A.getByTestId('report-empty').waitFor();
  check((await A.getByTestId('report-bars').count()) === 0, '報表沒有支出時收起長條圖');

  // issue 239：開關開啟時軌道與圓鈕都不是網頁預設的青綠色（家庭計劃新增行程「整天」）
  await A.goto(`${APP}/plans`);
  await A.getByTestId('plan-add').click();
  const sw = await A.locator('[role="switch"]').first().evaluate((e) => {
    const parent = e.parentElement; const divs = [...parent.querySelectorAll('div')].map((d) => getComputedStyle(d).backgroundColor);
    return divs;
  });
  check(!sw.includes('rgb(0, 150, 136)'), `開關沒有預設青綠圓鈕（${sw.join(' ')}）`);
  // issue 240：儲蓄目標顏色有色塊
  await A.goto(`${APP}/plans/goals`);
  await A.getByTestId('goal-add').click();
  await A.getByTestId('goal-color-plans').waitFor();
  check((await A.getByTestId('goal-color-plans-swatch').count()) >= 1, `儲蓄目標顏色選項有色塊（${await A.getByTestId('goal-color-plans-swatch').count()}）`);
  // issue 241：小工具空白狀態用 EmptyState、新增入口為虛線按鈕
  await A.goto(`${APP}/tools/dishes`);
  await A.getByTestId('dish-empty').waitFor();
  const dashed = async (id) => A.getByTestId(id).evaluate((e) => getComputedStyle(e).borderStyle);
  check((await dashed('dish-new')) === 'dashed' && (await dashed('dish-copy')) === 'dashed', '我的菜色：空白提示＋虛線新增按鈕');
  await A.goto(`${APP}/tools/power`);
  await A.getByTestId('power-empty').waitFor();
  check((await dashed('power-add')) === 'dashed', '耗電評估：空白提示＋虛線新增按鈕');
  // issue 242：新增固定支出先看到名稱，範本收合
  await A.goto(`${APP}/ledger/bills`);
  await A.getByTestId('bill-add').click();
  await A.getByTestId('bill-name').waitFor();
  await A.waitForTimeout(800); // 等 BottomSheet 滑上來
  check((await A.getByTestId('bill-tpl-electricity').count()) === 0, '新增固定支出：範本預設收合');
  const nameY = await A.getByTestId('bill-name').evaluate((e) => e.getBoundingClientRect().top);
  check(nameY < 844 * 0.6, `新增固定支出：名稱在第一屏（${Math.round(nameY)}px）`);
  await A.getByTestId('bill-tpl-toggle').click();
  await A.getByTestId('bill-tpl-electricity').click();
  check((await A.getByTestId('bill-name').inputValue()) === '電費' && (await A.getByTestId('bill-tpl-electricity').count()) === 0, '選範本後帶入名稱並收合');

  // issue 245：預算頁不再寫「近 3 月沒有支出」，改指前 3 個月
  await A.goto(`${APP}/ledger/budget`);
  await A.getByTestId('budget-hint-dining').waitFor();
  const bh = await A.getByTestId('budget-hint-dining').innerText();
  check(!bh.includes('近 3 月') && bh.includes('前 3 個月'), `預算說明指前 3 個月（${bh}）`);

  // issue 213：深色模式手機條碼頁標題可讀（標題色與頁面底色不同）
  const D = await setup('dark');
  await D.goto(`${APP}/carrier`);
  await D.getByTestId('carrier-empty').waitFor();
  const contrast = await D.evaluate(() => {
    const h = [...document.querySelectorAll('[role="heading"]')].find((e) => e.textContent === '手機條碼');
    let bg = 'rgba(0, 0, 0, 0)';
    for (let n = h; n && bg === 'rgba(0, 0, 0, 0)'; n = n.parentElement) bg = getComputedStyle(n).backgroundColor;
    return { fg: getComputedStyle(h).color, bg };
  });
  console.log('carrier dark:', JSON.stringify(contrast));
  check(contrast.fg !== contrast.bg && contrast.bg !== 'rgb(255, 255, 255)', '深色模式手機條碼頁標題可讀');
  const emptyTop = await D.getByTestId('carrier-empty').evaluate((e) => Math.round(e.getBoundingClientRect().top));
  check(emptyTop < 200, `手機條碼空白提示靠上（${emptyTop}px）`);

  console.log('全部通過');
  await b.close();
})().catch((e) => { console.error('FAIL', e.message.slice(0, 600)); process.exit(1); });
