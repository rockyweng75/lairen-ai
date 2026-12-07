// #109 主動提醒：低庫存 → 今天頁建議 → 加入採購 → 復原；來人面板空白時顯示建議；稍後提醒；關閉某類後不再出現、設定可恢復
// 用法：網頁版（8081）啟動後執行 node e2e/suggest.web.js；截圖寫到 E2E_SHOTS（預設系統暫存資料夾，不提交）
const { chromium } = require('playwright');
const path = require('path');
const { acceptConsent } = require('./lib/consent');

const SHOTS = process.env.E2E_SHOTS ?? require('os').tmpdir();
const URL = process.env.E2E_URL ?? 'http://localhost:8081';

(async () => {
  const b = await chromium.launch();
  const A = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const toast = async (re) => A.getByTestId('toast').filter({ hasText: re }).last().waitFor({ timeout: 8000 });
  const cards = () => A.getByTestId('suggest-cards');
  const stockCard = () => cards().getByTestId('suggest-stock');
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

  // 新增牛奶：安全存量 3、現有 1 瓶（低庫存、還沒加入採購清單）
  await A.getByTestId('tab-items').click();
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-name').fill('牛奶');
  await A.getByTestId('item-unit').fill('瓶');
  await A.getByTestId('item-safety').fill('3');
  await A.getByTestId('item-qty').fill('1');
  await A.getByTestId('item-save').click();
  await toast(/已新增「牛奶」/);

  // ── 今天頁頂端出現建議 → 加入採購 → 消失 → 復原後回來 ──
  await A.getByTestId('tab-home').click();
  await stockCard().waitFor();
  const text = await stockCard().innerText();
  console.log('建議卡：', text.replace(/\n+/g, ' | '));
  if (!/牛奶不足/.test(text) || !/加入採購/.test(text)) throw new Error('建議卡內容不對');
  await A.screenshot({ path: path.join(SHOTS, 'suggest-home.png') });
  await stockCard().getByTestId('suggest-action-addShopping').click();
  await toast(/已把「牛奶」加入採購清單/);
  await gone(stockCard(), '加入採購後的建議卡');
  await A.getByTestId('tab-shopping').click();
  await A.getByTestId('shop-牛奶').waitFor();
  await A.getByTestId('tab-home').click();
  await A.getByTestId('toast-undo').click();
  await toast(/已復原/);
  await stockCard().waitFor();
  console.log('PASS 加入採購 → 復原後建議回來');
  await A.getByTestId('tab-shopping').click();
  await gone(A.getByTestId('shop-牛奶'), '復原後採購清單的牛奶');
  await A.getByTestId('tab-home').click();

  // ── 來人面板的選單顯示建議；輸入文字後收起 ──
  await A.getByTestId('tab-lairen').click();
  await A.getByTestId('lairen-menu').click();
  await A.getByTestId('lairen-suggest').getByTestId('suggest-stock').waitFor();
  await A.getByTestId('lairen-input').fill('牛奶');
  await gone(A.getByTestId('lairen-suggest'), '有輸入時的面板建議');
  console.log('PASS 來人面板選單顯示建議');
  await A.keyboard.press('Escape');
  await A.goto(`${URL}/home`);
  await stockCard().waitFor();

  // ── 稍後提醒（明天）→ 消失 → 復原 ──
  await stockCard().getByTestId('suggest-later').click();
  await A.getByTestId('suggest-snooze-tomorrow').click();
  await toast(/已改到明天提醒「牛奶不足」/);
  await gone(stockCard(), '稍後提醒的建議卡');
  await A.getByTestId('toast-undo').click();
  await stockCard().waitFor();
  console.log('PASS 稍後提醒與復原');

  // ── 不要再提醒這類 → 重新整理後仍不出現 → 設定恢復 ──
  await stockCard().getByTestId('suggest-later').click();
  await A.getByTestId('suggest-mute').click();
  await toast(/已關閉「庫存」建議/);
  await gone(stockCard(), '關閉這類後的建議卡');
  await A.reload();
  await A.getByTestId('home-quick').waitFor();
  await A.waitForTimeout(1500);
  if (await stockCard().count()) throw new Error('重新整理後關閉的類別又出現');
  console.log('PASS 關閉某類後不再出現');
  await A.goto(`${URL}/notification-settings`);
  const sw = A.getByTestId('ss-show-stock');
  await sw.waitFor();
  if ((await sw.getAttribute('aria-checked')) === 'true') throw new Error('設定頁的庫存建議應為關閉');
  await sw.click();
  await toast(/已恢復「庫存」建議/);
  await A.goto(`${URL}/home`);
  await stockCard().waitFor();
  console.log('PASS 設定頁恢復後再出現');

  if (errs.length) throw new Error(`頁面錯誤：${errs.join('；')}`);
  console.log('suggest e2e 全部通過');
  await b.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
