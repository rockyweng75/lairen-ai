// #79「從相簿選擇」：設備保固憑證（新增與設備頁）、車輛保養收據（補登保養、一般紀錄）、採購補登收據、掃發票從相簿讀 QR。
// 用法：先 `cd app && EXPO_OFFLINE=1 npx expo export --platform web`，以 8081 提供 app/dist（SPA），再 node e2e/photo-library.web.js
// 截圖寫到 E2E_SHOTS（預設系統暫存資料夾），不要提交。
// 網頁版 scanFromURLAsync 用瀏覽器的 BarcodeDetector；無頭 Chromium 沒有，這裡用假的 BarcodeDetector 回傳指定的代碼（實機用 ML Kit）。
const { chromium } = require('playwright');
const path = require('path');

const SHOTS = process.env.E2E_SHOTS ?? require('os').tmpdir();
const { acceptConsent } = require('./lib/consent');
const IMG = path.join(__dirname, 'card.png');
const hex = (n) => n.toString(16).toUpperCase().padStart(8, '0');
const LEFT = (() => {
  const items = [['光泉鮮乳936ml', 2, 95], ['義美蛋10入', 1, 69]];
  const total = items.reduce((n, [, q, p]) => n + q * p, 0);
  return `AB790000011151117${'5678'}${hex(Math.round(total / 1.05))}${hex(total)}00000000${'22555003'}${'B'.repeat(24)}:**********:${items.length}:${items.length}:1:` + items.map(([n, q, p]) => `${n}:${q}:${p}`).join(':');
})();
const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const checks = [];
const check = (ok, label) => { checks.push({ ok: !!ok, label }); console.log(`${ok ? '✓' : '✗'} ${label}`); };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    window.__codes = [];
    window.BarcodeDetector = class {
      constructor() {}
      static async getSupportedFormats() { return ['qr_code', 'ean_13', 'ean_8', 'code_128']; }
      async detect() { return (window.__codes || []).map((v) => ({ rawValue: v, format: 'qr_code', boundingBox: { x: 0, y: 0, width: 10, height: 10 }, cornerPoints: [] })); }
    };
  });
  const A = await ctx.newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const choose = async (testID) => {
    const [chooser] = await Promise.all([A.waitForEvent('filechooser'), A.getByTestId(testID).click()]);
    await chooser.setFiles(IMG);
  };
  const label = (testID) => A.getByTestId(testID).getAttribute('aria-label');

  // ── 建立家庭（開啟車輛管理）──
  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('module-vehicle').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-skip').click();
  await A.getByTestId('home-scan').waitFor();

  // ── 新增設備（ItemSheet）：保固卡從相簿選 ──
  await A.goto('http://localhost:8081/items');
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-kind-Asset').click();
  await A.getByTestId('item-name').fill('客廳冷氣');
  await A.getByTestId('asset-warranty').fill('2027-12-01');
  check(await A.getByTestId('new-doc-WarrantyCard-library').isVisible(), 'ItemSheet 保固憑證有「從相簿選擇」');
  await choose('new-doc-WarrantyCard-library');
  await A.waitForTimeout(300);
  check((await label('new-doc-WarrantyCard')).includes('已拍'), 'ItemSheet 從相簿選的保固卡已放進格子');
  await A.getByTestId('item-save').click();
  await A.getByText('已新增「客廳冷氣」・憑證 1/3').waitFor();
  check(true, '儲存設備：憑證 1/3');

  // ── 設備頁：購買憑證從相簿選 ──
  await A.getByTestId('items-filter-Asset').click();
  await A.getByTestId('item-客廳冷氣-card').click();
  await A.getByText('保固憑證・缺 2 項').waitFor();
  check(await A.getByTestId('doc-Receipt-library').isVisible(), '設備頁保固憑證有「從相簿選擇」');
  await choose('doc-Receipt-library');
  await A.getByText('保固憑證・缺 1 項').waitFor();
  check(true, '設備頁從相簿存入購買憑證');
  await A.screenshot({ path: path.join(SHOTS, 'p79-asset.png'), fullPage: true });

  // ── 車輛：補登保養與一般紀錄的收據 ──
  await A.goto('http://localhost:8081/vehicle');
  await A.getByTestId('vehicle-empty').getByRole('button').click();
  await A.getByTestId('vehicle-name').fill('家用車');
  await A.getByTestId('vehicle-odometer').fill('48210');
  await A.getByTestId('vehicle-save').click();
  await A.getByTestId('vehicle-odo').waitFor();
  await A.getByTestId('shortcut-service').click();
  await A.getByTestId('logsvc-sheet').waitFor();
  await A.getByTestId('logsvc-item-機油').click();
  await choose('logsvc-receipt-library');
  await A.waitForFunction(() => document.querySelector('[data-testid="logsvc-receipt-slot"]')?.getAttribute('aria-label')?.includes('已拍'));
  check(true, '補登保養從相簿選保養收據');
  await A.screenshot({ path: path.join(SHOTS, 'p79-logsvc.png'), fullPage: true });
  await A.getByTestId('logsvc-amount').fill('1500');
  await A.getByTestId('logsvc-save').click();
  await A.getByText(/已補登保養（1 項）/).waitFor();

  await A.getByTestId('quick-Parking').click();
  await A.getByTestId('record-sheet').waitFor();
  await A.getByTestId('record-amount').fill('300');
  await choose('record-receipt-library');
  await A.waitForFunction(() => document.querySelector('[data-testid="record-receipt-slot"]')?.getAttribute('aria-label')?.includes('已拍'));
  await A.getByTestId('record-save').click();
  await A.getByText(/已記錄停車/).waitFor();
  await A.getByTestId(`rec-Parking-${today}`).click();
  await A.getByTestId('record-sheet').waitFor();
  await A.waitForFunction(() => document.querySelector('[data-testid="record-receipt-slot"]')?.getAttribute('aria-label')?.includes('已拍'), null, { timeout: 5000 }).then(() => check(true, '編輯紀錄時顯示已存的收據照片'), () => check(false, '編輯紀錄時顯示已存的收據照片'));
  await A.keyboard.press('Escape');

  // ── 採購補登：收據從相簿選 → 助手分層辨識 ──
  await A.goto('http://localhost:8081/purchase-add');
  await A.getByTestId('receipt-read').waitFor();
  check(await A.getByTestId('receipt-library').isVisible(), '採購補登有「從相簿選擇」收據');
  await choose('receipt-library');
  // ＃107：交給「來人」面板（不跳頁）
  await A.getByTestId('lairen-panel').waitFor();
  await A.getByTestId('lairen-panel').getByText(/沒有讀到條碼或文字/).first().waitFor();
  check(true, '收據照片交給來人面板辨識（網頁版沒有文字辨識與線上模型 → 提示開啟線上模型）');
  await A.keyboard.press('Escape');
  await A.getByTestId('lairen-panel').waitFor({ state: 'detached' }).catch(() => 0);

  // ── 掃發票：從相簿讀電子發票 QR → 發票確認 ──
  await A.goto('http://localhost:8081/scan');
  await A.getByTestId('scan-library').waitFor();
  await A.evaluate((codes) => { window.__codes = codes; }, [LEFT]);
  await choose('scan-library');
  await A.getByTestId('invoice-head').waitFor();
  const head = (await A.getByTestId('invoice-head').textContent()).replace(/\s+/g, ' ');
  check(head.includes('AB79000001'), `從相簿讀到電子發票並開啟確認（${head.slice(0, 40)}）`);
  check(await A.getByTestId('invoice-save').isVisible(), '需要按「確認」才記帳與入庫');
  await A.screenshot({ path: path.join(SHOTS, 'p79-invoice.png'), fullPage: true });
  await A.getByText('取消', { exact: true }).click();

  // 讀不到 QR → 改用收據辨識
  await A.getByTestId('scan-library').waitFor();
  await A.evaluate(() => { window.__codes = []; });
  await choose('scan-library');
  await A.getByTestId('scan-notice').waitFor();
  check((await A.getByTestId('scan-notice').textContent()).includes('讀不到電子發票'), '讀不到 QR 時提示改用收據辨識');
  await A.getByTestId('scan-library-receipt').click();
  await A.getByTestId('lairen-panel').waitFor();
  await A.getByTestId('lairen-panel').getByText(/沒有讀到條碼或文字/).first().waitFor();
  check(true, '「改用收據辨識」交給來人面板');

  console.log('page errors:', errs.length ? errs : 'none');
  await b.close();
  const failed = checks.filter((c) => !c.ok);
  if (failed.length || errs.length) { console.error('FAIL', failed.map((c) => c.label).join('；'), errs.join('；')); process.exit(1); }
  console.log('photo-library OK');
})().catch((e) => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
