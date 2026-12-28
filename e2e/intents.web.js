// AI 助手新意圖 e2e（#108，網頁版、只用內建規則）：
// 記一筆、車輛、行程、用餐確認、繳費提醒與已繳 → 各自的確認卡；確認後寫入、Toast 可復原；
// 生活資訊沒有快取時引導更新；開畫面直接開啟；聯絡說明；小工具；手機設定、念給我聽、手機安全（網頁版不支援）；上鎖模組（家計簿）先要求解鎖。
// 執行：
//   cd app && EXPO_OFFLINE=1 npx expo export --platform web
//   node e2e/intents.web.js
// 截圖（失敗時）寫到 E2E_SHOTS（預設系統暫存資料夾）；不要提交進 repo
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { distFile } = require('./static');

const DIST = process.env.E2E_DIST ?? path.join(__dirname, '../app/dist');
const SHOTS = process.env.E2E_SHOTS ?? os.tmpdir();
const PORT = Number(process.env.E2E_PORT ?? 8081);
const URL = `http://localhost:${PORT}`;
const PIN = '2580';
const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const f = distFile(DIST, req.url);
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
  const last = async () => (await A.getByTestId('ai-msg-assistant').last().textContent());
  const say = async (q) => {
    const n = await A.getByTestId('ai-msg-assistant').count();
    await A.getByTestId('ai-input').fill(q);
    await A.getByTestId('ai-send').click();
    await A.waitForFunction((k) => document.querySelectorAll('[data-testid="ai-msg-assistant"]').length > k, n);
    await A.waitForTimeout(200);
  };
  const cardTitle = async () => (await A.getByTestId('ai-card').last().textContent());
  const confirmLast = async () => {
    await A.getByTestId('ai-card-confirm').last().click();
    await A.getByTestId('toast').waitFor();
    return (await A.getByTestId('toast').textContent());
  };

  try {
    await A.goto(`${URL}/`);
    await acceptConsent(A);
    await A.getByTestId('go-create').click();
    await A.getByTestId('household-name').fill('甜蜜的家');
    await A.getByTestId('display-name').fill('媽媽');
    await A.getByTestId('name-next').click();
    await A.getByTestId('module-vehicle').click();
    await A.getByTestId('module-life').click();
    await A.getByTestId('create-submit').click();
    await A.getByTestId('access-next').click();
    await A.getByTestId('spaces-next').click();
    await A.getByTestId('items-skip').click();
    await A.waitForTimeout(800);

    // 一台車
    await A.goto(`${URL}/vehicle`);
    await A.getByTestId('vehicle-empty').getByRole('button').click();
    await A.getByTestId('vehicle-name').fill('家用車');
    await A.getByTestId('vehicle-odometer').fill('35000');
    await A.getByTestId('vehicle-save').click();
    await A.getByTestId('vehicle-odo').waitFor();

    // 只用內建規則
    await A.goto(`${URL}/assistant`);
    await A.getByTestId('ai-empty').waitFor();
    await A.getByTestId('ai-engine').click();
    await A.getByTestId('ai-mode-rules').click();
    await A.keyboard.press('Escape');
    await A.waitForTimeout(400);

    // 記一筆 → 確認 → 復原
    await say('午餐 120');
    check((await cardTitle()).includes('記一筆') && (await cardTitle()).includes('共用帳記一筆支出 NT$ 120（餐飲）'), '「午餐 120」→ 記一筆確認卡（共用帳、餐飲）');
    const t1 = await confirmLast();
    check(t1.includes('已記一筆 NT$ 120') && t1.includes('復原'), `確認後 Toast 完成式＋復原（${t1.trim()}）`);
    await A.getByTestId('toast-undo').click();
    await A.waitForTimeout(400);
    check((await A.getByTestId('ai-card-state').last().textContent()).includes('已取消'), '復原後卡片改為已取消');

    // 易混淆：電費 1350 記一筆、繳了電話費 → 繳費
    await say('電費 1350');
    check((await cardTitle()).includes('水電瓦斯'), '「電費 1350」→ 記一筆（水電瓦斯），不是繳費');
    await A.getByTestId('ai-card-cancel').last().click();
    await say('繳了電話費');
    check((await cardTitle()).startsWith('記繳費'), '「繳了電話費」→ 記繳費卡');
    await A.getByTestId('ai-card-confirm').last().click();
    await A.getByTestId('ai-card-error').last().waitFor();
    check((await A.getByTestId('ai-card-error').last().textContent()).includes('請輸入金額'), '已繳沒金額時擋下');
    await A.getByTestId('ai-card-amount').last().fill('899');
    check((await confirmLast()).includes('繳電話費'), '補金額後記進家計簿');

    // 繳費提醒
    await say('管理費 2000 每月 10 號');
    check((await cardTitle()).includes('繳費提醒') && (await cardTitle()).includes('每月'), '「管理費 2000 每月 10 號」→ 繳費提醒（每月）');
    check((await confirmLast()).includes('已新增固定支出「管理費」'), '每月的繳費提醒建成固定支出（#81）');
    // 繳了 → 對到固定支出，帶入這期金額
    await say('繳了管理費');
    check((await last()).includes('固定支出「管理費」'), '「繳了管理費」對到固定支出');
    check((await confirmLast()).includes('已繳「管理費」NT$ 2,000'), '標記這期已繳');

    // 車輛：一台車自動帶入
    await say('加油 1200 里程 35210');
    check((await cardTitle()).includes('記車輛・加油') && (await cardTitle()).includes('家用車'), '「加油 1200 里程 35210」→ 記車輛（自動帶入家用車）');
    check((await confirmLast()).includes('已記錄家用車加油 NT$ 1,200'), '車輛紀錄寫入');

    // 行程、用餐
    await say('週六 10 點帶小明打疫苗');
    check((await cardTitle()).includes('新增行程・帶小明打疫苗'), '行程確認卡');
    check((await confirmLast()).includes('已加入「帶小明打疫苗」'), '行程寫入家庭計劃');
    await say('今晚不回家吃飯');
    check((await cardTitle()).includes('用餐確認・不回家吃晚餐'), '用餐確認卡');
    check((await confirmLast()).includes('媽媽 不回家吃晚餐'), '用餐確認寫入家庭計劃（帶成員名稱）');

    // 不寫入的意圖
    await say('明天會下雨嗎');
    check((await last()).includes('還沒有降雨的資料'), '生活資訊：沒有快取時引導更新（不發請求）');
    await say('打給陳師傅');
    check((await last()).includes('通訊錄裡沒有「陳師傅」'), '聯絡：通訊錄沒有這個人時引導新增');
    await say('計時 10 分鐘');
    check(await A.getByTestId('ai-timer').last().isVisible(), '小工具：計時倒數');
    // #289 手機設定小幫手：網頁版沒有原生模組，說明不支援（不出確認卡、不用管家口吻）
    await say('手機怎麼都沒聲音');
    check((await last()).startsWith('幫你檢查跟聲音有關的設定'), '手機設定：依症狀回覆（一般語氣）');
    check(await A.getByTestId('phone-check-unsupported').last().isVisible(), '手機設定：網頁版顯示不支援');
    // #291 看與聽：網頁版沒有文字辨識與放大鏡
    await say('幫我念這張');
    check((await last()).startsWith('拍一張要念的東西'), '念給我聽：一般語氣回覆');
    check(await A.getByTestId('read-aloud-unsupported').last().isVisible(), '念給我聽：網頁版顯示不支援');
    // #292 手機安全：網頁版沒有原生模組，說明不支援並提供 165
    await say('有沒有木馬');
    check((await last()).startsWith('幫你檢查有沒有 App 拿了危險的權限'), '手機安全：一般語氣回覆');
    check(await A.getByTestId('security-unsupported').last().isVisible() && await A.getByTestId('security-165').last().isVisible(), '手機安全：網頁版顯示不支援與 165');
    // 存錢目標、待辦、加入採購
    await say('目標進度');
    check((await last()).includes('還沒有存錢目標'), '存錢目標：沒有目標時引導新增');
    await say('新增存錢目標 日本旅遊 5萬 明年底');
    check((await cardTitle()).includes('新增存錢目標') && (await cardTitle()).includes('50,000'), '新增存錢目標：確認卡帶入名稱與金額');
    await A.getByTestId('ai-card').last().screenshot({ path: path.join(SHOTS, 'intents-goal-create.png') });
    check((await confirmLast()).includes('日本旅遊'), '新增存錢目標：確認後新增');
    await say('存三千到旅遊');
    check((await cardTitle()).includes('存入目標') && (await cardTitle()).includes('日本旅遊'), '存入目標：比對到「日本旅遊」');
    await A.getByTestId('ai-card').last().screenshot({ path: path.join(SHOTS, 'intents-goal-deposit.png') });
    check((await confirmLast()).includes('3,000'), '存入目標：確認後存入');
    await say('日本旅遊還差多少');
    check((await last()).includes('還差') && (await last()).includes('6%'), '存錢目標：直接回答進度');
    await say('提醒我倒垃圾');
    check((await cardTitle()).includes('新增待辦'), '待辦：確認卡');
    await A.getByTestId('ai-card').last().screenshot({ path: path.join(SHOTS, 'intents-todo.png') });
    check((await confirmLast()).includes('倒垃圾'), '待辦：確認後加入');
    await say('記得買牛奶');
    check((await cardTitle()).includes('加入採購'), '加入採購：確認卡');
    // 追問：缺什麼就問一句，下一句補上
    await say('午餐');
    check((await last()).includes('午餐多少錢？'), '追問：只說「午餐」先問多少錢');
    await say('一百二');
    check((await cardTitle()).includes('共用帳記一筆支出 NT$ 120（餐飲）'), '追問：回「一百二」後出記帳卡');
    await say('繳費');
    check((await last()).includes('繳哪一筆費用？'), '追問：「繳費」先問哪一筆');
    const n0 = await A.getByTestId('ai-msg-assistant').count();
    await A.getByTestId('ai-quick-電費').last().click();
    await A.waitForFunction((k) => document.querySelectorAll('[data-testid="ai-msg-assistant"]').length > k, n0);
    check((await last()).includes('電費已經繳了，還是要設定提醒？'), '追問：點「電費」快速回覆後再問繳了沒');
    await say('算了');
    check((await last()).includes('好的，取消了'), '追問：說「算了」取消');
    // 對話輔助：改卡片、一句多筆、閒聊、查詢問句
    await say('早餐 80');
    await say('改成 95');
    check((await last()).includes('已把金額改成 NT$ 95'), '「改成 95」修改上一張卡片');
    check((await A.getByTestId('ai-card').last().textContent()).includes('95'), '卡片金額跟著改');
    await say('午餐 120 晚餐 200');
    check((await A.getByTestId('ai-card').count()) >= 3 && (await cardTitle()).includes('200'), '一句兩筆：拆成兩張確認卡');
    await say('謝謝');
    check((await last()).includes('不客氣'), '閒聊：謝謝 → 不客氣');
    await say('今天要做什麼');
    await A.waitForURL(/\/plans/);
    check(true, '「今天要做什麼」開家庭計劃，不產生行程卡');
    await A.goBack();
    await A.waitForURL(/\/assistant/);
    await say('講個笑話');
    check((await last()).includes('我可以幫你'), 'unknown：列出能做的事');
    await say('開家計簿');
    await A.waitForURL(/\/ledger/);
    check(true, '「開家計簿」直接開啟家計簿');
    await A.waitForTimeout(800);
    await A.screenshot({ path: path.join(SHOTS, 'intents-ledger.png') });
    check((await A.locator('body').innerText()).includes('899'), '家計簿看得到助手記的帳');

    // 上鎖家計簿 → 助手先要求解鎖
    await A.goto(`${URL}/security`);
    await A.getByTestId('pin-open').click();
    await A.getByTestId('pin-new').fill(PIN);
    await A.getByTestId('pin-confirm').fill(PIN);
    await A.getByTestId('pin-save').click();
    await A.getByText('已設定 App 內 PIN').waitFor();
    await A.getByTestId('module-lock-ledger').click();
    await A.getByText('已將「家計簿」上鎖，進入時需要驗證').waitFor();
    await A.goto(`${URL}/assistant`);
    await A.getByTestId('ai-input').waitFor();
    await say('晚餐 250');
    check((await last()).includes('家計簿已上鎖'), '家計簿上鎖時「晚餐 250」先要求解鎖');
    check((await A.getByTestId('ai-card').count()) === 0 || !(await cardTitle()).includes('250'), '上鎖時不產生確認卡');
    const cards = await A.getByTestId('ai-card').count();
    await A.getByTestId('ai-unlock').last().click();
    await A.getByTestId('module-unlock-sheet-pin').fill(PIN);
    await A.getByTestId('module-unlock-sheet-pin-submit').click();
    await A.waitForFunction((k) => document.querySelectorAll('[data-testid="ai-card"]').length > k, cards);
    check((await cardTitle()).includes('NT$ 250'), '解鎖後產生確認卡');
  } catch (e) {
    await A.screenshot({ path: path.join(SHOTS, 'intents-fail.png') }).catch(() => 0);
    throw e;
  } finally {
    console.log('page errors:', errs.length, errs.slice(0, 3));
    await b.close();
    server.close();
  }
  const failed = checks.filter((c) => !c.ok);
  if (failed.length || errs.length) { console.error('FAIL', failed.map((c) => c.label).join('；'), errs.join('；')); process.exit(1); }
  console.log('intents OK');
})().catch((e) => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
