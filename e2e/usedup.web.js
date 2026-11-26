const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
(async () => {
  const b = await chromium.launch();
  const A = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage();
  const errs = []; A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-next').click();
  await A.getByText('填寫常用物品的數量').click();
  for (let i = 0; i < 4; i++) await A.getByTestId('qty-衛生紙-plus').click();
  await A.getByTestId('qty-save').click();
  await A.getByTestId('home-scan').waitFor();
  await A.getByTestId('tab-items').click();
  // 清單：一包一包補登（昨天、前天）
  for (const day of ['前天', '昨天']) {
    await A.getByTestId('usedup-open-衛生紙').click();
    await A.getByTestId('usedup-one').click();
    await A.getByTestId(`usedup-day-${day}`).click();
    await A.getByTestId('usedup-save').click();
    await A.getByText(/已補登「衛生紙」用完 1 包/).last().waitFor();
    await A.waitForTimeout(1200);
  }
  console.log('usage line:', await A.getByTestId('usage-衛生紙').textContent().catch(() => '(none)'));
  await A.screenshot({ path: require('path').join(process.env.E2E_SHOTS ?? require('os').tmpdir(), 'ua-list.png') });
  // 物品頁
  await A.getByTestId('item-衛生紙').click();
  await A.getByTestId('usage-text').waitFor();
  console.log('item page:', await A.getByTestId('usage-text').textContent());
  await A.getByTestId('usedup-open').click();
  await A.getByTestId('usedup-all').click();
  await A.screenshot({ path: require('path').join(process.env.E2E_SHOTS ?? require('os').tmpdir(), 'ua-sheet.png') });
  await A.getByTestId('usedup-save').click();
  await A.getByText(/全部用完，已加入採購清單/).waitFor();
  console.log('stock:', await A.getByTestId('stock-display').textContent());
  // 首頁與採購清單
  await A.goto('http://localhost:8081/home');
  await A.getByTestId('home-low').waitFor();
  console.log('home low (衛生紙 有安全存量):', (await A.getByTestId('home-low').innerText()).replace(/\n+/g, ' | '));
  console.log('restock section:', await A.getByTestId('home-restock').count());
  await A.screenshot({ path: require('path').join(process.env.E2E_SHOTS ?? require('os').tmpdir(), 'ua-home.png') });
  await A.getByTestId('tab-shopping').click();
  await A.getByTestId('shop-衛生紙').waitFor();
  console.log('shopping has 衛生紙');
  // 助手：洗衣精昨天用完了（沒有庫存 → 擋下）；衛生紙沒庫存
  console.log('errors', errs);
  await b.close();
})().catch((e) => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
