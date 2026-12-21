// 移除裝置時一併換家庭金鑰與同步權杖（#52）：爸爸手機 A、爸爸平板 B、媽媽 C 經中繼
// A 在「我的裝置」移除 B，勾選「同時更換全家的同步金鑰（建議）」→
//   B 顯示「這台裝置已被移除」、停止同步；B 寫的新物品送不出去，用 B 的權杖直接寫中繼被拒（403；只接受簽章時 401）；B 看不到之後新增的共用物品
//   A、C 自動換到新金鑰並正常同步（雙向）；中繼資料夾沒有任何版本的金鑰、權杖或物品名稱明文
// 用法：中繼（PORT=8787 DATA_DIR=<資料夾> RELAY_SECRET=test-secret npm run dev -w relay）與網頁版（8081，建議 expo export 的 dist）啟動後執行
//   RELAY_DATA=<中繼資料夾> node e2e/household-key-rotate.web.js <截圖資料夾>
const { chromium } = require('playwright');
const { joinApproved } = require('./lib/approve');
const fs = require('fs');
const path = require('path');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const APP = process.env.APP ?? 'http://localhost:8081';
const RELAY_DATA = process.env.RELAY_DATA;
const SHOTS = process.argv[2] ?? '.';
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

async function swipe(P, testID) {
  const card = P.getByTestId(`${testID}-card`);
  await card.scrollIntoViewIfNeeded();
  const box = await card.boundingBox();
  await P.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
  await P.mouse.down();
  for (let i = 1; i <= 12; i++) await P.mouse.move(box.x + box.width * 0.7 - i * 15, box.y + box.height / 2);
  await P.mouse.up();
  await P.waitForTimeout(400);
}
async function addItem(P, name) {
  await P.goto(`${APP}/items`);
  await P.getByTestId('items-add').click();
  await P.getByTestId('item-name').fill(name);
  await P.getByTestId('item-save').click();
  await P.getByText(new RegExp(`已新增「${name}」`)).waitFor();
}
/** 反覆開物品頁（觸發同步）直到看到／確定看不到 */
async function sees(P, name, tries = 12) {
  for (let i = 0; i < tries; i++) {
    await P.goto(`${APP}/items`);
    await P.waitForTimeout(1500);
    if (await P.getByTestId(`item-${name}`).count()) return true;
  }
  return false;
}
// #56 之後本機資料加密：用 App 的金鑰在頁面裡解密
const { secretOf, profileOf } = require('./lib/local');

