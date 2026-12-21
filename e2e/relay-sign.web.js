// #59 同步中繼的裝置簽章：A 建立家庭並連上中繼（自動登記簽章公鑰）→ #253 新家庭自動開「只接受裝置簽章」、
// 請求不帶權杖本身（權杖證明）→ 只有權杖的請求被拒 → B 用邀請碼加入時進入待核准 → A 在安全性頁核准 → B 再按一次加入成功、資料同步
// 用法：中繼（8787，RELAY_SECRET=test-secret）與網頁版（8081，expo export 的 dist）啟動後執行 node e2e/relay-sign.web.js
// 截圖寫到 E2E_SHOTS（預設系統暫存資料夾），不要提交
const { chromium } = require('playwright');
const path = require('path');
const { acceptConsent } = require('./lib/consent');
const SHOTS = process.env.E2E_SHOTS ?? require('os').tmpdir();
const { hh } = require('./lib/household');
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const checks = [];
const check = (ok, label) => { checks.push({ ok: !!ok, label }); console.log(`${ok ? '✓' : '✗'} ${label}`); };

(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const A = await (await browser.newContext(phone)).newPage();
  const B = await (await browser.newContext(phone)).newPage();
  const errs = [];
  for (const p of [A, B]) p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  // #253 記下 A 送到中繼的請求（確認沒有帶權杖本身）
  const toRelay = [];
  A.on('request', (q) => { if (q.url().startsWith(RELAY)) toRelay.push({ method: q.method(), url: q.url(), headers: q.headers(), body: q.postData() ?? '' }); });
  const wsUrls = [];
  A.on('websocket', (w) => wsUrls.push(w.url()));
  try {
    await A.goto('http://localhost:8081/');
    await acceptConsent(A);
    await A.getByTestId('go-create').click();
    await A.getByTestId('household-name').fill('簽章之家');
    await A.getByTestId('display-name').fill('爸爸');
    await A.getByTestId('name-next').click();
    await A.getByTestId('create-submit').click();
    await A.getByTestId('access-next').click();
    await A.getByTestId('spaces-next').click();
    await A.getByTestId('items-skip').click();
    await A.waitForTimeout(500);
    await A.goto('http://localhost:8081/household');
    await (await hh(A, 'sync')).getByTestId('setup-relay').click();
    await A.getByTestId('relay-url').fill(RELAY);
    await A.getByTestId('relay-secret').fill('test-secret');
    await A.getByTestId('relay-save').click();
    await A.getByText('已連上家裡的伺服器，開始同步').waitFor();
    await (await hh(A, 'family')).getByTestId('invite-open').click();
    await A.getByTestId('invite-qr').waitFor();
    const code = (await A.getByTestId('invite-text').textContent()).trim();
    await A.mouse.click(195, 40);
    const inv = JSON.parse(Buffer.from(code.replace('homeinv1:', ''), 'base64url').toString('utf8'));

    // 安全性頁：這台已登記；#253 新家庭已自動開「只接受裝置簽章」
    await A.goto('http://localhost:8081/security');
    await A.getByText('這台裝置：已登記').waitFor({ timeout: 15000 });
    check(true, 'A 連上中繼後自動登記簽章公鑰');
    const tok = inv.sync.token;
    const signed = toRelay.filter((q) => q.url.includes('/h/') && q.method !== 'OPTIONS' && !q.url.endsWith('/register'));
    if (!signed.every((q) => !q.headers.authorization && q.headers['x-lairen-proof'])) console.log(signed.filter((q) => q.headers.authorization || !q.headers['x-lairen-proof']).map((q) => q.method + ' ' + q.url));
    check(signed.length > 0 && signed.every((q) => !q.headers.authorization && q.headers['x-lairen-proof']), 'A 的同步請求不帶 Authorization，改帶權杖證明');
    check(toRelay.every((q) => !q.url.includes(tok) && !q.body.includes(tok) && !Object.values(q.headers).some((v) => v.includes(tok))), '送到中繼的請求都沒有權杖本身（含登記家庭）');

    // 只有權杖（例：被偷的邀請碼）：拒絕
    const r = await fetch(`${RELAY}/h/${inv.householdId}/vector`, { headers: { Authorization: `Bearer ${inv.sync.token}` } });
    check(r.status === 401 && (await r.json()).error === 'signature required', '新家庭自動只接受簽章：只有權杖的請求被拒（signature required）');

    // B 加入：待核准
    await B.goto('http://localhost:8081/');
    await acceptConsent(B);
    await B.getByTestId('go-join').click();
    await B.getByTestId('join-code').fill(code);
    await B.getByTestId('join-name').fill('媽媽');
    await B.getByTestId('join-submit').click();
    await B.getByText('已送出這台的加入要求', { exact: false }).waitFor({ timeout: 15000 });
    check(true, 'B 加入時提示等待家人核准');

    // A 核准
    await A.goto('http://localhost:8081/security');
    const approve = A.locator('[data-testid^="relay-approve-"]');
    await approve.first().waitFor({ timeout: 15000 });
    check((await A.getByText('未知的裝置', { exact: false }).count()) > 0, '待核准的裝置顯示代號');
    await A.screenshot({ path: path.join(SHOTS, 'relay-sign-approve.png'), fullPage: true });
    await approve.first().click();
    await A.getByText('已核准', { exact: false }).waitFor();

    // B 再按一次加入
    await B.getByTestId('join-submit').click();
    await B.getByTestId('tab-home').waitFor({ timeout: 20000 });
    check(true, 'B 核准後加入成功');
    await A.goto('http://localhost:8081/household');
    await (await hh(A, 'family')).getByTestId('member-媽媽').waitFor({ timeout: 15000 });
    check(true, 'A 收到 B 的資料（簽章同步）');
    // 即時通知：簽章設定準備好之後才連線，不帶權杖本身
    for (let i = 0; i < 20 && !wsUrls.length; i++) await A.waitForTimeout(500);
    check(wsUrls.length > 0 && wsUrls.every((u) => !u.includes(inv.sync.token) && !u.includes('token=') && u.includes('proof=')), '即時通知連線不帶權杖本身（帶權杖證明）');
  } catch (e) {
    console.log('FAIL', String(e).slice(0, 400));
    await A.screenshot({ path: path.join(SHOTS, 'relay-sign-fail-A.png'), fullPage: true }).catch(() => 0);
    await B.screenshot({ path: path.join(SHOTS, 'relay-sign-fail-B.png'), fullPage: true }).catch(() => 0);
    checks.push({ ok: false, label: 'exception' });
  }
  console.log('page errors:', errs.length ? errs : 'none');
  await browser.close();
  const bad = checks.filter((c) => !c.ok);
  console.log(bad.length ? `relay-sign FAILED (${bad.length})` : 'relay-sign OK');
  process.exit(bad.length ? 1 : 0);
})();
