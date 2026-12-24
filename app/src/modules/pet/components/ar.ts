/**
 * 帶寵物出門的相機疊圖（issue 147）：不用 ARCore，用手機轉動量估算寵物在畫面上的位置。
 * 只用在這台裝置、不存任何資料。
 */
/** roll：手機側傾（畫面上方往右歪為負；世界的「上」在畫面上偏右為正）；世界方向（放下的位置）不帶 roll */
export interface ArAngles { yaw: number; pitch: number; roll?: number }
export interface Rect { x: number; y: number; w: number; h: number }
export interface Size { w: number; h: number }

/** 主鏡頭感光元件長邊的視角（弧度，約 66°）與長寬比（4:3） */
export const AR_LONG_FOV = 1.15;
export const AR_SENSOR_ASPECT = 4 / 3;
/** 深度縮放的基準俯角（約 30°，站著看前方 2～3 公尺的地面）與上下限 */
export const AR_DEPTH_REF = 0.52;
export const AR_DEPTH_MIN = 0.35;
export const AR_DEPTH_MAX = 1.6;
/** 超過這個角度就當作在畫面外（避免 tan 爆掉） */
const AR_MAX_OFF = 1.4;

/** 角度差換到 -π～π */
export const wrapAngle = (a: number) => {
  let x = a % (2 * Math.PI);
  if (x > Math.PI) x -= 2 * Math.PI;
  if (x < -Math.PI) x += 2 * Math.PI;
  return x;
};

/**
 * 由裝置姿態（W3C 慣例 alpha/beta/gamma，弧度）算後鏡頭朝向的方位與仰角。
 * 用鏡頭方向向量計算，手機直立時也不會萬向節鎖死。yaw 往右轉變大、pitch 往上看變大。
 */
export function arAngles(r: { alpha: number; beta: number; gamma: number }): ArAngles {
  const sa = Math.sin(r.alpha), ca = Math.cos(r.alpha), sb = Math.sin(r.beta), cb = Math.cos(r.beta), sg = Math.sin(r.gamma), cg = Math.cos(r.gamma);
  // 旋轉矩陣第三欄取負＝鏡頭方向（x 東、y 北、z 上）
  const dx = -(cg * sa * sb + ca * sg);
  const dy = -(sa * sg - ca * cg * sb);
  const dz = -(cb * cg);
  // 世界的「上」投影到畫面（旋轉矩陣第三列的 x、y）：手機側傾時用來把寵物擺正
  const ux = -cb * sg, uy = sb;
  return { yaw: Math.atan2(dx, dy), pitch: Math.asin(Math.max(-1, Math.min(1, dz))), roll: Math.hypot(ux, uy) < 0.15 ? 0 : Math.atan2(ux, uy) };
}

/** 地平線座標（右、上）→ 畫面位移（右、下）；roll＝0 時不變 */
const toScreen = (h: number, v: number, roll: number) => ({ x: h * Math.cos(roll) + v * Math.sin(roll), y: h * Math.sin(roll) - v * Math.cos(roll) });
/** 畫面位移（右、下）→ 地平線座標（右、上） */
const fromScreen = (x: number, y: number, roll: number) => ({ h: x * Math.cos(roll) + y * Math.sin(roll), v: x * Math.sin(roll) - y * Math.cos(roll) });

/**
 * 相機預覽（cover 縮放）的焦距，單位是畫面點數。
 * 感光元件長邊對齊畫面長邊；預覽被裁切時視角跟著變窄，所以由預覽大小推算，不寫死視角。
 */
export function arFocal(view: Size, longFov = AR_LONG_FOV, aspect = AR_SENSOR_ASPECT): number {
  const portrait = view.h >= view.w;
  const sw = portrait ? 1 : aspect, sh = portrait ? aspect : 1; // 感光元件（短邊＝1）
  const s = Math.max(view.w / sw, view.h / sh);
  return (s * aspect / 2) / Math.tan(longFov / 2);
}

/** 畫面上的點 → 世界方向（放下寵物時記下，之後只看手機轉了多少） */
export function arAnchor(p: { x: number; y: number }, at: ArAngles, view: Size, f: number): ArAngles {
  const { h, v } = fromScreen(p.x - view.w / 2, p.y - view.h / 2, at.roll ?? 0);
  return { yaw: wrapAngle(at.yaw + Math.atan(h / f)), pitch: at.pitch + Math.atan(v / f) };
}