(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const [A, B, C] = await Promise.all([0, 1, 2].map(async () => (await browser.newContext(phone)).newPage()));
  const errs = [];
  for (const [n, p] of [['A', A], ['B', B], ['C', C]]) p.on('pageerror', (e) => errs.push(`${n}: ${String(e).slice(0, 200)}`));
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };

  // A 爸爸手機：建立家庭、新增物品、設定中繼
  await A.goto(`${APP}/`);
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
  await addItem(A, '換金鑰前的物品');
  await A.goto(`${APP}/household`);
  await (await hh(A, 'sync')).getByTestId('setup-relay').click();
  await A.getByTestId('relay-url').fill(RELAY);
  await A.getByTestId('relay-secret').fill('test-secret');
  await A.getByTestId('relay-save').click();
  await A.getByText('已連上家裡的伺服器，開始同步').waitFor();
  await (await hh(A, 'family')).getByTestId('invite-open').click();
  const familyCode = (await A.getByTestId('invite-text').textContent()).trim();
  await A.mouse.click(195, 40);
  await A.waitForTimeout(400);
  await (await hh(A, 'family')).getByTestId('device-invite-open').click();
  const deviceCode = (await A.getByTestId('device-invite-text').textContent()).trim();
  await A.mouse.click(195, 40);

  // B 爸爸平板（我的另一台裝置）、C 媽媽
  await B.goto(`${APP}/`);
  await acceptConsent(B);
  await B.getByTestId('go-join').click();
  await B.getByTestId('join-code').fill(deviceCode);
  await joinApproved(B, A, 'tab-home', 15000);
  await C.goto(`${APP}/`);
  await acceptConsent(C);
  await C.getByTestId('go-join').click();
  await C.getByTestId('join-code').fill(familyCode);
  await C.getByTestId('join-name').fill('媽媽');
  await joinApproved(C, A, 'tab-home', 15000);
  check(await sees(B, '換金鑰前的物品') && await sees(C, '換金鑰前的物品'), 'B、C 加入後看得到既有物品');
  const bToken = (await secretOf(B)).sync.token;
  const bId = (await profileOf(B)).deviceId.slice(0, 4).toUpperCase();

  // A：我的裝置 → 等平板出現（B 送出持有證明）→ 左滑移除 → ConfirmDialog（預設勾選換全家的同步金鑰）
  let listed = 0;
  for (let i = 0; i < 20 && !listed; i++) {
    await B.goto(`${APP}/household`);
    await C.goto(`${APP}/household`);
    await B.waitForTimeout(1000);
    await A.goto(`${APP}/devices`);
    await A.getByTestId('devices-section').waitFor();
    await A.waitForTimeout(1000);
    listed = await A.getByTestId(`device-${bId}-card`).count();
  }
  check(listed, 'A 的我的裝置列出平板');
  await swipe(A, `device-${bId}`);
  await A.getByTestId(`device-${bId}-action-0`).click();
  await A.getByText('同時更換全家的同步金鑰（建議）').waitFor();
  check((await A.getByTestId('rotate-household').getAttribute('aria-checked')) === 'true', '換全家金鑰預設勾選');
  await A.waitForTimeout(500);
  await A.screenshot({ path: `${SHOTS}/hk1-confirm.png` });
  await A.getByText('移除並更換金鑰').click();
  await A.getByText(/已移除「.*」，並更換全家的同步金鑰/).waitFor({ timeout: 20000 });
  await A.getByTestId('devices-notice').waitFor();
  const notice = await A.getByTestId('devices-notice').textContent();
  console.log('A notice:', notice);
  check(/收到新同步金鑰的裝置：媽媽/.test(notice), '列出收到新金鑰的裝置（媽媽）');
  await A.screenshot({ path: `${SHOTS}/hk2-removed.png` });
  const aSecret = await secretOf(A);
  check(aSecret.epoch === 2 && !aSecret.pendingRotation, 'A 換到家庭金鑰 v2');
  check(aSecret.sync.token !== bToken, 'A 換了新的同步權杖');

  // B：顯示已被移除、停止同步
  let revoked = 0;
  for (let i = 0; i < 20 && !revoked; i++) {
    await B.goto(`${APP}/home`);
    await B.waitForTimeout(1500);
    revoked = await B.getByTestId('device-revoked-home').count();
  }
  check(revoked, 'B 顯示「這台裝置已被移除」');
  await B.waitForTimeout(1000);
  check((await B.getByTestId('sync-status').first().getAttribute('aria-label')) === '已停止同步', 'B 停止同步');
  await B.screenshot({ path: `${SHOTS}/hk3-tablet-revoked.png` });

  // A、C 新增物品；B 新增物品
  await addItem(A, '換金鑰後爸爸新增');
  await addItem(C, '換金鑰後媽媽新增');
  await addItem(B, '被移除的平板寫的');
  check(await sees(C, '換金鑰後爸爸新增'), 'C 收到 A 換金鑰後的新物品');
  check(await sees(A, '換金鑰後媽媽新增'), 'A 收到 C 換金鑰後的新物品');
  const cSecret = await secretOf(C);
  check(cSecret.epoch === 2 && cSecret.keys[2] === aSecret.keys[2] && cSecret.sync.token === aSecret.sync.token, 'C 自動收到新金鑰與新權杖');
  check(!(await sees(B, '換金鑰後爸爸新增', 4)), 'B 看不到換金鑰後新增的共用物品');
  check(!(await sees(A, '被移除的平板寫的', 4)) && !(await sees(C, '被移除的平板寫的', 2)), 'B 的新物品送不出去（A、C 看不到）');
  const bSecret = await secretOf(B);
  check(bSecret.epoch === 1 && !JSON.stringify(bSecret).includes(aSecret.keys[2]), 'B 沒拿到新金鑰');
  check(bSecret.sync.token === bToken, 'B 沒拿到新權杖');
  // B 的權杖直接寫中繼：被拒
  const hid = (await profileOf(A)).householdId;
  const res = await fetch(`${RELAY}/h/${hid}/batches`, { method: 'POST', headers: { Authorization: `Bearer ${bToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify([{ device: (await profileOf(B)).deviceId, fromSeq: 999, toSeq: 999, epoch: 1, data: 'x' }]) });
  // issue 253 新家庭只接受簽章：只帶權杖的請求先被 401 擋下；沒開時舊權杖是 403
  check(res.status === 403 || res.status === 401, `B 的舊權杖寫入中繼被拒（${res.status}）`);
  const snap = await fetch(`${RELAY}/h/${hid}/snapshot`, { headers: { Authorization: `Bearer ${bToken}` } });
  check(snap.status === 403 || snap.status === 401, `B 的舊權杖讀不到快照（${snap.status}）`);

  if (RELAY_DATA) {
    const blob = walk(RELAY_DATA).map((f) => fs.readFileSync(f).toString('latin1')).join('\n');
    const secrets = [aSecret.keys[1], aSecret.keys[2], aSecret.sync.token, bToken, ...Object.values(aSecret.personalKeys ?? {})];
    const leaks = secrets.filter((x) => x && blob.includes(x)).length;
    const names = ['換金鑰前的物品', '換金鑰後爸爸新增', '換金鑰後媽媽新增'].filter((n) => blob.includes(n));
    check(!leaks && !names.length, `中繼資料夾沒有金鑰、權杖或物品明文（金鑰 ${leaks}、名稱 ${names.length}）`);
  }
  console.log('errors', errs);
  console.log(fails.length ? `FAIL ${fails.join('；')}` : 'OK');
  await browser.close();
  if (fails.length || errs.length) process.exit(1);
})().catch((e) => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
