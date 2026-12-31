/* 電子寵物舞台（issue 147）：在 WebView／iframe 裡跑的動畫引擎。
 * 作圖函式來自 packages/shared/src/petArt.ts（由 scripts/gen-pet-stage.js 轉成 JS 一起嵌入）；
 * 顏色 C 與初始資料 INIT 由 App 在執行時注入（app/src/features/pet/PetStage.tsx）。
 * 互動與動作只在這台裝置播放：不影響狀態、不同步。
 */
/* global C, INIT, PET_BALL_R, PET_BALL_PHY, PET_GROUND_PHY, petBallStep, petThrowVelocity, petBallPickUp, petBallIdleEnd, petBallFirstCatch, petSvg, petSideSvg, petTurnSvg, PET_TURN_FRAMES, PET_TURN_SEC, petSceneSvg, petPropsSvg, petBallSvg, petFoodSvg, petHandSvg, petFxSvg, petSceneLayers, petParallax, PET_LAYERS, petEmoteSvg, petFaceOf, petFaceGrade, PET_EYE_MODES, PET_STAGE_K, petEvolveShape, petFurnScale, petFurnFrontSvg, PET_HOME_ZOOM, PET_FAR_DY, PET_FURN_FRONT, petLiveWant, petLiveKeep, petLiveCast, petLiveStore, petLiveAdd, codeArt */
(function () {
  const $ = (id) => document.getElementById(id);
  const r = (n) => Math.round(n * 10) / 10;
  /* 只取物件自己的鍵：動作名、品種名來自外部指令，不可取到 constructor 等原型方法（CodeQL js/unvalidated-dynamic-method-call） */
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  const RM = INIT.reduced || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (RM) document.documentElement.classList.add('rm'); /* 背景的 CSS 動畫（星星、窗燈、招牌、浪花、燈塔）一起停 */
  const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);
  const post = (m) => { const s = JSON.stringify(m); if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s); else if (window.parent !== window) window.parent.postMessage({ petStage: s }, '*'); };
  const seed = (n) => { let s = n; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

  let P = INIT.parts, B = INIT.scene, S = { ...INIT.look, stage: INIT.stage };
  /* issue 197 天氣動作：WMOT＝各情境的動作、WMOODS＝現在適用的情境（App 依背景天氣與冷熱算好） */
  let WMOT = INIT.weatherMotions || {}, WMOODS = INIT.weatherMoods || [];
  /* issue 198 紀念日：開心或普通時頭上的小圖示改蛋糕 */
  let ANNIV = !!INIT.anniv;
  /* issue 206 作息：quiet＝家人的勿擾時段（跟晚上一樣睡覺，點牠才醒）、noon＝中午多打瞌睡 */
  let ROUT = INIT.routine || 'day';
  /* issue 207 節日擺設 */
  let FEST = INIT.festival || null;
  /* issue 201 個性的待機動作（黏人、獨立、貪吃、好動、愛睡） */
  const PIDLE = INIT.personaIdle || [];
  /* 八種個性：動作細節（[動作, 名稱, 秒數, 台詞]）與喜愛的項目（配件、擺設與各自的台詞） */
  const PMOT = INIT.personaMotions || [];
  const PFAV = INIT.personaFav || { acc: {}, props: {} };
  /* 傢俱的專屬動作（PET_FURN_USES）：走過去、坐上去或使用，說一句動作細節 */
  const FUSE = INIT.furnUses || {};
  /* 每種動物用傢俱的差異（上下傢俱的方式、對水的態度、彈跳幅度、專屬台詞） */
  const FHS = INIT.furnHabits || {}, FH0 = { mount: 'bound', water: 'dip', bounce: 1, lines: {} };
  const FHab = () => FHS[P.habit] || FH0;
  /* 上下傢俱：ent／ext 秒數、跳的高度 h、蓄力比例 crouch；hops 連跳幾下、climb 爬上去、fly 飛、heavy 落地重 */
  const MOUNT = { leap: { ent: 0.8, ext: 0.6, h: 16, crouch: 0.32 }, bound: { ent: 0.6, ext: 0.5, h: 10, crouch: 0.16 }, hop: { ent: 0.9, ext: 0.75, h: 8, crouch: 0.1, hops: 2 }, scramble: { ent: 1.05, ext: 0.8, h: 3, crouch: 0, climb: 1 }, fly: { ent: 0.85, ext: 0.75, h: 22, crouch: 0.08, fly: 1 }, climb: { ent: 0.85, ext: 0.6, h: 5, crouch: 0.08, climb: 1 }, waddle: { ent: 1.15, ext: 0.9, h: 2, crouch: 0, climb: 1 }, lumber: { ent: 0.95, ext: 0.75, h: 5, crouch: 0.16, heavy: 1 },
    /* 帳篷、狗屋：低頭鑽進去；討厭水的：小心翼翼踩進水裡 */
    crawl: { ent: 0.95, ext: 0.75, h: 1, crouch: 0, walk: 1, low: 0.22 }, tiptoe: { ent: 1.1, ext: 0.55, h: 3, crouch: 0, walk: 1, low: 0 } };
  const CRAWL = { tent: 1, doghouse: 1 };
  /* 樂器與畫架：站的那一側、往前靠多少（站起來前腳才碰得到）；dabs＝畫布上依序點上的顏料 */
  const INSTR = { easel: { side: -1, lean: 10 }, wardrobe: { side: -1, lean: 0 }, scratcher: { lean: 14 }, balloons: { lean: 0 } };
  const DABS = [[-12, -46, 'bgSign1'], [-6, -34, 'bgSign3'], [-14, -32, 'props3'], [-2, -44, 'bgSign2'], [-9, -52, 'pet15'], [-4, -28, 'bgSign5']];
  /* 傢俱的小把戲（站起來探頭、伸前腳、跳上去走來走去弄掉東西）：走過去前先挑好（跳上去的要站到旁邊準備起跳） */
  const TRICKS = INIT.furnTricks || {};
  let nextTrick = null;
  const pickTrick = (k, want) => {
    const L = (TRICKS[k] || []).filter((tr) => !tr.who || tr.who.includes(FHab().mount));
    if (RM || !L.length || want === 'none') return null;
    if (want) return L.find((tr) => tr.kind === want) || null;
    const al = L.find((tr) => tr.always); if (al) return al;
    return Math.random() < 0.6 ? L[Math.floor(Math.random() * L.length)] : null;
  };
  const topTrick = (k) => !!(nextTrick && nextTrick.k === k && nextTrick.tr && nextTrick.tr.kind === 'top');
  /* 要跳上去或跳進去的傢俱（坐在上面、在裡面、彈跳床、戲水池）；滑梯、隧道有自己的過場 */
  const mountable = (k) => { const fu = FUSE[k]; return !!fu && fu.fx !== 'slide' && fu.fx !== 'tunnel' && (fu.dy !== 0 || !!PET_FURN_FRONT[k] || k === 'trampoline' || topTrick(k)); };
  let MOT = INIT.motions, FMOT = INIT.faceMotions || {}, HAB = INIT.habits, FAV = INIT.favorite, BALLS = INIT.balls;
  let muted = !INIT.sound, skin = INIT.skin || 0, ballK = 'tennis', food = FAV, manualSleep = false, META = { k: 1, fy: -50, top: -88, hw: 50 }, ballX = 262, pendingStage = null;
  /* 帶寵物出門（AR）：只畫寵物，背景透明疊在相機畫面上；不會自己睡著 */
  const AR = !!INIT.ar;
  const SVG = document.querySelector('svg');
  let camX = null;
  /* 360 度環景：手指左右拖曳可環顧（場景每 800 一圈）；放手 6 秒後鏡頭慢慢回到寵物身上 */
  const LOOP = 800;
  let manualUntil = 0, drag = null, dragged = false;
  const wrapD = (d) => d - LOOP * Math.round(d / LOOP);
  /* 手指：互動中交給互動（摸頭、搔癢、餵食、洗澡、玩球、擊掌）；按在寵物身上開始摸頭或搔癢；其他情況左右拖曳環顧 */
  const clientToStage = (x, y) => { const m = SVG.getScreenCTM(); if (!m) return { x: 0, y: 0 }; const pt = SVG.createSVGPoint(); pt.x = x; pt.y = y; const q = pt.matrixTransform(m.inverse()); return { x: q.x, y: q.y }; };
  const toStage = (e) => { const m = SVG.getScreenCTM(); if (!m) return { x: 0, y: 0 }; const pt = SVG.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const q = pt.matrixTransform(m.inverse()); return { x: q.x, y: q.y }; };
  let fin = null;
  /* 震動回饋：交給 App（expo-haptics）；減少動態時不震 */
  const buzz = (kind) => { if (!RM) post({ type: 'haptic', kind }); };
  SVG.addEventListener('pointerdown', (e) => {
    /* issue 284 散步中：寵物出門了，不能摸 */
    if (fin || strollOn) return;
    const q = toStage(e), now = performance.now() / 1000;
    const f = { id: e.pointerId, x: q.x, y: q.y, t0: now, moved: 0, trail: [{ x: q.x, y: q.y, t: now }] };
    if (GAME && gameDown(q)) { if (GAME && GAME.kind === 'catch') { drag = { game: true, id: e.pointerId }; e.preventDefault(); } return; }
    /* 躲貓貓沒點到箱子：照樣可以左右拖曳環顧（寵物躲著，不開始摸頭） */
    if (GAME) { if (!AR) { drag = { x: e.clientX, id: e.pointerId }; dragged = false; } return; }
    if (gestureDown(f, e)) { fin = f; post({ type: 'grab', on: true }); try { SVG.setPointerCapture(e.pointerId); } catch (er) { /* 不支援就算了 */ } return; }
    if (!AR) { drag = { x: e.clientX, id: e.pointerId, cx: e.clientX, cy: e.clientY }; dragged = false; }
  });
  SVG.addEventListener('pointermove', (e) => {
    if (fin && fin.id === e.pointerId) {
      const q = toStage(e), now = performance.now() / 1000;
      fin.moved += Math.hypot(q.x - fin.x, q.y - fin.y); fin.x = q.x; fin.y = q.y;
      fin.trail.push({ x: q.x, y: q.y, t: now }); while (fin.trail.length > 2 && now - fin.trail[0].t > 0.12) fin.trail.shift();
      return;
    }
    if (GAME && drag && drag.game && drag.id === e.pointerId) { gameDown(toStage(e)); return; }
    if (AR || !drag || drag.id !== e.pointerId || camX == null) return;
    const dx = e.clientX - drag.x;
    if (!dragged && Math.abs(dx) < 6) return;
    dragged = true; drag.x = e.clientX;
    const W = SVG.clientWidth || innerWidth || 400, Hh = SVG.clientHeight || innerHeight || 300;
    camX -= dx * Math.min(400, 300 * W / Hh) / W; manualUntil = Math.max(manualUntil, performance.now() + 6000);
  });
  const end = (e) => {
    if (fin && fin.id === e.pointerId) { gestureUp(fin); fin = null; post({ type: 'grab', on: false }); return; }
    /* 輕點傢俱（沒有拖曳）：寵物走過去使用 */
    if (e.type === 'pointerup' && drag && drag.id === e.pointerId && drag.cx != null && !dragged && !GAME) tapFurn(drag.cx, drag.cy);
    drag = null;
  };
  /** 點到哪個有專屬動作的傢俱（舞台座標；橫向 ±46 內取最近的，高度 130～290） */
  function furnAt(cx, cy) {
    const q = clientToStage(cx, cy);
    if (q.y < 130 || q.y > 290) return null;
    let best = null, bd = 47;
    for (const k of Object.keys(FUSE)) { if (!hasProp(k)) continue; const d = Math.abs(wrapD(q.x - petPropX(B, k))); if (d < bd) { bd = d; best = k; } }
    return best ? { k: best, q } : null;
  }
  function tapFurn(cx, cy) {
    if (AR || busy() || GO || FR) return;
    const hit = furnAt(cx, cy);
    if (!hit) return;
    spawn('sparkle', hit.q.x, hit.q.y); buzz('light');
    if (act && (act.furn === hit.k || act.fu === FUSE[hit.k])) return;
    wake(); act = null; goFurn(hit.k);
    post({ type: 'furn', k: hit.k });
  }
  /* 碰到寵物或互動進行中：不讓頁面跟著上下捲動（其他位置照常捲動）；App 收到 grab 也會暫停外層捲動 */
  /* 寵物的範圍（舞台座標）：坐姿用 META、側面用 SMETA；回傳 null＝沒碰到，否則 0（頭頂）～1（腳底） */
  const petHit = (cx, cy) => {
    if (LV.on && LV.at) { const q = clientToStage(cx, cy), a = LV.at, top = 255 + a.top; return Math.abs(q.x - walkX - a.x) > a.hw + 8 || q.y < top - 10 || q.y > 265 ? null : Math.max(0, (q.y - top) / (255 - top)); }
    const q = clientToStage(cx, cy), K = META.k * PS, hw = viewSide ? SMETA.hw * SK : META.hw * K, top = 255 + (viewSide ? SMETA.top * SK : META.top * K);
    if (Math.abs(q.x - walkX) > hw + 10 || q.y < top - 10 || q.y > 265) return null;
    return (q.y - top) / (255 - top);
  };
  const onPet = (cx, cy) => petHit(cx, cy) != null;
  SVG.addEventListener('touchstart', (e) => { const tc = e.touches[0]; if (tc && (GAME || (act && act.g) || onPet(tc.clientX, tc.clientY))) e.preventDefault(); }, { passive: false });
  SVG.addEventListener('pointerup', end); SVG.addEventListener('pointercancel', end); SVG.addEventListener('pointerleave', (e) => { if (!fin) drag = null; });
  function gestureDown(f, e) {
    if (act && act.g) {
      const g = act.g, n = act.n;
      /* issue 174：球在地上（或貓、抱球的動物正在玩）按到球就撿起來再丟 */
      if (n === 'ball' && g.ph !== 'hold') {
        if (!petBallPickUp(g, f.x, f.y, P.habit)) return false;
        act.face = g.bx > walkX ? 1 : -1; SND.chirp(); buzz('light');
      }
      if ((n === 'feed' && g.b >= 3) || (n === 'bath' && g.ph !== 'scrub')) return false;
      g.touch = true; g.ever = true; g.px = g.py = null;
      if (n === 'five') { const hit = g.ready && Math.hypot(f.x - g.tgx, f.y - g.tgy) < 42; g.tap = { x: f.x, y: f.y, t: f.t0, hit }; if (hit) { g.ph = 'hit'; g.t1 = f.t0; g.hits++; SND.clap(); buzz('heavy'); for (let i = 0; i < 6; i++) spawn('star', g.tgx, g.tgy); if (g.hits === 1) post({ type: 'interacted', kind: 'five' }); } }
      return true;
    }
    if (busy()) return false;
    /* issue 174：點場景上的球擺設＝撿起來開始玩球 */
    if (!AR && hasProp('ball') && Math.hypot(wrapD(f.x - ballX), f.y - 250) <= BALL_R + 28) {
      if (!interact('ball', true) || !act.g) return false;
      const g = act.g; g.ph = 'hold'; g.cx = Math.max(150, Math.min(250, walkX)); g.bx = f.x - wrapD(f.x - ballX); g.by = 250; g.ang = 0; g.w = 0; g.sq = 0; g.touch = true; g.ever = true;
      act.face = ballX > walkX ? 1 : -1; SND.chirp(); buzz('light');
      return true;
    }
    /* 按在寵物身上：上半身摸頭、下半身搔癢 */
    const at = petHit(e.clientX, e.clientY);
    if (at == null) return false;
    const k = at < 0.55 ? 'pat' : 'tickle';
    if (!interact(k, true)) return false;
    act.g.touch = true; act.g.ever = true;
    return true;
  }
  function gestureUp(f) {
    if (!act || !act.g) return;
    const g = act.g; g.touch = false; g.tu = performance.now() / 1000;
    /* 輕點一下頭：冒一顆愛心 */
    if (act.n === 'pat' && f.moved < 8 && !g.n) { const G = SG(); spawn('heart', walkX + faceOf(act) * G.hx, 205); SND.pat(); }
    if (act.n === 'ball' && g.ph === 'hold') {
      /* 放手時的速度＝丟出去的力道與方向；帶一點順向旋轉 */
      const { vx, vy } = petThrowVelocity(f.trail, g.bx >= walkX ? 1 : -1);
      g.vx = vx; g.vy = vy; g.w = (vx / BALL_R) * 0.2; g.ph = 'fly'; g.t1 = performance.now() / 1000; SND.hop(); buzz('light');
    }
  }

  /* 動作教學：互動開始後一陣子沒碰，就用半透明的手指示範怎麼做；手指一碰就消失。摸頭、搔癢可由 App 要求示範（tutorial） */
  let tutEl = null, tutDemo = null, lastBusy = null;
  const lerp = (a, b, q) => a + (b - a) * q;
  function tutPos(kind, u, g) {
    const G = SG(), side = viewSide, dir = act ? faceOf(act) : 1, K = META.k * PS, TAU = Math.PI * 2;
    switch (kind) {
      case 'pat': {
        const live = LV.on, hx = live ? walkX + HX : side ? walkX + dir * G.hx : walkX, hy = live ? 255 + META.top * K + 4 : side ? 255 + G.hy - G.hr * 0.95 : 255 + META.fy * K - 22;
        return { x: hx + Math.sin(u * TAU * 2) * 22, y: hy, down: true };
      }
      case 'tickle': {
        const by = side ? 255 + (G.bt + G.bb) / 2 : 255 - 22;
        return { x: walkX + Math.sin(u * TAU * 6) * 16, y: by + Math.cos(u * TAU * 12) * 3, down: true };
      }
      case 'feed': {
        if (g.fx == null || g.mx == null) return null;
        const q = ease(Math.max(0, Math.min(1, (u - 0.15) / 0.5)));
        return { x: lerp(g.fx, g.mx, q), y: lerp(g.fy, g.my, q), down: u > 0.1 && u < 0.85 };
      }
      case 'bath': {
        return { x: walkX + Math.sin(u * TAU * 2) * G.hw * 0.65, y: 255 + (G.bt + G.bb) / 2 + Math.cos(u * TAU * 4) * 7, down: true };
      }
      case 'ball': {
        if (g.ph !== 'hold') return null;
        const away = g.bx >= walkX ? 1 : -1;
        if (u < 0.35) return { x: g.bx, y: g.by, down: u > 0.15 };
        if (u < 0.5) { const q = (u - 0.35) / 0.15; return { x: g.bx - away * 25 * q, y: g.by + 10 * q, down: true }; }
        const q = ease(Math.min(1, (u - 0.5) / 0.12));
        return { x: g.bx - away * 25 + away * 160 * q, y: g.by + 10 - 80 * q, down: u < 0.62 };
      }
      case 'five': {
        if (!g.ready) return null;
        return { x: g.tgx, y: g.tgy, down: u > 0.45 && u < 0.6, ring: u > 0.45 ? (u - 0.45) / 0.55 : 0 };
      }
    }
    return null;
  }
  function tutor(t) {
    if (!tutEl) { tutEl = document.createElementNS('http://www.w3.org/2000/svg', 'g'); tutEl.setAttribute('id', 'tut'); tutEl.style.pointerEvents = 'none'; SVG.appendChild(tutEl); }
    let kind = null, t0 = 0, per = 1.6, g = {};
    if (fin) tutDemo = null;
    if (act && act.g && !fin && !act.g.touch) {
      g = act.g; const n = act.n, idle = t - Math.max(act.t0, g.tu || 0);
      if (n === 'pat' || n === 'tickle') { if (!g.ever && idle > 0.8) { kind = n; t0 = act.t0 + 0.8; } }
      else if (n === 'five') { if (g.ph === 'up' && t - g.t1 > (g.hits ? 1.2 : 0.9)) { kind = n; t0 = g.t1; per = 1.2; } }
      else if (idle > (g.ever ? 3 : 0.8) && !(n === 'feed' && g.b >= 3) && !(n === 'bath' && g.ph !== 'scrub')) { kind = n; t0 = act.t0; per = n === 'ball' ? 1.8 : n === 'bath' ? 2.4 : 2.2; }
    } else if (tutDemo && !act) {
      if (t - tutDemo.t0 > 4.8) tutDemo = null; else { kind = tutDemo.kind; t0 = tutDemo.t0; per = 1.6; }
    }
    const pos = kind && !RM ? tutPos(kind, ((t - t0) % per) / per, g) : null;
    if (!pos) { tutEl.style.display = 'none'; return; }
    tutEl.style.display = '';
    const ring = pos.ring ? `<circle r="${r(10 + pos.ring * 22)}" fill="none" stroke="${C.art.white}" stroke-width="3" opacity="${r((1 - pos.ring) * 100) / 100}"/>` : '';
    tutEl.innerHTML = `${ring}<circle r="${pos.down ? 15 : 12}" fill="${C.art.black}" opacity="${pos.down ? 0.18 : 0.08}"/><circle r="${pos.down ? 10 : 11}" fill="${C.art.white}" stroke="${C.art.black}" stroke-opacity=".35" stroke-width="2" opacity="${pos.down ? 0.92 : 0.6}"/>`;
    tutEl.setAttribute('transform', `translate(${r(pos.x)},${r(pos.y)})`);
  }

  /* 球的物理在 physics.js（純函式、有單元測試）；舞台上地面往兩邊延伸，帶出門時限制在寵物的框內 */
  const BALL_R = PET_BALL_R, BALL_PHY = PET_BALL_PHY;
  const ballStep = (g, h, ph) => petBallStep(g, h, ph, AR ? PET_GROUND_PHY.wood : PET_GROUND_PHY[B.ground] || PET_GROUND_PHY.grass, AR ? 20 : -300, AR ? 380 : 700);
  /* 畫球：落地那一下壓扁（底部貼著地面）；飛出畫面上方時頂端顯示小箭頭 */
  let bfoEl = null;
  function drawBall(bx, by, ang, sq, Gr) {
    $('ballfx').style.display = '';
    const k = by >= Gr - 0.5 ? sq * 0.3 : 0;
    $('bfb').setAttribute('transform', `translate(${r(bx)},${r(by + BALL_R * k)}) scale(${r((1 + k) * 100) / 100},${r((1 - k) * 100) / 100}) rotate(${r((ang * 180) / Math.PI)})`);
    $('bfs').setAttribute('transform', `translate(${r(bx)},${Gr + 12})`); $('bfs').setAttribute('rx', r(12 * Math.max(0.3, 1 - (Gr - by) / 200)));
    $('bfs').setAttribute('opacity', r(Math.max(0.05, 0.15 * (1 - (Gr - by) / 300)) * 100) / 100);
    const bgr = $('ballg'); if (bgr) bgr.style.display = 'none';
    if (!bfoEl) { bfoEl = document.createElementNS('http://www.w3.org/2000/svg', 'path'); bfoEl.setAttribute('d', 'M0,-7L7,5H-7Z'); bfoEl.setAttribute('fill', C.art.white); bfoEl.setAttribute('stroke', C.art.black); bfoEl.setAttribute('stroke-opacity', '.4'); $('ballfx').appendChild(bfoEl); }
    bfoEl.style.display = by < -BALL_R ? '' : 'none';
    bfoEl.setAttribute('transform', `translate(${r(bx)},12)`);
  }
  /* 洗澡的泡沫：搓過的地方長出泡沫（跟著寵物） */
  let foamEl = null, foamOn = false;
  function drawFoam(cells, dir) {
    if (!foamEl) { foamEl = document.createElementNS('http://www.w3.org/2000/svg', 'g'); foamEl.setAttribute('id', 'foam'); $('held').parentNode.insertBefore(foamEl, $('held')); }
    foamOn = true;
    foamEl.innerHTML = cells.filter((c) => c.c > 0.05).map((c, i) => { const rr = 3 + 9 * c.c; return `<circle cx="${r(dir * c.x + ((i * 7) % 5) - 2)}" cy="${r(c.y)}" r="${r(rr)}" fill="${C.art.white}" opacity=".92"/><circle cx="${r(dir * c.x + rr * 0.6)}" cy="${r(c.y - rr * 0.5)}" r="${r(rr * 0.55)}" fill="${C.art.white}" opacity=".85"/>`; }).join('');
    foamEl.setAttribute('transform', `translate(${r(walkX)},255)`);
  }
  const hasProp = (k) => !AR && B.props.includes(k);
  /** 窩的位置（玩家可自己擺） */
  const BEDX = () => Math.max(40, Math.min(360, petPropX(B, 'bed')));
  const tod = () => { if (B.time !== 'auto') return B.time; const h = new Date(Date.now() + 8 * 3600000).getUTCHours(); /* 台北時間，與 App 的 petTimeOfDay 一致 */ return h >= 5 && h < 7 ? 'dawn' : h >= 7 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'dusk' : 'night'; };
  const gloomy = () => B.weather === 'rain' || B.weather === 'storm' || B.weather === 'snow' || B.weather === 'fog';
  const say = (t) => post({ type: 'say', text: t });

  /* 背景（issue 158）：天空固定在畫面上，其餘各層依視差係數位移，每層 800 一圈（三份接起來） */
  let SL = null, lastVx = 0;
  function drawBg() {
    if (AR) { for (const id of ['sky', 'night', 'fx', 'props', 'amb', 'ambB', ...PET_LAYERS.map((k) => 'c_' + k)]) $(id).innerHTML = ''; $('refl').style.display = 'none'; amb = []; SL = null; return; }
    lastTod = tod(); SL = petSceneLayers(B, lastTod, C);
    $('sky').innerHTML = SL.sky;
    for (const k of PET_LAYERS) $('c_' + k).innerHTML = SL.layers[k];
    $('night').innerHTML = SL.night; $('fx').innerHTML = SL.fx;
    $('refl').style.display = SL.refl ? '' : 'none';
    drawProps(); buildAmb(); placeLayers(lastVx, performance.now());
  }
  /* 換場景、換時段的轉場：把舊背景複製一份蓋在新背景上（寵物下面），0.8 秒淡出。
     <use> 換成它指向的內容（複製品還沒放進畫面，取到的是舊的原件），id 保留：同 id 時原件在前，參照仍取得到 */
  let bgX = null, bgXT = 0;
  function snapBg() {
    if (AR || RM || !SL) return;
    if (bgX) bgX.remove();
    const NS = 'http://www.w3.org/2000/svg', g = document.createElementNS(NS, 'g');
    for (let n = $('sky'); n && n.id !== 'pp'; n = n.nextElementSibling) if (n.style.display !== 'none') g.appendChild(n.cloneNode(true));
    for (let k = 0; k < 3; k++) {
      const uses = g.querySelectorAll('use'); if (!uses.length) break;
      uses.forEach((u) => { const src = document.getElementById((u.getAttribute('href') || '').slice(1)), w = document.createElementNS(NS, 'g'); w.setAttribute('transform', `translate(${u.getAttribute('x') || 0},${u.getAttribute('y') || 0})`); if (src) w.appendChild(src.cloneNode(true)); u.replaceWith(w); });
    }
    /* 複製品裡的 id（漸層、遮罩等）改名，url(#…) 跟著改，才不會取到新背景的同名漸層 */
    const ids = new Set(); g.querySelectorAll('[id]').forEach((e) => { ids.add(e.id); e.id += '_x'; });
    const fix = (v) => v.replace(/url\(#([^)]+)\)/g, (m0, id) => (ids.has(id) ? `url(#${id}_x)` : m0));
    g.querySelectorAll('*').forEach((e) => { for (const a of [...e.attributes]) if (a.value.includes('url(#')) e.setAttribute(a.name, fix(a.value)); });
    g.setAttribute('pointer-events', 'none');
    $('pp').parentNode.insertBefore(g, $('pp'));
    bgX = g; bgXT = performance.now();
  }
  function fadeBg(now) {
    if (!bgX) return;
    const u = (now - bgXT) / 800;
    if (u >= 1) { bgX.remove(); bgX = null; return; }
    bgX.setAttribute('opacity', r(1 - ease(u)));
  }
  let lastTod = tod();
  const mod8 = (a) => ((a % LOOP) + LOOP) % LOOP;
  /** vx＝目前 viewBox 左緣；係數 f 的層要位移 vx·(1−f)，取讓三份涵蓋畫面的那一份；雲另外慢慢飄 */
  function placeLayers(vx, now) {
    lastVx = vx;
    if (!SL) return;
    const off = {};
    for (const k of PET_LAYERS) { const f = petParallax(k, SL.indoor); off[k] = vx - mod8(f * vx + (k === 'clouds' && !RM ? now / 1000 * 3 : 0)); $('L_' + k).setAttribute('transform', `translate(${r(off[k])},0)`); }
    if (SL.refl) { $('R_mid').setAttribute('transform', `translate(${r(off.mid)},456) scale(1,-1)`); $('R_near').setAttribute('transform', `translate(${r(off.near)},456) scale(1,-1)`); }
    for (const id of ['fx', 'amb', 'ambB']) $(id).setAttribute('transform', `translate(${r(vx)},0)`);
  }
  function drawProps() { if (AR) return; $('props').innerHTML = petPropsSvg(B, S, tod(), ballX, ballK, C) + petFestivalSvg(FEST, C); }
  let amb = [];
  function buildAmb() {
    const front = $('amb'), back = $('ambB'); front.innerHTML = ''; back.innerHTML = ''; amb = []; const t = tod(), wt = B.weather, rr = seed(19);
    /* 室內：雨雪畫在牆後面，只從窗戶看得到；花瓣、蝴蝶、螢火蟲不出現 */
    const indoor = !!(SL && SL.indoor);
    let g = indoor ? back : front;
    const add = (html, upd) => { const el = document.createElementNS('http://www.w3.org/2000/svg', 'g'); el.innerHTML = html; g.appendChild(el); amb.push({ el, upd }); upd(el, 0); };
    const wet = wt === 'rain' || wt === 'storm', storm = wt === 'storm';
    if (wet) for (let i = 0; i < (storm ? 85 : 55); i++) { const x0 = rr() * 440, y0 = rr() * 300, v = (storm ? 340 : 260) + rr() * 80, k = storm ? 0.45 : 0.3; add(`<path d="M0,0l${storm ? -4.5 : -3},10" stroke="${C.art.stage3}" stroke-width="${storm ? 1.8 : 1.5}" stroke-linecap="round" opacity=".8"/>`, (el, tt) => { const y = (y0 + tt * v) % 300; el.setAttribute('transform', `translate(${r(x0 - y * k)},${r(y)})`); }); }
    /* 雷雨：偶爾閃電（減少動態效果時不閃，避免刺激） */
    if (storm && !RM) add(`<rect x="-20" y="-20" width="440" height="340" fill="${C.art.white}" opacity="0"/>`, (el, tt) => { const c = tt % 7.3, o = c < 0.08 ? 0.5 : c > 0.18 && c < 0.25 ? 0.3 : 0; el.firstChild.setAttribute('opacity', o); });
    if (wt === 'snow') for (let i = 0; i < 45; i++) { const x0 = rr() * 400, y0 = rr() * 300, v = 18 + rr() * 20, ph = rr() * 6, s = 1.5 + rr() * 2; add(`<circle r="${r(s)}" fill="${C.art.white}"/>`, (el, tt) => { const y = (y0 + tt * v) % 300; el.setAttribute('transform', `translate(${r(x0 + Math.sin(tt + ph) * 10)},${r(y)})`); }); }
    /* 雨滴打在地上的漣漪（近大遠小） */
    if (wet && !indoor) for (let i = 0; i < 14; i++) { const ph = rr(), sp = 1.4 + rr() * 0.6; let x = rr() * 400, y = 240 + rr() * 58, last = 0; add(`<ellipse fill="none" stroke="${C.art.stage3}" stroke-width=".8"/>`, (el, tt) => { const p = (tt * sp + ph) % 1; if (p < last) { x = Math.random() * 400; y = 240 + Math.random() * 58; } last = p; const s = (y - 228) / 60, e = el.firstChild; e.setAttribute('cx', r(x)); e.setAttribute('cy', r(y)); e.setAttribute('rx', r(2 + p * 9 * s)); e.setAttribute('ry', r(0.6 + p * 2.2 * s)); e.setAttribute('opacity', r(0.6 * (1 - p))); }); }
    if (indoor) return;
    g = front;
    /* 起霧：幾團淡淡的霧慢慢飄過 */
    if (wt === 'fog') for (let i = 0; i < 5; i++) { const x0 = rr() * 400, y0 = 150 + rr() * 110, v = 4 + rr() * 5, w = 120 + rr() * 90; add(`<ellipse rx="${r(w)}" ry="${r(w * 0.22)}" fill="${C.art.white}" opacity=".28"/>`, (el, tt) => { el.setAttribute('transform', `translate(${r(((x0 + tt * v) % 640) - 120)},${r(y0)})`); }); }
    if (!gloomy() && (B.season === 'spring' || B.season === 'autumn')) for (let i = 0; i < 9; i++) {
      const x0 = rr() * 400, y0 = rr() * 300, v = 14 + rr() * 14, ph = rr() * 6, col = B.season === 'spring' ? C.art.stage4 : [C.art.season17, C.art.stage5, C.art.season18][i % 3];
      add(B.season === 'spring' ? `<ellipse rx="3.5" ry="2.2" fill="${col}"/>` : `<path d="M0,-5C4,-2 4,3 0,5C-4,3 -4,-2 0,-5Z" fill="${col}"/>`, (el, tt) => { const y = (y0 + tt * v) % 300; el.setAttribute('transform', `translate(${r((x0 + Math.sin(tt * 0.8 + ph) * 20 + tt * 8) % 400)},${r(y)}) rotate(${r((tt * 60 + ph * 50) % 360)})`); });
    }
    if (t === 'day' && !gloomy() && (B.season === 'spring' || B.season === 'summer')) for (let i = 0; i < 2; i++) {
      const cx = 120 + i * 160, cy = 150 + i * 30, ph = i * 2, col = [C.art.props3, C.art.props4][i];
      add(`<g><ellipse cx="-4" cy="0" rx="5" ry="4" fill="${col}"/><ellipse cx="4" cy="0" rx="5" ry="4" fill="${col}"/></g><path d="M0,-3v6" stroke="${C.art.stage6}" stroke-width="1.5"/>`, (el, tt) => { el.setAttribute('transform', `translate(${r(cx + Math.sin(tt * 0.5 + ph) * 110)},${r(cy + Math.sin(tt * 1.3 + ph) * 25)})`); el.firstChild.setAttribute('transform', `scale(${r((0.3 + 0.7 * Math.abs(Math.sin(tt * 14 + ph))) * 100) / 100},1)`); });
    }
    if (t === 'night' && !gloomy()) for (let i = 0; i < 9; i++) { const x0 = rr() * 400, y0 = 150 + rr() * 110, ph = rr() * 6; add(`<circle r="5" fill="${C.art.stage7}" opacity=".25"/><circle r="1.8" fill="${C.art.stage8}"/>`, (el, tt) => { el.setAttribute('transform', `translate(${r(x0 + Math.sin(tt * 0.4 + ph) * 20)},${r(y0 + Math.cos(tt * 0.6 + ph) * 12)})`); el.setAttribute('opacity', r((0.3 + 0.7 * Math.abs(Math.sin(tt * 1.5 + ph))) * 100) / 100); }); }
  }

  let R = {}, RS = { eyes: {}, legs: [], knees: [] }, SMETA = { k: 1, lie: 0, lieHead: 0, top: -60, hw: 40 };
  /* 側面圖的縮放：讓站著的高度和正面坐著差不多（依實測的正側高度比），切換時不會忽大忽小 */
  const SIDE_K = { cat: 0.93, dog: 0.88, rabbit: 0.86, hamster: 0.81, bird: 0.95, raptor: 0.81, twbear: 0.89, leopardcat: 0.98, pangolin: 1.08, magpie: 1.08, macaque: 0.93, deer: 1.01 };
  /* 寵物在舞台上的基本大小（跟傢俱相稱）；帶出門（AR）維持原寸。PS＝正面圖的縮放 */
  const ZM = AR ? 1 : PET_HOME_ZOOM, PS = 1.35 * ZM;
  let SK = 1.08 * ZM;
  /* 用傢俱時的縮放（每個畫格重算） */
  let furnK = 1;
  /* 走進遠景的程度（0＝前景、1＝在傢俱那一排）：寵物往上移 PET_FAR_DY */
  let farK = 0;
  /* 現畫的寵物（live.js）：有繪圖核心就取代 SVG。BM／BS 是 SVG 的尺寸，HX 是頭離身體中心多遠（SVG 正面是 0） */
  const LV = petLiveCast($('plive'), { C, still: RM, store: petLiveStore(), first: ['sit', 'pat', 'walk', 'rest', 'sleep', 'run', 'five', 'feed', 'tickle', 'jump'] });
  let BM = META, BS = null, HX = 0, liveX = 0, liveV = 0, liveT = 0, liveUp = 0, liveWait = 0;
  /** 手、食物、球、泡泡照現畫的頭和身體放 */
  function liveMeta() {
    const a = LV.on && LV.at; if (!a) return; const K = BM.k * PS;
    HX = a.hx; META = { ...BM, top: a.top / K, fy: a.eye / K, hw: a.hr / K };
    SMETA = { ...BS, top: a.top / SK, hx: Math.abs(a.hx) / SK, fy: (a.top + a.eye) / 2 / SK, hr: a.hr / SK, hw: a.hw / SK, bt: (-a.high * 0.62) / SK, bb: (-a.high * 0.12) / SK, lie: 0, lieHead: 0 };
  }
  /** 舞台現在在做的事 → 播哪個動作、放在哪裡；L 是舞台算好的壓扁與旋轉 */
  function liveFrame(t, L, sleeping, F) {
    /* 第一次畫要等一下：先不要露出 SVG，太久才用 */
    const wait = LV.busy && t - (liveWait = liveWait || t) < 12;
    if (!LV.on) { $('plive').style.display = 'none'; if (wait) for (const k of ['pa', 'ps', 'pt']) $(k).style.display = 'none'; return; }
    for (const k of ['pa', 'ps', 'pt']) $(k).style.display = 'none'; $('plive').style.display = '';
    const dt = Math.min(0.1, Math.max(0.001, t - liveT)), v = Math.abs(walkX - liveX) / dt; liveT = t; liveX = walkX; liveV += ((v > 500 ? 0 : v) - liveV) * Math.min(1, dt * 10);
    const fly = FHab().mount === 'fly', p = act ? Math.min(1, (t - act.t0) / act.d) : 0;
    const want = petLiveWant({ act, p, t, sleeping, face: F, moving: liveV > 6, turn: LV.turn(t), game: GAME && GAME.kind, plan: act && act.fu ? LV.plan(act.fk) : null, flies: fly });
    const dir = act ? (act.face != null ? act.face : act.to != null && Math.abs(act.to - act.from) > 1 ? Math.sign(act.to - act.from) : 0) : GAME && GAME.face ? GAME.face : 0;
    LV.step(t, dt, want, act && (act.stroll || act.to === act.from) ? 0 : liveV / Math.max(0.2, furnK), dir);
    /* 飛的時候離地；用傢俱的高度舞台已經算好了 */
    liveUp += ((LV.motion === 'fly' && !(act && act.fu) ? 26 * ZM : 0) - liveUp) * Math.min(1, dt * 5);
    LV.pose(t, BM.k * PS, L);
    $('plive').setAttribute('transform', `translate(0,${r(-liveUp)}) ${$('plive').getAttribute('transform')}`);
    if (LV.at) { $('shadow').setAttribute('rx', r(LV.at.hw * 0.85)); $('shadow').setAttribute('cx', r(LV.at.x * 0.7)); }
  }
  function drawPet() {
    LV.set(P); if (!LV.busy) liveWait = 0;
    const out = petSvg(P, S, 'p', 'anim', C);
    META = BM = out.meta; HX = 0;
    $('pa').innerHTML = out.svg;
    R = { tw: $('ptw'), al: $('pal'), ar: $('par'), fl: $('pfl'), fr: $('pfr'), wl: $('pwl'), wr: $('pwr'), mn: $('pmn'), mo: $('pmo'), open: $('pe_open') };
    PET_EYE_MODES.forEach((m) => (R[m] = $('pe_' + m)));
    /* 寵物縮小後臉也跟著變小：眼睛、嘴巴放大一點，表情才看得清楚（包一層 g 放大，不動原本眨眼、看左右的變形） */
    if (ZM < 1) {
      const fk = r((1 + (1 - ZM) * 0.4) * 100) / 100;
      [...PET_EYE_MODES.map((m) => R[m]), $('pmn'), $('pmo')].forEach((el) => {
        if (!el || !el.parentNode) return;
        const w = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        w.setAttribute('style', `transform-box:fill-box;transform-origin:center;transform:scale(${fk})`);
        el.parentNode.insertBefore(w, el); w.appendChild(el);
      });
    }
    /* 坐姿的肢體語言：左右耳（以耳根為軸）、炸毛層、尾巴在身體哪一側（夾尾巴往下收的方向） */
    R.el = $('pel'); R.er = $('per');
    try { const bb = R.tw && R.tw.getBBox(); R.tsd = bb && bb.x + bb.width / 2 < 0 ? -1 : 1; } catch (e) { R.tsd = 1; }
    /* 側面走路圖（坐姿以外的移動） */
    const side = petSideSvg(P, S, 'q', C);
    $('ps').innerHTML = side.svg; SMETA = BS = side.meta; SK = (SIDE_K[P.habit] || 1.08) * ZM;
    /* 坐↔走的轉身中間格（轉身六影格）：1＝坐著轉頭（正面縮放），2～4＝側面身體＋轉角頭（側面縮放） */
    $('pt').innerHTML = [1, 2, 3, 4].map((i) => `<g id="pt${i}" style="display:none">${petTurnSvg(P, S, 't' + i, C, i)}</g>`).join('');
    RS = { eyes: Object.fromEntries(['open', 'happy', 'closed', 'wow', 'sad', 'fierce', 'dizzy'].map((m) => [m, $('qse_' + m)])), mn: $('qsmn'), mh: $('qsmh'), bn: $('qsbn'), ba: $('qsba'), tn: $('qstn'), tp: $('qstp'), en: $('qen'), ef: $('qef'), legs: [0, 1, 2, 3].map((i) => $('qs' + i)), knees: [0, 1, 2, 3].map((i) => $('qk' + i)), tl: $('qst'), wg: $('qsw'), hd: $('qsh') };
    $('shadow').setAttribute('rx', r(56 * META.k * ZM));
    drawProps(); liveMeta();
  }

  /* 音效：WebAudio 即時合成 */
  let AC;
  function ac() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } } if (AC.state === 'suspended') AC.resume(); return AC; }
  function tone(f1, f2, d, type, v, at) { if (muted) return; const a = ac(); if (!a) return; const t = a.currentTime + (at || 0), o = a.createOscillator(), g = a.createGain(); o.type = type || 'sine'; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + d); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v || 0.15, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(a.destination); o.start(t); o.stop(t + d + 0.05); }
  const pitch = () => ({ round: 660, drop: 820, square: 520 }[P.body]) * [1.25, 1.1, 1][S.stage];
  const VOICE = {
    cat() { const b = pitch(); tone(b * 0.85, b * 1.3, 0.16, 'sawtooth', 0.05); tone(b * 1.3, b * 0.75, 0.28, 'triangle', 0.13, 0.12); },
    dog() { const b = pitch() * 0.5; tone(b, b * 0.7, 0.09, 'square', 0.09); tone(b * 1.05, b * 0.7, 0.09, 'square', 0.09, 0.16); },
    rabbit() { const b = pitch() * 1.6; tone(b, b * 1.2, 0.05, 'sine', 0.06); tone(b * 1.1, b * 1.3, 0.05, 'sine', 0.06, 0.09); },
    hamster() { const b = pitch() * 2; [0, 1, 2].forEach((i) => tone(b, b * 1.25, 0.05, 'triangle', 0.08, i * 0.08)); },
    bird() { const b = pitch() * 1.5; [0, 1, 2, 3, 4, 5].forEach((i) => tone(b * (i % 2 ? 1.25 : 1), b * (i % 2 ? 1.3 : 1.05), 0.05, 'sine', 0.1, i * 0.06)); },
    raptor() { const b = pitch(); tone(b * 0.5, b * 0.42, 0.22, 'sine', 0.12); tone(b * 0.5, b * 0.4, 0.32, 'sine', 0.12, 0.32); },
    twbear() { const b = pitch(); tone(b * 0.25, b * 0.17, 0.45, 'sawtooth', 0.06); tone(b * 0.2, b * 0.15, 0.3, 'sine', 0.08, 0.1); },
    leopardcat() { const b = pitch(); tone(b * 1.1, b * 1.5, 0.1, 'sawtooth', 0.04); tone(b * 1.5, b, 0.18, 'triangle', 0.1, 0.1); },
    pangolin() { const b = pitch(); [0, 1, 2].forEach((i) => tone(b * 0.5, b * 0.4, 0.04, 'sine', 0.05, i * 0.12)); },
    magpie() { const b = pitch(); [0, 1, 2].forEach((i) => tone(b * 0.9, b * 0.65, 0.09, 'square', 0.07, i * 0.14)); },
    macaque() { const b = pitch(); [0, 1, 2, 3].forEach((i) => tone(b * 1.4, b * 1.05, 0.06, 'sawtooth', 0.05, i * 0.09)); },
    deer() { const b = pitch(); tone(b * 1.8, b * 2.5, 0.28, 'sine', 0.1); },
  };
  const SND = {
    chirp() { (own(VOICE, P.habit) || VOICE.cat)(); },
    purr() { for (let i = 0; i < 6; i++) tone(62, 52, 0.22, 'sawtooth', 0.035, i * 0.2); },
    pant() { for (let i = 0; i < 6; i++) tone(320, 180, 0.08, 'square', 0.025, i * 0.18); },
    thump(at) { tone(130, 45, 0.16, 'sine', 0.3, at); },
    pat() { tone(500, 760, 0.18, 'sine', 0.14); tone(620, 900, 0.2, 'sine', 0.12, 0.2); },
    chew() { for (let i = 0; i < 5; i++) tone(240, 150, 0.07, 'square', 0.05, 0.6 + i * 0.22); },
    level() { [523, 659, 784, 1047].forEach((f, i) => tone(f, f * 1.01, 0.16, 'triangle', 0.16, i * 0.11)); },
    evolve() { tone(300, 1400, 1.1, 'sine', 0.12); [784, 988, 1175, 1568].forEach((f, i) => tone(f, f * 1.01, 0.22, 'triangle', 0.14, 1 + i * 0.12)); },
    snore() { tone(140, 95, 1.2, 'sine', 0.08); },
    sneeze() { tone(700, 1100, 0.12, 'sine', 0.06); tone(1300, 260, 0.18, 'sawtooth', 0.07, 0.14); },
    sigh() { const b = pitch(); tone(b * 0.7, b * 0.35, 0.7, 'sine', 0.07); },
    hop() { const b = pitch(); tone(b * 0.6, b * 1.2, 0.15, 'sine', 0.1); },
    yawn() { const b = pitch(); tone(b * 0.9, b * 0.45, 0.6, 'sine', 0.1); },
    bubble() { for (let i = 0; i < 8; i++) { const f = 900 + Math.random() * 700; tone(f, f * 1.6, 0.06, 'sine', 0.06, i * 0.14); } },
    melody() { [659, 784, 880, 784, 659, 523, 587, 659].forEach((f, i) => tone(f, f * 1.01, 0.14, 'triangle', 0.1, i * 0.18)); },
    rumble() { tone(95, 60, 0.45, 'sawtooth', 0.05); tone(85, 55, 0.4, 'sawtooth', 0.04, 0.5); },
    bounce(at) { tone(240, 90, 0.12, 'sine', 0.15, at); },
    shake() { for (let i = 0; i < 7; i++) tone(420, 210, 0.05, 'square', 0.03, i * 0.07); },
    giggle() { const b = pitch(); [0, 1, 2, 3, 4].forEach((i) => tone(b * 1.3 + i * 40, b * 1.6 + i * 40, 0.07, 'triangle', 0.1, i * 0.11)); },
    chomp(at) { tone(320, 110, 0.09, 'square', 0.07, at); tone(180, 90, 0.06, 'sine', 0.08, (at || 0) + 0.05); },
    clap() { tone(1600, 500, 0.06, 'square', 0.12); tone(2200, 800, 0.09, 'triangle', 0.1, 0.02); },
    splash() { for (let i = 0; i < 10; i++) { const f = 1400 + Math.random() * 900; tone(f, f * 0.5, 0.05, 'sine', 0.05, i * 0.05); } },
    lick() { tone(500, 950, 0.12, 'sine', 0.08); },
  };

  /* 動作與特效 */
  /* 走、跑、潛行、跳跳走時改用側面圖，面向前進方向；四腳獸對角腿同步，兔子前後腳成對跳 */
  const SIDE_GAIT = { walk: [9, 26], run: [16, 40], goto: [9, 26], gorun: [16, 40], stalk: [5, 16], hopping: [10, 24], tuck: [6, 14] };
  /* 原地的側面姿勢（炸毛） */
  const SIDE_POSE = { puff: 1 };
  /* 趴著做的動作（睡覺、病倒也趴著）；側面站著做的動作 */
  const LIE_ACT = { doze: 1, sigh: 1, shiver: 1, sprawl: 1, huddle: 1 };
  const SIDE_ACT = { scratch: 1, kick: 1 };
  const BIRDS = ['bird', 'magpie', 'raptor'];
  /* 互動：摸頭、搔癢、擊掌、餵食正面坐著做；洗澡、玩球用側面圖（IA_SIDE） */
  const IA = { pat: 1, tickle: 1, five: 1, feed: 1, bath: 1, ball: 1 }, IA_SIDE = { bath: 1, ball: 1 };
  /* 側面圖的位置（寵物面向右、腳底為 0，已含舞台的縮放 SK）；k＝頭的群組內座標換算成畫面的倍數 */
  const SG = () => { const s = SK, m = SMETA; return { hx: (m.hx || 30) * s, hy: (m.fy || -50) * s, hr: (m.hr || 20) * s, bt: (m.bt || -45) * s, bb: (m.bb || -15) * s, hw: (m.hw || 40) * s, lie: (m.lie || 0) * s, k: (m.k || 1) * s * (m.hs || 1), LH: m.lieHead || 0 }; };
  /* 趴下時四隻腳的角度 [大腿, 膝]（鹿的前腳折起） */
  const lieLegs = (q) => [0, 1, 2, 3].map((i) => (i >= 2 ? [-70 * q, 140 * q] : P.habit === 'deer' ? [-40 * q, 125 * q] : [-74 * q, 4 * q]));
  /* 以 (px,py) 為軸順時針轉 deg 度 */
  const rotP = (x, y, px, py, deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a); return [px + (x - px) * c - (y - py) * sn, py + (x - px) * sn + (y - py) * c]; };
  /* 跳躍的手感：先蹲低蓄力 → 起跳拉長 → 最高點恢復 → 落地壓扁回彈；n＝連跳幾下 */
  const jumpS = (u, h, n = 1) => {
    const v = Math.min(0.9999, Math.max(0, u)) * n, w = v % 1;
    if (w < 0.22) { const c = Math.sin((Math.PI / 2) * (w / 0.22)); return { y: 0, sx: 1 + 0.07 * c, sy: 1 - 0.14 * c }; }
    if (w < 0.82) { const a = (w - 0.22) / 0.6, st = 0.1 * Math.abs(Math.cos(Math.PI * a)); return { y: -h * Math.sin(Math.PI * a), sx: 1 - st * 0.5, sy: 1 + st }; }
    const l = (w - 0.82) / 0.18, q = 0.15 * Math.sin(Math.PI * (0.5 + 0.5 * l)); return { y: 0, sx: 1 + q * 0.5, sy: 1 - q };
  };
  /* 坐姿↔側面的過渡、側面轉身、趴下的過渡；lieAmt＝側面目前趴下的程度（起身過渡用） */
  let vWant = false, vT0 = -9, vLie = 0, vTurn = false, vTurnBack = false, vTurnD = 1, turnShown = 0, lieAmt = 0, viewSide = false, viewT = -9, faceCur = 1, faceShown = 1, faceFrom = 1, turnT = -9, lieKey = '', lieT0 = -9;
  /** 原地轉圈的橫向縮放：轉到側面時保留厚度，不會縮成一條線 */
  const turnK = (c) => (c < 0 ? -1 : 1) * Math.max(0.3, Math.abs(c));
  const faceOf = (a) => (a.face == null ? (a.face = walkX < 200 ? 1 : -1) : a.face);
  let evoGlow = 0, evoOn = false, popT = -9;
  /* issue 174-C：帶出門丟球時叼著球（App 控制走過去、走回來）；叼著時不播待機動作 */
  let carryOn = false;
  /** issue 284 背景散步中（寵物跟著出門）：原地走路 */
  let strollOn = false;
  let lastPrint = 0, lastDream = 0;
  let act = null, walkX = 200, idleNext = 2, blinkT = 1, blinkOn = 0, lastZ = 0, stageSwapped = false;
  const fx = [];
  function spawn(type, x, y, txt) {
    if (RM && type !== 'glow') return;
    /* 寫死在原寸頭部附近的特效（？、！、音符、汗…）：跟著縮小的寵物往腳底收 */
    if (ZM < 1 && y < 250 && Math.abs(x - walkX) < 90) { x = walkX + (x - walkX) * ZM; y = 255 + (y - 255) * ZM; }
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    el.innerHTML = petFxSvg(type, C, txt);
    $('fx').appendChild(el);
    const life = { tongue: 1.1, glow: 1.2, z: 2.2, bubble: 1.8, note: 1.6, text: 1.4, dust: 0.9, flake: 0.9, print: 3, dream: 3.2, bag: 2.6 }[type] || 1.3;
    const vx = type === 'tongue' || type === 'print' || type === 'dream' || type === 'bag' ? 0 : (Math.random() - 0.5) * (type === 'crumb' || type === 'dust' || type === 'flake' ? 70 : type === 'drop' ? 160 : 20);
    const vy = { tongue: 0, drop: -70, crumb: -40, dust: -30, bubble: -35, note: -28, text: -18, flake: -40, print: 0, dream: -6, bag: 0 }[type] ?? -30;
    fx.push({ el, type, x, y, vx, vy, t0: performance.now() / 1000, life, ph: Math.random() * 6 });
  }
  /** 在畫面上指定位置放特效（spawn 會把寵物頭部附近的特效往腳底收；傢俱特效先反算回去，落點才準） */
  function spawnAt(type, x, y, txt) {
    if (ZM < 1 && y < 250 && Math.abs(x - walkX) < 90 * ZM) { x = walkX + (x - walkX) / ZM; y = 255 + (y - 255) / ZM; }
    spawn(type, x, y, txt);
  }
  /** 電風扇的風：往 dir 方向飄，邊飄邊淡出 */
  function spawnWind(x, y, dir) {
    if (RM) return;
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    el.innerHTML = `<g transform="scale(${dir},1)">${petFxSvg('wind', C)}</g>`;
    $('fx').appendChild(el);
    fx.push({ el, type: 'wind', x, y, vx: dir * 70, vy: 0, t0: performance.now() / 1000, life: 0.7, ph: Math.random() * 6 });
  }
  /** 寵物弄掉的東西：從傢俱邊緣掉到地上，翻倒、揚塵 */
  function spawnFall(type, x, y, floor, sd, vx = 24, vy = -30) {
    if (RM) return;
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    el.innerHTML = petFxSvg(type, C);
    $('fx').appendChild(el);
    fx.push({ el, type, x, y, vx: sd * vx, vy, t0: performance.now() / 1000, life: 3, ph: 0, fall: floor, sd });
  }
  let handOn = false, heldOn = false, handKey = '', heldKey = '';
  function hand(tp, x, y, rt, fl, op) { handOn = true; const far = Math.max(0, Math.abs(x - walkX) - 120) / 50; $('hand').setAttribute('opacity', r(Math.max(0, Math.min(1, (op ?? 1) - far)) * 100) / 100); const k = tp + skin; if (k !== handKey) { $('hand').innerHTML = petHandSvg(tp, skin, C); handKey = k; } $('hand').setAttribute('transform', `translate(${r(x)},${r(y)}) rotate(${r(rt || 0)}) scale(${fl || 1},1)`); }
  function held(f, b, x, y) { heldOn = true; const k = f + b; if (k !== heldKey) { $('held').innerHTML = petFoodSvg(f, b, 'fm' + b, C); heldKey = k; } $('held').setAttribute('transform', `translate(${r(x)},${r(y)}) scale(1.15)`); }
  const motOf = (n) => MOT.find((x) => x[0] === n) || HAB.find((x) => x[0] === n) || Object.values(FMOT).flat().find((x) => x[0] === n) || Object.values(WMOT).flat().find((x) => x[0] === n);
  /* 狀態的對應動作：播一個（有台詞就說） */
  /** 走到傢俱旁邊再使用 */
  function goFurn(k, want) {
    if (!FUSE[k] || !hasProp(k)) return;
    nextTrick = { k, tr: pickTrick(k, want) };
    const to = Math.max(30, Math.min(370, furnSpot(k)));
    /* 跑向遠景：走過去的路上慢慢變小（傢俱在後面一點），到了剛好跟傢俱相稱 */
    if (Math.abs(to - walkX) > 8) { play('goto', Math.min(2.6, 0.8 + Math.abs(to - walkX) / 80)); act.to = to; act.face = to < walkX ? -1 : 1; act.furn = k; act.zoom = [1, petFurnScale(S.stage, ZM)]; act.far = [0, 1]; }
    else useFurn(k);
  }
  /** 傢俱的使用位置：站旁邊的依傢俱實際寬度（不含地面陰影）站到靠近寵物那一側；隧道從入口、翹翹板坐靠近的一端 */
  function furnSpot(k) {
    const PX = petPropX(B, k), fu = FUSE[k] || {}, near = walkX < PX ? -1 : 1;
    if (k === 'tunnel') return PX - 74;
    const mt = mountable(k) && !RM;
    if (fu.spot !== 'side' && !mt) return PX;
    let hw = 18, hwL = 18, hwR = 18;
    const el = $('props').querySelector(`[data-k="${k}"]`);
    if (el) try { let a = 0, b = 0; for (const c of el.children) { if (c.tagName === 'ellipse' && +c.getAttribute('opacity') < 0.3) continue; const bb = c.getBBox(); a = Math.min(a, bb.x); b = Math.max(b, bb.x + bb.width); } if (b > a) { hw = Math.max(-a, b); hwL = -a; hwR = b; } } catch (e) { /* 量不到就用預設寬度 */ }
    /* 側面圖面向傢俱：鼻尖到身體中心的距離；正面：半個身寬 */
    const fs = petFurnScale(S.stage, ZM), ph = mt ? (SMETA.hw || 40) * SK * fs * 0.9 : fu.profile ? ((SMETA.hx || 30) + (SMETA.hr || 20)) * SK * fs * 0.8 : META.hw * (META.k || 1) * PS * fs * 0.75;
    /* 跳上去的傢俱：站在傢俱邊緣外面準備起跳 */
    if (mt) hw *= 0.85;
    /* 樂器、畫架固定站一側：吉他站琴身那側（琴頸斜向另一邊）、畫架避開調色盤、鼓避開鼓棒；其他依兩側各自的寬度 */
    let sd = INSTR[k] && INSTR[k].side ? INSTR[k].side : near;
    const ed = (d) => (mt ? hw : d < 0 ? hwL : hwR);
    if (PX + sd * (ed(sd) + ph) < 30 || PX + sd * (ed(sd) + ph) > 370) sd = -sd;
    return PX + sd * (ed(sd) + ph);
  }
  /** 使用傢俱：播專屬動作（滑梯往右溜，靠右邊時往左） */
  /* 傢俱跟著動：找到擺設圖層裡的那件傢俱（data-k），套額外的變形；用完還原 */
  let furnAnim = null;
  const WET = { bathtub: 1, pool: 1 }, LIEON = { rug: 1, cushion: 1, beanbag: 1, sofa: 1 };
  let hideShadow = false, wetUntil = 0;
  const furnEl = (k) => (furnAnim && furnAnim.k === k ? furnAnim : (furnReset(), (furnAnim = { k, el: $('props').querySelector(`[data-k="${k}"]`) })));
  function furnFx(fa, child, tf) {
    if (!fa || !fa.el) return;
    const el = child ? fa.el.querySelector('.' + child) : fa.el.firstElementChild ? fa.el : null;
    if (!el) return;
    if (child) { el.style.animation = 'none'; el.style.transform = tf; fa.child = el; }
    else { if (fa.base == null) fa.base = fa.el.getAttribute('transform') || ''; fa.el.setAttribute('transform', `${fa.base} ${tf.replace(/deg\)/g, ')')}`); }
    /* 前緣（搖籃、搖椅、吊床）跟著傢俱一起動 */
    const F = $('furnF').firstElementChild;
    if (!F) return;
    if (child) { const fe = F.querySelector('.' + child); if (fe) fe.style.transform = tf; }
    else { if (F.dataset.b == null) F.dataset.b = F.getAttribute('transform') || ''; F.setAttribute('transform', `${F.dataset.b} ${tf.replace(/deg\)/g, ')')}`); }
  }
  function furnReset() {
    if (!furnAnim) return;
    if (furnAnim.base != null && furnAnim.el) furnAnim.el.setAttribute('transform', furnAnim.base);
    if (furnAnim.child) { furnAnim.child.style.animation = ''; furnAnim.child.style.transform = ''; }
    if (furnAnim.attr) furnAnim.attr[0].setAttribute('transform', furnAnim.attr[1]);
    if (furnAnim.paint) furnAnim.paint.remove();
    if (furnAnim.cordEl) furnAnim.cordEl.style.transform = '';
    if (furnAnim.glowEl) furnAnim.glowEl.setAttribute('opacity', '0');
    furnAnim = null;
  }
  function useFurn(k) {
    const fu = FUSE[k]; if (!fu || !hasProp(k)) return;
    const PX = petPropX(B, k);
    const TRK = nextTrick && nextTrick.k === k ? nextTrick.tr : null, top = !!TRK && TRK.kind === 'top';
    const H = FHab(), mt = mountable(k) && !RM, st = CRAWL[k] ? 'crawl' : WET[k] && H.water === 'hate' ? 'tiptoe' : H.mount, M = MOUNT[st] || MOUNT.bound, tall = fu.dy < -8 || k === 'cattree' || top;
    /* 水：不喜歡的待得短、喜歡的待得久 */
    const sec = fu.sec * (WET[k] ? ({ hate: 0.65, love: 1.25 }[H.water] || 1) : 1) + (top ? 1.8 : TRK ? 0.6 : 0);
    nextTrick = null;
    const ent = mt ? M.ent * (tall ? 1 : 0.8) : 0, ext = mt ? M.ext * (tall ? 1 : 0.8) : 0;
    if (fu.fx === 'tunnel') { /* 鑽隧道：從入口走進去、從另一頭走出來（側面走路） */ play('goto', fu.sec); act.to = PX + 76; act.face = 1; }
    else play(fu.motion, sec + ent + ext);
    act.fu = fu; act.fk = k; act.dir0 = walkX > 300 ? -1 : 1;
    /* 上下傢俱的過場：從旁邊（ax）跳上去、用完跳回 ax；貓跳台不會飛的分兩段跳 */
    act.tr = mt ? { ent, ext, ax: walkX, st, hops: k === 'cattree' && !M.fly && !M.climb ? 2 : M.walk ? 0 : M.hops || 0 } : null;
    /* 站旁邊的面向傢俱 */
    if (fu.spot === 'side') act.face = PX >= walkX ? 1 : -1;
    /* 側面做的傢俱：維持側面圖（走過來的側面直接接上，不轉回正面） */
    if (fu.profile || top) act.fside = 1;
    act.trick = TRK;
    const line = TRK ? TRK.line : (FHab().lines || {})[k] || fu.line;
    if (line && Math.random() < (TRK ? 0.85 : 0.6)) say(line);
  }
  const playFace = (F) => { const list = FMOT[F] || []; if (!list.length) return false; const m = list[Math.floor(Math.random() * list.length)]; play(m[0], m[2]); if (m[3]) say(m[3]); return true; };

  function play(n, d) {
    const now = performance.now() / 1000; act = { n, t0: now, d, from: walkX }; stageSwapped = false;
    if (n === 'run') act.to = walkX > 190 ? 95 + Math.random() * 30 : 275 - Math.random() * 30;
    if (n === 'tuck') act.to = Math.max(110, Math.min(270, walkX + (walkX > 200 ? -45 : 45)));
    if (n === 'walk') act.to = Math.max(110, Math.min(270, walkX + (Math.random() < 0.5 ? -1 : 1) * (50 + Math.random() * 80)));
    (own({ hop: SND.hop, run: SND.hop, puff: SND.shake, yawn: SND.yawn, stretch: SND.yawn, look: SND.chirp, wag: SND.chirp, wave: SND.chirp, dance: SND.melody, rumble: SND.rumble, shake: SND.shake, lick: SND.lick, scratch: SND.shake, doze: SND.snore, sigh: SND.sigh, kick: SND.shake, bounce: SND.hop, hum: SND.melody }, n) || (() => {}))();
    if (n === 'rumble') spawn('text', walkX + 30, 195, '咕嚕～');
    if (n === 'sneeze') setTimeout(SND.sneeze, d * 450);
    if (n === 'lick') setTimeout(SND.lick, d * 600);
    if (n === 'feed') { act.food = food; act.fav = FAV === food; }
    /* issue 197 躲雨：有窩時先走到窩邊再躲 */
    if (n === 'shelter' && hasProp('bed') && Math.abs(walkX - BEDX()) > 12) { const fx0 = walkX; act.n = 'goto'; act.d = Math.max(0.6, Math.abs(BEDX() - fx0) / 70); act.to = BEDX(); act.face = fx0 > BEDX() ? -1 : 1; act.next = ['shelter', d]; }
    (own({ standup: SND.chirp, callout: () => { SND.chirp(); setTimeout(SND.chirp, 600); }, dig: SND.shake, tongue: SND.lick, curl: SND.hop, pounce: SND.hop, prance: SND.hop, hopping: SND.hop, swing: SND.chirp, graze: SND.chew, knead: SND.purr, slowblink: SND.purr, groom: SND.lick, playbow: SND.chirp, rollover: SND.chirp, pant: SND.pant, headtilt: SND.chirp, binky: SND.hop, stuff: SND.chew, sing: SND.chirp, flutter: SND.hop }, n) || (() => {}))();
    if (n === 'sing') { setTimeout(SND.chirp, 700); setTimeout(SND.chirp, 1400); }
    if (n === 'thump') [0, 0.45, 0.9].forEach((a) => SND.thump(a));
    act.once = 0;
  }

  /* issue 200 串門子：家人的寵物從畫面邊走進來，坐在旁邊；一起聞一聞、跳一跳、追著跑、玩累了趴著。只在這台裝置播放 */
  let FR = null;
  /* 進出屋（App 送 update 時帶 go）：先走出畫面左邊，換場景，再從左邊走進來 */
  let GO = null;
  const isIn = (b) => b.far === 'window';
  function enterGo() {
    if (GO) { snapBg(); B = GO.scene; GO = null; drawBg(); }
    walkX = -70; play('goto', 1.6); act.to = 150 + Math.random() * 60; act.face = 1;
    /* 朋友一起走進來（串門子去朋友家、回家時也跟著） */
    if (FR && FR.ph !== 'out') { const now = performance.now() / 1000; FR.act = null; FR.home = 290; FR.ph = RM ? 'idle' : 'in'; FR.t0 = now; FR.from = -150; FR.x = RM ? FR.home : -150; FR.to = FR.home; FR.d = (FR.home + 150) / 110; }
  }
  function frDraw(mode) {
    if (!FR || FR.mode === mode) return;
    FR.mode = mode;
    const sh = `<ellipse cx="0" cy="2" rx="${mode === 'side' ? 34 : 30}" ry="5" fill="${C.art.black}" opacity=".14"/>`;
    if (FR.svg) FR.svg.remove(); FR.svg = document.createElementNS('http://www.w3.org/2000/svg', 'g'); FR.el.insertBefore(FR.svg, FR.el.firstChild);
    FR.svg.innerHTML = sh + `<g class="b">${mode === 'side' ? petSideSvg(FR.parts, FR.look, 'fs', C).svg : petSvg(FR.parts, FR.look, 'fr', mode === 'rest' ? 'closed' : 'happy', C).svg}</g>`;
    FR.body = FR.el.querySelector('.b'); FR.legs = [0, 1, 2, 3].map((i) => document.getElementById('fss' + i));
  }
  function friendSet(m) {
    const now = performance.now() / 1000;
    if (m.off) { if (FR && FR.ph !== 'out') { FR.ph = 'out'; FR.t0 = now; FR.from = FR.x; FR.to = FR.x < 200 ? -90 : 490; FR.d = Math.abs(FR.to - FR.x) / 120; } return; }
    if (FR) { FR.cast.close(); FR.el.remove(); FR = null; }
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'g'); el.setAttribute('id', 'fp');
    $('pp').parentNode.insertBefore(el, $('pp'));
    const right = walkX < 200, home = right ? Math.min(345, walkX + 150) : Math.max(55, walkX - 150);
    FR = { el, parts: m.parts, look: { ...m.look, stage: m.stage || 0 }, mode: '', ph: RM ? 'idle' : 'in', t0: now, x: RM ? home : right ? 490 : -90, home, from: right ? 490 : -90, to: home, next: now + 3, act: null, sk: (SIDE_K[m.parts.habit] || 1) * ZM };
    FR.d = Math.abs(FR.to - FR.from) / 110;
    FR.cast = petLiveCast(el.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g')), { C, still: RM, workers: 1, store: petLiveStore(), first: ['walk', 'sit', 'run'] }); FR.cast.set(FR.parts); FR.dir = 1; FR.lt = now; FR.lx = FR.x;
    say(`（${m.name}來玩了）`);
  }
  function friendFrame(t, sleeping) {
    if (!FR) return;
    let y = 0, sx = 1, sy = 1, dir = FR.to >= FR.from ? 1 : -1, mode = 'front', walking = false;
    if (FR.ph === 'in' || FR.ph === 'out' || FR.ph === 'walk') {
      const p = Math.min(1, (t - FR.t0) / FR.d); FR.x = FR.from + (FR.to - FR.from) * p; walking = p < 1; mode = 'side';
      if (p >= 1) { if (FR.ph === 'out') { FR.cast.close(); FR.el.remove(); FR = null; return; } if (FR.ph === 'in') { FR.ph = 'idle'; FR.next = t + 2; } }
    } else if (FR.act) {
      const a = FR.act, p = Math.min(1, (t - a.t0) / a.d), toMe = walkX > FR.x ? 1 : -1;
      if (a.n === 'sniff') { mode = 'side'; dir = toMe; sx = 1 + 0.04 * Math.sin(Math.PI * p); if (Math.random() < 0.05) spawn('heart', (walkX + FR.x) / 2, 200); }
      else if (a.n === 'hop') { const J = jumpS(p, 26); y = J.y; sx = J.sx; sy = J.sy; }
      else if (a.n === 'chase') { mode = 'side'; walking = true; const q = p < 0.5 ? p * 2 : 2 - p * 2; dir = p < 0.5 ? a.dir : -a.dir; FR.x = FR.home + a.dir * 120 * Math.sin((Math.PI / 2) * q); y = -Math.abs(Math.sin(t * 22)) * 6; if (Math.random() < 0.2) spawn('dust', FR.x - dir * 26, 252); }
      else if (a.n === 'rest') { mode = 'rest'; sy = 0.9; sx = 1.05; }
      if (p >= 1) { FR.act = null; FR.x = a.n === 'chase' ? FR.home : FR.x; FR.next = t + 3 + Math.random() * 3; }
    } else if (!RM && t > FR.next) {
      const n = ['sniff', 'hop', 'chase', 'sniff', 'rest'][Math.floor(Math.random() * 5)];
      FR.act = { n, t0: t, d: { sniff: 2.2, hop: 1, chase: 2.4, rest: 4 }[n], dir: FR.home > 200 ? -1 : 1 };
      /* 自己的寵物一起做（沒在做別的、沒睡覺時） */
      if (!act && !sleeping && !carryOn) {
        if (n === 'sniff') { play('sniff', 2.2); act.face = FR.x > walkX ? 1 : -1; }
        else if (n === 'hop') play('hop', 0.7);
        else if (n === 'chase') play('run', 2.2);
        else if (n === 'rest') play('doze', 3);
      }
    }
    frDraw(mode);
    if (!FR.body) return;
    /* 自己的寵物跑向遠景用傢俱時，朋友也跟著縮小（兩隻大小一致） */
    FR.el.setAttribute('transform', `translate(${r(FR.x)},${r(255 + y + PET_FAR_DY * farK)})${furnK < 0.999 ? ` scale(${r(furnK * 100) / 100})` : ''}`);
    if (FR.cast.on || FR.cast.busy) {
      FR.body.style.display = FR.cast.on || t - FR.t0 < 8 ? 'none' : '';
      if (FR.cast.on) {
        const dt = Math.min(0.1, Math.max(0.001, t - FR.lt)), v = Math.abs(FR.x - FR.lx) / dt, n = FR.act && FR.act.n; FR.lt = t; FR.lx = FR.x;
        const list = n ? { sniff: ['sniff', 'nose', 'look'], hop: ['hop'], chase: ['run'], rest: ['rest', 'sit'] }[n] : walking ? ['walk'] : null;
        FR.cast.step(t, dt, list ? { list, now: true } : petLiveWant({ turn: FR.cast.turn(t) }), v > 500 ? 0 : v, mode === 'side' ? dir : walkX > FR.x ? 1 : -1);
        FR.cast.pose(t, PS * (PET_STAGE_K[FR.look.stage] || 1));
      }
      return;
    }
    FR.body.style.display = '';
    if (mode === 'side') {
      FR.body.setAttribute('transform', `scale(${r(dir * FR.sk * sx * 100) / 100},${r(FR.sk * sy * 100) / 100})`);
      FR.legs.forEach((el, i) => { if (el) el.setAttribute('transform', `rotate(${walking && !RM ? r(Math.sin(t * 14 + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI : 0)) * 24) : 0})`); });
    } else FR.body.setAttribute('transform', `scale(${r(PS * sx * 100) / 100},${r(PS * sy * 100) / 100})`);
  }


  /* issue 208 小遊戲：seek 躲貓貓（躲進三個箱子之一，露尾巴，3 次內點到）、catch 接零食（左右拖曳接住掉下來的零食，30 秒） */
  let GAME = null;
  const NS = 'http://www.w3.org/2000/svg';
  const viewX = () => { const v = (SVG.getAttribute('viewBox') || '0 0 400 300').split(' ').map(Number); return { x: v[0], w: v[2] }; };
  function gameEnd(res) {
    if (!GAME) return;
    const g = GAME; GAME = null; manualUntil = performance.now() + 1500;
    if (g.el) g.el.remove();
    $('pp').style.display = ''; if ($('emo')) $('emo').style.display = '';
    if (res) post(Object.assign({ type: 'game', kind: g.kind }, res));
    else post({ type: 'game', kind: g.kind, cancel: true });
  }
  function boxSvg(peek, fur, furS) {
    const tail = peek ? `<g class="tail"><path d="M24,-8q18,-2 16,-22q-1,-8 7,-10" fill="none" stroke="${furS}" stroke-width="10" stroke-linecap="round"/><path d="M24,-8q18,-2 16,-22q-1,-8 7,-10" fill="none" stroke="${fur}" stroke-width="7" stroke-linecap="round"/></g>` : '';
    return `<rect x="-30" y="-40" width="60" height="42" rx="3" fill="${C.art.props8}" stroke="${C.art.props9}" stroke-width="1.5"/><path d="M-32,-40h64l-6,-9h-52Z" fill="${C.art.props7}" stroke="${C.art.props9}" stroke-width="1.5"/><path d="M-10,-26h20" stroke="${C.art.props9}" stroke-width="2" stroke-linecap="round"/>${tail}`;
  }
  function gameStart(kind) {
    if (GAME || busy() || manualSleep || AR) return;
    act = null; manualUntil = performance.now() + 1e9;
    const el = document.createElementNS(NS, 'g'); $('pp').parentNode.insertBefore(el, $('pp').nextSibling);
    const v = viewX(), cx = v.x + v.w / 2;
    if (kind === 'seek') {
      /* 箱子間距依看得到的寬度縮小（手機直向舞台較窄），三個箱子（含露出的尾巴）都要在畫面內 */
      const gap = Math.max(72, Math.min(120, v.w / 2 - 56)), xs = [cx - gap, cx, cx + gap], hide = Math.floor(Math.random() * 3);
      const pal = petPalette(P, C), fur = pal[0], furS = pal[3] || pal[1];
      el.innerHTML = xs.map((x, i) => `<g data-i="${i}" transform="translate(${r(x)},258)">${boxSvg(i === hide, fur, furS)}</g>`).join('') + '<g class="msg"></g>';
      for (let i = 0; i < 5; i++) spawn('dust', walkX + (Math.random() - 0.5) * 60, 245);
      $('pp').style.display = 'none';
      GAME = { kind, el, xs, hide, tries: 0, done: false, t0: performance.now() / 1000, shake: [0, 0, 0] };
      post({ type: 'hint', text: '躲起來了！點點看在哪個箱子裡' });
    } else {
      el.innerHTML = '<g class="items"></g>';
      GAME = { kind, el, items: [], score: 0, t0: performance.now() / 1000, next: 0, target: walkX, left: 30, x0: v.x + 40, x1: v.x + v.w - 40, face: 1 };
      post({ type: 'hint', text: '接零食：左右拖曳，接住掉下來的零食（30 秒）' });
    }
    SND.chirp();
  }
  function gameDown(q) {
    const g = GAME;
    if (g.kind === 'catch') { g.target = Math.max(g.x0, Math.min(g.x1, q.x)); return true; }
    if (g.done) return true;
    const i = g.xs.findIndex((x) => Math.abs(q.x - x) < 36 && q.y > 200 && q.y < 266);
    if (i < 0) return false;
    g.tries++;
    if (i === g.hide || g.tries >= 3) {
      g.done = true; const found = i === g.hide;
      walkX = g.xs[g.hide]; g.el.querySelector(`[data-i="${g.hide}"]`).remove();
      $('pp').style.display = '';
      play(found ? 'spin' : 'hop', found ? 1 : 0.7);
      if (found) { SND.level(); buzz('success'); for (let k = 0; k < 6; k++) spawn('heart', walkX + (Math.random() - 0.5) * 80, 190 + Math.random() * 30); }
      else SND.hop();
      post({ type: 'hint', text: found ? (g.tries === 1 ? '一次就找到了！' : `找到了！猜了 ${g.tries} 次`) : '在這裡啦～' });
      setTimeout(() => gameEnd({ found, tries: g.tries }), 1300);
    } else { g.shake[i] = performance.now() / 1000; SND.shake(); buzz('light'); post({ type: 'hint', text: '不在這裡，再找找' }); }
    return true;
  }
  function gameFrame(t) {
    const g = GAME; if (!g) return;
    if (g.kind === 'seek') {
      const emo = $('emo'); if (emo) emo.style.display = g.done ? '' : 'none';
      g.xs.forEach((x, i) => { const el = g.el.querySelector(`[data-i="${i}"]`); if (!el) return; const ds = t - g.shake[i], sh = ds < 0.5 && !RM ? Math.sin(ds * 40) * 6 * (1 - ds / 0.5) : 0, wob = i === g.hide && !g.done && !RM ? Math.sin(t * 3) * 1.2 : 0; el.setAttribute('transform', `translate(${r(x + sh)},258) rotate(${r(wob)})`); const tl = el.querySelector('.tail'); if (tl && !RM) tl.setAttribute('transform', `rotate(${r(Math.sin(t * 5) * 8)},24,-8)`); });
      return;
    }
    const dt = Math.min(0.05, t - (g.lt || t)); g.lt = t;
    const dx = g.target - walkX, sp = 260 * dt;
    if (Math.abs(dx) > 1) { walkX += Math.max(-sp, Math.min(sp, dx)); g.face = dx > 0 ? 1 : -1; }
    const el = t - g.t0, left = Math.max(0, Math.ceil(30 - el));
    if (left !== g.left) { g.left = left; post({ type: 'hint', text: `接到 ${g.score} 個・剩 ${left} 秒` }); }
    if (el < 29 && t > g.next) {
      g.next = t + 0.7 + Math.random() * 0.5;
      const it = document.createElementNS(NS, 'g'), f = ['fish', 'cookie', 'apple', 'onigiri'][Math.floor(Math.random() * 4)];
      it.innerHTML = petFoodSvg(f, 0, 'gf' + Math.floor(t * 1000), C);
      g.el.querySelector('.items').appendChild(it);
      g.items.push({ el: it, x: g.x0 + Math.random() * (g.x1 - g.x0), y: -10, vy: 80 + Math.random() * 60 + el * 2 });
    }
    for (const it of g.items.slice()) {
      it.y += it.vy * dt; it.el.setAttribute('transform', `translate(${r(it.x)},${r(it.y)})`);
      if (it.y > 205 && it.y < 240 && Math.abs(it.x - walkX) < 40) { g.score++; it.el.remove(); g.items.splice(g.items.indexOf(it), 1); SND.lick(); buzz('light'); spawn('heart', it.x, 200); post({ type: 'hint', text: `接到 ${g.score} 個・剩 ${left} 秒` }); }
      else if (it.y > 270) { it.el.remove(); g.items.splice(g.items.indexOf(it), 1); }
    }
    if (el >= 30) { const sc = g.score; play(sc >= 10 ? 'dance' : 'wag', sc >= 10 ? 3 : 1.6); post({ type: 'hint', text: `時間到！接到 ${sc} 個` }); gameEnd({ score: sc }); }
  }

  function frame(now) {
    /* 主要表情（一次一個，由 App 依生理需求算好傳進來）；分級給待機動作與姿勢用 */
    const t = now / 1000, F = petFaceOf(S), g = petFaceGrade(F), night = tod() === 'night';
    const sleeping = manualSleep || (!AR && (night || ROUT === 'quiet') && !act);
    /* 走出去途中被互動打斷：直接換場景 */
    if (GO && !(act && act.goOut)) { snapBg(); B = GO.scene; GO = null; drawBg(); }
    handOn = false; heldOn = false; furnK = 1; farK = 0;
    if (!(act && act.fu) && $('furnF').firstChild) $('furnF').innerHTML = '';
    if (furnAnim && !(act && act.fu)) furnReset();
    hideShadow = false;
    evoGlow = 0;
    liveMeta();
    let rockA = 0, rockX = 0, rockY = 0, piv = false, y = 0, sx = 1, sy = 1, rot = 0, earA = 0, em = 'open', wag = false, look = 0, mopen = false, aL = Math.sin(t * 2) * 4, aR = -Math.sin(t * 2) * 4, flap = Math.sin(t * 3) * 8, fL = 0, fR = 0;
    /* 落地前腳（貓、狗、貓科、獼猴、鹿；data-leg＝腳掌到肩膀的距離）：lL／lR＝原地抬起（踩踩）、cL／cR＝腳柱縮短（斜舉時往鏡頭前彎）、dL／dR＝左右移、tk＝收到胸下 */
    const LEG = !!(R.al && R.al.dataset.leg); let lL = 0, lR = 0, dL = 0, dR = 0, cL = 0, cR = 0, tk = 0;
    const per = sleeping ? 3.6 : g === 0 ? 2.8 : 1.8;
    if (!RM) { sy *= 1 + 0.03 * Math.sin((t * 2 * Math.PI) / per); sx *= 1 - 0.012 * Math.sin((t * 2 * Math.PI) / per); }
    /* issue 284 背景散步中：側面原地走路（一段一段接著播），不播待機動作 */
    if (strollOn && !act && !sleeping && !GAME) { play('goto', 6); act.to = walkX; act.face = 1; act.stroll = true; }
    if (!act && !sleeping && !carryOn && !GAME && t > idleNext) {
      /* 待機動作跟著主要表情：餓了肚子咕嚕、髒了抖灰塵、想睡打哈欠、無聊東張西望 */
      const pool = { happy: ['look', 'wag', 'walk', 'hop', 'wave', 'dance', 'walk', 'run'], ok: ['look', 'wag', 'walk', 'hop', 'stretch', 'wave', 'walk'], hungry: ['look', 'walk'], dirty: ['look', 'walk'], sleepy: ['stretch', 'look'], bored: ['look', 'walk'], sick: ['look'], down: ['look'] }[F] || ['look', 'walk'];
      /* 狀態的對應動作（PET_FACE_MOTIONS）：開心時偶爾、其他狀態時常出現 */
      for (const m of FMOT[F] || []) for (let i = 0; i < (F === 'happy' ? 1 : 3); i++) pool.push(m[0]);
      /* issue 197 天氣動作（帶出門時不播） */
      if (!AR) for (const w of WMOODS) for (const m of WMOT[w] || []) pool.push(m[0], m[0]);
      if (g > 0) for (const n of PIDLE) pool.push(n, n);
      if (ROUT === 'noon') pool.push('yawn', 'doze', 'doze');
      for (const h of HAB) { if ((h[0] === 'rollover' && g !== 2) || (h[0] === 'puff' && !gloomy()) || (h[0] === 'tuck' && g !== 0)) continue; pool.push(h[0], h[0]); }
      /* 喜愛的擺設：心情不差時偶爾走過去，說一句個性的話 */
      const favP = g > 0 ? Object.keys(PFAV.props).filter((k) => hasProp(k)) : [];
      if (favP.length && Math.random() < 0.15) {
        const k = favP[Math.floor(Math.random() * favP.length)], to = Math.max(110, Math.min(270, petPropX(B, k)));
        if (Math.abs(to - walkX) > 12) { say(PFAV.props[k]); play('goto', Math.min(2.6, 0.6 + Math.abs(to - walkX) / 80)); act.to = to; act.face = to < walkX ? -1 : 1; }
      }
      /* 傢俱的專屬動作：心情不差時偶爾走過去用一下 */
      const furn = !act && !AR && g > 0 ? Object.keys(FUSE).filter((k) => hasProp(k)) : [];
      if (furn.length && Math.random() < 0.22) {
        goFurn(furn[Math.floor(Math.random() * furn.length)]);
      }
      if (!act) {
        const n = pool[Math.floor(Math.random() * pool.length)], m = motOf(n), pm = PMOT.find((x) => x[0] === n);
        /* 個性的動作：一半的機會說出動作細節 */
        if (pm && Math.random() < 0.5) say(pm[3]);
        else if (m && m[3]) say(m[3]);
        play(n, ((pm && !m) ? pm[2] : m ? m[2] : 2.6) * (g === 0 ? 1.4 : 1));
      }
      idleNext = t + (g === 0 ? 6 : 3.5) + Math.random() * 3;
    }
    if (act) {
      const p = Math.min(1, (t - act.t0) / act.d), e = ease(p), n = act.n;
      if (!RM) switch (n) {
        case 'knead': if (LEG) { const s1 = Math.sin(t * 7); lL = Math.max(0, s1) * 0.34; lR = Math.max(0, -s1) * 0.34; aL = aR = 0; rot = s1 * 2; y = Math.abs(s1) * 0.8; em = 'closed'; sy *= 0.98; } else { const s1 = Math.sin(t * 8) > 0; aL = s1 ? -70 : -35; aR = s1 ? 35 : 70; y = s1 ? 1 : 0; em = 'closed'; sy *= 0.97; } break;
        case 'groom': if (LEG) {
          /* 舔毛洗臉：右前腳往內斜舉、腳掌湊到嘴邊舔幾下，再沿臉頰來回搓；最後放下（cR＝腳柱縮短，往鏡頭前彎） */
          const up = ease(Math.min(1, p * 6)) * (p > 0.88 ? 1 - ease((p - 0.88) / 0.12) : 1); aL = 0;
          if (p < 0.5) { aR = (148 + Math.sin(t * 12) * 4) * up; cR = 0.2 * up; rot = -5 * up; mopen = Math.sin(t * 12) > 0; }
          else { const w = Math.sin(t * 8); aR = (158 + w * 12) * up; cR = (0.14 - w * 0.06) * up; rot = (-3 + w * 4) * up; }
          em = 'closed';
        } else { const l = Math.sin(t * 12) > 0; aR = 95 + Math.sin(t * 12) * 15; rot = -8; mopen = l; em = 'closed'; if (p > 0.6) { aR = 85; aL = -85 + Math.sin(t * 10) * 20; rot = Math.sin(t * 10) * 4; } } break;
        case 'slowblink': em = p > 0.25 && p < 0.7 ? 'closed' : 'happy'; if (p > 0.72 && !act.once) { act.once = 1; spawn('heart', walkX, 190); } break;
        case 'loaf': { const q = ease(Math.min(1, p * 3)) * (p > 0.85 ? 1 - ease((p - 0.85) / 0.15) : 1); sy *= 1 - 0.14 * q; sx *= 1 + 0.07 * q; if (LEG) { tk = q; aL = aR = 0; } else { aL = -70 * q; aR = 70 * q; } em = p > 0.3 && p < 0.85 ? 'closed' : 'open'; } break;
        case 'playbow': { const q = Math.sin(Math.PI * p); rot = 16 * q; y = 3 * q; wag = true; em = 'happy'; mopen = p > 0.3 && p < 0.7; if (LEG) { cL = cR = 0.42 * q; aL = 28 * q; aR = -28 * q; } else { aL = -30 * q; aR = 30 * q; } } break;
        case 'rollover': piv = true; rot = 360 * ease(p); aL = 130; aR = -130; em = 'happy'; mopen = true; y = -Math.sin(Math.PI * p) * 10; break;
        case 'pant': mopen = true; sy *= 1 + 0.035 * Math.sin(t * 30); em = 'happy'; wag = true; break;
        case 'headtilt': rot = 18 * Math.sin((Math.min(1, p * 3) * Math.PI) / 2) * (p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1); em = 'wow'; if (!act.once) { act.once = 1; spawn('text', walkX + 40, 190, '？'); } break;
        case 'binky': { const J = jumpS(p, 48); y = J.y; sy *= J.sy; sx *= J.sx * (p > 0.35 && p < 0.7 ? turnK(Math.cos(((p - 0.35) / 0.35) * Math.PI * 2)) : 1); rot = p > 0.22 && p < 0.82 ? Math.sin(((p - 0.22) / 0.6) * Math.PI * 2) * 28 : 0; } em = 'happy'; aL = 90; aR = -90; break;
        case 'nose': look = Math.sin(t * 3) * 3; break;
        case 'thump': { const ph = (t - act.t0) % 0.45; y = ph < 0.12 ? -6 * Math.sin((ph / 0.12) * Math.PI) : 0; if (ph < 0.03 && Math.random() < 0.9) for (let i = 0; i < 2; i++) spawn('dust', walkX + 20, 250); em = 'open'; rot = -3; } break;
        case 'flop': { piv = true; const q = p < 0.25 ? ease(p / 0.25) : p > 0.85 ? 1 - ease((p - 0.85) / 0.15) : 1; rot = 78 * q; y = -4 * q; em = q > 0.6 ? 'closed' : 'open'; aL = aR = 0; } break;
        case 'stuff': { const q = Math.min(1, p * 1.6); sx *= 1 + 0.13 * q; sy *= 1 - 0.03 * q; mopen = p < 0.6 && Math.floor(t * 8) % 2 === 0; em = 'happy'; aL = -60; aR = 60; if (p < 0.5 && Math.random() < 0.2) { const K = META.k * PS; spawn('seed', walkX + 60, 255 + (META.fy + 14) * K); } } break;
        case 'wash': aL = -115 + Math.sin(t * 12) * 22; aR = 115 - Math.sin(t * 12) * 22; em = 'closed'; rot = Math.sin(t * 12) * 3; break;
        case 'freeze': sx = 1; sy = 1; em = 'wow'; aL = aR = 0; if (!act.once) { act.once = 1; spawn('text', walkX + 40, 190, '！'); } break;
        case 'preen': rot = -16 + Math.sin(t * 14) * 5; em = 'closed'; aL = 60; if (Math.random() < 0.06) spawn('feather', walkX - 20, 215); break;
        case 'bob': y = -Math.abs(Math.sin(t * 12)) * 5; rot = Math.sin(t * 12) * 4; em = 'happy'; break;
        case 'sing': mopen = Math.sin(t * 10) > 0; em = 'happy'; rot = Math.sin(t * 4) * 5; if (Math.random() < 0.06) spawn('note', walkX + (Math.random() - 0.5) * 60, 195); break;
        case 'flutter': aL = 90 + Math.sin(t * 30) * 50; aR = -aL; y = -Math.abs(Math.sin(p * Math.PI * 2)) * 14; flap = Math.sin(t * 40) * 30; wag = true; em = 'happy'; break;
        case 'standup': { const q = Math.sin(Math.PI * Math.min(1, p * 1.1)); sy *= 1 + 0.16 * q; sx *= 1 - 0.05 * q; aL = 70 * q; aR = -70 * q; look = Math.sin(t * 2.5) * 5; y = -4 * q; em = 'open'; } break;
        case 'backscratch': rot = Math.sin(t * 6) * 9; y = -Math.abs(Math.sin(t * 6)) * 3; em = 'closed'; mopen = true; aL = 30; aR = -30; break;
        /* issue 197 天氣動作 */
        case 'shelter': { const q = Math.min(1, p * 4) * (p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1); sy *= 1 - 0.06 * q; em = p > 0.4 && p < 0.55 ? 'closed' : 'open'; look = Math.sin(t * 1.2) * 3; if (BIRDS.includes(P.habit)) { aL = 150 * q; aR = -aL; flap = 0; } else { aL = -20 * q; aR = 20 * q; } if (!hasProp('bed') && Math.random() < 0.08) spawn('drop', walkX + (Math.random() - 0.5) * 50, 196); } break;
        case 'shakedry': { const k = P.habit === 'cat' || P.habit === 'leopardcat' ? 13 : 8; rot = Math.sin(t * 42) * k * (1 - p * 0.4); em = 'closed'; if (Math.random() < 0.45) spawn('drop', walkX + (Math.random() - 0.5) * 60, 215); } break;
        case 'wrinkle': em = 'closed'; sy *= 0.95; if (p > 0.45) { rot = Math.sin(t * 40) * 6; if (Math.random() < 0.2) spawn('dust', walkX + (Math.random() - 0.5) * 50, 225); } if (!act.once) { act.once = 1; spawn('text', walkX + 40, 190, '嗯…'); } break;
        case 'gazeout': look = -4 + Math.sin(t * 0.9) * 2; rot = -3; sy *= 0.97; em = p > 0.45 && p < 0.55 ? 'closed' : 'open'; break;
        case 'snowsniff': if (Math.random() < 0.06) spawn('flake', walkX + 30, 250);
        // falls through
        case 'sniff': { const sd = act.face === -1 ? -1 : 1; look = Math.sin(t * 8) * 2 + sd * 3; rot = 7 * sd; em = 'open'; } break;
        case 'stalk': { const q = Math.min(1, p * 4) * (p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1); sy *= 1 - 0.18 * q; sx *= 1 + 0.08 * q; if (act.to == null) act.to = Math.max(110, Math.min(270, walkX + (walkX > 200 ? -60 : 60))); walkX = act.from + (act.to - act.from) * ease(p); em = 'open'; look = (act.to > act.from ? 1 : -1) * 4; aL = -20 * q; aR = 20 * q; } break;
        case 'snowpounce':
        case 'pounce': if (p < 0.4) { sy *= 1 - 0.15 * Math.sin(((p / 0.4) * Math.PI) / 2); em = 'wow'; } else { const u = (p - 0.4) / 0.6; y = -Math.sin(Math.PI * u) * 32; sx *= 1 + 0.08 * Math.sin(Math.PI * u); if (LEG) { const q = Math.sin(Math.PI * u); lL = lR = 0.75 * q; aL = 22 * q; aR = -22 * q; } else { aL = -70; aR = 70; } em = 'happy'; } break;
        case 'curl': { piv = true; const q = p < 0.25 ? ease(p / 0.25) : p > 0.85 ? 1 - ease((p - 0.85) / 0.15) : 1; sy *= 1 - 0.25 * q; sx *= 1 - 0.08 * q; aL = -80 * q; aR = 80 * q; em = 'closed'; rot = p > 0.3 && p < 0.8 ? ((p - 0.3) / 0.5) * 360 : 0; } break;
        case 'dig': aL = -40 + Math.sin(t * 18) * 40; aR = 40 + Math.sin(t * 18 + Math.PI) * 40; rot = 10; y = 2; em = 'closed'; if (Math.random() < 0.3) spawn('dust', walkX + (Math.random() - 0.5) * 40, 250); break;
        case 'tongue': mopen = true; em = 'happy'; rot = -4; if (p > 0.15 && !act.once) { act.once = 1; const K = META.k * PS; spawn('tongue', walkX + 4, 255 + (META.fy + 20) * K); } break;
        case 'tailflick': wag = true; rot = Math.sin(t * 12) * 3; em = 'happy'; flap = Math.sin(t * 20) * 15; break;
        case 'callout': mopen = Math.sin(t * 16) > 0; rot = -6; em = 'open'; flap = Math.sin(t * 25) * 20; break;
        case 'hopping': if (act.to == null) act.to = Math.max(110, Math.min(270, walkX + (Math.random() < 0.5 ? -70 : 70))); walkX = act.from + (act.to - act.from) * p; y = -Math.abs(Math.sin(p * Math.PI * 5)) * 12; em = 'happy'; break;
        case 'scratchhead': aR = -150 + Math.sin(t * 20) * 15; rot = -6; em = 'open'; if (!act.once) { act.once = 1; spawn('text', walkX - 40, 195, '？'); } break;
        case 'swing': rot = Math.sin(p * Math.PI * 4) * 20 * (1 - p * 0.3); y = -Math.abs(Math.sin(p * Math.PI * 4)) * 6; aL = 140; aR = -140; em = 'happy'; mopen = true; break;
        case 'pick': aL = -60 + Math.sin(t * 14) * 20; aR = 60 - Math.sin(t * 14 + 1) * 20; cL = cR = 0.32; em = 'closed'; rot = Math.sin(t * 3) * 3; break;
        case 'graze': { const q = Math.sin(Math.PI * Math.min(1, p * 1.05)); rot = 16 * q; y = 4 * q; mopen = q > 0.5 && Math.floor(t * 6) % 2 === 0; em = 'closed'; } break;
        case 'prance': { const J = jumpS(p, 22, 3); y = J.y; sx *= J.sx; sy *= J.sy; } em = 'happy'; break;
        case 'earflick': look = Math.sin(t * 10) * 3; rot = Math.sin(t * 10) * 3; em = 'open'; break;
        case 'look': look = Math.sin(p * Math.PI * 2) * 5; rot = Math.sin(p * Math.PI * 2) * 4; break;
        case 'wag': wag = true; em = 'happy'; break;
        /* issue 174-B 帶出門走過去：App 移動整個舞台，這裡原地走（或跑）並慢慢回到中間 */
        case 'goto': case 'gorun': { const s1 = Math.sin(t * (n === 'gorun' ? 24 : 12)); walkX = act.from + (act.to - act.from) * e; y = -Math.abs(s1) * (n === 'gorun' ? 7 : 3); em = n === 'gorun' ? 'happy' : 'open'; wag = n === 'gorun'; if (n === 'gorun' && Math.random() < 0.2) spawn('dust', walkX - act.face * 30, 252); } break;
        case 'walk': { const dir = act.to > act.from ? 1 : -1, s1 = Math.sin(p * Math.PI * 6); walkX = act.from + (act.to - act.from) * e; y = -Math.abs(s1) * 4; rot = s1 * 3 + dir * 3; aL = s1 * 20; aR = -aL; look = dir * 4; fL = Math.max(0, s1) * 6; fR = Math.max(0, -s1) * 6; } break;
        case 'tuck': { const s1 = Math.sin(p * Math.PI * 5); walkX = act.from + (act.to - act.from) * e; y = -Math.abs(s1) * 2; } break;
        case 'puff': y = p < 0.18 ? -Math.sin((p / 0.18) * Math.PI) * 16 : Math.sin(t * 40) * 0.6; sy *= 1.07; em = 'wow'; if (p < 0.05 && !act.once) { act.once = 1; spawn('text', walkX + 30, 185, '！'); } break;
        case 'run': { const dir = act.to > act.from ? 1 : -1, s1 = Math.sin(p * Math.PI * 12); walkX = act.from + (act.to - act.from) * e; y = -Math.abs(s1) * 9; rot = dir * 8 + s1 * 2; sy *= 1 - 0.04 * Math.abs(s1); aL = s1 * 40; aR = -aL; look = dir * 5; em = 'happy'; wag = true; fL = Math.max(0, s1) * 8; fR = Math.max(0, -s1) * 8; if (Math.random() < 0.25) spawn('dust', walkX - dir * 30, 252); } break;
        case 'hop': { const J = jumpS(p, 30); y = J.y; sx *= J.sx; sy *= J.sy; if (LEG) { const q = Math.min(1, -J.y / 8); lL = lR = 0.5 * q; aL = 12 * q; aR = -12 * q; } else { aL = 40; aR = -40; } } flap = Math.sin(t * 30) * 25; break;
        case 'stretch': sy *= 1 + 0.12 * Math.sin(Math.PI * p); sx *= 1 - 0.06 * Math.sin(Math.PI * p); aL = 150 * Math.sin(Math.PI * p); aR = -aL; if (p > 0.25 && p < 0.75) em = 'closed'; break;
        case 'yawn': sy *= 1 + 0.08 * Math.sin(Math.PI * p); if (p > 0.2 && p < 0.8) { em = 'closed'; mopen = true; } break;
        case 'wave': aR = -120 + Math.sin(t * 14) * 25; mopen = p > 0.2 && p < 0.8; em = p > 0.3 ? 'happy' : 'open'; rot = -3; break;
        case 'dance': walkX = act.from + Math.sin(p * Math.PI * 4) * 18; y = -Math.abs(Math.sin(p * Math.PI * 8)) * 8; aL = 70 + Math.sin(t * 10) * 40; aR = -70 - Math.sin(t * 10) * 40; em = 'happy'; mopen = true; wag = true; rot = Math.sin(p * Math.PI * 8) * 6; flap = Math.sin(t * 25) * 20; if (Math.random() < 0.05) spawn('note', walkX + (Math.random() - 0.5) * 60, 195); break;
        case 'rumble': sy *= 1 - 0.05 * Math.abs(Math.sin(p * Math.PI * 6)); em = 'open'; rot = Math.sin(p * Math.PI * 6) * 2; if (Math.random() < 0.03) spawn('sweat', walkX + 26, 205); break;
        case 'shake': rot = Math.sin(t * 40) * 8; em = 'closed'; if (Math.random() < 0.3) spawn(t < wetUntil ? 'drop' : 'dust', walkX + (Math.random() - 0.5) * 50, 225); break;
        /* 手指互動：摸頭、搔癢、擊掌、餵食用正面坐姿；洗澡、玩球用側面圖（act.pose、act.face、act.gait）；結束時設 act.done */
        case 'pat': {
          // 摸頭：手指在頭頂來回撫摸，摸著時瞇眼、身體放鬆往手的方向靠、耳朵往兩邊貼；放開就坐正
          const T = t - act.t0, g = act.g, K = META.k * PS, dt = Math.min(0.05, t - (g.lt || t)); g.lt = t;
          if (g.ok && t - g.ok > 1.2) g.touch = false; /* 摸夠了：再過一下自己收手坐正、結束 */
          g.ie = (g.ie || 0) + ((g.touch ? 1 : 0) - (g.ie || 0)) * Math.min(1, dt * 5);
          const ie = ease(g.ie), headTop = 255 + META.top * K, faceY = 255 + META.fy * K, hw = META.hw * K;
          g.sq = Math.max(0, (g.sq || 0) - dt * 2.5);
          let pressing = false;
          if (g.touch && fin) {
            const on = Math.abs(fin.x - walkX - HX) < hw && fin.y > headTop - 55 && fin.y < faceY + 8;
            const mv = g.px == null ? 0 : Math.abs(fin.x - g.px) + Math.abs(fin.y - g.py) * 0.5;
            if (on) {
              pressing = mv > 0.6; g.trav = (g.trav || 0) + mv;
              if (g.trav > 32) {
                g.trav = 0; g.n = (g.n || 0) + 1; g.sq = 1; buzz('light'); spawn('heart', walkX + HX + (Math.random() - 0.5) * 30, headTop - 12);
                if (g.n % 3 === 1) (own({ cat: SND.purr, dog: SND.pant }, P.habit) || SND.chirp)();
                if (g.n === 6) { g.ok = t; for (let i = 0; i < 3; i++) spawn('heart', walkX + HX - 18 + i * 18, headTop - 6); post({ type: 'interacted', kind: 'pat' }); }
              }
            }
            g.lean = (g.lean || 0) + (Math.max(-1, Math.min(1, (fin.x - walkX - HX) / hw)) - (g.lean || 0)) * Math.min(1, dt * 6);
            hand('pat', fin.x, on ? headTop + 8 : fin.y, Math.max(-14, Math.min(14, (fin.x - (g.px ?? fin.x)) * -2)), 1);
            g.px = fin.x; g.py = fin.y;
          } else { g.px = g.py = null; g.lean = (g.lean || 0) * (1 - Math.min(1, dt * 4)); }
          rot = (g.lean || 0) * 7 * ie; y = 1.5 * ie;
          sy *= 1 - 0.05 * ie - 0.05 * g.sq; sx *= 1 + 0.03 * ie + 0.03 * g.sq;
          em = g.n ? 'happy' : ie > 0.5 ? 'closed' : 'open'; earA = 22 * Math.max(ie * 0.7, g.sq);
          wag = !!g.n; aL = aR = 0;
          const hf = $('hf'); if (hf) hf.setAttribute('transform', `scale(1,${pressing ? 0.88 : 1})`);
          if (!g.touch && ((g.ever && g.ie < 0.03) || (!g.ever && T > 8))) act.done = true;
        } break;
        case 'tickle': {
          // 搔癢：手指在肚子上快速搓，搓得夠快就笑得扭來扭去、歪向一邊、腳亂踢；停下來或放開就坐正
          const T = t - act.t0, g = act.g, dt = Math.min(0.05, t - (g.lt || t)); g.lt = t;
          if (g.ok && t - g.ok > 1.5) g.touch = false; /* 笑過了：再扭一下就停、結束 */
          if (!g.side) g.side = Math.random() < 0.5 ? -1 : 1;
          if (g.touch && fin) { if (g.px != null) g.en = Math.min(1.4, (g.en || 0) + Math.hypot(fin.x - g.px, fin.y - g.py) / 110); g.px = fin.x; g.py = fin.y; } else g.px = g.py = null;
          g.en = Math.max(0, (g.en || 0) - dt * 0.9);
          g.rolled = g.rolled ? g.touch || g.en > 0.12 : g.en > 0.3;
          g.inn = (g.inn || 0) + ((g.rolled ? 1 : 0) - (g.inn || 0)) * Math.min(1, dt * 6);
          const inn = ease(g.inn), kick = RM ? 0 : Math.min(1, g.en);
          if (g.en > 0.45 && t > (g.gt || 0)) { g.gt = t + 1.3; SND.giggle(); if (!g.said) { g.said = 1; g.ok = t; spawn('text', walkX - g.side * 50, 200, BIRDS.includes(P.habit) ? '啾啾！' : '嘻嘻'); post({ type: 'interacted', kind: 'tickle' }); } }
          if (g.touch && fin) hand('poke', fin.x, fin.y, 0, 1);
          if (BIRDS.includes(P.habit)) {
            /* 鳥：原地拍翅膀、跳一跳 */
            y = -(RM ? 0 : Math.abs(Math.sin(T * 9)) * 14 * Math.min(1, g.en));
            const fl = Math.sin(t * 40) * 35 * Math.min(1, g.en * 2); aL = 60 + fl; aR = -60 - fl; flap = fl;
            em = g.en > 0.2 ? 'happy' : 'open'; mopen = g.en > 0.3;
            if (!RM && g.en > 0.4 && Math.random() < 0.08) spawn('feather', walkX + (Math.random() - 0.5) * 30, 225 + y);
          } else {
            const w = Math.sin(T * 26);
            rot = w * 6 * kick + g.side * 16 * inn; y = -Math.abs(Math.sin(T * 13)) * 5 * kick;
            sx *= 1 + 0.04 * kick * w; sy *= 1 - 0.05 * inn;
            if (LEG) { /* 落地前腳：兩隻腳輪流往上踢（踩腳踏車），不往內交叉 */ const s1 = Math.sin(T * 20); lL = (0.35 + Math.max(0, s1) * 0.5) * kick; lR = (0.35 + Math.max(0, -s1) * 0.5) * kick; aL = (18 + s1 * 14) * kick; aR = -(18 - s1 * 14) * kick; } else { aL = -50 - Math.sin(T * 20) * 35 * kick; aR = 50 + Math.sin(T * 20 + 1) * 35 * kick; }
            fL = Math.max(0, Math.sin(T * 22)) * 8 * kick; fR = Math.max(0, -Math.sin(T * 22)) * 8 * kick;
            em = g.en > 0.2 ? 'happy' : 'open'; mopen = g.en > 0.3; wag = g.en > 0.2;
          }
          if (!g.touch && ((g.ever && g.inn < 0.03 && g.en < 0.05) || (!g.ever && T > 8))) act.done = true;
        } break;
        case 'five': {
          // 擊掌：坐高一點、舉起前腳（鳥舉翅膀），點到掌心就擊掌，擊到就放下結束；4.5 秒沒點就放下
          const g = act.g, K = META.k * PS;
          if (g.ph == null) { g.ph = 'up'; g.t1 = t; g.hits = 0; g.th = 0; }
          const T = t - g.t1, TH = [-125, -100, -150][g.hits % 3];
          g.th += (TH - g.th) * 0.12;
          let inn = 1;
          if (g.ph === 'up') { inn = ease(Math.min(1, (t - act.t0) / 0.5)); if (T > 4.5) { g.ph = 'down'; g.t1 = t; if (!g.hits) say('沒擊到…下次再來！'); } }
          else if (g.ph === 'hit') { if (T > 0.55) { g.ph = 'down'; g.t1 = t; } }
          else { inn = 1 - ease(Math.min(1, T / 0.5)); if (T > 0.5) act.done = true; }
          const eye = g.ph === 'hit' || (g.ph === 'down' && g.hits) ? 'happy' : 'open';
          y = -[6, 2, 11][g.hits % 3] * inn; sy *= 1 + 0.05 * inn; rot = -4 * inn;
          aR = (g.th + (g.ph === 'up' && !RM ? Math.sin(t * 6) * 5 : 0)) * inn; aL = 10 * inn; cR = 0.001; /* 擊掌：舉高的前腳不自動縮短，掌心要舉得夠高 */
          if (g.ph === 'hit') { const q = Math.min(1, T / 0.2); sy *= 1 - 0.05 * Math.sin(Math.PI * q); mopen = true; }
          /* 掌心：舉起那隻前腳（翅膀）的最上緣（上一格畫好的位置） */
          const el = R.ar, wb = el && el.getBoundingClientRect();
          if (LV.on) { const pw = LV.paw; g.tgx = walkX + LV.side * pw.x; g.tgy = 255 - pw.y; }
          else if (wb && wb.width > 0) { const tip = clientToStage(wb.left + wb.width / 2, wb.top + Math.min(8, wb.height * 0.2)); g.tgx = tip.x; g.tgy = tip.y; }
          else { g.tgx = walkX + META.hw * K * 0.8; g.tgy = 255 + META.top * K; }
          g.ready = g.ph === 'up' && inn > 0.85;
          if (fin && g.touch) hand('open', fin.x, fin.y);
          else if (g.tap && t - g.tap.t < 0.35) { const q = g.tap.hit ? 1 : 0; hand('open', g.tap.x + (g.tgx - g.tap.x) * q, g.tap.y + (g.tgy - g.tap.y) * q, 0, 1, 1 - (t - g.tap.t) / 0.35); }
          em = eye; wag = eye === 'happy';
        } break;
        case 'feed': {
          // 餵食：把食物拖到嘴邊，碰到就咬一口，三口吃完；食物在旁邊搆不到時走過去（走路時轉側面，到了再坐下）
          const g = act.g, K = META.k * PS, mx = walkX + (LV.on && LV.at ? LV.at.eyeX : 0), my = LV.on ? 255 + (META.fy + META.hw * 0.4) * K : 255 + (META.fy + 16) * K; g.mx = mx; g.my = my;
          if (g.fx == null) { const d0 = walkX > 200 ? -1 : 1; g.fx = walkX + d0 * 110; g.fy = my - 6; g.b = 0; g.last = t; }
          if (g.touch && fin && g.b < 3) { g.fx += (fin.x - g.fx) * 0.5; g.fy += (fin.y - g.fy) * 0.5; g.last = t; }
          const dist = Math.hypot(g.fx - mx, g.fy - my);
          let eye = 'open';
          if (g.b < 3) {
            const near = Math.max(0, 1 - dist / 120);
            look = Math.max(-5, Math.min(5, (g.fx - walkX) / 15)); rot = Math.max(-8, Math.min(8, (g.fx - walkX) / 12)) * near;
            eye = near > 0.25 ? 'wow' : 'open'; mopen = near > 0.55;
            if (dist < 30 && t > (g.cd || 0)) {
              g.b++; g.cd = t + 0.55; g.ct = t; SND.chomp(0); buzz('medium'); for (let i = 0; i < 4; i++) spawn('crumb', g.fx, g.fy + 4);
              if (g.b === 3) { g.tEnd = t; setTimeout(SND.lick, 350); post({ type: 'interacted', kind: 'feed' }); }
            }
            /* 玩家拿過的食物在嘴巴高度附近、但搆不到：走過去（還沒碰過時不動，免得自己吃掉）；起步要差夠遠，免得一直轉身 */
            const step = Math.max(70, Math.min(330, g.fx)) - walkX;
            if (g.ever && Math.abs(g.fy - my) < 60 && dist > 30 && dist < 170 && Math.abs(step) > (g.walking ? 4 : 28)) { g.walking = true; walkX += Math.sign(step) * Math.min(Math.abs(step), 1.2); act.gait = [9, 26]; act.face = step > 0 ? 1 : -1; }
            else { g.walking = false; act.gait = null; }
            if (g.ct && t - g.ct < 0.25) { const q = (t - g.ct) / 0.25; sy *= 1 - 0.06 * Math.sin(Math.PI * q); sx *= 1 + 0.04 * Math.sin(Math.PI * q); mopen = q < 0.5; eye = 'happy'; }
            if (g.b < 3 || t - g.ct < 0.1) held(act.food, g.b, g.fx, g.fy);
            if (!g.touch && t - g.last > 15) { g.tEnd = t; g.b = 3; g.skip = 1; }
          } else {
            const T2 = t - g.tEnd; act.gait = null;
            eye = g.skip ? 'open' : 'happy'; wag = !g.skip; if (!g.skip) mopen = T2 < 1 && Math.floor(t * 8) % 2 === 0;
            if (!g.skip && act.fav && Math.random() < 0.08) spawn('heart', walkX + (Math.random() - 0.5) * 40, 200);
            if (T2 > 1.8) act.done = true;
          }
          act.pose = { eye: g.walking ? 'open' : eye };
          em = eye;
        } break;
        case 'ball': {
          // 玩球：拖著球甩出去（放手時的速度＝力道與方向）→ 球依物理（重力、空氣阻力、彈跳、摩擦與旋轉、滾動阻力）運動 → 寵物追 → 撲上去 → 狗叼回來、貓趴著撥球、其他趴著抱球
          const G = SG(), g = act.g, Gr = 250, ph = BALL_PHY[ballK] || BALL_PHY.tennis, dt = Math.min(0.05, t - (g.lt || t)); g.lt = t;
          if (!g.ph) { g.ph = 'hold'; g.cx = Math.max(150, Math.min(250, walkX)); const d0 = walkX > 200 ? -1 : 1; g.bx = walkX + d0 * 80; g.by = 160; g.ang = 0; g.w = 0; g.sq = 0; act.face = d0; setTimeout(SND.chirp, 300); }
          let bx, by; act.gait = null; act.pose = null;
          g.sq = Math.max(0, g.sq - dt * 8);
          if (g.ph === 'hold') {
            if (g.touch && fin) { const nx = g.bx + (fin.x - g.bx) * 0.6; g.ang += (nx - g.bx) / BALL_R; g.bx = nx; g.by += (Math.min(Gr, fin.y) - g.by) * 0.6; }
            bx = g.bx; by = g.by + (g.touch || RM ? 0 : Math.sin(t * 5) * 5);
            if (Math.abs(bx - walkX) > 10) act.face = bx > walkX ? 1 : -1;
            act.pose = { hr: -18, eye: 'wow', tail: RM ? 0 : Math.sin(t * 16) * 22 }; wag = true;
          } else if (g.ph === 'fly' || g.ph === 'pounce') {
            /* 固定步長（1/240 秒）積分，彈跳與摩擦才穩定 */
            const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
            let hit = 0;
            for (let i = 0; i < n; i++) hit = Math.max(hit, ballStep(g, h, ph));
            if (hit > 90) { g.sq = Math.min(1, hit / 700) * (1 - ph.e * 0.5); if (hit > 140 && ph.e > 0.3) SND.bounce(); }
            /* 撞到寵物：毛很軟，彈回來比較慢；用力打到會嚇一跳 */
            const spd = Math.hypot(g.vx, g.vy), pcx = walkX, pcy = 255 + (G.bt + G.bb) / 2, pr = G.hw * 0.75 + BALL_R;
            if (g.ph === 'fly' && t - g.t1 > 0.3 && (g.by < Gr - 1 || spd > 150)) {
              const dx = g.bx - pcx, dy = g.by - pcy, dd = Math.hypot(dx, dy);
              if (dd > 0 && dd < pr) {
                const nx = dx / dd, ny = dy / dd, vn = g.vx * nx + g.vy * ny;
                if (vn < 0) { g.vx -= 1.35 * vn * nx; g.vy -= 1.35 * vn * ny; g.w *= 0.5; g.bx = pcx + nx * pr; g.by = Math.min(Gr, pcy + ny * pr); if (-vn > 160) { g.bonk = t; SND.chirp(); spawn('text', walkX, 195, '！'); buzz('medium'); } }
              }
            }
            /* 狗：球在空中經過嘴邊、速度不快就接住 */
            const side = g.bx >= walkX ? 1 : -1, mx = walkX + side * (G.hx + G.hr * 1.05), my = 255 + G.hy + G.hr * 0.45;
            if (g.ph === 'fly' && P.habit === 'dog' && g.by < Gr - 8 && spd < 650 && Math.hypot(g.bx - mx, g.by - my) < 22) {
              g.ph = 'play'; g.t1 = t; g.dir = side; act.face = side; for (let i = 0; i < 5; i++) spawn('star', mx, my); SND.chirp(); buzz('medium'); if (petBallFirstCatch(g)) post({ type: 'interacted', kind: 'ball' });
            } else if (g.ph === 'fly') {
              /* 追球：跑向球（球還在飛就開始跑） */
              const tx = g.bx - side * (G.hx + 20), dx = tx - walkX, sp = Math.min(Math.abs(dx), 185 * dt);
              if (t - g.t1 > 0.25 && t - (g.bonk || -9) > 0.6) { walkX += Math.sign(dx) * sp; if (sp > 0.4) act.gait = [16, 40]; }
              act.face = side; em = 'happy'; wag = true; act.pose = { eye: t - (g.bonk || -9) < 0.6 || g.by < Gr - 20 ? 'wow' : 'happy' };
              if (!RM && act.gait && Math.random() < 0.2) spawn('dust', walkX - side * 30, 252);
              /* 球在地上、夠慢、寵物到了：撲上去；滾太久（12 秒）也算停 */
              if ((g.by >= Gr && g.vy === 0 && Math.abs(g.vx) < 45 && Math.abs(dx) < 10) || t - g.t1 > 12) { g.ph = 'pounce'; g.t2 = t; g.px = walkX; g.dir = side; }
            } else {
              const u = (t - g.t2) / 0.5, dir = g.dir; const J = jumpS(Math.min(1, u), 30);
              if (u > 0.6) { g.vx *= 0.5; g.w = g.vx / BALL_R; }
              walkX = g.px + (g.bx - dir * (G.hx + 6) - g.px) * ease(Math.max(0, Math.min(1, (u - 0.22) / 0.6))); y = J.y; sx *= J.sx; sy *= J.sy; act.face = dir;
              act.pose = { tilt: -18 * Math.sin(Math.PI * Math.min(1, u)), legs: [[-60, 0], [-55, 0], [40, 0], [45, 0]], eye: u < 0.5 ? 'wow' : 'happy' };
              if (u >= 1) { g.ph = 'play'; g.t1 = t; g.vx = g.vy = g.w = 0; g.by = Gr; buzz('medium'); if (petBallFirstCatch(g)) post({ type: 'interacted', kind: 'ball' }); }
            }
            bx = g.bx; by = g.by;
          } else if (g.ph === 'rest') {
            /* issue 174：球留在地上等你撿起來再丟；寵物坐著看球、搖尾巴；接到過（做完）一下就結束，沒接到太久沒碰也結束 */
            bx = g.bx; by = Gr; act.face = g.bx > walkX ? 1 : -1;
            act.pose = { eye: 'happy', tail: RM ? 0 : Math.sin(t * 10) * 18 }; wag = true;
            if (petBallIdleEnd(g, t)) { ballX = Math.max(30, Math.min(370, g.bx)); $('ballfx').style.display = 'none'; drawProps(); act.done = true; }
          } else {
            /* 球停在擺設範圍外：不管哪種動物都叼回來（擺設只畫在範圍內） */
            if (g.far == null) g.far = g.bx < 40 || g.bx > 360;
            const u = Math.min(1, (t - g.t1) / (g.far ? 2.2 + Math.abs(g.cx - walkX) / 120 : 2.2)), hb = P.habit, dir = g.dir, cx = g.cx;
            if (hb === 'dog' || g.far) {
              const back = cx - walkX; act.face = Math.abs(back) > 3 ? (back > 0 ? 1 : -1) : act.face; walkX += back * 0.05; if (Math.abs(back) > 6) act.gait = [9, 26];
              /* 叼著的球跟著轉身動畫（faceShown）移到嘴邊，不會瞬間跳到另一側 */
              const mx = walkX + faceShown * (G.hx + G.hr * 1.05), my = 255 + G.hy + G.hr * 0.45;
              if (u < 0.85) { bx = mx; by = my; } else { const v = (u - 0.85) / 0.15; bx = mx; by = my + (Gr - my) * v * v; }
              act.pose = { eye: 'happy', tail: RM ? 0 : Math.sin(t * 16) * 22 }; g.fin = bx;
            } else if (hb === 'cat' || hb === 'leopardcat') {
              const sw = Math.max(0, Math.sin(u * Math.PI * 4)), q = ease(Math.min(1, u * 5)); act.face = dir;
              const legs = lieLegs(q); legs[0] = [-74 * q - 40 * sw, 0];
              act.pose = { lie: q, legs, hdy: G.LH * 0.3 * q, eye: sw > 0.2 ? 'happy' : 'open', tail: -72 * q + (RM ? 0 : Math.sin(t * 6) * 10) };
              const nbx = walkX + dir * (G.hx + G.hr * 1.5 + sw * 10 + u * 8); g.ang += (nbx - (g.fin ?? nbx)) / BALL_R; bx = nbx; by = Gr - sw * 6; g.fin = bx;
            } else {
              const q = ease(Math.min(1, u * 5)); act.face = dir;
              act.pose = { lie: q, legs: lieLegs(q), hdy: G.LH * 0.6 * q, hr: 10 * q, eye: 'happy', tail: -72 * q + (RM ? 0 : Math.sin(t * 8) * 12) };
              bx = walkX + dir * (G.hx + G.hr * 0.6); by = Gr - 2; if (Math.random() < 0.05) spawn('heart', walkX + dir * G.hx, 200); g.fin = bx;
            }
            g.bx = bx; g.by = by;
            /* 玩完：球放在地上（擺設範圍內）等再丟 */
            if (u >= 1) { g.ph = 'rest'; g.tr = t; g.bx = Math.max(30, Math.min(370, g.fin ?? walkX + 20)); g.by = Gr; bx = g.bx; by = Gr; if (!g.hinted && !g.caught) { g.hinted = true; post({ type: 'hint', text: '撿起球再丟一次' }); } }
          }
          if (!act.done) drawBall(bx, by, g.ang, g.ph === 'fly' || g.ph === 'pounce' ? g.sq : 0, Gr);
        } break;
        case 'bath': {
          // 洗澡：拿海綿在身上搓，搓過的地方長出泡沫；全身都是泡沫就甩水 → 香香亮晶晶（貓不喜歡水：耳朵往後貼）
          const G = SG(), dir = faceOf(act), g = act.g, catL = P.habit === 'cat' || P.habit === 'leopardcat';
          if (!g.cells) { g.cells = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) g.cells.push({ x: (-0.72 + i * 0.36) * G.hw, y: G.bt + (j ? 0.78 : 0.22) * (G.bb - G.bt), c: 0 }); g.sx = walkX + dir * 110; g.sy = 255 + G.bt - 40; g.ph = 'scrub'; g.last = t; }
          const cov = g.cells.reduce((s, c) => s + c.c, 0) / g.cells.length;
          if (g.ph === 'scrub') {
            /* 12 秒沒碰海綿就自己結束（不用再按一次按鈕） */
            if (g.touch) g.last = t; else if (t - g.last > 12) { act.done = true; break; }
            if (g.touch && fin) {
              const nx = g.sx + (fin.x - g.sx) * 0.5, ny = g.sy + (fin.y - g.sy) * 0.5, mv = Math.hypot(nx - g.sx, ny - g.sy); g.sx = nx; g.sy = ny;
              let on = false;
              for (const c of g.cells) if (Math.hypot(walkX + dir * c.x - g.sx, 255 + c.y - g.sy) < G.hw * 0.4) { c.c = Math.min(1, c.c + mv / 40); on = true; }
              if (on && Math.random() < Math.min(0.8, mv / 8)) spawn('bubble', g.sx + (Math.random() - 0.5) * 20, g.sy + (Math.random() - 0.5) * 12);
              if (on && mv > 2 && t > (g.bs || 0)) { g.bs = t + 0.35; const f = 900 + Math.random() * 700; tone(f, f * 1.6, 0.06, 'sine', 0.06); }
            }
            hand('sponge', g.sx, g.sy, g.touch && fin && !RM ? Math.sin(t * 20) * 10 : 0, dir);
            act.pose = { eye: catL ? 'sad' : cov > 0 ? 'closed' : 'open', ears: catL ? -32 : -8, hr: 6 };
            if (g.cells.every((c) => c.c >= 1)) { g.ph = 'shake'; g.t1 = t; SND.splash(); buzz('success'); post({ type: 'interacted', kind: 'bath' }); }
          } else if (g.ph === 'shake') {
            const T = t - g.t1; for (const c of g.cells) c.c = Math.max(0, 1 - T / 0.6);
            act.pose = { tilt: RM ? 0 : Math.sin(t * 42) * 8, eye: 'closed', ears: RM ? 0 : Math.sin(t * 42) * 20 }; if (Math.random() < 0.6) spawn('drop', walkX, 255 + (G.bt + G.bb) / 2);
            if (T < 0.5) hand('sponge', g.sx + dir * 200 * ease(T / 0.5), g.sy - 30 * ease(T / 0.5), 0, dir);
            if (T > 1.1) { g.ph = 'shine'; g.t1 = t; }
          } else {
            act.pose = { eye: 'happy', tail: RM ? 0 : Math.sin(t * 14) * 18 }; wag = true; if (Math.random() < 0.25) spawn('sparkle', walkX + (Math.random() - 0.5) * 2 * G.hw, 200 + Math.random() * 45);
            if (t - g.t1 > 1.2) { act.done = true; say('洗香香了！（互動不影響狀態；乾淨度要靠待辦清空喔）'); }
          }
          drawFoam(g.cells, dir);
        } break;
        /* 狀態的對應動作 */
        case 'lick': { const bd = hasProp('bowl') && walkX > petPropX(B, 'bowl') ? -1 : 1; look = bd * 5; rot = bd * 4; mopen = p > 0.25 && p < 0.85 && Math.sin(t * 14) > 0.2; if (p > 0.5 && !act.once) { act.once = 1; spawn('drop', walkX + 6, 230); } } break;
        case 'scratch': aR = 120 + Math.sin(t * 30) * 22; rot = -6 + Math.sin(t * 30) * 1.5; em = 'closed'; if (Math.random() < 0.12) spawn('dust', walkX + 24, 195 + Math.random() * 20); break;
        case 'doze': if (p < 0.78) { const q = ease(p / 0.78); piv = true; rot = 9 * q + Math.sin(t * 2) * 1.5 * q; sy *= 1 - 0.06 * q; y = 2 * q; em = p > 0.12 ? 'closed' : 'open'; aL = aR = 0; } else { const q = (p - 0.78) / 0.22; em = 'wow'; y = -Math.sin(Math.PI * q) * 8; if (!act.once) { act.once = 1; spawn('text', walkX + 46, 170, '！'); } } break;
        case 'sigh': { const q = Math.sin(Math.PI * p); sy *= 1 - 0.09 * q; sx *= 1 + 0.04 * q; aL = -10 * q; aR = 10 * q; em = p > 0.3 && p < 0.8 ? 'closed' : 'open'; if (p > 0.35 && !act.once) { act.once = 1; spawn('text', walkX + 46, 172, '唉～'); } } break;
        case 'kick': { const s1 = Math.sin(t * 9); fR = Math.max(0, s1) * 7; look = 3; rot = 3; y = 1; if (s1 > 0.95 && Math.random() < 0.5) spawn('dust', walkX + 22, 250); } break;
        case 'sprawl': { const q = p < 0.2 ? ease(p / 0.2) : p > 0.85 ? 1 - ease((p - 0.85) / 0.15) : 1; sy *= 1 - 0.1 * q; sx *= 1 + 0.06 * q; em = 'closed'; mopen = true; aL = aR = 0; if (Math.random() < 0.02) spawn('sweat', walkX + 24, 205); } break;
        case 'huddle': sx *= 1 + 0.015 * Math.sin(t * 60); rot = Math.sin(t * 50) * 1.5; sy *= 0.92; em = 'closed'; aL = -30; aR = 30; break;
        case 'shiver': sx *= 1 + 0.025 * Math.sin(t * 70); rot = Math.sin(t * 55) * 2.5; sy *= 0.94; em = 'closed'; aL = -30; aR = 30; if (Math.random() < 0.02) spawn('sweat', walkX + 24, 200); break;
        case 'sneeze': if (p < 0.45) { const q = ease(p / 0.45); piv = true; rot = -9 * q; sy *= 1 + 0.05 * q; em = 'closed'; } else { const q = (p - 0.45) / 0.55; piv = true; rot = 12 * (1 - q) * (q < 0.2 ? q / 0.2 : 1); em = q < 0.3 ? 'closed' : 'open'; mopen = q < 0.25; if (!act.once) { act.once = 1; spawn('text', walkX + 48, 172, '哈啾！'); for (let i = 0; i < 4; i++) spawn('drop', walkX + 10, 230); } } break;
        case 'bounce': { const J = jumpS(p, 16, 3); y = J.y; sx *= J.sx; sy *= J.sy; if (LEG) { const q = Math.min(1, -J.y / 6); lL = lR = 0.45 * q; aL = 14 * q; aR = -14 * q; } else { aL = 60; aR = -60; } } em = 'happy'; wag = true; if (p > 0.5 && !act.once) { act.once = 1; spawn('heart', walkX, 185); } break;
        case 'hum': em = 'happy'; rot = Math.sin(t * 4) * 6; wag = true; mopen = Math.sin(t * 6) > 0.4; if (Math.random() < 0.04) spawn('note', walkX + 24, 195); break;
        case 'spin': { const J = jumpS(p, 18); y = J.y; sy *= J.sy; sx *= J.sx * (p > 0.22 && p < 0.82 ? turnK(Math.cos(((p - 0.22) / 0.6) * Math.PI * 2)) : 1); if (LEG) { const q = Math.min(1, -J.y / 6); lL = lR = 0.5 * q; aL = aR = 0; } else { aL = 90; aR = -90; } } em = 'happy'; break;
        case 'jump': { const J = jumpS(p, 38, 2); y = J.y; sx *= J.sx; sy *= J.sy; } em = 'star'; mopen = true; aL = 130; aR = -130; flap = Math.sin(t * 30) * 25; if (Math.random() < 0.12) spawn('star', walkX + (Math.random() - 0.5) * 70, 190); break;
        case 'evolve': {
          /* 進化：先縮起來蓄力 → 全身發光變成白色剪影，在新舊大小之間越閃越快 → 最亮時換成新外型 → 光散開、星星爆開 → 開心彈一下 */
          const E = petEvolveShape(p, act.evR || 1);
          sx *= E.s * E.sx; sy *= E.s * E.sy; y = E.y; evoGlow = E.glow;
          em = p < 0.2 ? 'wow' : p < 0.62 ? 'closed' : 'happy'; if (p > 0.5 && !stageSwapped) swapStage();
          if (p < 0.5 && Math.random() < 0.25) { const a = Math.random() * Math.PI * 2; spawn('sparkle', walkX + Math.cos(a) * 70, 205 + Math.sin(a) * 45); }
          if (p > 0.62 && Math.random() < 0.06) spawn('star', walkX + (Math.random() - 0.5) * 90, 180);
        } break;
      } else {
        em = { backscratch: 'closed', curl: 'closed', dig: 'closed', pick: 'closed', graze: 'closed', knead: 'closed', groom: 'closed', slowblink: 'closed', flop: 'closed', wash: 'closed', preen: 'closed', freeze: 'wow', headtilt: 'wow', feed: 'happy', tickle: 'happy', five: 'happy', pat: 'love', wag: 'happy', spin: 'happy', dance: 'happy', jump: 'star', evolve: 'happy', bath: 'closed' }[n] || 'open';
        if (n === 'evolve' && p > 0.5 && !stageSwapped) swapStage();
      }
      if (!RM) {
        /* 抬腳：潛行、跳跳走、跳舞左右交替；騰空時兩腳收起 */
        if (n === 'stalk' || n === 'dance' || n === 'hopping') { const s2 = Math.sin(t * (n === 'stalk' ? 7 : 14)); fL = Math.max(0, s2) * 5; fR = Math.max(0, -s2) * 5; }
        if (n === 'thump') fR = Math.max(0, -y) * 0.9;
        if (y < -4 && !fL && !fR) fL = fR = Math.min(7, -y * 0.25);
      }
      /* issue 197 撲雪花落地揚起雪；雪地走路留腳印（幾秒後淡出） */
      if (n === 'snowpounce' && p > 0.9 && !act.once) { act.once = 1; for (let i = 0; i < 7; i++) spawn('flake', walkX + (Math.random() - 0.5) * 40, 248); }
      if (!AR && B.weather === 'snow' && !(SL && SL.indoor) && act.to != null && SIDE_GAIT[n] && t - lastPrint > 0.32) { lastPrint = t; spawn('print', walkX, 256); }
      /* 使用傢俱：坐上去的高度與額外動態、飄出小特效 */
      /* 跑向遠景（變小）或走回前景（變大） */
      if (act.zoom) {
        const e = ease(Math.min(1, p)); furnK = act.zoom[0] + (act.zoom[1] - act.zoom[0]) * e;
        if (act.far) farK = act.far[0] + (act.far[1] - act.far[0]) * e;
        /* 小跑步揚起一點灰塵 */
        if (!RM && t - (act.lastDust || 0) > 0.28) { act.lastDust = t; spawn('dust', walkX - (act.face || 1) * 16 * furnK, 253 + PET_FAR_DY * farK); }
      }
      /* 現畫的動作自己會跳、會轉：舞台的只留圖裡沒有的 */
      if (LV.on && !petLiveKeep(act)) { y = 0; rot = 0; sx = 1; sy = 1; piv = false; }
      const fu = act.fu;
      if (fu) {
        const q = Math.min(1, p * 6) * Math.min(1, (1 - p) * 6);
        /* 用傢俱時維持跟傢俱相稱的大小（走過去時已經縮好；原地使用時才在這裡縮） */
        furnK = petFurnScale(S.stage, ZM) + (1 - petFurnScale(S.stage, ZM)) * (act.zoomed ? 0 : 1 - Math.min(1, p * 6));
        farK = act.zoomed ? 1 : Math.min(1, p * 6);
        const FD = PET_FAR_DY * farK;
        /* 浴缸、搖籃等的前緣蓋在寵物前面 */
        if (!act.front) { act.front = 1; $('furnF').innerHTML = petFurnFrontSvg(act.fk, petPropX(B, act.fk), C); }
        const PX = petPropX(B, act.fk), fa = furnEl(act.fk), FHB = FHab();
        /* 過場：ph＝in 跳上去、mid 使用中、out 跳下來；pm＝使用中的進度；qA＝擺動幅度（跳上去之後才慢慢盪起來）；qS＝坐上去的高度 */
        const TR = act.tr, tt = t - act.t0, D = act.d;
        let ph = 'mid', pe = 0, pm = p;
        if (TR) { pm = Math.max(0, Math.min(1, (tt - TR.ent) / Math.max(0.1, D - TR.ent - TR.ext))); if (tt < TR.ent) { ph = 'in'; pe = tt / TR.ent; } else if (tt > D - TR.ext) { ph = 'out'; pe = Math.min(1, (tt - D + TR.ext) / TR.ext); } }
        const qA = TR ? Math.max(0, Math.min(1, (tt - TR.ent) / 0.35, (D - TR.ext - tt) / 0.35)) : q, qS = TR ? 1 : q;
        act.jump = null;
        /* 基礎動作的跳躍、壓扁是原寸寫的：有專屬編排（滑梯、彈跳床、鞦韆、翹翹板…）時拿掉，其他跟著縮小，免得飛出傢俱 */
        if ((fu.fx && fu.fx !== 'tunnel') || fu.profile) { y = 0; sx = 1; sy = 1; } else y *= furnK;
        /* 站旁邊的：頭和眼睛轉向傢俱 */
        if (fu.spot === 'side') { const sd = PX >= act.from ? 1 : -1; look = look * 0.4 + sd * 4; rot += sd * 2 * q; }
        if (fu.fx === 'slide') {
          /* 溜滑梯：先爬梯子到頂，再沿著滑道溜下來（滑梯固定往右） */
          act.face = 1;
          if (p < 0.3 && FHB.mount === 'fly' && !RM) { /* 鳥：直接飛到滑梯頂端 */ const c = p / 0.3, e = ease(c); walkX = act.from + (PX - 18 - act.from) * e; y += -68 * e - Math.sin(Math.PI * c) * 18; flap = Math.sin(t * 42) * 45; act.jump = c < 0.92 ? { jp: 'air', fly: true, f: c, face: 1 } : null; }
          else if (p < 0.3) { const c = ease(p / 0.3); walkX = act.from + (PX - 28 - act.from) * Math.min(1, c * 2); y += -68 * Math.max(0, c * 2 - 1); }
          else if (p < 0.75) { const c = (p - 0.3) / 0.45, e = c * c; walkX = PX - 18 + 62 * e; y += -68 + 66 * Math.pow(e, 1.5); rot += 22 * (1 - e); if (!RM && Math.random() < 0.15) spawn('sparkle', walkX - 10, 255 + y + FD); }
          else walkX = PX + 44;
        } else if (!RM && act.fk === 'trampoline') {
          /* 彈跳床：跳上床（過場）→ 一下比一下高（落下時網面跟著下陷、身體壓扁，彈起時拉長），最高那下翻一圈 → 跳下床（過場）；幅度依動物（兔子、鹿跳得高，熊、倉鼠跳得低） */
          const MAT = -14, H = [14, 26, 40, 22].map((h) => h * FHB.bounce), CT = 0.24; let dip = 0;
          if (TR && ph !== 'mid') y += MAT;
          else {
            const c = pm * H.length, i = Math.min(H.length - 1, Math.floor(c)), f = c - i;
            if (f < CT) {
              const d = Math.sin((Math.PI * f) / CT); dip = d * (4 + H[i] / 8) * (FHB.mount === 'lumber' ? 1.6 : 1);
              y += MAT + dip; sy *= 1 - 0.22 * d; sx *= 1 + 0.15 * d; em = 'closed';
              if (d > 0.9 && !act['l' + i]) { act['l' + i] = 1; spawn('dust', walkX + 18, 250 + FD); spawn('dust', walkX - 18, 250 + FD); SND.hop(); }
            } else {
              const g = (f - CT) / (1 - CT), st = g < 0.3 ? 1 - g / 0.3 : g > 0.8 ? (g - 0.8) / 0.2 * 0.5 : 0;
              y += MAT - H[i] * 4 * g * (1 - g); sy *= 1 + 0.14 * st; sx *= 1 - 0.08 * st;
              em = g > 0.25 && g < 0.75 ? 'happy' : 'open'; mopen = H[i] > 30 && g > 0.2 && g < 0.8;
              /* 鳥在空中拍翅膀；兔子扭腰（左右翻） */
              if (FHB.mount === 'fly') flap = Math.sin(t * 40) * 40;
              if (FHB.mount === 'hop' && i === 1) act.face = g < 0.5 ? 1 : -1;
              if (i === 2) { piv = true; rot += 360 * ease(Math.min(1, g / 0.85)) * (act.face || 1); }
            }
          }
          furnFx(fa, 'mat', `translateY(${r(dip * 0.8)}px) scaleX(${r((1 - dip * 0.006) * 1000) / 1000})`);
        } else if (act.fk === 'seesaw') {
          /* 翹翹板：坐在靠近的那一端，板子真的翹起來，寵物跟著上下；落到底時壓扁、揚塵 */
          const sd = act.from < PX ? -1 : 1, tau = Math.max(0, t - act.t0 - (TR ? TR.ent : 0)), sw = RM ? 0 : -Math.cos(tau * 2.6), ang = -10 + (sw * 10 * sd * -1 + 10) * qA;
          const rad = (ang * Math.PI) / 180, dx = sd * 38, dy = -4;
          const sx2 = Math.cos(rad) * dx - Math.sin(rad) * dy, sy2 = -16 + Math.sin(rad) * dx + Math.cos(rad) * dy;
          if (TR) { walkX = PX + sx2; y += 1 + sy2; rot += ang * 0.5 * qA; }
          else { const hop = p < 1 / 6 ? Math.sin(p * 6 * Math.PI) * 10 : p > 5 / 6 ? Math.sin((1 - p) * 6 * Math.PI) * 8 : 0; walkX = PX + sx2 * Math.min(1, q * 1.5) + (act.from - PX) * (1 - Math.min(1, q * 1.5)); y += (1 + sy2) * q - hop; rot += ang * 0.5 * q; }
          const low = sy2 > -12;
          if (!RM && low && qA > 0.9) { sy *= 0.92; sx *= 1.05; if (!act.sl) { act.sl = 1; spawn('dust', walkX, 252 + FD); SND.hop(); } } else act.sl = 0;
          if (fa && fa.el) { const bd = fa.el.querySelector('.board'); if (bd) { if (!fa.attr) fa.attr = [bd, bd.getAttribute('transform')]; bd.setAttribute('transform', `rotate(${r(ang * 10) / 10} 0 -16)`); } }
        } else if (fu.fx === 'tunnel') {
          /* 鑽隧道：走路由 goto 負責，在隧道裡被前緣蓋住；出來時抖一抖 */
          const inT = Math.max(0, Math.min(1, (walkX - (PX - 62)) / 18, (PX + 66 - walkX) / 18));
          sy *= 1 - 0.38 * inT; sx *= 1 + 0.08 * inT; y *= 1 - inT;
          if (p > 0.85 && !act.out) { act.out = 1; if (!RM) spawn('dust', walkX + 10, 252 + FD); }
        } else if (!RM && fu.fx === 'sway' && act.fk === 'swing') {
          /* 盪鞦韆：鞦韆座板真的擺動，寵物坐在座板上跟著畫弧線；獼猴盪得高、熊盪得低 */
          const a = Math.sin(t * 2.2) * 0.32 * FHB.bounce * qA;
          walkX = PX - Math.sin(a) * 75; y += (146 + 75 * Math.cos(a) - 255) * qS; rot += (a * 180) / Math.PI;
          furnFx(fa, 'sway', `rotate(${r((a * 180) / Math.PI)}deg)`);
        } else {
          if (!TR && act.fk === 'cattree' && !RM && p < 0.3) {
            /* 貓跳台（減少動態效果時）：一層一層跳上去 */
            const c = p / 0.3, h = c < 0.5 ? 0 : 1, sub = (c - h * 0.5) * 2;
            y += fu.dy * (h * 0.5 + 0.5 * ease(sub)) - Math.sin(Math.PI * sub) * 12;
          } else {
            const up = !TR && fu.dy < -8 && !RM && p < 1 / 6 ? Math.sin(p * 6 * Math.PI) * 10 : 0;
            y += (act.trick && act.trick.kind === 'top' ? act.trick.dy : fu.dy) * qS - up;
          }
          /* 小鼓：站在鼓面上一下一下跳，每次落下鼓面往下壓、「咚」一聲冒音符（熊踩得最用力） */
          if (act.fk === 'drum' && ph === 'mid' && !RM) {
            const N = 5, j = jumpS(pm, 10 * FHB.bounce, N), w2 = (Math.min(0.9999, pm) * N) % 1, idx = Math.floor(Math.min(0.9999, pm) * N);
            y += j.y; sx *= j.sx; sy *= j.sy; em = j.y < -3 ? 'happy' : 'open';
            const dip = w2 > 0.82 ? Math.sin((Math.PI * (w2 - 0.82)) / 0.18) * (FHB.mount === 'lumber' ? 1.6 : 1) : 0;
            y += dip * 2;
            furnFx(fa, null, `translate(0,${r(dip * 1.5)}) scale(${r((1 + 0.04 * dip) * 100) / 100},${r((1 - 0.07 * dip) * 100) / 100})`);
            if (w2 > 0.82 && act.boom !== idx) { act.boom = idx; spawnAt('note', PX + (idx % 2 ? -1 : 1) * (26 + Math.random() * 6), r(255 - 64 * furnK + FD)); spawnAt('text', PX + (idx % 2 ? 1 : -1) * 30, r(255 - 74 * furnK + FD), '咚'); SND.thump ? SND.thump() : SND.hop(); }
          }
          /* 地墊、坐墊、懶骨頭：躺下前先原地轉兩圈 */
          if (!RM && LIEON[act.fk] && ph === 'mid' && pm < 0.22) act.face = Math.floor(pm / 0.055) % 2 ? -1 : 1;
        }
        /* 搖椅、搖籃：寵物跟傢俱繞同一個支點（傢俱底部中心）一起搖，躺著的姿勢也一樣；吊床繞吊點（−52）晃 */
        if (!RM && fu.fx === 'rock') { rockA = Math.sin(t * 2.4) * 6 * qA; rockX = PX; rockY = 254 + FD; furnFx(fa, null, `rotate(${r(rockA)}deg)`); }
        if (!RM && fu.fx === 'sway' && act.fk !== 'swing') { const sa = FHB.mount === 'lumber' ? 1.6 : 1; rockA = Math.sin(t * 2.2) * 8 * sa * qA; rockX = PX; rockY = 202 + FD; if (TR) walkX = PX; furnFx(fa, 'sway', `rotate(${r(Math.sin(t * 2.2) * 8 * sa * qA)}deg)`); }
        if (TR && !(fu.fx === 'sway' || act.fk === 'seesaw' || act.fk === 'swing')) walkX = PX;
        const TK = act.trick;
        act.peek = 0;
        if (TK && TK.kind === 'top' && ph === 'mid' && !RM) {
          /* 在傢俱上面走來走去：走到邊邊停下來往下看；書櫃、桌子走著走著把東西弄掉（掉到地上、揚塵、寵物嚇一跳）；鋼琴每一步都踩出音符 */
          const m = Math.max(0, Math.min(1, (pm - 0.06) / 0.88)), a = m * 2 * Math.PI, vel = Math.cos(a);
          walkX = PX + Math.sin(a) * TK.dx;
          const moving = Math.abs(vel) > 0.3 && TK.dx > 5 && !(act.oops && t - act.oops < 0.9);
          if (moving) { act.face = vel > 0 ? 1 : -1; act.jump = { jp: 'walk', f: m, face: act.face }; } else act.peek = 1;
          if (TK.keys && moving && t - (act.lastKey || 0) > 0.2) { act.lastKey = t; spawnAt('note', walkX + (Math.random() - 0.5) * 24, r(255 + y - 52 * furnK + FD)); SND.chirp(); }
          /* 吉他：踩到哪裡，那裡的弦就震（整把吉他輕輕顫） */
          if (act.fk === 'guitar') furnFx(fa, null, `translate(0,${r(Math.abs(Math.sin(t * 24)) * 0.6 * (moving ? 1 : 0.3))})`);
          if (TK.drop && !act.dropped && m > 0.15 && Math.abs(Math.sin(a)) > 0.97) {
            const sd = Math.sin(a) > 0 ? 1 : -1; act.dropped = 1; act.oops = t;
            spawnFall(TK.drop, PX + sd * (TK.dx + 10), r(255 + TK.dy - 4 + FD), r(252 + FD), sd);
            spawn('text', walkX, r(255 + y - 62 * furnK + FD), '！'); act.face = sd;
          }
          if (act.oops && t - act.oops < 0.9) { em = 'wow'; act.peek = 2; }
          /* 魚缸頂：伸爪撥水 */
          if (act.fk === 'fishtank' && act.peek && t - (act.lastSp || 0) > 0.5) { act.lastSp = t; spawn('drop', walkX + act.face * 8, r(255 + y + 4 + FD)); }
        } else if (INSTR[act.fk] && !TK && !RM) {
          /* 彈吉他、敲鼓、畫畫：往傢俱靠過去，前腳碰到的時候才有反應 */
          const I = INSTR[act.fk], qq = Math.max(0, Math.min(1, p * 5, (1 - p) * 5)), sd = PX >= act.from ? 1 : -1;
          walkX = act.from + sd * I.lean * furnK * qq;
          if (act.fk === 'scratcher') {
            /* 磨爪子：每抓一下掉一點木屑 */
            if (Math.sin(t * 12) > 0.9 && t - (act.lastFx || 0) > 0.2 && qq > 0.6) { act.lastFx = t; spawnAt('crumb', walkX + sd * 20 * furnK, r(252 + FD)); }
          } else if (act.fk === 'easel' && fa && fa.el) {
            /* 畫畫：前腳在畫布上點一下就留下一點顏料（用完收起來） */
            if (!fa.paint) { fa.paint = document.createElementNS('http://www.w3.org/2000/svg', 'g'); fa.el.appendChild(fa.paint); }
            const n = Math.min(DABS.length, Math.floor(Math.max(0, p - 0.18) / 0.1));
            while (fa.paint.childNodes.length < n) { const [dx, dy, c] = DABS[fa.paint.childNodes.length]; fa.paint.insertAdjacentHTML('beforeend', `<circle cx="${dx}" cy="${dy}" r="2.6" fill="${C.art[c]}" opacity=".9"/>`); spawn('sparkle', PX + dx, r(255 + dy * furnK + FD)); }
          }
        } else if (TK && ph === 'mid' && !RM) {
          /* 往傢俱靠過去，前腳才搭得到 */
          walkX = act.from + (PX >= act.from ? 1 : -1) * (TK.kind === 'rear' ? ({ fishtank: 30, wardrobe: 26, floorlamp: 28 }[act.fk] || 18) : 8) * furnK * Math.max(0, Math.min(1, p * 5, (1 - p) * 5));
          /* 站起來探頭、伸前腳：鳥籠的小鳥嚇得掉羽毛、鋼琴冒音符、鐘擺被撥得晃更快 */
          if (TK.keys && t - (act.lastKey || 0) > 0.32) { act.lastKey = t; spawn('note', PX + (Math.random() - 0.5) * 30, r(255 - 70 * furnK + FD)); }
          /* 衣櫃：左門往鉸鏈收（打開），探頭翻衣服時偶爾丟出一件 */
          if (act.fk === 'wardrobe') furnFx(fa, 'door', `scaleX(${r(1 - 0.82 * Math.max(0, Math.min(1, p * 4, (1 - p) * 4)))})`);
          if (act.fk === 'birdcage' && t - (act.lastFx || 0) > 0.6) { act.lastFx = t; spawn('feather', PX + (Math.random() - 0.5) * 20, r(255 - 50 * furnK + FD)); }
          if (act.fk === 'clock' || act.fk === 'globe') furnFx(fa, null, `rotate(${r(Math.sin(t * 9) * 4 * qA)}deg)`);
        }
        /* 沙發、坐墊、懶骨頭這類坐上去會微微凹陷（熊坐下去凹更多） */
        if (!RM && !fu.fx && fu.dy <= -6) { const dk = (FHB.mount === 'lumber' ? 2 : 1) * qA; furnFx(fa, null, `scale(${r((1 + 0.03 * dk) * 100) / 100},${r((1 - 0.06 * dk) * 100) / 100})`); }
        /* 進水：浴缸、戲水池濺起水花；依動物對水的態度 */
        if (WET[act.fk] && !act.splash && (TR ? ph === 'mid' : p > 0.08)) { act.splash = 1; if (!RM) for (let i = 0; i < (FHB.water === 'love' ? 12 : 7); i++) spawn('drop', walkX + (Math.random() - 0.5) * 50, 236 + Math.random() * 10 + FD); SND.hop(); }
        if (WET[act.fk] && ph === 'mid' && !RM) {
          if (FHB.water === 'hate') { em = 'sad'; y -= 5 * qA; if (Math.random() < 0.02) spawn('sweat', walkX + 14, r(255 + y - 40 * furnK + FD)); }
          else if (FHB.water === 'love') { em = 'happy'; wag = true; mopen = true; if (t - (act.lastSp || 0) > 0.35) { act.lastSp = t; for (let i = 0; i < 3; i++) spawn('drop', walkX + (Math.random() - 0.5) * 40, 238 + FD); } }
          else if (FHB.water === 'bathe') { em = 'closed'; flap = Math.sin(t * 40) * 45; if (t - (act.lastSp || 0) > 0.25) { act.lastSp = t; for (let i = 0; i < 2; i++) spawn('drop', walkX + (Math.random() - 0.5) * 50, 236 + FD); } }
        }
        /* 跳上去／跳下來：從旁邊 ax 到座位（上面算好的位置），依動物用不同方式；起跳與騰空用側面圖，落座換回正面 */
        if (TR && ph !== 'mid') {
          const u = ph === 'in' ? pe : 1 - pe, M = MOUNT[TR.st] || MOUNT.bound, tx = walkX, ty = y, gx = TR.ax, c0 = M.crouch, LD = 0.86;
          let jp = 'air';
          if (u < c0) { const c = Math.sin((Math.PI / 2) * (u / c0)); walkX = gx; y = 0; sy = 1 - 0.16 * c; sx = 1 + 0.08 * c; jp = 'crouch'; }
          else if (u < LD) {
            const f = (u - c0) / (LD - c0), hh = M.walk ? M.h : M.h + Math.max(0, -ty) * (M.fly ? 0.2 : 0.35);
            if (M.walk) {
              /* 走進去：鑽帳篷時壓低身體，踩水時一步一步 */
              const e = ease(f); walkX = gx + (tx - gx) * e; y = ty * e - Math.abs(Math.sin(f * Math.PI * 3)) * hh * 0.4; jp = 'walk';
            } else if (M.climb) {
              /* 爬：先走到傢俱邊，再手腳並用往上爬（一頓一頓） */
              const fx = Math.min(1, f * 1.6), fy = Math.max(0, (f - 0.3) / 0.7);
              walkX = gx + (tx - gx) * ease(fx); y = ty * ease(fy) - Math.abs(Math.sin(f * Math.PI * 4)) * hh; jp = fy > 0 ? 'climb' : 'walk';
            } else if (TR.hops) {
              /* 連跳：兔子兩小跳、貓跳台一層一層 */
              const n = TR.hops, i = Math.min(n - 1, Math.floor(f * n)), g = f * n - i;
              walkX = gx + (tx - gx) * ((i + ease(g)) / n); y = ty * ((i + g) / n) - Math.sin(Math.PI * g) * (hh * 0.7);
            } else { const e = M.fly ? f * f * (3 - 2 * f) : ease(f); walkX = gx + (tx - gx) * e; y = ty * e - Math.sin(Math.PI * f) * hh; }
            if (M.walk) { sy = 1 - M.low * Math.min(1, f * 3); sx = 1 + M.low * 0.4 * Math.min(1, f * 3); }
            else { sy = 1 + 0.1 * Math.sin(Math.PI * Math.min(1, f * 2)); sx = 1 - 0.05 * Math.sin(Math.PI * Math.min(1, f * 2)); }
            if (M.fly) flap = Math.sin(t * 42) * 45;
          } else { const l = (u - LD) / (1 - LD), b = Math.sin(Math.PI * l); walkX = tx; y = ty; if (M.walk) { sy = 1 - M.low * (1 - l); sx = 1 + M.low * 0.4 * (1 - l); } else { sy = 1 - (M.heavy ? 0.24 : 0.14) * b; sx = 1 + (M.heavy ? 0.12 : 0.07) * b; } jp = 'land'; }
          rot = 0; piv = false;
          /* 落地揚塵：落在傢俱上一次、跳回地面一次（熊落地重，塵多） */
          if (ph === 'in' && u >= LD && !act.ld1) { act.ld1 = 1; if (!RM && !WET[act.fk]) spawn('dust', walkX, r(255 + y + FD)); if (M.heavy) SND.hop(); }
          if (ph === 'out' && !M.walk && u < Math.max(0.05, c0) && !act.ld2) { act.ld2 = 1; if (!RM) for (let i = 0; i < (M.heavy ? 4 : 2); i++) spawn('dust', walkX + (i - 0.5) * 12, 252 + FD); SND.hop(); }
          if (jp !== 'land') act.jump = { jp, fly: !!M.fly, f: u, face: ph === 'in' ? (PX >= gx ? 1 : -1) : (gx >= PX ? 1 : -1) };
          if (act.jump) act.face = act.jump.face;
        }
        /* 氣球：在旁邊連跳三下，前腳往上搆（靠氣球那隻舉高），最高點碰到繩子氣球晃一下；鳥飛起來拍翅 */
        if (act.fk === 'balloons' && !RM) {
          const j = jumpS(p, 24 * FHB.bounce * furnK + 6, 3), hi = Math.max(0, -j.y) / (24 * FHB.bounce * furnK + 6), sd = PX >= act.from ? 1 : -1;
          y += j.y; sx *= j.sx; sy *= j.sy; walkX = act.from + sd * 14 * furnK * hi;
          act.blHi = hi; act.blSq = j.sy < 0.97 ? 1 - j.sy : 0;
          if (FHB.mount === 'fly') flap = Math.sin(t * 40) * 40 * Math.min(1, hi * 3);
          if (hi > 0.9 && !act['bl' + Math.floor(p * 3)]) { act['bl' + Math.floor(p * 3)] = 1; act.blT = t; }
          const bt = t - (act.blT || -9); furnFx(fa, 'bob', `rotate(${r(Math.sin(bt * 9) * 12 * Math.max(0, 1 - bt / 1.2))}deg)`);
        }
        /* 前緣：跳進去之後才蓋住寵物 */
        const fo = fu.fx === 'tunnel' ? 1 : TR ? (ph === 'mid' ? 1 : Math.max(0, Math.min(1, ((ph === 'in' ? pe : 1 - pe) - (CRAWL[act.fk] ? 0.3 : 0.55)) / 0.3))) : q;
        $('furnF').setAttribute('opacity', r(fo * 100) / 100);
        if (act.front && (!TR || ph === 'mid')) hideShadow = true;
        /* 魚缸：眼睛跟著魚游來游去 */
        if (act.fk === 'fishtank') look = Math.sin(t * 1.6) * 5;
        /* 滑梯：落地揚起一圈灰塵、壓扁一下 */
        if (fu.fx === 'slide' && p > 0.75 && !act.landed) { act.landed = 1; if (!RM) for (let i = 0; i < 5; i++) spawn('dust', walkX + (i - 2) * 8, 252 + FD); spawn('heart', walkX, 220 + FD); }
        if (fu.fx === 'slide' && p > 0.75 && p < 0.85) { const c = (p - 0.75) / 0.1; sy *= 1 - 0.18 * Math.sin(Math.PI * c); sx *= 1 + 0.1 * Math.sin(Math.PI * c); }
        if (fu.spawn && ph === 'mid' && t - (act.lastFx || 0) > 0.8) { act.lastFx = t; spawn(fu.spawn, walkX + (Math.random() - 0.5) * 40 * furnK, r(255 + fu.dy - 110 * furnK + FD)); }
        if (!RM && ph === 'mid') {
          const sd = PX >= act.from ? 1 : -1;
          /* 立燈：撥一下拉繩（晃動）或鳥在燈罩上啄一下，燈就切換亮暗 */
          if (act.fk === 'floorlamp' && fa && fa.el && act.trick) {
            if (Math.sin(t * 9) > 0.95 && t - (act.lastFx || 0) > 0.45) { act.lastFx = t; act.lampOn = !act.lampOn; SND.pat && SND.pat(); }
            const cd = fa.el.querySelector('.cord'), gl = fa.el.querySelector('.glow'), bt = t - (act.lastFx || -9);
            if (cd) { cd.style.transform = `rotate(${r(Math.sin(bt * 12) * 18 * Math.max(0, 1 - bt))}deg)`; fa.cordEl = cd; }
            if (gl) { gl.setAttribute('opacity', act.lampOn ? '0.45' : '0'); fa.glowEl = gl; }
          }
          /* 電風扇：風一陣一陣往寵物吹 */
          if (act.fk === 'fan' && t - (act.lastWd || 0) > 0.3) { act.lastWd = t; spawnWind(PX - sd * 14, r(204 + FD + (Math.random() - 0.5) * 16), -sd); }
          /* 飲水機：舔水時嘴邊濺小水滴 */
          if (act.fk === 'waterer' && t - (act.lastSp || 0) > 0.45) { act.lastSp = t; spawnAt('drop', walkX + sd * 22 * furnK, r(255 - 14 * furnK + FD)); }
          /* 自動餵食器：一開始飼料從出口掉進碗裡；吃的時候嘴邊掉碎屑。野餐墊吃點心也掉碎屑 */
          if (act.fk === 'feeder' && !act.kib) { act.kib = 1; for (let i = 0; i < 5; i++) spawnAt('crumb', PX - 4 + Math.random() * 8, r(255 - 26 * furnK + FD)); SND.chew && SND.chew(); }
          if ((act.fk === 'feeder' || act.fk === 'picnic') && p > 0.2 && t - (act.lastCr || 0) > 0.5) { act.lastCr = t; spawnAt('crumb', walkX + (act.fk === 'picnic' ? (Math.random() - 0.5) * 10 : sd * 20 * furnK), r(255 - 10 * furnK + FD)); }
          /* 玩具箱：翻找時把玩具一個個往外丟（落在箱子兩旁） */
          if (act.fk === 'toybox') { const i = [0.3, 0.55, 0.78].findIndex((v, n) => p > v && !act['ty' + n]); if (i >= 0) { act['ty' + i] = 1; const d = i % 2 ? 1 : -1; spawnFall(['toyball', 'bone', 'toystar'][i], PX + d * 6, r(255 - 34 * furnK + FD), r(254 + FD), d, 40 + Math.random() * 20, -110); SND.hop(); } }
          /* 望遠鏡：被寵物湊上去碰一下會轉，鏡頭前端閃閃發亮（看到星星了） */
          if (act.fk === 'telescope') { const nd = Math.max(0, Math.min(1, (p - 0.2) * 4)) * Math.max(0, Math.min(1, (1 - p) * 4)); furnFx(fa, null, `rotate(${r(-sd * 6 * nd)}deg)`); if (p > 0.35 && t - (act.lastSt || 0) > 0.5) { act.lastSt = t; spawnAt('sparkle', PX + 24 + (Math.random() - 0.5) * 10, r(190 + FD + (Math.random() - 0.5) * 10)); } }
          /* 仙人掌：被扎到往後彈開，身上冒「！」 */
          if (act.fk === 'cactus' && p > 0.35) { const c = Math.min(1, (p - 0.35) / 0.14); walkX = act.from - sd * 18 * furnK * ease(c); y -= Math.sin(Math.PI * c) * 12 * furnK; if (!act.ouch) { act.ouch = 1; spawnAt('text', walkX, r(255 - 70 * furnK + FD), '！'); SND.thump ? SND.thump() : SND.hop(); } }
          /* 懶骨頭：慢慢陷進去，越坐越深（懶骨頭跟著攤開） */
          if (act.fk === 'beanbag') { const k2 = ease(Math.min(1, pm / 0.6)) * qA; y += 6 * k2; furnFx(fa, null, `scale(${r((1 + 0.08 * k2) * 100) / 100},${r((1 - 0.14 * k2) * 100) / 100})`); }
          /* 收音機：跟著節拍一下一下彈、天線晃；寵物點頭 */
          if (act.fk === 'radio') { const bt = Math.abs(Math.sin(t * 6.3)); furnFx(fa, null, `translate(0,${r(-bt * 1.6)}) scale(${r((1 + 0.03 * (1 - bt)) * 100) / 100},${r((1 - 0.04 * (1 - bt)) * 100) / 100})`); }
          /* 長椅：坐著晃腳，左右張望看風景 */
          if (act.fk === 'bench' && pm > 0.1) { const c = Math.sin(t * 5); if (LEG) { lL = Math.max(0, c) * 0.35; lR = Math.max(0, -c) * 0.35; } look = Math.sin(t * 0.9) * 5; act.face = Math.sin(t * 0.9) > 0 ? 1 : -1; }
          /* 海灘傘：被風吹得輕輕晃 */
          if (act.fk === 'parasol') furnFx(fa, null, `rotate(${r(Math.sin(t * 1.7) * 2.2 * qA)}deg)`);
          /* 地墊：躺平後左右翻身打滾（翻過去時身體扁一下） */
          if (act.fk === 'rug' && pm > 0.3 && pm < 0.75) { const c = Math.sin((pm - 0.3) / 0.45 * Math.PI * 3); act.face = c >= 0 ? 1 : -1; sy *= 1 - 0.08 * Math.abs(Math.cos((pm - 0.3) / 0.45 * Math.PI * 3)); em = 'happy'; mopen = true; }
          /* 坐墊：貓科轉完圈後先踩踩（前腳輪流往下壓，坐墊跟著凹），再坐下 */
          if (act.fk === 'cushion' && pm > 0.22 && pm < 0.55 && (P.habit === 'cat' || P.habit === 'leopardcat')) {
            const c = Math.sin(t * 11); if (LEG) { lL = Math.max(0, c) * 0.7; lR = Math.max(0, -c) * 0.7; } else { aL = 20 + Math.max(0, c) * 30; aR = -20 - Math.max(0, -c) * 30; }
            em = 'closed'; furnFx(fa, null, `scale(${r((1 + 0.02 * Math.abs(c)) * 100) / 100},${r((1 - 0.05 * Math.abs(c)) * 100) / 100})`);
          }
        }
      }
      if (p >= 1 || act.done) { if (p >= 1 && n === 'ball') { $('ballfx').style.display = 'none'; drawProps(); } const nx = !act.done && act.next, wasGo = act.goOut, fk = !act.done && act.furn, zoomed = !!act.zoom, usedFu = act.fu && furnK < 0.999, wasWet = act.fu && WET[act.fk], pre = act.pre, usedK = act.fu && act.fk; act = null; idleNext = t + 3; if (wasGo) enterGo(); else if (fk && !pre && !RM && Math.random() < 0.4) { /* 到了先聞一聞 */ play('sniff', 0.9); act.furn = fk; act.pre = true; act.zoom = [furnK, furnK]; act.far = [farK, farK]; if (FUSE[fk] && (FUSE[fk].profile || CRAWL[fk] || (mountable(fk) && !RM))) { act.fside = 1; act.face = petPropX(B, fk) >= walkX ? 1 : -1; } } else if (fk) { useFurn(fk); if (act && act.fu) act.zoomed = zoomed || pre; } else if (usedFu) { /* 用完走回前景、變回原本大小：往離開傢俱的方向走（不停在傢俱正前方），靠邊時往另一邊 */ const UX = usedK ? petPropX(B, usedK) : 200; let aw = walkX < UX ? -1 : 1; if (walkX + aw * 60 < 60 || walkX + aw * 60 > 340) aw = -aw; const to = Math.max(60, Math.min(340, Math.abs(walkX + aw * 60 - UX) < 45 ? UX - aw * 70 : walkX + aw * 60)); play('goto', 0.9); act.to = to; act.face = to < walkX ? -1 : 1; act.zoom = [furnK, 1]; act.far = [farK, 0]; if (wasWet) { act.next = ['shake', 1.2]; wetUntil = t + 4; } else if (Math.random() < 0.5) act.next = ['stretch', 1.4]; } else if (nx) play(nx[0], nx[1]); }
    }
    if (foamOn && !(act && act.n === 'bath')) { foamEl.innerHTML = ''; foamOn = false; }
    /* 病倒：躺著、眼睛轉圈圈（不打呼） */
    if (sleeping && !act) { em = F === 'down' ? 'open' : 'closed'; aL = aR = 0; flap = 0; if (hasProp('bed') && !RM) { if (lieAmt < 0.05 && Math.abs(walkX - BEDX()) > 6 && !tutDemo) { /* 先走到床邊再躺下（不要躺著滑過去） */ const fx0 = walkX; play('goto', Math.max(0.6, Math.abs(BEDX() - fx0) / 70)); act.to = BEDX(); act.face = fx0 > BEDX() ? -1 : 1; } else walkX += (BEDX() - walkX) * 0.02; } if (F !== 'down' && t - lastZ > 1.6) { lastZ = t; spawn('z', walkX + (walkX < 200 ? 30 : -30), 212); SND.snore(); } }
    /* issue 197 睡著時偶爾冒夢泡泡（夢到最愛的食物或球） */
    if (sleeping && !act && F !== 'down' && !AR && t - lastDream > 9) { lastDream = t; spawn('dream', walkX + (walkX < 200 ? 64 : -64), 150, FAV && Math.random() < 0.7 ? FAV : 'ball'); }
    if (em === 'open' && F !== 'down' && t > blinkT) { blinkOn = t + 0.14; blinkT = t + 2 + Math.random() * 3; }
    if (LV.on && !act) { y = 0; rot = 0; sx = 1; sy = 1; }
    const LB = { sx, sy, spin: rot, piv };
    /* 躺：睡覺、病倒、趴著的動作；側面動作：抓癢、撥地板 */
    const an = act ? act.n : '', lie = sleeping && !act ? (F === 'down' ? 'down' : 'sleep') : LIE_ACT[an] && !(act && act.jump) ? an : '', sideAct = SIDE_ACT[an] && !(act && act.jump) ? an : '';
    const gait = (act && (act.fside || act.jump) && [0, 0]) || (act && IA_SIDE[an] && (act.gait || [0, 0])) || (act && IA[an] && act.gait) || (act && ((act.to != null && SIDE_GAIT[an]) || (SIDE_POSE[an] && [0, 0]))) || ((lie || sideAct) && [0, 0]);
    /* 坐姿↔側面的過渡：
       坐↔走（轉身六影格）：依序播 4 張轉身中間格（每格 PET_TURN_SEC 秒），邊轉邊走；走→坐倒著播
       其他（互動、洗澡、玩球、趴下、抓癢）維持：坐→側面 正面先蹲低 0.14 秒 → 換側面從半蹲站起來 0.2 秒；
       側面→坐 後腳坐下、身體往後仰 0.2 秒（趴著的先撐起來 0.3 秒）→ 換正面，坐好時微微回彈 0.22 秒；換圖那一下只交疊 0.06 秒 */
    const wantSide = !!gait, walkGait = !!(act && act.to != null && SIDE_GAIT[an] && !IA[an]);
    if (wantSide !== vWant) {
      vWant = wantSide; vLie = !wantSide && viewSide ? lieAmt : 0; vT0 = viewSide === wantSide ? -9 : t;
      vTurn = !RM && vT0 > 0 && (wantSide ? walkGait : vTurnBack && vLie < 0.05);
      vTurnD = wantSide ? (an === 'goto' || an === 'gorun' ? act.face : walkGait && act.to < act.from ? -1 : 1) : faceShown >= 0 ? 1 : -1;
    }
    if (wantSide) vTurnBack = walkGait;
    const TURN = PET_TURN_FRAMES * PET_TURN_SEC;
    const PRE = vTurn ? 0 : wantSide ? 0.14 : 0.2 + (vLie > 0.05 ? 0.3 : 0), POST = vTurn ? 0 : wantSide ? 0.2 : 0.22, vu = RM ? 99 : t - vT0;
    const turning = vTurn && vu < TURN;
    const showSide = vu < PRE ? !wantSide : wantSide;
    if (showSide !== viewSide) { viewSide = showSide; viewT = t; }
    const postQ = vu >= PRE && vu < PRE + POST ? 1 - (vu - PRE) / POST : 0;
    if (wantSide && vu < PRE) { const q = Math.sin((Math.PI / 2) * (vu / PRE)); sy *= 1 - 0.1 * q; sx *= 1 + 0.06 * q; }
    else if (wantSide && postQ) sy *= 1 - 0.12 * ease(postQ);
    else if (!wantSide && postQ) { const w = 1 - postQ, b = Math.sin(w * Math.PI * 1.5) * (1 - w); sy *= 1 - 0.09 * b; sx *= 1 + 0.05 * b; }
    if (!wantSide && vu < PRE && viewSide) {
      /* 側面坐下：趴著的先撐起來，再後腳折起、以後腳為軸身體往後仰 */
      const G = SG(), d = faceShown >= 0 ? 1 : -1, up = vLie > 0.05 ? 0.3 : 0;
      const lieQ = up ? vLie * (1 - ease(Math.min(1, vu / up))) : 0, sitQ = ease(Math.max(0, Math.min(1, (vu - up) / 0.2)));
      const setL = (i, a, b) => { if (RS.legs[i]) RS.legs[i].setAttribute('transform', `rotate(${r(a)})`); if (RS.knees[i]) RS.knees[i].setAttribute('transform', `rotate(${r(b)})`); };
      const LL = lieLegs(lieQ);
      for (let i = 0; i < 4; i++) { const hind = i >= 2; setL(i, LL[i][0] + (hind ? -58 * sitQ : 0), LL[i][1] + (hind ? 110 * sitQ : 0)); }
      if (RS.hd) RS.hd.setAttribute('transform', `translate(0,${r((G.LH || 0) * lieQ)}) rotate(${r(-8 * sitQ)})`);
      if (RS.tl) RS.tl.setAttribute('transform', `rotate(${r(-72 * lieQ - 25 * sitQ)})`);
      $('ps').setAttribute('transform', `translate(0,${r(lieQ * G.lie + 6 * sitQ)}) rotate(${r(-d * 20 * sitQ)},${r(-d * 0.55 * G.hw)},0) scale(${r(d * SK * 100) / 100},${r(SK * 100) / 100})`);
    }
    const xf = RM ? 1 : Math.min(1, (t - viewT) / 0.06);
    $('pa').style.display = !viewSide || xf < 1 ? '' : 'none'; $('ps').style.display = viewSide || xf < 1 ? '' : 'none';
    $('pa').style.opacity = viewSide ? r(1 - xf) : r(xf); $('ps').style.opacity = viewSide ? r(xf) : r(1 - xf);
    /* 轉身中間格：蓋住正面與側面，依時間換格（朝走的方向鏡像） */
    const tf = turning ? (wantSide ? 1 + Math.min(3, Math.floor(vu / PET_TURN_SEC)) : 4 - Math.min(3, Math.floor(vu / PET_TURN_SEC))) : 0;
    if (tf !== turnShown) { for (let i = 1; i <= 4; i++) { const el = $('pt' + i); if (el) el.style.display = i === tf ? '' : 'none'; } $('pt').style.display = tf ? '' : 'none'; turnShown = tf; }
    if (tf) { $('pa').style.display = 'none'; $('ps').style.display = 'none'; const sc = tf === 1 ? PS : SK; $('pt').setAttribute('transform', `scale(${r(vTurnD * sc * 100) / 100},${r(sc * 100) / 100})`); }
    /* 開始躺下的時間（睡覺、病倒慢慢趴下） */
    if (lie !== lieKey) { lieKey = lie; lieT0 = t; }
    if (gait) {
      /* 沒有眉毛時用眼睛與肢體表達：心情低落夾尾巴、耳朵往後、低頭、走得慢；受驚炸毛、尾巴豎起變粗 */
      const sad = g === 0 || an === 'tuck', fright = an === 'puff';
      const seye = fright ? 'fierce' : em === 'happy' || em === 'love' ? 'happy' : em === 'closed' ? 'closed' : em === 'wow' || em === 'star' ? 'wow' : sad ? 'sad' : 'open';
      /* 炸毛時張嘴哈氣（嚇到的那一下之後） */
      const hissOn = fright && (t - act.t0) / act.d > 0.15;
      if (RS.mh) { RS.mh.style.display = hissOn ? '' : 'none'; RS.mn.style.display = hissOn ? 'none' : ''; }
      for (const m in RS.eyes) if (RS.eyes[m]) RS.eyes[m].style.display = m === seye ? '' : 'none';
      /* 炸毛＝弓身：換成拱背、毛邊的身體與蓬起的尾巴 */
      const arch = fright && RS.ba;
      if (RS.bn) { RS.bn.style.display = arch ? 'none' : ''; if (RS.ba) RS.ba.style.display = arch ? '' : 'none'; }
      if (RS.tp) { RS.tn.style.display = arch ? 'none' : ''; RS.tp.style.display = arch ? '' : 'none'; }
      /* 弓身時四腳打直、踮腳 */
      const stiff = arch ? 1 : 0;
      const earA = sad || fright ? -32 : an === 'run' ? 8 : 0;
      for (const e of [RS.en, RS.ef]) if (e) e.setAttribute('transform', `rotate(${earA})`);
      const dir = act && act.face != null ? act.face : !act || act.to == null ? (walkX < 200 ? 1 : -1) : act.to >= act.from ? 1 : -1, ph = t * gait[0] * (sad ? 0.75 : 1), A = RM ? 0 : gait[1], hopG = P.habit === 'rabbit';
      /* 轉身：0.22 秒內身體左右翻過來（不是瞬間翻面）；剛切到側面時直接面向該方向 */
      if (viewT === t) { faceCur = faceShown = faceFrom = dir; turnT = -9; }
      else if (dir !== faceCur) { faceFrom = faceShown; faceCur = dir; turnT = t; }
      { const u = RM ? 1 : Math.min(1, (t - turnT) / 0.22), k0 = faceFrom + (dir - faceFrom) * ease(u); faceShown = (k0 >= 0 ? 1 : -1) * Math.max(0.12, Math.abs(k0)); if (u >= 1) faceShown = dir; }
      const tk = faceShown;
      $('ps').setAttribute('transform', `scale(${r(tk * sx * SK * 100) / 100},${r(sy * SK * 100) / 100})`); lieAmt = 0;
      /* 大腿依相位前後擺；腳往前收的那半步膝蓋彎起來 */
      RS.legs.forEach((el, i) => { if (!el) return; const pair = hopG ? (i < 2 ? 0 : Math.PI * 0.6) : i === 0 || i === 3 ? 0 : Math.PI; const hindL = i >= 2; el.setAttribute('transform', `rotate(${r(Math.sin(ph + pair) * A + (stiff && hindL ? 12 : 0))})`); const kn = RS.knees[i]; if (kn) kn.setAttribute('transform', `rotate(${r(Math.max(0, -Math.cos(ph + pair)) * A * 1.3 - (stiff && hindL ? 20 : 0))})`); });
      if (RS.hd) RS.hd.setAttribute('transform', `translate(${arch ? 2 : 0},${r((RM ? 0 : Math.sin(ph * 2) * 1.2) + (sad ? 2 : 0) + (arch ? 5 : 0))}) rotate(${sad ? 10 : 0})`);
      const tailBase = fright ? (RS.tp ? 10 : 35) : sad ? -150 : 0, tailWag = RM || sad ? 0 : Math.sin(t * (wag ? 16 : 6)) * (wag ? 20 : 8);
      if (RS.tl) RS.tl.setAttribute('transform', `rotate(${r(tailBase + tailWag)}) scale(${fright && !RS.tp ? 1.35 : sad ? 0.8 : 1})`);
      if (RS.wg) RS.wg.setAttribute('transform', `rotate(${r(RM ? 0 : an === 'hopping' || an === 'run' ? Math.sin(t * 24) * 18 : Math.sin(t * 4) * 4)})`);      const bird = BIRDS.includes(P.habit);
      const QP = act && IA[an] ? act.pose : null;
      RS.legs.forEach((el) => { if (el) el.style.display = (lie || (QP && QP.lie > 0.5)) && bird ? 'none' : ''; });
      const setT = (el, v) => { if (el) el.setAttribute('transform', v); };
      const eyeTo = (m) => { for (const k in RS.eyes) if (RS.eyes[k]) RS.eyes[k].style.display = k === m ? '' : 'none'; };
      if (lie) {
        /* 趴下：肚子貼地，前腳往前平放、後腳收在肚子下，頭靠在前腳上；尾巴放在地上 */
        const q = act ? Math.min(1, (t - act.t0) / act.d) : 0, inn = act ? Math.min(1, q * 6, (1 - q) * 6) : RM ? 1 : ease(Math.min(1, (t - lieT0) / 0.5));
        const syL = 1 + (RM ? 0 : 0.03 * Math.sin((t * 2 * Math.PI) / (lie === 'sleep' || lie === 'down' ? 3.6 : 2.8)));
        const shake = (lie === 'shiver' || lie === 'huddle') && !RM ? Math.sin(t * 70) * 0.025 : 0;
        $('ps').setAttribute('transform', `translate(0,${r((SMETA.lie || 0) * SK * inn)}) scale(${r(tk * (1 + shake) * SK * 100) / 100},${r(syL * SK * 100) / 100})`); lieAmt = inn;
        /* 長腿的鹿前腳也折在胸前（不往前伸） */
        const foldF = P.habit === 'deer';
        if (!bird) RS.legs.forEach((el, i) => { const hind = i >= 2; setT(el, `rotate(${r((hind ? -70 : foldF ? -40 : lie === 'down' ? -84 : -74) * inn)})`); setT(RS.knees[i], `rotate(${r((hind ? 140 : foldF ? 125 : 4) * inn)})`); });
        const LH = SMETA.lieHead || 0;
        let hx = -2, hy = LH, hr = 12, ey = 'closed';
        if (lie === 'down') { hy = LH + 3; hr = 20; ey = 'dizzy'; }
        else if (lie === 'sigh') { hr = 8; ey = q > 0.3 && q < 0.8 ? 'closed' : 'sad'; }
        else if (lie === 'sprawl') { hr = 2; ey = 'closed'; }
        else if (lie === 'shiver' || lie === 'huddle') { hx = -3; hr = 14; if (!RM) hx += Math.sin(t * 60) * 0.6; }
        else if (lie === 'doze') { if (q < 0.78) { const w = q / 0.78; hy = LH * (0.5 + 0.5 * w); hr = 4 + 12 * w + (RM ? 0 : Math.sin(t * 2.6) * 3 * w); ey = q > 0.12 ? 'closed' : 'open'; } else { const w = (q - 0.78) / 0.22; hy = LH * 0.4 - Math.sin(Math.PI * w) * 4; hr = -6; ey = 'wow'; } }
        setT(RS.hd, `translate(${r(hx)},${r(hy * inn)}) rotate(${r(hr * inn)})`);
        eyeTo(ey);
        for (const el of [RS.en, RS.ef]) setT(el, `rotate(${lie === 'doze' && q >= 0.78 ? 6 : -22})`);
        setT(RS.tl, `rotate(${r((bird || P.habit === 'pangolin' ? -8 : -72) * inn + (RM || lie === 'down' ? 0 : Math.sin(t * 1.5) * 4))})`);
        if (RS.wg) setT(RS.wg, 'rotate(0)');
      } else if (QP) {
        /* 互動的姿勢：趴下（lie）、整個身體轉動（tilt，以身體中心或後腳為軸）、腳、頭、眼睛、耳朵、尾巴 */
        const G = SG(), piv = QP.piv === 'hind' ? [-dir * 0.55 * G.hw, 0] : [0, (G.bt + G.bb) / 2];
        if (QP.lie || QP.tilt || QP.dy) $('ps').setAttribute('transform', `translate(0,${r((QP.lie || 0) * G.lie + (QP.dy || 0))}) rotate(${r(dir * (QP.tilt || 0))},${r(piv[0])},${r(piv[1])}) scale(${r(tk * sx * SK * 100) / 100},${r(sy * SK * 100) / 100})`); lieAmt = QP.lie || 0;
        if (QP.legs) QP.legs.forEach(([a, b], i) => { setT(RS.legs[i], `rotate(${r(a)})`); setT(RS.knees[i], `rotate(${r(b)})`); });
        if (QP.hdx != null || QP.hdy != null || QP.hr != null) setT(RS.hd, `translate(${r(QP.hdx || 0)},${r(QP.hdy || 0)}) rotate(${r(QP.hr || 0)})`);
        if (QP.eye) eyeTo(QP.eye);
        if (QP.ears != null) for (const el of [RS.en, RS.ef]) setT(el, `rotate(${r(QP.ears)})`);
        if (QP.tail != null) setT(RS.tl, `rotate(${r(QP.tail)})`);
        if (QP.wing != null && RS.wg) setT(RS.wg, `rotate(${r(QP.wing)})`);
      } else if (sideAct === 'scratch') {
        /* 抓癢：站著，近側後腳往前抬到肚子旁快速抓 */
        const s1 = RM ? 0 : Math.sin(t * 28);
        RS.legs.forEach((el, i) => { setT(el, `rotate(${i === 2 ? r(-58 + s1 * 14) : i === 3 ? 6 : 0})`); setT(RS.knees[i], `rotate(${i === 2 ? r(-36 + s1 * 10) : 0})`); });
        setT(RS.hd, `translate(0,2) rotate(${r(16 + s1 * 2)})`);
        eyeTo('closed');
      } else if (sideAct === 'kick') {
        /* 撥地板：站著低頭，近側前腳一下一下撥地上 */
        const s1 = RM ? 0 : Math.sin(t * 9);
        RS.legs.forEach((el, i) => { setT(el, `rotate(${i === 0 ? r(-10 + s1 * 24) : 0})`); setT(RS.knees[i], `rotate(${i === 0 ? r(Math.max(0, -s1) * 40) : 0})`); });
        setT(RS.hd, `translate(0,4) rotate(18)`);
        eyeTo('sad');
        for (const el of [RS.en, RS.ef]) setT(el, 'rotate(-26)');
        setT(RS.tl, `rotate(-130) scale(.85)`);
        if (!RM && s1 > 0.97 && Math.random() < 0.5) spawn('dust', walkX + dir * 30, 250);
      } else if (act && (act.fside || act.jump)) {
        /* 側面用傢俱：臉朝向傢俱，依動作做側面版本（腳 0＝近側前腳、1＝遠側前腳、2／3＝後腳） */
        const p = Math.min(1, (t - act.t0) / act.d), w = RM ? 0 : 1, L = [[0, 0], [0, 0], [0, 0], [0, 0]];
        let hx = 0, hy = 0, hr = 0, eye = 'open', ears = 0, tail = RM ? 0 : Math.sin(t * 6) * 8, chew = false;
        const J = act.jump;
        if (J) {
          /* 上下傢俱：蹲低蓄力 → 騰空（前腳往前伸、後腳往後蹬；鳥收腳拍翅）→ 爬（前腳輪流往上搆）→ 走到傢俱邊 */
          if (J.jp === 'crouch') { L[0] = L[1] = [12, 24]; L[2] = L[3] = [-38, 76]; hr = 8; hy = 2; tail = -12; }
          else if (J.jp === 'climb') { const c = Math.sin(t * 16) * w; L[0] = [-70 + c * 24, 24]; L[1] = [-70 - c * 24, 24]; L[2] = [c * 22, 30]; L[3] = [-c * 22, 30]; hr = -10; ears = -10; }
          else if (J.jp === 'walk') { const c = Math.sin(t * 12) * 24 * w; L[0] = [c, Math.max(0, -c)]; L[1] = [-c, Math.max(0, c)]; L[2] = [-c, Math.max(0, c)]; L[3] = [c, Math.max(0, -c)]; }
          else if (J.fly) { L[0] = L[1] = L[2] = L[3] = [-30, 60]; hr = -6; tail = 16; }
          else { L[0] = L[1] = [-58, 14]; L[2] = L[3] = [48, 12]; hr = -6; ears = -22; tail = 22; eye = 'happy'; }
          if (RS.wg) setT(RS.wg, `rotate(${J.fly && J.jp !== 'crouch' ? r(Math.sin(t * 42) * 40 * w) : 0})`);
        } else if (act.trick && act.trick.kind !== 'top' && act.fu) {
          /* 站起來探頭（前腳搭在傢俱上、整隻以後腳為軸往上轉）或伸前腳去按、去撥 */
          const q2 = Math.max(0, Math.min(1, p * 5, (1 - p) * 5)), K = act.trick.kind, up = (K === 'rear' ? 38 : 16) * q2 * w;
          L[2] = L[3] = [-10 * q2, 12 * q2];
          if (K === 'rear') {
            const tap = act.fk === 'tv' || act.fk === 'fridge' || act.fk === 'shelf' || act.fk === 'floorlamp';
            L[0] = tap ? [-74 + Math.sin(t * 9) * 14 * w, 18] : [-60 + Math.sin(t * 3) * 4 * w, 30]; L[1] = [-54, 36];
            hr = 20 * q2; ears = 8; tail = Math.sin(t * 5) * 16 * w; eye = p > 0.25 && p < 0.75 && (act.fk === 'fishtank' || act.fk === 'birdcage') ? 'wow' : 'open';
            /* 魚缸：整隻貼在缸壁上，兩隻前腳平貼玻璃、鼻子壓上去，眼睛跟著魚轉 */
            if (act.fk === 'fishtank') { hx = 5 * q2; hr = 10 * q2; L[0] = [-84 + Math.sin(t * 2) * 3 * w, 6]; L[1] = [-78 - Math.sin(t * 2) * 3 * w, 8]; }
          } else {
            const s1 = Math.sin(t * (act.trick.keys ? 11 : 7)) * w;
            L[0] = [-50 + s1 * 18, 36 + s1 * 14]; if (act.trick.keys) L[1] = [-50 - s1 * 18, 36 - s1 * 14];
            hr = 10 * q2; eye = 'happy'; tail = Math.sin(t * 10) * 18 * w;
          }
          const sg = tk >= 0 ? 1 : -1;
          $('ps').setAttribute('transform', `rotate(${r(-up * sg)},${r(-0.55 * (SMETA.hw || 40) * sg * SK)},0) scale(${r(tk * sx * SK * 100) / 100},${r(sy * SK * 100) / 100})`);
        } else if (INSTR[act.fk] && act.fu && !act.trick && !RM) {
          /* 敲鼓：身體微微站起，兩隻前腳輪流往下敲鼓面；彈吉他：近側前腳在琴身上下撥；畫畫：站起來、前腳伸到畫布上點 */
          const q2 = Math.max(0, Math.min(1, p * 5, (1 - p) * 5)), sg = tk >= 0 ? 1 : -1; let up = 0;
          L[2] = L[3] = [-8 * q2, 10 * q2];
          if (act.fk === 'balloons') {
            /* 抓氣球：蹲低蓄力 → 起跳時身體往上仰、兩隻前腳朝氣球伸直、後腳蹬直 → 落地 */
            const hi = act.blHi || 0, sq = Math.min(1, (act.blSq || 0) * 6); up = 55 * hi; L[0] = [-150 * hi - 10 * sq, 10 + 20 * sq]; L[1] = [-135 * hi - 10 * sq, 16 + 20 * sq]; L[2] = L[3] = [30 * hi - 30 * sq, 20 * hi + 60 * sq]; hr = -12 * hi; eye = hi > 0.6 ? 'wow' : 'open'; ears = -14 * hi; tail = 26 * hi;
          } else if (act.fk === 'scratcher') {
            /* 磨爪子：前低後高伸懶腰的姿勢，兩隻前腳輪流往後抓 */
            const c = Math.sin(t * 12); up = -10 * q2; L[0] = [-52 + c * 26, 14]; L[1] = [-52 - c * 26, 14]; L[2] = L[3] = [6 * q2, 4]; hr = 10 * q2; eye = 'closed'; ears = -8; tail = 20 + Math.sin(t * 6) * 10;
          } else { const d = Math.sin(t * 5); up = 32 * q2; L[0] = [-92 + d * 12, 8 + Math.max(0, d) * 16]; L[1] = [-50, 34]; hr = -4 * q2; eye = d > 0.8 ? 'happy' : 'open'; ears = 6; tail = Math.sin(t * 3) * 14; }
          $('ps').setAttribute('transform', `rotate(${r(-up * sg)},${r(-0.55 * (SMETA.hw || 40) * sg * SK)},0) scale(${r(tk * sx * SK * 100) / 100},${r(sy * SK * 100) / 100})`);
        } else if (act.trick && act.peek) {
          /* 在傢俱上面走到邊邊：低頭往下看（弄掉東西時嚇一跳） */
          hx = 4; hy = 4; hr = act.peek === 2 ? 30 : 22 + Math.sin(t * 3) * 4 * w; eye = act.peek === 2 ? 'wow' : 'open'; ears = act.peek === 2 ? -24 : 6; tail = act.peek === 2 ? 26 : Math.sin(t * 4) * 12 * w;
          if (act.fk === 'fishtank') L[0] = [-40 + Math.sin(t * 8) * 20 * w, 50];
        } else if (act.fk === 'slide' && act.fu) {
          /* 溜滑梯：爬梯子時四腳交替，溜下來時前腳往前伸、身體沿滑道傾斜 */
          if (p < 0.3) { const c = Math.sin(t * 14) * 28 * w; L[0] = [c, Math.max(0, -c)]; L[1] = [-c, Math.max(0, c)]; L[2] = [-c, Math.max(0, c)]; L[3] = [c, Math.max(0, -c)]; }
          else if (p < 0.75) { L[0] = L[1] = [-40, 10]; L[2] = L[3] = [-55, 100]; hr = -10; eye = 'happy'; ears = -30; tail = -20; }
          else { eye = 'happy'; tail = Math.sin(t * 16) * 22 * w; }
          $('ps').setAttribute('transform', `rotate(${r(rot)}) scale(${r(tk * sx * SK * 100) / 100},${r(sy * SK * 100) / 100})`);
        } else switch (an) {
          case 'sniff': hx = 3; hy = 3; hr = 14 + Math.sin(t * 12) * 3 * w; ears = 6; break;
          case 'stuff': { hx = 4; hy = 8; hr = 32; eye = 'happy'; chew = Math.sin(t * 9) > 0; tail = Math.sin(t * 14) * 20 * w; break; }
          case 'lick': hx = 4; hy = 8; hr = 32; eye = 'closed'; chew = Math.sin(t * 12) > 0.3; break;
          case 'gazeout': hr = -4 + Math.sin(t * 1.6) * 4 * w; tail = Math.sin(t * 2) * 14 * w; break;
          case 'look': hr = Math.sin(p * Math.PI * 2) * 8 * w; L[0] = [-28 + Math.sin(t * 5) * 10 * w, 30]; break; /* 地球儀：前腳撥一撥 */
          case 'headtilt': hr = -10; hy = -1; eye = p > 0.2 && p < 0.7 ? 'wow' : 'open'; ears = 10; break;
          case 'hum': { const s1 = Math.sin(t * 10) * w; L[0] = [-38 + s1 * 16, 50 + s1 * 10]; hr = Math.sin(t * 5) * 5 * w; eye = 'happy'; tail = Math.sin(t * 14) * 22 * w; break; } /* 抬腳彈琴、撥弦 */
          case 'bounce': { const s1 = Math.sin(t * 13) * w; L[0] = [-30 + Math.max(0, s1) * -30, 40]; L[1] = [-30 + Math.max(0, -s1) * -30, 40]; hr = Math.abs(s1) * 6; eye = 'happy'; break; } /* 兩隻前腳輪流敲鼓 */
          case 'wave': { L[0] = [-70 + Math.sin(t * 6) * 22 * w, 30]; eye = 'happy'; break; } /* 前腳在畫布上揮 */
          case 'slowblink': hr = -8; eye = 'closed'; ears = act.fk === 'fan' ? -30 + Math.sin(t * 30) * 6 * w : 0; tail = Math.sin(t * 1.5) * 10 * w; break;
          case 'scratchhead': hr = 10; hy = 2; eye = p > 0.4 && p < 0.6 ? 'closed' : 'open'; tail = Math.sin(t * 3) * 12 * w; break;
          case 'freeze': if (p < 0.35) { hx = 3; hy = 3; hr = 14; } else { eye = 'wow'; ears = -34; tail = 30; hr = -8; } break; /* 聞仙人掌 → 被扎到 */
          default: break;
        }
        RS.legs.forEach((el, i) => { setT(el, `rotate(${r(L[i][0])})`); setT(RS.knees[i], `rotate(${r(L[i][1])})`); });
        setT(RS.hd, `translate(${r(hx)},${r(hy)}) rotate(${r(hr)})`);
        eyeTo(eye);
        for (const el of [RS.en, RS.ef]) setT(el, `rotate(${r(ears)})`);
        setT(RS.tl, `rotate(${r(tail)})`);
        if (RS.mh) { RS.mh.style.display = chew ? '' : 'none'; RS.mn.style.display = chew ? 'none' : ''; }
      }
    }
    y += PET_FAR_DY * farK;
    $('pp').setAttribute('transform', `${rockA ? `rotate(${r(rockA * 10) / 10},${r(rockX)},${r(rockY)}) ` : ''}translate(${r(walkX)},${r(255 + y)})${furnK < 0.999 ? ` scale(${r(furnK * 100) / 100})` : ''}`);
    // 鏡頭跟著寵物平移（viewBox 寬＝依畫面比例）；拖曳環顧時暫停跟隨
    if (!AR) {
      const W = SVG.clientWidth || innerWidth || 400, Hh = SVG.clientHeight || innerHeight || 300, vw = Math.min(400, 300 * W / Hh);
      const want = vw < 399 ? Math.max(0, Math.min(400 - vw, walkX - vw / 2)) : 0;
      if (camX == null) camX = want;
      else if (now >= manualUntil) camX += wrapD(want - camX) * (RM ? 1 : 0.06);
      // 取離寵物最近的那一圈來畫，寵物永遠在主圈
      const vx = camX + LOOP * Math.round((walkX - camX - vw / 2) / LOOP);
      SVG.setAttribute('viewBox', `${r(vx)} 0 ${r(vw)} 300`);
      placeLayers(vx, now);
      fadeBg(now);
    }
    { const u = (t - popT) / 0.4; if (u >= 0 && u < 1) { const b = Math.sin(u * Math.PI * 2.5) * (1 - u); sx *= 1 + 0.1 * b; sy *= 1 - 0.12 * b; LB.sx *= 1 + 0.1 * b; LB.sy *= 1 - 0.12 * b; } }
    $('pa').setAttribute('transform', `rotate(${r(rot)},0,${piv ? r((META.top / 2) * META.k * PS) : 0}) scale(${r(sx * PS * 100) / 100},${r(sy * PS * 100) / 100})`);
    /* 進化發光：整隻寵物往白色提亮（色彩矩陣），沒在發光就拿掉濾鏡 */
    if (evoGlow > 0.01) { const a = r(evoGlow), b = r(1 - evoGlow); $('evom').setAttribute('values', `${b} 0 0 0 ${a} 0 ${b} 0 0 ${a} 0 0 ${b} 0 ${a} 0 0 0 1 0`); if (!evoOn) { $('pa').setAttribute('filter', 'url(#evo)'); $('plive').setAttribute('filter', 'url(#evo)'); evoOn = true; } }
    else if (evoOn) { $('pa').removeAttribute('filter'); $('plive').removeAttribute('filter'); evoOn = false; }
    if (RM) { handOn = false; heldOn = false; }
    $('hand').style.display = handOn ? '' : 'none'; $('held').style.display = heldOn ? '' : 'none';
    $('shadow').setAttribute('opacity', hideShadow ? 0 : r(Math.max(0.05, 0.16 * (1 + y / 60)) * 100) / 100);
    /* 地面影子：側面時跟著身體長度拉長、往頭的方向偏一點 */
    $('shadow').setAttribute('rx', r((viewSide && SMETA ? SMETA.hw * 1.3 : 56 * META.k) * ZM));
    $('shadow').setAttribute('cx', r(viewSide && SMETA ? faceCur * SMETA.hw * 0.15 : 0));
    if (R.open) {
      PET_EYE_MODES.forEach((m) => (R[m].style.display = m === em ? '' : 'none'));
      const fy = META.fy;
      R.open.setAttribute('transform', t < blinkOn ? `translate(${r(look)},${fy}) scale(1,.1) translate(0,${-fy})` : `translate(${r(look)},0)`);
      R.mn.style.display = mopen ? 'none' : ''; R.mo.style.display = mopen ? '' : 'none';
      R.mn.setAttribute('transform', act && (act.n === 'nose' || act.n === 'sniff') && !RM ? `translate(0,${r(Math.sin(t * 45) * 1.2)}) scale(1,${r((1 + Math.sin(t * 45) * 0.15) * 100) / 100})` : '');
    }
    if (!RM) {
      /* 坐姿：心情低落夾尾巴；受驚、洗澡（貓不喜歡水）耳朵往後貼、貓炸毛 */
      const sadF = g === 0 && !sleeping, catL = P.habit === 'cat' || P.habit === 'leopardcat';
      const frightF = em === 'wow' || (catL && act && act.n === 'bath' && (t - act.t0) / act.d < 0.65);
      if (R.tw) R.tw.setAttribute('transform', sadF && !wag ? `rotate(${R.tsd * 65}) scale(.8)` : `rotate(${r(wag ? Math.sin(t * 16) * 28 : Math.sin(t * 2) * 6)})`);
      if (R.el) [[R.el, -1], [R.er, 1]].forEach(([el, sd]) => { if (!el) return; const a = frightF ? 35 : earA; el.setAttribute('transform', a ? `rotate(${sd * a},${el.dataset.bx},${el.dataset.by})` : ''); });
      if (LEG) [[R.al, aL, lL, dL, cL], [R.ar, aR, lR, dR, cR]].forEach(([el, a, l, d, c]) => { const L = +el.dataset.leg, ty = -l * (0.4 * L + 8) + tk * L * 0.72, ys = (1 - 0.6 * Math.min(1, l)) * (1 - 0.72 * tk) * (1 - c - (c ? 0 : Math.min(0.36, Math.max(0, Math.abs(a) - 10) / 250))); el.setAttribute('transform', `translate(${r(d)},${r(ty)}) rotate(${r(a)}) scale(1,${r(ys * 100) / 100})`); el.style.opacity = tk > 0.01 ? r(1 - 0.85 * tk) : ''; });
      else if (R.al) R.al.setAttribute('transform', `rotate(${r(aL)})`);
      if (R.fl) { R.fl.setAttribute('transform', `translate(0,${r(-fL)})`); R.fr.setAttribute('transform', `translate(0,${r(-fR)})`); }
      if (R.ar && !LEG) R.ar.setAttribute('transform', `rotate(${r(aR)})`);
      if (R.wl) { R.wl.setAttribute('transform', `rotate(${r(-flap)})`); R.wr.setAttribute('transform', `rotate(${r(flap)})`); }
      for (const a of amb) a.upd(a.el, t);
    }
    liveFrame(t, LB, sleeping, F);
    drawEmote(t, F, sleeping, gait, y);
    if (carryOn && (!act || act.n === 'goto' || act.n === 'gorun')) {
      const G = SG(), K = META.k * PS, side = LV.on || (viewSide && SMETA);
      const mx = side ? walkX + faceShown * (G.hx + G.hr * 1.05) : walkX, my = side ? 255 + G.hy + G.hr * 0.45 : 255 + (META.fy + 16) * K;
      drawBall(mx, my + y, 0, 0, 250);
      $('bfs').setAttribute('rx', 0); /* 叼在嘴裡：地上不畫球影 */
    }
    tutor(t);
    { const bk = busy() ? act.n : null; if (bk !== lastBusy) { lastBusy = bk; post({ type: 'busy', kind: bk }); } }
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i], a = (t - f.t0) / f.life;
      if (a >= 1) { f.el.remove(); fx.splice(i, 1); continue; }
      const dt = t - f.t0; let X = f.x + f.vx * dt, sc = 1;
      if (f.fall != null) {
        /* 掉落：重力落到地上停住、轉成躺平；落地揚塵一次 */
        const tl = (-f.vy + Math.sqrt(f.vy * f.vy + 1200 * Math.max(0, f.fall - f.y))) / 600, d2 = Math.min(dt, tl);
        X = f.x + f.vx * d2; const Y2 = Math.min(f.fall, f.y + f.vy * d2 + 300 * d2 * d2);
        if (dt >= tl && !f.landed) { f.landed = 1; spawn('dust', X - 6, f.fall); spawn('dust', X + 6, f.fall); SND.thump ? SND.thump() : SND.hop(); }
        f.el.setAttribute('transform', `translate(${r(X)},${r(Y2)}) rotate(${r(f.sd * 90 * Math.min(1, d2 / tl))})`);
        f.el.setAttribute('opacity', r(Math.min(1, (1 - a) * 4) * 100) / 100);
        continue;
      }
      const Y = f.y + f.vy * dt + (f.type === 'crumb' || f.type === 'dust' || f.type === 'drop' || f.type === 'flake' ? 140 * dt * dt : 0);
      if (f.type === 'dream') sc = 0.5 + 0.8 * Math.min(1, a * 5);
      if (f.type === 'z') { X += Math.sin(dt * 3) * 6; sc = 0.7 + a * 0.8; }
      if (f.type === 'glow') sc = 1 + a * 5;
      if (f.type === 'bubble') { X += Math.sin(dt * 4 + f.ph) * 6; sc = 0.6 + a * 0.8; }
      if (f.type === 'note') X += Math.sin(dt * 5 + f.ph) * 8;
      f.el.setAttribute('transform', `translate(${r(X)},${r(Y)}) scale(${r(sc * 100) / 100})`);
      f.el.setAttribute('opacity', r((f.type === 'glow' ? 0.9 : 1) * (1 - a * a) * 100) / 100);
    }
    friendFrame(t, sleeping);
    gameFrame(t);
    requestAnimationFrame(frame);
  }
  /* 頭上的心情小圖示：每 8 秒冒出來 3 秒（減少動態時一直顯示）；睡覺（已有 Z）、互動、側身走路時不顯示，病倒一直顯示 */
  let emoEl = null, emoFace = '';
  function drawEmote(t, F, sleeping, gait, y) {
    if (!emoEl) { emoEl = document.createElementNS('http://www.w3.org/2000/svg', 'g'); emoEl.setAttribute('id', 'emo'); $('fx').parentNode.insertBefore(emoEl, $('fx')); }
    const EF = ANNIV && (F === 'happy' || F === 'ok') ? 'cake' : F;
    if (emoFace !== EF) { emoFace = EF; emoEl.innerHTML = petEmoteSvg(EF, C); }
    const ph = t % 8, show = F === 'down' || (!sleeping && !gait && !busy() && (RM || ph < 3));
    if (!show || !emoEl.firstChild) { emoEl.style.display = 'none'; return; }
    const sc = RM || F === 'down' ? 1 : Math.min(1, ph / 0.25) * (ph > 2.7 ? Math.max(0, (3 - ph) / 0.3) : 1);
    /* 病倒時趴著（側面圖）：放在頭的上方 */
    /* 寵物縮小（平常、用傢俱）時泡泡跟著頭走、也小一點 */
    const side = !!gait, dir = walkX < 200 ? 1 : -1, k = META.k * PS * furnK, sk = SK * furnK, ek = Math.max(0.9, ZM * 1.4 * furnK);
    const ex = side ? walkX + dir * SMETA.hw * sk * 0.9 : walkX + META.hw * k * 0.72 + 14 * ek, ey = side ? 255 + y + (SMETA.top + (SMETA.lie || 0)) * sk + 4 : 255 + y + META.top * k - 10 * ek;
    emoEl.style.display = '';
    if (LV.on && LV.at) { const a = LV.at; emoEl.setAttribute('transform', `translate(${r(walkX + (a.hx + a.hr * 0.75) * furnK + 14 * ek)},${r(255 + y + a.top * furnK - 12 * ek - liveUp + (RM ? 0 : Math.sin(t * 3) * 1.5))}) scale(${r(sc * 140 * ek) / 100})`); return; }
    emoEl.setAttribute('transform', `translate(${r(ex)},${r(ey + (RM ? 0 : Math.sin(t * 3) * 1.5))}) scale(${r(sc * 140 * ek) / 100})`);
  }
  function swapStage() {
    stageSwapped = true; if (pendingStage != null) { S.stage = pendingStage; pendingStage = null; } drawPet(); spawn('glow', walkX, 215);
    /* 換外型那一下：星星往四周爆開 */
    for (let i = 0; i < 8; i++) spawn('star', walkX + Math.cos((i / 8) * Math.PI * 2) * 30, 210 + Math.sin((i / 8) * Math.PI * 2) * 24);
  }

  /* App 傳來的指令 */
  const busy = () => act && ['pat', 'tickle', 'five', 'feed', 'bath', 'ball'].includes(act.n);
  const wake = () => { if (manualSleep) { manualSleep = false; post({ type: 'sleep', on: false }); } };
  /* 手指互動：開始後由手指推進，不再是固定長度的動畫；減少動態時改回短暫的靜態反應 */
  const HINT = { pat: '用手指在頭上來回摸', tickle: '在肚子上快速搓一搓', feed: '把食物拖到牠嘴邊', bath: '拿海綿在牠身上搓出泡沫', ball: '拖著球用力甩出去', five: '點牠舉起的掌心' };
  const interact = (kind, byTouch) => {
    if (busy()) return false; wake();
    if (RM) { play(kind, { pat: 3.2, tickle: 1.8, five: 1.8, feed: 5, ball: 5, bath: 3.4 }[kind]); return true; }
    play(kind, 1e6); act.g = { touch: false };
    if (!byTouch) post({ type: 'hint', text: kind === 'five' && BIRDS.includes(P.habit) ? '點牠舉起的翅膀' : HINT[kind] });
    return true;
  };
  window.petCmd = function (m) {
    if (m.art) petLiveAdd(m.art);
    if (m.type !== 'update') manualUntil = 0;
    switch (m.type) {
      case 'update': {
        const stageChanged = m.stage != null && m.stage !== S.stage;
        /* 換外型（裝扮）：彈一下、冒一點煙，讓人看得出換了 */
        if (m.parts && JSON.stringify(m.parts) !== JSON.stringify(P) && !RM) { popT = performance.now() / 1000; for (let i = 0; i < 5; i++) spawn('dust', walkX + (Math.random() - 0.5) * 60, 245); }
        /* 換上個性喜愛的配件：冒愛心、說一句話 */
        const favAcc = m.parts && m.parts.acc !== P.acc && PFAV.acc[m.parts.acc];
        if (m.parts) P = m.parts;
        if (favAcc && !RM) { say(favAcc); for (let i = 0; i < 4; i++) spawn('heart', walkX + (Math.random() - 0.5) * 60, 185 + Math.random() * 20); }
        let sc = m.scene;
        /* 正在走出去：新場景先記著，走出畫面再換；又換回原本的空間就取消 */
        if (sc && GO) { if (!m.goHome && !GO.home && isIn(sc) === isIn(B)) GO = null; else { GO.scene = sc; sc = null; } }
        const sceneChanged = !!sc && JSON.stringify(sc) !== JSON.stringify(B);
        /* goHome＝換了家（串門子去朋友家、回家）：室內戶外一樣也播；朋友在也一起走 */
        if (sceneChanged && m.go && (m.goHome || isIn(sc) !== isIn(B)) && !AR && !RM && !GAME && (!FR || m.goHome) && !busy() && !manualSleep) {
          GO = { scene: sc, home: !!m.goHome }; sc = null;
          const fx0 = walkX; play('goto', Math.max(0.8, (fx0 + 70) / 110)); act.to = -70; act.face = -1; act.goOut = true;
          if (FR && FR.ph !== 'out' && !RM) { FR.act = null; FR.ph = 'walk'; FR.t0 = performance.now() / 1000; FR.from = FR.x; FR.to = -150; FR.d = Math.max(0.8, (FR.x + 150) / 110); }
          if (m.goLine) say(m.goLine);
        } else if (sceneChanged) snapBg();
        if (sc) B = sc;
        const prevFace = petFaceOf(S);
        if (m.look) Object.assign(S, m.look);
        /* 表情一變（例如剛變餓）先做一次對應動作 */
        const faceChanged = petFaceOf(S) !== prevFace;
        if (m.motions) MOT = m.motions;
        if (m.faceMotions) FMOT = m.faceMotions;
        if (m.habits) HAB = m.habits;
        if (m.weatherMoods) WMOODS = m.weatherMoods;
        if (m.anniv != null) ANNIV = !!m.anniv;
        if (m.routine) ROUT = m.routine;
        if (m.festival !== undefined && m.festival !== FEST) { FEST = m.festival; drawProps(); }
        if (m.favorite) FAV = m.favorite;
        /* 進化動畫播放中：新外型等動畫換 */
        if (stageChanged) { if (pendingStage != null) pendingStage = m.stage; else S.stage = m.stage; }
        handKey = ''; drawBg(); drawPet();
        if (m.chirp) SND.chirp();
        if (faceChanged && !act && !manualSleep) playFace(petFaceOf(S));
        break;
      }
      case 'stroll': strollOn = !!m.on; if (!strollOn && act && act.stroll) act = null; else if (strollOn && act && !busy()) act = null; break;
      case 'carry': carryOn = !!m.on; if (!carryOn && !(act && act.n === 'ball')) $('ballfx').style.display = 'none'; break;
      case 'walkTo': { if (busy()) break; wake(); play(m.run ? 'gorun' : 'goto', Math.max(0.3, Number(m.sec) || 1)); act.to = 200; act.face = m.dir < 0 ? -1 : 1; break; }
      case 'furn': { if (busy() || GO) break; wake(); goFurn(m.k, m.trick); break; }
      case 'motion': { const mm = motOf(m.name); if (!mm || busy()) break; wake(); play(mm[0], mm[2]); if (mm[3]) say(mm[3]); break; }
      case 'interact': {
        if (m.food) food = m.food;
        if (m.ball) { ballK = m.ball; $('bfb').innerHTML = petBallSvg(ballK, C); drawProps(); }
        if (m.kind === 'ball' && !hasProp('ball')) { B = { ...B, props: [...B.props, 'ball'] }; drawProps(); }
        interact(m.kind);
        break;
      }
      case 'sleep': manualSleep = !!m.on; act = null; if (manualSleep) say('Zz… 晚安'); else { play('stretch', 1.6); say('早安！今天也一起加油'); } break;
      case 'celebrate':
        wake();
        if (m.kind === 'evolve') {
          /* App 的 update 可能已先把舞台換成新外型：有 from 就先換回進化前，動畫最亮時再換 */
          if (m.from != null && m.from !== m.stage && S.stage === m.stage) { S.stage = m.from; drawPet(); }
          pendingStage = m.stage; play('evolve', 2.8); act.evR = (PET_STAGE_K[m.stage] || 1) / (PET_STAGE_K[S.stage] || 1); SND.evolve();
        }
        else if (m.kind === 'anniv') { play('dance', 3); SND.level(); for (let i = 0; i < 14; i++) spawn(i % 3 ? 'star' : 'heart', walkX + (Math.random() - 0.5) * 160, 150 + Math.random() * 60); }
        else { play('jump', 1.2); SND.level(); }
        break;
      /* issue 199 家事的即時反應：待辦跑到前面跳、採購聞購物袋、丟棄皺鼻子抖一抖、保養歪頭看；互動中、睡覺（按了睡覺）時不播 */
      case 'react': {
        if (busy() || manualSleep || carryOn || AR) break;
        if (m.kind === 'todo') { if (Math.abs(walkX - 200) > 24 && !RM) { const fx0 = walkX; play('gorun', Math.max(0.5, Math.abs(200 - fx0) / 140)); act.to = 200; act.face = fx0 > 200 ? -1 : 1; act.next = ['jump', 1.2]; } else play('jump', 1.2); }
        else if (m.kind === 'purchase') { const sd = walkX < 200 ? 1 : -1; spawn('bag', walkX + sd * 84, 254); play('sniff', 2); act.face = sd; }
        else if (m.kind === 'discard') play('wrinkle', 1.5);
        else if (m.kind === 'care') play('headtilt', 1.6);
        idleNext = performance.now() / 1000 + 5;
        break;
      }
      case 'friend': if (!AR) friendSet(m); break;
      /* issue 201 親近的家人摸完頭：蹭一蹭、翻肚 */
      case 'game': if (m.off) gameEnd(null); else gameStart(m.kind); break;
      case 'snuggle': if (busy() || manualSleep) break; play('rollover', 1.4); for (let i = 0; i < 6; i++) spawn('heart', walkX + (Math.random() - 0.5) * 80, 195 + Math.random() * 30); break;
      case 'tutorial': if (busy()) break; act = null; manualSleep = false; idleNext = performance.now() / 1000 + 6; tutDemo = { kind: m.kind, t0: performance.now() / 1000 }; break;
      case 'cancel': {
        /* now：改按別的互動，立刻結束目前這個（不播收尾），接著開始新的 */
        if (m.now) { if (busy()) { if (act.n === 'ball') { $('ballfx').style.display = 'none'; if (act.g && act.g.bx != null) ballX = Math.max(30, Math.min(370, act.g.bx)); drawProps(); } act = null; } break; }
        /* 再按一次同一個互動：收手結束（餵食、玩球把東西收回，洗澡、擊掌直接結束） */
        if (!act || !act.g) break;
        const g = act.g, now = performance.now() / 1000;
        if (act.n === 'feed' && g.b < 3) { g.tEnd = now; g.b = 3; g.skip = 1; }
        else if (act.n === 'five' && g.ph !== 'down') { g.ph = 'down'; g.t1 = now; }
        else { if (act.n === 'ball') { $('ballfx').style.display = 'none'; if (g.bx != null) ballX = Math.max(30, Math.min(370, g.bx)); drawProps(); } act.done = true; }
        break;
      }
      case 'sound': muted = !m.on; break;
      case 'skin': skin = m.skin; handKey = ''; break;
    }
  };
  /* 網頁版只接受外層 App 視窗送來的指令（CodeQL js/missing-origin-check） */
  window.addEventListener('message', (e) => { if (e.source !== window.parent) return; if (e.data && e.data.petCmd) window.petCmd(e.data.petCmd); });

  document.body.style.background = AR ? 'transparent' : C.art.stage;
  $('bfb').innerHTML = petBallSvg(ballK, C);
  drawBg(); drawPet();
  /* 自動時段：時段變了才重畫，並淡入新背景 */
  setInterval(() => { if (B.time !== 'auto') return; const t = tod(); if (t === lastTod) return; lastTod = t; snapBg(); drawBg(); }, 60000);
  requestAnimationFrame(frame);
  post({ type: 'ready' });
})();
