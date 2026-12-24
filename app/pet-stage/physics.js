/* 電子寵物舞台的球物理（issue 156）：純函式，給 engine.js 用，也給單元測試（app/__tests__/petPhysics.test.ts）。
 * 單位：舞台座標（寬 400、地面 y＝250 是球心）與秒。由 scripts/gen-pet-stage.js 嵌進舞台 HTML。
 */
/* exported PET_BALL_R, PET_GRAV, PET_BALL_PHY, PET_GROUND_PHY, petBallStep, petThrowVelocity, PET_BALL_IDLE_SEC, petBallCanPick, petBallPickUp, petBallIdleEnd, petBallFirstCatch, PET_BALL_DONE_SEC */
const PET_BALL_R = 12;
const PET_GRAV = 1400;
const PET_GROUND_Y = 250;
/* 每種球：e＝彈性係數（落地後垂直速度保留多少）、mu＝與地面的摩擦係數、c＝轉動慣量係數（空心球 2/3、實心 2/5）、
 * k＝空氣阻力（減速度＝k×速度²，沙灘球很輕會飄）、cr＝滾動阻力（減速度，毛線球滾不遠） */
const PET_BALL_PHY = {
  tennis: { e: 0.72, mu: 0.45, c: 2 / 3, k: 0.0006, cr: 60 },
  soccer: { e: 0.62, mu: 0.4, c: 2 / 3, k: 0.0004, cr: 45 },
  yarn: { e: 0.15, mu: 0.9, c: 2 / 5, k: 0.0012, cr: 420 },
  beach: { e: 0.7, mu: 0.3, c: 2 / 3, k: 0.006, cr: 35 },
  basket: { e: 0.78, mu: 0.5, c: 2 / 3, k: 0.0004, cr: 40 },
};
/* 地面：草地吃掉彈跳、滾不遠；地毯更軟；木地板最彈、最會滾（帶出門的相機畫面當木地板） */
const PET_GROUND_PHY = { grass: { e: 0.85, cr: 2.6 }, carpet: { e: 0.75, cr: 2 }, wood: { e: 1, cr: 0.6 }, sand: { e: 0.45, cr: 4.5 }, brick: { e: 0.95, cr: 0.9 } };

/**
 * 球走一小步 h 秒（呼叫端用固定步長 1/240 秒切小步）。b＝{ bx, by, vx, vy, w（轉速，順時針為正）, ang }，會直接修改。
 * lo、hi＝左右邊界（撞到像撞牆）。回傳這一步撞擊的速度（給音效與壓扁用，0＝沒撞）。
 */
function petBallStep(b, h, ph, gp, lo, hi) {
  const R = PET_BALL_R, sp = Math.hypot(b.vx, b.vy), e = Math.min(0.95, ph.e * gp.e);
  if (sp > 0) { const d = Math.min(1, ph.k * sp * h); b.vx -= b.vx * d; b.vy -= b.vy * d; }
  b.vy += PET_GRAV * h; b.bx += b.vx * h; b.by += b.vy * h; b.ang += b.w * h;
  let hit = 0;
  if (b.by >= PET_GROUND_Y) {
    b.by = PET_GROUND_Y;
    /* 接觸點的滑動速度＝前進速度－轉速×半徑；摩擦力往消除滑動的方向（庫倫摩擦，最多 mu×正向衝量） */
    const vs = b.vx - b.w * R, toRoll = vs / (1 + 1 / ph.c);
    if (b.vy > 90) {
      hit = b.vy; const jn = (1 + e) * b.vy, jt = Math.max(-ph.mu * jn, Math.min(ph.mu * jn, toRoll));
      b.vy = -e * b.vy; b.vx -= jt; b.w += jt / (ph.c * R);
    } else {
      b.vy = 0; const cap = ph.mu * PET_GRAV * h, jt = Math.max(-cap, Math.min(cap, toRoll));
      b.vx -= jt; b.w += jt / (ph.c * R);
      if (Math.abs(b.vx - b.w * R) < 2) { const dv = Math.min(Math.abs(b.vx), ph.cr * gp.cr * h); b.vx -= Math.sign(b.vx) * dv; b.w = b.vx / R; }
      if (Math.abs(b.vx) < 2) { b.vx = 0; b.w = 0; }
    }
  }
  if (b.bx < lo || b.bx > hi) { hit = Math.max(hit, Math.abs(b.vx)); b.bx = Math.max(lo, Math.min(hi, b.bx)); b.vx = -b.vx * e * 0.8; b.w *= -0.4; }
  return hit;
}

/**
 * 放手時的速度：取最近 0.12 秒的手指軌跡 [{x,y,t}]；最快 900；太慢（< 90）就輕輕往 away 方向拋。
 */
function petThrowVelocity(trail, away) {
  const a = trail[0], z = trail[trail.length - 1], dt = Math.max(0.016, z.t - a.t);
  let vx = (z.x - a.x) / dt, vy = (z.y - a.y) / dt; const sp = Math.hypot(vx, vy);
  if (sp > 900) { vx *= 900 / sp; vy *= 900 / sp; }
  if (sp < 90) { vx = away * 70; vy = -60; }
  return { vx, vy };
}

/* issue 174 球撿起來再丟：寵物玩完球後球留在地上（rest），手指按到球就撿回手上（hold）再丟；
 * 球在地上 PET_BALL_IDLE_SEC 秒沒碰就結束。一次玩球不管丟幾次只記一次照顧（firstCatch）。 */
const PET_BALL_IDLE_SEC = 20;
/** 接到過球（照顧做完）：叼回來放下後這麼久沒碰就結束 */
const PET_BALL_DONE_SEC = 1.5;
/** 按的位置撿得到球嗎：球在地上等，或貓、抱球的動物正在玩（狗叼著、跑去遠處叼的不能搶） */
function petBallCanPick(g, x, y, habit) {
  const ok = g.ph === 'rest' || (g.ph === 'play' && !g.far && habit !== 'dog');
  return ok && g.bx != null && Math.hypot(x - g.bx, y - g.by) <= PET_BALL_R + 28;
}
/** 撿起來：回到手上，清掉上一次丟球的狀態（回傳 true＝撿到） */
function petBallPickUp(g, x, y, habit) {
  if (!petBallCanPick(g, x, y, habit)) return false;
  g.ph = 'hold'; g.vx = 0; g.vy = 0; g.w = 0; g.sq = 0; g.far = null; g.fin = null; g.bonk = null; g.tr = null;
  g.throws = (g.throws || 0) + 1;
  return true;
}
/** 球在地上太久沒碰：結束玩球；接到過（做完）就很快結束 */
function petBallIdleEnd(g, t) {
  return g.ph === 'rest' && !g.touch && g.tr != null && t - g.tr >= (g.caught ? PET_BALL_DONE_SEC : PET_BALL_IDLE_SEC);
}
/** 接到或撲到球：第一次才回報（照顧紀錄只記一次） */
function petBallFirstCatch(g) {
  if (g.caught) return false;
  g.caught = true;
  return true;
}

if (typeof module !== 'undefined') module.exports = { PET_BALL_R, PET_GRAV, PET_GROUND_Y, PET_BALL_PHY, PET_GROUND_PHY, petBallStep, petThrowVelocity, PET_BALL_IDLE_SEC, PET_BALL_DONE_SEC, petBallCanPick, petBallPickUp, petBallIdleEnd, petBallFirstCatch };
