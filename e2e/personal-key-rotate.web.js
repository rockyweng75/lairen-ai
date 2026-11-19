// 移除裝置時輪換個人帳金鑰（#45）：爸爸手機 A、爸爸平板 B、媽媽 C 經中繼
// A 在「我的裝置」移除 B → A 記新的個人帳 → B 顯示「這台裝置已被移除」、看得到舊帳看不到新帳；A 都看得到；C 都看不到；中繼上沒有明文
// 用法：中繼（8787，RELAY_SECRET=test-secret）與網頁版（8081）啟動後執行
//   RELAY_DATA=<中繼資料夾> node e2e/personal-key-rotate.web.js <截圖資料夾>
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const RELAY_DATA = process.env.RELAY_DATA;
const SHOTS = process.argv[2] ?? '.';
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

async function personal(P) {
  await P.goto('http://localhost:8081/ledger');
  await P.getByTestId('ledger-expense').waitFor();
  await P.getByTestId('ledger-scope-personal').click();
  await P.waitForTimeout(300);
  return { coffee: await P.getByTestId('entry-咖啡').count(), book: await P.getByTestId('entry-新書').count() };
}
async function addPersonal(P, amount, note) {
  await P.goto('http://localhost:8081/ledger');
  await P.getByTestId('entry-add').click();
  await P.getByTestId('entry-amount').fill(amount);
  await P.getByTestId('entry-note').fill(note);
  await P.getByTestId('entry-personal').click();
  await P.getByTestId('entry-save').click();
  await P.getByText(/已記一筆/).waitFor();
}
async function swipe(P, testID) {
  const box = await P.getByTestId(`${testID}-card`).boundingBox();
  await P.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
  await P.mouse.down();
  for (let i = 1; i <= 12; i++) await P.mouse.move(box.x + box.width * 0.7 - i * 15, box.y + box.height / 2);
  await P.mouse.up();
  await P.waitForTimeout(400);
}
const secretOf = (P) => P.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('household.')) return JSON.parse(localStorage.getItem(k)); } return null; });

