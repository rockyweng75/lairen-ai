// 用餐確認（#80 ①）：爸爸 A、媽媽 B 經中繼
//   A（管理者）設定掌廚＝媽媽 → A 回覆吃、B 回覆晚到 20:30 → B（掌廚）看到「準備 2 人份、1 份留到 20:30」
//   今天頁卡片人數；設定習慣；復原回覆；平日晚餐／假日三餐設定；臨時統計（A 發起飲料 → B 回覆珍奶 ×2 → A 看到合併清單）
// 用法：中繼（PORT=8787 DATA_DIR=<資料夾> RELAY_SECRET=test-secret npm run dev -w relay）與網頁版（8081）啟動後執行
//   node e2e/meal.web.js
const { chromium } = require('playwright');
const { family, until } = require('./lib/family');
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const APP = process.env.APP ?? 'http://localhost:8081';

(async () => {
  const browser = await chromium.launch();
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  let errs = [];
  try {
    const f = await family(browser, { app: APP, relay: RELAY });
    const { A, B } = f;
    errs = f.errs;

    // A：掌廚設成媽媽
    await A.goto(`${APP}/plans/meals`);
    await A.getByTestId('meals').waitFor();
    check(await until(async () => (await A.getByTestId('meal-row-媽媽').count()) === 1), '成員列出現媽媽');
    await A.getByTestId('meal-settings-open').click();
    await A.getByTestId('meal-cook-媽媽').click();
    await A.getByTestId('meal-settings-save').click();
    await A.getByText('已更新用餐設定').waitFor();
    // A 回覆吃
    await A.getByTestId('meal-爸爸-Eat').click();
    await A.getByText(/已回覆.*吃/).first().waitFor();
    check((await A.getByTestId('meal-count-Eat').textContent()).includes('1'), 'A 看到吃 1 人');

    // B 回覆晚到 20:30
    await B.goto(`${APP}/plans/meals`);
    await B.getByTestId('meals').waitFor();
    await B.getByTestId('meal-媽媽-Late').click();
    await B.getByTestId('meal-late-20:30').click();
    await B.getByTestId('meal-late-save').click();
    await B.getByText(/已回覆.*晚到 20:30/).first().waitFor();

    // B 是掌廚：等同步到 A 的回覆後看到份量
    const okCook = await until(async () => {
      await B.goto(`${APP}/plans/meals`);
      await B.getByTestId('meal-cook-line').waitFor({ timeout: 5000 });
      return (await B.getByTestId('meal-cook-line').textContent()).startsWith('準備 2 人份、1 份留到 20:30');
    }, 30000);
    check(okCook, `掌廚看到「準備 2 人份、1 份留到 20:30」：${await B.getByTestId('meal-cook-line').textContent().catch(() => '')}`);

    // A 的今天頁卡片
    const okHome = await until(async () => {
      await A.goto(`${APP}/home`);
      await A.getByTestId('home-meal-counts').waitFor({ timeout: 5000 });
      return (await A.getByTestId('home-meal-counts').textContent()).includes('吃 1・晚到 1');
    }, 30000);
    check(okHome, `今天頁卡片人數：${await A.getByTestId('home-meal-counts').textContent().catch(() => '')}`);
    // A 不是掌廚 → 沒有份量文字
    check(await A.getByTestId('home-meal-cook').count() === 0, '非掌廚的今天頁不顯示份量');

    // 今天頁一鍵改成不吃，再復原
    await A.getByTestId('home-meal-Skip').click();
    await A.getByText(/已回覆.*不吃/).first().waitFor();
    check((await A.getByTestId('home-meal-counts').textContent()).includes('不吃 1'), '今天頁一鍵改成不吃');
    await A.getByText('復原').first().click();
    check(await until(async () => (await A.getByTestId('home-meal-counts').textContent()).includes('吃 1・晚到 1・不吃 0'), 5000), '復原回到吃');

    // 習慣：設定週一到週日晚餐晚到 21:00 的其中一天
    await A.goto(`${APP}/plans/meals`);
    await A.getByTestId('meal-habit-open').click();
    await A.getByTestId('habit-2-Dinner-Late').click();
    await A.getByTestId('habit-2-Dinner-at-21:00').click();
    await A.getByTestId('meal-habit-save').click();
    await A.getByText('已更新我的用餐習慣').waitFor();
    check((await A.getByTestId('meal-habit').textContent()).includes('週二晚餐晚到 21:00'), '習慣顯示週二晚餐晚到 21:00');

    // 平日只統計晚餐、假日三餐：設定表單出現早餐、午餐截止時間
    await A.getByTestId('meal-settings-open').click();
    for (const m of ['Breakfast', 'Lunch']) await A.getByTestId(`meal-set-h-${m}`).click();
    check(await A.getByTestId('meal-set-cutoff-Breakfast').isVisible(), '假日選早餐後出現早餐截止時間');
    await A.getByTestId('meal-settings-save').click();
    await A.getByText('已更新用餐設定').waitFor();

    // 臨時統計：A 發起飲料
    await A.getByTestId('round-new').click();
    await A.getByTestId('round-deadline').fill('23:59');
    await A.getByTestId('round-note').fill('五十嵐');
    await A.getByTestId('round-create').click();
    await A.getByText(/已發起「要訂飲料嗎？」/).waitFor();
    // B 回覆珍奶半糖少冰 ×2
    const okRound = await until(async () => {
      await B.goto(`${APP}/plans/meals`);
      await B.getByTestId('meal-rounds').waitFor({ timeout: 5000 });
      return (await B.getByTestId('round-want-要訂飲料嗎？').count()) === 1;
    }, 30000);
    check(okRound, 'B 看到臨時統計');
    await B.getByTestId('round-want-要訂飲料嗎？').click();
    await B.getByTestId('round-item').fill('珍奶半糖少冰');
    await B.getByTestId('round-qty-plus').click();
    await B.getByTestId('round-want-save').click();
    await B.getByText(/已回覆要：珍奶半糖少冰 ×2/).waitFor();
    const okSum = await until(async () => {
      await A.goto(`${APP}/plans/meals`);
      await A.getByTestId('round-sum-要訂飲料嗎？').waitFor({ timeout: 5000 });
      return (await A.getByTestId('round-sum-要訂飲料嗎？').textContent()).includes('共 2 份');
    }, 30000);
    check(okSum, `A 看到合併：${await A.getByTestId('round-sum-要訂飲料嗎？').textContent().catch(() => '')}`);
    check(await A.getByText('珍奶半糖少冰 ×2（媽媽）').isVisible(), 'A 看到訂購清單品項');
  } catch (e) {
    fails.push(String(e).slice(0, 300));
    console.log('ERROR', String(e).slice(0, 500));
  }
  console.log('page errors:', errs.length, errs.slice(0, 3));
  await browser.close();
  if (fails.length || errs.length) { console.log('meal e2e FAILED', fails); process.exitCode = 1; } else console.log('meal e2e OK');
})();
