// 同步到手機月曆（#80 ④）網頁版：沒有手機月曆 → 顯示說明並匯出 .ics
//   新增紀念日 → 家庭計劃月曆頁首「同步到手機月曆」→ 匯出 .ics → 檔案含 VEVENT、RRULE、紀念日
// 用法：網頁版（8081）啟動後執行 node e2e/calendar-sync.web.js
const { chromium } = require('playwright');
const fs = require('fs');
const { acceptConsent } = require('./lib/consent');
const APP = process.env.APP ?? 'http://localhost:8081';
const iso = (d) => new Date(Date.now() + 8 * 3600000 + d * 86400000).toISOString().slice(0, 10);

(async () => {
  const browser = await chromium.launch();
  const fails = [];
  const errs = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, acceptDownloads: true });
  const A = await ctx.newPage();
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  try {
    await A.goto(`${APP}/`);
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

    // 紀念日
    await A.goto(`${APP}/anniversaries`);
    await A.getByTestId('anniv-add').click();
    await A.getByTestId('anniv-name').fill('結婚紀念日');
    await A.getByTestId('anniv-kind-Wedding').click();
    const d = iso(10);
    await A.getByTestId('anniv-month').fill(String(Number(d.slice(5, 7))));
    await A.getByTestId('anniv-day').fill(String(Number(d.slice(8, 10))));
    await A.getByTestId('anniv-year').fill('2011');
    await A.getByTestId('anniv-save').click();
    await A.getByText('已新增「結婚紀念日」').waitFor();

    // 匯出
    await A.goto(`${APP}/plans`);
    await A.getByTestId('plans-calendar-sync').click();
    await A.getByTestId('calendar-sync').waitFor();
    check(await A.getByTestId('cal-web-notice').count() === 1, '網頁版顯示「改為匯出 .ics」說明');
    const [dl] = await Promise.all([A.waitForEvent('download'), A.getByTestId('cal-export').click()]);
    const file = await dl.path();
    const text = fs.readFileSync(file, 'utf8');
    check(dl.suggestedFilename() === 'lairen-family.ics', `檔名 ${dl.suggestedFilename()}`);
    check(text.startsWith('BEGIN:VCALENDAR') && text.includes('END:VCALENDAR'), 'VCALENDAR 格式');
    check(/SUMMARY:結婚紀念日（第 \d+ 年）/.test(text), '含紀念日（第幾年）');
    check(text.includes(`DTSTART;VALUE=DATE:${d.replace(/-/g, '')}`), '紀念日整天日期正確');
    await A.getByText(/已匯出 \d+ 個行程/).waitFor();
  } catch (e) {
    fails.push(String(e).slice(0, 300));
    console.log('ERROR', String(e).slice(0, 500));
  }
  console.log('page errors:', errs.length, errs.slice(0, 3));
  await browser.close();
  if (fails.length || errs.length) { console.log('calendar-sync e2e FAILED', fails); process.exitCode = 1; } else console.log('calendar-sync e2e OK');
})();
