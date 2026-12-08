// #59 安全等級（網頁版只驗標準與介面）：家庭規則、信任的自架環境、目前實際生效的保護、延長邀請碼
// 用法：中繼（8787，RELAY_SECRET=test-secret）與網頁版（8081，expo export 的 dist）啟動後執行 node e2e/security59.web.js
// 截圖寫到 E2E_SHOTS（預設系統暫存資料夾），不要提交
const { chromium } = require('playwright');
const path = require('path');
const { acceptConsent } = require('./lib/consent');
const SHOTS = process.env.E2E_SHOTS ?? require('os').tmpdir();
const { hh } = require('./lib/household');
const RELAY = process.env.RELAY ?? 'http://localhost:8787';
const checks = [];
const check = (ok, label) => { checks.push({ ok: !!ok, label }); console.log(`${ok ? '✓' : '✗'} ${label}`); };

(async () => {
  const browser = await chromium.launch();
  const A = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  try {
    await A.goto('http://localhost:8081/');
    await acceptConsent(A);
    await A.getByTestId('go-create').click();
    await A.getByTestId('household-name').fill('規則之家');
    await A.getByTestId('display-name').fill('爸爸');
    await A.getByTestId('name-next').click();
    await A.getByTestId('create-submit').click();
    await A.getByTestId('access-next').click();
    await A.getByTestId('spaces-next').click();
    await A.getByTestId('items-skip').click();
    await A.waitForTimeout(500);

    // 沒設定同步：信任的自架環境不能開；保護清單
    await A.goto('http://localhost:8081/security');
    await A.getByTestId('security-household-rules').waitFor();
    check(await A.getByTestId('rule-selfhost').locator('input').isDisabled(), '沒有自架同步時不能開「信任的自架環境」');
    check((await A.getByTestId('protect-e2e').innerText()).includes('開啟'), '保護清單：同步資料端對端加密（不可關）');
    check((await A.getByTestId('protect-web').innerText()).includes('只能使用「標準」'), '保護清單：網頁版只能標準');
    check(await A.getByTestId('security-level-basic').isDisabled() && await A.getByTestId('security-level-highest').isDisabled(), '網頁版不能選基本與最高');
    check((await A.locator('[data-testid="trust-unverified"]').count()) === 1, '網頁版這台列為未驗證裝置');

    // 開「新裝置需要硬體證明」：ConfirmDialog 列出未驗證裝置
    await A.getByTestId('rule-attestation').click();
    await A.getByText('目前未驗證的裝置', { exact: false }).waitFor();
    check(await A.getByText('爸爸的網頁版', { exact: false }).count() > 0 || await A.getByText('爸爸的裝置', { exact: false }).count() > 0, 'ConfirmDialog 列出目前未驗證的裝置');
    await A.getByRole('button', { name: '開啟' }).click();
    await A.getByText('已開啟「新裝置需要硬體證明」').waitFor();
    check((await A.getByTestId('protect-attest').innerText()).startsWith('開啟'), '保護清單：新裝置需要硬體證明已開啟');
    check(await A.locator('[data-testid^="trust-allow-"]').count() === 1, '未驗證裝置可以標記「仍然信任」');

    // 設定自架中繼（localhost＝私有網段）→ 開信任的自架環境
    await A.goto('http://localhost:8081/household');
    await (await hh(A, 'sync')).getByTestId('setup-relay').click();
    await A.getByTestId('relay-url').fill(RELAY);
    await A.getByTestId('relay-secret').fill('test-secret');
    await A.getByTestId('relay-save').click();
    await A.getByText('已連上家裡的伺服器，開始同步').waitFor();
    await A.goto('http://localhost:8081/security');
    await A.getByTestId('rule-selfhost').waitFor();
    check(!(await A.getByTestId('rule-selfhost').locator('input').isDisabled()), '私有網段中繼：可以開「信任的自架環境」');
    await A.getByTestId('rule-selfhost').click();
    await A.getByText('維持不變', { exact: false }).waitFor();
    check(await A.getByText('手機本機加密、同步資料端對端加密', { exact: false }).isVisible(), 'ConfirmDialog 列出放寬與不變的項目');
    await A.getByRole('button', { name: '開啟' }).click();
    await A.getByText('已開啟「信任的自架環境」').waitFor();
    check((await A.getByTestId('protect-attest').innerText()).includes('不要求'), '信任的自架環境：不要求硬體證明');
    check((await A.getByTestId('protect-http').innerText()).includes('不再提示'), '信任的自架環境：私有網段 http 不再提示');
    check((await A.getByTestId('protect-invite').innerText()).includes('24 小時'), '信任的自架環境：邀請碼可延長');
    await A.screenshot({ path: path.join(SHOTS, 'security59.png'), fullPage: true });

    // 邀請碼延長到 24 小時
    await A.goto('http://localhost:8081/household');
    await (await hh(A, 'family')).getByTestId('invite-open').click();
    await A.getByTestId('invite-ttl-1440').click();
    await A.waitForTimeout(300);
    const cd = await A.getByTestId('invite-countdown').innerText();
    check(/(23 小時 5\d|24 小時 0) 分/.test(cd), `邀請碼 24 小時（${cd}）`);
    const code = (await A.getByTestId('invite-text').textContent()).trim();
    const inv = JSON.parse(Buffer.from(code.replace('homeinv1:', ''), 'base64url').toString('utf8'));
    check(inv.long === true, '邀請內容標示延長');
    await A.mouse.click(195, 40);
  } catch (e) {
    console.log('FAIL', String(e).slice(0, 400));
    await A.screenshot({ path: path.join(SHOTS, 'security59-fail.png'), fullPage: true }).catch(() => 0);
    checks.push({ ok: false, label: 'exception' });
  }
  console.log('page errors:', errs.length ? errs : 'none');
  await browser.close();
  const bad = checks.filter((c) => !c.ok);
  console.log(bad.length ? `security59 FAILED (${bad.length})` : 'security59 OK');
  process.exit(bad.length ? 1 : 0);
})();
