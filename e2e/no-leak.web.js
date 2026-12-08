// 不外洩測試（#58；#56 加上 localStorage 檢查）：模擬一輪完整使用後，掃描變更紀錄、中繼資料夾、錯誤訊息，
// 確認沒有家庭金鑰、同步權杖、裝置私鑰、個人帳金鑰、配對碼、使用者自備金鑰的明文。
// 流程：A 建立家庭 → 記家用帳與個人帳 → 設定自備金鑰（線上模型）→ 設定中繼 → B 用邀請碼加入 → 互相同步
// #86：最後 A 產生回報問題內容，掃描預覽全文與加密區的 diag.log（機密、名稱、金額）
// 執行：先 `cd app && EXPO_OFFLINE=1 npx expo export --platform web`，啟動中繼
//   PORT=8787 DATA_DIR=/tmp/relay-noleak RELAY_SECRET=test-secret npm run dev -w relay
// 再 `RELAY_DATA=/tmp/relay-noleak node e2e/no-leak.web.js`（會自己在 8081 提供 app/dist）
// 截圖（失敗時）寫到 E2E_SHOTS 指定的資料夾，預設系統暫存資料夾；不要提交進 repo
const { chromium } = require('playwright');
const { addEntry } = require('./lib/entry');
const { readLocal } = require('./lib/local');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { hh } = require('./lib/household');
const { acceptConsent } = require('./lib/consent');
const DIST = path.join(__dirname, '../app/dist');
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const RELAY_DATA = process.env.RELAY_DATA;
const SHOTS = process.env.E2E_SHOTS ?? os.tmpdir();
/** #56 之後機密不再以明文放在 localStorage：設 STRICT_STORAGE=1 時一併檢查 localStorage */
const STRICT_STORAGE = process.env.STRICT_STORAGE === '1';
const BYOK = 'sk-ant-e2e-NOLEAK-0123456789abcdef';
const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
const decodeInvite = (code) => JSON.parse(Buffer.from(code.slice(code.indexOf('homeinv1:') + 9).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
const dump = (page) => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));
const tryJson = (s) => { try { return JSON.parse(s); } catch { return null; } };

/** 從邀請碼與（#56 之前的）明文 localStorage 收集要找的機密 */
function collectSecrets(name, ls, invite) {
  const out = [];
  const add = (label, v) => { if (typeof v === 'string' && v.length >= 16) out.push({ label: `${name}.${label}`, value: v }); };
  add('家庭金鑰（邀請碼）', invite.key);
  for (const [v, k] of Object.entries(invite.keys ?? {})) add(`家庭金鑰 v${v}`, k);
  if (invite.sync?.token) add('同步權杖', invite.sync.token);
  add('配對碼', invite.pair);
  const profile = tryJson(ls.profile ?? 'null');
  if (profile?.keys?.privateKey) add('裝置私鑰', profile.keys.privateKey);
  if (profile?.personalKey) add('個人帳金鑰', profile.personalKey);
  for (const [k, raw] of Object.entries(ls)) {
    if (!k.startsWith('household.')) continue;
    const s = tryJson(raw);
    if (!s) continue;
    add('家庭金鑰', s.key);
    for (const x of Object.values(s.keys ?? {})) add('家庭金鑰（環）', x);
    for (const x of Object.values(s.personalKeys ?? {})) add('個人帳金鑰（環）', x);
    add('個人帳金鑰（轉交）', s.personalKey);
    if (s.sync?.token) add('同步權杖', s.sync.token);
  }
  return out;
}

function scan(where, text, secrets) {
  return secrets.filter((s) => text.includes(s.value)).map((s) => `${where} 含有 ${s.label}`);
}

/** localStorage 裡任何「看得懂的 JSON」都不可以有金鑰類欄位 */
const SECRET_FIELDS = /"(privateKey|personalKey|personalKeys|apiKey|token|accessToken|refreshToken|clientSecret|pairing|pendingRotation)"\s*:\s*"[^"]{8,}/;

