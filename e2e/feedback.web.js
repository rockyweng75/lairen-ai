// 回報問題 e2e（#86）：觸發錯誤 → 回報問題 → 預覽（含日誌且已模糊化）→ 刪段落／復原 → 複製；
// 加密區的 diag.log 也要已模糊化。設定 Apps Script 網址的建置（FEEDBACK_DIST）再測：攔截送出 → 我的回報（狀態 JSON）。
// 執行：
//   cd app && EXPO_OFFLINE=1 npx expo export --platform web
//   node e2e/feedback.web.js                      # 預設建置：Apps Script 管道隱藏，只有分享／複製
//   cd app && EXPO_OFFLINE=1 EXPO_PUBLIC_FEEDBACK_URL=https://script.google.com/macros/s/E2E/exec \
//     EXPO_PUBLIC_FEEDBACK_STATUS_URL=https://example.com/feedback-status.json npx expo export --platform web --output-dir /tmp/dist-fb
//   FEEDBACK_DIST=/tmp/dist-fb node e2e/feedback.web.js
// 截圖（失敗時）寫到 E2E_SHOTS（預設系統暫存資料夾）；不要提交進 repo
const { chromium } = require('playwright');
const { addEntry } = require('./lib/entry');
const { readLocal } = require('./lib/local');
const http = require('http');
const fs = require('fs');
const os = require('os');
const { hh } = require('./lib/household');
const path = require('path');
const { acceptConsent } = require('./lib/consent');
const DIST = process.env.FEEDBACK_DIST ?? path.join(__dirname, '../app/dist');
const WITH_SCRIPT = !!process.env.FEEDBACK_DIST;
const SHOTS = process.env.E2E_SHOTS ?? os.tmpdir();
const BYOK = 'sk-ant-e2e-FEEDBACK-0123456789abcdef'; // check-secrets: allow
const TOKEN = 'relaytoken_e2e_0123456789abcdefghijklmnopqrstuvwxyz'; // check-secrets: allow
const SENSITIVE = ['甜蜜的家', '爸爸', '全聯採買', '巷口咖啡', '黑松沙士', BYOK, TOKEN, 'NT$ 320', '150 元', '192.168.1.20', '/households/'];
const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
const leaks = (where, text) => SENSITIVE.filter((s) => text.includes(s)).map((s) => `${where} 含有「${s}」`);

