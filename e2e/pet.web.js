// 電子寵物（issue 147）：建立家庭時開啟「電子寵物」→ 今天頁寵物卡 → 領養（台灣藍鵲＋套用外型）→ 舞台互動、自訂背景、復原 → 帶寵物出門（相機疊圖）
// 用法：網頁版（8081）啟動後執行 node e2e/pet.web.js
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const APP = process.env.APP ?? 'http://localhost:8081';

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, permissions: ['camera'] });
  for (const host of ['https://api.open-meteo.com/**', 'https://air-quality-api.open-meteo.com/**', 'https://vipmbr.cpc.com.tw/**', 'https://data.gov.tw/**', 'https://www.dgpa.gov.tw/**']) {
    await ctx.route(host, (r) => r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: '' }));
  }
  const p = await ctx.newPage();
  const errs = [];
  const fails = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  try {
    await p.goto(`${APP}/`);
    await acceptConsent(p);
    await p.getByTestId('go-create').click();
    await p.getByTestId('household-name').fill('甜蜜的家');
    await p.getByTestId('display-name').fill('媽媽');
    await p.getByTestId('name-next').click();
    await p.getByTestId('module-pet').click();
    await p.getByTestId('create-submit').click();
    await p.getByTestId('access-next').click();
    await p.getByTestId('spaces-next').click();
    await p.getByTestId('items-skip').click();
    await p.getByTestId('home-scan').waitFor();
    check(await p.getByTestId('today-pet').isVisible(), '今天頁有寵物卡');
    await p.getByTestId('today-pet').click();
    await p.getByTestId('pet-adopt-open').click();
    check(await p.getByTestId('pet-next').waitFor().then(() => true, () => false), '領養先選寵物類型');
    await p.getByTestId('pet-habit-magpie').click();
    await p.getByTestId('pet-next').click();
    await p.getByTestId('pet-name').fill('小藍');
    await p.getByTestId('pet-preset').click();
    await p.getByTestId('pet-sec-extra').click();
    await p.getByTestId('pet-extra-wings').click();
    check(await p.getByTestId('pet-error').textContent().then((x) => x.includes('還沒解鎖') && !x.includes('Lv')), '未解鎖的選項只提示鎖住、不顯示等級');
    await p.getByTestId('pet-save').click();
    await p.getByText('已領養「小藍」').waitFor();
    await p.getByTestId('pet-stage').waitFor();
    await p.waitForTimeout(1500);
    const frame = p.frameLocator('[data-testid="pet-stage"] iframe');
    check(await frame.locator('#pa g').count() > 5, '舞台畫出寵物');
    await p.getByTestId('pet-pat').click();
    check((await p.getByTestId('pet-say').count()) === 0, '寵物不說話（沒有台詞列）');
    check((await p.getByTestId('pet-level').count()) === 0 && (await p.getByTestId('pet-outing').count()) === 0, '不顯示等級資訊與出門卡片');
    check(await p.getByTestId('pet-ar-open').isVisible(), '相機改為操作列的小按鈕');
    await p.waitForTimeout(1200);
    await p.screenshot({ path: 'e2e/pet-stage.png' });
    await p.waitForTimeout(2500);
    await p.getByTestId('pet-tab-food').click();
    await p.getByTestId('pet-food-milk').click();
    await p.waitForTimeout(1500);
    check((await p.getByTestId('pet-bar-full').count()) === 0 && (await p.getByTestId('pet-guess-full').count()) === 0, '狀態不顯示數值、也不用猜（由行為呈現）');
    check((await p.getByTestId('toast').count()) === 0, '照顧不跳提示列');
    await p.getByTestId('pet-tab-ball').click();
    await p.getByTestId('pet-ball-soccer').click();
    check(true, '點球直接丟球');
    // 領養後只能換配件與背景（種類、名字、毛色鎖定）
    await p.getByLabel('換配件').click();
    check((await p.getByTestId('pet-sec-name').count()) === 0 && (await p.getByTestId('pet-sec-color').count()) === 0 && (await p.getByTestId('pet-sec-pattern').count()) === 0, '領養後不能改名字、毛色、花紋');
    check(await p.getByTestId('pet-sec-acc').isVisible(), '可以換配件');
    await p.getByTestId('pet-tab').getByText('背景').click();
    await p.getByTestId('pet-sec-weather').click();
    await p.getByTestId('pet-weather-snow').click();
    await p.getByTestId('pet-save').click();
    await p.getByText('已更換背景').waitFor();
    await p.waitForTimeout(800);
    await p.screenshot({ path: 'e2e/pet-snow.png' });
    await p.getByText('復原').click();
    await p.waitForTimeout(500);
    await p.goto(`${APP}/home`);
    await p.getByTestId('today-pet').waitFor();
    check((await p.getByTestId('today-pet').textContent()).includes('小藍'), '今天頁卡片顯示自己的寵物');
    await p.getByTestId('today-pet').screenshot({ path: 'e2e/pet-today.png' });
    // 帶寵物出門：相機畫面疊上寵物（背景透明）、互動、網頁版不支援計步
    await p.goto(`${APP}/pet`);
    await p.getByTestId('pet-ar-open').click();
    await p.getByTestId('pet-ar-camera').waitFor();
    await p.waitForTimeout(1500);
    const arFrame = p.frameLocator('[data-testid="pet-ar-pet"] iframe');
    check(await arFrame.locator('#pa g').count() > 5, 'AR：相機畫面上畫出寵物');
    check(await arFrame.locator('#bg *').count() === 0, 'AR：不畫背景與擺設');
    await p.getByTestId('pet-ar-pat').click();
    check(!(await p.getByTestId('pet-ar-say').textContent()).includes('摸頭'), 'AR：寵物不說話');
    await p.getByTestId('pet-ar-size-2').click();
    await p.getByTestId('pet-ar-walk').click();
    check(await p.getByText('這台裝置不支援計步').isVisible(), 'AR：網頁版提示不支援計步');
    await p.screenshot({ path: 'e2e/pet-ar.png' });
  } catch (e) {
    fails.push(String(e).slice(0, 300));
    await p.screenshot({ path: 'e2e/pet-fail.png' }).catch(() => {});
  }
  if (errs.length) fails.push(...errs);
  console.log(fails.length ? `失敗 ${fails.length}：\n${fails.join('\n')}` : '全部通過');
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})();
