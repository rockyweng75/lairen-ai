// 範例模組（腳手架產生）：在家庭與設定開啟模組 → 今天頁出現卡片 → 新增筆記（BottomSheet）→ 左滑刪除 → 復原
// 用法：網頁版（8081）啟動後執行 node e2e/sample.web.js
// 開發用模組只在開發版出現：EXPO_PUBLIC_DEV_MODULES=1 npx expo export --platform web 後再測
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
const APP = process.env.APP ?? 'http://localhost:8081';

async function swipe(A, testID) {
  const box = await A.getByTestId(`${testID}-card`).boundingBox();
  await A.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
  await A.mouse.down();
  for (let i = 1; i <= 16; i++) await A.mouse.move(box.x + box.width * 0.7 - i * 15, box.y + box.height / 2);
  await A.mouse.up();
  await A.waitForTimeout(400);
}

(async () => {
  const browser = await chromium.launch();
  const fails = [];
  const errs = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  const A = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  try {
    await A.goto(`${APP}/`);
    await acceptConsent(A);
    await A.getByTestId('go-create').click();
    await A.getByTestId('household-name').fill('測試的家');
    await A.getByTestId('display-name').fill('媽媽');
    await A.getByTestId('name-next').click();
    await A.getByTestId('create-submit').click();
    await A.getByTestId('access-next').click();
    await A.getByTestId('spaces-next').click();
    await A.getByTestId('items-skip').click();
    await A.getByTestId('home-scan').waitFor();
    check(await A.getByTestId('today-sample').count() === 0, '模組還沒開時今天頁沒有卡片');

    await A.goto(`${APP}/household`);
    await (await hh(A, 'modules')).getByTestId('module-toggle-sample').click();
    await A.getByText('已啟用範例模組').waitFor();
    await A.goto(`${APP}/`);
    await A.getByTestId('today-sample').waitFor();
    check(true, '開啟後今天頁出現卡片');

    await A.getByTestId('today-sample').click();
    await A.getByTestId('sample-add').click();
    await A.getByTestId('sample-save').click();
    check(await A.getByText('請輸入內容').count() > 0, '空白內容不能儲存');
    await A.getByTestId('sample-text').fill('整理陽台');
    await A.getByTestId('sample-save').click();
    await A.getByText('已新增「整理陽台」').waitFor();
    check(await A.getByTestId('sample-整理陽台').count() === 1, '清單出現新筆記');

    await A.getByTestId('sample-sheet').waitFor({ state: 'hidden' }).catch(() => undefined);
    await A.waitForTimeout(800);
    await swipe(A, 'sample-整理陽台');
    await A.getByTestId('sample-整理陽台-action-0').click();
    await A.getByText('已刪除「整理陽台」').waitFor();
    check(await A.getByTestId('sample-整理陽台').count() === 0, '左滑刪除');
    await A.getByText('復原').click();
    await A.getByTestId('sample-整理陽台').waitFor();
    check(true, '刪除可以復原');
  } catch (e) {
    fails.push(String(e).slice(0, 300));
    console.log('ERROR', String(e).slice(0, 500));
  }
  if (errs.length) console.log('page errors:', errs);
  await browser.close();
  console.log(fails.length ? `FAIL ${fails.length}` : 'PASS');
  process.exit(fails.length ? 1 : 0);
})();
