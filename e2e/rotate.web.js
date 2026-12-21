const { chromium } = require('playwright');
const { joinApproved } = require('./lib/approve');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
// 用法：中繼（8787，RELAY_SECRET=test-secret）與網頁版（8081）啟動後執行 node e2e/rotate.web.js <截圖資料夾>；需要 Playwright
const SHOTS = process.argv[2] ?? '.';
(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const [A, B, C] = await Promise.all([0, 1, 2].map(async () => (await browser.newContext(phone)).newPage()));
  const errs = [];
  for (const [n, p] of [['A', A], ['B', B], ['C', C]]) p.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', n, String(e).slice(0, 200)); });

  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-skip').click();
  await A.getByTestId('home-scan').waitFor();
  // 模組選單改版（#37）後「家庭與設定」改從選單底部進入；直接開網址比較穩定
  await A.goto('http://localhost:8081/household');
  await (await hh(A, 'sync')).getByTestId('setup-relay').click();
  await A.getByTestId('relay-url').fill('http://localhost:8787');
  await A.getByTestId('relay-secret').fill('test-secret');
  await A.getByTestId('relay-save').click();
  await A.getByText('已連上家裡的伺服器，開始同步').waitFor();
  // 邀請碼只能用一次：每個人各自產生一組
  async function join(p, name) {
    await A.goto('http://localhost:8081/household');
    await (await hh(A, 'family')).getByTestId('invite-open').click();
    const code = (await A.getByTestId('invite-text').textContent()).trim();
    await A.mouse.click(195, 40);
    await p.goto('http://localhost:8081/');
    await acceptConsent(p);
    await p.getByTestId('go-join').click();
    await p.getByTestId('join-code').fill(code);
    await p.getByTestId('join-name').fill(name);
    await joinApproved(p, A, 'tab-home', 15000);
  }
  await join(B, '媽媽');
  await join(C, '房客');
  await (await hh(A, 'family')).getByTestId('member-房客').waitFor({ timeout: 10000 });
  await (await hh(A, 'family')).getByTestId('member-媽媽').waitFor();
  // 等每個人的裝置公鑰同步到 A
  await A.waitForTimeout(3000);
  console.log('3 members joined');

  // A 移除房客（換金鑰）
  const card = (await hh(A, 'family')).getByTestId('member-房客-card');
  await card.scrollIntoViewIfNeeded();
  await A.waitForTimeout(300);
  const box = await card.boundingBox();
  await A.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
  await A.mouse.down();
  for (let i = 1; i <= 14; i++) await A.mouse.move(box.x + box.width * 0.7 - i * 15, box.y + box.height / 2);
  await A.mouse.up();
  await A.waitForTimeout(400);
  await A.screenshot({ path: `${SHOTS}/k0-swiped.png` });
  await (await hh(A, 'family')).getByTestId('member-房客-action-1').click();
  await A.getByText('移除並更換金鑰').waitFor();
  await A.screenshot({ path: `${SHOTS}/k1-confirm.png` });
  await A.getByTestId('dialog-confirm').click();
  await A.getByText('已移除 房客，並更換家庭金鑰').waitFor({ timeout: 15000 });
  console.log('A removed C with key rotation');

  // A 新增物品：B 收得到（自動換新金鑰），C 收不到
  await A.goto('http://localhost:8081/items');
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-name').fill('換金鑰後的新物品');
  await A.getByTestId('item-save').click();
  await B.goto('http://localhost:8081/items');
  await B.getByTestId('item-換金鑰後的新物品').waitFor({ timeout: 20000 });
  console.log('B received item after rotation');
  // C 收到移除紀錄就顯示「已被移出」；issue 253 新家庭只接受簽章、C 的公鑰已從中繼刪除時，連讀都被拒，只看得到不在名單上
  await C.goto('http://localhost:8081/household');
  const removedOrDenied = await Promise.race([
    C.getByTestId('removed-notice').waitFor({ timeout: 20000 }).then(() => 'removed', () => null),
    C.getByText('不在家裡伺服器的名單上', { exact: false }).first().waitFor({ timeout: 20000 }).then(() => 'denied', () => null),
  ]);
  console.log('C after removal:', removedOrDenied);
  if (!removedOrDenied) throw new Error('C 沒有顯示已被移出或不在名單上');
  await C.waitForTimeout(3000);
  await C.goto('http://localhost:8081/items');
  const cSees = await C.getByTestId('item-換金鑰後的新物品').count();
  console.log('C sees new item:', cSees);
  // C 嘗試寫入：送不出去，A 看不到
  await C.getByTestId('items-add').click();
  await C.getByTestId('item-name').fill('被移除者寫的');
  await C.getByTestId('item-save').click();
  await C.waitForTimeout(4000);
  await C.screenshot({ path: `${SHOTS}/k2-removed.png` });
  console.log('C status:', await C.getByTestId('sync-status').first().getAttribute('aria-label'));
  await A.goto('http://localhost:8081/items');
  await A.waitForTimeout(3000);
  const aSeesC = await A.getByTestId('item-被移除者寫的').count();
  console.log('A sees C write:', aSeesC);
  console.log('page errors:', errs.length ? errs : 'none');
  await browser.close();
  if (cSees || aSeesC || errs.length) { console.log('FAIL'); process.exit(1); }
  console.log('OK');
})().catch((e) => { console.error('FAILED', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
