const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PNG } = require('pngjs');
const { acceptConsent } = require('./lib/consent');
// 用法：網頁版（8081）啟動後執行 node e2e/life-icons.web.js [截圖資料夾] [基準截圖資料夾]
// issue #102：生活資訊用「圖示＋數值」。攔截模擬天氣（含紫外線、風速）、空品、油價、停班課 →
// 檢查每個圖示的無障礙標籤（螢幕閱讀器唸完整文字）→ 淺色／深色截圖比對（兩種主題都要畫出圖示、彼此不同；
// 給基準資料夾時與基準逐像素比對）。截圖不提交（放 repo 外）。
const SHOTS = process.argv[2] ?? process.env.E2E_SHOTS ?? fs.mkdtempSync(path.join(os.tmpdir(), 'life-icons-'));
const BASE = process.argv[3] ?? process.env.E2E_BASELINE ?? null;
const FX = path.join(__dirname, '../packages/shared/test/fixtures/life');
const fx = (n) => fs.readFileSync(path.join(FX, n), 'utf8');
const tpDate = (o = 0) => new Date(Date.now() + 8 * 3600000 + o * 86400000).toISOString().slice(0, 10);

function forecast() {
  const days = Array.from({ length: 7 }, (_, i) => tpDate(i));
  const time = []; const H = { temperature_2m: [], apparent_temperature: [], precipitation_probability: [], precipitation: [], relative_humidity_2m: [], weather_code: [], wind_gusts_10m: [], wind_speed_10m: [], uv_index: [] };
  const codes = [0, 2, 3, 61, 95, 45, 80];
  days.forEach((d, i) => { for (let h = 0; h < 24; h++) { time.push(`${d}T${String(h).padStart(2, '0')}:00`); H.temperature_2m.push(24); H.apparent_temperature.push(26); H.precipitation_probability.push(i === 0 ? 60 : 20); H.precipitation.push(0); H.relative_humidity_2m.push(70); H.weather_code.push(codes[(i + h) % codes.length]); H.wind_gusts_10m.push(6); H.wind_speed_10m.push(3.2); H.uv_index.push(h > 9 && h < 15 ? 7 : 1); } });
  return JSON.stringify({ hourly: { time, ...H }, daily: { time: days, weather_code: days.map((_, i) => codes[i]), temperature_2m_max: days.map(() => 27), temperature_2m_min: days.map(() => 20), precipitation_probability_max: days.map((_, i) => (i === 0 ? 60 : 20)), precipitation_sum: days.map(() => 1), wind_gusts_10m_max: days.map(() => 7), uv_index_max: days.map(() => 7) } });
}
function air() {
  const time = []; const us_aqi = []; const pm2_5 = [];
  for (let i = 0; i < 5; i++) for (let h = 0; h < 24; h++) { time.push(`${tpDate(i)}T${String(h).padStart(2, '0')}:00`); us_aqi.push(120); pm2_5.push(40); }
  return JSON.stringify({ hourly: { time, us_aqi, pm2_5 } });
}

