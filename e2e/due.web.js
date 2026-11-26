// 到期總覽左滑：效期「已用完／丟棄」、保養「延後 7 天／略過這次」、保固「不再提醒」，並驗證復原
// 執行：先 `cd app && npx expo export --platform web`，再 `node e2e/due.web.js`（會自己在 8081 提供 app/dist）
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const DIST = path.join(__dirname, '../app/dist');
const SHOTS = process.env.SHOTS || require('os').tmpdir();
const { acceptConsent } = require('./lib/consent');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
const iso = (d) => { const x = new Date(Date.now() + 8 * 3600_000 + d * 86400_000); return x.toISOString().slice(0, 10); };

async function swipe(A, testID) {
  const box = await A.getByTestId(`${testID}-card`).boundingBox();
  await A.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
  await A.mouse.down();
  for (let i = 1; i <= 12; i++) await A.mouse.move(box.x + box.width * 0.7 - i * 15, box.y + box.height / 2);
  await A.mouse.up();
  await A.waitForTimeout(400);
}

(async () => {
  await new Promise((r) => server.listen(8081, r));
  const b = await chromium.launch();
  const A = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = []; A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-next').click();
  await A.getByTestId('home-scan').waitFor();
  await A.getByTestId('tab-items').click();
  // 耗材：優格 2 盒，3 天後到期
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-name').fill('優格');
  await A.getByTestId('item-unit').fill('盒');
  const track = A.getByTestId('item-track-expiry');
  if ((await track.getAttribute('aria-checked')) !== 'true') await track.click();
  await A.getByTestId('item-qty').fill('2');
  await A.getByTestId('item-expiry').fill(iso(3));
  await A.getByTestId('item-save').click();
  await A.getByTestId('item-優格').waitFor();
  // 設備：冷氣，保固 20 天後到期，保養每 5 天
  await A.getByTestId('items-add').click();
  await A.getByTestId('item-kind-Asset').click();
  await A.getByTestId('item-name').fill('冷氣');
  await A.getByTestId('asset-warranty').fill(iso(20));
  await A.getByTestId('item-save').click();
  await A.getByTestId('items-filter-Asset').click();
  await A.getByTestId('item-冷氣').click();
  await A.getByTestId('schedule-add').click();
  await A.getByTestId('schedule-title').fill('清濾網');
  await A.getByTestId('schedule-days').fill('5');
  await A.getByTestId('schedule-save').click();
  await A.waitForTimeout(500);

  await A.goto('http://localhost:8081/due');
  await A.getByTestId('due-優格').waitFor();
  await A.screenshot({ path: `${SHOTS}/due-list.png` });
  const titles = async () => (await A.locator('[data-testid^="due-"][data-testid$="-card"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid'))));
  console.log('rows:', await titles());

  // 保養：延後 7 天 → 移出 7 天內；復原
  await swipe(A, 'due-冷氣・清濾網');
  await A.screenshot({ path: `${SHOTS}/due-swiped.png` });
  await A.getByTestId('due-冷氣・清濾網-action-0').click();
  await A.getByText(/已把「冷氣・清濾網」延後 7 天/).waitFor();
  console.log('after postpone:', (await A.getByTestId('due-冷氣・清濾網').innerText()).replace(/\n+/g, ' | '));
  await A.getByText('復原', { exact: true }).last().click();
  await A.getByText('已復原').waitFor();
  console.log('after undo:', (await A.getByTestId('due-冷氣・清濾網').innerText()).replace(/\n+/g, ' | '));
  // 保養：略過這次（每 5 天 → 從今天重算）
  await swipe(A, 'due-冷氣・清濾網');
  await A.getByTestId('due-冷氣・清濾網-action-1').click();
  await A.getByText(/已略過這次/).waitFor();
  // 保固：不再提醒 → 消失；復原 → 回來
  await swipe(A, 'due-冷氣・保固到期');
  await A.getByTestId('due-冷氣・保固到期-action-0').click();
  await A.getByText(/已關閉「冷氣」保固提醒/).waitFor();
  console.log('warranty hidden:', (await A.getByTestId('due-冷氣・保固到期').count()) === 0);
  await A.getByText('復原', { exact: true }).last().click();
  await A.getByTestId('due-冷氣・保固到期').waitFor();
  console.log('warranty back: true');
  // 效期：已用完 → 消失；復原 → 回來
  await swipe(A, 'due-優格');
  await A.getByTestId('due-優格-action-0').click();
  await A.getByText(/已標記「優格」這批用完/).waitFor();
  console.log('batch gone:', (await A.getByTestId('due-優格').count()) === 0);
  await A.getByText('復原', { exact: true }).last().click();
  await A.getByTestId('due-優格').waitFor();
  // 效期：丟棄
  await swipe(A, 'due-優格');
  await A.getByTestId('due-優格-action-1').click();
  await A.getByText(/已丟棄這批「優格」/).waitFor();
  await A.screenshot({ path: `${SHOTS}/due-after.png` });
  console.log('final rows:', await titles());
  console.log('errors', errs);
  await b.close();
  server.close();
  if (errs.length) process.exit(1);
})().catch((e) => { console.error('FAIL', e.message.slice(0, 800)); server.close(); process.exit(1); });
