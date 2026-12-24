// Google 雲端硬碟同步 e2e：A 登入 Google（攔截登入視窗、回傳模擬權杖）→ 建立共用資料夾並同步（只有密文）→ 邀請
// → B 用邀請加入時登入 Google → 雙方同步 → 權杖失效時顯示「重新登入 Google」
// 建置（要有網頁版 Google 用戶端 ID，任意值即可，請求都被攔截）：
//   cd app && EXPO_OFFLINE=1 EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=e2e.apps.googleusercontent.com npx expo export --platform web --output-dir /tmp/dist-drive
// 執行：網頁版在 8082 提供該建置後 node e2e/drive.web.js <截圖資料夾>
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
const SHOTS = process.argv[2] ?? '.';
const PORT = process.env.PORT ?? '8082';
const BASE = `http://localhost:${PORT}`;

/** 記憶體版 Google 雲端硬碟，兩個瀏覽器共用 */
const files = new Map();
let n = 0;
let expired = false;
const log = [];
async function driveRoute(route) {
  const req = route.request();
  const url = new URL(req.url());
  const method = req.method();
  if (url.hostname === 'www.googleapis.com' && url.pathname === '/oauth2/v3/userinfo') return route.fulfill({ json: { email: 'family@example.com' } });
  if (expired) return route.fulfill({ status: 401, body: '' });
  log.push(`${method} ${url.pathname}`);
  const id = url.pathname.split('/files/')[1];
  if (url.pathname === '/drive/v3/files' && method === 'GET') {
    const parent = url.searchParams.get('q').match(/'(.+)' in parents/)[1];
    return route.fulfill({ json: { files: [...files].filter(([, f]) => f.parent === parent).map(([fid, f]) => ({ id: fid, name: f.name })) } });
  }
  if (url.pathname === '/drive/v3/files' && method === 'POST') {
    const meta = JSON.parse(req.postData());
    const fid = `folder${++n}`;
    files.set(fid, { name: meta.name, parent: null, data: Buffer.alloc(0), mime: meta.mimeType });
    return route.fulfill({ json: { id: fid } });
  }
  if (url.pathname === '/upload/drive/v3/files' && method === 'POST') {
    const body = req.postDataBuffer();
    const boundary = req.headers()['content-type'].split('boundary=')[1];
    const text = body.toString('latin1');
    const metaStart = text.indexOf('\r\n\r\n') + 4;
    const metaEnd = text.indexOf(`\r\n--${boundary}`, metaStart);
    const meta = JSON.parse(body.subarray(metaStart, metaEnd).toString('utf8'));
    const dataStart = text.indexOf('\r\n\r\n', metaEnd) + 4;
    const dataEnd = text.lastIndexOf(`\r\n--${boundary}--`);
    const fid = `f${++n}`;
    files.set(fid, { name: meta.name, parent: meta.parents[0], data: body.subarray(dataStart, dataEnd), mime: 'application/octet-stream' });
    return route.fulfill({ json: { id: fid } });
  }
  if (id && method === 'DELETE') { files.delete(id); return route.fulfill({ status: 204, body: '' }); }
  if (id && method === 'GET') {
    const f = files.get(decodeURIComponent(id));
    if (!f) return route.fulfill({ status: 404, body: '' });
    if (url.searchParams.get('alt') === 'media') return route.fulfill({ body: f.data, contentType: 'application/octet-stream' });
    return route.fulfill({ json: { id, name: f.name, mimeType: f.mime } });
  }
  return route.fulfill({ status: 400, body: '' });
}
/** Google 登入視窗：直接導回 App 的 redirect_uri，帶模擬權杖（網頁版是 implicit 流程，權杖在 # 後面） */
async function oauthRoute(route) {
  const url = new URL(route.request().url());
  const redirect = url.searchParams.get('redirect_uri');
  const state = url.searchParams.get('state');
  if (!redirect) return route.fulfill({ status: 400, body: '' });
  return route.fulfill({ status: 302, headers: { location: `${redirect}#access_token=tok&token_type=Bearer&expires_in=3600&state=${encodeURIComponent(state ?? '')}` }, body: '' });
}

