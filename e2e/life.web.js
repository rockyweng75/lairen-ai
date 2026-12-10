const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { acceptConsent } = require('./lib/consent');
// 用法：網頁版（8081）啟動後執行 node e2e/life.web.js <截圖資料夾>
// issue #46：以攔截模擬 Open-Meteo、TDX、中油 → 不填任何金鑰 → 今天頁（天氣、油價卡）→ 降雨提醒改期 → 車班頁（沒金鑰提示）
const SHOTS = process.argv[2] ?? '.';
const FX = path.join(__dirname, '../packages/shared/test/fixtures/life');

const tpDate = (offset = 0) => new Date(Date.now() + 8 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
const tp = new Date(Date.now() + 8 * 3600000);
const satOffset = (6 - tp.getUTCDay() + 7) % 7;
const sat = tpDate(satOffset);

/** 以今天為起點的 9 天預報：最近週六降雨 80%，其他 10% */
function forecast() {
  const days = Array.from({ length: 9 }, (_, i) => tpDate(i));
  const rp = days.map((d) => (d === sat ? 80 : 10));
  const time = []; const H = { temperature_2m: [], apparent_temperature: [], precipitation_probability: [], precipitation: [], relative_humidity_2m: [], weather_code: [], wind_gusts_10m: [] };
  days.forEach((d, i) => { for (let h = 0; h < 24; h++) { time.push(`${d}T${String(h).padStart(2, '0')}:00`); H.temperature_2m.push(20 + (h > 8 && h < 17 ? 4 : 0)); H.apparent_temperature.push(21); H.precipitation_probability.push(rp[i]); H.precipitation.push(0); H.relative_humidity_2m.push(75); H.weather_code.push(rp[i] > 50 ? 61 : 2); H.wind_gusts_10m.push(5); } });
  return JSON.stringify({ timezone: 'Asia/Taipei', hourly: { time, ...H }, daily: { time: days, weather_code: rp.map((p) => (p > 50 ? 61 : 2)), temperature_2m_max: days.map(() => 24), temperature_2m_min: days.map(() => 18), precipitation_probability_max: rp, precipitation_sum: rp.map(() => 1), wind_gusts_10m_max: days.map(() => 6), sunrise: days.map((d) => `${d}T06:30`), sunset: days.map((d) => `${d}T17:10`) } });
}
/** 台鐵：05:00–23:00 每小時一班臺北 → 新竹 */
function tra() {
  const TrainTimetables = [];
  for (let h = 5; h <= 23; h++) TrainTimetables.push({ TrainInfo: { TrainNo: String(100 + h), TrainTypeName: { Zh_tw: h % 2 ? '自強(3000)' : '區間快' } }, StopTimes: [{ StationID: '1000', DepartureTime: `${String(h).padStart(2, '0')}:10` }, { StationID: '1210', ArrivalTime: `${String(h + 1).padStart(2, '0')}:15` }] });
  return JSON.stringify({ TrainDate: tpDate(), TrainTimetables });
}
function cpc() {
  const monday = tpDate(((8 - tp.getUTCDay()) % 7) || 7);
  return JSON.stringify(JSON.parse(fs.readFileSync(path.join(FX, 'cpc-sixtypeoillistprice.json'), 'utf8')).map((r) => ({ ...r, 牌價生效日期: monday.replace(/-/g, '/') })));
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  const errs = [];
  const calls = { meteo: 0, tra: 0, cpc: 0, auth: 0, other: [] };
  A.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', String(e).slice(0, 200)); });
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  const ok = (body) => ({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body });
  await ctx.route('https://api.open-meteo.com/**', (r) => { calls.meteo++; r.fulfill(ok(forecast())); });
  await ctx.route('https://tdx.transportdata.tw/**', (r) => {
    if (r.request().headers().authorization) calls.auth++;
    if (r.request().url().includes('/TRA/')) { calls.tra++; return r.fulfill(ok(tra())); }
    calls.other.push(r.request().url()); return r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
  });
  await ctx.route('https://vipmbr.cpc.com.tw/**', (r) => { calls.cpc++; r.fulfill(ok(cpc())); });

  await A.goto('http://localhost:8081/');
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
  console.log('life module before open — requests:', calls.meteo + calls.tra + calls.cpc);

  // 預約最近週六採購（之後會被降雨提醒）
  await A.goto('http://localhost:8081/shopping');
  await A.getByTestId('shop-input').fill('雞蛋');
  await A.getByTestId('shop-add').click();
  await A.getByTestId('shop-雞蛋').waitFor();
  await A.getByTestId('trip-open').click();
  await A.getByTestId('trip-day-sat').click();
  await A.getByTestId('trip-save').click();
  await A.getByTestId('trip-banner').waitFor();

  // 設定：新增台鐵常用路線（不填任何金鑰）
  await A.goto('http://localhost:8081/life/settings?tab=transit');
  await A.getByTestId('life-settings').waitFor();
  await A.getByTestId('rail-add').click();
  // 車班改版：先搜尋站名再點選（起站 → 自動切到迄站）
  await A.getByTestId('rail-search').fill('臺北');
  await A.getByTestId('station-臺北').first().click();
  await A.getByTestId('rail-search').fill('新竹');
  await A.getByTestId('station-新竹').first().click();
  await A.getByTestId('rail-save').click();
  await A.getByText('已新增路線').waitFor();

  // 今天：天氣、油價卡、和你家有關
  await A.goto('http://localhost:8081/life');
  await A.getByTestId('life-temp').waitFor({ timeout: 15000 });
  console.log('temp:', await A.getByTestId('life-temp').textContent());
  await A.getByTestId('oil-95').waitFor({ timeout: 10000 });
  const oil95 = await A.getByTestId('oil-95').textContent();
  console.log('oil 95:', oil95);
  if (!oil95.includes('29.3')) fail('油價卡沒有 95 牌價');
  await A.getByTestId('life-tip-rain').waitFor({ timeout: 10000 });
  const tipText = await A.getByTestId('life-tip-rain').textContent();
  console.log('rain tip:', tipText);
  if (!tipText.includes('降雨 80%')) fail('降雨提醒不對');
  // issue 100：卡片底部資料來源列；Open-Meteo 附 CC BY 標示（issue 64 起空品預設關閉，CAMS 標示只在開空品時出現）
  const wsrc = await A.getByTestId('life-weather-source').textContent();
  console.log('weather source:', wsrc);
  if (!/資料來源：Open-Meteo.*\d\d:\d\d 更新/.test(wsrc) || !wsrc.includes('Weather data by Open-Meteo.com') || wsrc.includes('Copernicus')) fail('天氣卡資料來源列不對（空品關閉時不應有 CAMS 標示）');
  const osrc = await A.getByTestId('life-oil-source').textContent();
  if (!/資料來源：台灣中油・.*起生效/.test(osrc)) fail(`油價卡沒有資料來源列：${osrc}`);
  await shot('life1-today');

  // issue 64-A：日出日落、節氣卡 → 節氣頁；自訂分類（關掉油價 → 分類列與今天頁都不見）
  const sun = await A.getByTestId('life-sun').textContent();
  console.log('sun:', sun);
  if (!/日出 \d\d:\d\d・日落 \d\d:\d\d/.test(sun)) fail('沒有日出日落');
  const term = await A.getByTestId('life-almanac-term').textContent();
  console.log('almanac:', term);
  await A.getByTestId('tab-almanac').click();
  await A.getByTestId('life-almanac-page').waitFor();
  if (!(await A.getByTestId('almanac-terms').textContent()).includes('冬至')) fail('節氣頁沒有二十四節氣');
  await shot('life1b-almanac');
  await A.getByTestId('tab-customize').click();
  await A.getByTestId('cards-sheet').waitFor();
  await A.getByTestId('cat-on-oil').click();
  await A.waitForTimeout(500);
  await shot('life1c-customize');
  await A.keyboard.press('Escape');
  await A.goto('http://localhost:8081/life');
  await A.getByTestId('life-temp').waitFor({ timeout: 15000 });
  await A.waitForTimeout(500);
  if (await A.getByTestId('tab-oil').count() || await A.getByTestId('oil-95').count()) fail('關掉油價分類後不應顯示');
  await A.getByTestId('tab-customize').click();
  await A.getByTestId('cat-on-oil').click();
  await A.waitForTimeout(300);
  await A.goto('http://localhost:8081/life');
  await A.getByTestId('oil-95').waitFor({ timeout: 10000 });

  // 降雨提醒 → 確認面板 → 改期（按了才寫入）→ 提示列可復原
  await A.getByTestId('life-tip-rain').click();
  await A.getByTestId('life-tip-sheet').waitFor();
  await A.waitForTimeout(500);
  await shot('life2-reschedule');
  await A.getByTestId('life-tip-confirm').click();
  await A.getByText(/^已改到/).first().waitFor();
  await A.waitForTimeout(300);
  const after = await A.getByTestId('life-tip-rain').count();
  console.log('rain tip after reschedule:', after);
  if (after) fail('改期後降雨提醒還在');

  // 車班：沒填 TDX 金鑰（車班改版後時刻表需要金鑰或訂閱）→ 顯示路線與「需要金鑰」提示，不發請求
  // issue 64：車班分類需要 TDX 金鑰，沒填時分類列不出現；直接開車班頁仍顯示路線與提示
  if (await A.getByTestId('tab-rail').count()) fail('沒有 TDX 金鑰時分類列不應有車班');
  await A.goto('http://localhost:8081/life/transit');
  await A.getByTestId('life-transit').waitFor();
  await A.locator('[data-testid^="rail-"]').first().waitFor();
  const rail = await A.locator('[data-testid^="rail-"]').first().textContent();
  console.log('rail:', rail.slice(0, 80));
  if (!rail.includes('臺北 → 新竹') || !rail.includes('需要金鑰')) fail('沒有金鑰時應顯示路線與需要金鑰提示');
  await shot('life3-transit');

  // 設定頁：今天已用請求次數；油價走勢頁
  await A.getByTestId('tab-settings').click();
  await A.getByTestId('life-settings-tab-sources').click();
  // 設定頁重構後：用量改在「資料來源」清單（每列含狀態與今天用量）
  await A.getByTestId('life-sources').waitFor();
  const sources = await A.locator('[data-testid^="source-"]').allTextContents();
  console.log('sources:', sources.map((x) => x.slice(0, 40)).join(' | '));
  if (!sources.length) fail('資料來源清單是空的');
  await A.goto('http://localhost:8081/life/oil');
  await A.getByTestId('oil-price').waitFor();
  console.log('oil page:', await A.getByTestId('oil-price').textContent());

  console.log('requests:', JSON.stringify(calls));
  if (calls.meteo !== 1) fail(`天氣請求應為 1 次（TTL 內用快取），實際 ${calls.meteo}`);
  // 車班改版：沒填 TDX 金鑰時不呼叫 TDX
  if (calls.tra !== 0) fail(`沒有 TDX 金鑰時台鐵請求應為 0 次，實際 ${calls.tra}`);
  // 油價：今天頁牌價 1 次＋走勢頁歷史 1 次
  if (calls.cpc > 2) fail(`油價請求應不超過 2 次，實際 ${calls.cpc}`);
  if (calls.auth) fail('免金鑰模式不應帶權杖');
  console.log('page errors:', errs.length);
  if (errs.length) process.exitCode = 1;
  await browser.close();
})();
