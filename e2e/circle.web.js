// 親友圈（#95）：兩個家庭（王家 A、李家 B）各自用自己的中繼 namespace
//   A 建立親友圈 → 出示邀請 → B 加入並出示回覆碼 → A 收下（加入時雙向交換）
//   A 把「電鑽」標記可借 → B 看到並申請 → A 同意、借出（物品顯示「借給 李家」）→ B 看到借出中 → A 確認歸還 → B 看到已歸還
//   不外洩：中繼資料夾沒有物品名稱、圈金鑰、唯讀權杖；B 的變更紀錄沒有 A 的物品；localStorage 只有密文
// 用法：中繼（PORT=8787 DATA_DIR=<資料夾> RELAY_SECRET=test-secret npm run dev -w relay）與網頁版（8081，建議 expo export 的 dist）啟動後執行
//   RELAY_DATA=<中繼資料夾> node e2e/circle.web.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { readLocal } = require('./lib/local');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const APP = process.env.APP ?? 'http://localhost:8081';
const RELAY_DATA = process.env.RELAY_DATA;
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const ITEM = '充電式電鑽Z9';
// #112：明天（台北）歸還 → 借用到期提醒「明天到期／明天要還」
const tomorrow = new Date(Date.now() + 8 * 3600000 + 86400000).toISOString().slice(0, 10);

