// 家庭訊息（issue 104-A）：爸爸 A、媽媽 B 經中繼
//   A 傳全家訊息 → B 首頁未讀、看到訊息 → A 看到「已讀 1」→ B 私訊爸爸 → A 解開看到；長按收回、復原
// 用法：中繼（PORT=8787 DATA_DIR=<資料夾> RELAY_SECRET=test-secret npm run dev -w relay）與網頁版（8081）啟動後執行
//   node e2e/messages.web.js [截圖資料夾]
const { chromium } = require('playwright');
const { family, until } = require('./lib/family');
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const APP = process.env.APP ?? 'http://localhost:8081';
const SHOTS = process.argv[2];

(async () => {
  const browser = await chromium.launch();
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  let errs = [];
  try {
    const f = await family(browser, { app: APP, relay: RELAY });
    const { A, B } = f;
    errs = f.errs;

    // A：全家訊息
    await A.goto(`${APP}/home`);
    // 助手「跟全家說…」的連結：開全家對話並帶入草稿（還沒送出）
    await A.goto(`${APP}/messages?thread=family&text=${encodeURIComponent('今晚吃火鍋')}`);
    await A.getByTestId('msg-input').waitFor();
    check((await A.getByTestId('msg-input').inputValue()) === '今晚吃火鍋', '助手連結帶入草稿，按送出才傳');
    await A.goto(`${APP}/home`);
    await A.getByTestId('msg-open').click();
    await A.getByTestId('msg-thread-全家').click();
    await A.getByTestId('msg-input').fill('晚上我去接小孩');
    await A.getByTestId('msg-send').click();
    await A.getByTestId('msg-晚上我去接小孩').waitFor();
    check((await A.getByTestId('msg-input').inputValue()) === '', '送出後清空輸入框');

    // B：首頁未讀 → 看到訊息
    await B.goto(`${APP}/home`);
    check(await until(async () => { await B.reload(); await B.getByTestId('msg-open').waitFor(); return (await B.getByTestId('msg-dot').count()) === 1; }), 'B 首頁顯示未讀');
    await B.getByTestId('msg-open').click();
    await B.getByTestId('msg-thread-全家').click();
    await B.getByTestId('msg-晚上我去接小孩').waitFor();
    check(true, 'B 看到全家訊息');

    // A：已讀 1
    check(await until(async () => ((await A.getByTestId('msg-seen').textContent()) ?? '').includes('已讀 1')), `A 看到已讀：${await A.getByTestId('msg-seen').textContent().catch(() => '')}`);
    if (SHOTS) await A.screenshot({ path: `${SHOTS}/msg-family.png` });

    // B：私訊爸爸
    await B.goto(`${APP}/messages`);
    await B.getByTestId('msg-thread-爸爸').click();
    await B.getByTestId('msg-input').fill('生日禮物買好了');
    await B.getByTestId('msg-send').click();
    await B.getByTestId('msg-生日禮物買好了').waitFor();
    check(true, 'B 送出私訊');
    check(await until(async () => {
      await A.goto(`${APP}/messages`);
      await A.getByTestId('msg-thread-媽媽').waitFor({ timeout: 3000 });
      return ((await A.getByTestId('msg-thread-媽媽').textContent()) ?? '').includes('生日禮物買好了');
    }), 'A 對話清單解開私訊預覽');
    await A.getByTestId('msg-thread-媽媽').click();
    await A.getByTestId('msg-生日禮物買好了').waitFor();
    check(true, 'A 解開私訊');
    if (SHOTS) await A.screenshot({ path: `${SHOTS}/msg-dm.png` });

    // B：長按收回、復原
    await B.getByTestId('msg-生日禮物買好了').click({ delay: 900 });
    check(await until(async () => (await B.getByText('已收回訊息').count()) > 0, 5000), '長按收回');
    await B.getByText('復原').click();
    check(await until(async () => (await B.getByTestId('msg-生日禮物買好了').count()) === 1, 5000), '復原後訊息回來');
  } catch (e) {
    fails.push(String(e).slice(0, 300));
    console.error(e);
  }
  console.log('page errors:', errs.length, errs);
  await browser.close();
  if (fails.length || errs.length) { console.log('FAIL', fails); process.exit(1); }
  console.log('messages e2e OK');
})();
