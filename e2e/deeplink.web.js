// 連結指令 e2e（#110，網頁版以 /ask?link=… 模擬 lairen:// 連結）：
// ask／record 帶入並產生確認卡（標示來自其他 App）、確認後才寫入；add-shopping 加入採購卡；search 帶入搜尋；
// open、life 開對的畫面；惡意參數與不認得的指令被拒；上鎖模組先要求解鎖；設定 → 進階 → 連結指令說明頁。
// 執行：
//   cd app && EXPO_OFFLINE=1 npx expo export --platform web
//   node e2e/deeplink.web.js
// 截圖（失敗時）寫到 E2E_SHOTS（預設系統暫存資料夾）；不要提交進 repo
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
  const link = async (url) => {
    await A.goto(`${URL}/home`);
    await A.getByTestId('tab-lairen').waitFor();
    await A.goto(`${URL}/ask?link=${encodeURIComponent(url)}`);
  };
  const closePanel = async () => {
    await A.keyboard.press('Escape');
    await panel().waitFor({ state: 'detached' }).catch(() => 0);
    await A.waitForTimeout(300);
  };

  try {
    await A.goto(`${URL}/`);
    await acceptConsent(A);
    await A.getByTestId('go-create').click();
    await A.getByTestId('household-name').fill('甜蜜的家');
    await A.getByTestId('display-name').fill('媽媽');
    await A.getByTestId('name-next').click();
    await A.getByTestId('module-life').click();
    await A.getByTestId('create-submit').click();
    await A.getByTestId('access-next').click();
    await A.getByTestId('spaces-next').click();
    await A.getByTestId('items-next').click();
    await A.getByText('填寫常用物品的數量').click();
    for (let i = 0; i < 4; i++) await A.getByTestId('qty-衛生紙-plus').click();
    await A.getByTestId('qty-save').click();
    await A.getByTestId('home-scan').waitFor();

    // record：確認卡標示來自其他 App，確認前沒有寫入
    await link('lairen://record?text=午餐 120');
    await panel().waitFor();
    check((await A.getByTestId('lairen-external').textContent()).includes('來自其他 App 的指令'), 'record：面板標示「來自其他 App 的指令」');
    await A.getByTestId('ai-card').waitFor();
    check(await A.getByTestId('ai-external').isVisible(), 'record：確認卡標示來源');
    await closePanel();
    await A.goto(`${URL}/ledger`);
    await A.getByTestId('entry-add').waitFor();
    await A.waitForTimeout(500);
    check(!(await A.locator('body').innerText()).includes('120'), '沒按確認就不寫入');
    await link('lairen://record?text=午餐 120');
    await A.getByTestId('ai-card-confirm').click();
    await A.getByTestId('toast').waitFor();
    check((await A.getByTestId('toast').textContent()).includes('已記一筆 NT$ 120'), '按確認後才記一筆');
    await closePanel();

    // ask：一般意圖判斷
    await link('lairen://ask?text=衛生紙還剩幾包');
    await A.getByTestId('ai-msg-assistant').last().waitFor();
    check((await panel().innerText()).includes('衛生紙還有'), 'ask：帶入文字並回答');
    await closePanel();

    // add-shopping：加入採購確認卡
    await link('lairen://add-shopping?item=衛生紙&qty=2&unit=包');
    await A.getByTestId('ai-card').waitFor();
    check((await A.getByTestId('ai-card').textContent()).includes('加入採購清單「衛生紙」2 包'), 'add-shopping：加入採購確認卡');
    await A.getByTestId('ai-card-confirm').click();
    await A.getByTestId('toast').waitFor();
    await closePanel();
    await A.goto(`${URL}/shopping`);
    await A.waitForTimeout(800);
    await A.screenshot({ path: path.join(SHOTS, 'deeplink-shopping.png') });
    check((await A.locator('body').innerText()).includes('衛生紙'), '確認後加入採購清單');

    // search：帶入搜尋
    await link('lairen://search?q=衛生紙');
    await panel().waitFor();
    await A.getByTestId('lairen-hit-item').first().waitFor();
    check((await A.getByTestId('lairen-input').inputValue()) === '衛生紙', 'search：帶入搜尋文字並顯示結果');
    await closePanel();

    // open、life：開畫面
    await link('lairen://open/plans');
    await A.waitForURL(/\/plans/);
    check(true, 'open/plans 開家庭計劃');
    await link('lairen://life/invoice');
    await A.waitForURL(/\/life\/invoice/);
    check(true, 'life/invoice 開發票對獎');

    // 惡意參數與不認得的指令
    for (const [url, why] of [
      ['lairen://ask?text=hi&apiKey=sk-abcdefghijk', '不接受金鑰或同步設定類參數'],
      ['lairen://record?text=x&relay=http://evil', '不接受金鑰或同步設定類參數'],
      ['lairen://delete?all=1', '不認得的指令'],
      ['lairen://open/security', '不認得的畫面'],
      [`lairen://ask?text=${'字'.repeat(201)}`, '文字超過 200 字'],
    ]) {
      await link(url);
      await panel().waitFor();
      await A.getByText('已拒絕來自其他 App 的指令').waitFor({ timeout: 5000 }).catch(() => 0);
      const txt = await A.getByTestId('lairen-external').textContent();
      check(txt.includes('已拒絕') && txt.includes(why) && (await A.getByTestId('ai-card').count()) === 0, `拒絕：${why}`);
      await closePanel();
    }

    // 上鎖家計簿 → 外部 record 先要求解鎖
    await A.goto(`${URL}/security`);
    await A.getByTestId('pin-open').click();
    await A.getByTestId('pin-new').fill(PIN);
    await A.getByTestId('pin-confirm').fill(PIN);
    await A.getByTestId('pin-save').click();
    await A.getByText('已設定 App 內 PIN').waitFor();
    await A.getByTestId('module-lock-ledger').click();
    await A.getByText('已將「家計簿」上鎖，進入時需要驗證').waitFor();
    await link('lairen://record?text=晚餐 250');
    await A.getByTestId('ai-unlock').waitFor();
    check((await panel().innerText()).includes('家計簿已上鎖') && (await A.getByTestId('ai-card').count()) === 0, '上鎖模組：外部指令先要求解鎖');
    await closePanel();

    // 說明頁
    await A.goto(`${URL}/household`);
    await (await hh(A, 'other')).getByTestId('link-commands-open').click();
    await A.getByTestId('link-rules').waitFor();
    check(await A.getByText('lairen://add-shopping?item=衛生紙&qty=2&unit=串').isVisible(), '設定 → 進階 → 連結指令列出範例');
    await A.getByTestId('link-copy-問來人').click().catch(() => 0);
  } catch (e) {
    await A.screenshot({ path: path.join(SHOTS, 'deeplink-fail.png') }).catch(() => 0);
    throw e;
  } finally {
    console.log('page errors:', errs.length, errs.slice(0, 3));
    await b.close();
    server.close();
  }
  const failed = checks.filter((c) => !c.ok);
  if (failed.length || errs.length) { console.error('FAIL', failed.map((c) => c.label).join('；'), errs.join('；')); process.exit(1); }
  console.log('deeplink OK');
})().catch((e) => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
