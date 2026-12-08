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
const seed = () => {
  localStorage.setItem('gdrive.auth', JSON.stringify({ accessToken: 'tok', expiresAt: Date.now() + 3600e3, refreshToken: null, clientId: 'e2e', email: 'family@example.com' }));
};

(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const ctxA = await browser.newContext(phone);
  const ctxB = await browser.newContext(phone);
  for (const c of [ctxA, ctxB]) { await c.route('https://www.googleapis.com/**', driveRoute); await c.addInitScript(seed); }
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

  // A 連結雲端硬碟（建立新資料夾）
  await A.getByTestId('module-switch').click();
  await A.getByTestId('household-open').click();
  await (await hh(A, 'sync')).getByTestId('setup-drive').click();

  await A.getByTestId('drive-account').waitFor();
  console.log('account:', await A.getByTestId('drive-account').textContent());
  await A.screenshot({ path: `${SHOTS}/g1-sheet.png` });
  await A.getByTestId('drive-save').click();
  await A.getByText(/已建立「居家倉管-甜蜜的家」/).waitFor();
  await (await hh(A, 'sync')).getByTestId('last-sync').getByText(/上次同步/).waitFor({ timeout: 15000 });
  const names = [...files.values()].map((f) => f.name);
  console.log('drive files:', names.filter((x) => x.startsWith('b.')).length, 'batches;', names.includes('household.json') ? 'marker ok' : 'no marker');
  console.log('plaintext leaked:', [...files.values()].some((f) => f.data.toString('utf8').includes('甜蜜的家') && f.name !== '居家倉管-甜蜜的家'));
  await (await hh(A, 'family')).getByTestId('invite-open').click();
  await A.getByTestId('invite-qr').waitFor();
  const code = (await A.getByTestId('invite-text').textContent()).trim();
  await A.mouse.click(195, 40);
  await A.screenshot({ path: `${SHOTS}/g2-family.png` });

  // B 加入（已登入 Google）
  await B.goto(`${BASE}/`);
  await acceptConsent(B);
  await B.getByTestId('go-join').click();
  await B.getByTestId('join-code').fill(code);
  await B.getByText('加入「甜蜜的家」').waitFor();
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
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message.slice(0, 1500)); process.exit(1); });
