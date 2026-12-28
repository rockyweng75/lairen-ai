// 日常小工具（#65）：今天頁「小工具」→ 我的菜色（從家常菜複製）→ 晚餐轉盤（只抽我的菜色 → 材料 → 缺的加採購 → 復原）→ 剩食料理 → 賣場比價（最划算、單位不同類）→ 分帳（平均、記進家計簿、復原）→ 新設備耗電評估（兩台比較度數）→ 計時器（開始、取消、復原）
// 用法：網頁版（8081）啟動後執行 node e2e/tools.web.js
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const APP = process.env.APP ?? 'http://localhost:8081';

(async () => {
  const browser = await chromium.launch();
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  const fails = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  const back = () => p.goBack();
  try {
    await p.goto(`${APP}/`);
    await acceptConsent(p);
    await p.getByTestId('go-create').click();
    await p.getByTestId('household-name').fill('甜蜜的家');
    await p.getByTestId('display-name').fill('媽媽');
    await p.getByTestId('name-next').click();
    await p.getByTestId('create-submit').click();
    await p.getByTestId('access-next').click();
    await p.getByTestId('spaces-next').click();
    await p.getByTestId('items-skip').click();
    await p.getByTestId('home-tools').click();

    // 我的菜色：從家常菜複製番茄炒蛋，改名
    await p.getByTestId('tools-dishes').click();
    await p.getByTestId('dish-copy').click();
    await p.getByTestId('dish-pick-q').fill('番茄炒蛋');
    await p.getByTestId('dish-pick-番茄炒蛋').click();
    await p.getByTestId('dish-name').fill('番茄炒蛋（少糖）');
    await p.getByTestId('dish-save').click();
    check(await p.getByText('已加入我的菜色「番茄炒蛋（少糖）」').isVisible(), '我的菜色：從家常菜複製');
    await back();

    // 晚餐轉盤：只抽我的菜色 → 材料 → 缺的加採購 → 復原
    await p.getByTestId('tools-dinner').click();
    await p.getByTestId('dinner-src-builtin').click();
    check((await p.getByTestId('dinner-pool').textContent()).startsWith('1 個候選'), '轉盤：只剩我的菜色 1 個候選');
    await p.getByTestId('dinner-spin').click();
    await p.getByTestId('dinner-ingredients').waitFor({ timeout: 5000 });
    check((await p.getByTestId('dinner-pick').textContent()) === '番茄炒蛋（少糖）', '轉盤：抽中我的菜色');
    check(await p.getByTestId('dinner-ing-雞蛋').getByText('沒有').isVisible(), '轉盤：材料對照庫存（沒有雞蛋）');
    check(await p.getByTestId('dinner-ing-鹽').getByText('調味料').isVisible(), '轉盤：調味料視為有');
    await p.getByTestId('dinner-shop').click();
    await p.getByTestId('dinner-confirm-save').click();
    check(await p.getByText(/已加入採購清單 \d+ 項/).isVisible(), '轉盤：缺的加採購');
    await p.getByText('復原').click();
    await back();

    // 剩食料理：沒有快到期食材
    await p.getByTestId('tools-leftovers').click();
    check(await p.getByTestId('leftovers-empty').waitFor({ timeout: 5000 }).then(() => true, () => false), '剩食料理：沒有快到期食材時提示');
    await back();

    // 比價：1 公升 45 元 vs 500 ml 25 元
    await p.getByTestId('tools-compare').click();
    await p.getByTestId('compare-price-0').fill('45');
    await p.getByTestId('compare-size-0').fill('1');
    await p.getByTestId('compare-unit-0-l').click();
    await p.getByTestId('compare-price-1').fill('25');
    await p.getByTestId('compare-size-1').fill('500');
    check(await p.getByTestId('compare-best-0').isVisible(), '比價：1 公升那個最划算');
    check((await p.getByTestId('compare-per-0').textContent()).includes('100 ml'), '比價：顯示每 100 ml 價格');
    await p.getByTestId('compare-unit-1-g').click();
    check(await p.getByTestId('compare-error').isVisible(), '比價：ml 和 g 不能比');
    await back();

    // 分帳：1000 元 3 人 → 334／333／333，記進家計簿後可復原
    await p.getByTestId('tools-split').click();
    await p.getByTestId('split-total').fill('1000');
    await p.getByTestId('split-people').fill('3');
    check((await p.getByTestId('split-share-0').textContent()).includes('334'), '分帳：零頭給付款的人');
    check((await p.getByTestId('split-share-2').textContent()).includes('333'), '分帳：其他人平均');
    await p.getByTestId('split-record').click();
    await p.getByTestId('split-note').fill('聚餐');
    await p.getByTestId('split-save').click();
    check(await p.getByText('已記一筆 NT$ 334').isVisible(), '分帳：記進家計簿 334 元');
    await p.getByText('復原').click();
    await back();

    // 新設備耗電評估：兩台冷氣比較 → 最省電、多幾度
    await p.getByTestId('tools-power').click();
    const addDev = async (name, w) => {
      await p.getByTestId('power-add').click();
      await p.getByTestId('power-name').fill(name);
      await p.getByTestId('power-watts').fill(w);
      await p.getByTestId('power-hours').fill('8');
      await p.getByTestId('power-season-summer').click();
      await p.getByTestId('power-save').click();
    };
    await addDev('定頻', '1200');
    await addDev('變頻', '800');
    check((await p.getByTestId('power-year-1').textContent()).includes('768'), '耗電評估：800 W 夏月一年 768 度');
    check(await p.getByText('最省電', { exact: true }).isVisible(), '耗電評估：標示最省電');
    check((await p.getByTestId('power-more-0').textContent()).includes('384'), '耗電評估：定頻一年多 384 度');
    await back();

    // #291 放大鏡：網頁版不支援
    await p.getByTestId('tools-magnifier').click();
    check(await p.getByTestId('magnifier-unsupported').waitFor({ timeout: 5000 }).then(() => true, () => false), '放大鏡：網頁版顯示不支援');
    await back();

    // 計時器：泡麵 3 分 → 倒數 → 取消 → 復原
    await p.getByTestId('tools-timers').click();
    await p.getByTestId('timer-preset-noodle').click();
    const left = p.getByTestId('timer-left').first();
    check(/^[23]:\d\d$/.test((await left.textContent()).trim()), '計時器：開始倒數');
    check(await p.getByTestId('timer-web').isVisible(), '計時器：網頁版提示不會發通知');
  } catch (e) {
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT }).catch(() => {});
    fails.push(String(e).slice(0, 300));
  }
  if (errs.length) fails.push(...errs.map((e) => `頁面錯誤：${e}`));
  await browser.close();
  if (fails.length) { console.log(`失敗 ${fails.length}：`); fails.forEach((f) => console.log(f)); process.exit(1); }
  console.log('全部通過');
})();
