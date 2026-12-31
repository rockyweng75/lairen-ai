/* 電子寵物舞台的現畫寵物：把舞台現在在做的事換成 code-art 的動作，畫在舞台裡的 canvas 上。
 * player.js（播放器）在公開的 repo；繪圖核心與動物資料是私有的，建置 App 時才放進來（scripts/gen-pet-art.js）。
 * 沒有那些檔、畫不出來時，petLiveCast.on 是 false，engine.js 照舊用 SVG 畫。
 * 由 scripts/gen-pet-stage.js 嵌進舞台 HTML；挑動作的部分是純函式，單元測試在 app/__tests__/petLive.test.ts。
 */
/* global petAccSvg, petAccDef */
/* exported petLiveWant, petLiveKeep, petLiveCast, petLiveStore, petLiveAdd */
const PET_LIVE_APP = 'lairen-ai';
/** 每種動物放多大：Q 版的倉鼠、穿山甲本來就小，在舞台上放大一點，跟傢俱才相稱（1＝家貓） */
const PET_LIVE_SIZE = { rabbit: 1.05, hamster: 1.35, macaque: 1.12, bear: 1.2, owl: 1.12, cockatiel: 1.12, magpie: 1.08, pangolin: 1.12, deer: 0.95 };
/** 脖子長的，項圈往下移 */
const PET_LIVE_NECK = { deer: 0.3 };
/** 擊掌的位置：貓頭鷹抬的是腳，手掌放在身體前面，才不會擋住臉（單位同 touchAt） */
const PET_LIVE_PAW = { owl: { x: 0.36, y: 0.28 } };
/** 家貓一個身體單位畫幾像素；套件最大 0.4 */
const PET_LIVE_SCALE = 0.32, PET_LIVE_MAX = 0.4;
/** 坐著的家貓（含耳朵）高幾個身體單位、在舞台上原寸要多高 */
const PET_LIVE_CAT = 496, PET_LIVE_TALL = 118;

/* 這種動物沒有專屬動作時，依序換成別的。左邊是 App 的動作，右邊是 App 的動作或現畫的動作 */
const PET_LIVE_ALIAS = {
  goto: ['walk'], gorun: ['run', 'walk'], tuck: ['tuck', 'walk'], stalk: ['stalk', 'walk'], hopping: ['hopping', 'walk'],
  gazeout: ['lookback', 'sit'], shelter: ['sit'], shakedry: ['shake'], wrinkle: ['shake'], sniff: ['sniff', 'nose', 'graze', 'look'], snowsniff: ['sniff', 'nose', 'graze', 'look'], snowpounce: ['pounce', 'hop'],
  sprawl: ['flop', 'rest', 'sit'], huddle: ['shiver'], jump: ['jump', 'flutter', 'hop'], evolve: ['sit'], headtilt: ['headtilt', 'lookback', 'sit'], freeze: ['freeze', 'look'], scratchhead: ['scratchhead', 'scratch'],
  slowblink: ['slowblink', 'sit'], stuff: ['stuff', 'feed'], pant: ['pant', 'sit'], callout: ['callout', 'call'],
};
/** 沒在做事時的姿勢，每隔一陣子換一個 */
const PET_LIVE_REST = { sick: ['sick', 'rest'], hungry: ['sit', 'hungry'], sleepy: ['doze', 'rest'], bored: ['bored', 'rest'], down: ['sleep'], other: ['idle', 'sit', 'idle', 'rest'] };
/** 走路、跑步這類一停下來就要馬上換的 */
const PET_LIVE_GO = ['walk', 'fly', 'hopping', 'stalk', 'tuck'];

/** 圖裡沒有、要保留舞台算好的跳、轉、壓扁 */
const petLiveKeep = (act) => act.n === 'jump' || act.n === 'evolve' || (act.n === 'ball' && !!act.g && act.g.ph === 'pounce');

/**
 * 舞台現在在做的事 → 想要的動作，由前往後挑這種動物會的。
 * now 不等這一輪播完；fit 把一輪調成幾秒；hold 播到幾成就停住
 */