(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const ctxA = await browser.newContext(phone);
  const ctxB = await browser.newContext(phone);
  for (const c of [ctxA, ctxB]) { await c.route('https://www.googleapis.com/**', driveRoute); await c.route('https://accounts.google.com/**', oauthRoute); }
  const A = await ctxA.newPage();
  const B = await ctxB.newPage();
  const errs = [];
  for (const [nm, p] of [['A', A], ['B', B]]) p.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', nm, String(e).slice(0, 300)); });

  await A.goto(`${BASE}/`);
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

  // A 連結雲端硬碟（建立新資料夾）：先登入 Google（登入資料存在加密區，不能預先寫入）
  await A.goto(`${BASE}/household`);
  await (await hh(A, 'sync')).getByTestId('setup-drive').click();
  await A.getByTestId('drive-signin').click();
  await A.getByTestId('drive-account').waitFor({ timeout: 15000 });
  console.log('account:', await A.getByTestId('drive-account').textContent());
  await A.screenshot({ path: `${SHOTS}/g1-sheet.png` });
  await A.getByTestId('drive-save').click();
  await A.getByText(/已建立「.+-甜蜜的家」/).waitFor();
  await (await hh(A, 'sync')).getByTestId('last-sync').getByText(/上次同步/).waitFor({ timeout: 15000 });
  const names = [...files.values()].map((f) => f.name);
  console.log('drive files:', names.filter((x) => x.startsWith('b.')).length, 'batches;', names.includes('household.json') ? 'marker ok' : 'no marker');
  const leaked = [...files.values()].some((f) => f.data.toString('utf8').includes('甜蜜的家') && !f.name.endsWith('-甜蜜的家'));
  console.log('plaintext leaked:', leaked);
  if (leaked) throw new Error('雲端硬碟出現明文');
  await (await hh(A, 'family')).getByTestId('invite-open').click();
  await A.getByTestId('invite-qr').waitFor();
  const code = (await A.getByTestId('invite-text').textContent()).trim();
  await A.mouse.click(195, 40);
  await A.screenshot({ path: `${SHOTS}/g2-family.png` });

  // B 加入：先登入 Google
  await B.goto(`${BASE}/`);
  await acceptConsent(B);
  await B.getByTestId('go-join').click();
  await B.getByTestId('join-code').fill(code);
  await B.getByText('加入「甜蜜的家」').waitFor();
  await B.getByTestId('join-google').click();
  await B.getByText('已登入 family@example.com').waitFor({ timeout: 15000 });
  console.log('join hint:', await B.getByTestId('join-google-hint').textContent());
  await B.getByTestId('join-name').fill('媽媽');
  await B.getByTestId('join-submit').click();
  await B.getByTestId('tab-items').waitFor({ timeout: 15000 });
  console.log('B joined');

  // A 同步後看到新成員
  await (await hh(A, 'sync')).getByTestId('sync-now').click();
  await (await hh(A, 'family')).getByTestId('member-媽媽').waitFor({ timeout: 15000 });
  console.log('A sees 媽媽');

  // 權杖失效：顯示重新登入
  expired = true;
  await (await hh(A, 'sync')).getByTestId('sync-now').click();
  await (await hh(A, 'sync')).getByTestId('drive-relogin').waitFor({ timeout: 10000 });
  console.log('expired status:', await (await hh(A, 'sync')).getByTestId('last-sync').textContent());
  await A.screenshot({ path: `${SHOTS}/g3-expired.png` });
  console.log('page errors:', errs.length);
  if (errs.length) throw new Error('頁面錯誤');
  console.log('drive e2e OK');
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message.slice(0, 1500)); process.exit(1); });
