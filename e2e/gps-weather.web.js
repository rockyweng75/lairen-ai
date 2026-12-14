// 天氣目前位置 e2e（#92，網頁版模擬 geolocation）：
// 允許 → 顯示「目前位置・高雄市新興區」與天氣；天氣請求只帶鄉鎮區中心點（不含精確座標）；診斷日誌不含座標與鄉鎮區
// → 設定關閉目前位置 → 回到手動地點、已存座標刪除。拒絕 → 維持手動地點並說明。
// 執行：
//   cd app && EXPO_OFFLINE=1 npx expo export --platform web
//   node e2e/gps-weather.web.js
// 截圖（失敗時）寫到 E2E_SHOTS（預設系統暫存資料夾）；不要提交進 repo
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const { readLocal } = require('./lib/local');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIST = process.env.E2E_DIST ?? path.join(__dirname, '../app/dist');
const SHOTS = process.env.E2E_SHOTS ?? os.tmpdir();
// 高雄市新興區附近（精確座標）；新興區中心 22.63, 120.31
const GEO = { latitude: 22.627345, longitude: 120.310712 }; // 新興區界內（120.301 在前金區）
const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
const checks = [];
const check = (ok, label) => { checks.push({ ok: !!ok, label }); console.log(`${ok ? '✓' : '✗'} ${label}`); };

