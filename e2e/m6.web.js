const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const SHOTS = process.argv[2] ?? '.';
(async () => {
  const browser = await chromium.launch();
  const A = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', String(e).slice(0, 200)); });
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png` });

  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('媽媽');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-next').click();
  await A.getByText('填寫常用物品的數量').click();
  await A.getByTestId('qty-衛生紙-plus').click();
  await A.getByTestId('qty-save').click();
  await A.getByTestId('home-scan').waitFor();

  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const in2 = new Date(Date.parse(today) + 2 * 86400000).toISOString().slice(0, 10);
  await A.getByTestId('tab-items').click();
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-name').fill('洗碗精');
  await A.getByTestId('item-unit').fill('瓶');
  await A.getByTestId('item-safety').fill('3');
  await A.getByTestId('item-track-expiry').click();
  await A.getByTestId('item-qty').fill('1');
  await A.getByTestId('item-expiry').fill(in2);
  await A.getByTestId('item-save').click();
  await A.getByText(/已新增「洗碗精」/).waitFor();

  await A.goto('http://localhost:8081/plans/todos');
  await A.getByTestId('todo-add').click();
  await A.getByTestId('plan-title').fill('倒垃圾');
  await A.getByTestId('plan-save').click();
  await A.getByTestId('todo-倒垃圾').waitFor();

  await A.goto('http://localhost:8081/home');
  await A.getByTestId('notify-dot').waitFor();
  console.log('bell:', await A.getByTestId('notify-bell').getAttribute('aria-label'));
  await A.getByTestId('notify-bell').click();
  await A.getByTestId('nf-all').waitFor();
  console.log('chips:', (await A.locator('[data-testid^="nf-"][role="radio"]').allTextContents()).join(' | '));
  await shot('n1-center');

  // 依模組篩選
  await A.getByTestId('nf-plans').click();
  console.log('plans filter items:', await A.locator('[data-testid^="nf-item-"]').count());
  // 主要動作：完成 → 復原
  await A.getByTestId('nf-act-倒垃圾').click();
  await A.getByText('已完成「倒垃圾」').waitFor();
  console.log('after done:', await A.getByTestId('nf-item-倒垃圾').count());
  await A.getByText('復原').click();
  await A.getByTestId('nf-item-倒垃圾').waitFor();
  console.log('after undo:', await A.getByTestId('nf-item-倒垃圾').count());
  await A.getByTestId('nf-all').click();

  // 明天再提醒 → 復原；略過 → 復原
  await A.getByTestId('nf-snooze-洗碗精不足').click();
  await A.getByText(/明天 08:00 再提醒「洗碗精不足」/).waitFor();
  console.log('after snooze:', await A.getByTestId('nf-item-洗碗精不足').count());
  await A.getByText('復原').click();
  await A.getByTestId('nf-item-洗碗精不足').waitFor();
  await A.waitForTimeout(500);
  await A.getByTestId('nf-dismiss-洗碗精不足').click();
  await A.getByText('已略過「洗碗精不足」').waitFor();
  console.log('after dismiss:', await A.getByTestId('nf-item-洗碗精不足').count());
  await A.getByText('復原').click();
  await A.getByTestId('nf-item-洗碗精不足').waitFor();

  // 標記已用完 → 復原
  await A.getByTestId('nf-act-洗碗精2 天後到期').click();
  await A.getByText('已標記「洗碗精」用完').waitFor();
  console.log('expiry after use-up:', await A.getByTestId('nf-item-洗碗精2 天後到期').count());
  await A.getByText('復原').click();
  await A.getByTestId('nf-item-洗碗精2 天後到期').waitFor();
  await A.waitForTimeout(500);

  // 導頁類：查看清單
  // 不足：不在採購清單時是「加採購」（提示列），已在清單時才是「查看清單」（導頁）
  await A.getByTestId('nf-act-洗碗精不足').click();
  await Promise.race([A.waitForURL(/shopping/), A.getByText('已把「洗碗精」加入採購清單').waitFor()]);
  if (/shopping/.test(A.url())) { console.log('navigated to', new URL(A.url()).pathname); await A.goBack(); }
  else console.log('added to shopping via toast');
  await A.getByTestId('nf-read-all').click();
  await A.getByText(/已將 \d+ 則標為已讀/).waitFor();
  console.log('unread label after read-all:', await A.getByTestId('nf-unread').count());
  await A.goto('http://localhost:8081/home');
  await A.getByTestId('notify-bell').waitFor();
  await A.waitForTimeout(500);
  console.log('dot after read-all:', await A.getByTestId('notify-dot').count());

  // 設定：管理者改「誰收到」、個人改通知方式、勿擾格式驗證
  await A.goto('http://localhost:8081/notification-settings');
  await A.getByTestId('ns-aud-Todo-Admin').click();
  await A.getByText('已更新「待辦」規則，下一次提醒即生效').waitFor();
  // issue 220：失焦即存，提示列可復原
  await A.getByTestId('ns-from').fill('25:00');
  await A.getByTestId('ns-from').blur();
  await A.getByText('時間格式應為 HH:MM').waitFor();
  await A.getByTestId('ns-from').fill('23:00');
  await A.getByTestId('ns-from').blur();
  await A.getByText('已更新通知時間').waitFor();
  await shot('n2-settings');
  console.log('page errors:', errs.length);
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message.slice(0, 1200)); process.exit(1); });