/** 世界方向 → 寵物腳底在畫面上的位置（透視投影；轉太遠時放到畫面外） */
export function arFoot(world: ArAngles, now: ArAngles, view: Size, f: number): { x: number; y: number } {
  const dy = wrapAngle(world.yaw - now.yaw), dp = world.pitch - now.pitch;
  const off = (d: number) => (Math.abs(d) < AR_MAX_OFF ? f * Math.tan(d) : Math.sign(d) * view.w * 3);
  const o = toScreen(off(dy), off(dp), now.roll ?? 0);
  return { x: view.w / 2 + o.x, y: view.h / 2 + o.y };
}

/**
 * 手機側傾時把寵物擺正：寵物框以腳底為軸轉 roll（RN 的 rotate 以框中心為軸，所以回傳補償後的左上角）。
 * footRatio＝腳底在框內的位置（比例）。
 */
export function arUpright(foot: { x: number; y: number }, box: Size, roll: number, footRatio = { x: 0.5, y: 0.85 }): { x: number; y: number; deg: number } {
  const ox = (footRatio.x - 0.5) * box.w, oy = (footRatio.y - 0.5) * box.h;
  const c = Math.cos(roll), sn = Math.sin(roll);
  const rx = ox * c - oy * sn, ry = ox * sn + oy * c;
  return { x: foot.x - rx - box.w / 2, y: foot.y - ry - box.h / 2, deg: (roll * 180) / Math.PI };
}

/**
 * 遠近縮放：寵物站在地上，往下看的角度越小代表越遠、畫得越小。
 * 地面距離 ∝ 1 / tan(俯角)，所以大小 ∝ tan(俯角)；以基準俯角為 1。
 */
export function arDepthScale(world: ArAngles): number {
  const dep = -world.pitch;
  if (dep <= 0.02) return AR_DEPTH_MIN;
  return Math.max(AR_DEPTH_MIN, Math.min(AR_DEPTH_MAX, Math.tan(Math.min(dep, 1.3)) / Math.tan(AR_DEPTH_REF)));
}

/** 地面的最小俯角（約 3.4°）：點到地平線以上的天空時，寵物改站在地平線下一點的地面（遠處），不浮在空中 */
export const AR_GROUND_MIN = 0.06;
/** 點的位置換成世界方向，並限制在地面上；clamped＝原本點在天空（給提示用） */
export function arGroundAnchor(p: { x: number; y: number }, at: ArAngles, view: Size, f: number): { world: ArAngles; clamped: boolean } {
  const w = arAnchor(p, at, view, f);
  if (w.pitch <= -AR_GROUND_MIN) return { world: w, clamped: false };
  return { world: { yaw: w.yaw, pitch: -AR_GROUND_MIN }, clamped: true };
}

/** 寵物框寬度：畫面寬×大小×遠近，限制在 0.18～1.1 倍畫面寬（太近不會比畫面還大、太遠不會小到看不見） */
export const AR_PET_MIN = 0.18;
export const AR_PET_MAX = 1.1;
export function arPetWidth(viewW: number, size: number, depth: number): number {
  return Math.max(viewW * AR_PET_MIN, Math.min(viewW * AR_PET_MAX, viewW * size * depth));
}

/** 腳底的影子（橢圓）：寬度約框寬 45%、高度是寬的 22%；越遠越淡（0.12～0.3） */
export function arShadow(foot: { x: number; y: number }, petW: number, depth: number): { x: number; y: number; w: number; h: number; opacity: number } {
  const w = petW * 0.45, h = w * 0.22;
  const k = (Math.max(AR_DEPTH_MIN, Math.min(AR_DEPTH_MAX, depth)) - AR_DEPTH_MIN) / (AR_DEPTH_MAX - AR_DEPTH_MIN);
  return { x: foot.x - w / 2, y: foot.y - h / 2, w, h, opacity: Math.round((0.12 + 0.18 * k) * 100) / 100 };
}

/**
 * One-Euro 濾波（Casiez 2012）：慢慢轉時多平滑（不抖），快轉時少平滑（不拖）。
 * t 以毫秒計；minCutoff、dCutoff 以 Hz 計。
 */
export function oneEuro(minCutoff = 1.2, beta = 0.6, dCutoff = 1) {
  let x: number | null = null, dx = 0, last = 0;
  const alpha = (cutoff: number, dt: number) => { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); };
  return {
    filter(v: number, t: number): number {
      if (x == null) { x = v; last = t; return v; }
      const dt = Math.max(1e-3, Math.min(0.5, (t - last) / 1000));
      last = t;
      const ad = alpha(dCutoff, dt);
      dx = dx + ad * ((v - x) / dt - dx);
      const a = alpha(minCutoff + beta * Math.abs(dx), dt);
      x = x + a * (v - x);
      return x;
    },
    reset() { x = null; dx = 0; },
  };
}

