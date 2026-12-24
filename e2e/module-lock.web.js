// 模組上鎖 e2e（#94，網頁版用 App 內 PIN 驗證）：
// 設定 PIN → 鎖家計簿 → 模組選單摘要顯示「已上鎖」、倉管首頁只寫「家計簿有 N 筆待處理」→ 進家計簿要求驗證（PIN 錯誤提示）
// → 解鎖後可用 → 短暫切到背景仍可用 → 背景超過 5 分鐘重新上鎖；家庭訊息獨立上鎖；設定與 PIN 只在裝置（不進變更紀錄、加密區只有雜湊）。
// 執行：
//   cd app && EXPO_OFFLINE=1 npx expo export --platform web
//   node e2e/module-lock.web.js
// 截圖（失敗時）寫到 E2E_SHOTS（預設系統暫存資料夾）；不要提交進 repo
const { chromium } = require('playwright');
const { addEntry } = require('./lib/entry');
const { acceptConsent } = require('./lib/consent');
const { readLocal } = require('./lib/local');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { distFile } = require('./static');

const DIST = process.env.E2E_DIST ?? path.join(__dirname, '../app/dist');
const SHOTS = process.env.E2E_SHOTS ?? os.tmpdir();
const PIN = '2580';
const NOTE = '秘密晚餐';
const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const f = distFile(DIST, req.url);
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
const checks = [];
const check = (ok, label) => { checks.push({ ok: !!ok, label }); console.log(`${ok ? '✓' : '✗'} ${label}`); };

