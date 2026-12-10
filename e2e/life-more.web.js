const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { acceptConsent } = require('./lib/consent');
// 用法：網頁版（8081）啟動後執行 node e2e/life-more.web.js <截圖資料夾>
// issue #49：攔截模擬各 API → 今天頁出現中獎卡 → 點開到採購紀錄的中獎發票 → 已領獎記收入；
// 回收警示 → 標記丟棄；停班課公告 → 橫幅 → 縣市列表 → 防災物品加採購清單、當天預約改期
const SHOTS = process.argv[2] ?? '.';
const FX = path.join(__dirname, '../packages/shared/test/fixtures/life');
const fx = (n) => fs.readFileSync(path.join(FX, n), 'utf8');
const hex = (n) => n.toString(16).toUpperCase().padStart(8, '0');
// 發票左側 QR：115/08/12，號碼 AB00000444（115 年 7–8 月六獎）
const left = (number, items) => {
  const total = items.reduce((n, [, q, p]) => n + q * p, 0);
  return `${number}1150812${'5678'}${hex(Math.round(total / 1.05))}${hex(total)}00000000${'22555003'}${'B'.repeat(24)}:**********:${items.length}:${items.length}:1:` + items.map(([n, q, p]) => `${n}:${q}:${p}`).join(':');
};
const tpDate = (o = 0) => new Date(Date.now() + 8 * 3600000 + o * 86400000).toISOString().slice(0, 10);