/** 平滑手機姿態：yaw 先展開成連續值再濾波，避免跨過 ±180° 時跳動 */
export function arSmoother(minCutoff?: number, beta?: number) {
  const fy = oneEuro(minCutoff, beta), fp = oneEuro(minCutoff, beta), fr = oneEuro(minCutoff, beta);
  let unwrapped: number | null = null, prevRaw = 0, rollU: number | null = null, prevRoll = 0;
  return {
    next(raw: ArAngles, t: number): ArAngles {
      unwrapped = unwrapped == null ? raw.yaw : unwrapped + wrapAngle(raw.yaw - prevRaw);
      prevRaw = raw.yaw;
      const r = raw.roll ?? 0;
      rollU = rollU == null ? r : rollU + wrapAngle(r - prevRoll);
      prevRoll = r;
      return { yaw: wrapAngle(fy.filter(unwrapped, t)), pitch: fp.filter(raw.pitch, t), roll: wrapAngle(fr.filter(rollU, t)) };
    },
    reset() { unwrapped = null; rollU = null; fy.reset(); fp.reset(); fr.reset(); },
  };
}

/**
 * issue 174-B 指定位置走過去：放下後再點畫面，寵物從目前位置走（遠的用跑）到點的位置。
 * 角距離（弧度）決定時間；畫面外或太遠（AR_WALK_MAX）直接移過去。
 */
export const AR_WALK_SPEED = 0.45;
export const AR_RUN_SPEED = 1.0;
export const AR_RUN_FROM = 0.3;
export const AR_WALK_MAX = 1.0;
export interface ArWalk { dur: number; run: boolean; dir: 1 | -1 }

/** 走過去的計畫（秒、要不要跑、面向）；null＝直接移過去（寵物不在畫面上、太遠或幾乎沒動） */
export function arWalkPlan(from: ArAngles, to: ArAngles, onScreen: boolean): ArWalk | null {
  const dy = wrapAngle(to.yaw - from.yaw), d = Math.hypot(dy, to.pitch - from.pitch);
  if (!onScreen || d > AR_WALK_MAX || d < 0.01) return null;
  const run = d > AR_RUN_FROM;
  return { dur: Math.min(3, Math.max(0.4, d / (run ? AR_RUN_SPEED : AR_WALK_SPEED))), run, dir: dy >= 0 ? 1 : -1 };
}

/** 走到一半（u＝0～1）的世界方向；yaw 走短的那一邊（跨 ±180° 連續） */
export function arWalkAt(from: ArAngles, to: ArAngles, u: number): ArAngles {
  const q = Math.max(0, Math.min(1, u));
  return { yaw: wrapAngle(from.yaw + wrapAngle(to.yaw - from.yaw) * q), pitch: from.pitch + (to.pitch - from.pitch) * q };
}

/**
 * issue 174-C AR 丟球：點畫面任一處，球從手邊（畫面下緣中間）拋過去，寵物跑過去叼起來、跑回你面前放下，可以再丟。
 * 球飛行時間、沒再丟多久結束（秒）。
 */
export const AR_THROW_SEC = 0.7;
export const AR_FETCH_IDLE = 20;
/** 叼回球放下（照顧做完）後幾秒自己結束丟球 */
export const AR_FETCH_DONE = 1.5;
/** 球在畫面上的拋物線（u＝0～1）：越遠拋越高，最後落在 to */
export function arThrowAt(from: { x: number; y: number }, to: { x: number; y: number }, u: number): { x: number; y: number } {
  const q = Math.max(0, Math.min(1, u)), h = Math.max(40, Math.hypot(to.x - from.x, to.y - from.y) * 0.45);
  return { x: from.x + (to.x - from.x) * q, y: from.y + (to.y - from.y) * q - h * 4 * q * (1 - q) };
}
/** 撿球的一趟（去或回）：一律用跑，時間依角距離（0.5～2.5 秒）；不論遠近都跑過去（不瞬移） */
export function arFetchLeg(from: ArAngles, to: ArAngles): ArWalk {
  const dy = wrapAngle(to.yaw - from.yaw), d = Math.hypot(dy, to.pitch - from.pitch);
  return { dur: Math.min(2.5, Math.max(0.5, d / AR_RUN_SPEED)), run: true, dir: dy >= 0 ? 1 : -1 };
}

/** 腳底是否在畫面內（留一點邊） */
export const arOnScreen = (p: { x: number; y: number }, view: Size, margin = 0) =>
  p.x >= -margin && p.x <= view.w + margin && p.y >= -margin && p.y <= view.h + margin;

/**
 * 寵物在畫面外時的提示（找不到寵物）：畫面邊緣指向寵物的位置、箭頭角度（0＝朝右，順時針為正）與方位文字。
 * 寵物在畫面內回傳 null。方向用角度差算（轉到背後也指得出左後、右後）。
 */
