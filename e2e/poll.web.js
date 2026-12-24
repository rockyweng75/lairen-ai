// 出席意願調查（#80 ②）：爸爸 A、媽媽 B 經中繼
//   A 發起「過年聚餐」（兩個日期選項、可複選、可帶人）→ B 收到通知並投票 → A 投票（帶 2 人）→ 統計
//   A 採用 → 行程出現在家庭計劃（參加者）→ B 收到採用通知（截止後不能回覆見單元測試）
// 用法：中繼（PORT=8787 DATA_DIR=<資料夾> RELAY_SECRET=test-secret npm run dev -w relay）與網頁版（8081）啟動後執行
//   node e2e/poll.web.js
const { chromium } = require('playwright');
const { family, until } = require('./lib/family');
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const APP = process.env.APP ?? 'http://localhost:8081';
const iso = (ms) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);

(async () => {
  const browser = await chromium.launch();
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  let errs = [];
  const d1 = iso(Date.now() + 20 * 86400000);
  const d2 = iso(Date.now() + 21 * 86400000);
  try {
    const f = await family(browser, { app: APP, relay: RELAY });
    const { A, B } = f;
    errs = f.errs;

    // A 從家庭計劃月曆進出席調查，發起
    await A.goto(`${APP}/plans`);
    await A.getByTestId('plans-polls').click();
    await A.getByTestId('polls').waitFor();
    // 助手「過年聚餐誰能來」帶入的網址：直接開發起表單，標題與第一個選項日期已填好
    await A.goto(`${APP}/polls?new=1&title=${encodeURIComponent('過年聚餐')}&date=${d1}`);
    await A.getByTestId('poll-sheet').waitFor();
    check((await A.getByTestId('poll-title').inputValue()) === '過年聚餐' && (await A.getByTestId('poll-opt-0-date').inputValue()) === d1, '從助手連結開啟時帶入標題與日期');
    await A.getByTestId('poll-opt-0').fill('晚上');
    await A.getByTestId('poll-opt-0-date').fill(d1);
    await A.getByTestId('poll-opt-0-time').fill('18:00');
    await A.getByTestId('poll-opt-1').fill('中午');
    await A.getByTestId('poll-opt-1-date').fill(d2);
    await A.getByTestId('poll-allowGuests').click();
    await A.getByTestId('poll-save').click();
    await A.getByTestId('poll-detail').waitFor();
    check(true, '發起調查並開啟詳細');

    // B：通知中心收到新的調查 → 點開投票（選第一個）
    const gotAsk = await until(async () => {
      await B.goto(`${APP}/notifications`);
      await B.getByTestId('nf-view').waitFor({ timeout: 5000 });
      return (await B.getByTestId('nf-item-新的調查「過年聚餐」').count()) === 1;
    }, 30000);
    check(gotAsk, 'B 通知中心出現「新的調查」');
    await B.getByTestId('nf-act-新的調查「過年聚餐」').click();
    await B.getByTestId('poll-detail').waitFor();
    await B.getByTestId('poll-choice-o1').click();
    await B.getByTestId('poll-vote-save').click();
    await B.getByText('已回覆「過年聚餐」參加').waitFor();

    // A：複選兩個、帶 2 人
    await A.getByTestId('poll-choice-o1').click();
    await A.getByTestId('poll-choice-o2').click();
    await A.getByTestId('poll-guests-plus').click();
    await A.getByTestId('poll-guests-plus').click();
    await A.getByTestId('poll-vote-save').click();
    await A.getByText('已回覆「過年聚餐」參加').waitFor();
    const okTally = await until(async () => {
      const t1 = await A.getByTestId('poll-people-o1').textContent();
      const t2 = await A.getByTestId('poll-people-o2').textContent();
      return t1.startsWith('4 人') && t2.startsWith('3 人');
    }, 30000);
    check(okTally, `統計：選項一 4 人、選項二 3 人（${await A.getByTestId('poll-people-o1').textContent()}／${await A.getByTestId('poll-people-o2').textContent()}）`);
    check((await A.getByTestId('poll-progress').textContent()).includes('2/2 人已回覆'), '2/2 人已回覆');

    // A 採用 → 行程
    await A.getByTestId('poll-adopt-open').click();
    await A.getByTestId('poll-adopt-save').click();
    await A.getByText('已採用並加到行程「過年聚餐」').waitFor();
    await A.getByTestId('poll-adopted').waitFor();
    await A.goto(`${APP}/plans?date=${d1}`);
    await A.getByTestId('plans-view').getByText('清單').click();
    check(await until(async () => (await A.getByTestId('plan-過年聚餐').count()) > 0, 10000), '行程出現在家庭計劃');

    // B 收到採用通知
    const gotAdopt = await until(async () => {
      await B.goto(`${APP}/notifications`);
      await B.getByTestId('nf-view').waitFor({ timeout: 5000 });
      return (await B.getByText(/「過年聚餐」定在/).count()) > 0;
    }, 30000);
    check(gotAdopt, 'B 收到採用通知');
  } catch (e) {
    fails.push(String(e).slice(0, 300));
    console.log('ERROR', String(e).slice(0, 500));
  }
  console.log('page errors:', errs.length, errs.slice(0, 3));
  await browser.close();
  if (fails.length || errs.length) { console.log('poll e2e FAILED', fails); process.exitCode = 1; } else console.log('poll e2e OK');
})();