const tpDate = (offset = 0) => new Date(Date.now() + 8 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
function forecast(temp) {
  const days = Array.from({ length: 9 }, (_, i) => tpDate(i));
  const time = []; const H = { temperature_2m: [], apparent_temperature: [], precipitation_probability: [], precipitation: [], relative_humidity_2m: [], weather_code: [], wind_gusts_10m: [] };
  days.forEach((d) => { for (let h = 0; h < 24; h++) { time.push(`${d}T${String(h).padStart(2, '0')}:00`); H.temperature_2m.push(temp); H.apparent_temperature.push(temp); H.precipitation_probability.push(10); H.precipitation.push(0); H.relative_humidity_2m.push(70); H.weather_code.push(2); H.wind_gusts_10m.push(5); } });
  return JSON.stringify({ timezone: 'Asia/Taipei', hourly: { time, ...H }, daily: { time: days, weather_code: days.map(() => 2), temperature_2m_max: days.map(() => temp + 2), temperature_2m_min: days.map(() => temp - 2), precipitation_probability_max: days.map(() => 10), precipitation_sum: days.map(() => 0), wind_gusts_10m_max: days.map(() => 6) } });
}

async function setup(browser, { allow }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, ...(allow ? { geolocation: GEO, permissions: ['geolocation'] } : {}) });
  const meteo = [];
  const ok = (body) => ({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body });
  // 天氣：高雄（緯度 22.x）回 30 度、臺北回 18 度，畫面上分得出來
  await ctx.route('https://api.open-meteo.com/**', (r) => { const u = r.request().url(); meteo.push(u); r.fulfill(ok(forecast(u.includes('latitude=22.') ? 30 : 18))); });
  await ctx.route(/^https:\/\/(?!localhost)/, (r) => (r.request().url().startsWith('https://api.open-meteo.com/') ? r.fallback() : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' })));
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await page.goto('http://localhost:8081/');
  await acceptConsent(page);
  await page.getByTestId('go-create').click();
  await page.getByTestId('household-name').fill('甜蜜的家');
  await page.getByTestId('display-name').fill('爸爸');
  await page.getByTestId('name-next').click();
  await page.getByTestId('module-life').click();
  await page.getByTestId('create-submit').click();
  await page.getByTestId('access-next').click();
  await page.getByTestId('spaces-next').click();
  await page.getByTestId('items-skip').click();
  await page.getByTestId('home-scan').waitFor();
  return { ctx, page, meteo, errs };
}

(async () => {
  await new Promise((r) => server.listen(8081, r));
  const browser = await chromium.launch();
  const allErrs = [];
  try {
    // ── 允許 ──
    {
      const { ctx, page: A, meteo, errs } = await setup(browser, { allow: true });
      await A.goto('http://localhost:8081/life');
      await A.getByTestId('life-gps-ask').waitFor();
      check((await A.getByTestId('life-gps-ask').innerText()).includes('天氣服務只收到鄉鎮區的中心點'), '首次開啟生活資訊詢問並說明用途');
      await A.getByTestId('life-gps-allow').click();
      await A.getByTestId('life-gps-ask').waitFor({ state: 'detached' });
      await A.getByText('目前位置・高雄市新興區').waitFor({ timeout: 10000 });
      check(true, '顯示「目前位置・高雄市新興區」');
      await A.getByTestId('life-temp').waitFor({ timeout: 10000 });
      const temp = (await A.getByTestId('life-temp').textContent()).trim();
      check(temp === '30°', `顯示目前位置的天氣（${temp}）`);
      const kh = meteo.filter((u) => u.includes('latitude=22.'));
      check(kh.length >= 1 && kh.every((u) => /latitude=22\.63(&|$)/.test(u) && /longitude=120\.31(&|$)/.test(u)), `天氣請求用鄉鎮區中心點（${kh[0]?.match(/latitude=[^&]+&longitude=[^&]+/)?.[0]}）`);
      check(!meteo.some((u) => /22\.627|120\.301|22\.6273|120\.3017/.test(u)), '天氣請求不含精確座標');
      // 只存在裝置：變更紀錄沒有位置；日誌只記成功／失敗
      await A.waitForTimeout(2500);
      const local = await readLocal(A);
      const gps = JSON.parse(local.data['life.gps'] ?? 'null');
      check(gps?.enabled && gps.district === '高雄市新興區' && gps.fix && String(gps.fix.lat).length <= 6, `位置只存在這台裝置的 life.gps（${JSON.stringify(gps?.fix)}）`);
      const hits = Object.entries(local.data).filter(([k, v]) => k !== 'life.gps' && /22\.62|120\.30|新興區/.test(`${k} ${v}`)).map(([k]) => k);
      console.log('含鄉鎮區的本機鍵：', hits.join(', '));
      // 天氣快取（只在裝置、以鄉鎮區為鍵）可以有鄉鎮區名稱；精確座標哪裡都不能有、變更紀錄（ops）不能有任何位置
      check(!Object.entries(local.data).some(([k, v]) => k !== 'life.gps' && /22\.627|120\.301|120\.302/.test(`${k} ${v}`)), '除了 life.gps，本機資料沒有裝置座標');
      check(!hits.some((k) => !/^life\./.test(k)), `變更紀錄與其他本機資料沒有位置（只有生活資訊快取：${hits.length}）`);
      const settings = JSON.parse(local.data['life.settings'] ?? '{}');
      check(!(settings.locations ?? []).some((l) => l.id === 'gps'), 'life.settings 不含目前位置');
      const diagLog = local.secrets['diag.log'] ?? '';
      check(diagLog.includes('定位成功') && !/22\.6|120\.3|新興區/.test(diagLog), '診斷日誌只記「定位成功」，沒有座標與鄉鎮區');

      // 設定頁：目前位置與手動地點並存；關閉即刪除
      await A.goto('http://localhost:8081/life/settings?tab=places');
      await A.getByTestId('life-gps-district').waitFor();
      check((await A.getByTestId('life-gps-district').textContent()).includes('高雄市新興區'), '設定頁顯示目前位置的鄉鎮區');
      check(await A.getByTestId('loc-家').isVisible(), '手動地點「家」仍在');
      await A.getByTestId('life-gps-toggle').click();
      await A.getByText('已關閉目前位置，並刪除這台裝置上的位置').waitFor();
      const after = JSON.parse((await readLocal(A)).data['life.gps'] ?? 'null');
      check(after && after.enabled === false && !after.fix && !after.district, `關閉後刪除已存座標（${JSON.stringify(after)}）`);
      const left = Object.keys((await readLocal(A)).data).filter((k) => k.includes('新興區'));
      check(!left.length, `關閉後目前位置鄉鎮區的天氣快取也刪除（${left.join(', ') || '無'}）`);
      await A.goto('http://localhost:8081/life');
      await A.getByText('家・臺北市大安區').waitFor({ timeout: 10000 });
      check(true, '關閉後今天頁回到手動地點');
      check((await A.getByTestId('life-gps-ask').count()) === 0, '問過就不再詢問');
      allErrs.push(...errs);
      await ctx.close();
    }
    // ── 拒絕 ──
    {
      const { ctx, page: B, meteo, errs } = await setup(browser, { allow: false });
      await B.goto('http://localhost:8081/life');
      await B.getByTestId('life-gps-allow').click();
      await B.getByTestId('life-gps-denied').waitFor({ timeout: 10000 });
      check(true, '拒絕權限：說明維持手動地點');
      await B.getByText('家・臺北市大安區').waitFor({ timeout: 10000 });
      check(true, '拒絕後今天頁用手動地點');
      check(!meteo.some((u) => u.includes('latitude=22.')), '拒絕後沒有用位置查天氣');
      const gps = JSON.parse((await readLocal(B)).data['life.gps'] ?? 'null');
      check(gps && gps.enabled === false && gps.asked === true && !gps.fix, '拒絕：只記下問過了，沒有座標');
      allErrs.push(...errs);
      await ctx.close();
    }
  } catch (e) {
    console.error('FAIL', e.message.slice(0, 800));
    checks.push({ ok: false, label: e.message.slice(0, 200) });
  } finally {
    await browser.close();
    server.close();
  }
  console.log('page errors:', allErrs.length, allErrs.slice(0, 3));
  const failed = checks.filter((c) => !c.ok);
  if (failed.length || allErrs.length) { console.error('FAIL', failed.map((c) => c.label).join('；')); process.exit(1); }
  console.log('gps-weather OK');
})();
