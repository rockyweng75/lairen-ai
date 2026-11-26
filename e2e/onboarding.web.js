const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
// 用法：網頁版（8081）啟動後執行 node e2e/onboarding.web.js <截圖資料夾>；首次設定 5 步（issue #34）
const SHOTS = process.argv[2] ?? '.';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e)));
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });

  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByPlaceholder('例如：甜蜜的家').waitFor();
  console.log('step:', await A.getByText(/步驟 \d \/ 5/).textContent());
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();

  // 第 3 步：資料存取設定
  await A.getByText('資料存取設定').first().waitFor();
  console.log('step:', await A.getByText(/步驟 \d \/ 5/).textContent());
  console.log('web note:', await A.getByTestId('perm-web-note').textContent());
  await A.getByTestId('storage-gdrive').click();
  await A.getByTestId('ai-local').click(); // 關
  await shot('o1-access');
  await A.getByTestId('access-next').click();

  await A.getByTestId('spaces-next').click();

  // 第 5 步：72 項、搜尋、全選
  console.log('step:', await A.getByText(/步驟 \d \/ 5/).textContent());
  console.log('chips:', await A.locator('[data-testid^="tpl-"]:not([data-testid^="tpl-group-"]):not([data-testid="tpl-search"])').count());
  await A.getByTestId('tpl-group-寵物').click();
  console.log('after pets:', await A.getByTestId('items-next').textContent());
  await A.getByTestId('tpl-search').fill('洗衣球');
  console.log('search 洗衣球:', await A.locator('[data-testid^="tpl-"]:not([data-testid^="tpl-group-"]):not([data-testid="tpl-search"])').count());
  await A.getByTestId('tpl-laundry-pods').click();
  await shot('o2-items');
  await A.getByTestId('tpl-search').fill('');
  await A.getByTestId('tpl-group-寵物').click(); // 取消全選
  console.log('final:', await A.getByTestId('items-next').textContent());
  await A.getByTestId('items-next').click();

  // 選了雲端硬碟 → 完成後帶到同步設定
  await A.getByTestId('drive-sheet').waitFor({ timeout: 10000 });
  console.log('url:', new URL(A.url()).pathname + new URL(A.url()).search);
  const local = await require('./lib/local').readLocal(A); // #56：本機資料加密，用 App 的金鑰解密
  const access = local.data['device.access'];
  console.log('access:', access, 'mode:', local.data['assistant.mode']);
  await shot('o3-sync');
  console.log('errors:', errs.length ? errs : 'none');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
