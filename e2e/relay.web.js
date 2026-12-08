const { chromium } = require('playwright');
// 用法：中繼（8787，RELAY_SECRET=test-secret）與網頁版（8081）啟動後執行 node e2e/relay.web.js <截圖資料夾>；需要 Playwright
const path = require('path');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
const SHOTS = process.argv[2] ?? '.';
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const ctxA = await browser.newContext(phone);
  const ctxB = await browser.newContext({ ...phone, colorScheme: 'dark' });
  const A = await ctxA.newPage();
  const B = await ctxB.newPage();
  globalThis.__pages = { A, B };
  const errs = [];
  for (const [n, p] of [['A', A], ['B', B]]) p.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', n, String(e).slice(0, 300)); });

  // A 建立家庭（單機）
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
  await A.getByTestId('onboarding-card').waitFor();

  // A 新增設備（含照片）
  await A.goto('http://localhost:8081/items');
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-kind-Asset').click();
  await A.getByTestId('item-name').fill('客廳冷氣');
  const [ch] = await Promise.all([A.waitForEvent('filechooser'), A.getByTestId('new-doc-WarrantyCard').click()]);
  await ch.setFiles(path.join(__dirname, 'card.png'));
  await A.waitForTimeout(300);
  await A.getByTestId('item-save').click();
  await A.getByText('已新增「客廳冷氣」・憑證 1/3').waitFor();

  // A 設定家裡的伺服器
  // 模組選單改版（#37）後「家庭與設定」改從選單底部進入；直接開網址比較穩定
  await A.goto('http://localhost:8081/household');
  await (await hh(A, 'sync')).getByTestId('setup-relay').click();
  await A.getByTestId('relay-url').fill(RELAY);
  await A.getByTestId('relay-save').click();
  await A.getByText('伺服器管理密碼不正確').waitFor();
  await A.getByTestId('relay-secret').fill('test-secret');
  await A.getByTestId('relay-save').click();
  await A.getByText('已連上家裡的伺服器，開始同步').waitFor();
  await A.getByText('即時同步').first().waitFor({ timeout: 10000 });
  await (await hh(A, 'family')).getByTestId('invite-open').click();
  await A.getByTestId('invite-qr').waitFor();
  await A.waitForTimeout(400);
  await A.screenshot({ path: `${SHOTS}/r1-invite.png` });
  const code = (await A.getByTestId('invite-text').textContent()).trim();
  console.log('invite code length', code.length, code.slice(0, 12));
  await A.mouse.click(195, 40);

  // B 用邀請碼加入
  await B.goto('http://localhost:8081/');
  await acceptConsent(B);
  await B.getByTestId('go-join').click();
  await B.getByTestId('join-code').fill('隨便的字');
  await B.getByText('邀請碼格式不正確').waitFor();
  await B.getByTestId('join-code').fill(code);
  await B.getByText('加入「甜蜜的家」').waitFor();
  await B.getByTestId('join-name').fill('媽媽');
  await B.screenshot({ path: `${SHOTS}/r2-join.png` });
  await B.getByTestId('join-submit').click();
  await B.getByTestId('tab-home').waitFor({ timeout: 15000 });
  await B.goto('http://localhost:8081/items');
  await B.getByTestId('items-filter-Asset').click();
  await B.getByTestId('item-客廳冷氣').waitFor();
  console.log('B joined and sees data');

  // A 看到新成員（即時通知）
  const t0 = Date.now();
  await (await hh(A, 'family')).getByTestId('member-媽媽').waitFor({ timeout: 10000 });
  console.log('A sees new member after', Date.now() - t0, 'ms');

  // B 看得到 A 的保固照片（加密傳送、本機解密）
  await B.getByTestId('item-客廳冷氣-card').click();
  await B.getByText('保固憑證・缺 2 項').waitFor();
  await B.waitForTimeout(1500);
  const hasImg = await B.locator('img').count();
  console.log('B photo elements:', hasImg);
  await B.screenshot({ path: `${SHOTS}/r3-member-asset.png` });

  // A 新增耗材 → B 數秒內看到
  await A.goto('http://localhost:8081/items');
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-name').fill('醬油');
  await A.getByTestId('item-unit').fill('瓶');
  await A.getByTestId('item-qty').fill('3');
  await A.getByTestId('item-save').click();
  const t1 = Date.now();
  await B.goto('http://localhost:8081/items');
  await B.getByTestId('item-醬油').waitFor({ timeout: 15000 });
  console.log('B sees A item after', Date.now() - t1, 'ms');

  // 兩邊同時用掉（B 離線）→ 合併後首頁庫存差異
  // 網頁版的畫面是分段載入，先打開詳情頁再斷網（手機版整包安裝，沒有這個問題）
  await B.getByTestId('item-醬油-card').click();
  await B.getByTestId('tx-use').waitFor();
  await ctxB.setOffline(true);
  await B.getByTestId('tx-use').click();
  await B.getByTestId('tx-qty-plus').click();
  await B.getByTestId('tx-submit').click(); // 2 瓶
  await B.getByText(/離線/).first().waitFor({ timeout: 10000 }).catch(() => {});
  await A.getByTestId('item-醬油-card').click();
  await A.getByTestId('tx-use').click();
  await A.getByTestId('tx-qty-plus').click();
  await A.getByTestId('tx-submit').click(); // 2 瓶
  await A.waitForTimeout(1500);
  await ctxB.setOffline(false);
  await B.waitForTimeout(4000);
  await A.goto('http://localhost:8081/home');
  await A.getByTestId('home-stock-issues').waitFor({ timeout: 15000 });
  console.log('stock issue shown after concurrent use');
  await A.screenshot({ path: `${SHOTS}/r4-stock-issue.png` });
  await A.getByText('補回').click();
  await B.goto('http://localhost:8081/items');
  await B.getByTestId('item-醬油').waitFor();
  await B.waitForTimeout(3000);
  const bStock = await B.getByTestId('item-醬油-card').textContent();
  console.log('B after fix:', bStock);
  console.log('page errors:', errs.length ? errs : 'none');
  await browser.close();
})().catch(async (e) => { try { for (const [n, p] of Object.entries(globalThis.__pages || {})) await p.screenshot({ path: `${SHOTS}/fail-${n}.png` }); } catch {} console.error('FAILED', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
