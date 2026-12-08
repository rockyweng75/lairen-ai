/* 電子寵物舞台（issue 147）：在 WebView／iframe 裡跑的動畫引擎。
 * 作圖函式來自 packages/shared/src/petArt.ts（由 scripts/gen-pet-stage.js 轉成 JS 一起嵌入）；
 * 顏色 C 與初始資料 INIT 由 App 在執行時注入（app/src/features/pet/PetStage.tsx）。
 * 互動與動作只在這台裝置播放：不影響狀態、不同步。
 */
/* global C, INIT, petSvg, petSideSvg, petSceneSvg, petPropsSvg, petBallSvg, petFoodSvg, petHandSvg, petFxSvg, petCloudSvg, petEmoteSvg, petFaceOf, petFaceGrade, PET_EYE_MODES */
(function () {
  const $ = (id) => document.getElementById(id);
  const r = (n) => Math.round(n * 10) / 10;
  const RM = INIT.reduced || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);
  const post = (m) => { const s = JSON.stringify(m); if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s); else if (window.parent !== window) window.parent.postMessage({ petStage: s }, '*'); };
  const seed = (n) => { let s = n; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

  let P = INIT.parts, B = INIT.scene, S = { ...INIT.look, stage: INIT.stage };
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
  if (!AR) {
    SVG.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, id: e.pointerId }; dragged = false; });
    SVG.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId || camX == null) return;
      const dx = e.clientX - drag.x;
      if (!dragged && Math.abs(dx) < 6) return;
      dragged = true; drag.x = e.clientX;
      const W = SVG.clientWidth || innerWidth || 400, Hh = SVG.clientHeight || innerHeight || 300;
      camX -= dx * Math.min(400, 300 * W / Hh) / W; manualUntil = performance.now() + 6000;
    });
    const end = () => { drag = null; };
    SVG.addEventListener('pointerup', end); SVG.addEventListener('pointercancel', end); SVG.addEventListener('pointerleave', end);
  }
  const hasProp = (k) => !AR && B.props.includes(k);
  const tod = () => { if (B.time !== 'auto') return B.time; const h = new Date(Date.now() + 8 * 3600000).getUTCHours(); /* 台北時間，與 App 的 petTimeOfDay 一致 */ return h >= 6 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'dusk' : 'night'; };
  const gloomy = () => B.weather === 'rain' || B.weather === 'snow';
  const say = (t) => post({ type: 'say', text: t });

  /* 背景 */
  function drawBg() {
    if (AR) { $('bg').innerHTML = ''; $('night').innerHTML = ''; $('props').innerHTML = ''; $('amb').innerHTML = ''; amb = []; return; }
    const t = tod();
    const { bg, night } = petSceneSvg(B, t, C);
    $('bg').innerHTML = bg;
    $('night').innerHTML = night;
    drawProps(); buildAmb();
  }
  function drawProps() { if (AR) return; $('props').innerHTML = petPropsSvg(B, S, tod(), ballX, ballK, C); }
  let amb = [];
  function buildAmb() {
    const g = $('amb'); g.innerHTML = ''; amb = []; const t = tod(), wt = B.weather, rr = seed(19);
    if (B.far === 'window') g.setAttribute('clip-path', 'url(#winclip)'); else g.removeAttribute('clip-path');
    const add = (html, upd) => { const el = document.createElementNS('http://www.w3.org/2000/svg', 'g'); el.innerHTML = html; g.appendChild(el); amb.push({ el, upd }); upd(el, 0); };
    const nc = wt === 'sunny' ? 2 : 5, cc = wt === 'rain' ? C.art.stage1 : t === 'night' ? C.art.stage2 : C.art.white;
    for (let i = 0; i < nc; i++) { const x0 = rr() * 460, y = 30 + rr() * 70, w = 18 + rr() * 18, v = 4 + rr() * 6; add(petCloudSvg(w, cc), (el, tt) => el.setAttribute('transform', `translate(${r(((x0 + tt * v) % 520) - 60)},${r(y)})`)); }
    if (wt === 'rain') for (let i = 0; i < 55; i++) { const x0 = rr() * 440, y0 = rr() * 300, v = 260 + rr() * 80; add(`<path d="M0,0l-3,10" stroke="${C.art.stage3}" stroke-width="1.5" stroke-linecap="round" opacity=".8"/>`, (el, tt) => { const y = (y0 + tt * v) % 300; el.setAttribute('transform', `translate(${r(x0 - y * 0.3)},${r(y)})`); }); }
    if (wt === 'snow') for (let i = 0; i < 45; i++) { const x0 = rr() * 400, y0 = rr() * 300, v = 18 + rr() * 20, ph = rr() * 6, s = 1.5 + rr() * 2; add(`<circle r="${r(s)}" fill="${C.art.white}"/>`, (el, tt) => { const y = (y0 + tt * v) % 300; el.setAttribute('transform', `translate(${r(x0 + Math.sin(tt + ph) * 10)},${r(y)})`); }); }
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
  function drawPet() {
    const out = petSvg(P, S, 'p', 'anim', C);
    META = out.meta;
    $('pa').innerHTML = out.svg;
    R = { tw: $('ptw'), al: $('pal'), ar: $('par'), fl: $('pfl'), fr: $('pfr'), wl: $('pwl'), wr: $('pwr'), mn: $('pmn'), mo: $('pmo'), open: $('pe_open') };
    PET_EYE_MODES.forEach((m) => (R[m] = $('pe_' + m)));
    /* 坐姿的肢體語言：左右耳（以耳根為軸）、炸毛層、尾巴在身體哪一側（夾尾巴往下收的方向） */
    R.el = $('pel'); R.er = $('per');
    try { const bb = R.tw && R.tw.getBBox(); R.tsd = bb && bb.x + bb.width / 2 < 0 ? -1 : 1; } catch (e) { R.tsd = 1; }
    /* 側面走路圖（坐姿以外的移動） */
    const side = petSideSvg(P, S, 'q', C);
    $('ps').innerHTML = side.svg; SMETA = side.meta;
    RS = { eyes: Object.fromEntries(['open', 'happy', 'closed', 'wow', 'sad', 'fierce', 'dizzy'].map((m) => [m, $('qse_' + m)])), mn: $('qsmn'), mh: $('qsmh'), bn: $('qsbn'), ba: $('qsba'), bo: $('qsbo'), bp: $('qsbp'), tn: $('qstn'), tp: $('qstp'), en: $('qen'), ef: $('qef'), legs: [0, 1, 2, 3].map((i) => $('qs' + i)), knees: [0, 1, 2, 3].map((i) => $('qk' + i)), tl: $('qst'), wg: $('qsw'), hd: $('qsh') };
    $('shadow').setAttribute('rx', r(56 * META.k));
    drawProps();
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
    chirp() { (VOICE[P.habit] || VOICE.cat)(); },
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
  const SIDE_GAIT = { walk: [9, 26], run: [16, 40], stalk: [5, 16], hopping: [10, 24], tuck: [6, 14] };
  /* 原地的側面姿勢（炸毛） */
  const SIDE_POSE = { puff: 1 };
  /* 趴著做的動作（睡覺、病倒也趴著）；側面站著做的動作 */
  const LIE_ACT = { doze: 1, sigh: 1, shiver: 1 };
  const SIDE_ACT = { scratch: 1, kick: 1 };
  const BIRDS = ['bird', 'magpie', 'raptor'];
  /* 互動都用側面圖（站著、趴著或翻肚）做 */
  const IA = { pat: 1, tickle: 1, five: 1, feed: 1, bath: 1, ball: 1 };
  /* 側面圖的位置（寵物面向右、腳底為 0，已含舞台的 1.08 倍）；k＝頭的群組內座標換算成畫面的倍數 */
  const SG = () => { const s = 1.08, m = SMETA; return { hx: (m.hx || 30) * s, hy: (m.fy || -50) * s, hr: (m.hr || 20) * s, bt: (m.bt || -45) * s, bb: (m.bb || -15) * s, hw: (m.hw || 40) * s, lie: (m.lie || 0) * s, k: (m.k || 1) * s * (m.hs || 1), LH: m.lieHead || 0 }; };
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
  /* 坐姿↔側面淡入淡出、側面轉身、趴下的過渡 */
  let viewSide = false, viewT = -9, faceCur = 1, faceShown = 1, faceFrom = 1, turnT = -9, lieKey = '', lieT0 = -9;
  const faceOf = (a) => (a.face == null ? (a.face = walkX < 200 ? 1 : -1) : a.face);
  let act = null, walkX = 200, idleNext = 2, blinkT = 1, blinkOn = 0, lastZ = 0, stageSwapped = false;
  const fx = [];
  function spawn(type, x, y, txt) {
    if (RM && type !== 'glow') return;
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    el.innerHTML = petFxSvg(type, C, txt);
    $('fx').appendChild(el);
    const life = { tongue: 1.1, glow: 1.2, z: 2.2, bubble: 1.8, note: 1.6, text: 1.4, dust: 0.9 }[type] || 1.3;
    const vx = type === 'tongue' ? 0 : (Math.random() - 0.5) * (type === 'crumb' || type === 'dust' ? 70 : type === 'drop' ? 160 : 20);
    const vy = { tongue: 0, drop: -70, crumb: -40, dust: -30, bubble: -35, note: -28, text: -18 }[type] ?? -30;
    fx.push({ el, type, x, y, vx, vy, t0: performance.now() / 1000, life, ph: Math.random() * 6 });
  }
  let handOn = false, heldOn = false, handKey = '', heldKey = '';
  function hand(tp, x, y, rt, fl, op) { handOn = true; const far = Math.max(0, Math.abs(x - walkX) - 120) / 50; $('hand').setAttribute('opacity', r(Math.max(0, Math.min(1, (op ?? 1) - far)) * 100) / 100); const k = tp + skin; if (k !== handKey) { $('hand').innerHTML = petHandSvg(tp, skin, C); handKey = k; } $('hand').setAttribute('transform', `translate(${r(x)},${r(y)}) rotate(${r(rt || 0)}) scale(${fl || 1},1)`); }
  function held(f, b, x, y) { heldOn = true; const k = f + b; if (k !== heldKey) { $('held').innerHTML = petFoodSvg(f, b, 'fm' + b, C); heldKey = k; } $('held').setAttribute('transform', `translate(${r(x)},${r(y)}) scale(1.15)`); }
  const motOf = (n) => MOT.find((x) => x[0] === n) || HAB.find((x) => x[0] === n) || Object.values(FMOT).flat().find((x) => x[0] === n);
  /* 狀態的對應動作：播一個（有台詞就說） */
  const playFace = (F) => { const list = FMOT[F] || []; if (!list.length) return false; const m = list[Math.floor(Math.random() * list.length)]; play(m[0], m[2]); if (m[3]) say(m[3]); return true; };

  function play(n, d) {
    const now = performance.now() / 1000; act = { n, t0: now, d, from: walkX }; stageSwapped = false;
    if (n === 'run') act.to = walkX > 190 ? 95 + Math.random() * 30 : 275 - Math.random() * 30;
    if (n === 'tuck') act.to = Math.max(110, Math.min(270, walkX + (walkX > 200 ? -45 : 45)));
    if (n === 'walk') act.to = Math.max(110, Math.min(270, walkX + (Math.random() < 0.5 ? -1 : 1) * (50 + Math.random() * 80)));
    if (n === 'ball') { act.cx = Math.max(150, Math.min(250, walkX)); act.dir = act.cx > 200 ? -1 : 1; act.land = act.cx + act.dir * (70 + Math.random() * 25); act.br = 0; act.px = null; act.fin = null; setTimeout(SND.chirp, 300); }
    ({ hop: SND.hop, run: SND.hop, puff: SND.shake, yawn: SND.yawn, stretch: SND.yawn, look: SND.chirp, wag: SND.chirp, wave: SND.chirp, dance: SND.melody, rumble: SND.rumble, shake: SND.shake, bath: SND.bubble, lick: SND.lick, scratch: SND.shake, doze: SND.snore, sigh: SND.sigh, kick: SND.shake, bounce: SND.hop, hum: SND.melody }[n] || (() => {}))();
    if (n === 'rumble') spawn('text', walkX + 30, 195, '咕嚕～');
    if (n === 'sneeze') setTimeout(SND.sneeze, d * 450);
    if (n === 'lick') setTimeout(SND.lick, d * 600);
    if (n === 'feed') { act.food = food; act.fav = FAV === food; act.lastBite = 0; [1.6, 2.4, 3.2].forEach((a) => SND.chomp(a)); setTimeout(SND.lick, 3700); }
    ({ standup: SND.chirp, callout: () => { SND.chirp(); setTimeout(SND.chirp, 600); }, dig: SND.shake, tongue: SND.lick, curl: SND.hop, pounce: SND.hop, prance: SND.hop, hopping: SND.hop, swing: SND.chirp, graze: SND.chew, knead: SND.purr, slowblink: SND.purr, groom: SND.lick, playbow: SND.chirp, rollover: SND.chirp, pant: SND.pant, headtilt: SND.chirp, binky: SND.hop, stuff: SND.chew, sing: SND.chirp, flutter: SND.hop }[n] || (() => {}))();
    if (n === 'sing') { setTimeout(SND.chirp, 700); setTimeout(SND.chirp, 1400); }
    if (n === 'thump') [0, 0.45, 0.9].forEach((a) => SND.thump(a));
    act.once = 0;
    if (n === 'pat') ({ cat: SND.purr, dog: SND.pant }[P.habit] || SND.chirp)();
    if (n === 'tickle') SND.giggle();
    if (n === 'five') act.hit = 0;
    if (n === 'bath') setTimeout(SND.splash, act.d * 700);
  }

  function frame(now) {
    /* 主要表情（一次一個，由 App 依生理需求算好傳進來）；分級給待機動作與姿勢用 */
    const t = now / 1000, F = petFaceOf(S), g = petFaceGrade(F), night = tod() === 'night';
    const sleeping = manualSleep || (!AR && night && !act);
    handOn = false; heldOn = false;
    let piv = false, y = 0, sx = 1, sy = 1, rot = 0, em = 'open', wag = false, look = 0, mopen = false, aL = Math.sin(t * 2) * 4, aR = -Math.sin(t * 2) * 4, flap = Math.sin(t * 3) * 8, fL = 0, fR = 0;
    const per = sleeping ? 3.6 : g === 0 ? 2.8 : 1.8;
    if (!RM) { sy *= 1 + 0.03 * Math.sin((t * 2 * Math.PI) / per); sx *= 1 - 0.012 * Math.sin((t * 2 * Math.PI) / per); }
    if (!act && !sleeping && t > idleNext) {
      /* 待機動作跟著主要表情：餓了肚子咕嚕、髒了抖灰塵、想睡打哈欠、無聊東張西望 */
      const pool = { happy: ['look', 'wag', 'walk', 'hop', 'wave', 'dance', 'walk', 'run'], ok: ['look', 'wag', 'walk', 'hop', 'stretch', 'wave', 'walk'], hungry: ['look', 'walk'], dirty: ['look', 'walk'], sleepy: ['stretch', 'look'], bored: ['look', 'walk'], sick: ['look'], down: ['look'] }[F] || ['look', 'walk'];
      /* 狀態的對應動作（PET_FACE_MOTIONS）：開心時偶爾、其他狀態時常出現 */
      for (const m of FMOT[F] || []) for (let i = 0; i < (F === 'happy' ? 1 : 3); i++) pool.push(m[0]);
      for (const h of HAB) { if ((h[0] === 'rollover' && g !== 2) || (h[0] === 'puff' && !gloomy()) || (h[0] === 'tuck' && g !== 0)) continue; pool.push(h[0], h[0]); }
      const n = pool[Math.floor(Math.random() * pool.length)], m = motOf(n);
      if (m && m[3]) say(m[3]);
      play(n, (m ? m[2] : 2.6) * (g === 0 ? 1.4 : 1));
      idleNext = t + (g === 0 ? 6 : 3.5) + Math.random() * 3;
    }
    if (act) {
      const p = Math.min(1, (t - act.t0) / act.d), e = ease(p), n = act.n;
      if (!RM) switch (n) {
        case 'knead': { const s1 = Math.sin(t * 8) > 0; aL = s1 ? -70 : -35; aR = s1 ? 35 : 70; y = s1 ? 1 : 0; em = 'closed'; sy *= 0.97; } break;
        case 'groom': { const l = Math.sin(t * 12) > 0; aR = 95 + Math.sin(t * 12) * 15; rot = -8; mopen = l; em = 'closed'; if (p > 0.6) { aR = 85; aL = -85 + Math.sin(t * 10) * 20; rot = Math.sin(t * 10) * 4; } } break;
        case 'slowblink': em = p > 0.25 && p < 0.7 ? 'closed' : 'happy'; if (p > 0.72 && !act.once) { act.once = 1; spawn('heart', walkX, 190); } break;
        case 'loaf': { const q = ease(Math.min(1, p * 3)) * (p > 0.85 ? 1 - ease((p - 0.85) / 0.15) : 1); sy *= 1 - 0.14 * q; sx *= 1 + 0.07 * q; aL = -70 * q; aR = 70 * q; em = p > 0.3 && p < 0.85 ? 'closed' : 'open'; } break;
        case 'playbow': { const q = Math.sin(Math.PI * p); rot = 16 * q; y = 3 * q; wag = true; em = 'happy'; mopen = p > 0.3 && p < 0.7; aL = -30 * q; aR = 30 * q; } break;
        case 'rollover': piv = true; rot = 360 * ease(p); aL = 130; aR = -130; em = 'happy'; mopen = true; y = -Math.sin(Math.PI * p) * 10; break;
        case 'pant': mopen = true; sy *= 1 + 0.035 * Math.sin(t * 30); em = 'happy'; wag = true; break;
        case 'headtilt': rot = 18 * Math.sin((Math.min(1, p * 3) * Math.PI) / 2) * (p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1); em = 'wow'; if (!act.once) { act.once = 1; spawn('text', walkX + 40, 190, '？'); } break;
        case 'binky': { const J = jumpS(p, 48); y = J.y; sy *= J.sy; sx *= J.sx * (p > 0.35 && p < 0.7 ? Math.cos(((p - 0.35) / 0.35) * Math.PI * 2) : 1); rot = p > 0.22 && p < 0.82 ? Math.sin(((p - 0.22) / 0.6) * Math.PI * 2) * 28 : 0; } em = 'happy'; aL = 90; aR = -90; break;
        case 'nose': look = Math.sin(t * 3) * 3; break;
        case 'thump': { const ph = (t - act.t0) % 0.45; y = ph < 0.12 ? -6 * Math.sin((ph / 0.12) * Math.PI) : 0; if (ph < 0.03 && Math.random() < 0.9) for (let i = 0; i < 2; i++) spawn('dust', walkX + 20, 250); em = 'open'; rot = -3; } break;
        case 'flop': { piv = true; const q = p < 0.25 ? ease(p / 0.25) : p > 0.85 ? 1 - ease((p - 0.85) / 0.15) : 1; rot = 78 * q; y = -4 * q; em = q > 0.6 ? 'closed' : 'open'; aL = aR = 0; } break;
        case 'stuff': { const q = Math.min(1, p * 1.6); sx *= 1 + 0.13 * q; sy *= 1 - 0.03 * q; mopen = p < 0.6 && Math.floor(t * 8) % 2 === 0; em = 'happy'; aL = -60; aR = 60; if (p < 0.5 && Math.random() < 0.2) { const K = META.k * 1.35; spawn('seed', walkX + 60, 255 + (META.fy + 14) * K); } } break;
        case 'wash': aL = -115 + Math.sin(t * 12) * 22; aR = 115 - Math.sin(t * 12) * 22; em = 'closed'; rot = Math.sin(t * 12) * 3; break;
        case 'freeze': sx = 1; sy = 1; em = 'wow'; aL = aR = 0; if (!act.once) { act.once = 1; spawn('text', walkX + 40, 190, '！'); } break;
        case 'preen': rot = -16 + Math.sin(t * 14) * 5; em = 'closed'; aL = 60; if (Math.random() < 0.06) spawn('feather', walkX - 20, 215); break;
        case 'bob': y = -Math.abs(Math.sin(t * 12)) * 5; rot = Math.sin(t * 12) * 4; em = 'happy'; break;
        case 'sing': mopen = Math.sin(t * 10) > 0; em = 'happy'; rot = Math.sin(t * 4) * 5; if (Math.random() < 0.06) spawn('note', walkX + (Math.random() - 0.5) * 60, 195); break;
        case 'flutter': aL = 90 + Math.sin(t * 30) * 50; aR = -aL; y = -Math.abs(Math.sin(p * Math.PI * 2)) * 14; flap = Math.sin(t * 40) * 30; wag = true; em = 'happy'; break;
        case 'standup': { const q = Math.sin(Math.PI * Math.min(1, p * 1.1)); sy *= 1 + 0.16 * q; sx *= 1 - 0.05 * q; aL = 70 * q; aR = -70 * q; look = Math.sin(t * 2.5) * 5; y = -4 * q; em = 'open'; } break;
        case 'backscratch': rot = Math.sin(t * 6) * 9; y = -Math.abs(Math.sin(t * 6)) * 3; em = 'closed'; mopen = true; aL = 30; aR = -30; break;
        case 'sniff': look = Math.sin(t * 8) * 2; rot = 7; em = 'open'; break;
        case 'stalk': { const q = Math.min(1, p * 4) * (p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1); sy *= 1 - 0.18 * q; sx *= 1 + 0.08 * q; if (act.to == null) act.to = Math.max(110, Math.min(270, walkX + (walkX > 200 ? -60 : 60))); walkX = act.from + (act.to - act.from) * ease(p); em = 'open'; look = (act.to > act.from ? 1 : -1) * 4; aL = -20 * q; aR = 20 * q; } break;
        case 'pounce': if (p < 0.4) { sy *= 1 - 0.15 * Math.sin(((p / 0.4) * Math.PI) / 2); em = 'wow'; } else { const u = (p - 0.4) / 0.6; y = -Math.sin(Math.PI * u) * 32; sx *= 1 + 0.08 * Math.sin(Math.PI * u); aL = -70; aR = 70; em = 'happy'; } break;
        case 'curl': { piv = true; const q = p < 0.25 ? ease(p / 0.25) : p > 0.85 ? 1 - ease((p - 0.85) / 0.15) : 1; sy *= 1 - 0.25 * q; sx *= 1 - 0.08 * q; aL = -80 * q; aR = 80 * q; em = 'closed'; rot = p > 0.3 && p < 0.8 ? ((p - 0.3) / 0.5) * 360 : 0; } break;
        case 'dig': aL = -40 + Math.sin(t * 18) * 40; aR = 40 + Math.sin(t * 18 + Math.PI) * 40; rot = 10; y = 2; em = 'closed'; if (Math.random() < 0.3) spawn('dust', walkX + (Math.random() - 0.5) * 40, 250); break;
        case 'tongue': mopen = true; em = 'happy'; rot = -4; if (p > 0.15 && !act.once) { act.once = 1; const K = META.k * 1.35; spawn('tongue', walkX + 4, 255 + (META.fy + 20) * K); } break;
        case 'tailflick': wag = true; rot = Math.sin(t * 12) * 3; em = 'happy'; flap = Math.sin(t * 20) * 15; break;
        case 'callout': mopen = Math.sin(t * 16) > 0; rot = -6; em = 'open'; flap = Math.sin(t * 25) * 20; break;
        case 'hopping': if (act.to == null) act.to = Math.max(110, Math.min(270, walkX + (Math.random() < 0.5 ? -70 : 70))); walkX = act.from + (act.to - act.from) * p; y = -Math.abs(Math.sin(p * Math.PI * 5)) * 12; em = 'happy'; break;
        case 'scratchhead': aR = -150 + Math.sin(t * 20) * 15; rot = -6; em = 'open'; if (!act.once) { act.once = 1; spawn('text', walkX - 40, 195, '？'); } break;
        case 'swing': rot = Math.sin(p * Math.PI * 4) * 20 * (1 - p * 0.3); y = -Math.abs(Math.sin(p * Math.PI * 4)) * 6; aL = 140; aR = -140; em = 'happy'; mopen = true; break;
        case 'pick': aL = -60 + Math.sin(t * 14) * 20; aR = 60 - Math.sin(t * 14 + 1) * 20; em = 'closed'; rot = Math.sin(t * 3) * 3; break;
        case 'graze': { const q = Math.sin(Math.PI * Math.min(1, p * 1.05)); rot = 16 * q; y = 4 * q; mopen = q > 0.5 && Math.floor(t * 6) % 2 === 0; em = 'closed'; } break;
        case 'prance': { const J = jumpS(p, 22, 3); y = J.y; sx *= J.sx; sy *= J.sy; } em = 'happy'; break;
        case 'earflick': look = Math.sin(t * 10) * 3; rot = Math.sin(t * 10) * 3; em = 'open'; break;
        case 'look': look = Math.sin(p * Math.PI * 2) * 5; rot = Math.sin(p * Math.PI * 2) * 4; break;
        case 'wag': wag = true; em = 'happy'; break;
        case 'walk': { const dir = act.to > act.from ? 1 : -1, s1 = Math.sin(p * Math.PI * 6); walkX = act.from + (act.to - act.from) * e; y = -Math.abs(s1) * 4; rot = s1 * 3 + dir * 3; aL = s1 * 20; aR = -aL; look = dir * 4; fL = Math.max(0, s1) * 6; fR = Math.max(0, -s1) * 6; } break;
        case 'tuck': { const s1 = Math.sin(p * Math.PI * 5); walkX = act.from + (act.to - act.from) * e; y = -Math.abs(s1) * 2; } break;
        case 'puff': y = p < 0.18 ? -Math.sin((p / 0.18) * Math.PI) * 16 : Math.sin(t * 40) * 0.6; sy *= 1.07; em = 'wow'; if (p < 0.05 && !act.once) { act.once = 1; spawn('text', walkX + 30, 185, '！'); } break;
        case 'run': { const dir = act.to > act.from ? 1 : -1, s1 = Math.sin(p * Math.PI * 12); walkX = act.from + (act.to - act.from) * e; y = -Math.abs(s1) * 9; rot = dir * 8 + s1 * 2; sy *= 1 - 0.04 * Math.abs(s1); aL = s1 * 40; aR = -aL; look = dir * 5; em = 'happy'; wag = true; fL = Math.max(0, s1) * 8; fR = Math.max(0, -s1) * 8; if (Math.random() < 0.25) spawn('dust', walkX - dir * 30, 252); } break;
        case 'hop': { const J = jumpS(p, 30); y = J.y; sx *= J.sx; sy *= J.sy; } aL = 40; aR = -40; flap = Math.sin(t * 30) * 25; break;
        case 'stretch': sy *= 1 + 0.12 * Math.sin(Math.PI * p); sx *= 1 - 0.06 * Math.sin(Math.PI * p); aL = 150 * Math.sin(Math.PI * p); aR = -aL; if (p > 0.25 && p < 0.75) em = 'closed'; break;
        case 'yawn': sy *= 1 + 0.08 * Math.sin(Math.PI * p); if (p > 0.2 && p < 0.8) { em = 'closed'; mopen = true; } break;
        case 'wave': aR = -120 + Math.sin(t * 14) * 25; mopen = p > 0.2 && p < 0.8; em = p > 0.3 ? 'happy' : 'open'; rot = -3; break;
        case 'dance': walkX = act.from + Math.sin(p * Math.PI * 4) * 18; y = -Math.abs(Math.sin(p * Math.PI * 8)) * 8; aL = 70 + Math.sin(t * 10) * 40; aR = -70 - Math.sin(t * 10) * 40; em = 'happy'; mopen = true; wag = true; rot = Math.sin(p * Math.PI * 8) * 6; flap = Math.sin(t * 25) * 20; if (Math.random() < 0.05) spawn('note', walkX + (Math.random() - 0.5) * 60, 195); break;
        case 'rumble': sy *= 1 - 0.05 * Math.abs(Math.sin(p * Math.PI * 6)); em = 'open'; rot = Math.sin(p * Math.PI * 6) * 2; if (Math.random() < 0.03) spawn('sweat', walkX + 26, 205); break;
        case 'shake': rot = Math.sin(t * 40) * 8; em = 'closed'; if (Math.random() < 0.3) spawn('dust', walkX + (Math.random() - 0.5) * 50, 225); break;
        /* 互動（側面圖）：每個 case 設定 act.pose（身體姿勢）、act.face（面向）、act.gait（移動步態），手、食物、球依側面圖的位置計算 */
        case 'pat': {
          // 摸頭：趴下、頭微微抬著，手在頭頂往後輕撫
          const T = t - act.t0, d = act.d, G = SG(), dir = faceOf(act);
          const inn = Math.max(0, Math.min(1, T / 0.4, (d - T) / 0.4)), ie = ease(inn), LH = G.LH * 0.4 * ie;
          const s = Math.max(0, (T - 0.4) / (d - 0.9)) * 3, ph = s % 1, stroking = T > 0.4 && T < d - 0.5;
          const fw = stroking ? (ph < 0.7 ? ease(ph / 0.7) : 1 - ease((ph - 0.7) / 0.3)) : 0;
          act.pose = { lie: ie, legs: lieLegs(ie), hdy: LH, hr: 4 + fw * 8, eye: T < 0.3 ? 'open' : 'happy', ears: -10 - fw * 22, tail: -72 * ie + (RM ? 0 : Math.sin(t * 14) * 14) };
          const headTop = 255 + G.lie * ie + G.hy + LH * G.k - G.hr * 0.95;
          em = 'happy'; wag = true;
          if (stroking && ph > 0.68 && ph < 0.72 && !act['h' + Math.floor(s)]) { act['h' + Math.floor(s)] = 1; spawn('heart', walkX + dir * G.hx, headTop - 14); }
          if (T > d - 0.5 && !act.burst) { act.burst = 1; for (let i = 0; i < 3; i++) spawn('heart', walkX + dir * (G.hx - 18 + i * 14), headTop - 8); }
          hand('pat', walkX + dir * (G.hx + 8 - fw * G.hr * 1.6), headTop + (stroking ? Math.sin(fw * Math.PI) * 2 : 0), -dir * fw * 12, dir, Math.min(1, inn * 2.5));
          const hf = $('hf'); if (hf) hf.setAttribute('transform', `scale(1,${stroking && ph < 0.7 ? 0.88 : 1})`);
        } break;
        case 'tickle': {
          // 搔癢：翻肚、四腳在空中亂踢，手戳肚子
          const T = t - act.t0, d = act.d, G = SG(), dir = faceOf(act);
          const inn = ease(Math.max(0, Math.min(1, T / 0.35, (d - T) / 0.35))), kick = RM ? 0 : 1, poke = Math.max(0, Math.sin(T * Math.PI * 3.5));
          if (BIRDS.includes(P.habit)) {
            /* 鳥：不翻肚，原地拍翅膀、跳一跳，手戳肚子 */
            const hop = RM ? 0 : Math.abs(Math.sin(T * 9)) * 14 * inn;
            y = -hop; em = 'happy';
            act.pose = { wing: RM ? -30 : -40 + Math.sin(t * 40) * 35, hr: -8 * inn, eye: 'happy', tail: RM ? 0 : Math.sin(t * 20) * 12 };
            hand('poke', walkX + dir * (G.hw * 0.55 + 6 + 10 * (1 - poke) + 70 * (1 - inn)), 255 + (G.bt + G.bb * 2) / 3 - 30 * (1 - inn), 0, dir);
            if (!act.said && T > 0.4) { act.said = 1; spawn('text', walkX - dir * 44, 200, '啾啾！'); }
            if (!RM && Math.random() < 0.08) spawn('feather', walkX + (Math.random() - 0.5) * 30, 255 + G.bt - hop);
            break;
          }
          act.pose = { tilt: 165 * inn, dy: -G.bb * inn, legs: [0, 1, 2, 3].map((i) => [Math.sin(T * 22 + i * 1.7) * 28 * kick * inn, (25 + Math.sin(T * 22 + i) * 20 * kick) * inn]), hdy: ((G.bt - G.hy + G.hr * 1.1) / G.k) * inn, hr: -140 * inn, eye: 'happy', tail: RM ? 0 : Math.sin(t * 18) * 25 };
          /* 翻過來後頭會轉到下面：往（翻過來的）上方移，讓頭靠在地上 */
          em = 'happy'; wag = true;
          hand('poke', walkX + dir * (8 + 10 * (1 - poke) + 70 * (1 - inn)), 255 + (G.bt - G.bb) * inn - 2 - 30 * (1 - inn), 0, dir);
          if (!act.said && T > 0.4) { act.said = 1; spawn('text', walkX - dir * 44, 200, '嘻嘻'); }
        } break;
        case 'five': {
          // 擊掌：用後腳站起來，近側前腳往前上方舉，手從前面迎上
          const T = t - act.t0, G = SG(), dir = faceOf(act);
          const inn = T < 0.5 ? ease(T / 0.5) : T > 1.2 ? 1 - ease(Math.min(1, (T - 1.2) / 0.5)) : 1, tau = -38 * inn, th = -97 * inn;
          act.pose = { piv: 'hind', tilt: tau, legs: [[th, -10 * inn], [-30 * inn, 20 * inn], [38 * inn, 0], [38 * inn, 0]], hr: 22 * inn, eye: T > 0.55 ? 'happy' : 'open', tail: RM ? 0 : Math.sin(t * 16) * 20 };
          const sx0 = 0.55 * G.hw, sy0 = G.bt + 0.73 * (G.bb - G.bt), L = -sy0, a = (th * Math.PI) / 180;
          const [px, py] = rotP(sx0 - Math.sin(a) * L, sy0 + Math.cos(a) * L, -0.55 * G.hw, 0, tau);
          const tgx = walkX + dir * (px + 10), tgy = 255 + py;
          hand('open', walkX + dir * 260 + (tgx - walkX - dir * 260) * inn, tgy);
          em = T > 0.55 ? 'happy' : 'open';
          if (T > 0.55 && !act.hit) { act.hit = 1; SND.clap(); for (let i = 0; i < 6; i++) spawn('star', tgx, tgy); }
        } break;
        case 'feed': {
          // 餵食：站著，手拿食物到嘴前，咬三口
          const T = t - act.t0, G = SG(), dir = faceOf(act);
          const fx0 = walkX + dir * (G.hx + G.hr * 1.15 + 6), fy0 = 255 + G.hy + G.hr * 0.35, off = walkX + dir * 240;
          let hdx = 0, hr = 0, eye = 'open';
          if (T < 0.8) { const q = ease(T / 0.8), x = off + (fx0 - off) * q; hand('hold', x, fy0, 0, dir); held(act.food, 0, x, fy0); eye = T > 0.35 ? 'wow' : 'open'; hr = -6 * q; }
          else if (T < 3.4) {
            const b = T > 3.2 ? 3 : T > 2.4 ? 2 : T > 1.6 ? 1 : 0;
            if (b > act.lastBite) { act.lastBite = b; for (let i = 0; i < 4; i++) spawn('crumb', fx0, fy0 + 4); }
            const since = T - [0.8, 1.6, 2.4, 3.2][b], chomp = b > 0 && since < 0.25;
            if (b < 3 || since < 0.1) held(act.food, b, fx0, fy0);
            hand('hold', fx0, fy0, 0, dir);
            hdx = chomp ? 3 : 0; hr = chomp ? 12 : 2; eye = chomp ? 'happy' : 'open';
          } else if (T < 4) { const q = ease((T - 3.4) / 0.6); hand('open', fx0 + (off - fx0) * q, fy0 - 20 * q); eye = 'happy'; }
          else { eye = 'happy'; wag = true; if (act.fav && Math.random() < 0.08) spawn('heart', walkX + (Math.random() - 0.5) * 40, 200); }
          act.pose = { hdx, hr, eye, tail: RM ? 0 : Math.sin(t * (T > 4 ? 16 : 6)) * (T > 4 ? 22 : 8) };
          em = eye;
        } break;
        case 'ball': {
          // 玩球：看手裡的球 → 球丟出去 → 跑去追（側面跑步）→ 撲上去 → 狗叼回來、貓趴著撥球、其他趴著抱球
          const T = t - act.t0, d = act.d, G = SG(), dir = act.dir, cx = act.cx, Gr = 250; let bx, by;
          const hx = cx - dir * 95, hyy = 150;
          act.gait = null; act.pose = null;
          if (T < 1) { const q = ease(Math.min(1, T / 0.45)); const hX = hx - dir * (1 - q) * 160, hY = hyy + Math.sin(T * 10) * 7 * (T > 0.45 ? 1 : 0); hand('hold', hX, hY, 0, dir > 0 ? -1 : 1); bx = hX; by = hY; act.face = -dir; act.pose = { hr: -18, eye: T < 0.35 ? 'wow' : 'happy', tail: RM ? 0 : Math.sin(t * 16) * 22 }; y = -Math.abs(Math.sin(T * 12)) * 5; }
          else if (T < 1.5) {
            const u = (T - 1) / 0.5;
            if (T < 1.4) { const v = Math.min(1, u * 1.3); hand('hold', hx + dir * (28 * Math.sin(Math.PI * Math.min(1, u * 2)) - 150 * Math.max(0, u - 0.4)), hyy - 14 * Math.sin(Math.PI * v), dir * (-25 * Math.sin(Math.PI * v)), dir > 0 ? -1 : 1); }
            bx = hx + (act.land - hx) * u; by = hyy + (Gr - hyy) * u - Math.sin(Math.PI * u) * 80; act.br = (act.br || 0) + dir * 12;
            act.face = bx >= walkX ? 1 : -1; act.pose = { hr: -22, eye: 'wow' };
          } else if (T < 2.8) {
            const u = (T - 1.5) / 1.3; bx = act.land + dir * 55 * ease(u); const bf = (BALLS.find((x) => x[0] === ballK) || BALLS[0])[2]; by = Gr - Math.abs(Math.sin(u * Math.PI * 2.5)) * 30 * bf * (1 - u); act.br += dir * 14 * (1 - u);
            if (Math.abs(Math.sin(u * Math.PI * 2.5)) < 0.06 && u < 0.8 && !act['b' + Math.round(u * 5)]) { act['b' + Math.round(u * 5)] = 1; if (bf > 0.5) SND.bounce(); }
            walkX += (bx - dir * (G.hx + 20) - walkX) * 0.07; act.face = dir; act.gait = [16, 40]; em = 'happy'; wag = true;
          } else if (T < 3.3) {
            const u = (T - 2.8) / 0.5; if (act.px == null) { act.px = walkX; act.bxr = act.land + dir * 55; } bx = act.bxr; by = Gr; const J = jumpS(u, 30); walkX = act.px + (bx - dir * (G.hx + 6) - act.px) * ease(Math.max(0, (u - 0.22) / 0.6)); y = J.y; sx *= J.sx; sy *= J.sy; act.face = dir;
            act.pose = { tilt: -18 * Math.sin(Math.PI * u), legs: [[-60, 0], [-55, 0], [40, 0], [45, 0]], eye: u < 0.5 ? 'wow' : 'happy' };
          } else {
            const u = (T - 3.3) / (d - 3.3), h = P.habit;
            if (h === 'dog') {
              const back = cx - walkX; act.face = Math.abs(back) > 3 ? (back > 0 ? 1 : -1) : act.face; walkX += back * 0.05; if (Math.abs(back) > 6) act.gait = [9, 26];
              const mx = walkX + act.face * (G.hx + G.hr * 1.05), my = 255 + G.hy + G.hr * 0.45;
              if (u < 0.85) { bx = mx; by = my; } else { const v = (u - 0.85) / 0.15; bx = mx; by = my + (Gr - my) * v * v; }
              act.pose = { eye: 'happy', tail: RM ? 0 : Math.sin(t * 16) * 22 }; act.fin = bx;
            } else if (h === 'cat' || h === 'leopardcat') {
              const sw = Math.max(0, Math.sin(u * Math.PI * 4)), q = ease(Math.min(1, u * 5)); act.face = dir;
              const legs = lieLegs(q); legs[0] = [-74 * q - 40 * sw, 0];
              act.pose = { lie: q, legs, hdy: G.LH * 0.3 * q, eye: sw > 0.2 ? 'happy' : 'open', tail: -72 * q + (RM ? 0 : Math.sin(t * 6) * 10) };
              bx = walkX + dir * (G.hx + G.hr * 1.5 + sw * 10 + u * 8); by = Gr - sw * 6; act.br += dir * sw * 6; act.fin = bx;
            } else {
              const q = ease(Math.min(1, u * 5)); act.face = dir;
              act.pose = { lie: q, legs: lieLegs(q), hdy: G.LH * 0.6 * q, hr: 10 * q, eye: 'happy', tail: -72 * q + (RM ? 0 : Math.sin(t * 8) * 12) };
              bx = walkX + dir * (G.hx + G.hr * 0.6); by = Gr - 2; if (Math.random() < 0.05) spawn('heart', walkX + dir * G.hx, 200); act.fin = bx;
            }
          }
          $('ballfx').style.display = ''; $('bfb').setAttribute('transform', `translate(${r(bx)},${r(by)}) rotate(${r(act.br || 0)})`);
          $('bfs').setAttribute('transform', `translate(${r(bx)},${Gr + 12})`); $('bfs').setAttribute('rx', r(12 * Math.max(0.4, 1 - (Gr - by) / 160))); const bgr = $('ballg'); if (bgr) bgr.style.display = 'none';
        } break;
        case 'bath': {
          // 洗澡：站著，海綿沿著背刷、冒泡泡 → 甩水 → 香香亮晶晶（貓不喜歡水：耳朵往後貼）
          const T = t - act.t0, d = act.d, G = SG(), dir = faceOf(act), catL = P.habit === 'cat' || P.habit === 'leopardcat';
          if (p < 0.65) {
            const e1 = d * 0.65, inn = T < 0.4 ? ease(T / 0.4) : T > e1 - 0.4 ? 1 - ease(Math.min(1, (T - (e1 - 0.4)) / 0.4)) : 1, a = T * 7;
            hand('sponge', walkX + Math.cos(a) * G.hw * 0.55 + dir * 130 * (1 - inn), 255 + G.bt + 2 + Math.sin(a) * 6 - 70 * (1 - inn), Math.sin(a) * 15, dir);
            act.pose = { eye: catL ? 'sad' : 'closed', ears: catL ? -32 : -8, hr: 6 };
            if (Math.random() < 0.35) spawn('bubble', walkX + (Math.random() - 0.5) * 2 * G.hw, 255 + G.bt + Math.random() * (G.bb - G.bt));
          } else if (p < 0.85) { act.pose = { tilt: RM ? 0 : Math.sin(t * 42) * 8, eye: 'closed', ears: RM ? 0 : Math.sin(t * 42) * 20 }; if (Math.random() < 0.6) spawn('drop', walkX, 255 + (G.bt + G.bb) / 2); }
          else { act.pose = { eye: 'happy', tail: RM ? 0 : Math.sin(t * 14) * 18 }; if (Math.random() < 0.25) spawn('sparkle', walkX + (Math.random() - 0.5) * 2 * G.hw, 200 + Math.random() * 45); }
        } break;
        /* 狀態的對應動作 */
        case 'lick': { const bd = hasProp('bowl') && walkX > 330 ? -1 : 1; look = bd * 5; rot = bd * 4; mopen = p > 0.25 && p < 0.85 && Math.sin(t * 14) > 0.2; if (p > 0.5 && !act.once) { act.once = 1; spawn('drop', walkX + 6, 230); } } break;
        case 'scratch': aR = 120 + Math.sin(t * 30) * 22; rot = -6 + Math.sin(t * 30) * 1.5; em = 'closed'; if (Math.random() < 0.12) spawn('dust', walkX + 24, 195 + Math.random() * 20); break;
        case 'doze': if (p < 0.78) { const q = ease(p / 0.78); piv = true; rot = 9 * q + Math.sin(t * 2) * 1.5 * q; sy *= 1 - 0.06 * q; y = 2 * q; em = p > 0.12 ? 'closed' : 'open'; aL = aR = 0; } else { const q = (p - 0.78) / 0.22; em = 'wow'; y = -Math.sin(Math.PI * q) * 8; if (!act.once) { act.once = 1; spawn('text', walkX + 46, 170, '！'); } } break;
        case 'sigh': { const q = Math.sin(Math.PI * p); sy *= 1 - 0.09 * q; sx *= 1 + 0.04 * q; aL = -10 * q; aR = 10 * q; em = p > 0.3 && p < 0.8 ? 'closed' : 'open'; if (p > 0.35 && !act.once) { act.once = 1; spawn('text', walkX + 46, 172, '唉～'); } } break;
        case 'kick': { const s1 = Math.sin(t * 9); fR = Math.max(0, s1) * 7; look = 3; rot = 3; y = 1; if (s1 > 0.95 && Math.random() < 0.5) spawn('dust', walkX + 22, 250); } break;
        case 'shiver': sx *= 1 + 0.025 * Math.sin(t * 70); rot = Math.sin(t * 55) * 2.5; sy *= 0.94; em = 'closed'; aL = -30; aR = 30; if (Math.random() < 0.02) spawn('sweat', walkX + 24, 200); break;
        case 'sneeze': if (p < 0.45) { const q = ease(p / 0.45); piv = true; rot = -9 * q; sy *= 1 + 0.05 * q; em = 'closed'; } else { const q = (p - 0.45) / 0.55; piv = true; rot = 12 * (1 - q) * (q < 0.2 ? q / 0.2 : 1); em = q < 0.3 ? 'closed' : 'open'; mopen = q < 0.25; if (!act.once) { act.once = 1; spawn('text', walkX + 48, 172, '哈啾！'); for (let i = 0; i < 4; i++) spawn('drop', walkX + 10, 230); } } break;
        case 'bounce': { const J = jumpS(p, 16, 3); y = J.y; sx *= J.sx; sy *= J.sy; } em = 'happy'; wag = true; aL = 60; aR = -60; if (p > 0.5 && !act.once) { act.once = 1; spawn('heart', walkX, 185); } break;
        case 'hum': em = 'happy'; rot = Math.sin(t * 4) * 6; wag = true; mopen = Math.sin(t * 6) > 0.4; if (Math.random() < 0.04) spawn('note', walkX + 24, 195); break;
        case 'spin': { const J = jumpS(p, 18); y = J.y; sy *= J.sy; sx *= J.sx * (p > 0.22 && p < 0.82 ? Math.cos(((p - 0.22) / 0.6) * Math.PI * 2) : 1); } em = 'happy'; aL = 90; aR = -90; break;
        case 'jump': { const J = jumpS(p, 38, 2); y = J.y; sx *= J.sx; sy *= J.sy; } em = 'star'; mopen = true; aL = 130; aR = -130; flap = Math.sin(t * 30) * 25; if (Math.random() < 0.12) spawn('star', walkX + (Math.random() - 0.5) * 70, 190); break;
        case 'evolve': { const q = Math.sin(p * Math.PI * 8); sx *= 1 + 0.08 * q; sy *= 1 - 0.08 * q; em = p < 0.35 ? 'wow' : 'happy'; if (p > 0.5 && !stageSwapped) swapStage(); if (Math.random() < 0.15) spawn('sparkle', walkX + (Math.random() - 0.5) * 90, 170 + Math.random() * 60); if (Math.random() < 0.08) spawn('star', walkX + (Math.random() - 0.5) * 90, 180); } break;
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
      if (p >= 1 && n === 'ball') { ballX = Math.max(30, Math.min(370, act.fin ?? walkX + 20)); $('ballfx').style.display = 'none'; drawProps(); }
      if (p >= 1) { if (n === 'bath') say('洗香香了！（互動不影響狀態；乾淨度要靠待辦清空喔）'); act = null; idleNext = t + 3; }
    }
    /* 病倒：躺著、眼睛轉圈圈（不打呼） */
    if (sleeping && !act) { em = F === 'down' ? 'open' : 'closed'; aL = aR = 0; flap = 0; if (hasProp('bed') && !RM) walkX += (80 - walkX) * 0.02; if (F !== 'down' && t - lastZ > 1.6) { lastZ = t; spawn('z', walkX + (walkX < 200 ? 30 : -30), 212); SND.snore(); } }
    if (em === 'open' && F !== 'down' && t > blinkT) { blinkOn = t + 0.14; blinkT = t + 2 + Math.random() * 3; }
    /* 躺：睡覺、病倒、趴著的動作；側面動作：抓癢、撥地板 */
    const an = act ? act.n : '', lie = sleeping && !act ? (F === 'down' ? 'down' : 'sleep') : LIE_ACT[an] ? an : '', sideAct = SIDE_ACT[an] ? an : '';
    const gait = (act && IA[an] && (act.gait || [0, 0])) || (act && ((act.to != null && SIDE_GAIT[an]) || (SIDE_POSE[an] && [0, 0]))) || ((lie || sideAct) && [0, 0]);
    /* 坐姿與側面之間淡入淡出 0.18 秒，切換那一下身體微微壓扁 */
    if (!!gait !== viewSide) { viewSide = !!gait; viewT = t; }
    const va = RM ? 1 : Math.min(1, (t - viewT) / 0.18);
    if (va < 1) { sy *= 1 - 0.05 * Math.sin(Math.PI * va); sx *= 1 + 0.025 * Math.sin(Math.PI * va); }
    $('pa').style.display = !viewSide || va < 1 ? '' : 'none'; $('ps').style.display = viewSide || va < 1 ? '' : 'none';
    $('pa').style.opacity = viewSide ? r(1 - va) : r(va); $('ps').style.opacity = viewSide ? r(va) : r(1 - va);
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
      if (RS.bo && RS.bp) { RS.bo.style.display = arch ? 'none' : ''; RS.bp.style.display = arch ? '' : 'none'; }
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
      $('ps').setAttribute('transform', `scale(${r(tk * sx * 108) / 100},${r(sy * 108) / 100})`);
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
        const shake = lie === 'shiver' && !RM ? Math.sin(t * 70) * 0.025 : 0;
        $('ps').setAttribute('transform', `translate(0,${r((SMETA.lie || 0) * 1.08 * inn)}) scale(${r(tk * (1 + shake) * 108) / 100},${r(syL * 108) / 100})`);
        /* 長腿的鹿前腳也折在胸前（不往前伸） */
        const foldF = P.habit === 'deer';
        if (!bird) RS.legs.forEach((el, i) => { const hind = i >= 2; setT(el, `rotate(${r((hind ? -70 : foldF ? -40 : lie === 'down' ? -84 : -74) * inn)})`); setT(RS.knees[i], `rotate(${r((hind ? 140 : foldF ? 125 : 4) * inn)})`); });
        const LH = SMETA.lieHead || 0;
        let hx = -2, hy = LH, hr = 12, ey = 'closed';
        if (lie === 'down') { hy = LH + 3; hr = 20; ey = 'dizzy'; }
        else if (lie === 'sigh') { hr = 8; ey = q > 0.3 && q < 0.8 ? 'closed' : 'sad'; }
        else if (lie === 'shiver') { hx = -3; hr = 14; if (!RM) hx += Math.sin(t * 60) * 0.6; }
        else if (lie === 'doze') { if (q < 0.78) { const w = q / 0.78; hy = LH * (0.5 + 0.5 * w); hr = 4 + 12 * w + (RM ? 0 : Math.sin(t * 2.6) * 3 * w); ey = q > 0.12 ? 'closed' : 'open'; } else { const w = (q - 0.78) / 0.22; hy = LH * 0.4 - Math.sin(Math.PI * w) * 4; hr = -6; ey = 'wow'; } }
        setT(RS.hd, `translate(${r(hx)},${r(hy * inn)}) rotate(${r(hr * inn)})`);
        eyeTo(ey);
        for (const el of [RS.en, RS.ef]) setT(el, `rotate(${lie === 'doze' && q >= 0.78 ? 6 : -22})`);
        setT(RS.tl, `rotate(${r((bird || P.habit === 'pangolin' ? -8 : -72) * inn + (RM || lie === 'down' ? 0 : Math.sin(t * 1.5) * 4))})`);
        if (RS.wg) setT(RS.wg, 'rotate(0)');
      } else if (QP) {
        /* 互動的姿勢：趴下（lie）、整個身體轉動（tilt，以身體中心或後腳為軸）、腳、頭、眼睛、耳朵、尾巴 */
        const G = SG(), piv = QP.piv === 'hind' ? [-dir * 0.55 * G.hw, 0] : [0, (G.bt + G.bb) / 2];
        if (QP.lie || QP.tilt || QP.dy) $('ps').setAttribute('transform', `translate(0,${r((QP.lie || 0) * G.lie + (QP.dy || 0))}) rotate(${r(dir * (QP.tilt || 0))},${r(piv[0])},${r(piv[1])}) scale(${r(tk * sx * 108) / 100},${r(sy * 108) / 100})`);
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
      }
    }
    $('pp').setAttribute('transform', `translate(${r(walkX)},${r(255 + y)})`);
    // 鏡頭跟著寵物平移（viewBox 寬＝依畫面比例）；拖曳環顧時暫停跟隨
    if (!AR) {
      const W = innerWidth || 400, Hh = innerHeight || 300, vw = Math.min(400, 300 * W / Hh);
      const want = vw < 399 ? Math.max(0, Math.min(400 - vw, walkX - vw / 2)) : 0;
      if (camX == null) camX = want;
      else if (now >= manualUntil) camX += wrapD(want - camX) * (RM ? 1 : 0.06);
      // 取離寵物最近的那一圈來畫，寵物永遠在主圈
      const vx = camX + LOOP * Math.round((walkX - camX - vw / 2) / LOOP);
      SVG.setAttribute('viewBox', `${r(vx)} 0 ${r(vw)} 300`);
    }
    $('pa').setAttribute('transform', `rotate(${r(rot)},0,${piv ? r((META.top / 2) * META.k * 1.35) : 0}) scale(${r(sx * 135) / 100},${r(sy * 135) / 100})`);
    if (RM) { handOn = false; heldOn = false; }
    $('hand').style.display = handOn ? '' : 'none'; $('held').style.display = heldOn ? '' : 'none';
    $('shadow').setAttribute('opacity', r(Math.max(0.05, 0.16 * (1 + y / 60)) * 100) / 100);
    /* 地面影子：側面時跟著身體長度拉長、往頭的方向偏一點 */
    $('shadow').setAttribute('rx', r(viewSide && SMETA ? SMETA.hw * 1.3 : 56 * META.k));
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
      if (R.el) [[R.el, -1], [R.er, 1]].forEach(([el, sd]) => { if (!el) return; const a = frightF ? 35 : 0; el.setAttribute('transform', a ? `rotate(${sd * a},${el.dataset.bx},${el.dataset.by})` : ''); });
      if (R.al) R.al.setAttribute('transform', `rotate(${r(aL)})`);
      if (R.fl) { R.fl.setAttribute('transform', `translate(0,${r(-fL)})`); R.fr.setAttribute('transform', `translate(0,${r(-fR)})`); }
      if (R.ar) R.ar.setAttribute('transform', `rotate(${r(aR)})`);
      if (R.wl) { R.wl.setAttribute('transform', `rotate(${r(-flap)})`); R.wr.setAttribute('transform', `rotate(${r(flap)})`); }
      for (const a of amb) a.upd(a.el, t);
    }
    drawEmote(t, F, sleeping, gait, y);
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i], a = (t - f.t0) / f.life;
      if (a >= 1) { f.el.remove(); fx.splice(i, 1); continue; }
      const dt = t - f.t0; let X = f.x + f.vx * dt, sc = 1;
      const Y = f.y + f.vy * dt + (f.type === 'crumb' || f.type === 'dust' || f.type === 'drop' ? 140 * dt * dt : 0);
      if (f.type === 'z') { X += Math.sin(dt * 3) * 6; sc = 0.7 + a * 0.8; }
      if (f.type === 'glow') sc = 1 + a * 5;
      if (f.type === 'bubble') { X += Math.sin(dt * 4 + f.ph) * 6; sc = 0.6 + a * 0.8; }
      if (f.type === 'note') X += Math.sin(dt * 5 + f.ph) * 8;
      f.el.setAttribute('transform', `translate(${r(X)},${r(Y)}) scale(${r(sc * 100) / 100})`);
      f.el.setAttribute('opacity', r((f.type === 'glow' ? 0.9 : 1) * (1 - a * a) * 100) / 100);
    }
    requestAnimationFrame(frame);
  }
  /* 頭上的心情小圖示：每 8 秒冒出來 3 秒（減少動態時一直顯示）；睡覺（已有 Z）、互動、側身走路時不顯示，病倒一直顯示 */
  let emoEl = null, emoFace = '';
  function drawEmote(t, F, sleeping, gait, y) {
    if (!emoEl) { emoEl = document.createElementNS('http://www.w3.org/2000/svg', 'g'); emoEl.setAttribute('id', 'emo'); $('fx').parentNode.insertBefore(emoEl, $('fx')); }
    if (emoFace !== F) { emoFace = F; emoEl.innerHTML = petEmoteSvg(F, C); }
    const ph = t % 8, show = F === 'down' || (!sleeping && !gait && !busy() && (RM || ph < 3));
    if (!show || !emoEl.firstChild) { emoEl.style.display = 'none'; return; }
    const sc = RM || F === 'down' ? 1 : Math.min(1, ph / 0.25) * (ph > 2.7 ? Math.max(0, (3 - ph) / 0.3) : 1);
    /* 病倒時趴著（側面圖）：放在頭的上方 */
    const side = !!gait, dir = walkX < 200 ? 1 : -1, k = META.k * 1.35;
    const ex = side ? walkX + dir * SMETA.hw * 1.08 * 0.9 : walkX + META.hw * k * 0.72 + 14, ey = side ? 255 + y + (SMETA.top + (SMETA.lie || 0)) * 1.08 + 4 : 255 + y + META.top * k - 10;
    emoEl.style.display = '';
    emoEl.setAttribute('transform', `translate(${r(ex)},${r(ey + (RM ? 0 : Math.sin(t * 3) * 1.5))}) scale(${r(sc * 140) / 100})`);
  }
  function swapStage() { stageSwapped = true; if (pendingStage != null) { S.stage = pendingStage; pendingStage = null; } drawPet(); spawn('glow', walkX, 215); }

  /* App 傳來的指令 */
  const busy = () => act && ['pat', 'tickle', 'five', 'feed', 'bath', 'ball'].includes(act.n);
  const wake = () => { if (manualSleep) { manualSleep = false; post({ type: 'sleep', on: false }); } };
  const interact = (kind) => { if (busy()) return false; wake(); play(kind, { pat: 3.2, tickle: 1.8, five: 1.8, feed: 5, ball: 5, bath: 3.4 }[kind]); if (kind === 'pat') SND.pat(); return true; };
  window.petCmd = function (m) {
    if (m.type !== 'update') manualUntil = 0;
    switch (m.type) {
      case 'update': {
        const stageChanged = m.stage != null && m.stage !== S.stage;
        if (m.parts) P = m.parts;
        if (m.scene) B = m.scene;
        const prevFace = petFaceOf(S);
        if (m.look) Object.assign(S, m.look);
        /* 表情一變（例如剛變餓）先做一次對應動作 */
        const faceChanged = petFaceOf(S) !== prevFace;
        if (m.motions) MOT = m.motions;
        if (m.faceMotions) FMOT = m.faceMotions;
        if (m.habits) HAB = m.habits;
        if (m.favorite) FAV = m.favorite;
        if (stageChanged) S.stage = m.stage;
        handKey = ''; drawBg(); drawPet();
        if (m.chirp) SND.chirp();
        if (faceChanged && !act && !manualSleep) playFace(petFaceOf(S));
        break;
      }
      case 'motion': { const mm = motOf(m.name); if (!mm || busy()) break; wake(); play(mm[0], mm[2]); if (mm[3]) say(mm[3]); break; }
      case 'interact': {
        if (m.food) food = m.food;
        if (m.ball) { ballK = m.ball; $('bfb').innerHTML = petBallSvg(ballK, C); drawProps(); }
        if (m.kind === 'ball' && !hasProp('ball')) { B = { ...B, props: [...B.props, 'ball'] }; drawProps(); }
        if (interact(m.kind)) post({ type: 'interacted', kind: m.kind });
        break;
      }
      case 'sleep': manualSleep = !!m.on; act = null; if (manualSleep) say('Zz… 晚安'); else { play('stretch', 1.6); say('早安！今天也一起加油'); } break;
      case 'celebrate':
        wake();
        if (m.kind === 'evolve') { pendingStage = m.stage; play('evolve', 2.4); SND.evolve(); }
        else { play('jump', 1.2); SND.level(); }
        break;
      case 'sound': muted = !m.on; break;
      case 'skin': skin = m.skin; handKey = ''; break;
    }
  };
  window.addEventListener('message', (e) => { if (e.data && e.data.petCmd) window.petCmd(e.data.petCmd); });
  // 點寵物：上半身摸頭、下半身搔癢
  $('pp').addEventListener('click', (e) => { if (dragged) { dragged = false; return; } const b = $('pa').getBoundingClientRect(); const k = e.clientY < b.top + b.height * 0.55 ? 'pat' : 'tickle'; if (interact(k)) post({ type: 'interacted', kind: k }); });

  document.body.style.background = AR ? 'transparent' : C.art.stage;
  $('bfb').innerHTML = petBallSvg(ballK, C);
  drawBg(); drawPet();
  setInterval(() => { if (B.time === 'auto') drawBg(); }, 60000);
  requestAnimationFrame(frame);
  post({ type: 'ready' });
})();
