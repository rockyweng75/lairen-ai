// 本機機密加密（#56）網頁版端到端：
// 1. A 建立家庭、記個人帳、設定自備金鑰、設定中繼 → localStorage 與 IndexedDB 不含任何機密明文（金鑰、權杖、私鑰、個人帳金鑰、自備金鑰）
// 2. 舊版明文機密（localStorage 的 life.keys）重新整理後搬進加密區並刪除明文
// 3. 自備金鑰預設只存本次工作階段（新分頁看不到）；在「安全性」勾「記住」後新分頁也有
// 4. 加密匯出家庭金鑰 → 新裝置 C 用備份碼＋通關密語還原（錯誤密語被拒）→ 以爸爸加入並看得到個人帳
// 5. C 離開家庭 → 該家庭的機密、快照、變更紀錄都清掉
// 執行：先 `cd app && EXPO_OFFLINE=1 npx expo export --platform web`，啟動中繼
//   PORT=8787 DATA_DIR=/tmp/relay-56 RELAY_SECRET=test-secret npm run dev -w relay
// 再 `node e2e/storage-secrets.web.js`（會自己在 8081 提供 app/dist）；失敗截圖寫到 E2E_SHOTS（預設系統暫存資料夾），不要提交
const { chromium } = require('playwright');
const { addEntry } = require('./lib/entry');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { distFile } = require('./static');
const { hh } = require('./lib/household');
const { readLocal, profileOf, secretOf } = require('./lib/local');
const { acceptConsent } = require('./lib/consent');
const DIST = path.join(__dirname, '../app/dist');
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const SHOTS = process.env.E2E_SHOTS ?? os.tmpdir();
const BYOK = 'sk-ant-e2e-STORAGE-0123456789abcdef';
const PASS = '我家的貓叫小黑 2026';
const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const f = distFile(DIST, req.url);
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
const decodeInvite = (code) => JSON.parse(Buffer.from(code.slice(code.indexOf('homeinv1:') + 9).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
const SECRET_FIELDS = /"(privateKey|personalKey|personalKeys|apiKey|token|accessToken|refreshToken|clientSecret|pairing|pendingRotation)"\s*:\s*"[^"]{8,}/;
const checks = [];
const check = (ok, label) => { checks.push({ ok: !!ok, label }); console.log(`${ok ? '✓' : '✗'} ${label}`); };

/** localStorage／IndexedDB／sessionStorage 的原始內容沒有任何機密明文 */
async function noPlaintext(page, name, secrets) {
  const l = await readLocal(page);
  const where = [...Object.entries(l.raw).map(([k, v]) => [`localStorage ${k}`, v]), ...Object.entries(l.rawSecrets).map(([k, v]) => [`加密區 ${k}`, v])];
  const leaks = [];
  for (const [w, v] of where) {
    if (typeof v !== 'string') continue;
    for (const s of secrets) if (v.includes(s.value)) leaks.push(`${w} 含 ${s.label}`);
    if (SECRET_FIELDS.test(v)) leaks.push(`${w} 有明文金鑰欄位`);
  }
  const plain = Object.entries(l.raw).filter(([, v]) => typeof v === 'string' && !v.startsWith('enc1:')).map(([k]) => k);
  const plainSecrets = Object.entries(l.rawSecrets).filter(([, v]) => typeof v !== 'string' || !v.startsWith('enc1:')).map(([k]) => k);
  check(!leaks.length, `${name}：localStorage 與加密區不含機密明文${leaks.length ? `（${leaks.join('；')}）` : ''}`);
  check(!plainSecrets.length, `${name}：加密區每一筆都是密文${plainSecrets.length ? `（${plainSecrets.join(', ')}）` : ''}`);
  check(!plain.length, `${name}：localStorage 每一筆都是密文（標準等級）${plain.length ? `（明文：${plain.join(', ')}）` : ''}`);
  return l;
}

async function onlineKey(page) {
  await page.goto('http://localhost:8081/assistant');
  await page.getByTestId('ai-engine').click();
  await page.getByTestId('online-settings').waitFor();
  await page.waitForTimeout(300);
  // #57：已存的金鑰只顯示末 4 碼，按「顯示」才看得到（網頁版不需驗證）
  let v;
  if (await page.getByTestId('online-key-saved').count()) {
    await page.getByTestId('online-key-reveal').click();
    v = (await page.getByTestId('online-key-masked').textContent()).trim();
  } else v = await page.getByTestId('online-key').inputValue();
  await page.mouse.click(195, 40);
  return v;
}

(async () => {
  await new Promise((r) => server.listen(8081, r));
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const ctxA = await browser.newContext(phone);
  const ctxC = await browser.newContext(phone);
  const A = await ctxA.newPage();
  const C = await ctxC.newPage();
  globalThis.__pages = { A, C };
  const errs = [];
  for (const [n, p] of [['A', A], ['C', C]]) p.on('pageerror', (e) => errs.push(`${n}: ${String(e).slice(0, 300)}`));

  // A：建立家庭、記個人帳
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

  // A：自備金鑰
  await A.goto('http://localhost:8081/assistant');
  await A.getByTestId('ai-engine').click();
  await A.getByTestId('online-key').fill(BYOK);
  await A.getByTestId('online-save').click();
  await A.getByText('已儲存').waitFor();
  await A.mouse.click(195, 40);

  // A：中繼與邀請碼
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
  await A.waitForTimeout(800);

  // 1. 不含機密明文
  const inv = decodeInvite(familyCode);
  const prof = await profileOf(A);
  const sec = await secretOf(A);
  check(prof.keys?.privateKey && prof.personalKey, 'A：裝置私鑰與個人帳金鑰在加密區（解密後讀得到）');
  check(sec?.sync?.token === inv.sync.token && sec.key === inv.key, 'A：家庭金鑰與同步權杖在加密區');
  const secrets = [
    { label: '自備金鑰', value: BYOK },
    { label: '家庭金鑰', value: inv.key },
    { label: '同步權杖', value: inv.sync.token },
    { label: '配對碼', value: decodeInvite(deviceCode).pair },
    { label: '裝置私鑰', value: prof.keys.privateKey },
    { label: '個人帳金鑰', value: prof.personalKey },
  ];
  const before = await noPlaintext(A, 'A', secrets);
  check(Object.keys(before.raw).some((k) => k.startsWith('ops.')) && Object.keys(before.raw).some((k) => k === 'profile'), 'A：變更紀錄與 profile 仍在 localStorage（密文）');

  // 2. 舊版明文機密 → 重新整理後搬進加密區
  await A.evaluate(() => localStorage.setItem('life.keys', JSON.stringify({ tdx: { clientId: 'legacy-id', clientSecret: 'legacy-secret-0123456789' } })));
  await A.goto('http://localhost:8081/household');
  await (await hh(A, 'other')).getByTestId('security-open').click();
  await A.getByTestId('security-levels').waitFor();
  await A.waitForTimeout(500);
  const migrated = await readLocal(A);
  check(!('life.keys' in migrated.raw), '舊版明文 life.keys 已從 localStorage 刪除');
  check(JSON.parse(migrated.secrets['life.keys'] ?? 'null')?.tdx?.clientSecret === 'legacy-secret-0123456789', '舊版明文 life.keys 已搬進加密區');
  check(await A.getByTestId('security-web-notice').isVisible(), '安全性頁顯示「網頁版較不安全」');
  check((await A.getByTestId('security-data-state').textContent()).includes('已加密'), '安全性頁顯示本機資料已加密');
  check(await A.getByTestId('security-level-basic').isDisabled(), '網頁版不能選「基本」');

  // 3. 自備金鑰：預設只存本次工作階段
  const A2 = await ctxA.newPage();
  check((await onlineKey(A2)) === '', '新分頁看不到自備金鑰（預設只存本次工作階段）');
  check((await onlineKey(A)) === BYOK, '原分頁仍有自備金鑰');
  await A.goto('http://localhost:8081/security');
  await A.getByTestId('security-remember-byok').click();
  await A.getByText('已記住自備金鑰').waitFor();
  const A3 = await ctxA.newPage();
  check((await onlineKey(A3)) === BYOK, '勾「記住」後新分頁也有自備金鑰');
  await A2.close();
  await A3.close();
  await noPlaintext(A, 'A（記住自備金鑰後）', secrets);

  // 4. 加密匯出家庭金鑰 → C 還原
  await A.goto('http://localhost:8081/security');
  await A.getByTestId('backup-open').click();
  await A.getByTestId('backup-pass').fill('太短');
  await A.getByTestId('backup-pass2').fill('太短');
  await A.getByTestId('backup-create').click();
  await A.getByText('通關密語至少 10 個字', { exact: true }).waitFor();
  await A.getByTestId('backup-pass').fill(PASS);
  await A.getByTestId('backup-pass2').fill(PASS);
  await A.getByTestId('backup-create').click();
  await A.getByTestId('backup-text').waitFor({ timeout: 30000 });
  const backup = (await A.getByTestId('backup-text').textContent()).trim();
  check(backup.startsWith('homeinvbak1:') && !secrets.some((s) => Buffer.from(backup.slice(12).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString().includes(s.value)), '備份碼不含明文金鑰');
  await A.getByTestId('backup-done').click();

  await C.goto('http://localhost:8081/');
  await acceptConsent(C);
  await C.getByTestId('go-join').click();
  await C.getByTestId('join-code').fill(backup);
  await C.getByTestId('join-backup-pass').fill('我家的貓叫小白 2026');
  await C.getByTestId('join-restore').click();
  await C.getByText(/通關密語不正確/).waitFor({ timeout: 30000 });
  check(true, '錯誤的通關密語被拒');
  await C.getByTestId('join-backup-pass').fill(PASS);
  await C.getByTestId('join-restore').click();
  // #253 新家庭只接受簽章：還原的裝置是新裝置，要由家人在安全性頁核准後再按一次
  await C.getByText('已送出這台的加入要求', { exact: false }).waitFor({ timeout: 15000 });
  await A.goto('http://localhost:8081/security');
  await A.locator('[data-testid^="relay-approve-"]').first().click({ timeout: 15000 });
  await A.getByText('已核准', { exact: false }).waitFor();
  check(true, '還原的裝置經家人核准（只接受簽章）');
  await C.getByTestId('join-restore').click();
  await C.getByTestId('tab-home').waitFor({ timeout: 30000 });
  // #112：還原後顯示一次「需要重新設定」（備份預設含自備金鑰與親友圈，只剩 PIN／App 鎖與分享）
  await C.getByText('已從備份還原').waitFor({ timeout: 15000 });
  const notice = await C.getByText(/需要重新設定/).textContent();
  check(/已一併還原：線上模型金鑰/.test(notice) && /App 鎖、模組上鎖與 App 內 PIN/.test(notice) && !/・自備金鑰/.test(notice), '還原後提示：已還原線上模型金鑰、需重新設定 PIN 等');
  await C.getByTestId('dialog-ok').click();
  check((await onlineKey(C)) === BYOK, '還原的裝置一併還原自備金鑰（備份 v2 預設勾選）');
  await C.goto('http://localhost:8081/');
  await C.getByTestId('tab-home').waitFor({ timeout: 15000 });
  check(!(await C.getByText('已從備份還原').count()), '提示只顯示一次');
  await C.goto('http://localhost:8081/ledger');
  await C.getByTestId('ledger-scope-personal').click();
  await C.getByTestId('entry-咖啡').waitFor({ timeout: 15000 });
  check(true, '還原的裝置以爸爸加入，看得到個人帳');
  await C.goto('http://localhost:8081/household');
  await (await hh(C, 'family')).getByTestId('member-爸爸').waitFor();
  await C.waitForTimeout(500);
  const members = await C.locator('[data-testid^="member-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')).filter((x) => !/-(card|action-\d)$/.test(x)));
  check(members.length === 1 && members[0] === 'member-爸爸', `沒有多出新成員（${members.join(', ')}）`);
  const cProf = await profileOf(C);
  check(cProf.keys.privateKey !== prof.keys.privateKey, '還原的裝置有自己的裝置私鑰（備份不含私鑰）');
  await noPlaintext(C, 'C', [...secrets.filter((s) => s.label !== '裝置私鑰'), { label: 'C 裝置私鑰', value: cProf.keys.privateKey }]);

  // 5. C 離開家庭 → 清除
  const hid = cProf.householdId;
  await (await hh(C, 'other')).getByTestId('leave').click();
  await C.getByText('離開並清除資料').click();
  await C.getByTestId('go-create').waitFor({ timeout: 15000 });
  const after = await readLocal(C);
  check(!Object.keys(after.rawSecrets).some((k) => k.startsWith('household.')), '離開家庭後加密區沒有該家庭的機密');
  check(!Object.keys(after.raw).some((k) => k === `snapshot.${hid}` || k === `ops.${hid}`), '離開家庭後沒有該家庭的快照與變更紀錄');

  console.log('page errors:', errs.length ? errs : 'none');
  await browser.close();
  server.close();
  const failed = checks.filter((c) => !c.ok);
  console.log(failed.length ? `FAILED ${failed.length}` : 'OK');
  if (failed.length || errs.length) process.exit(1);
})().catch(async (e) => {
  try { for (const [n, p] of Object.entries(globalThis.__pages || {})) await p.screenshot({ path: path.join(SHOTS, `storage-fail-${n}.png`) }); } catch {}
  console.error('FAIL', e.message.slice(0, 800));
  server.close();
  process.exit(1);
});