(async () => {
  await new Promise((r) => server.listen(8081, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:8081' });
  const A = await ctx.newPage();
  globalThis.__page = A;
  const pageErrors = [];
  // 測試自己丟的未處理 rejection 會出現在 pageerror（瀏覽器層，不是 App 的紀錄），略過
  A.on('pageerror', (e) => { if (!String(e).includes('線上模型失敗')) pageErrors.push(String(e)); });
  const posted = [];
  if (WITH_SCRIPT) {
    await ctx.route('https://script.google.com/**', async (route) => {
      posted.push(route.request().postData());
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, issue: 321 }) });
    });
    await ctx.route('https://example.com/feedback-status.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ issues: { 321: { state: 'fixed', version: '1.0.1' } } }) }));
  }

  // 建立家庭、加物品、記家用帳與個人帳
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
  await A.getByTestId('tab-items').click();
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-name').fill('黑松沙士');
  await A.getByTestId('item-unit').fill('瓶');
  await A.getByTestId('item-save').click();
  await A.getByTestId('item-黑松沙士').waitFor();
  for (const [amount, note, personal] of [['320', '全聯採買', false], ['150', '巷口咖啡', true]]) {
    await A.goto('http://localhost:8081/ledger');
    await addEntry(A, { amount, note, personal });
    await A.getByText(/已記一筆/).first().waitFor();
  }
  await A.goto('http://localhost:8081/household');
  await (await hh(A, 'other')).getByTestId('feedback-open').waitFor();

  // 觸發錯誤：console.error、視窗錯誤、未處理的 Promise rejection，內容含名稱、金鑰、權杖、金額、網址
  await A.evaluate(({ BYOK, TOKEN }) => {
    console.error(`TypeError: 讀不到 黑松沙士 的庫存，爸爸 在 甜蜜的家 記了 NT$ 320 全聯採買`);
    window.dispatchEvent(new ErrorEvent('error', { error: new Error(`同步失敗 http://192.168.1.20:8787/households/abc/ops?token=${TOKEN}`), message: 'x' }));
    Promise.reject(new Error(`線上模型失敗 Bearer ${BYOK}，150 元 巷口咖啡`));
  }, { BYOK, TOKEN });
  await A.waitForTimeout(300);

  // 回報問題 → 預覽
  await (await hh(A, 'other')).getByTestId('feedback-open').click();
  await A.getByTestId('feedback-description').fill('爸爸 加了 黑松沙士 之後畫面卡住，記帳 NT$ 320');
  await A.getByTestId('feedback-steps').fill('打開 甜蜜的家 的物品頁');
  if (WITH_SCRIPT) await A.getByTestId('feedback-shot').waitFor();
  else if (await A.getByTestId('feedback-shot').count()) throw new Error('沒設定 Apps Script 卻顯示截圖');
  await A.getByTestId('feedback-preview').click();
  await A.getByTestId('feedback-section-log-error').waitFor();
  await A.getByTestId('feedback-section-log-nav').waitFor();
  const errorBody = await A.getByTestId('feedback-body-log-error').textContent();
  console.log('錯誤日誌段落：\n' + errorBody);
  const problems = [...leaks('錯誤日誌段落', errorBody)];
  if (!/物品#\d/.test(errorBody) || !/成員#\d/.test(errorBody)) problems.push('錯誤日誌沒有換成代號');
  if (!errorBody.includes('家用網路')) problems.push('私有網段沒有換成「家用網路」');

  // 刪掉「畫面切換」→ 全文沒有 → 復原
  await A.getByTestId('feedback-full-toggle').click();
  await A.getByTestId('feedback-remove-log-nav').click();
  await A.getByText(/已刪除「日誌：畫面切換/).waitFor();
  let full = await A.getByTestId('feedback-full-text').textContent();
  if (full.includes('畫面切換')) problems.push('刪掉的段落仍在全文裡');
  await A.getByText('復原').first().click();
  await A.getByTestId('feedback-section-log-nav').waitFor();
  full = await A.getByTestId('feedback-full-text').textContent();
  if (!full.includes('畫面切換')) problems.push('復原後段落沒有回來');
  problems.push(...leaks('預覽全文', full));
  console.log('回報全文（節錄）：\n' + full.slice(0, 1200));

  // 複製
  await A.getByTestId('feedback-copy').click();
  await A.getByText('已複製回報內容，可以貼到 Email 或 LINE').waitFor();
  const clip = await A.evaluate(() => navigator.clipboard.readText());
  if (!clip.includes('## 發生什麼事')) problems.push('剪貼簿沒有回報內容');
  problems.push(...leaks('剪貼簿', clip));

  // 加密區的 diag.log：密文，解開後也已模糊化
  await A.waitForTimeout(2500);
  const local = await readLocal(A);
  const raw = local.rawSecrets['diag.log'];
  if (typeof raw !== 'string' || !raw.startsWith('enc1:')) problems.push('diag.log 沒有加密保存');
  const diagPlain = local.secrets['diag.log'] ?? '';
  if (!diagPlain.includes('cat')) problems.push('diag.log 解不開或是空的');
  problems.push(...leaks('diag.log', diagPlain));
  problems.push(...leaks('代號對照表', local.secrets['diag.aliases'] ?? ''));
  for (const [k, v] of Object.entries(local.raw)) if (k.startsWith('diag.')) problems.push(`${k} 出現在 localStorage：${String(v).slice(0, 40)}`);

  if (WITH_SCRIPT) {
    await A.getByTestId('feedback-send').click();
    await A.getByTestId('feedback-mine-321').waitFor();
    await A.getByText('已修好・1.0.1').waitFor();
    const body = posted[0] ?? '';
    const payload = JSON.parse(body);
    if (!/^[0-9a-f]{64}$/.test(payload.client)) problems.push('client 不是雜湊');
    problems.push(...leaks('送給 Apps Script 的內容', body));
    console.log('Apps Script 收到：', payload.title, `${body.length} 字元`);
  } else if (await A.getByTestId('feedback-send').count()) {
    problems.push('沒設定 Apps Script 網址卻顯示「送出給開發者」');
  }

  if (pageErrors.length) problems.push(...pageErrors.map((e) => `pageerror: ${e.slice(0, 200)}`));
  console.log(problems.length ? `發現 ${problems.length} 個問題：\n- ${problems.join('\n- ')}` : `回報問題 e2e 通過（${WITH_SCRIPT ? '含 Apps Script 管道' : '分享／複製'}）`);
  await browser.close();
  server.close();
  if (problems.length) process.exit(1);
})().catch(async (e) => {
  try { await globalThis.__page?.screenshot({ path: path.join(SHOTS, 'feedback-fail.png') }); } catch {}
  console.error('FAIL', e.message.slice(0, 800));
  server.close();
  process.exit(1);
});