function petLiveWant({ act, p = 0, t = 0, sleeping = false, face = 'ok', moving = false, turn = 0, game = null, plan = null, flies = false }) {
  if (game) return { list: moving ? ['walk'] : ['look'], now: true };
  if (!act) {
    if (sleeping) return { list: ['sleep'], now: true };
    const list = PET_LIVE_REST[face] || PET_LIVE_REST.other;
    return { list: [list[turn % list.length], 'idle'] };
  }
  const n = act.n, g = act.g || {}, all = (...list) => ({ list: [...list, 'idle'], now: true });
  if (act.fu) {
    const J = act.jump, K = act.trick && act.trick.kind;
    if (J) return J.jp === 'walk' || J.jp === 'climb' ? all('walk') : J.fly ? all('fly') : { ...all('jump'), fit: act.tr ? act.tr.ent : 0 };
    if (act.fu.fx === 'tunnel') return all('walk');
    if (act.fu.fx === 'slide') return p < 0.3 ? all(flies ? 'fly' : 'walk') : all('sit');
    if (K === 'top') return all(act.peek ? 'look' : 'walk');
    if (K) return flies ? all('bob') : all(K === 'rear' ? 'reach' : 'five');
    /* 彈跳床：一輪剛好是一下 */
    return { ...all(plan || 'sit'), ...(act.fk === 'trampoline' && act.tr ? { fit: (act.d - act.tr.ent - act.tr.ext) / 4 } : {}) };
  }
  switch (n) {
    case 'pat': return all(g.touch || g.n ? 'pat' : 'sit', 'sit');
    case 'tickle': return all((g.en || 0) > 0.15 ? 'tickle' : 'sit');
    case 'five': return g.ph === 'down' ? all('sit') : { ...all('five'), ...(g.ph === 'hit' ? {} : { hold: 0.5 }) };
    case 'feed': return g.walking ? all('walk') : all(g.ct && !g.skip && (g.b >= 3 || t - g.ct < 0.9) ? 'feed' : 'look');
    case 'bath': return all(g.ph === 'shake' ? 'shake' : 'look');
    case 'ball':
      if (g.ph === 'pounce') return { ...all('jump', 'hop'), fit: 0.5 };
      /* 狗叼著球、球太遠要叼回來時不趴下玩 */
      if (g.ph === 'play' && act.pose && act.pose.lie) return all('ball');
      return all(act.gait ? 'run' : g.ph === 'rest' ? 'sit' : 'look');
    case 'jump': return { ...all(...PET_LIVE_ALIAS.jump), fit: act.d / 2 };
    case 'evolve': return all('sit');
    default: return all(...(PET_LIVE_ALIAS[n] || [n]));
  }
}

/** App 傳來的繪圖程式（養到哪一種才給哪一種）；重複給沒關係 */
function petLiveAdd(code) { if (!code || typeof codeArt === 'undefined') return; const s = document.createElement('script'); s.textContent = code; document.head.appendChild(s); s.remove(); }

/** 畫好的動作存在這台裝置（IndexedDB），下次開不用重畫；只留最近三種外型。不能存（網頁版的 sandbox）就不存 */
function petLiveStore() {
  const KEEP = 3, LIST = '_looks', wait = (q) => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  let open; try { if (!window.indexedDB) return undefined; const q = indexedDB.open('pet-live', 1); q.onupgradeneeded = () => q.result.createObjectStore('m'); open = wait(q); open.catch(() => {}); } catch (e) { return undefined; }
  const at = async (mode) => (await open).transaction('m', mode).objectStore('m');
  return {
    async get(key) { try { return await wait((await at('readonly')).get(key)); } catch (e) { return null; } },
    async set(key, pack) {
      try {
        await wait((await at('readwrite')).put(pack, key));
        const look = key.split('/')[0], was = (await wait((await at('readonly')).get(LIST))) || [];
        if (was[0] === look) return;
        const now = [look, ...was.filter((k) => k !== look)], old = now.splice(KEEP);
        await wait((await at('readwrite')).put(now, LIST));
        for (const k of old) await wait((await at('readwrite')).delete(IDBKeyRange.bound(`${k}/`, `${k}/\uffff`)));
      } catch (e) { /* 空間不夠就不存，下次再畫 */ }
    },
  };
}

/**
 * 一隻現畫的寵物，放進舞台的 <g>。原點是腳下的地面，單位是舞台座標；圖面向左，往右時左右翻。
 * unit：原寸（PET_LIVE_TALL）再乘幾倍；workers：背景工作幾個，八核心以上用三個；first：先在背景畫好哪些動作
 */
