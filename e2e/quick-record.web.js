// #62 記錄速度：依 issue 表格逐一走過並計算步數（點擊次數），斷言 ≤ 目標。
// 用法：網頁版（8081）啟動後執行 node e2e/quick-record.web.js；截圖寫到 E2E_SHOTS（預設系統暫存資料夾）
// 計算方式：每一次點擊算一步；用自訂數字鍵輸入一個金額算一步（打字本身不算切換畫面）。
const { chromium } = require('playwright');
const path = require('path');
const { readLocal } = require('./lib/local');

const SHOTS = process.env.E2E_SHOTS ?? require('os').tmpdir();
const { acceptConsent } = require('./lib/consent');
const TARGET = { use: 1, entry: 3, shopping: 1, expiry: 4 };

(async () => {
  const b = await chromium.launch();
  const A = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  let steps = 0;
  const tap = async (id) => { steps += 1; await A.getByTestId(id).click(); };
  const amount = async (n) => { steps += 1; for (const d of String(n)) await A.getByTestId(`key-${d}`).click(); };
  const measure = async (name, fn) => {
    steps = 0;
    await fn();
    const ok = steps <= TARGET[name];
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${steps} 步（目標 ≤ ${TARGET[name]}）`);
    if (!ok) throw new Error(`${name} 用了 ${steps} 步，超過目標 ${TARGET[name]}`);
  };
  // 實機是左滑；網頁版用滑鼠拖曳
  const swipe = async (testID) => {
    const box = await A.getByTestId(`${testID}-card`).boundingBox();
    await A.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
    await A.mouse.down();
    for (let i = 1; i <= 14; i++) await A.mouse.move(box.x + box.width * 0.6 - i * 16, box.y + box.height / 2);
    await A.mouse.up();
    await A.waitForTimeout(400);
  };
  const toast = async (re) => A.getByTestId('toast').filter({ hasText: re }).last().waitFor({ timeout: 8000 });

  // 建立家庭；填數量：衛生紙 4、白米 2、雞蛋 6、鮮奶 2（食品追蹤效期 → 3 件效期待補）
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
  for (const [n, q] of [['衛生紙', 4], ['白米', 2], ['雞蛋', 6], ['鮮奶', 2]]) for (let i = 0; i < q; i++) await A.getByTestId(`qty-${n}-plus`).click();
  await A.getByTestId('qty-save').click();
  await A.getByTestId('home-quick').waitFor();

  // ── 補 3 件效期：一次補 → 全部 +7 天 → 雞蛋改 +14 天 → 儲存 3 筆 ──
  await A.getByTestId('home-expiry-missing').waitFor();
  console.log('效期待補：', (await A.getByTestId('home-expiry-missing').innerText()).split('\n')[0]);
  await measure('expiry', async () => {
    await tap('home-expiry-batch');
    await tap('batch-expiry-all-7');
    await tap('batch-expiry-雞蛋-14');
    await A.screenshot({ path: path.join(SHOTS, 'quick-expiry.png') });
    await tap('batch-expiry-save');
  });
  await toast(/已補上 3 筆效期/);
  if (await A.getByTestId('home-expiry-missing').count()) throw new Error('效期待補還在');
  // 復原一次還原全部
  await A.getByTestId('toast-undo').click();
  await A.getByTestId('home-expiry-missing').waitFor();
  console.log('復原後效期待補：', (await A.getByTestId('home-expiry-missing').innerText()).split('\n')[0]);

  // ── 用掉 1 個：物品清單「−」一步 ──
  await A.getByTestId('tab-items').click();
  await A.getByTestId('quick-衛生紙-minus').waitFor();
  await measure('use', async () => { await tap('quick-衛生紙-minus'); });
  await toast(/已用掉 1 包衛生紙，剩 3 包/);
  console.log('數量：', await A.getByTestId('quick-衛生紙-value').textContent());
  await A.getByTestId('toast-undo').click();
  await toast(/已復原/);
  console.log('復原後：', await A.getByTestId('quick-衛生紙-value').textContent());
  // 連按 3 下（3 秒內）合併成一筆
  for (let i = 0; i < 3; i++) await A.getByTestId('quick-衛生紙-minus').click();
  await toast(/已用掉 3 包衛生紙，剩 1 包/);
  await A.screenshot({ path: path.join(SHOTS, 'quick-items.png') });
  // 物品頁異動紀錄只有一筆「用掉 3 包」
  await A.getByTestId('item-衛生紙-card').click();
  await A.getByText(/用掉 3 包/).first().waitFor();
  const uses = await A.getByText(/用掉 \d+ 包/).count();
  console.log('物品頁用掉紀錄筆數：', uses);
  await A.goto('http://localhost:8081/items');

  // 「＋」入庫（無效期）；連按合併；之後用到 0 → Toast「加進採購清單」
  await A.getByTestId('quick-洗碗精-plus').click();
  await A.getByTestId('quick-洗碗精-plus').click();
  await toast(/已入庫 2 \S*洗碗精，共 2/);
  await A.waitForTimeout(3300);
  await A.getByTestId('quick-洗碗精-minus').click();
  await A.getByTestId('quick-洗碗精-minus').click();
  await toast(/已用掉 2 \S*洗碗精，用完了/);
  await measure('shopping', async () => { await tap('toast-add-shopping'); });
  await toast(/已把「洗碗精」加入採購清單/);

  // 左滑三個動作：加採購／編輯／刪除
  await A.getByTestId('items-search').fill('雞蛋');
  await swipe('item-雞蛋');
  await A.screenshot({ path: path.join(SHOTS, 'quick-swipe.png') });
  await A.getByTestId('item-雞蛋-action-0').click();
  await toast(/已把「雞蛋」加入採購清單/);
  // 再按一次（鍵盤 Tab 到動作按鈕會自動展開）：已在清單上
  await A.getByTestId('item-雞蛋-action-0').focus();
  await A.keyboard.press('Enter');
  await toast(/「雞蛋」已在採購清單/);
  await A.getByTestId('items-search').fill('');

  // ── 採購清單：建議 chips；衛生紙剩 1 包（安全存量 2）被自動加入 → 刪掉後出現「快用完」建議 ──
  await A.getByTestId('tab-shopping').click();
  await A.getByTestId('shop-衛生紙').waitFor();
  await swipe('shop-衛生紙');
  await A.getByTestId('shop-衛生紙-action-1').click();
  await A.getByTestId('shop-pick-衛生紙').waitFor();
  console.log('建議：', (await A.getByTestId('shop-picks').innerText()).replace(/\n+/g, ' | '));
  await A.screenshot({ path: path.join(SHOTS, 'quick-shopping.png') });

  // ── 加採購（今天頁待處理）：首頁「庫存不足」列的「加採購」一步 ──
  // #63：已顯示成建議卡（＃109）的來源不重複列在待處理，兩處都是一步
  await A.getByTestId('tab-home').click();
  const pendingBtn = A.getByTestId('low-add-衛生紙');
  const suggestBtn = A.getByTestId('suggest-stock').filter({ hasText: '衛生紙' }).getByTestId('suggest-action-addShopping');
  await pendingBtn.or(suggestBtn).first().waitFor();
  const viaPending = await pendingBtn.count();
  console.log('衛生紙加採購位置：', viaPending ? '待處理' : '建議卡');
  await measure('shopping', async () => { steps += 1; await (viaPending ? pendingBtn : suggestBtn).click(); });
  await toast(/已把「衛生紙」加入採購清單/);
  await A.getByTestId('tab-shopping').click();
  await A.getByTestId('shop-衛生紙').waitFor();
  if (await A.getByTestId('shop-pick-衛生紙').count()) throw new Error('已在清單上仍顯示建議');

  // ── 記一筆帳（從今天頁）：記帳 → 數字鍵 85 → 儲存 ──
  await A.getByTestId('tab-home').click();
  await measure('entry', async () => {
    await tap('home-quick-entry');
    await amount(85);
    await A.screenshot({ path: path.join(SHOTS, 'quick-entry.png') });
    await tap('key-save');
  });
  await toast(/已記一筆 餐飲 NT\$ ?85/);
  // 記住上次：改成信用卡＋交通後，下次打開沿用
  await A.getByTestId('home-quick-entry').click();
  console.log('最近：', await A.getByTestId('quick-entry-recent-0').textContent());
  await A.getByTestId('quick-entry-settings').click();
  await A.getByTestId('quick-entry-pay-CreditCard').click();
  await A.getByTestId('quick-entry-cat-transport').click().catch(async () => { await A.getByTestId('quick-entry-cat-more').click(); await A.getByTestId('quick-entry-cat-transport').click(); });
  await amount(40);
  await A.getByTestId('key-note').click();
  await A.getByTestId('quick-entry-note').fill('停車');
  await A.getByTestId('key-save').click();
  await toast(/已記一筆 交通 NT\$ ?40/);
  await A.waitForTimeout(500);
  await A.getByTestId('home-quick-entry').click();
  const settings = await A.getByTestId('quick-entry-settings').textContent();
  console.log('再次打開：', settings, '最近：', await A.getByTestId('quick-entry-recent-0').textContent());
  if (!/信用卡/.test(settings)) throw new Error('沒有記住付款方式');
  // 最近一筆一鍵帶入、再改金額
  await A.getByTestId('quick-entry-recent-0').click();
  await A.getByTestId('key-del').click();
  await A.getByTestId('key-5').click();
  console.log('帶入後金額：', await A.getByTestId('quick-entry-amount').textContent());
  await A.getByTestId('quick-entry-scrim').click({ position: { x: 20, y: 20 } });
  // 只存在裝置：本機有 ui.lastEntry，變更紀錄裡沒有
  const local = await readLocal(A);
  const last = local.data['ui.lastEntry'];
  const opsKey = Object.keys(local.data).find((k) => k.startsWith('ops.'));
  console.log('ui.lastEntry：', last, '變更紀錄含 lastEntry：', /lastEntry|CreditCard","personal/.test(local.data[opsKey] ?? ''));
  if (!last || !/CreditCard/.test(last)) throw new Error('沒有存在裝置');
  if (/lastEntry/.test(local.data[opsKey] ?? '')) throw new Error('記住上次寫進了變更紀錄');

  // ── 今天頁「用掉」：常用品項，連點 ──
  await A.getByTestId('home-quick-use').click();
  await A.getByTestId('quick-use-衛生紙').waitFor();
  await A.screenshot({ path: path.join(SHOTS, 'quick-use.png') });
  await A.getByTestId('quick-use-衛生紙').click();
  await A.getByTestId('quick-use-notice').filter({ hasText: /已用掉 1 包衛生紙/ }).waitFor();
  await A.getByTestId('quick-use-undo').click();
  await A.getByTestId('quick-use-notice').filter({ hasText: '已復原' }).waitFor();

  console.log('errors', errs);
  if (errs.length) throw new Error('頁面錯誤');
  await b.close();
  console.log('quick-record OK');
})().catch(async (e) => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