(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
  const errs = [];
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  const page = async (n) => { const p = await (await browser.newContext(phone)).newPage(); p.on('pageerror', (e) => errs.push(`${n}: ${String(e).slice(0, 200)}`)); return p; };
  const [A, B] = [await page('A'), await page('B')];

  const create = async (P, hname, who) => {
    await P.goto(`${APP}/`);
    await acceptConsent(P);
    await P.getByTestId('go-create').click();
    await P.getByTestId('household-name').fill(hname);
    await P.getByTestId('display-name').fill(who);
    await P.getByTestId('name-next').click();
    await P.getByTestId('create-submit').click();
    await P.getByTestId('access-next').click();
    await P.getByTestId('spaces-next').click();
    await P.getByTestId('items-skip').click();
    await P.getByTestId('home-scan').waitFor();
    await P.goto(`${APP}/household`);
    await (await hh(P, 'sync')).getByTestId('setup-relay').click();
    await P.getByTestId('relay-url').fill(RELAY);
    await P.getByTestId('relay-secret').fill('test-secret');
    await P.getByTestId('relay-save').click();
    await P.getByText('已連上家裡的伺服器，開始同步').waitFor();
  };
  await create(A, '王家', '王爸');
  await create(B, '李家', '李媽');

  // A 新增物品
  await A.goto(`${APP}/items`);
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-name').fill(ITEM);
  await A.getByTestId('item-save').click();
  await A.getByText(new RegExp(`已新增「${ITEM}」`)).waitFor();

  // A 建立親友圈
  await A.goto(`${APP}/household`);
  await (await hh(A, 'other')).getByTestId('circles-open').click();
  await A.getByTestId('circle-create-open').click();
  await A.getByTestId('circle-name').fill('巷口鄰居');
  await A.getByTestId('circle-nick').fill('王家');
  await A.getByTestId('circle-create-save').click();
  await A.getByTestId('circle-items').waitFor();
  const circleUrl = A.url();
  await A.getByTestId('circle-invite-open').click();
  await A.getByTestId('circle-invite-text').waitFor();
  const invite = (await A.getByTestId('circle-invite-text').textContent()).trim();
  check(invite.startsWith('homeinv1:'), '親友圈邀請沿用 homeinv1 格式');

  // B 加入 → 回覆碼
  await B.goto(`${APP}/circles`);
  await B.getByTestId('circle-join-open').click();
  await B.getByTestId('circle-join-code').fill(invite);
  await B.getByTestId('circle-join-nick').fill('李家');
  await B.getByTestId('circle-join-save').click();
  await B.getByTestId('circle-reply-text').waitFor();
  const reply = (await B.getByTestId('circle-reply-text').textContent()).trim();
  await B.getByTestId('circle-reply-done').click();

  // A 收下回覆碼
  await A.getByTestId('circle-reply-input').fill(reply);
  await A.getByTestId('circle-reply-accept').click();
  await A.getByText(/李家 已加入「巷口鄰居」/).waitFor();
  check(await A.getByTestId('circle-member-李家').count() > 0, 'A 的成員有李家');

  // A 把物品分享到親友圈
  await A.goto(`${APP}/items`);
  await A.getByTestId(`item-${ITEM}`).click();
  await A.getByTestId('item-circle-share').click();
  await A.getByTestId('item-circle-note').fill('週末可借');
  await A.getByTestId('item-circle-save').click();
  await A.getByText(new RegExp(`已分享「${ITEM}」到親友圈`)).waitFor();

  const circlePath = (P) => P.goto(`${APP}/circles`).then(() => P.getByTestId('circle-巷口鄰居').click()).then(() => P.getByTestId('circle-items').waitFor());
  /** 反覆按重新整理直到條件成立 */
  async function until(P, fn, tries = 15) {
    for (let i = 0; i < tries; i++) {
      await circlePath(P);
      await P.getByTestId('circle-refresh').click();
      await P.waitForTimeout(1500);
      if (await fn()) return true;
    }
    return false;
  }

  // B 看到並申請
  check(await until(B, async () => (await B.getByTestId(`circle-item-${ITEM}`).count()) > 0), 'B 看到王家分享的物品');
  const card = await B.getByTestId(`circle-item-${ITEM}`).textContent();
  check(card.includes('王家') && card.includes('週末可借') && card.includes('可借'), `B 只看到名稱、家庭暱稱、狀態與備註（${card}）`);
  await B.getByTestId(`circle-ask-${ITEM}`).click();
  await B.getByTestId('circle-ask-due').fill(tomorrow);
  await B.getByTestId('circle-ask-message').fill('週六下午去拿');
  await B.getByTestId('circle-ask-send').click();
  await B.getByText(new RegExp(`已向 王家 申請借「${ITEM}」`)).waitFor();

  // A 讀到申請 → 同意 → 借出
  check(await until(A, async () => (await A.getByTestId(`circle-in-${ITEM}`).count()) > 0), 'A 看到李家的借用申請');
  check((await A.getByTestId(`circle-in-${ITEM}`).textContent()).includes('週六下午去拿'), 'A 看到申請留言');
  // #112：今天頁列出借用申請（#63：已顯示成建議卡的不重複列在待處理，兩處擇一）
  await A.goto(`${APP}/home`);
  const loanRow = A.getByTestId('home-loans').or(A.getByTestId('suggest-loan')).first();
  await loanRow.waitFor({ timeout: 15000 });
  check((await loanRow.textContent()).includes(`李家想借「${ITEM}」`), 'A 的今天頁顯示李家的借用申請');
  await circlePath(A);
  await A.getByTestId(`circle-approve-${ITEM}`).click();
  await A.getByText(new RegExp(`已同意 李家 借「${ITEM}」`)).waitFor();
  await A.getByTestId(`circle-lend-${ITEM}`).click();
  await A.getByTestId('circle-lend-save').click();
  await A.getByText(new RegExp(`已借出「${ITEM}」給 李家`)).waitFor();
  await A.goto(`${APP}/items`);
  await A.getByTestId(`item-${ITEM}`).click();
  await A.getByTestId('item-lent-to').waitFor();
  check((await A.getByTestId('item-lent-to').textContent()).includes('借給 李家'), 'A 的物品頁顯示「借給 李家」');
  // #112：物品頁上方「借給 李家・到期日」；通知中心有借出到期提醒
  const md = `${Number(tomorrow.slice(5, 7))}/${Number(tomorrow.slice(8, 10))}`;
  check((await A.getByTestId('item-lent-banner-text').textContent()) === `借給 李家・${md} 到期`, `A 的物品頁上方顯示「借給 李家・${md} 到期」`);
  await A.goto(`${APP}/notifications`);
  await A.getByText(`李家借的「${ITEM}」明天到期`).waitFor({ timeout: 15000 });
  check(true, 'A 的通知中心有借出到期提醒');

  // B 看到借出中
  check(await until(B, async () => /借出中/.test(await B.getByTestId('circle-mine').textContent())), 'B 的申請顯示借出中');
  await B.goto(`${APP}/notifications`);
  await B.getByText(`向王家借的「${ITEM}」明天要還`).waitFor({ timeout: 15000 });
  check(true, 'B 的通知中心有借入到期提醒');

  // A 確認歸還 → B 看到已歸還
  await circlePath(A);
  await A.getByTestId(`circle-return-${ITEM}`).click();
  await A.getByText(new RegExp(`已確認「${ITEM}」歸還`)).waitFor();
  check(await until(B, async () => /已歸還/.test(await B.getByTestId('circle-mine').textContent())), 'B 的申請顯示已歸還');
  check(await until(B, async () => /可借/.test(await B.getByTestId(`circle-item-${ITEM}`).textContent())), 'B 看到物品恢復可借');

  // 不外洩
  const la = await readLocal(A);
  const lb = await readLocal(B);
  const circlesA = JSON.parse(la.secrets.circles ?? 'null');
  const circlesB = JSON.parse(lb.secrets.circles ?? 'null');
  check(!!circlesA && !!circlesB, '圈金鑰存在加密區（circles）');
  const keyA = circlesA ? Object.values(circlesA.circles[0].ring.keys)[0] : 'x';
  const tokens = [circlesA?.circles[0].readToken, circlesB?.circles[0].readToken].filter(Boolean);
  if (RELAY_DATA) {
    const files = walk(RELAY_DATA);
    const text = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    check(files.some((f) => f.includes(`${path.sep}circles${path.sep}`)), '中繼有親友圈 namespace');
    check(!text.includes(ITEM) && !text.includes('週末可借') && !text.includes('週六下午去拿'), '中繼資料夾沒有物品名稱與留言');
    check(!text.includes(keyA), '中繼資料夾沒有圈金鑰');
    check(tokens.length === 2 && tokens.every((x) => !text.includes(x)), '中繼資料夾沒有唯讀權杖明文');
  }
  const opsB = Object.entries(lb.data).filter(([k]) => k.startsWith('ops.')).map(([, v]) => v ?? '').join('');
  check(opsB.length > 0 && !opsB.includes(ITEM), 'B 的變更紀錄沒有王家的物品（只在圈快取）');
  check(!JSON.stringify(lb.raw).includes(ITEM) && !JSON.stringify(la.raw).includes(keyA), 'localStorage 原始值沒有物品名稱與圈金鑰');
  check((lb.data['circle.cache'] ?? '').includes(ITEM), 'B 的圈快取（加密的一般快取）有王家的物品');
  const opsA = Object.entries(la.data).filter(([k]) => k.startsWith('ops.')).map(([, v]) => v ?? '').join('');
  check(opsA.includes('circleLoan') && !opsA.includes(keyA), 'A 的變更紀錄有借出紀錄、沒有圈金鑰');
  void circleUrl;

  console.log('page errors:', errs.length, errs.slice(0, 3));
  if (errs.length) fails.push('頁面錯誤');
  await browser.close();
  if (fails.length) { console.log('FAIL', fails); process.exit(1); }
  console.log('PASS');
})().catch((e) => { console.error(e); process.exit(1); });
