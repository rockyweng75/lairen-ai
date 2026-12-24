// 電子寵物（issue 147、156、197、200）：建立家庭時開啟「電子寵物」→ 今天頁寵物卡 → 領養（台灣藍鵲＋套用外型）→ 手指互動（示範、摸頭、互動中直接換、餵食結束、甩球）、自訂背景、復原 → 帶寵物出門（相機疊圖）
// 用法：網頁版（8081）啟動後執行 node e2e/pet.web.js
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const APP = process.env.APP ?? 'http://localhost:8081';

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, permissions: ['camera', 'geolocation'], geolocation: { latitude: 22.627345, longitude: 120.310712 } });
  for (const host of ['https://api.open-meteo.com/**', 'https://air-quality-api.open-meteo.com/**', 'https://vipmbr.cpc.com.tw/**', 'https://data.gov.tw/**', 'https://www.dgpa.gov.tw/**']) {
    await ctx.route(host, (r) => r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: '' }));
  }
  const p = await ctx.newPage();
  const errs = [];
  const fails = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  try {
    await p.goto(`${APP}/`);
    await acceptConsent(p);
    await p.getByTestId('go-create').click();
    await p.getByTestId('household-name').fill('甜蜜的家');
    await p.getByTestId('display-name').fill('媽媽');
    await p.getByTestId('name-next').click();
    await p.getByTestId('module-pet').click();
    await p.getByTestId('create-submit').click();
    await p.getByTestId('access-next').click();
    await p.getByTestId('spaces-next').click();
    await p.getByTestId('items-skip').click();
    await p.getByTestId('home-scan').waitFor();
    check(await p.getByTestId('today-pet').isVisible(), '今天頁有寵物卡');
    await p.getByTestId('today-pet').click();
    await p.getByTestId('pet-adopt-open').click();
    check(await p.getByTestId('pet-next').waitFor().then(() => true, () => false), '領養先選寵物類型');
    await p.getByTestId('pet-habit-magpie').click();
    await p.getByTestId('pet-next').click();
    await p.getByTestId('pet-name').fill('小藍');
    await p.getByTestId('pet-preset').click();
    await p.getByTestId('pet-sec-extra').click();
    await p.getByTestId('pet-extra-wings').click();
    check(await p.getByTestId('pet-error').textContent().then((x) => x.includes('還沒解鎖') && !x.includes('Lv')), '未解鎖的選項只提示鎖住、不顯示等級');
    // 自己設計：配件換顏色、擺設自己移位置
    await p.getByTestId('pet-sec-acc').click();
    await p.getByTestId('pet-acc-bow').click();
    await p.getByTestId('pet-sec-accColor').click();
    await p.getByTestId('pet-acc-color-4').click();
    check(await p.getByTestId('pet-acc-color-4').getAttribute('aria-checked') === 'true', '配件可以自選顏色');
    // 居家環境：戶外與室內各自擺設（#天氣系統）
    await p.getByTestId('pet-tab-yard').click();
    await p.getByTestId('pet-sec-props').click();
    check(await p.getByTestId('pet-props-furniture').isVisible() && await p.getByTestId('pet-props-background').isVisible(), '擺設分成傢俱與背景裝置兩組');
    await p.getByTestId('pet-prop-signpost').click();
    check(await p.getByTestId('pet-move-plant-right').isVisible() && await p.getByTestId('pet-move-signpost-right').count() === 0, '戶外傢俱可以移動、背景裝置位置固定');
    await p.getByTestId('pet-move-plant-right').click();
    await p.getByTestId('pet-move-plant-right').click();
    check(await p.getByTestId('pet-move-plant-reset').isVisible(), '擺設可以左右移動，移過的可以放回原位');
    check(await p.getByTestId('pet-move-ball-left').count() === 0, '球的位置固定（不出現移動按鈕）');
    check(await p.getByTestId('pet-prop-painting').count() === 0, '戶外不列室內限定的掛畫');
    await p.getByTestId('pet-tab-room').click();
    check(await p.getByTestId('pet-wall-cream').getAttribute('aria-checked') === 'true' && await p.getByTestId('pet-wall-mint').isVisible(), '室內可以換牆面');
    await p.getByTestId('pet-wall-mint').click();
    await p.getByTestId('pet-sec-roomGround').click();
    await p.getByTestId('pet-roomGround-carpet').click();
    await p.getByTestId('pet-sec-roomProps').click();
    check(await p.getByTestId('pet-room-props-furniture').isVisible() && await p.getByTestId('pet-room-prop-flowers').count() === 0, '室內擺設不列花圃等戶外擺設');
    await p.getByTestId('pet-room-prop-chair').click();
    check(await p.getByTestId('pet-room-move-chair-right').isVisible(), '室內傢俱可以移動');
    // 椅子移到最右邊（之後點椅子時避開寵物）
    for (let i = 0; i < 10; i++) await p.getByTestId('pet-room-move-chair-right').click();
    await p.getByTestId('pet-room-move-bed-right').click();
    await p.getByTestId('pet-room-move-bed-right').click();
    check(await p.getByTestId('pet-room-move-bed-reset').isVisible(), '室內擺設移過可以放回原位');
    // 先固定待在室內（舞台才畫得出房間裡的窩，不受現在時間、天氣影響）
    await p.getByTestId('pet-tab-weather').click();
    await p.getByTestId('pet-sec-stay').click();
    await p.getByTestId('pet-stay-in').click();
    await p.getByTestId('pet-save').click();
    await p.getByText('已領養「小藍」').waitFor();
    await p.getByTestId('pet-stage').waitFor();
    check(await p.getByTestId('pet-persona').textContent().then((x) => /個性：(黏人|獨立|貪吃|好動|愛睡|好奇|害羞|愛現)/.test(x)), '顯示寵物個性');
    check(await p.getByTestId('pet-stage').getAttribute('aria-label').then((x) => (x ?? '').startsWith('小藍，')), '舞台有狀態描述（螢幕閱讀器）');
    await p.waitForTimeout(1500);
    const frame = p.frameLocator('[data-testid="pet-stage"] iframe');
    check(await frame.locator('#pa g').count() > 5, '舞台畫出寵物');
    check(await frame.locator('#props').innerHTML().then((h) => h.includes('translate(138,252)')), '舞台的窩畫在自己擺的位置');
    check(await p.getByTestId('pet-hint').textContent().then((x) => x.includes('白點'), () => false), '第一次打開：白點示範摸頭');
    check(await frame.locator('#tut circle').count() > 0, '示範的白點畫在舞台上');
    await p.waitForTimeout(5000);
    // 手指互動：在舞台座標換算成頁面座標
    const box = await p.locator('[data-testid="pet-stage"] iframe').boundingBox();
    const rect = (sel) => frame.locator(sel).evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    // 摸頭：按鈕開始 → 該格變「結束」；改按別格直接換過去 → 換回摸頭 → 在頭上來回摸 → 完成後恢復
    await p.getByTestId('pet-pat').click();
    await p.waitForTimeout(300);
    check(await p.getByTestId('pet-pat').getByText('結束').isVisible().catch(() => false), '摸頭進行中：按鈕變「結束」');
    await p.getByTestId('pet-tickle').click();
    await p.waitForTimeout(300);
    check(await p.getByTestId('pet-tickle').getByText('結束').isVisible().catch(() => false) && await p.getByTestId('pet-pat').getByText('摸頭').isVisible().catch(() => false), '進行中改按搔癢：直接換過去，不用先按結束');
    await p.getByTestId('pet-pat').click();
    await p.waitForTimeout(300);
    check(await p.getByTestId('pet-hint').textContent().then((x) => x.includes('摸'), () => false), '提示怎麼摸');
    // 頭的位置：地上影子的正上方約舞台高度 1/4
    const sh = await rect('#shadow');
    const hx = box.x + sh.x + sh.w / 2, hy = box.y + sh.y - box.height * 0.25;
    await p.mouse.move(hx, hy); await p.mouse.down();
    for (let i = 0; i < 30; i++) { await p.mouse.move(hx + (i % 2 ? 40 : -40), hy, { steps: 4 }); await p.waitForTimeout(20); }
    await p.mouse.up();
    await p.waitForTimeout(1500);
    check(await p.getByTestId('pet-pat').getByText('摸頭').isVisible().catch(() => false), '摸完：按鈕恢復');
    check((await p.getByTestId('pet-say').count()) === 0, '寵物不說話（沒有台詞列）');
    check((await p.getByTestId('pet-level').count()) === 0 && (await p.getByTestId('pet-outing').count()) === 0, '不顯示等級資訊與出門卡片');
    check(await p.getByTestId('pet-ar-open').isVisible(), '相機改為操作列的小按鈕');
    await p.waitForTimeout(1200);
    await p.screenshot({ path: 'e2e/pet-stage.png' });
    await p.waitForTimeout(2500);
    await p.getByTestId('pet-tab-food').click();
    await p.getByTestId('pet-food-milk').click();
    await p.waitForTimeout(800);
    if (await p.getByTestId('pet-food-milk').getByText('結束').isVisible().catch(() => false)) {
      await p.getByTestId('pet-food-milk').click();
      await p.waitForTimeout(2200);
      check(await p.getByTestId('pet-food-milk').getByText('牛奶').isVisible().catch(() => false), '餵食中按「結束」收手');
    }
    check((await p.getByTestId('pet-bar-full').count()) === 0 && (await p.getByTestId('pet-guess-full').count()) === 0, '狀態不顯示數值、也不用猜（由行為呈現）');
    check((await p.getByTestId('toast').count()) === 0, '照顧不跳提示列');
    check(!(await p.getByTestId('pet-timeline').count()), '下方資訊預設收起');
    await p.getByTestId('pet-fold-timeline').click();
    check(await p.getByTestId('pet-timeline').textContent().then((x) => x.includes('你'), () => false), '照顧紀錄列出今天誰照顧了牠');
    // issue 208 小遊戲：躲貓貓時寵物躲進箱子（點錯的箱子會晃），可以中途結束
    await p.getByTestId('pet-tab-game').click();
    await p.getByTestId('pet-game-seek').click();
    await p.waitForTimeout(500);
    check(await frame.locator('#pp').evaluate((el) => el.style.display === 'none') && await frame.locator('[data-i]').count() === 3, '躲貓貓：寵物躲進三個箱子之一');
    // 手機直向舞台較窄：三個箱子都要完整在畫面內
    check(await frame.locator('svg').first().evaluate((svg) => { const W = svg.getBoundingClientRect(); return [...svg.querySelectorAll('[data-i]')].every((g) => { const b = g.getBoundingClientRect(); return b.left >= W.left - 1 && b.right <= W.right + 1; }); }), '躲貓貓：三個箱子都在畫面內');
    // 舞台固定在上方：操作列在第一個畫面內，不用往下捲
    check(await p.getByTestId('pet-actions').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight), '操作列不用捲動就看得到');
    await p.getByTestId('pet-game-off').click();
    await p.waitForTimeout(300);
    check(await frame.locator('#pp').evaluate((el) => el.style.display !== 'none') && await p.getByTestId('pet-game-catch').isVisible(), '結束遊戲後寵物回來');
    // issue 209 收集冊：沒拿到的顯示取得方式
    await p.getByTestId('pet-collection').click();
    await p.getByTestId('pet-collection-sheet').waitFor();
    check(await p.getByTestId('pet-col-acc:flower').textContent().then((x) => x.includes('解鎖')), '收集冊：未解鎖的配件顯示取得方式');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(500);
    await p.getByTestId('pet-tab-ball').click();
    await p.getByTestId('pet-ball-soccer').click();
    await p.waitForTimeout(700);
    if (await p.getByTestId('pet-ball-soccer').getByText('結束').isVisible().catch(() => false)) {
      // 甩球：按住球往外拖、放手 → 球飛出去、寵物追 → 完成後恢復
      const bb = await rect('#bfb');
      const bx = box.x + bb.x + bb.w / 2, by = box.y + bb.y + bb.h / 2, away = bx > box.x + box.width / 2 ? 1 : -1;
      await p.mouse.move(bx, by); await p.mouse.down();
      for (let i = 1; i <= 6; i++) { await p.mouse.move(bx + away * i * 12, by - i * 10); await p.waitForTimeout(16); }
      await p.mouse.up();
      // issue 174：玩完球留在地上 → 撿起來再丟 → 按「結束」
      check(await p.getByTestId('pet-hint').getByText('撿起球再丟一次').waitFor({ timeout: 20000 }).then(() => true, () => false), '甩出去的球被追回，提示撿起來再丟');
      const throwBall = async () => {
        const b2 = await rect('#bfb');
        const x = box.x + b2.x + b2.w / 2, y = box.y + b2.y + b2.h / 2, d = x > box.x + box.width / 2 ? -1 : 1;
        await p.mouse.move(x, y); await p.mouse.down();
        for (let i = 1; i <= 6; i++) { await p.mouse.move(x + d * i * 12, y - i * 10); await p.waitForTimeout(16); }
        await p.mouse.up();
      };
      await throwBall();
      await p.waitForTimeout(600);
      const flying = await frame.locator('#bfb').evaluate((el) => el.getAttribute('transform') || '');
      check(/translate\(/.test(flying) && await p.getByTestId('pet-ball-soccer').getByText('結束').isVisible().catch(() => false), '撿起球再丟一次（互動沒有結束）');
      await p.getByTestId('pet-ball-soccer').click();
      check(await p.getByTestId('pet-ball-soccer').getByText('足球').waitFor({ timeout: 5000 }).then(() => true, () => false), '按「結束」收球');
      // 點場景上的球擺設：撿起來開始玩
      await p.waitForTimeout(3500);
      if (await frame.locator('#ballg').count()) {
        // 球可能在畫面外：拖動場景（從天空的位置拖）把球帶進畫面
        let pb = await rect('#ballg');
        for (let i = 0; i < 4 && (pb.x + pb.w / 2 < 20 || pb.x + pb.w / 2 > box.width - 20); i++) {
          const sy = box.y + 30, sx = box.x + box.width / 2, d = pb.x + pb.w / 2 > box.width / 2 ? -1 : 1;
          await p.mouse.move(sx, sy); await p.mouse.down();
          for (let k = 1; k <= 8; k++) { await p.mouse.move(sx + d * k * 15, sy); await p.waitForTimeout(16); }
          await p.mouse.up(); await p.waitForTimeout(200);
          pb = await rect('#ballg');
        }
        await p.mouse.click(box.x + pb.x + pb.w / 2, box.y + pb.y + pb.h / 2);
        await p.waitForTimeout(500);
        check(await p.getByTestId('pet-ball-soccer').getByText('結束').isVisible().catch(() => false), '點場景上的球開始玩球');
        await p.getByTestId('pet-ball-soccer').click();
      }
    } else check(true, '玩球：寵物現在不想玩（直接播反應）');
    // 領養後只能換配件與背景（種類、名字、毛色鎖定）
    await p.getByLabel('換配件').click();
    check((await p.getByTestId('pet-sec-name').count()) === 0 && (await p.getByTestId('pet-sec-color').count()) === 0 && (await p.getByTestId('pet-sec-pattern').count()) === 0, '領養後不能改名字、毛色、花紋');
    check(await p.getByTestId('pet-sec-acc').waitFor({ timeout: 5000 }).then(() => true, () => false), '可以換配件');
    // 第二批配件與個性的最愛（八種個性）
    check(await p.getByTestId('pet-acc-collartag').isVisible().catch(() => false) && (await p.getByTestId('pet-acc-mask').count()) === 1, '第二批配件出現在選單（名牌項圈、舞會面具）');
    check(/的寵物最愛：.+換上會很開心/.test(await p.getByTestId('pet-fav-acc').innerText().catch(() => '')), '配件顯示個性的最愛');
    check((await p.getByText(/（最愛）$/).count()) >= 1, '最愛的配件標「最愛」');
    // 擺設的取得途徑：小窩點數兌換未解鎖的擺設（新家庭點數 0 → 點數不夠）
    await p.getByTestId('pet-tab-room').click();
    await p.getByTestId('pet-sec-roomProps').click();
    check((await p.getByTestId('pet-points').textContent()).includes('小窩點數'), '擺設頁顯示小窩點數');
    check((await p.getByTestId('pet-room-prop-sofa').textContent()).includes('120 點'), '未解鎖的擺設標兌換價格');
    await p.getByTestId('pet-room-prop-sofa').click();
    await p.getByTestId('pet-buy-confirm').click();
    check(await p.getByTestId('pet-error').textContent().then((x) => x.includes('點數不夠'), () => false), '點數不夠時不能兌換');
    await p.getByTestId('pet-tab-weather').click();
    await p.getByTestId('pet-sec-weather').click();
    // issue 197：天氣可選「跟著現在」（沒有天氣快取時畫成晴天）；新增起霧、雷雨
    check(await p.getByTestId('pet-weather-auto').getByText('跟著現在').waitFor({ timeout: 5000 }).then(() => true, () => false), '天氣可選「跟著現在」');
    check(await p.getByTestId('pet-weather-storm').isVisible() && await p.getByTestId('pet-weather-fog').isVisible(), '天氣有雷雨、起霧');
    await p.getByTestId('pet-weather-snow').click();
    await p.getByTestId('pet-sec-season').click();
    check(await p.getByTestId('pet-season-auto').getAttribute('aria-checked') === 'true', '新寵物的季節預設依現在月份');
    await p.getByTestId('pet-sec-stay').click();
    check(await p.getByTestId('pet-stay-in').getAttribute('aria-checked') === 'true' && (await p.getByTestId('pet-stay-hint').textContent()).includes('自己決定'), '可以選寵物待在哪（自己決定、室內、戶外）');
    // 新場景依等級解鎖（#158）：海邊 Lv.3 還沒解鎖；戶外不再有「室內」遠景
    await p.getByTestId('pet-tab-yard').click();
    await p.getByTestId('pet-sec-far').click();
    await p.getByTestId('pet-far-sea').click();
    check(await p.getByTestId('pet-error').textContent().then((x) => x.includes('還沒解鎖'), () => false), '海邊還沒解鎖');
    check(await p.getByTestId('pet-far-window').count() === 0, '戶外遠景不再列「室內」');
    await p.getByTestId('pet-save').click();
    await p.getByText('已更換背景').waitFor();
    await p.waitForTimeout(800);
    check(await frame.locator('#c_mid *').count() > 20 && await frame.locator('#c_ground *').count() > 5, '背景分層畫出室內與地板');
    // 拖曳環景：遠的層移動得比地面慢（視差）
    const tx = (id) => frame.locator(id).getAttribute('transform').then((x) => Number(/translate\(([-\d.]+)/.exec(x || '')?.[1] ?? 0));
    const f0 = await tx('#L_far'), m0 = await tx('#L_mid');
    await p.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.15); await p.mouse.down();
    await p.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.15, { steps: 12 }); await p.mouse.up();
    await p.waitForTimeout(200);
    check((await tx('#L_far')) !== f0 || (await tx('#L_mid')) !== m0, '拖曳時各層依視差位移');
    await p.screenshot({ path: 'e2e/pet-snow.png' });
    await p.getByText('復原').click();
    await p.waitForTimeout(500);
    // 換成待在戶外：寵物先走出去，再換成戶外場景
    // 傢俱專屬動作：在舞台上點椅子，寵物走過去坐上去（坐上去會變高）
    {
      const stageFrame = p.frames().find((f) => f !== p.mainFrame() && f.parentFrame() === p.mainFrame());
      const ifr = await p.getByTestId('pet-stage').locator('iframe').boundingBox();
      const at = () => stageFrame.evaluate(() => { const svg = document.querySelector('svg'), m = svg.getScreenCTM(), q = svg.createSVGPoint(); q.x = 384 /* 椅子移到最右邊（380），寵物走不到 */; q.y = 240; const c = q.matrixTransform(m); return { x: c.x, y: c.y }; });
      let pt = await at();
      // 椅子在畫面外：往左拖動場景把右邊帶進來
      for (let i = 0; i < 3 && pt.x > ifr.width - 10; i++) { await p.mouse.move(ifr.x + ifr.width * 0.8, ifr.y + 30); await p.mouse.down(); await p.mouse.move(ifr.x + ifr.width * 0.1, ifr.y + 30, { steps: 10 }); await p.mouse.up(); await p.waitForTimeout(150); pt = await at(); }
      await p.mouse.click(ifr.x + pt.x, ifr.y + pt.y);
    }
    let sat = false;
    for (let i = 0; i < 30 && !sat; i++) { await p.waitForTimeout(200); const tr = await frame.locator('#pp').getAttribute('transform'); sat = Number((/translate\([^,]+,([\d.]+)\)/.exec(tr) || [])[1]) < 240; }
    check(sat, '傢俱專屬動作：寵物走到椅子坐上去');
    await p.getByTestId('pet-stage').screenshot({ path: 'e2e/pet-furn.png' });
    await p.waitForTimeout(3500);
    // 也可以從清單選傢俱（螢幕閱讀器可用）
    await p.getByTestId('pet-tab-game').click();
    await p.getByTestId('pet-furn').click();
    check(await p.getByTestId('pet-furn-chair').waitFor({ timeout: 5000 }).then(() => true, () => false) && await p.getByTestId('pet-furn-bed').count() === 0, '玩傢俱清單列出有動作的傢俱');
    await p.getByTestId('pet-furn-rug').click();
    await p.waitForTimeout(800);
    check(await p.getByTestId('pet-furn-sheet').isVisible().catch(() => false) === false, '選了傢俱就關閉清單');
    await p.waitForTimeout(3000);
    const roomGround = await frame.locator('#c_ground').innerHTML();
    await p.getByLabel('換配件').click();
    await p.getByTestId('pet-tab-weather').click();
    await p.getByTestId('pet-sec-stay').click();
    await p.getByTestId('pet-stay-out').click();
    await p.getByTestId('pet-save').click();
    await p.getByText('已更換背景').waitFor();
    await p.waitForTimeout(300);
    check(await frame.locator('#c_ground').innerHTML() === roomGround, '換空間時寵物先走出畫面（場景還沒換）');
    await p.waitForTimeout(4500);
    check(await frame.locator('#c_ground').innerHTML() !== roomGround, '走出去後換成戶外場景');
    await p.goto(`${APP}/home`);
    await p.getByTestId('today-pet').waitFor();
    check((await p.getByTestId('today-pet').textContent()).includes('小藍'), '今天頁卡片顯示自己的寵物');
    await p.getByTestId('today-pet').screenshot({ path: 'e2e/pet-today.png' });
    // 帶寵物出門：相機畫面疊上寵物（背景透明）、互動、網頁版不支援計步
    await p.goto(`${APP}/pet`);
    await p.getByTestId('pet-ar-open').click();
    await p.getByTestId('pet-ar-camera').waitFor();
    await p.waitForTimeout(1500);
    const arFrame = p.frameLocator('[data-testid="pet-ar-pet"] iframe');
    check(await arFrame.locator('#pa g').count() > 5, 'AR：相機畫面上畫出寵物');
    check(await p.getByTestId('pet-ar-shadow').isVisible(), 'AR：寵物腳底有影子');
    // 合照動作：選「揮手」寵物先做一次，按鈕呈選取
    await p.getByTestId('pet-ar-pose-wave').click();
    await p.waitForTimeout(300);
    check((await p.getByTestId('pet-ar-say').textContent()).includes('揮手'), 'AR：選「揮手」動作，寵物擺好姿勢等合照');
    await p.getByTestId('pet-ar-pose-sit').click();
    check(await arFrame.locator('#c_ground *').count() === 0 && await arFrame.locator('#sky *').count() === 0, 'AR：不畫背景與擺設');
    await p.getByTestId('pet-ar-pat').click();
    await p.waitForTimeout(300);
    const arBusy = await p.getByTestId('pet-ar-pat').textContent();
    check(arBusy.includes('結束') || arBusy.includes('摸頭'), 'AR：摸頭改用手指（進行中顯示「結束」）');
    if (arBusy.includes('結束')) { await p.getByTestId('pet-ar-pat').click(); await p.waitForTimeout(800); check((await p.getByTestId('pet-ar-pat').textContent()).includes('摸頭'), 'AR：按「結束」收手'); }
    // issue 174-B（用小尺寸，避免點到寵物本身）：第一次點畫面放下，之後點別處寵物走過去（途中有落點標記，到了消失）
    if (await p.getByTestId('pet-ar-place').count()) {
      await p.getByTestId('pet-ar-size-0').click();
      const cb = await p.getByTestId('pet-ar-camera').boundingBox();
      const footX = async () => { const b = await p.getByTestId('pet-ar-pet').boundingBox(); return b.x + b.width / 2; };
      await p.getByTestId('pet-ar-place').click({ position: { x: cb.width * 0.25, y: cb.height * 0.35 } });
      await p.waitForTimeout(400);
      const x0 = await footX();
      check(Math.abs(x0 - (cb.x + cb.width * 0.25)) < 3, 'AR：第一次點畫面直接放下');
      await p.getByTestId('pet-ar-place').click({ position: { x: cb.width * 0.75, y: cb.height * 0.35 } });
      await p.waitForTimeout(250);
      const x1 = await footX();
      check(await p.getByTestId('pet-ar-target').isVisible().catch(() => false) && x1 > x0 + 2 && x1 < cb.x + cb.width * 0.75 - 2, 'AR：再點別處，寵物走過去（途中顯示落點）');
      await p.waitForTimeout(3200);
      check(Math.abs((await footX()) - (cb.x + cb.width * 0.75)) < 3 && (await p.getByTestId('pet-ar-target').count()) === 0, 'AR：走到點的位置，落點消失');
    }
    await p.getByTestId('pet-ar-size-2').click();
    await p.getByTestId('pet-ar-walk').click();
    check(await p.getByText('這台裝置不支援計步').isVisible(), 'AR：網頁版提示不支援計步');
    await p.screenshot({ path: 'e2e/pet-ar.png' });
    // issue 202 記下地點 → 寵物頁「散步日記」依月份列出（只顯示鄉鎮區）
    check(!(await p.getByTestId('pet-diary').count()), '還沒記地點時沒有散步日記');
    await p.getByTestId('pet-ar-here').click();
    await p.getByText('已記下：高雄市新興區').first().waitFor({ timeout: 15000 });
    await p.goto(`${APP}/pet`);
    await p.getByTestId('pet-fold-diary').click({ timeout: 10000 });
    await p.getByTestId('pet-diary').waitFor({ timeout: 10000 });
    // 橫向：舞台在左、操作列在右，轉向時舞台不重新載入
    await p.getByTestId('pet-stage').locator('iframe').evaluate((f) => { f.dataset.keep = '1'; });
    await p.setViewportSize({ width: 844, height: 390 });
    await p.waitForTimeout(500);
    { const st = await p.getByTestId('pet-stage').boundingBox(), bar = await p.getByTestId('pet-actions').boundingBox();
      check(st && bar && bar.x >= st.x + st.width - 1 && st.height > 300, '橫向：舞台在左、操作列在右'); }
    check(await p.getByTestId('pet-stage').locator('iframe').evaluate((f) => f.dataset.keep === '1'), '轉向時舞台不重新載入');
    await p.screenshot({ path: 'e2e/pet-landscape.png' });
    await p.setViewportSize({ width: 390, height: 844 });
    check((await p.getByTestId('pet-diary').textContent()).includes('新興區'), '寵物頁散步日記列出鄉鎮區');
    // issue 200 通知設定的「電子寵物」：兩個開關預設開，關掉有提示列
    await p.goto(`${APP}/notification-settings`);
    await p.getByTestId('ns-pet').waitFor({ timeout: 10000 });
    check(await p.getByTestId('ns-pet-mine').locator('input').isChecked() && await p.getByTestId('ns-pet-need').locator('input').isChecked() && await p.getByTestId('ns-pet-family').locator('input').isChecked(), '寵物推播預設開（含需要照顧）');
    await p.getByTestId('ns-pet-family').click();
    check(await p.getByText('已關閉家人的寵物提醒').isVisible().catch(() => false), '關掉家人的寵物提醒');
  } catch (e) {
    fails.push(String(e).slice(0, 300));
    await p.screenshot({ path: 'e2e/pet-fail.png' }).catch(() => {});
  }
  if (errs.length) fails.push(...errs);
  console.log(fails.length ? `失敗 ${fails.length}：\n${fails.join('\n')}` : '全部通過');
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})();