(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const [A, B, C] = await Promise.all([0, 1, 2].map(async () => (await browser.newContext(phone)).newPage()));
  const errs = [];
  for (const [n, p] of [['A', A], ['B', B], ['C', C]]) p.on('pageerror', (e) => errs.push(`${n}: ${String(e).slice(0, 200)}`));
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); };

  // A 爸爸手機：建立家庭、記一筆個人帳、設定中繼
  await A.goto('http://localhost:8081/');
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-skip').click();
  await A.getByTestId('home-scan').waitFor();
  await addPersonal(A, '150', '咖啡');
  await A.goto('http://localhost:8081/household');
  await A.getByTestId('setup-relay').click();
  await A.getByTestId('relay-url').fill(RELAY);
  await A.getByTestId('relay-secret').fill('test-secret');
  await A.getByTestId('relay-save').click();
  await A.getByText('已連上家裡的伺服器，開始同步').waitFor();
  await A.getByTestId('invite-open').click();
  const familyCode = (await A.getByTestId('invite-text').textContent()).trim();
  await A.mouse.click(195, 40);
  await A.waitForTimeout(400);
  await A.getByTestId('device-invite-open').click();
  const deviceCode = (await A.getByTestId('device-invite-text').textContent()).trim();
  await A.mouse.click(195, 40);

  // B 爸爸平板：加入成為我的另一台裝置；C 媽媽：一般邀請
  await B.goto('http://localhost:8081/');
  await B.getByTestId('go-join').click();
  await B.getByTestId('join-code').fill(deviceCode);
  await B.getByTestId('join-submit').click();
  await B.getByTestId('tab-home').waitFor({ timeout: 15000 });
  await C.goto('http://localhost:8081/');
  await C.getByTestId('go-join').click();
  await C.getByTestId('join-code').fill(familyCode);
  await C.getByTestId('join-name').fill('媽媽');
  await C.getByTestId('join-submit').click();
  await C.getByTestId('tab-home').waitFor({ timeout: 15000 });

  // 等 B 拿到個人帳金鑰（看得到咖啡）並寫了持有證明
  let got = null;
  for (let i = 0; i < 20; i++) {
    await A.goto('http://localhost:8081/household');
    await A.waitForTimeout(1500);
    got = await personal(B);
    if (got.coffee) break;
  }
  check(got?.coffee, 'B 沒拿到個人帳金鑰');
  const bId = JSON.parse(await B.evaluate(() => localStorage.getItem('profile'))).deviceId.slice(0, 4).toUpperCase();

  // A：我的裝置 → 等平板出現 → 左滑「移除這台裝置」→ ConfirmDialog
  let listed = 0;
  for (let i = 0; i < 20 && !listed; i++) {
    await B.goto('http://localhost:8081/household'); // 觸發 B 同步（送出證明）
    await B.waitForTimeout(1000);
    await A.goto('http://localhost:8081/devices');
    await A.getByTestId('devices-section').waitFor();
    await A.waitForTimeout(1000);
    listed = await A.getByTestId(`device-${bId}-card`).count();
  }
  console.log('A devices:', (await A.getByTestId('devices-section').textContent()).replace(/\s+/g, ' '));
  await A.waitForTimeout(500);
  await A.screenshot({ path: `${SHOTS}/pkr1-devices.png` });
  await swipe(A, `device-${bId}`);
  await A.getByTestId(`device-${bId}-action-0`).click();
  // 這支只測個人帳金鑰輪換（#45）：取消「同時更換全家的同步金鑰」；一併換家庭金鑰見 household-key-rotate.web.js
  await A.getByTestId('rotate-household').click();
  await A.getByText('移除並更換金鑰').click();
  await A.getByText(/已移除「.*」，並更換個人帳金鑰/).waitFor();
  const aSecret = await secretOf(A);
  console.log('A personal version:', aSecret.personalVersion);
  check(aSecret.personalVersion === 2, 'A 沒有換到 v2');
  check((await A.getByTestId(`device-${bId}-card`).count()) === 0, '平板還在清單');

  // A 記新的個人帳（v2）
  await addPersonal(A, '400', '新書');
  await A.goto('http://localhost:8081/household');
  await A.waitForTimeout(2000);

  // B：顯示已被移除、看得到舊帳、看不到新帳
  let revoked = 0;
  for (let i = 0; i < 20 && !revoked; i++) {
    await B.goto('http://localhost:8081/household');
    await B.waitForTimeout(1500);
    revoked = await B.getByTestId('device-revoked').count();
  }
  check(revoked, 'B 沒顯示已被移除');
  await B.screenshot({ path: `${SHOTS}/pkr2-revoked.png` });
  const b = await personal(B);
  const a = await personal(A);
  await C.goto('http://localhost:8081/household');
  await C.waitForTimeout(1500);
  const c = await personal(C);
  console.log('A (phone):', a, 'B (removed tablet):', b, 'C (mom):', c);
  check(a.coffee && a.book, 'A 看不到自己的個人帳');
  check(b.coffee && !b.book, 'B 應該只看得到舊帳');
  check(!c.coffee && !c.book, 'C 看得到爸爸的個人帳');
  const bSecret = await secretOf(B);
  check(!JSON.stringify(bSecret).includes(aSecret.personalKeys[2]), 'B 拿到新金鑰');

  if (RELAY_DATA) {
    const blob = walk(RELAY_DATA).map((f) => fs.readFileSync(f).toString('latin1')).join('\n');
    const leaks = { v1: blob.includes(aSecret.personalKeys[1]), v2: blob.includes(aSecret.personalKeys[2]), note: blob.includes('新書') };
    console.log('relay plaintext:', leaks);
    check(!leaks.v1 && !leaks.v2 && !leaks.note, '中繼上有明文');
  }
  console.log('errors', errs);
  console.log(fails.length ? `FAIL ${fails.join('；')}` : 'OK');
  await browser.close();
  if (fails.length || errs.length) process.exit(1);
})().catch((e) => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
