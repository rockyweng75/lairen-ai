/**
 * 帶寵物出門的相機疊圖（issue 147）：不用 ARCore，用手機轉動量估算寵物在畫面上的位置。
 * 只用在這台裝置、不存任何資料。
 */
export interface ArAngles { yaw: number; pitch: number }
export interface Rect { x: number; y: number; w: number; h: number }

/** 手機大約的水平視角（弧度，約 60°）；畫面寬度 ÷ 這個值＝每弧度幾點 */
export const AR_FOV = 1.05;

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
  return { yaw: Math.atan2(dx, dy), pitch: Math.asin(Math.max(-1, Math.min(1, dz))) };
}

/** 寵物腳底在畫面上的位置：錨點（放下時的位置與姿態）＋之後的轉動量 */
export function arFoot(anchor: { x: number; y: number; a: ArAngles | null }, now: ArAngles | null, width: number): { x: number; y: number } {
  if (!anchor.a || !now) return { x: anchor.x, y: anchor.y };
  const k = width / AR_FOV;
  return { x: anchor.x - wrapAngle(now.yaw - anchor.a.yaw) * k, y: anchor.y + (now.pitch - anchor.a.pitch) * k };
}

/** 相機預覽（cover 縮放）上的方框 → 照片像素座標 */
export function arPhotoRect(r: Rect, view: { w: number; h: number }, photo: { w: number; h: number }): Rect {
  const s = Math.max(view.w / photo.w, view.h / photo.h);
  const ox = (view.w - photo.w * s) / 2, oy = (view.h - photo.h * s) / 2;
  return { x: (r.x - ox) / s, y: (r.y - oy) / s, w: r.w / s, h: r.h / s };
}
