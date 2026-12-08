// 家庭通訊錄（#106）：爸爸 A、媽媽 B 經中繼
//   A 新增「陳師傅」（維修，電話、LINE、緊急）→ 展開動作列，tel:／sms:／LINE 連結正確
//   A 新增私人聯絡人「小美」→ B 的通訊錄看到陳師傅、看不到小美（變更紀錄只有密文）
//   A 的成員卡預設不分享 → B 只看到名字；A 打開分享 → B 看到電話
//   今天頁緊急撥號、統一入口搜尋、lairen://open/contacts、助手「打給陳師傅」
// 用法：中繼（PORT=8787 DATA_DIR=<資料夾> RELAY_SECRET=test-secret npm run dev -w relay）與網頁版（8081）啟動後執行
//   node e2e/contacts.web.js
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const { readLocal } = require('./lib/local');
const { hh } = require('./lib/household');
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const APP = process.env.APP ?? 'http://localhost:8081';

(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const errs = [];
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  async function page(name) {
    const ctx = await browser.newContext(phone);
    for (const host of ['https://api.open-meteo.com/**', 'https://air-quality-api.open-meteo.com/**', 'https://vipmbr.cpc.com.tw/**', 'https://data.gov.tw/**', 'https://www.dgpa.gov.tw/**', 'https://invoice.etax.nat.gov.tw/**', 'https://data.fda.gov.tw/**']) {
      await ctx.route(host, (r) => r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: '' }));
    }
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(`${name}: ${String(e).slice(0, 200)}`));
    return p;
  }
  const [A, B] = [await page('A'), await page('B')];
  try {
    await A.goto(`${APP}/`);
    await acceptConsent(A);
    await A.getByTestId('go-create').click();
    await A.getByTestId('household-name').fill('甜蜜的家');
    await A.getByTestId('display-name').fill('爸爸');
    await A.getByTestId('name-next').click();
    await A.getByTestId('module-life').click();
    await A.getByTestId('create-submit').click();
    await A.getByTestId('access-next').click();
    await A.getByTestId('spaces-next').click();
    await A.getByTestId('items-skip').click();
    await A.getByTestId('home-scan').waitFor();
    await A.goto(`${APP}/household`);
    await (await hh(A, 'sync')).getByTestId('setup-relay').click();
    await A.getByTestId('relay-url').fill(RELAY);
    await A.getByTestId('relay-secret').fill('test-secret');
    await A.getByTestId('relay-save').click();
    await A.getByText('已連上家裡的伺服器，開始同步').waitFor();
    await A.goto(`${APP}/household`);
    await (await hh(A, 'family')).getByTestId('invite-open').click();
    const code = (await A.getByTestId('invite-text').textContent()).trim();
    await A.mouse.click(195, 40);
    await B.goto(`${APP}/`);
    await acceptConsent(B);
    await B.getByTestId('go-join').click();
    await B.getByTestId('join-code').fill(code);
    await B.getByTestId('join-name').fill('媽媽');
    await B.getByTestId('join-submit').click();
    await B.getByTestId('tab-home').waitFor({ timeout: 20000 });

    // 從家庭與設定進通訊錄：成員自動出現
    await A.goto(`${APP}/household`);
    await (await hh(A, 'other')).getByTestId('contacts-open').click();
    await A.getByTestId('contacts').waitFor();
    await A.getByTestId('contact-媽媽').waitFor({ timeout: 15000 });
    check(await A.getByTestId('contact-爸爸').count() === 1, '家庭成員自動出現在通訊錄');

    // 新增陳師傅（貼 vCard 帶入，再補 LINE、分類、緊急）
    await A.getByTestId('contact-add').click();
    await A.getByTestId('contact-vcard-import').click();
    await A.getByTestId('contact-vcard-text').fill('BEGIN:VCARD\nVERSION:3.0\nFN:陳師傅\nTEL;TYPE=CELL:0912 345 678\nEND:VCARD');
    await A.getByTestId('contact-vcard-apply').click();
    check((await A.getByTestId('contact-name').inputValue()) === '陳師傅', '貼上 vCard 帶入名稱');
    check((await A.getByTestId('contact-phone-0').inputValue()) === '0912 345 678', '貼上 vCard 帶入電話');
    await A.getByTestId('contact-category-repair').click();
    await A.getByTestId('contact-line').fill('chen_fix88');
    await A.getByTestId('contact-emergency').click();
    await A.getByTestId('contact-save').click();
    await A.getByText('已新增「陳師傅」').waitFor();
    // 驗證：看不懂的電話擋下
    await A.getByTestId('contact-add').click();
    await A.getByTestId('contact-name').fill('亂填');
    await A.getByTestId('contact-phone-0').fill('12345');
    await A.getByTestId('contact-save').click();
    check(await A.getByText(/看不懂電話/).count() > 0, '看不懂的電話在面板提示原因');
    await A.getByTestId('contact-name').fill('小美');
    await A.getByTestId('contact-phone-0').fill('0987-654-321');
    await A.getByTestId('contact-private').click();
    await A.getByTestId('contact-save').click();
    await A.getByText('已新增「小美」').waitFor();

    // 動作列連結
    await A.getByTestId('contacts-cat-repair').click();
    const detail = A.getByTestId('contact-actions-陳師傅');
    if (!(await detail.count())) await A.getByTestId('contact-陳師傅').click();
    await A.getByTestId('contact-actions-陳師傅').waitFor();
    const urls = await A.getByTestId('contact-actions-陳師傅').evaluate((el) => [...el.querySelectorAll('[data-url]')].map((x) => x.getAttribute('data-url')));
    console.log('actions:', urls);
    check(JSON.stringify(urls) === JSON.stringify(['tel:+886912345678', 'sms:+886912345678', 'https://line.me/ti/p/~chen_fix88']), '動作列：撥號、簡訊、LINE（只顯示有填的）');
    check(await A.getByTestId('contact-action-whatsapp').count() === 0, '沒填的通訊軟體不顯示');
    const label = await A.getByTestId('contact-action-call').getAttribute('aria-label');
    check(label === '撥號給陳師傅，0912-345-678', `撥號按鈕無障礙標籤（${label}）`);
    await A.getByTestId('contacts-cat-all').click();

    // 私人聯絡人：A 的本機紀錄裡只有密文
    const local = await readLocal(A);
    const opsText = JSON.stringify(local.data);
    check(opsText.includes('陳師傅') && !opsText.includes('0987-654-321') && !opsText.includes('小美'), '私人聯絡人在變更紀錄只有密文');

    // B 同步後：看到陳師傅、看不到小美
    await B.goto(`${APP}/contacts`);
    await B.getByTestId('contact-陳師傅').waitFor({ timeout: 30000 });
    check(true, '家人裝置看到陳師傅');
    check(await B.getByTestId('contact-小美').count() === 0, '家人裝置看不到私人聯絡人');
    await B.getByTestId('contact-爸爸').click();
    check((await B.getByTestId('contact-detail-爸爸').innerText()).includes('還沒有填聯絡方式'), '成員卡預設不分享：家人只看到名字');

    // A 填自己的聯絡方式並分享
    await A.goto(`${APP}/contacts`);
    await A.getByTestId('contact-爸爸').waitFor();
    const row = A.getByTestId('contact-爸爸');
    const box = await row.boundingBox();
    await A.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
    await A.mouse.down();
    await A.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 8 });
    await A.mouse.up();
    await A.getByText('編輯', { exact: true }).first().click();
    await A.getByTestId('contact-phone-0').fill('0911-222-333');
    await A.getByTestId('contact-save').click();
    await A.getByText('已更新聯絡方式，只有你看得到').waitFor();
    await B.waitForTimeout(4000);
    await B.reload();
    await B.getByTestId('contact-爸爸').click();
    check(!(await B.getByTestId('contact-detail-爸爸').innerText()).includes('0911'), '沒分享時家人看不到電話');
    await A.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
    await A.mouse.down();
    await A.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 8 });
    await A.mouse.up();
    await A.getByText('編輯', { exact: true }).first().click();
    await A.getByTestId('contact-share').click();
    await A.getByTestId('contact-save').click();
    await A.getByText('已更新聯絡方式，家人看得到').waitFor();
    let shared = false;
    for (let i = 0; i < 10 && !shared; i++) {
      await B.waitForTimeout(2000);
      await B.reload();
      await B.getByTestId('contact-爸爸').click();
      shared = (await B.getByTestId('contact-detail-爸爸').innerText()).includes('撥號');
    }
    check(shared, '本人分享後家人看到聯絡方式');

    // 今天頁緊急撥號（B 也看得到 A 新增的緊急聯絡人）
    await B.goto(`${APP}/life`);
    await B.getByTestId('emergency-陳師傅').waitFor({ timeout: 15000 });
    check((await B.getByTestId('emergency-陳師傅').getAttribute('data-url')) === 'tel:+886912345678', '今天頁緊急聯絡人一鍵撥號');

    // 助手
    await A.goto(`${APP}/home`);
    await A.getByTestId('tab-lairen').waitFor();
    await A.goto(`${APP}/ask?link=${encodeURIComponent('lairen://ask?text=打給陳師傅')}`);
    await A.getByTestId('ai-contact-actions').last().waitFor({ timeout: 15000 });
    const aiUrls = await A.getByTestId('ai-contact-actions').last().evaluate((el) => [...el.querySelectorAll('[data-url]')].map((x) => x.getAttribute('data-url')));
    check(aiUrls[0] === 'tel:+886912345678', '助手「打給陳師傅」回覆撥號按鈕（不自動撥出）');

    // 連結指令開通訊錄
    await A.goto(`${APP}/home`);
    await A.getByTestId('tab-lairen').waitFor();
    await A.goto(`${APP}/ask?link=${encodeURIComponent('lairen://open/contacts')}`);
    await A.getByTestId('contacts').waitFor({ timeout: 15000 });
    check(true, 'lairen://open/contacts 開啟通訊錄');
  } catch (e) {
    fails.push(String(e).slice(0, 300));
    console.log('ERROR', String(e).slice(0, 500));
  }
  console.log('page errors:', errs.length, errs.slice(0, 3));
  await browser.close();
  if (fails.length || errs.length) { console.log('contacts e2e FAILED', fails); process.exitCode = 1; } else console.log('contacts e2e OK');
})();