export interface ArLost { x: number; y: number; angle: number; where: string }
export function arLost(world: ArAngles, now: ArAngles, view: Size, f: number, margin = 36): ArLost | null {
  const foot = arFoot(world, now, view, f);
  if (arOnScreen(foot, view)) return null;
  const dy = wrapAngle(world.yaw - now.yaw), dp = world.pitch - now.pitch;
  // 畫面方向：右為 +x、下為 +y（前方用透視投影的方向，背後只看左右）
  const c = (a: number) => Math.max(-AR_MAX_OFF, Math.min(AR_MAX_OFF, a));
  const behind = Math.abs(dy) > Math.PI / 2;
  const hv = behind ? { h: Math.sign(dy) || 1, v: Math.sin(dp) } : { h: Math.tan(c(dy)), v: Math.tan(c(dp)) };
  const sv = toScreen(hv.h, hv.v, now.roll ?? 0);
  const angle = Math.atan2(sv.y, sv.x);
  const hw = view.w / 2 - margin, hh = view.h / 2 - margin;
  const k = Math.min(hw / Math.max(1e-6, Math.abs(Math.cos(angle))), hh / Math.max(1e-6, Math.abs(Math.sin(angle))));
  const side = dy < 0 ? '左' : '右';
  const where = Math.abs(dy) > 2.2 ? `${side}後方` : Math.abs(dy) > 0.45 ? `${side}邊` : dp > 0 ? '上面' : '腳邊';
  return { x: view.w / 2 + Math.cos(angle) * k, y: view.h / 2 + Math.sin(angle) * k, angle, where };
}

/** 叫回來：從畫面邊緣（箭頭那一側稍外面）跑到畫面中間偏下 */
export function arRecallFrom(lost: ArLost, view: Size): { x: number; y: number } {
  return { x: view.w / 2 + Math.cos(lost.angle) * view.w * 0.62, y: Math.min(view.h * 0.95, Math.max(view.h * 0.6, view.h / 2 + Math.sin(lost.angle) * view.h * 0.5)) };
}

/** 相機預覽（cover 縮放）上的方框 → 照片像素座標 */
export function arPhotoRect(r: Rect, view: Size, photo: Size): Rect {
  const s = Math.max(view.w / photo.w, view.h / photo.h);
  const ox = (view.w - photo.w * s) / 2, oy = (view.h - photo.h * s) / 2;
  return { x: (r.x - ox) / s, y: (r.y - oy) / s, w: r.w / s, h: r.h / s };
}

/** 合照可選的表情（auto＝跟著寵物目前的狀態） */
export const AR_PHOTO_EYES: Array<[ArPhotoEye, string]> = [['auto', '跟著狀態'], ['happy', '開心'], ['open', '睜眼'], ['closed', '閉眼'], ['love', '愛心'], ['star', '星星'], ['wow', '驚訝']];
export type ArPhotoEye = 'auto' | 'open' | 'happy' | 'closed' | 'love' | 'star' | 'wow';

/** 合照的眼睛：自動時依目前表情（開心→笑眼、想睡／不舒服／病倒→閉眼、其他→睜眼） */
export function arPhotoEye(pick: ArPhotoEye, face: string): Exclude<ArPhotoEye, 'auto'> {
  if (pick !== 'auto') return pick;
  if (face === 'happy') return 'happy';
  if (face === 'sleepy' || face === 'sick' || face === 'down') return 'closed';
  return 'open';
}

/**
 * 閒著自己走動：放下後一段時間沒互動，寵物在附近走一小段（左右 0.08～0.25 弧度、前後一點），
 * 只在地面上（俯角 AR_GROUND_MIN＋0.02 到 1 弧度之間）。rnd 回傳 0～1。
 */
export function arWanderTarget(cur: ArAngles, rnd: () => number): ArAngles {
  const dy = (0.08 + rnd() * 0.17) * (rnd() < 0.5 ? -1 : 1);
  const dp = (rnd() - 0.5) * 0.12;
  return { yaw: wrapAngle(cur.yaw + dy), pitch: Math.max(-1, Math.min(-(AR_GROUND_MIN + 0.02), cur.pitch + dp)) };
}
/** 下一次自己走動前要等幾秒（12～25 秒） */
export const arWanderDelay = (rnd: () => number) => 12 + rnd() * 13;
/** 使用者最近有操作，這麼久之內不自己走動（毫秒） */
export const AR_WANDER_QUIET = 8000;

/** 寵物在畫面外超過這麼久（毫秒）就自己跑回你面前 */
export const AR_LOST_RETURN = 20000;
