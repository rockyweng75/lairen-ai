// 支持開發、未來計畫、許願板 e2e（#55-A）：
//   家庭與設定 → 關於 → 支持開發（集資目標、GitHub Sponsors 連結）→ 許願板（攔截公開 JSON、排序）→ 未來計畫（分頁）
//   公開 JSON 只下載一次（一天內再開不重讀），請求不帶內容
// 執行：
//   cd app && EXPO_OFFLINE=1 EXPO_PUBLIC_SUPPORT_PUBLIC_URL=https://example.com/lairen/public.json npx expo export --platform web --output-dir /tmp/dist-support
//   SUPPORT_DIST=/tmp/dist-support node e2e/support.web.js [截圖資料夾]
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
const DIST = process.env.SUPPORT_DIST ?? path.join(__dirname, '../app/dist');
const SHOTS = process.argv[2] ?? process.env.E2E_SHOTS ?? os.tmpdir();
const PUBLIC_URL = 'https://example.com/lairen/public.json';
const PUBLIC = {
  v: 1, updatedAt: '2026-12-10T19:17:00Z',
  wishes: [
    { issue: 201, title: '家計簿匯出 Excel', votes: 17, state: 'planned', createdAt: '2026-12-01T00:00:00Z' },
    { issue: 202, title: '寵物照顧紀錄', votes: 9, state: 'wish', createdAt: '2026-12-05T00:00:00Z' },
    { issue: 203, title: 'iPhone 版', votes: 31, state: 'wish', createdAt: '2026-11-20T00:00:00Z' },
  ],
  goals: { relay: { raised: 1500, target: 30000 } },
  issues: {},
};
const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(8081, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  const fails = [];
  const errs = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  A.on('pageerror', (e) => errs.push(String(e)));
  const hits = [];
  await ctx.route(PUBLIC_URL, async (route) => {
    hits.push({ method: route.request().method(), body: route.request().postData() });
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(PUBLIC) });
  });
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });

  try {
    await A.goto('http://localhost:8081/');
    await acceptConsent(A);
    await A.getByTestId('go-create').click();
    await A.getByTestId('household-name').fill('測試的家');
    await A.getByTestId('display-name').fill('我');
    await A.getByTestId('name-next').click();
    await A.getByTestId('create-submit').click();
    await A.getByTestId('access-next').click();
    await A.getByTestId('spaces-next').click();
    await A.getByTestId('items-next').click();
    await A.getByTestId('onboarding-card').waitFor({ timeout: 15000 });

    console.log('支持開發');
    await A.goto('http://localhost:8081/household');
    await (await hh(A, 'other')).getByTestId('about-support').click();
    await A.getByTestId('support-hero').waitFor();
    await A.getByText('NT$ 1,500／NT$ 30,000・5%').waitFor({ timeout: 10000 });
    check(true, '集資目標顯示進度');
    check((await A.getByTestId('support-goal-platforms-label').textContent()) === '目標金額尚未公布', '沒公布的目標顯示尚未公布');
    check((await A.getByTestId('support-goal-features').textContent()).includes('目前最高：iPhone 版'), '更多功能附上票數最高的願望');
    check(await A.getByTestId('support-sponsor').isVisible(), '網頁版有 GitHub Sponsors 連結');
    await shot('s1-support');

    console.log('許願板');
    await A.getByTestId('support-wishes').click();
    await A.getByTestId('wishes-list').waitFor();
    const order = async () => A.locator('[data-testid^="wish-"]').evaluateAll((ns) => ns.map((n) => n.getAttribute('data-testid')).filter((id) => /^wish-\d+$/.test(id)));
    check(JSON.stringify(await order()) === JSON.stringify(['wish-203', 'wish-201', 'wish-202']), '票數最多排序');
    await A.getByText('最新', { exact: true }).click();
    check(JSON.stringify(await order()) === JSON.stringify(['wish-202', 'wish-201', 'wish-203']), '最新排序');
    await A.getByText('已排入計畫', { exact: true }).click();
    check(JSON.stringify(await order()) === JSON.stringify(['wish-201']), '已排入計畫');
    await shot('s2-wishes');

    console.log('未來計畫');
    await A.goto('http://localhost:8081/support/roadmap');
    await A.getByTestId('roadmap-list-upcoming').waitFor();
    check(await A.getByTestId('roadmap-proxy').isVisible(), '接下來有集資後進行的項目');
    await A.getByText('已完成', { exact: true }).click();
    await A.getByTestId('roadmap-list-done').waitFor();
    check(await A.getByTestId('roadmap-life-query').isVisible(), '已完成分頁');
    await shot('s3-roadmap');

    check(hits.length === 1, `公開 JSON 一天內只讀一次（實際 ${hits.length} 次）`);
    check(hits.every((h) => h.method === 'GET' && !h.body), '請求不帶內容');
    check(!errs.length, `沒有頁面錯誤${errs.length ? `：${errs.join('；')}` : ''}`);
  } catch (e) {
    fails.push(String(e));
    await shot('s-fail').catch(() => 0);
  }
  await browser.close();
  server.close();
  if (fails.length) { console.error(`失敗：\n${fails.join('\n')}`); process.exit(1); }
  console.log('全部通過');
})();
