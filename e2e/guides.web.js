// App 內使用教學（issue 144）：
//   首頁「開始使用」多一項「設定 AI 助手」→ Gemini 教學 → 前往設定（助手設定面板）→ 金鑰欄位旁「怎麼申請？」
//   家庭與設定 → 使用教學總覽（分組、費用、狀態）→ 教學頁；中繼面板旁「怎麼架設？」
//   教學不送出任何網路請求（只在使用者點連結時開瀏覽器）
// 用法：網頁版（8081，建議 expo export 的 dist）啟動後執行 node e2e/guides.web.js <截圖資料夾>
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
const SHOTS = process.argv[2] ?? '.';
const APP = process.env.APP ?? 'http://localhost:8081';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  const errs = [];
  const fails = [];
  const external = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  A.on('pageerror', (e) => errs.push(String(e)));
  A.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(APP).origin && !u.protocol.startsWith('data')) external.push(u.host); });
  const shot = (n) => A.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });

  // 建立家庭（預設：只存在這支手機、不允許線上模型）
  await A.goto(`${APP}/`);
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-next').click();

  console.log('首頁任務');
  await A.getByTestId('onboarding-card').waitFor({ timeout: 15000 });
  const ai = A.getByTestId('onboarding-ai');
  await ai.waitFor();
  check((await ai.textContent()).includes('設定 AI 助手'), '「開始使用」有「設定 AI 助手」');
  check(/開始使用・\d\/5/.test(await A.getByTestId('onboarding-card').textContent()), '任務總數為 5');
  await shot('g1-today');
  external.length = 0;

  await ai.click();
  await A.getByTestId('guide-steps').waitFor();
  check(new URL(A.url()).pathname === '/guides/gemini', '點任務開 Gemini 教學');
  check(await A.getByTestId('guide-step-4').isVisible(), 'Gemini 教學有 4 個步驟');
  check((await A.getByTestId('guide-notes').textContent()).includes('家人共用金鑰'), '注意事項提醒可分享給家人');
  check((await A.getByTestId('guide-hero').textContent()).includes('未設定'), '狀態：未設定');
  await shot('g2-guide');

  await A.getByTestId('guide-go-settings').click();
  await A.getByTestId('ai-settings').waitFor();
  check(new URL(A.url()).pathname === '/assistant', '前往設定開到助手設定');
  await A.getByTestId('online-provider-claude').click();
  await A.getByTestId('online-guide').click();
  await A.getByTestId('guide-sheet').waitFor();
  check((await A.getByTestId('guide-sheet').textContent()).includes('Anthropic Claude 金鑰'), '欄位旁「怎麼申請？」依所選服務開教學');
  await shot('g3-sheet');
  await A.getByTestId('guide-sheet-close').click();
  await A.getByTestId('guide-sheet').waitFor({ state: 'detached' });

  console.log('使用教學總覽');
  await A.goto(`${APP}/household`);
  await (await hh(A, 'other')).getByTestId('guides-open').click();
  await A.getByTestId('guides-group-ai').waitFor();
  check(await A.getByTestId('guides-group-sync').isVisible(), '有「同步與家人」分組');
  check((await A.getByTestId('guides-group-life').count()) === 1, '有「生活資訊」分組（載具）');
  check((await A.getByTestId('guide-row-cwa').count()) === 0, '生活資訊模組沒開時不列氣象署');
  check((await A.getByTestId('guide-row-gemini').textContent()).includes('有免費額度'), '列出費用');
  check((await A.getByTestId('guide-row-invite').textContent()).includes('未設定'), '只有自己時邀請家人未設定');
  await shot('g4-overview');

  await A.getByTestId('guide-row-relay').click();
  await A.getByTestId('guide-steps').waitFor();
  // #105 起改為 NAS 映像＋設定網頁 QR 配對（不再手動 docker run、RELAY_SECRET）
  check((await A.getByTestId('guide-steps').textContent()).includes('ghcr.io/rockyweng75/lairen-relay'), '中繼教學有 Docker 映像');
  await A.getByTestId('guide-go-settings').click();
  await A.getByTestId('relay-sheet').waitFor();
  await A.getByTestId('guide-link-relay').click();
  await A.getByTestId('guide-sheet').waitFor();
  check((await A.getByTestId('guide-sheet').textContent()).includes(':8787/setup'), '中繼面板旁「怎麼架設？」（設定網頁配對）');
  await shot('g5-relay');

  check(external.length === 0, `教學沒有送出網路請求${external.length ? `：${[...new Set(external)].join(', ')}` : ''}`);
  check(errs.length === 0, `沒有頁面錯誤${errs.length ? `：${errs.join(' | ')}` : ''}`);
  await browser.close();
  if (fails.length) { console.error('失敗：', fails); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
