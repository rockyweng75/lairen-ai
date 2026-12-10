const { chromium } = require('playwright');
// issue 105 NAS 中繼配對：中繼（8787，RELAY_SECRET=test-secret）與網頁版（8081）啟動後執行 node e2e/nas-pair.web.js <截圖資料夾>
const http = require('http');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
const { encodeRelayPair, RELAY_LATEST_VERSION } = require('../packages/shared/dist');
const SHOTS = process.argv[2] ?? '.';
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };

/** 模擬在家裡網路用 NAS 的 IP 開設定網頁（Host 帶私有 IP） */
const setupPage = (headers = {}) => new Promise((resolve, reject) => {
  const u = new URL(RELAY);
  http.get({ host: u.hostname, port: u.port, path: '/setup', headers: { Host: `192.168.1.10:${u.port}`, ...headers } }, (res) => {
    let body = '';
    res.on('data', (c) => (body += c));
    res.on('end', () => resolve({ status: res.statusCode, body }));
  }).on('error', reject);
});

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e)));

  // 設定網頁：有 QR 與配對碼；經過代理的請求拒絕
  const page = await setupPage();
  if (page.status !== 200 || !page.body.includes('<svg')) fail('設定網頁沒有 QR Code');
  if ((await setupPage({ 'X-Forwarded-For': '8.8.8.8' })).status !== 403) fail('經過代理的設定網頁應拒絕');
  const code = /data-testid="pair-code">([A-Z0-9]{8})</.exec(page.body)?.[1];
  console.log('pair code:', code);
  const shot = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await shot.setContent(page.body);
  await shot.screenshot({ path: `${SHOTS}/nas1-setup.png` });
  await shot.close();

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

  // App：貼上配對內容（等同掃描 QR；QR 上是 NAS 的 IP，測試改成本機位址），外網位址一起帶入
  await A.goto('http://localhost:8081/household');
  await (await hh(A, 'sync')).getByTestId('setup-relay').click();
  await A.getByTestId('relay-scan').waitFor();
  await A.getByTestId('relay-url').fill(encodeRelayPair({ lan: RELAY, wan: 'http://127.0.0.1:8787', code: 'WRONG234' }));
  await A.getByTestId('relay-pair-read').waitFor();
  await A.getByTestId('relay-save').click();
  await A.getByText('配對碼不正確或已過期').waitFor();
  await A.getByTestId('relay-url').fill(encodeRelayPair({ lan: RELAY, wan: 'http://127.0.0.1:8787', code }));
  await A.screenshot({ path: `${SHOTS}/nas2-pair.png` });
  await A.getByTestId('relay-save').click();
  await A.getByText('已連上家裡的伺服器，開始同步').waitFor();
  await A.getByText('即時同步').first().waitFor({ timeout: 10000 });
  await A.getByTestId('relay-sheet').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => fail('連線後面板應關閉'));

  // 狀態：版本、剩餘空間、外出用網址
  await A.getByText(`版本 ${RELAY_LATEST_VERSION}`, { exact: false }).waitFor({ timeout: 10000 });
  const health = await A.getByTestId('relay-health').textContent();
  console.log('health:', health);
  if (!/剩餘空間 [\d.]+ [KMGT]?B/.test(health)) fail('沒有剩餘空間');
  if (await A.getByTestId('relay-outdated').count()) fail('最新版本不應提示更新');
  const alt = await A.getByTestId('relay-alt').textContent();
  if (!alt.includes('127.0.0.1:8787')) fail(`外出用網址沒有帶入：${alt}`);
  await A.screenshot({ path: `${SHOTS}/nas3-status.png` });

  // 修改外出用網址：外網一定要 https
  await A.getByTestId('relay-alt-edit').click();
  await A.getByTestId('relay-alt-input').fill('http://nas.example.com');
  await A.getByTestId('relay-alt-save').click();
  await A.getByText(/外出用網址：http:\/\/ 只能用在家裡的網路/).waitFor();
  await A.getByTestId('relay-alt-input').fill('');
  await A.getByTestId('relay-alt-save').click();
  await A.getByText('已移除外出用網址').waitFor();

  // 配對碼用過就失效
  const again = await fetch(`${RELAY}/h/house-reuse-0001/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Relay-Pair': code }, body: JSON.stringify({ token: 'token-token-token-x' }) });
  if (again.status !== 403) fail(`配對碼應只能用一次：${again.status}`);

  console.log('page errors:', errs.length);
  if (errs.length) fail(errs.join('\n'));
  await browser.close();
  console.log(process.exitCode ? 'nas-pair e2e FAILED' : 'nas-pair e2e OK');
})();
