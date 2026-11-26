const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { acceptConsent } = require('./lib/consent');
// 用法：網頁版（8081，建議 expo export 的 dist）啟動後執行 node e2e/life-timeout.web.js [截圖資料夾]
// issue #87：
// 1. 首次設定流程期間沒有任何外部請求（生活資訊、辦公日曆都等首頁畫好之後）
// 2. 天氣來源延遲 30 秒 → 其他卡片（油價）2 秒內出現；天氣卡先顯示「更新中…」，10 秒逾時後顯示「暫時連不上・重試」
const SHOTS = process.argv[2] ?? null;
const FX = path.join(__dirname, '../packages/shared/test/fixtures/life');
const APP = process.env.APP ?? 'http://localhost:8081';
const tp = new Date(Date.now() + 8 * 3600000);
const tpDate = (offset = 0) => new Date(Date.now() + 8 * 3600000 + offset * 86400000).toISOString().slice(0, 10);

function cpc() {
  const monday = tpDate(((8 - tp.getUTCDay()) % 7) || 7);
  return JSON.stringify(JSON.parse(fs.readFileSync(path.join(FX, 'cpc-sixtypeoillistprice.json'), 'utf8')).map((r) => ({ ...r, 牌價生效日期: monday.replace(/-/g, '/') })));
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  const errs = [];
  const external = [];
  let phase = 'onboarding';
  A.on('pageerror', (e) => { errs.push(String(e)); console.log('PAGEERROR', String(e).slice(0, 200)); });
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  const shot = (n) => (SHOTS ? A.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }) : Promise.resolve());
  const ok = (body, type = 'application/json') => ({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': type }, body });

  // 攔截所有外部請求：天氣延遲 30 秒，油價正常，其他快速回 404
  await ctx.route((url) => !url.href.startsWith(APP), (r) => {
    const url = r.request().url();
    external.push({ phase, url });
    if (url.startsWith('https://api.open-meteo.com/')) {
      setTimeout(() => r.fulfill(ok('{}')).catch(() => {}), 30_000);
      return;
    }
    if (url.includes('cpc.com.tw') && url.includes('Historical')) return r.fulfill(ok(fs.readFileSync(path.join(FX, 'cpc-history-95.xml'), 'utf8'), 'text/xml'));
    if (url.includes('cpc.com.tw')) return r.fulfill(ok(cpc()));
    return r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
  });

  // ── 1. 首次設定：完整流程中沒有任何外部請求 ──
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
  const during = external.filter((x) => x.phase === 'onboarding');
  console.log('首次設定期間外部請求：', during.length, during.map((x) => x.url).slice(0, 5));
  if (during.length) fail('首次設定期間不應有任何外部請求');
  phase = 'home';
  await A.waitForTimeout(1500);
  const home = external.filter((x) => x.phase === 'home');
  console.log('首頁（居家倉管）畫好後外部請求：', home.length);
  if (home.some((x) => !/data\.gov\.tw/.test(x.url))) fail('不在生活資訊畫面時不應抓天氣、油價等（只有辦公日曆可能補抓）');

  // ── 2. 生活資訊：天氣延遲 30 秒，其他卡片照常出現 ──
  phase = 'life';
  await A.goto(`${APP}/life`);
  await A.getByTestId('life-today').waitFor({ timeout: 15000 });
  const t0 = Date.now();
  await A.getByTestId('life-loading-weather').waitFor({ timeout: 2000 }).catch(() => fail('天氣卡應先顯示「更新中…」骨架'));
  try {
    await A.getByTestId('oil-95').waitFor({ timeout: 2000 });
    console.log('油價卡出現：', Date.now() - t0, 'ms');
  } catch {
    fail('天氣卡住時，油價卡應在 2 秒內出現');
  }
  const loadingText = await A.getByTestId('life-loading-weather').textContent().catch(() => '');
  console.log('天氣卡（延遲中）：', loadingText);
  if (!loadingText.includes('更新中')) fail('天氣卡應顯示「更新中…」');
  await shot('life-timeout-1-loading');
  // 可以操作其他畫面（不被卡住）
  await A.getByTestId('tab-transit').click();
  await A.getByTestId('life-transit').waitFor({ timeout: 3000 }).catch(() => fail('天氣更新中時仍應能切到車班頁'));
  await A.getByTestId('tab-index').click();
  await A.getByTestId('life-today').waitFor();

  await A.getByTestId('life-retry-weather').waitFor({ timeout: 15000 }).catch(() => fail('天氣 10 秒逾時後應顯示「暫時連不上・重試」'));
  const retryAt = Date.now() - t0;
  const retryText = await A.getByTestId('life-retry-weather').textContent().catch(() => '');
  console.log('天氣卡（逾時）：', retryAt, 'ms', retryText);
  if (!retryText.includes('暫時連不上・重試')) fail('逾時後的文字不對');
  if (retryAt > 14000) fail('逾時應約 10 秒');
  if (await A.getByTestId('oil-95').count() === 0) fail('天氣逾時不應影響油價卡');
  await shot('life-timeout-2-retry');

  const meteo = external.filter((x) => x.phase === 'life' && x.url.startsWith('https://api.open-meteo.com/'));
  console.log('天氣請求次數：', meteo.length);
  if (meteo.length !== 1) fail('天氣只應送 1 次（逾時後走退避，不立即重送）');
  if (errs.length) fail(`頁面錯誤 ${errs.length} 個`);
  await browser.close();
  console.log(process.exitCode ? 'life-timeout: FAIL' : 'life-timeout: PASS');
})().catch((e) => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
