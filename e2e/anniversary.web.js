// 紀念日（#80 ③）：新增農曆生日 → 清單（還有幾天、幾歲、農曆）→ 家庭計劃月曆清單標示 → 左滑加採購（確認後才加入）→ 記帳（帶入禮物預算）
// 用法：網頁版（8081）啟動後執行 node e2e/anniversary.web.js
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const APP = process.env.APP ?? 'http://localhost:8081';

// 5 天後的農曆月日（用 ICU 換算）
const DAY = 86400000;
const tp = (ms) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
const target = tp(Date.now() + 5 * DAY);
const parts = Object.fromEntries(new Intl.DateTimeFormat('en-u-ca-chinese', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date(`${target}T00:00:00Z`)).map((x) => [x.type, x.value]));
const LM = parseInt(parts.month, 10);
const LD = Number(parts.day);
const LEAP = parts.month.endsWith('bis');
const LY = Number(parts.relatedYear);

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
  const A = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  try {
    await A.goto(`${APP}/`);
    await acceptConsent(A);
    await A.getByTestId('go-create').click();
    await A.getByTestId('household-name').fill('甜蜜的家');
    await A.getByTestId('display-name').fill('爸爸');
    await A.getByTestId('name-next').click();
    await A.getByTestId('create-submit').click();
    await A.getByTestId('access-next').click();
    await A.getByTestId('spaces-next').click();
    await A.getByTestId('items-skip').click();
    await A.getByTestId('home-scan').waitFor();

    await A.goto(`${APP}/plans`);
    await A.getByTestId('plans-anniversaries').click();
    await A.getByTestId('anniversaries').waitFor();
    await A.getByTestId('anniv-add').click();
    await A.getByTestId('anniv-name').fill('奶奶生日');
    await A.getByTestId('anniv-lunar').click();
    await A.getByTestId('anniv-month').fill(String(LM));
    await A.getByTestId('anniv-day').fill(String(LD));
    await A.getByTestId('anniv-year').fill(String(LY - 80));
    if (LEAP) await A.getByTestId('anniv-leap').click();
    await A.getByTestId('anniv-budget').fill('3000');
    await A.getByTestId('anniv-save').click();
    await A.getByText('已新增「奶奶生日」').waitFor();
    const days = await A.getByTestId('anniv-days-奶奶生日').textContent();
    const sub = await A.getByTestId('anniv-sub-奶奶生日').textContent();
    console.log(`  農曆 ${LM}/${LD}${LEAP ? '（閏）' : ''} → ${target}：${days}｜${sub}`);
    check(days === '還有 5 天', '清單顯示還有 5 天');
    check(sub.includes('農曆') && sub.includes('80 歲') && sub.includes('NT$ 3,000'), '顯示農曆、80 歲、禮物預算');

    // 家庭計劃月曆（清單）標示
    await A.goto(`${APP}/plans`);
    await A.getByTestId('plans-view').getByText('清單').click();
    await A.getByTestId('plans-list').waitFor();
    check(await A.getByTestId('cal-anniv-奶奶生日').count() > 0, '家庭計劃清單標示紀念日');
    check(await A.getByTestId(`list-day-${target}`).count() === 1, `標在 ${target}`);

    // 左滑加採購 → 確認面板 → 加入
    await A.goto(`${APP}/anniversaries`);
    await A.getByTestId('anniversaries').waitFor();
    await swipe(A, 'anniv-奶奶生日');
    await A.getByTestId('anniv-奶奶生日-action-0').click();
    await A.getByTestId('anniv-shop-sheet').waitFor();
    await A.getByTestId('anniv-shop-save').click();
    await A.getByText(/已加入採購清單 2 項/).waitFor();
    await A.goto(`${APP}/shopping`);
    await A.getByTestId('shop-蛋糕').waitFor({ timeout: 10000 }).catch(() => undefined);
    check(await A.getByTestId('shop-蛋糕').count() === 1 && await A.getByTestId('shop-禮物').count() === 1, '採購清單有蛋糕、禮物');

    // 左滑記帳 → 帶入禮物預算
    await A.goto(`${APP}/anniversaries`);
    await A.getByTestId('anniversaries').waitFor();
    await swipe(A, 'anniv-奶奶生日');
    await A.getByTestId('anniv-奶奶生日-action-1').click();
    check((await A.getByTestId('anniv-entry-amount').inputValue()) === '3000', '記帳帶入禮物預算 3000');
    await A.getByTestId('anniv-entry-save').click();
    await A.getByText(/已記帳「奶奶生日禮物」NT\$ 3,000/).waitFor();
    check(true, '記帳完成');
  } catch (e) {
    fails.push(String(e).slice(0, 300));
    console.log('ERROR', String(e).slice(0, 500));
  }
  console.log('page errors:', errs.length, errs.slice(0, 3));
  await browser.close();
  if (fails.length || errs.length) { console.log('anniversary e2e FAILED', fails); process.exitCode = 1; } else console.log('anniversary e2e OK');
})();
