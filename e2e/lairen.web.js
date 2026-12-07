// 「來人」統一入口 e2e（#107，網頁版）：
// 各模組分頁列正中間的「來人」開面板 → 搜尋物品並開啟 → 快速指令「記一筆」開快速記帳 →
// 在面板內問來人「午餐 120」→ 確認卡在面板內寫入、提示列可復原 → 最近指令 → 上鎖模組不出現在搜尋結果 → 全頁對話。
// 執行：
//   cd app && EXPO_OFFLINE=1 npx expo export --platform web
//   node e2e/lairen.web.js
// 截圖（失敗時）寫到 E2E_SHOTS（預設系統暫存資料夾）；不要提交進 repo
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIST = process.env.E2E_DIST ?? path.join(__dirname, '../app/dist');
const SHOTS = process.env.E2E_SHOTS ?? os.tmpdir();
const PORT = Number(process.env.E2E_PORT ?? 8081);
const URL = `http://localhost:${PORT}`;
const PIN = '2580';
const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
const checks = [];
const check = (ok, label) => { checks.push({ ok: !!ok, label }); console.log(`${ok ? '✓' : '✗'} ${label}`); };

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();
  const A = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const panel = () => A.getByTestId('lairen-panel');
  const openPanel = async () => {
    await A.getByTestId('tab-lairen').click();
    await panel().waitFor();
  };
  const closePanel = async () => {
    await A.keyboard.press('Escape');
    await panel().waitFor({ state: 'detached' }).catch(() => 0);
    await A.waitForTimeout(300);
  };

  try {
    await A.goto(`${URL}/`);
    await acceptConsent(A);
    await A.getByTestId('go-create').click();
    await A.getByTestId('household-name').fill('甜蜜的家');
    await A.getByTestId('display-name').fill('媽媽');
    await A.getByTestId('name-next').click();
    await A.getByTestId('module-vehicle').click();
    await A.getByTestId('create-submit').click();
    await A.getByTestId('access-next').click();
    await A.getByTestId('spaces-next').click();
    await A.getByTestId('items-next').click();
    await A.getByText('填寫常用物品的數量').click();
    for (let i = 0; i < 4; i++) await A.getByTestId('qty-衛生紙-plus').click();
    await A.getByTestId('qty-save').click();
    await A.getByTestId('home-scan').waitFor();

    // 各模組分頁列正中間都有「來人」
    // #63：今天（/home）是跨模組首頁不帶情境；倉管情境從物品頁開
    for (const [route, label] of [['/items', '居家倉管'], ['/ledger', '家計簿'], ['/plans', '家庭計劃'], ['/vehicle', '車輛']]) {
      await A.goto(`${URL}${route}`);
      await openPanel();
      const ctxText = await A.getByTestId('lairen-context').textContent().catch(() => '');
      check(ctxText.includes(label), `${route} 中間按鈕開面板，情境「${label}」`);
      await closePanel();
    }
    const tabs = await A.locator('[role="tablist"]:visible:has([data-testid="tab-lairen"]) > *').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    check(tabs.indexOf('tab-lairen') === Math.ceil((tabs.length - 1) / 2), `「來人」在分頁列正中間（${tabs.join(',')}）`);

    // 搜尋物品 → 開物品頁
    await A.goto(`${URL}/home`);
    await openPanel();
    await A.getByTestId('lairen-input').fill('衛生紙');
    await A.getByTestId('lairen-hit-item').first().waitFor();
    check((await A.getByTestId('lairen-search').textContent()).includes('還有'), '輸入「衛生紙」顯示物品搜尋結果與庫存');
    check(await A.getByTestId('lairen-ask').isVisible(), '有輸入時也可以「問來人」');
    await A.getByTestId('lairen-hit-item').first().click();
    await A.waitForURL(/\/item\//);
    check(true, '點搜尋結果開啟物品頁');

    // 物品頁的情境建議（物品頁沒有分頁列：頁首「問來人」）
    await A.getByTestId('header-問來人').click();
    await panel().waitFor();
    check(await A.getByTestId('lairen-suggest-衛生紙還剩多少').isVisible(), '物品頁的面板建議「衛生紙還剩多少」');
    await closePanel();

    // 快速指令「記一筆」→ 家計簿快速記帳
    await A.goto(`${URL}/home`);
    await openPanel();
    check((await A.getByTestId('lairen-quick-entry').count()) === 0, '快速指令收在選單裡，沒點開不顯示');
    await A.getByTestId('lairen-menu').click();
    await A.getByTestId('lairen-quick-entry').click();
    await A.getByTestId('quick-entry').waitFor();
    check(true, '快速指令「記一筆」開啟快速記帳');
    await A.keyboard.press('Escape');
    await A.waitForTimeout(400);

    // 問來人：確認卡在面板內寫入、提示列可復原
    await A.goto(`${URL}/home`);
    await openPanel();
    await A.getByTestId('lairen-input').fill('午餐 120');
    const order = await panel().evaluate((el) => ['lairen-ask', 'lairen-search', 'lairen-quick'].map((id) => { const n = el.querySelector(`[data-testid="${id}"]`); return n ? n.getBoundingClientRect().top : 99999; }));
    check(order[0] < order[2], '看得懂的指令「問來人」排在快速指令前面');
    await A.getByTestId('lairen-send').click();
    await A.getByTestId('ai-card').waitFor();
    check(await panel().getByTestId('ai-card').isVisible(), '確認卡顯示在面板內（不跳頁）');
    await A.getByTestId('ai-card-confirm').click();
    await A.getByTestId('toast').waitFor();
    const toast = await A.getByTestId('toast').textContent();
    check(toast.includes('已記一筆 NT$ 120') && toast.includes('復原'), `面板內提示列完成式＋復原（${toast.trim()}）`);
    await A.getByTestId('toast-undo').click();
    await A.waitForTimeout(400);
    check((await A.getByTestId('ai-card-state').textContent()).includes('已取消'), '復原後卡片改為已取消');
    await A.getByTestId('lairen-input').fill('晚餐 250');
    await A.getByTestId('lairen-send').click();
    await A.getByTestId('ai-card-confirm').last().click();
    await A.getByTestId('toast').waitFor();
    await closePanel();
    await A.goto(`${URL}/ledger`);
    await A.getByTestId('entry-add').waitFor();
    await A.waitForTimeout(800);
    check((await A.locator('body').innerText()).includes('250'), '面板內確認的帳目寫進家計簿');

    // 最近指令
    await A.goto(`${URL}/home`);
    await openPanel();
    await A.getByTestId('lairen-menu').click();
    check(await A.getByTestId('lairen-recent-晚餐 250').isVisible(), '選單裡的最近指令記住「晚餐 250」');
    await A.getByTestId('lairen-input').fill('晚餐');
    check(await A.getByTestId('lairen-hit-entry').first().isVisible(), '搜尋得到帳目');
    await closePanel();

    // 上鎖家計簿：搜尋結果與最近指令不出現
    await A.goto(`${URL}/security`);
    await A.getByTestId('pin-open').click();
    await A.getByTestId('pin-new').fill(PIN);
    await A.getByTestId('pin-confirm').fill(PIN);
    await A.getByTestId('pin-save').click();
    await A.getByText('已設定 App 內 PIN').waitFor();
    await A.getByTestId('module-lock-ledger').click();
    await A.getByText('已將「家計簿」上鎖，進入時需要驗證').waitFor();
    await A.goto(`${URL}/home`);
    await openPanel();
    await A.getByTestId('lairen-menu').click();
    check((await A.getByTestId('lairen-recent-晚餐 250').count()) === 0, '家計簿上鎖時最近指令不列帳目');
    await A.getByTestId('lairen-input').fill('晚餐');
    await A.waitForTimeout(300);
    check((await A.getByTestId('lairen-hit-entry').count()) === 0, '家計簿上鎖時搜尋不出現帳目');
    check((await A.getByTestId('lairen-quick-entry').count()) === 0, '家計簿上鎖時不列「記一筆」快速指令');

    // 全頁對話（同一份對話）
    await A.getByTestId('lairen-expand').click();
    await A.waitForURL(/\/assistant/);
    await A.getByTestId('ai-msg-user').first().waitFor().catch(() => 0);
    check((await A.getByTestId('ai-msg-user').count()) >= 2, '全頁對話接續面板內的對話');
  } catch (e) {
    await A.screenshot({ path: path.join(SHOTS, 'lairen-fail.png') }).catch(() => 0);
    throw e;
  } finally {
    console.log('page errors:', errs.length, errs.slice(0, 3));
    await b.close();
    server.close();
  }
  const failed = checks.filter((c) => !c.ok);
  if (failed.length || errs.length) { console.error('FAIL', failed.map((c) => c.label).join('；'), errs.join('；')); process.exit(1); }
  console.log('lairen OK');
})().catch((e) => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
