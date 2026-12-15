// 讓手機 AI 使用來人 e2e（#111）：設定頁總開關、逐模組授權（預設倉管、生活資訊、家庭計劃）、可復原、存取紀錄空狀態、
// 網頁版顯示「還沒有接上手機 AI」。執行：cd app && EXPO_OFFLINE=1 npx expo export --platform web；node e2e/phone-ai.web.js
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { hh } = require('./lib/household');

const DIST = process.env.E2E_DIST ?? path.join(__dirname, '../app/dist');
const SHOTS = process.env.E2E_SHOTS ?? os.tmpdir();
const PORT = Number(process.env.E2E_PORT ?? 8081);
const URL = `http://localhost:${PORT}`;
const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
const checks = [];
const check = (ok, label) => { checks.push({ ok: !!ok, label }); console.log(`${ok ? '✓' : '✗'} ${label}`); };

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();
  const A = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const checked = async (id) => A.getByTestId(id).locator('input').isChecked().catch(() => false);
  try {
    await A.goto(`${URL}/`);
    await acceptConsent(A);
    await A.getByTestId('go-create').click();
    await A.getByTestId('household-name').fill('甜蜜的家');
    await A.getByTestId('display-name').fill('媽媽');
    await A.getByTestId('name-next').click();
    await A.getByTestId('create-submit').click();
    await A.getByTestId('access-next').click();
    await A.getByTestId('spaces-next').click();
    await A.getByTestId('items-next').click();
    await A.getByTestId('home-scan').waitFor();

    await A.goto(`${URL}/household`);
    await (await hh(A, 'other')).getByTestId('phone-ai-open').click();
    await A.getByTestId('phone-ai-main').waitFor();
    check(await A.getByTestId('phone-ai-unsupported').isVisible(), '網頁版提示還沒有接上手機 AI');
    check(!(await checked('phone-ai-enabled')), '預設關閉');
    await A.getByTestId('phone-ai-enabled').click();
    await A.getByText('已開放手機 AI 使用來人').waitFor();
    check(await checked('phone-ai-enabled'), '打開總開關，提示列完成式');
    check(await checked('phone-ai-module-inventory') && await checked('phone-ai-module-life') && await checked('phone-ai-module-plans'), '預設授權倉管、生活資訊、家庭計劃');
    check(!(await checked('phone-ai-module-ledger')) && !(await checked('phone-ai-module-contacts')), '家計簿、通訊錄預設不開放');
    await A.getByTestId('phone-ai-module-ledger').click();
    await A.getByText('已開放家計簿（共用帳）').waitFor();
    check(await checked('phone-ai-module-ledger'), '另外開放家計簿');
    await A.getByText('復原').click();
    await A.waitForTimeout(400);
    check(!(await checked('phone-ai-module-ledger')), '復原後家計簿回到不開放');
    check(await A.getByTestId('phone-ai-log-empty').isVisible(), '存取紀錄空狀態');
    await A.screenshot({ path: path.join(SHOTS, 'phone-ai.png'), fullPage: true });
    await A.reload();
    await A.getByTestId('phone-ai-main').waitFor();
    await A.waitForTimeout(500);
    check(await checked('phone-ai-enabled'), '重新整理後設定還在（只存在這台裝置）');
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    await A.screenshot({ path: path.join(SHOTS, 'phone-ai-fail.png') }).catch(() => 0);
    checks.push({ ok: false, label: 'exception' });
  }
  if (errs.length) console.log('pageerror', errs);
  await b.close();
  server.close();
  const bad = checks.filter((c) => !c.ok);
  console.log(`${checks.length - bad.length}/${checks.length} 通過`);
  process.exit(bad.length || errs.length ? 1 : 0);
})();
