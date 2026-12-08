// 金鑰分享給家人（#93）：爸爸 A、媽媽 B 經中繼；之後加入的小明 C
//   A 填 TDX 金鑰 → 「家人共用金鑰」開啟分享（ConfirmDialog）→ B 不用填就能查台鐵車班（請求帶的是 A 的金鑰）
//   C 之後才加入：先顯示等待，A 在線時補封 → C 也收到
//   A 停止分享 → B、C 刪除副本（資料來源回到「需要金鑰」，不再送 TDX 請求）
//   不外洩：中繼資料夾、變更紀錄（解密後）、localStorage 原始值、主控台與回報日誌都沒有金鑰明文
// 用法：中繼（PORT=8787 DATA_DIR=<資料夾> RELAY_SECRET=test-secret npm run dev -w relay）與網頁版（8081，建議 expo export 的 dist）啟動後執行
//   RELAY_DATA=<中繼資料夾> node e2e/key-share.web.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { readLocal } = require('./lib/local');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const APP = process.env.APP ?? 'http://localhost:8081';
const RELAY_DATA = process.env.RELAY_DATA;
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

const CLIENT_ID = 'dad-tdx-client-7f3a';
const CLIENT_SECRET = 'TdxSecret9Qw2Er4Ty6Ui8Op0As';
const tpDate = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
function tra() {
  const TrainTimetables = [];
  for (let h = 0; h <= 23; h++) TrainTimetables.push({ TrainInfo: { TrainNo: String(100 + h), TrainTypeName: { Zh_tw: '自強(3000)' } }, StopTimes: [{ StationID: '1000', DepartureTime: `${String(h).padStart(2, '0')}:10` }, { StationID: '1210', ArrivalTime: `${String(Math.min(h + 1, 23)).padStart(2, '0')}:55` }] });
  return JSON.stringify({ TrainDate: tpDate(), TrainTimetables });
}

