// 管家語氣 e2e（#113，網頁版）：開「來人」面板先出現招呼、連續開啟縮短為「在。」；
// 記一筆的確認卡開頭用管家口吻、Toast 照品牌規範（完成式＋復原）；換稱呼；關閉管家語氣後一般語氣。
// 執行：
//   cd app && EXPO_OFFLINE=1 npx expo export --platform web
//   node e2e/persona.web.js
// 截圖（失敗時）寫到 E2E_SHOTS（預設系統暫存資料夾）；不要提交進 repo
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIST = process.env.E2E_DIST ?? path.join(__dirname, '../app/dist');
const SHOTS = process.env.E2E_SHOTS ?? os.tmpdir();
const PORT = Number(process.env.E2E_PORT ?? 8081);
const URL = `http://localhost:${PORT}`;
const PIN = '2580';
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
  const panel = () => A.getByTestId('lairen-panel');
  const openPanel = async () => { await A.getByTestId('tab-lairen').click(); await panel().waitFor(); await A.getByTestId('lairen-greeting').waitFor(); };
  const closePanel = async () => { await A.keyboard.press('Escape'); await panel().waitFor({ state: 'detached' }).catch(() => 0); await A.waitForTimeout(300); };
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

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
    await A.getByTestId('items-skip').click();
    await A.getByTestId('home-scan').waitFor();
    check((await A.title()).length > 0, `網頁標題（${await A.title()}）`);

    // 招呼
    await openPanel();
    const g1 = (await A.getByTestId('lairen-greeting').textContent()).trim();
    check(g1.length > 0 && g1 !== '在。' && !emoji.test(g1), `開面板先打招呼（${g1}）`);
    await closePanel();
    await openPanel();
    check((await A.getByTestId('lairen-greeting').textContent()).trim() === '在。', '連續開啟縮短為「在。」');

    // 記一筆：確認卡開頭句＋ Toast 規範
    await A.getByTestId('lairen-input').fill('午餐 150');
    await A.getByTestId('lairen-send').click();
    await A.getByTestId('ai-card').waitFor();
    const lead = await A.getByTestId('ai-msg-assistant').last().innerText();
    check(/午餐 NT\$ 150/.test(lead) && /(遵命|小的|過目|看看)/.test(lead), `確認卡開頭用管家口吻（${lead.split('\n')[0]}）`);
    await A.getByTestId('ai-card-confirm').click();
    await A.getByTestId('toast').waitFor();
    const toast = (await A.getByTestId('toast').innerText()).replace(/\s+/g, ' ');
    check(/^已記一筆 NT\$ 150・午餐 ?復原$/.test(toast.trim()), `Toast 照品牌規範（${toast.trim()}）`);
    check(!/遵命|小的/.test(toast), 'Toast 不開玩笑');
    await closePanel();

    // 換稱呼、關閉管家語氣
    await A.goto(`${URL}/assistant`);
    await A.getByTestId('ai-engine').click();
    await A.getByTestId('persona-settings').waitFor();
    await A.getByTestId('persona-address-主子').click();
    await A.waitForTimeout(300);
    await A.keyboard.press('Escape');
    await A.waitForTimeout(400);
    await A.getByTestId('ai-input').fill('講個笑話');
    await A.getByTestId('ai-send').click();
    await A.waitForTimeout(800);
    const unknown = await A.getByTestId('ai-msg-assistant').last().innerText();
    check(unknown.includes('主子') || unknown.includes('小的'), `稱呼換成「主子」（${unknown.split('\n')[0]}）`);
    await A.getByTestId('ai-engine').click();
    await A.getByTestId('persona-on').click();
    await A.waitForTimeout(300);
    await A.keyboard.press('Escape');
    await A.waitForTimeout(400);
    await A.getByTestId('ai-input').fill('午餐 80');
    await A.getByTestId('ai-send').click();
    await A.waitForTimeout(800);
    const plain = await A.getByTestId('ai-msg-assistant').last().innerText();
    check(plain.startsWith('午餐 NT$ 80，請確認。'), `關閉管家語氣後一般語氣（${plain.split('\n')[0]}）`);
    await A.goto(`${URL}/home`);
    await A.getByTestId('tab-lairen').click();
    await A.getByTestId('lairen-greeting').waitFor();
    const g3 = (await A.getByTestId('lairen-greeting').textContent()).trim();
    check(g3 === '請說。' || g3 === '在。', `關閉後招呼也是一般語氣（${g3}）`);
  } catch (e) {
    await A.screenshot({ path: path.join(SHOTS, 'persona-fail.png') }).catch(() => 0);
    throw e;
  } finally {
    console.log('page errors:', errs.length, errs.slice(0, 3));
    await b.close();
    server.close();
  }
  const failed = checks.filter((c) => !c.ok);
  if (failed.length || errs.length) { console.error('FAIL', failed.map((c) => c.label).join('；'), errs.join('；')); process.exit(1); }
  console.log('persona OK');
})().catch((e) => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
