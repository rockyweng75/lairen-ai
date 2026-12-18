// 使用聲明與法律文件 e2e（#90）：首次開啟顯示使用聲明 → 沒勾不能繼續 → 不同意顯示說明 → 看全文再回來 →
// 同意後進入首次設定；直接開模組網址也會被帶回使用聲明；重新整理不再提示；離開家庭後也不再提示；
// 「家庭與設定 → 關於」：服務條款、隱私權政策、程式授權可開啟，開放原始碼授權可搜尋、點開全文、看公開資料來源。
// 執行：
//   cd app && EXPO_OFFLINE=1 npx expo export --platform web
//   node e2e/legal.web.js
// 截圖（失敗時）寫到 E2E_SHOTS（預設系統暫存資料夾）；不要提交進 repo
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readLocal } = require('./lib/local');
const { hh } = require('./lib/household');
const DIST = process.env.LEGAL_DIST ?? path.join(__dirname, '../app/dist');
const SHOTS = process.env.E2E_SHOTS ?? os.tmpdir();
const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

const results = [];
const check = (ok, name) => { results.push([!!ok, name]); console.log(`${ok ? '✓' : '✗'} ${name}`); };

(async () => {
  await new Promise((r) => server.listen(8081, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  const pageErrors = [];
  A.on('pageerror', (e) => pageErrors.push(String(e)));
  try {
    // 1. 首次開啟：使用聲明
    await A.goto('http://localhost:8081/');
    await A.getByTestId('consent-check').waitFor({ timeout: 30000 });
    check(await A.getByTestId('consent-summary').isVisible(), '首次開啟顯示使用聲明重點條列');
    check(!(await A.getByTestId('go-create').isVisible().catch(() => false)), '還沒同意時看不到首次設定');
    check(/服務條款 1\.\d+\.\d+/.test(await A.getByTestId('consent-versions').textContent()), '顯示文件版本與生效日期');
    check(await A.getByTestId('consent-accept').isDisabled(), '沒勾「我已閱讀並同意」時「同意並繼續」不能按');
    await A.getByTestId('consent-accept').click({ force: true }).catch(() => 0);
    await A.waitForTimeout(300);
    check(await A.getByTestId('consent-check').isVisible(), '沒勾就按也停在使用聲明');

    // 不同意：停在該頁並說明
    await A.getByTestId('consent-decline').click();
    check(/無法使用/.test(await A.getByTestId('consent-declined').textContent()), '不同意時顯示離開說明並停在該頁');

    // 直接開模組或首次設定網址也會被帶回使用聲明
    for (const url of ['/onboarding', '/onboarding/join', '/household']) {
      await A.goto(`http://localhost:8081${url}`);
      await A.getByTestId('consent-check').waitFor({ timeout: 15000 });
    }
    check(true, '未同意時開首次設定、加入家庭、設定網址都會回到使用聲明');

    // 全文連結（未同意也能看）
    await A.getByTestId('consent-open-terms').click();
    await A.getByTestId('legal-doc-terms').waitFor();
    check(/中華民國法律/.test(await A.getByTestId('legal-doc-body').textContent()), '使用聲明可開啟服務條款全文');
    await A.goBack();
    await A.getByTestId('consent-open-privacy').click();
    await A.getByTestId('legal-doc-privacy').waitFor();
    check(/不收集、不上傳個人資料/.test(await A.getByTestId('legal-doc-body').textContent()), '使用聲明可開啟隱私權政策全文');
    {
      const body = await A.getByTestId('legal-doc-body').textContent();
      check(!/隱私權政策版本|生效日期 20|更新\*\*|1\.2\.0 更新重點/.test(body) && (await A.getByText('來人 AI 隱私權政策').count()) === 0, '本文不重複標題、版本行與更新紀錄');
      check(/這一版更新（1\.\d+\.\d+）/.test(await A.getByTestId('legal-latest-update').textContent()), '最上面顯示這一版更新');
      check(!(await A.getByTestId('legal-older-updates').isVisible().catch(() => false)), '過去的更新預設收起');
      await A.getByTestId('legal-older-toggle').click();
      check(/1\.2\.0/.test(await A.getByTestId('legal-older-updates').textContent()), '按「看過去的更新」展開舊紀錄');
      await A.getByTestId('legal-toc-2').click();
      await A.waitForTimeout(800);
      const box = await A.getByRole('heading', { name: /^3\. / }).first().boundingBox();
      check(box && box.y >= 0 && box.y < 120, '點目錄跳到該章節');
    }
    await A.goBack();

    // 勾選 → 同意 → 首次設定
    await A.getByTestId('consent-check').click();
    check(!(await A.getByTestId('consent-accept').isDisabled()), '勾選後可以按「同意並繼續」');
    await A.getByTestId('consent-accept').click();
    await A.getByTestId('go-create').waitFor({ timeout: 15000 });
    check(true, '同意後進入首次設定');
    const l = await readLocal(A);
    const rec = JSON.parse(l.data['legal.consent'] ?? 'null');
    check(rec && rec.terms && rec.privacy && rec.at, '同意紀錄存在這台裝置（版本＋時間）');
    check(typeof l.raw['legal.consent'] === 'string' && l.raw['legal.consent'].startsWith('enc1:'), '同意紀錄和其他本機資料一樣加密存放');

    // 重新整理不再提示
    await A.reload();
    await A.getByTestId('go-create').waitFor({ timeout: 15000 });
    check(!(await A.getByTestId('consent-check').isVisible().catch(() => false)), '同意後重新開啟不再提示');

    // 2. 建立家庭 → 關於
    await A.getByTestId('go-create').click();
    await A.getByTestId('household-name').fill('甜蜜的家');
    await A.getByTestId('display-name').fill('爸爸');
    await A.getByTestId('name-next').click();
    await A.getByTestId('create-submit').click();
    await A.getByTestId('access-next').click();
    await A.getByTestId('spaces-next').click();
    await A.getByTestId('items-next').click();
    await A.getByTestId('home-scan').waitFor();
    const ops = Object.entries((await readLocal(A)).data).filter(([k]) => k.startsWith('ops.')).map(([, v]) => v ?? '').join('');
    check(!/consent/i.test(ops), '同意紀錄沒有寫進變更紀錄');

    await A.goto('http://localhost:8081/household');
    await (await hh(A, 'other')).getByTestId('about-terms').waitFor();
    check(/同意了服務條款/.test(await (await hh(A, 'other')).getByTestId('about-consent').textContent()), '關於顯示這台裝置的同意紀錄');
    for (const [btn, doc, re] of [['about-terms', 'terms', /責任限制/], ['about-privacy', 'privacy', /裝置權限與用途/], ['about-license', 'license', /禁止商業使用|任何商業用途/]]) {
      await A.goto('http://localhost:8081/household');
      await (await hh(A, 'other')).getByTestId(btn).click();
      await A.getByTestId(`legal-doc-${doc}`).waitFor();
      check(re.test(await A.getByTestId(`legal-doc-${doc}`).textContent()), `關於 → ${doc} 可開啟`);
    }
    check(/PolyForm Noncommercial License 1\.0\.0/.test(await A.getByTestId('legal-license-original').textContent()), '程式授權附英文全文');
    check(/Required Notice/.test(await A.getByTestId('legal-notice').textContent()), '程式授權附 Required Notice');

    // 開放原始碼授權：搜尋、點開全文
    await A.goto('http://localhost:8081/household');
    await (await hh(A, 'other')).getByTestId('about-licenses').click();
    await A.getByTestId('licenses-search').waitFor();
    const total = Number((await A.getByTestId('licenses-count').textContent()).match(/\d+/)[0]);
    check(total > 100, `授權清單列出相依套件（${total} 個）`);
    await A.getByTestId('licenses-search').fill('react-native-svg');
    await A.getByTestId('license-react-native-svg').waitFor();
    const found = Number((await A.getByTestId('licenses-count').textContent()).match(/\d+/)[0]);
    check(found >= 1 && found < total, `搜尋 react-native-svg 只剩 ${found} 個`);
    await A.getByTestId('license-react-native-svg').click();
    await A.getByTestId('license-sheet-text').waitFor();
    check(/MIT/.test(await A.getByTestId('license-sheet-text').textContent()), '點開套件看到授權全文');
    await A.getByRole('button', { name: '關閉' }).last().click();
    await A.getByTestId('licenses-search').fill('MPL');
    await A.getByTestId('license-lightningcss').waitFor();
    check(true, '可以用授權名稱搜尋（MPL → lightningcss）');
    await A.getByTestId('licenses-search').fill('沒有這個套件zzz');
    await A.getByTestId('licenses-empty').waitFor();
    check(true, '搜尋不到時顯示提示');
    await A.getByText('公開資料').click();
    await A.getByTestId('source-weather').waitFor();
    check(/CC BY 4\.0/.test(await A.getByTestId('source-weather').textContent()), '公開資料來源列出 Open-Meteo（CC BY 4.0）');
    check(/政府資料開放授權條款/.test(await A.getByTestId('source-oil').textContent()), '公開資料來源列出政府資料開放授權條款');
    check(/App 的處理：/.test(await A.getByTestId('source-oil').textContent()) && /查證日期：\d{4}-/.test(await A.getByTestId('source-oil').textContent()), '公開資料來源列出 App 的處理與查證日期');

    // 3. 離開家庭後同意紀錄保留（同意的是這台裝置）
    await A.goto('http://localhost:8081/household');
    await (await hh(A, 'other')).getByTestId('leave').click();
    await A.getByRole('button', { name: '離開' }).last().click();
    await A.getByTestId('go-create').waitFor({ timeout: 15000 });
    check(!(await A.getByTestId('consent-check').isVisible().catch(() => false)), '離開家庭後不再要求同意');

    check(!pageErrors.length, `沒有頁面錯誤${pageErrors.length ? `：${pageErrors.join(' | ')}` : ''}`);
  } catch (e) {
    console.log('✗ 例外：', e.message);
    results.push([false, e.message]);
    await A.screenshot({ path: path.join(SHOTS, 'legal-fail.png'), fullPage: true }).catch(() => 0);
    console.log('截圖：', path.join(SHOTS, 'legal-fail.png'));
  }
  await browser.close();
  server.close();
  const failed = results.filter(([ok]) => !ok);
  console.log(failed.length ? `失敗 ${failed.length} 項` : `全部通過（${results.length} 項）`);
  process.exit(failed.length ? 1 : 0);
})();