(async () => {
  await new Promise((r) => server.listen(8081, r));
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const [A, B] = await Promise.all([0, 1].map(async () => (await browser.newContext(phone)).newPage()));
  globalThis.__pages = { A, B };
  const logs = [];
  for (const [n, p] of [['A', A], ['B', B]]) {
    p.on('pageerror', (e) => logs.push(`${n} pageerror: ${String(e)}`));
    p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`${n} console.${m.type()}: ${m.text()}`); });
  }

  // A：建立家庭、記家用帳與個人帳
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
  for (const [amount, note, personal] of [['320', '全聯', false], ['150', '咖啡', true]]) {
    await A.goto('http://localhost:8081/ledger');
    await addEntry(A, { amount, note, personal: !!personal });
    await A.getByText(/已記一筆/).first().waitFor();
  }

  // A：設定自備金鑰（線上模型）
  await A.goto('http://localhost:8081/assistant');
  await A.getByTestId('ai-engine').click();
  await A.getByTestId('online-key').fill(BYOK);
  await A.getByTestId('online-save').click();
  await A.getByText('已儲存').waitFor();
  await A.mouse.click(195, 40);

  // A：設定中繼、取得邀請碼與「我的另一台裝置」配對碼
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

  // B：用一般邀請碼加入，A 再記一筆讓兩邊互相同步
  await B.goto('http://localhost:8081/');
  await acceptConsent(B);
  await B.getByTestId('go-join').click();
  await B.getByTestId('join-code').fill(familyCode);
  await B.getByTestId('join-name').fill('媽媽');
  await B.getByTestId('join-submit').click();
  await B.getByTestId('tab-home').waitFor({ timeout: 15000 });
  await A.goto('http://localhost:8081/household');
  await (await hh(A, 'family')).getByTestId('member-媽媽').waitFor({ timeout: 15000 });
  await B.goto('http://localhost:8081/ledger');
  await B.getByTestId('entry-全聯').waitFor({ timeout: 15000 });
  await B.waitForTimeout(1500);

  // 收集機密
  const lsA = await dump(A);
  const lsB = await dump(B);
  const secrets = [
    { label: '使用者自備金鑰', value: BYOK },
    ...collectSecrets('A', lsA, { ...decodeInvite(familyCode), pair: decodeInvite(deviceCode).pair }),
    ...collectSecrets('B', lsB, decodeInvite(familyCode)),
  ];
  const labels = new Set(secrets.map((s) => s.label.replace(/^[AB]\./, '')));
  console.log('要找的機密：', [...labels].join('、'));

  const problems = [];
  // 1. 變更紀錄（網頁版存在 localStorage 的 ops.<家庭>；#56 之後是密文，看得懂的部分照樣檢查）
  for (const [n, ls] of [['A', lsA], ['B', lsB]]) {
    for (const [k, v] of Object.entries(ls)) if (k.startsWith('ops.')) problems.push(...scan(`${n} 變更紀錄 ${k}`, v, secrets));
  }
  // 2. 中繼資料夾
  if (RELAY_DATA) {
    const files = walk(RELAY_DATA);
    if (!files.length) problems.push('中繼資料夾是空的（RELAY_DATA 指錯？）');
    for (const f of files) {
      const text = fs.readFileSync(f).toString('latin1');
      problems.push(...scan(`中繼 ${path.relative(RELAY_DATA, f)}`, text, secrets));
      if (text.includes('咖啡') || text.includes('全聯')) problems.push(`中繼 ${path.relative(RELAY_DATA, f)} 含有帳目明文`);
    }
    console.log('中繼檔案數：', files.length);
  } else console.log('（未設定 RELAY_DATA，略過中繼資料夾）');
  // 3. 錯誤訊息與主控台
  problems.push(...scan('錯誤訊息／主控台', logs.join('\n'), secrets));
  // 4. localStorage（#56）
  if (STRICT_STORAGE) {
    for (const [n, ls] of [['A', lsA], ['B', lsB]]) {
      for (const [k, v] of Object.entries(ls)) {
        problems.push(...scan(`${n} localStorage ${k}`, v, secrets));
        if (SECRET_FIELDS.test(v)) problems.push(`${n} localStorage ${k} 有明文金鑰欄位`);
      }
    }
  } else {
    const plain = [];
    for (const [n, ls] of [['A', lsA], ['B', lsB]]) for (const [k, v] of Object.entries(ls)) if (SECRET_FIELDS.test(v)) plain.push(`${n}:${k}`);
    console.log('（未檢查 localStorage；目前含明文金鑰欄位的鍵：', plain.join(', ') || '無', '）');
  }

  // 5. 回報問題（#86）：A 觸發含機密與名稱的錯誤後產生回報，預覽全文與加密區的 diag.log 都不可有機密、名稱、金額
  //    （用視窗錯誤事件，不經 console，避免和上面的主控台檢查混在一起）
  const NAMES = ['甜蜜的家', '爸爸', '媽媽', '全聯', '咖啡', 'NT$ 320', '150 元'];
  await A.goto('http://localhost:8081/household');
  await (await hh(A, 'other')).getByTestId('feedback-open').waitFor();
  await A.evaluate((vals) => {
    window.dispatchEvent(new ErrorEvent('error', { error: new Error(`讀不到 全聯 與 咖啡（爸爸、媽媽、甜蜜的家）NT$ 320 150 元 ${vals.join(' ')}`), message: 'x' }));
  }, secrets.map((x) => x.value));
  await (await hh(A, 'other')).getByTestId('feedback-open').click();
  await A.getByTestId('feedback-description').fill('爸爸 記了 全聯 NT$ 320 後同步失敗');
  await A.getByTestId('feedback-preview').click();
  await A.getByTestId('feedback-section-log-error').waitFor();
  await A.getByTestId('feedback-full-toggle').click();
  const report = await A.getByTestId('feedback-full-text').textContent();
  problems.push(...scan('回報內容', report, secrets));
  for (const n of NAMES) if (report.includes(n)) problems.push(`回報內容含有「${n}」`);
  if (!report.includes('成員#')) problems.push('回報內容沒有換成代號（成員#）');
  await A.waitForTimeout(2500);
  const local = await readLocal(A);
  const diagPlain = local.secrets['diag.log'] ?? '';
  if (!diagPlain) problems.push('讀不到加密區的 diag.log');
  problems.push(...scan('diag.log', diagPlain, secrets));
  for (const n of NAMES) if (diagPlain.includes(n)) problems.push(`diag.log 含有「${n}」`);
  console.log('回報內容長度：', report.length, '字');

  console.log(problems.length ? `發現 ${problems.length} 個問題：\n- ${problems.join('\n- ')}` : '沒有發現機密明文');
  const pageErrors = logs.filter((l) => l.includes('pageerror'));
  if (pageErrors.length) console.log('page errors:', pageErrors);
  await browser.close();
  server.close();
  if (problems.length || pageErrors.length) process.exit(1);
})().catch(async (e) => {
  try { for (const [n, p] of Object.entries(globalThis.__pages || {})) await p.screenshot({ path: path.join(SHOTS, `noleak-fail-${n}.png`) }); } catch {}
  console.error('FAIL', e.message.slice(0, 800));
  server.close();
  process.exit(1);
});