/** 兩張截圖不同像素的比例（尺寸不同時視為 1） */
function diffRatio(a, b) {
  const x = PNG.sync.read(fs.readFileSync(a)); const y = PNG.sync.read(fs.readFileSync(b));
  if (x.width !== y.width || x.height !== y.height) return 1;
  let n = 0;
  for (let i = 0; i < x.data.length; i += 4) if (Math.abs(x.data[i] - y.data[i]) + Math.abs(x.data[i + 1] - y.data[i + 1]) + Math.abs(x.data[i + 2] - y.data[i + 2]) > 48) n++;
  return n / (x.width * x.height);
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  A.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)));
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  const route = (pattern, body, type = 'application/json') => ctx.route(pattern, (r) => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': type }, body: typeof body === 'function' ? body() : body }));
  await route('https://api.open-meteo.com/**', forecast);
  await route('https://air-quality-api.open-meteo.com/**', air);
  await route('https://vipmbr.cpc.com.tw/**', fx('cpc-sixtypeoillistprice.json'));
  await route('https://www.dgpa.gov.tw/typh/**', fx('dgpa-nds-active.html'), 'text/html');
  await route('https://data.gov.tw/**', fx('datagov-14718.json'));
  await route('https://www.dgpa.gov.tw/FileConversion**', fx('dgpa-calendar-115.csv'), 'text/csv');

  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('媽媽');
  await A.getByTestId('name-next').click();
  await A.getByTestId('module-life').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-skip').click();
  await A.getByTestId('home-scan').waitFor();

  // issue 64：空品分類預設關閉，先到「自訂」打開
  await A.goto('http://localhost:8081/life');
  await A.getByTestId('tab-customize').click();
  await A.getByTestId('cat-on-air').click();
  await A.waitForTimeout(300);
  await A.goto('http://localhost:8081/life');
  await A.getByTestId('life-stats').waitFor({ timeout: 20000 });
  await A.getByTestId('oil-95').waitFor({ timeout: 10000 });
  await A.waitForTimeout(800);

  // issue 100：開了空品才附 CAMS 標示
  const wsrc = await A.getByTestId('life-weather-source').textContent();
  if (!/Generated using Copernicus Atmosphere Monitoring Service Information 20\d\d/.test(wsrc)) fail(`開空品時天氣卡應附 CAMS 標示：${wsrc}`);
  // 無障礙標籤：圖示旁只有數值，標籤要唸出完整意思
  const labels = ['紫外線指數 7，高', '降雨機率 60%', '空氣品質指標 120，對敏感族群不健康，模型推估', '風速每秒 3.2 公尺，2 級'];
  for (const l of labels) {
    const n = await A.locator(`[aria-label="${l}"]`).count();
    console.log('label', l, n);
    if (!n) fail(`缺少無障礙標籤「${l}」`);
  }
  const wl = await A.getByTestId('life-weather-icon').getAttribute('aria-label');
  console.log('weather icon:', wl);
  if (!/，24 度$/.test(wl ?? '')) fail('天氣圖示標籤不對');
  // 每個 svg 圖示：不是有標籤，就是標記為裝飾（aria-hidden）
  const bad = await A.getByTestId('life-today').evaluate((root) => [...root.querySelectorAll('svg')].filter((s) => !s.getAttribute('aria-label') && s.getAttribute('aria-hidden') !== 'true' && !s.closest('[aria-hidden="true"]')).length);
  console.log('svg 沒標籤也沒隱藏:', bad);
  if (bad) fail(`${bad} 個圖示沒有無障礙標籤`);
  // 油價漲跌：箭頭圖示＋數字，不只靠顏色
  const oilLabel = await A.getByTestId('oil-95').getAttribute('aria-label');
  console.log('oil-95:', oilLabel);
  if (!/^95 [\d.]+ 元，(漲 |跌 |不調整|尚無調幅)/.test(oilLabel ?? '')) fail('油價標籤不對');
  // 停班課橫幅的圖示
  if (await A.getByTestId('life-suspension-banner').count()) {
    const sl = await A.getByTestId('life-suspension-icon').locator('svg').getAttribute('aria-label');
    console.log('suspension icon:', sl);
    if (!sl?.startsWith('停班停課公告')) fail('停班課圖示標籤不對');
  }
  // 等級文字（不只靠顏色）
  const stats = await A.getByTestId('life-stats').textContent();
  console.log('stats:', stats);
  if (!stats.includes('高') || !stats.includes('敏感族群')) fail('等級文字不見了');

  // 淺色／深色截圖
  const shots = {};
  for (const scheme of ['light', 'dark']) {
    await A.emulateMedia({ colorScheme: scheme });
    await A.waitForTimeout(600);
    shots[scheme] = path.join(SHOTS, `life-icons-${scheme}.png`);
    await A.screenshot({ path: shots[scheme] });
    // 下半部（油價、未來一週）：捲到油價卡再截一張，截完捲回頂端
    await A.getByTestId('oil-95').scrollIntoViewIfNeeded();
    await A.screenshot({ path: path.join(SHOTS, `life-icons-${scheme}-lower.png`) });
    await A.getByTestId('life-today').evaluate((el) => { el.scrollTop = 0; el.querySelector('div')?.scrollTo?.(0, 0); });
    await A.getByTestId('life-weather').scrollIntoViewIfNeeded();
    // 天氣卡上的圖示顏色要與卡片底色有足夠差異（深色模式也清楚）
    const c = await A.getByTestId('life-weather-icon').evaluate((el) => getComputedStyle(el).color + '|' + (el.getAttribute('stroke') ?? el.querySelector('[stroke]')?.getAttribute('stroke')));
    const bg = await A.getByTestId('life-weather').evaluate((el) => getComputedStyle(el).backgroundColor);
    console.log(scheme, 'icon', c, 'bg', bg);
    if (c.includes(bg)) fail(`${scheme} 天氣圖示與底色相同`);
  }
  const d = diffRatio(shots.light, shots.dark);
  console.log('淺色 vs 深色 不同像素比例', d.toFixed(3));
  if (d < 0.2) fail('深色模式沒有套用');
  if (BASE) {
    for (const scheme of ['light', 'dark']) {
      const b = path.join(BASE, `life-icons-${scheme}.png`);
      if (!fs.existsSync(b)) { console.log('沒有基準', b); continue; }
      const r = diffRatio(b, shots[scheme]);
      console.log(scheme, '與基準不同像素比例', r.toFixed(4));
      if (r > 0.03) fail(`${scheme} 與基準差異過大 ${r.toFixed(4)}`);
    }
  }
  console.log('截圖：', SHOTS);
  await browser.close();
  console.log(process.exitCode ? 'life-icons e2e FAILED' : 'life-icons e2e OK');
})();