(async () => {
  await new Promise((r) => server.listen(8081, r));
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  // 時間可快轉（模擬背景超過逾時）；切到背景／前景用 visibilitychange（react-native-web 的 AppState）
  await ctx.addInitScript(() => {
    const real = Date.now.bind(Date);
    window.__offset = 0;
    Date.now = () => real() + window.__offset;
    let hidden = false;
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible'), configurable: true });
    Object.defineProperty(document, 'hidden', { get: () => hidden, configurable: true });
    window.__setHidden = (h) => { hidden = h; document.dispatchEvent(new Event('visibilitychange')); };
  });
  const A = await ctx.newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const background = async (ms) => {
    await A.evaluate(() => window.__setHidden(true));
    await A.evaluate((d) => { window.__offset += d; }, ms);
    await A.evaluate(() => window.__setHidden(false));
    await A.waitForTimeout(300);
  };
  const coveredByLock = () => A.evaluate(() => !!document.elementFromPoint(195, 420)?.closest('[data-testid="module-locked"]'));

  try {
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
    await A.waitForTimeout(800);

    // 先記一筆共用帳（之後不該在任何地方外露）
    await A.goto('http://localhost:8081/ledger');
    await addEntry(A, { amount: 320, note: NOTE });
    await A.getByText(NOTE).first().waitFor();

    // ── 設定 → 安全性 → 模組上鎖 ──
    await A.goto('http://localhost:8081/security');
    await A.getByTestId('security-module-lock').waitFor();
    check(await A.getByTestId('module-lock-method').isVisible(), '網頁版沒有生物辨識：提示先設定 App 內 PIN');
    await A.getByTestId('module-lock-ledger').click({ force: true }).catch(() => 0);
    await A.waitForTimeout(300);
    check(!(await A.getByText('已將「家計簿」上鎖').count()) && !(await A.getByTestId('module-lock-ledger').locator('input').isChecked().catch(() => false)), '還沒有 PIN 時不能開模組上鎖');
    await A.getByTestId('pin-open').click();
    await A.getByTestId('pin-new').fill(PIN);
    await A.getByTestId('pin-confirm').fill('2581');
    await A.getByTestId('pin-save').click();
    check(await A.getByText('兩次輸入的 PIN 不一樣').isVisible(), 'PIN 兩次不一樣有提示');
    await A.getByTestId('pin-confirm').fill(PIN);
    await A.getByTestId('pin-save').click();
    await A.getByText('已設定 App 內 PIN').waitFor();
    await A.getByTestId('module-lock-ledger').click();
    await A.getByText('已將「家計簿」上鎖，進入時需要驗證').waitFor();
    check(true, '鎖家計簿');

    // ── 倉管首頁（今天）與模組選單 ──
    await A.goto('http://localhost:8081/home');
    await A.getByTestId('module-switch').click();
    await A.getByTestId('module-summary-ledger').waitFor();
    const sum = (await A.getByTestId('module-summary-ledger').textContent()).trim();
    check(sum === '已上鎖', `模組選單家計簿摘要顯示「已上鎖」（${sum}）`);
    check(!(await A.getByTestId('module-summary-inventory').textContent()).includes('已上鎖'), '沒上鎖的倉管照常顯示摘要');
    check(!(await A.locator('body').innerText()).includes(NOTE), '首頁與選單沒有帳目內容');
    check((await A.getByTestId('home-quick-entry').count()) === 0, '家計簿上鎖時首頁不顯示「記帳」（會帶出最近帳目）');

    // ── 進家計簿要求驗證 ──
    await A.getByTestId('module-open-ledger').click();
    await A.getByTestId('module-locked').waitFor();
    check((await A.getByTestId('module-locked-title').textContent()).includes('家計簿已上鎖'), '進家計簿顯示「家計簿已上鎖」');
    // #63：今天頁在底部分頁裡保持掛載，模組選單有關閉動畫，等它收起再看
    await A.getByTestId('module-sheet').waitFor({ state: 'hidden' }).catch(() => {});
    check(await coveredByLock(), '帳目畫面被解鎖面板蓋住');
    await A.screenshot({ path: path.join(SHOTS, 'm94-locked.png') });
    await A.getByTestId('module-pin').fill('1111');
    await A.getByTestId('module-pin-submit').click();
    await A.getByTestId('module-locked-error').waitFor();
    const err = await A.getByTestId('module-locked-error').textContent();
    check(err.includes('PIN 不正確，還可以再試 4 次'), `PIN 錯誤有提示（${err}）`);
    await A.getByTestId('module-pin').fill(PIN);
    await A.getByTestId('module-pin-submit').click();
    await A.getByTestId('module-locked').waitFor({ state: 'detached' });
    check(await A.getByText(NOTE).first().isVisible(), '解鎖後可以看到帳目');
    await addEntry(A, { amount: 50, note: '解鎖後記的' });
    check(await A.getByText('解鎖後記的').first().isVisible(), '解鎖後可以記帳');

    // ── 逾時：短暫背景沿用；超過 5 分鐘重新上鎖 ──
    await background(60_000);
    check((await A.getByTestId('module-locked').count()) === 0, '背景 1 分鐘回來仍是解鎖狀態');
    await background(6 * 60_000);
    await A.getByTestId('module-locked').waitFor({ timeout: 3000 }).catch(() => {});
    check(await A.getByTestId('module-locked').isVisible(), '背景超過 5 分鐘回來重新上鎖');
    check(await coveredByLock(), '重新上鎖後帳目被蓋住');

    // ── 只存在裝置：變更紀錄沒有設定與 PIN；加密區只有雜湊 ──
    const local = await readLocal(A);
    const data = JSON.stringify(local.data);
    check(!/moduleLock|lock\.pin/.test(data), '模組上鎖設定與 PIN 不在本機資料／變更紀錄');
    const pinRec = local.secrets['lock.pin'];
    check(pinRec && !pinRec.includes(PIN) && /"hash":"[0-9a-f]{64}"/.test(pinRec), 'PIN 在加密區只存雜湊＋鹽');

    // ── 關閉上鎖需要驗證 ──
    await A.goto('http://localhost:8081/security');
    await A.getByTestId('module-lock-ledger').click();
    await A.getByTestId('verify-sheet').waitFor();
    await A.getByTestId('verify-pin').fill(PIN);
    await A.getByTestId('verify-pin-submit').click();
    await A.getByText('已取消「家計簿」上鎖').waitFor();
    check(true, '關閉家計簿上鎖前要輸入 PIN');

    // ── #112：親友圈歸在倉管：倉管上鎖時進親友圈也要驗證 ──
    await A.getByTestId('module-lock-inventory').click();
    await A.getByText('已將「居家倉管」上鎖').waitFor();
    await A.goto('http://localhost:8081/circles');
    await A.getByTestId('module-locked').waitFor({ timeout: 10000 });
    check((await A.getByTestId('module-locked-title').textContent()).includes('居家倉管已上鎖'), '倉管上鎖時進親友圈顯示「居家倉管已上鎖」');
    await A.getByTestId('module-pin').fill(PIN);
    await A.getByTestId('module-pin-submit').click();
    await A.getByTestId('module-locked').waitFor({ state: 'detached' });
    await A.getByTestId('circles-list').waitFor();
    check(true, '輸入 PIN 後看得到親友圈');

    // ── issue 104-A：家庭訊息獨立上鎖（不屬於模組） ──
    await A.goto('http://localhost:8081/security');
    await A.getByTestId('module-lock-messages').click();
    await A.getByText('已將「家庭訊息」上鎖').waitFor();
    await A.goto('http://localhost:8081/messages');
    await A.getByTestId('module-locked').waitFor({ timeout: 10000 });
    check((await A.getByTestId('module-locked-title').textContent()).includes('家庭訊息已上鎖'), '家庭訊息上鎖時進訊息顯示「家庭訊息已上鎖」');
    check(await coveredByLock(), '還沒解鎖時對話清單被解鎖面板蓋住');
    await A.getByTestId('module-pin').fill(PIN);
    await A.getByTestId('module-pin-submit').click();
    await A.getByTestId('module-locked').waitFor({ state: 'detached' });
    await A.getByTestId('msg-thread-全家').waitFor();
    check(true, '輸入 PIN 後看得到家庭訊息');
  } catch (e) {
    await A.screenshot({ path: path.join(SHOTS, 'm94-fail.png') }).catch(() => 0);
    throw e;
  } finally {
    console.log('page errors:', errs.length, errs.slice(0, 3));
    await b.close();
    server.close();
  }
  const failed = checks.filter((c) => !c.ok);
  if (failed.length || errs.length) { console.error('FAIL', failed.map((c) => c.label).join('；'), errs.join('；')); process.exit(1); }
  console.log('module-lock OK');
})().catch((e) => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