function petLiveCast(el, { C, still = false, workers = (navigator.hardwareConcurrency || 4) >= 8 ? 3 : 2, first = [], store, onChange = () => {} }) {
  const NS = 'http://www.w3.org/2000/svg', r = (n) => Math.round(n * 100) / 100;
  const box = document.createElementNS(NS, 'foreignObject'), cv = document.createElement('canvas'), wear = document.createElementNS(NS, 'g');
  cv.style.display = 'block'; box.style.pointerEvents = 'none'; box.style.overflow = 'visible'; box.appendChild(cv); el.appendChild(box); el.appendChild(wear);
  let pet = null, frame = null, id = '', who = '', kind = '', stop = null, parts = {}, slot = '', W = 0, H = 0, u = 1, k = 1, wish = '', drawn = '', side = 1, shown = 1, flipT = -9, bornT = -9, turn = 0, turnT = 0, fast = false;
  const plans = {}, has = (m) => !!m && !!pet && Object.prototype.hasOwnProperty.call(pet.motions, m);
  /** App 的動作或現畫的動作，由前往後挑會的 */
  const pick = (list) => { for (const n of list) { const m = codeArt.motionFrom(PET_LIVE_APP, who, n) || n; if (has(m)) return m; } return 'idle'; };
  const self = {
    /** ready 畫得出來了；busy 還在畫第一張 */
    get on() { return !!pet; }, get busy() { return !pet && !!stop; }, get kind() { return kind; },
    /** 換外型。回傳 false 是畫不出來（沒有這種動物的檔），照舊用 SVG */
    set(next) {
      parts = next; if (typeof codeArt === 'undefined') return false;
      let to; try { to = codeArt.lookFrom(PET_LIVE_APP, next); codeArt.info({ who: to.who }); } catch (e) { self.close(); return false; }
      const now = JSON.stringify(to); if (now === id) { dress(); return true; }
      id = now; if (stop) stop.abort(); const ctl = (stop = new AbortController()), of = codeArt.animals().find((a) => a.id === to.who).of, size = PET_LIVE_SIZE[of] || 1, scale = Math.min(PET_LIVE_MAX, Math.round(PET_LIVE_SCALE * size * 100) / 100);
      codeArt.createPet(to.who, { look: to.look, scale, workers, store, keep: 24, signal: ctl.signal }).then((made) => {
        if (stop !== ctl) return;
        const old = pet; pet = made; if (old) old.close(); who = to.who; kind = of; u = ((PET_LIVE_TALL / PET_LIVE_CAT) * size) / scale; wish = 'idle'; drawn = ''; bornT = old ? -9 : performance.now() / 1000; for (const f in plans) delete plans[f];
        frame = pet.update(0); dress(); onChange();
        const links = Object.keys(pet.motions).filter((m) => !pet.motions[m].loop && first.some((n) => m.split('>').includes(pick([n]))));
        pet.prepare([...new Set(first.map((n) => pick([n])))].flatMap((m) => [m, ...links.filter((l) => l.split('>').includes(m))]).filter((m, i, a) => a.indexOf(m) === i)).catch(() => {});
      }, () => { if (stop === ctl) { self.close(); onChange(); } });
      return true;
    },
    close() { if (stop) stop.abort(); if (pet) pet.close(); stop = pet = frame = null; id = ''; },
    pick,
    /** 這件傢俱要做什麼動作（code-art 的傢俱規範） */
    plan(key) { if (!(key in plans)) { try { const s = codeArt.furnPlan(who, key).steps.find((x) => x.path === 'stay' || x.path === 'roam'); plans[key] = s ? s.motion : null; } catch (e) { plans[key] = null; } } return plans[key]; },
    /** 沒在做事時第幾個姿勢：每 10 秒左右換 */
    turn(t) { if (t > turnT) { turnT = t + 9 + Math.random() * 6; turn++; } return turn; },
    /** 過了 dt 秒；want 來自 petLiveWant，v 是現在每秒走幾個舞台單位，dir 面向 1 右／-1 左 */
    step(t, dt, want, v, dir) {
      if (!pet) return;
      const m = pick(want.list);
      if (m !== wish) { fast = !!want.now || PET_LIVE_GO.includes(wish); wish = m; pet.play(m, fast).then(() => { if (still && wish === m) for (let i = 0; i < 40 && (pet.motion !== m || i === 39); i++) pet.update(0.4); }).catch(() => {}); }
      if (dir && dir !== side) { side = dir; flipT = still ? -9 : t; }
      const q = Math.min(1, (t - flipT) / 0.2); shown = side * (q < 1 ? Math.max(0.15, Math.abs(1 - 2 * q)) * (q < 0.5 ? -1 : 1) : 1);
      let rate = 1; const now = pet.motion, loop = pet.motions[now].loop;
      if (!loop) rate = fast ? 2 : 1.3;
      else if (now === wish) {
        const go = pet.speed(now) * u * k;
        if (want.fit) rate = pet.seconds(now) / want.fit;
        else if (v > 4 && go > 0) rate = v / go;
        /* 播到要停的地方就停住（舉著前腳等擊掌） */
        if (want.hold && frame && frame.index >= Math.floor(pet.seconds(now) * 8 * want.hold)) rate = 0;
      }
      frame = pet.update(still ? 0 : dt * Math.max(0, Math.min(3, rate))); pet.place(0, 0); frame = pet.update(0); paint();
    },
    /** 擺好：s 是縮放（成長階段、舞台大小），其他是舞台算好的壓扁與旋轉 */
    pose(t, s, { sx = 1, sy = 1, spin = 0, piv = false } = {}) { k = s; const b = still ? 1 : Math.min(1, (t - bornT) / 0.25), e = 0.7 + 0.3 * b; el.setAttribute('transform', `rotate(${r(spin)}${piv && this.at ? `,0,${r(this.at.top / 2)}` : ''}) scale(${Math.round(-shown * sx * u * k * e * 1000) / 1000},${Math.round(sy * u * k * e * 1000) / 1000})`); },
    /** 頭、身體在哪裡（舞台單位，離腳下多遠）：手、食物、球、泡泡照這個放 */
    get at() {
      if (!pet || !frame || !frame.head) return null; const f = u * k, [tx, ty, ex, ey] = frame.head, [, , , w, h, ox] = frame.image, X = (x) => -side * x * f;
      return { hx: X((tx + ex) / 2), eyeX: X(ex), top: ty * f, eye: ey * f, hr: (pet.head / 2) * f, hw: (w / 2) * f, x: X(ox + w / 2), high: h * f };
    },
    /** 舉起來的前腳（鳥是腳）在哪裡：往臉的方向、往上 */
    get paw() { const f = codeArt.tables().CAT_HIGH * (((PET_LIVE_TALL / PET_LIVE_CAT) * (PET_LIVE_SIZE[kind] || 1))) * k, { x, y } = PET_LIVE_PAW[kind] || codeArt.touchAt(who, 'five'); return { x: Math.max(0.2, x) * f, y: y * f }; },
    get side() { return side; }, get motion() { return pet ? pet.motion : ''; },
    get move() { return !!pet && PET_LIVE_GO.includes(pet.motion); },
  };
  function paint() {
    const [page, sx, sy, , , ox, oy] = frame.image, w = frame.image[3], h = frame.image[4], key = `${page}_${sx}_${sy}`, p = frame.prop; if (!page) return;
    /* 圖比現在的畫布大就放大畫布；多留一點，免得一直改 */
    const mw = Math.max(-ox, ox + w) + 2, mh = Math.max(-oy, 0) + 2, md = Math.max(0, oy + h) + 2;
    if (mw * 2 > W || mh + 24 > H) { W = Math.max(W, Math.ceil(mw * 2.2)); H = Math.max(H, Math.ceil(mh * 1.1 + 24)); cv.width = W; cv.height = H; for (const [a, v] of [['x', -W / 2], ['y', -(H - 24)], ['width', W], ['height', H]]) box.setAttribute(a, v); drawn = ''; }
    if (key !== drawn || p || md > 24) { drawn = key; const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.translate(W / 2, H - 24); g.imageSmoothingEnabled = true; pet.draw(g, 1); }
    /* 配件跟著頭：帽子對頭頂、眼鏡對兩眼中間、項圈對脖子。頭轉向側面時眼鏡變窄，轉到背面就看不到 */
    if (!slot || !frame.head) return;
    const [tx, ty, ex, ey, tilt, look] = frame.head, s = pet.head / 92, c = Math.cos((look * Math.PI) / 180), d = Math.sin((look * Math.PI) / 180);
    if (slot === 'face') wear.setAttribute('transform', `translate(${r(ex)},${r(ey)}) rotate(${r(tilt)}) scale(${r(s * Math.max(0.35, c))},${r(s)})`);
    else if (slot === 'neck') wear.setAttribute('transform', `translate(${r(tx - pet.head * 0.13 * d)},${r(ty + pet.head * (0.76 + (0.17 + (PET_LIVE_NECK[kind] || 0)) * Math.abs(d)))}) rotate(${r(tilt * 0.4)}) scale(${r(s * (0.95 - 0.16 * Math.abs(d)))},${r(s * 0.95)})`);
    else wear.setAttribute('transform', `translate(${r(tx)},${r(ty)}) rotate(${r(tilt)}) scale(${r(s * 1.2)})`);
    wear.style.display = slot === 'face' && Math.abs(look) > 95 ? 'none' : '';
  }
  /** 換配件：畫法和 SVG 的寵物同一份（petAccSvg），位置改成照現畫的頭 */
  function dress() {
    const acc = parts.acc, def = acc && petAccDef(acc); slot = !acc || acc === 'none' ? '' : def ? (def.slot === 'float' || def.slot === 'ear' ? 'head' : def.slot) : ['glasses', 'sunglasses'].includes(acc) ? 'face' : ['bow', 'scarf', 'bell', 'bandana', 'necktie'].includes(acc) ? 'neck' : 'head';
    const y = slot === 'face' ? 0 : 42;
    wear.innerHTML = slot ? petAccSvg({ acc, accColor: parts.accColor, fur: 'smooth' }, C, { top: 0, ny: 0, ex: 26, eb: 8, exx: 27, fy: y, ee: 1.25, hhw: 46, hw: 40, halfAt: () => 27 }) : '';
  }
  return self;
}

if (typeof module !== 'undefined') module.exports = { petLiveWant, petLiveKeep, PET_LIVE_ALIAS, PET_LIVE_REST, PET_LIVE_APP };