(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const errs = [];
  const consoleText = [];
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  /** 每個瀏覽器各自計 TDX 請求；記下換權杖時送的 client_secret */
  const calls = {};
  async function page(name) {
    const ctx = await browser.newContext(phone);
    calls[name] = { token: 0, tra: 0, secrets: [] };
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
    await ctx.route('https://tdx.transportdata.tw/**', (r) => {
      const req = r.request();
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors, body: '' });
      if (req.url().includes('/auth/')) {
        calls[name].token++;
        const body = new URLSearchParams(req.postData() ?? '');
        calls[name].secrets.push(body.get('client_secret'));
        if (body.get('client_id') !== CLIENT_ID || body.get('client_secret') !== CLIENT_SECRET) return r.fulfill({ status: 401, headers: cors, body: '{}' });
        return r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ access_token: `tok-${name}-${Date.now()}`, expires_in: 86400 }) });
      }
      if (req.url().includes('/TRA/')) { calls[name].tra++; return r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: tra() }); }
      return r.fulfill({ status: 404, headers: cors, body: '' });
    });
    for (const host of ['https://api.open-meteo.com/**', 'https://air-quality-api.open-meteo.com/**', 'https://vipmbr.cpc.com.tw/**', 'https://data.gov.tw/**', 'https://www.dgpa.gov.tw/**', 'https://invoice.etax.nat.gov.tw/**', 'https://data.fda.gov.tw/**']) {
      await ctx.route(host, (r) => r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: '' }));
    }
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(`${name}: ${String(e).slice(0, 200)}`));
    p.on('console', (m) => consoleText.push(m.text()));
    return p;
  }
  const [A, B] = [await page('A'), await page('B')];

  // A 爸爸：建立家庭（開生活資訊）、設定中繼、出示邀請
  await A.goto(`${APP}/`);
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('module-life').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-skip').click();
  await A.getByTestId('home-scan').waitFor();
  await A.goto(`${APP}/household`);
  await (await hh(A, 'sync')).getByTestId('setup-relay').click();
  await A.getByTestId('relay-url').fill(RELAY);
  await A.getByTestId('relay-secret').fill('test-secret');
  await A.getByTestId('relay-save').click();
  await A.getByText('已連上家裡的伺服器，開始同步').waitFor();
  const invite = async () => {
    await A.goto(`${APP}/household`);
    await (await hh(A, 'family')).getByTestId('invite-open').click();
    const code = (await A.getByTestId('invite-text').textContent()).trim();
    await A.mouse.click(195, 40);
    return code;
  };
  const join = async (P, code, name) => {
    await P.goto(`${APP}/`);
    await acceptConsent(P);
    await P.getByTestId('go-join').click();
    await P.getByTestId('join-code').fill(code);
    await P.getByTestId('join-name').fill(name);
    await P.getByTestId('join-submit').click();
    await P.getByTestId('tab-home').waitFor({ timeout: 20000 });
  };
  await join(B, await invite(), '媽媽');

  // 每台各自設定常用路線（生活資訊設定只在裝置上）
  const addRail = async (P) => {
    await P.goto(`${APP}/life/settings?tab=transit`);
    await P.getByTestId('life-settings').waitFor();
    await P.getByTestId('rail-add').click();
    await P.getByTestId('rail-search').fill('臺北');
    await P.getByTestId('station-臺北').first().click();
    await P.getByTestId('rail-search').fill('新竹');
    await P.getByTestId('station-新竹').first().click();
    await P.getByTestId('rail-save').click();
    await P.getByText('已新增路線').waitFor();
  };
  await addRail(A);
  await addRail(B);

  // A 填 TDX 金鑰（測試連線成功才存）
  await A.getByTestId('life-settings-tab-sources').click();
  await A.getByTestId('source-tdx').click();
  await A.getByTestId('tdx-id').fill(CLIENT_ID);
  await A.getByTestId('tdx-secret').fill(CLIENT_SECRET);
  await A.getByTestId('tdx-test').click();
  await A.getByText('已連線，台鐵／高鐵時刻表與公車即時到站已開啟').waitFor();

  // A：家人共用金鑰 → 分享 TDX（ConfirmDialog 說明額度、移除後換金鑰、看不到內容）
  await A.goto(`${APP}/household`);
  await (await hh(A, 'other')).getByTestId('key-share-open').click();
  await A.getByTestId('keyshare-out').waitFor();
  await A.getByTestId('keyshare-toggle-tdx').click();
  await A.getByText('家人使用時會用你的額度與費用', { exact: false }).waitFor();
  await A.getByTestId('dialog-confirm').click();
  await A.getByText(/已分享「TDX/).waitFor();
  check(/已分享給家人（第 1 版）/.test(await A.getByTestId('keyshare-row-tdx').textContent()), 'A 顯示已分享（第 1 版）');

  /** 反覆開「家人共用金鑰」（觸發同步）直到條件成立 */
  async function until(P, fn, tries = 20) {
    for (let i = 0; i < tries; i++) {
      await P.goto(`${APP}/key-share`);
      await P.getByTestId('keyshare-in').waitFor();
      await P.waitForTimeout(1500);
      if (await fn()) return true;
    }
    return false;
  }
  check(await until(B, async () => (await B.getByTestId('keyshare-in-tdx').count()) > 0), 'B 收到「由 爸爸 分享」的 TDX 金鑰');
  check((await B.getByTestId('keyshare-in-tdx').textContent()).includes('由 爸爸 分享'), 'B 只看到誰分享的，不顯示金鑰內容');
  check(!(await B.content()).includes(CLIENT_SECRET), 'B 畫面沒有金鑰內容');

  // B：資料來源顯示「家人分享的金鑰」，車班頁查得到台鐵（換權杖送的是 A 的金鑰）
  const sourceText = async (P) => {
    await P.goto(`${APP}/life/settings?tab=sources`);
    await P.getByTestId('source-tdx').waitFor();
    await P.waitForTimeout(1200);
    return P.getByTestId('source-tdx').textContent();
  };
  check((await sourceText(B)).includes('家人分享的金鑰'), 'B 資料來源：家人分享的金鑰');
  await B.getByTestId('source-tdx').click();
  check(await B.getByTestId('keyshare-using-tdx').count() > 0, 'B 的 TDX 設定顯示「正在使用 爸爸 分享的金鑰」');
  check((await B.getByTestId('tdx-id').inputValue()) === '', 'B 的 TDX 表單是空的（分享的金鑰不會存成自己的）');
  let railText = '';
  for (let i = 0; i < 10; i++) {
    await B.goto(`${APP}/life/transit`);
    await B.getByTestId('life-transit').waitFor();
    await B.waitForTimeout(1500);
    railText = await B.locator('[data-testid^="rail-"]').first().textContent().catch(() => '');
    if (calls.B.tra > 0 && !railText.includes('需要金鑰')) break;
  }
  check(calls.B.token > 0 && calls.B.secrets.every((s) => s === CLIENT_SECRET), `B 用 A 的金鑰換到 TDX 權杖（${calls.B.token} 次）`);
  check(calls.B.tra > 0 && !railText.includes('需要金鑰'), `B 不用填金鑰就查到台鐵車班（${railText.slice(0, 40)}）`);

  // C 小明之後才加入：先等待，A 在線時補封
  const C = await page('C');
  await join(C, await invite(), '小明');
  let waited = false;
  const cGot = await until(C, async () => {
    if (await C.getByTestId('keyshare-wait-tdx').count()) waited = true;
    if (!(await C.getByTestId('keyshare-in-tdx').count())) { await A.goto(`${APP}/key-share`); await A.waitForTimeout(500); return false; }
    return true;
  }, 25);
  console.log('  （C 是否看過「等待 爸爸 的裝置分享」：', waited, '）');
  check(cGot, 'C 之後加入，A 的裝置在線時補封，C 收到 TDX 金鑰');

  // A 停止分享 → B、C 刪除副本
  await A.goto(`${APP}/key-share`);
  await A.getByTestId('keyshare-toggle-tdx').click();
  await A.getByText(/已停止分享「TDX/).waitFor();
  check(await until(B, async () => (await B.getByTestId('keyshare-in-empty').count()) > 0), 'A 停止分享後 B 刪除副本');
  check(await until(C, async () => (await C.getByTestId('keyshare-in-empty').count()) > 0), 'A 停止分享後 C 刪除副本');
  check((await sourceText(B)).includes('需要金鑰'), 'B 資料來源回到「需要金鑰」（失效）');
  const before = calls.B.token + calls.B.tra;
  await B.goto(`${APP}/life/transit`);
  await B.getByTestId('life-transit').waitFor();
  await B.waitForTimeout(2500);
  check(calls.B.token + calls.B.tra === before, 'B 停止分享後不再送 TDX 請求');

  // 不外洩：中繼資料夾、變更紀錄、localStorage 原始值、回報日誌、主控台
  const needles = [CLIENT_SECRET, CLIENT_ID];
  if (RELAY_DATA) {
    const files = walk(RELAY_DATA);
    const hit = files.filter((f) => { const b = fs.readFileSync(f, 'utf8'); return needles.some((n) => b.includes(n)); });
    check(files.length > 0 && hit.length === 0, `中繼資料夾 ${files.length} 個檔案沒有金鑰明文`);
  } else console.log('  （沒有 RELAY_DATA，略過中繼資料夾檢查）');
  for (const [n, P] of [['A', A], ['B', B], ['C', C]]) {
    const l = await readLocal(P);
    const opsKey = Object.keys(l.data).find((k) => k.startsWith('ops.'));
    const ops = opsKey ? l.data[opsKey] ?? '' : '';
    check(ops.includes('keyShareGrant') || n === 'C', `${n} 的變更紀錄有分享封裝`);
    check(!needles.some((x) => ops.includes(x)), `${n} 的變更紀錄（解密後）沒有金鑰明文`);
    check(!needles.some((x) => JSON.stringify(l.raw).includes(x)), `${n} 的 localStorage 原始值沒有金鑰明文`);
    const leaks = Object.entries(l.data).filter(([k, v]) => !k.startsWith('ops.') && needles.some((x) => (v ?? '').includes(x))).map(([k, v]) => `${k}:${needles.filter((x) => (v ?? '').includes(x)).join('/')}`);
    check(!leaks.length, `${n} 的一般快取（解密後）沒有金鑰明文 ${leaks.join(' ')}`);
    const diag = l.secrets['diag.log'] ?? '';
    check(!needles.some((x) => diag.includes(x)), `${n} 的回報日誌沒有金鑰明文`);
  }
  check(!consoleText.some((t) => needles.some((x) => t.includes(x))), '主控台沒有金鑰明文');

  console.log('page errors:', errs.length, errs.slice(0, 3));
  if (errs.length) fails.push('頁面錯誤');
  await browser.close();
  if (fails.length) { console.log('FAIL', fails); process.exit(1); }
  console.log('PASS');
})().catch((e) => { console.error(e); process.exit(1); });