function forecast() {
  const days = Array.from({ length: 7 }, (_, i) => tpDate(i));
  const time = []; const H = { temperature_2m: [], apparent_temperature: [], precipitation_probability: [], precipitation: [], relative_humidity_2m: [], weather_code: [], wind_gusts_10m: [] };
  days.forEach((d) => { for (let h = 0; h < 24; h++) { time.push(`${d}T${String(h).padStart(2, '0')}:00`); H.temperature_2m.push(22); H.apparent_temperature.push(22); H.precipitation_probability.push(30); H.precipitation.push(0); H.relative_humidity_2m.push(75); H.weather_code.push(3); H.wind_gusts_10m.push(6); } });
  return JSON.stringify({ hourly: { time, ...H }, daily: { time: days, weather_code: days.map(() => 3), temperature_2m_max: days.map(() => 25), temperature_2m_min: days.map(() => 19), precipitation_probability_max: days.map(() => 30), precipitation_sum: days.map(() => 2), wind_gusts_10m_max: days.map(() => 7) } });
}
function air() {
  const time = []; const us_aqi = []; const pm2_5 = [];
  for (let i = 0; i < 5; i++) for (let h = 0; h < 24; h++) { time.push(`${tpDate(i)}T${String(h).padStart(2, '0')}:00`); us_aqi.push(42); pm2_5.push(10); }
  return JSON.stringify({ hourly: { time, us_aqi, pm2_5 } });
}
const recall = JSON.stringify([{ 標題名稱: '回收部分「潔淨牌」洗碗精產品，因防腐劑超量', 內容: '請停止使用', 附檔: 'https://www.fda.gov.tw/TC/x', 更新日期: tpDate().replace(/-/g, '/') }]);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  const errs = [];
  const calls = {};
  A.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', String(e).slice(0, 200)); });
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  const route = (pattern, name, body, type = 'application/json') => ctx.route(pattern, (r) => { calls[name] = (calls[name] ?? 0) + 1; r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': type }, body: typeof body === 'function' ? body() : body }); });
  await route('https://api.open-meteo.com/**', 'weather', forecast);
  await route('https://air-quality-api.open-meteo.com/**', 'air', air);
  await route('https://invoice.etax.nat.gov.tw/**', 'invoice', fx('invoice.xml'), 'application/xml');
  await route('https://data.gov.tw/**', 'calendarMeta', fx('datagov-14718.json'));
  await route('https://www.dgpa.gov.tw/FileConversion**', 'calendarCsv', fx('dgpa-calendar-115.csv'), 'text/csv');
  await route('https://www.dgpa.gov.tw/typh/**', 'suspension', fx('dgpa-nds-active.html'), 'text/html');
  await route('https://data.fda.gov.tw/**', 'recall', recall);
  await route('https://vipmbr.cpc.com.tw/**', 'oil', fx('cpc-sixtypeoillistprice.json'));

  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('媽媽');
  await A.getByTestId('name-next').click();
  await A.getByTestId('module-life').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('space-儲藏室').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-next').click(); // 預設含洗碗精
  await A.getByTestId('onboarding-card').waitFor();

  // 掃發票：洗碗精補充包 → 套用建議（入庫洗碗精）
  await A.getByTestId('home-scan').click();
  await A.getByTestId('scan-input').fill(left('AB00000444', [['洗碗精補充包800g', 1, 89]]));
  await A.getByTestId('scan-submit').click();
  await A.getByTestId('invoice-head').waitFor();
  await A.getByTestId('invoice-apply-all').click();
  await A.getByTestId('invoice-save').click();
  await A.waitForURL(/purchase\//);

  // 今天的預約採購（之後從停班課頁改期）
  await A.goto('http://localhost:8081/shopping');
  await A.getByTestId('shop-input').fill('雞蛋');
  await A.getByTestId('shop-add').click();
  await A.getByTestId('trip-open').click();
  await A.getByTestId('trip-day-today').click();
  await A.getByTestId('trip-save').click();
  await A.getByTestId('trip-banner').waitFor();

  // issue 64：空品分類預設關閉，先到「自訂」打開
  await A.goto('http://localhost:8081/life');
  await A.getByTestId('tab-customize').click();
  await A.getByTestId('cat-on-air').click();
  await A.waitForTimeout(300);
  // 今天頁：停班課橫幅、中獎卡、回收警示
  await A.goto('http://localhost:8081/life');
  await A.getByTestId('life-invoice-card').waitFor({ timeout: 15000 });
  const card = await A.getByTestId('life-invoice-card').textContent();
  console.log('invoice card:', card);
  if (!card.includes('中了 1 張') || !card.includes('$200')) fail('中獎卡不對');
  console.log('banner:', (await A.getByTestId('life-suspension-banner').textContent()).slice(0, 60));
  console.log('aqi:', await A.getByTestId('life-aqi').textContent());
  // 食品回收已暫停（資料集為 12 MB 以上壓縮檔），今天頁不應出現回收警示
  if (await A.locator('[data-testid^="life-recall-"]').count()) fail('回收暫停後不應顯示回收警示');
  await shot('lm1-today');

  // 中獎卡 → 發票對獎 → 點中獎發票到採購紀錄（標示中獎）→ 回來標記已領獎
  await A.getByTestId('life-invoice-card').click();
  await A.getByTestId('win-AB00000444').waitFor();
  await shot('lm2-invoice');
  await A.getByTestId('win-AB00000444').click();
  await A.waitForURL(/purchase\//);
  await A.getByText('中獎・六獎 NT$ 200').or(A.getByText(/中獎・六獎/)).first().waitFor();
  console.log('purchase badge ok');
  await A.goBack();
  await A.getByTestId('invoice-claim').click();
  await A.getByTestId('invoice-claim-confirm').click();
  await A.getByText(/家計簿記一筆收入 \$200/).waitFor();
  await A.goto('http://localhost:8081/ledger');
  await A.getByText(/統一發票中獎/).first().waitFor({ timeout: 10000 });
  console.log('ledger income ok');

  await A.goto('http://localhost:8081/life');

  // 停班課：橫幅 → 縣市列表 → 防災物品加採購清單 → 當天預約改期
  await A.getByTestId('life-suspension-banner').click();
  await A.getByTestId('suspension-list').waitFor();
  const first = await A.locator('[data-testid^="county-"]').first().textContent();
  console.log('first county:', first.slice(0, 30), '| counties:', await A.locator('[data-testid^="county-"]').count());
  if (!first.startsWith('基隆市停班停課')) fail('停班停課排序不對');
  await shot('lm4-suspension');
  await A.getByTestId('sus-supplies').click();
  await A.getByTestId('life-tip-confirm').click();
  await A.getByText(/已加入 \d 項到採購清單/).waitFor();
  const move = A.locator('[data-testid^="sus-move-"]').first();
  await move.click();
  await A.getByTestId('life-tip-sheet').waitFor();
  await A.getByTestId('life-tip-confirm').click();
  await A.getByText(/^已改到/).first().waitFor();
  const left2 = await A.locator('[data-testid^="sus-move-"]').count();
  console.log('today events after move:', left2);

  console.log('requests:', JSON.stringify(calls));
  for (const k of ['invoice', 'recall', 'calendarCsv']) if ((calls[k] ?? 0) > 1) fail(`${k} 應只請求 1 次`);
  console.log('page errors:', errs.length);
  if (errs.length) process.exitCode = 1;
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
