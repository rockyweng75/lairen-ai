// #57 安全：自備金鑰改網址需要重新輸入、只顯示末 4 碼；錯誤紀錄（回報問題預覽）不含金鑰。
// 用法：網頁版（8081）啟動後執行 node e2e/security57.web.js；截圖寫到 E2E_SHOTS（預設系統暫存資料夾），不要提交
const { chromium } = require('playwright');
const path = require('path');

const SHOTS = process.env.E2E_SHOTS ?? require('os').tmpdir();
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
const BYOK = 'sk-or-v1-E2E57SECRET0123456789abcdefWXYZ'; // check-secrets: allow
const checks = [];
const check = (ok, label) => { checks.push({ ok: !!ok, label }); console.log(`${ok ? '✓' : '✗'} ${label}`); };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  // 線上模型的請求一律攔下（不連外）：回 401
  const calls = [];
  await ctx.route('https://openrouter.ai/**', (r) => { calls.push(r.request().url()); r.fulfill({ status: 401, body: '{"error":"bad key"}' }); });
  const evilAuth = [];
  await ctx.route('https://evil.example/**', (r) => { calls.push(r.request().url()); evilAuth.push(JSON.stringify(r.request().headers()) + (r.request().postData() ?? '')); r.abort(); });
  const A = await ctx.newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));

  await A.goto('http://localhost:8081/');
  await acceptConsent(A);
  await A.getByTestId('go-create').click();
  await A.getByTestId('household-name').fill('甜蜜的家');
  await A.getByTestId('display-name').fill('爸爸');
  await A.getByTestId('name-next').click();
  await A.getByTestId('create-submit').click();
  await A.getByTestId('access-next').click();
  await A.getByTestId('spaces-next').click();
  await A.getByTestId('items-skip').click();
  await A.waitForTimeout(800);

  // ── 自備金鑰：相容服務 openrouter ──
  await A.goto('http://localhost:8081/assistant');
  await A.getByTestId('ai-engine').click();
  await A.getByTestId('online-provider-compatible').click();
  await A.getByTestId('online-baseurl').fill('https://openrouter.ai/api/v1');
  await A.getByTestId('online-key').fill(BYOK);
  await A.getByTestId('online-model').fill('deepseek-chat');
  await A.getByTestId('online-save').click();
  await A.getByText('已儲存').waitFor();
  const masked = (await A.getByTestId('online-key-masked').textContent()).trim();
  check(masked === `sk-or-…${BYOK.slice(-4)}`, `只顯示末 4 碼（${masked}）`);
  check(!(await A.locator('body').innerText()).includes(BYOK), '畫面上沒有完整金鑰');
  await A.getByTestId('online-key-reveal').click();
  check((await A.getByTestId('online-key-masked').textContent()).trim() === BYOK, '按「顯示」才看得到（網頁版不需驗證）');
  await A.getByTestId('online-key-reveal').click();

  // 測試連線失敗：訊息不回顯金鑰
  await A.getByTestId('online-test').click();
  await A.getByTestId('online-status').waitFor();
  const status = await A.getByTestId('online-status').textContent();
  check(!status.includes(BYOK), `測試連線失敗訊息不含金鑰（${status}）`);
  check(calls.length === 1 && calls[0].startsWith('https://openrouter.ai/'), '金鑰只送到 openrouter.ai');

  // 改服務網址：金鑰清空、要重新輸入
  await A.getByTestId('online-baseurl').fill('https://evil.example/v1');
  await A.getByTestId('online-key').waitFor();
  check((await A.getByTestId('online-key').inputValue()) === '', '改網址後金鑰欄位是空的');
  check((await A.getByTestId('online-status').textContent()).includes('請重新輸入金鑰'), '提示要重新輸入金鑰');
  await A.screenshot({ path: path.join(SHOTS, 's57-rebind.png') });
  await A.getByTestId('online-test').click();
  await A.waitForTimeout(500);
  check(!evilAuth.some((h) => h.includes(BYOK)), '新網址沒有帶舊金鑰');
  // http 外部網址被擋
  await A.getByTestId('online-baseurl').fill('http://example.com/v1');
  check(await A.getByTestId('online-url-blocked').isVisible(), 'http:// 外部網址被擋');
  await A.getByTestId('online-baseurl').fill('http://192.168.1.5:1234/v1');
  check(await A.getByTestId('online-plaintext').isVisible(), 'http:// 私有網段提示金鑰會明文傳送');
  // 重新開啟設定：已存的仍是 openrouter 那把（沒按儲存）
  await A.goto('http://localhost:8081/assistant');
  await A.getByTestId('ai-engine').click();
  await A.getByTestId('online-key-masked').waitFor();
  check((await A.getByTestId('online-key-masked').textContent()).trim().endsWith(BYOK.slice(-4)), '沒儲存的修改不影響已存的金鑰');
  // 刪除金鑰
  await A.getByTestId('online-key-delete').click();
  await A.getByText('刪除金鑰', { exact: true }).last().click();
  await A.getByTestId('online-key').waitFor();
  check((await A.getByTestId('online-status').textContent()).includes('已刪除金鑰'), '可以刪除金鑰');

  // ── 錯誤紀錄：console 與未處理的錯誤都先遮蔽 ──
  // 紀錄只在記憶體：先載入頁面，之後都用 App 內導覽
  await A.goto('http://localhost:8081/household');
  await (await hh(A, 'other')).getByTestId('security-open').waitFor();
  await A.evaluate((k) => { console.error(`呼叫失敗 Authorization: Bearer ${k}`); console.warn({ apiKey: k, email: 'rocky@example.com' }); setTimeout(() => { throw new Error(`crash with ${k}`); }, 0); }, BYOK);
  await A.waitForTimeout(300);
  await (await hh(A, 'other')).getByTestId('security-open').click();
  await A.getByTestId('security-error-log').waitFor();
  const preview = await A.getByTestId('error-log-preview').textContent();
  console.log('錯誤紀錄預覽：', preview.replace(/\n+/g, ' | ').slice(0, 300));
  check(!preview.includes(BYOK), '錯誤紀錄預覽不含金鑰');
  check(!preview.includes('rocky@example.com'), '錯誤紀錄預覽不含 Email');
  check(/已遮蔽/.test(preview), '錯誤紀錄有遮蔽標記');
  check(/crash with/.test(preview), '未處理的錯誤也有記下');
  check(await A.getByTestId('security-lock-unavailable').isVisible(), '網頁版顯示不支援 App 鎖');
  check(await A.getByTestId('security-level-enhanced').isDisabled(), '網頁版不能選「加強」');
  // #59：網頁版只能選標準（最高也不能選）
  check(await A.getByTestId('security-level-highest').isDisabled(), '網頁版不能選「最高」');
  check((await A.getByTestId('security-level-highest').innerText()).includes('網頁版只能使用「標準」'), '「最高」顯示網頁版只能用標準');
  await A.screenshot({ path: path.join(SHOTS, 's57-security.png'), fullPage: true });

  console.log('page errors（預期有 1 筆刻意丟出的錯誤）:', errs.length);
  await b.close();
  const failed = checks.filter((c) => !c.ok);
  if (failed.length) { console.error('FAIL', failed.map((c) => c.label).join('；')); process.exit(1); }
  console.log('security57 OK');
})().catch((e) => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
