// 個人帳金鑰轉交（#26）：爸爸手機 A 出示「加入我的另一台裝置」→ 爸爸平板 B 加入 → B 看得到爸爸的個人帳；媽媽 C 看不到；中繼上沒有明文
// 執行：先 `cd app && npx expo export --platform web`，啟動中繼
//   PORT=8787 DATA_DIR=/tmp/relay-data RELAY_SECRET=test-secret npm run dev -w relay
// 再 `RELAY_DATA=/tmp/relay-data node e2e/personal-key.web.js`（會自己在 8081 提供 app/dist）
const { chromium } = require('playwright');
const { addEntry } = require('./lib/entry');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
const DIST = path.join(__dirname, '../app/dist');
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const RELAY_DATA = process.env.RELAY_DATA;
const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

async function personalExpense(P) {
  await P.goto('http://localhost:8081/ledger');
  await P.getByTestId('ledger-expense').waitFor();
  await P.getByTestId('ledger-scope-personal').click();
  await P.waitForTimeout(300);
  return { expense: (await P.getByTestId('ledger-expense').textContent()).trim(), coffee: await P.getByTestId('entry-咖啡').count() };
}

(async () => {
  await new Promise((r) => server.listen(8081, r));
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const [A, B, C] = await Promise.all([0, 1, 2].map(async () => (await browser.newContext(phone)).newPage()));
  const errs = [];
  for (const [n, p] of [['A', A], ['B', B], ['C', C]]) p.on('pageerror', (e) => errs.push(`${n}: ${String(e).slice(0, 200)}`));

  // A 爸爸手機：建立家庭、記一筆個人帳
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
  await A.getByTestId('home-scan').waitFor();
  await A.goto('http://localhost:8081/ledger');
  await addEntry(A, { amount: 150, note: '咖啡', personal: true });
  await A.getByText(/已記一筆/).waitFor();

  // A 設定中繼、取得兩種邀請碼
  await A.goto('http://localhost:8081/household');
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
  console.log('device invite differs from family invite:', deviceCode !== familyCode);

  // B 爸爸平板：加入成為我的另一台裝置（不用填稱呼）
  await B.goto('http://localhost:8081/');
  await acceptConsent(B);
  await B.getByTestId('go-join').click();
  await B.getByTestId('join-code').fill(deviceCode);
  await B.getByText('加入成為我的另一台裝置').waitFor();
  console.log('B name field hidden:', (await B.getByTestId('join-name').count()) === 0);
  await B.getByTestId('join-submit').click();
  await B.getByTestId('tab-home').waitFor({ timeout: 15000 });

  // C 媽媽：一般邀請
  await C.goto('http://localhost:8081/');
  await acceptConsent(C);
  await C.getByTestId('go-join').click();
  await C.getByTestId('join-code').fill(familyCode);
  await C.getByTestId('join-name').fill('媽媽');
  await C.getByTestId('join-submit').click();
  await C.getByTestId('tab-home').waitFor({ timeout: 15000 });

  // 等 A 收到登記、封裝，B 收到封裝（即時通知；最多 60 秒）
  let got = null;
  for (let i = 0; i < 20; i++) {
    await A.goto('http://localhost:8081/household'); // 觸發 A 同步
    await A.waitForTimeout(1500);
    got = await personalExpense(B);
    if (got.coffee) break;
  }
  console.log('B (dad tablet) personal:', got);
  await C.goto('http://localhost:8081/household');
  await (await hh(C, 'family')).getByTestId('member-媽媽').waitFor();
  const rows = await C.locator('[data-testid^="member-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')).filter((x) => !/-(card|action-\d)$/.test(x)));
  console.log('members seen by C (平板沒有變成新成員):', rows);
  const mom = await personalExpense(C);
  console.log('C (mom) personal:', mom);

  // 中繼上沒有明文：A 的個人帳金鑰與配對碼都不在中繼資料夾
  const profile = await require('./lib/local').profileOf(A); // #56：本機資料加密，用 App 的金鑰解密
  if (RELAY_DATA) {
    const blob = walk(RELAY_DATA).map((f) => fs.readFileSync(f).toString('latin1')).join('\n');
    const token = JSON.parse(Buffer.from(deviceCode.slice(deviceCode.indexOf('homeinv1:') + 9).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString()).pair;
    console.log('relay files:', walk(RELAY_DATA).length, 'personal key on relay:', blob.includes(profile.personalKey), 'pairing token on relay:', blob.includes(token), 'note on relay:', blob.includes('咖啡'));
  }
  console.log('errors', errs);
  await browser.close();
  server.close();
  if (!got?.coffee || mom.coffee || errs.length) process.exit(1);
})().catch((e) => { console.error('FAIL', e.message.slice(0, 800)); server.close(); process.exit(1); });
