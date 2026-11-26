const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
// 用法：網頁版（8081）啟動後執行 node e2e/plan-push.web.js <截圖資料夾>
// issue #44：預約最近週六、當天 10:00 提醒 → 用假時鐘跳到週六 09:59（沒有）、10:00（出現「今天 10:00 採購・1 項」）→ 點完成
const SHOTS = process.argv[2] ?? '.';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  const errs = [];
  A.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', String(e).slice(0, 200)); });
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };

  // 先用真實時間操作（BottomSheet 動畫需要時間前進），再用假時鐘跳到週六
  const tp = new Date(Date.now() + 8 * 3600000);
  const sat = new Date(Date.parse(tp.toISOString().slice(0, 10)) + ((6 - tp.getUTCDay() + 7) % 7) * 86400000).toISOString().slice(0, 10);
  const at = (hhmm) => new Date(`${sat}T${hhmm}:00+08:00`);
  const pastAlready = Date.now() >= at('10:00').getTime();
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

  // 採購清單加一項 → 預約最近週六、當天 10:00 提醒
  await A.goto('http://localhost:8081/shopping');
  await A.getByTestId('shop-input').fill('雞蛋');
  await A.getByTestId('shop-add').click();
  await A.getByTestId('shop-雞蛋').waitFor();
  await A.getByTestId('trip-open').click();
  await A.getByTestId('trip-day-sat').click();
  console.log('trip date:', await A.getByTestId('trip-date-text').textContent());
  await A.getByTestId('trip-remind-Morning10').click();
  await A.getByTestId('trip-save').click();
  await A.getByTestId('trip-banner').waitFor();

  const title = (await A.getByTestId('trip-banner').textContent()).match(/(週.採購|今天採購|明天採購|\d+\/\d+ 採購)/)?.[1] ?? '週六採購';
  console.log('sat:', sat, 'title:', title);

  // 現在：通知中心還沒有（今天剛好是週六 10:00 後就略過）
  await A.goto('http://localhost:8081/notifications');
  await A.getByTestId('nf-view').waitFor();
  const before = await A.getByTestId(`nf-item-${title}`).count();
  console.log('now:', before);
  if (before && !pastAlready) fail('提醒時間前就出現了');

  // 週六 09:59：還沒到
  await A.clock.setFixedTime(at('09:59'));
  await A.goto('http://localhost:8081/notifications');
  await A.getByTestId('nf-view').waitFor();
  const early = await A.getByTestId(`nf-item-${title}`).count();
  console.log('sat 09:59:', early);
  if (early) fail('提醒時間前就出現了');

  // 週六 10:00：出現，內容含項數
  await A.clock.setFixedTime(at('10:00'));
  await A.goto('http://localhost:8081/notifications');
  await A.getByTestId(`nf-item-${title}`).waitFor({ timeout: 10000 });
  const text = await A.getByTestId(`nf-item-${title}`).textContent();
  console.log('sat 10:00:', text);
  if (!text.includes('今天 10:00 採購・1 項')) fail('內容不對');
  await shot('pp1-center');

  await A.getByTestId(`nf-act-${title}`).click();
  await A.getByText(`已完成「${title}」`).waitFor();
  const after = await A.getByTestId(`nf-item-${title}`).count();
  console.log('after done:', after);
  if (after) fail('完成後還在');

  console.log('page errors:', errs.length);
  if (errs.length) process.exitCode = 1;
  await browser.close();
})();
