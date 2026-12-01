const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const SHOTS = process.argv[2] ?? '.';
(async () => {
  const browser = await chromium.launch();
  const A = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', String(e).slice(0, 200)); });
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png` });
  const last = async () => (await A.getByTestId('ai-msg-assistant').last().textContent());
  const say = async (q) => {
    const n = await A.getByTestId('ai-msg-assistant').count();
    await A.getByTestId('ai-input').fill(q);
    await A.getByTestId('ai-send').click();
    await A.waitForFunction((k) => document.querySelectorAll('[data-testid="ai-msg-assistant"]').length > k, n);
    await A.waitForTimeout(200);
  };

  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('媽媽');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-next').click();
  await A.getByText('填寫常用物品的數量').click();
  for (let i = 0; i < 4; i++) await A.getByTestId('qty-衛生紙-plus').click();
  await A.getByTestId('qty-save').click();
  await A.getByTestId('home-scan').waitFor();

  // 從底部選單中間的「來人」開面板，再展開全頁對話（＃107）
  await A.getByTestId('tab-lairen').click();
  await A.getByTestId('lairen-panel').waitFor();
  await A.getByTestId('lairen-expand').click();
  await A.getByTestId('ai-empty').waitFor();
  console.log('engine pill:', await A.getByTestId('ai-engine').textContent());

  // 查庫存（建議句）
  await A.getByTestId('ai-suggest-衛生紙還剩幾包？').click();
  await A.getByTestId('ai-msg-assistant').waitFor();
  console.log('query:', await last());

  // 使用 → 確認卡片 → 寫入
  await say('用了 2 包衛生紙');
  console.log('card state:', await A.getByTestId('ai-card-state').last().textContent());
  await A.getByTestId('ai-card-confirm').last().click();
  await A.getByTestId('ai-card-open').last().waitFor();
  console.log('after confirm:', await A.getByTestId('ai-card-state').last().textContent());

  // 採購缺金額 → 擋下並提示 → 補金額 → 寫入
  await say('好市多買了一箱衛生紙');
  await A.getByTestId('ai-card-confirm').last().click();
  await A.getByTestId('ai-card-error').waitFor();
  console.log('missing amount:', await A.getByTestId('ai-card-error').textContent(), '| reply:', await last());
  await A.getByTestId('ai-card-amount').last().fill('589');
  await A.waitForTimeout(200);
  console.log('effects:', (await A.getByTestId('ai-card').last().textContent()).match(/確認後會：.*/)?.[0]);
  await shot('a1-card');
  await A.getByTestId('ai-card-confirm').last().click();
  // 採購確認後直接開「這次採購」看入庫結果，再回到助手
  await A.waitForURL(/\/purchase\//);
  await A.goBack();
  await A.getByTestId('ai-card-open').last().waitFor();

  // 取消
  await say('鮮奶過期了，丟掉一瓶');
  await A.getByTestId('ai-card-cancel').last().click();
  console.log('cancelled:', await A.getByTestId('ai-card').last().textContent());

  // 分析類、無關
  await say('這個月日用品為什麼超支？');
  console.log('analysis:', (await last()).slice(0, 40));
  await say('講個笑話');
  console.log('unknown:', (await last()).slice(0, 30));

  // 再查一次：4 包 + 4 - 2 + 72 = 78? 衛生紙範本數量
  await say('衛生紙還剩幾包');
  console.log('query again:', await last());
  console.log('engine label:', await A.getByTestId('ai-engine-label').last().textContent());
  await shot('a2-chat');

  // 對話保留在本機：重新整理後仍在
  await A.reload();
  await A.getByTestId('ai-input').waitFor();
  console.log('messages after reload:', await A.getByTestId('ai-msg-user').count());

  // 家計簿看到採購
  await A.goto('http://localhost:8081/ledger');
  await A.getByTestId('ledger-expense').waitFor();
  console.log('ledger expense:', await A.getByTestId('ledger-expense').textContent());

  // 設定頁
  await A.goto('http://localhost:8081/assistant');
  await A.getByTestId('ai-engine').click();
  console.log('status:', await A.getByTestId('ai-status').textContent());
  await A.waitForTimeout(500);
  await shot('a3-settings');
  console.log('page errors:', errs.length);
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message.slice(0, 1200)); process.exit(1); });
