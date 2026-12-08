const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
// 用法：API(3000) 與網頁版(8081) 啟動後執行 node e2e/m0.web.js <截圖資料夾>；需要 Playwright
const SHOTS = process.argv[2] ?? '.';
(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: false };
  const darkPhone = { ...phone, colorScheme: 'dark' };
  const A = await (await browser.newContext(phone)).newPage();
  const B = await (await browser.newContext(darkPhone)).newPage();
  const errs = [];
  for (const p of [A, B]) p.on('pageerror', (e) => errs.push(String(e)));
  const stamp = Date.now();
  async function register(p, name, email) {
    await p.goto('http://localhost:8081/register');
    await p.getByTestId('register-name').fill(name);
    await p.getByTestId('register-email').fill(email);
    await p.getByTestId('register-password').fill('password123');
    await p.getByTestId('register-submit').click();
    await p.getByText('建立新的家').waitFor();
  }
  await register(A, '爸爸', `dad${stamp}@example.com`);
  await A.screenshot({ path: `${SHOTS}/1-welcome.png` });
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('name-next').click();
  await A.getByText('請輸入家庭名稱').waitFor();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('name-next').click();
  await A.getByTestId('module-vehicle').click();
  await A.screenshot({ path: `${SHOTS}/2-modules.png` });
  await A.getByTestId('create-submit').click();
  await A.getByTestId('make-invite').click();
  const code = (await A.getByTestId('invite-code').textContent()).trim();
  await A.screenshot({ path: `${SHOTS}/3-invite.png` });
  await A.getByTestId('finish').click();
  await A.getByText('家庭成員・1 人').waitFor();
  console.log('invite code', code);

  await register(B, '媽媽', `mom${stamp}@example.com`);
  await acceptConsent(B);
  await B.getByTestId('go-join').click();
  await B.getByTestId('join-code').fill('zzzzzz');
  await B.getByTestId('join-check').click();
  await B.getByText('找不到這組邀請碼，請確認後再輸入').waitFor();
  await B.getByTestId('join-code').fill(code.toLowerCase());
  await B.getByTestId('join-check').click();
  await B.getByText('加入「甜蜜的家」').waitFor();
  await B.screenshot({ path: `${SHOTS}/4-join-confirm.png` });
  const t0 = Date.now();
  await B.getByTestId('join-submit').click();
  await B.getByText('家庭成員・2 人').waitFor();
  await A.getByText('家庭成員・2 人').waitFor({ timeout: 3000 });
  console.log('A saw new member after', Date.now() - t0, 'ms (no reload)');
  await A.screenshot({ path: `${SHOTS}/5-home-admin.png` });
  await B.screenshot({ path: `${SHOTS}/6-home-member.png` });

  // A 左滑「媽媽」並移除，再復原
  const card = (await hh(A, 'family')).getByTestId('member-媽媽-card');
  const box = await card.boundingBox();
  await A.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
  await A.mouse.down();
  for (let i = 1; i <= 10; i++) await A.mouse.move(box.x + box.width - 20 - i * 15, box.y + box.height / 2);
  await A.mouse.up();
  await A.waitForTimeout(400);
  await A.screenshot({ path: `${SHOTS}/7-swiped.png` });
  await (await hh(A, 'family')).getByTestId('member-媽媽-action-1').click();
  await A.getByText('已移除 媽媽').waitFor();
  await B.getByTestId('go-create').waitFor({ timeout: 3000 });
  console.log('B returned to onboarding after removal');
  await A.screenshot({ path: `${SHOTS}/8-toast.png` });
  await A.getByText('復原').click();
  await A.getByText('已復原').waitFor();
  await A.getByText('家庭成員・2 人').waitFor();
  // B 重新整理後回到家
  await B.reload();
  await B.getByText('家庭成員・2 人').waitFor();
  console.log('restore OK');

  // 邀請面板
  await (await hh(A, 'family')).getByTestId('invite-open').click();
  await A.getByRole('button', { name: '重新產生' }).waitFor();
  await A.waitForTimeout(600);
  await A.screenshot({ path: `${SHOTS}/9-invite-sheet.png` });
  console.log('page errors:', errs.length ? errs : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
