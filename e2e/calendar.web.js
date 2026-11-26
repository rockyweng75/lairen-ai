const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
// 用法：網頁版（8081，建議 expo export 的 dist）啟動後執行 node e2e/calendar.web.js <截圖資料夾>
// issue #83：不開生活資訊 → 攔截模擬辦公日曆（本月第一個週五國定假日＋週末＝連假、最後一個週六補班）→
// 月曆格子看得到行程與待辦標題、多天跨格色條、長按新增；國定假日名稱與假日色、補班一般色＋「補班」；連假提示；切換清單；深色模式
const SHOTS = process.argv[2] ?? '.';
const tp = (ms = Date.now()) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
const today = tp();
const year = Number(today.slice(0, 4));
const month = today.slice(0, 7);
const add = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const wd = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const monthDays = []; for (let d = `${month}-01`; d.startsWith(month); d = add(d, 1)) monthDays.push(d);
const HOLIDAY = monthDays.find((d) => wd(d) === 5); // 第一個週五
const MAKEUP = [...monthDays].reverse().find((d) => wd(d) === 6); // 最後一個週六
const WEEKEND = monthDays.find((d) => wd(d) === 0 && d !== add(HOLIDAY, 2)); // 一般週日

function csv() {
  const rows = ['西元日期,星期,是否放假,備註'];
  for (let d = `${year}-01-01`; d.startsWith(String(year)); d = add(d, 1)) {
    const w = wd(d);
    const off = d === HOLIDAY || ((w === 0 || w === 6) && d !== MAKEUP);
    rows.push(`${d.replace(/-/g, '')},${'日一二三四五六'[w]},${off ? 2 : 0},${d === HOLIDAY ? '測試紀念日' : d === MAKEUP ? '補行上班' : ''}`);
  }
  return '﻿' + rows.join('\r\n');
}
const meta = JSON.stringify({ success: true, result: { distribution: [{ resourceDescription: `${year - 1911}年中華民國政府行政機關辦公日曆表`, resourceFormat: 'CSV', resourceDownloadUrl: `https://www.dgpa.gov.tw/FileConversion?filename=${year - 1911}.csv` }] } });

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  const errs = [];
  const calls = { meta: 0, csv: 0, other: [] };
  A.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', String(e).slice(0, 200)); });
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  const ok = (body, type = 'application/json') => ({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': type }, body });
  await ctx.route('https://data.gov.tw/**', (r) => { calls.meta++; r.fulfill(ok(meta)); });
  await ctx.route('https://www.dgpa.gov.tw/**', (r) => {
    if (r.request().url().includes('FileConversion')) { calls.csv++; return r.fulfill(ok(csv(), 'text/csv')); }
    calls.other.push(r.request().url()); return r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
  });
  for (const host of ['https://api.open-meteo.com/**', 'https://air-quality-api.open-meteo.com/**', 'https://invoice.etax.nat.gov.tw/**', 'https://vipmbr.cpc.com.tw/**', 'https://data.fda.gov.tw/**']) {
    await ctx.route(host, (r) => { calls.other.push(r.request().url()); r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' }); });
  }
  const color = (id) => A.getByTestId(id).evaluate((e) => getComputedStyle(e).color);

  // 預設模組（不開生活資訊）
  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-skip').click();
  await A.getByTestId('home-scan').waitFor();

  await A.goto('http://localhost:8081/plans');
  await A.getByTestId('cal-month').waitFor();
  // 辦公日曆：生活資訊沒開也會抓
  await A.getByTestId(`cal-label-${HOLIDAY}`).waitFor({ timeout: 15000 });
  const hLabel = await A.getByTestId(`cal-label-${HOLIDAY}`).textContent();
  console.log('holiday', HOLIDAY, hLabel, await color(`cal-num-${HOLIDAY}`), '| makeup', MAKEUP, await A.getByTestId(`cal-label-${MAKEUP}`).textContent(), await color(`cal-num-${MAKEUP}`));
  if (hLabel !== '測試紀念日') fail('國定假日名稱');
  if ((await color(`cal-num-${HOLIDAY}`)) !== 'rgb(192, 38, 27)') fail('國定假日應用假日色');
  if ((await color(`cal-num-${WEEKEND}`)) !== 'rgb(192, 38, 27)' && WEEKEND !== today) fail('週日應用假日色');
  if ((await A.getByTestId(`cal-label-${MAKEUP}`).textContent()) !== '補班') fail('補班標示');
  if (MAKEUP !== today && (await color(`cal-num-${MAKEUP}`)) === 'rgb(192, 38, 27)') fail('補班日不應用假日色');
  if (!(await A.getByTestId(`cal-off-${HOLIDAY}`).count())) fail('放假日格子淡底');
  if (await A.getByTestId(`cal-off-${MAKEUP}`).count()) fail('補班日不應有假日淡底');
  if ((await color('cal-week-0')) !== 'rgb(192, 38, 27)' || (await color('cal-week-6')) !== 'rgb(192, 38, 27)') fail('星期列日、六應用假日色');
  if ((await color('cal-week-1')) === 'rgb(192, 38, 27)') fail('星期一不應用假日色');
  const hint = await A.getByTestId('cal-long-holiday').first().textContent();
  console.log('long holiday:', hint);
  if (!/連假 3 天/.test(hint)) fail('連假提示');
  if (await A.getByTestId('cal-holiday-stale').count()) fail('有資料時不應顯示「假日資料未更新」');

  // 兩筆行程（其中一筆多天）＋一筆待辦
  await A.getByTestId(`cal-${today}`).click();
  await A.getByTestId('plan-add').click();
  await A.getByTestId('plan-title').fill('家庭聚餐');
  await A.getByTestId('plan-save').click();
  await A.getByTestId('plan-家庭聚餐').waitFor();
  // 長按格子：直接新增那天的行程（多天：國定假日起 3 天）；等底部面板關閉動畫結束
  await A.getByTestId('plan-title').waitFor({ state: 'detached' });
  const cell = await A.getByTestId(`cal-${HOLIDAY}`).boundingBox();
  await A.mouse.move(cell.x + cell.width / 2, cell.y + 10);
  await A.mouse.down();
  await A.waitForTimeout(800);
  await A.mouse.up();
  await A.getByTestId('plan-title').waitFor();
  const start = await A.getByTestId('plan-start').inputValue();
  console.log('long-press start date:', start);
  if (start !== HOLIDAY) fail('長按應帶入那天');
  await A.getByTestId('plan-title').fill('露營');
  await A.getByTestId('plan-end').fill(add(HOLIDAY, 2));
  await A.getByTestId('plan-save').click();
  await A.getByTestId('plan-露營').waitFor();
  await A.getByTestId(`cal-${today}`).click();
  await A.getByTestId('plan-add').click();
  await A.getByTestId('plan-kind-Todo').click();
  await A.getByTestId('plan-title').fill('繳水費');
  await A.getByTestId('plan-save').click();
  await A.getByTestId('plan-繳水費').waitFor();
  await A.getByTestId('plan-title').waitFor({ state: 'detached' });
  const grid = await A.getByTestId('cal-grid').textContent();
  for (const k of ['家庭聚餐', '露營', '繳水費']) if (!grid.includes(k)) fail(`月曆格子看不到「${k}」`);
  const camp = await A.getByTestId(`cal-seg-${HOLIDAY}-露營`).first().boundingBox();
  console.log('camp bar width / cell width:', Math.round(camp.width), Math.round(cell.width));
  if (camp.width < cell.width * 1.5) fail('多天行程應跨格');
  await shot('cal1-month-light');

  // 清單
  await A.getByTestId('plans-view-list').click();
  await A.getByTestId('plans-list').waitFor();
  const list = await A.getByTestId('plans-list').textContent();
  for (const k of ['家庭聚餐', '露營', '繳水費']) if (!list.includes(k)) fail(`清單看不到「${k}」`);
  const head = await A.getByTestId(`list-day-${HOLIDAY}`).textContent();
  console.log('list header:', head);
  if (!head.includes('測試紀念日')) fail('清單日期標題應標示假日');
  await shot('cal2-list-light');
  await A.getByTestId('plans-view-month').click();

  // 深色模式：假日色對比
  await A.emulateMedia({ colorScheme: 'dark' });
  await A.waitForTimeout(300);
  console.log('dark holiday color:', await color(`cal-num-${HOLIDAY}`));
  if ((await color(`cal-num-${HOLIDAY}`)) !== 'rgb(255, 143, 128)') fail('深色假日色');
  await shot('cal3-month-dark');
  await A.emulateMedia({ colorScheme: 'light' });

  // 沒有資料的年度：只把週末當假日、顯示未更新
  for (let i = 0; i < 12; i++) await A.getByLabel('上個月').click();
  await A.getByTestId('cal-holiday-stale').waitFor();
  console.log('previous year stale ok');

  console.log('requests:', JSON.stringify(calls));
  if (calls.csv !== 1) fail('辦公日曆 CSV 應只請求 1 次');
  if (calls.other.length) fail(`生活資訊沒開不應查其他來源：${calls.other.join(', ')}`);
  console.log('page errors:', errs.length);
  if (errs.length) process.exitCode = 1;
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
