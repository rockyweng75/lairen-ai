// #81 固定支出：從範本加入電費與地價稅 → 今天頁顯示 → 已繳 → 家計簿出現支出 → 復原
// 用法：網頁版（8081）啟動後執行 node e2e/bills.web.js；截圖寫到 E2E_SHOTS（預設系統暫存資料夾，不提交）
const { chromium } = require('playwright');
const path = require('path');
const { acceptConsent } = require('./lib/consent');

const SHOTS = process.env.E2E_SHOTS ?? require('os').tmpdir();
const URL = process.env.E2E_URL ?? 'http://localhost:8081';

// 台北今天；截止日設在幾天後，讓今天落在提醒天數（前 7 天）內
const taipei = (offset) => new Date(Date.now() + 8 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
const due = (offset) => { const d = taipei(offset); return { month: Number(d.slice(5, 7)), day: Number(d.slice(8, 10)) }; };

(async () => {
  const b = await chromium.launch();
  const A = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const toast = async (re) => A.getByTestId('toast').filter({ hasText: re }).last().waitFor({ timeout: 8000 });
  const gone = async (loc, what) => {
    for (let i = 0; i < 20; i++) { if (!(await loc.count())) return; await A.waitForTimeout(200); }
    throw new Error(`${what} 還在`);
  };

  // 建立家庭
  await A.goto(`${URL}/`);
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('媽媽');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-next').click();
  await A.getByTestId('home-quick').waitFor();

  // ── 固定支出頁：從範本加入電費（每兩個月，單／雙月依這個月）與地價稅（改到這個月方便測） ──
  await A.goto(`${URL}/ledger/bills`);
  await A.getByTestId('bill-add').click();
  await A.getByTestId('bill-tpl-toggle').click();
  await A.getByTestId('bill-tpl-electricity').click();
  const e = due(2);
  await A.getByTestId(`bill-oddeven-${e.month % 2 ? 'odd' : 'even'}`).click();
  await A.getByTestId('bill-due').fill(String(e.day));
  await A.getByTestId('bill-save').click();
  await toast(/已新增固定支出「電費」/);

  await A.getByTestId('bill-add').click();
  await A.getByTestId('bill-tpl-toggle').click();
  await A.getByTestId('bill-tpl-landTax').click();
  const l = due(5);
  await A.getByTestId(`bill-month-${l.month}`).click();
  await A.getByTestId('bill-due').fill(String(l.day));
  await A.getByTestId('bill-amount').fill('3200');
  await A.getByTestId('bill-save').click();
  await toast(/已新增固定支出「地價稅」/);
  await A.getByTestId('bill-due-電費').waitFor();
  await A.getByTestId('bill-due-地價稅').waitFor();
  const hero = await A.getByTestId('bills-pending').innerText();
  console.log('固定支出頁：', hero);
  await A.screenshot({ path: path.join(SHOTS, 'bills.png') });
  console.log('PASS 從範本加入電費與地價稅');

  // ── 今天頁顯示待繳費用 ──
  // #63：今天頁的待處理與建議卡（＃109）不重複；已顯示成建議卡的帳單不再列在待處理
  await A.goto(`${URL}/home`);
  await A.getByTestId('today-pending').or(A.getByTestId('suggest-cards')).first().waitFor();
  await A.getByText('地價稅').first().waitFor();
  const part = async (id) => ((await A.getByTestId(id).count()) ? await A.getByTestId(id).innerText() : '');
  const text = `${await part('suggest-cards')}\n${await part('today-pending')}`;
  console.log('今天頁：', text.replace(/\n+/g, ' | '));
  if (!/電費/.test(text) || !/地價稅/.test(text)) throw new Error('今天頁沒有電費或地價稅');
  const inPending = (await A.getByTestId('home-bill-pay-電費').count()) > 0;
  if (inPending && !/金額待輸入/.test(text)) throw new Error('電費沒有上期金額，應標示待輸入');
  console.log('PASS 今天頁顯示（電費在', inPending ? '待處理' : '建議卡', '）');

  // ── 已繳：電費沒有上期 → 要輸入金額 → 記入家計簿 ──
  if (inPending) await A.getByTestId('home-bill-pay-電費').click();
  else await A.getByTestId('suggest-cards').locator('[data-testid="suggest-bill"]').filter({ hasText: '電費' }).getByTestId('suggest-action-payBill').click();
  await A.getByTestId('bill-pay-save').click();
  await A.getByText('沒有上期金額，請輸入這期金額').waitFor();
  await A.getByTestId('bill-pay-amount').fill('1350');
  await A.getByTestId('bill-pay-save').click();
  await toast(/已繳「電費」NT\$ 1,350，已記入家計簿/);
  if (inPending) await gone(A.getByTestId('home-bill-pay-電費'), '已繳後今天頁的電費');
  console.log('PASS 已繳');

  // ── 家計簿出現支出（用模組切換，不重新載入，提示列還在） ──
  await A.getByTestId(inPending ? 'module-switch' : 'bills-switch').click();
  await A.getByTestId('module-open-ledger').click();
  const entry = A.locator('[data-testid^="entry-電費"]');
  await entry.first().waitFor();
  const hero2 = await A.getByTestId('ledger-expense').innerText();
  if (!/1,350/.test(hero2)) throw new Error(`家計簿支出不對：${hero2}`);
  await A.getByTestId('ledger-bills').waitFor();
  console.log('PASS 家計簿出現支出', hero2);
  await A.screenshot({ path: path.join(SHOTS, 'bills-ledger.png') });

  // ── 復原：帳目與繳費紀錄一起撤，電費回到待繳 ──
  await A.getByTestId('toast-undo').click();
  await gone(entry, '復原後的電費帳目');
  await A.goto(`${URL}/home`);
  await A.getByTestId('home-bill-pay-電費').or(A.locator('[data-testid="suggest-bill"]').filter({ hasText: '電費' })).first().waitFor();
  console.log('PASS 復原');

  if (errs.length) throw new Error(`頁面錯誤：${errs.join('；')}`);
  console.log('bills e2e 全部通過');
  await b.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
