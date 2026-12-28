/**
 * 作圖工具庫：程式產生 SVG 時共用的積木（從寵物、配件、場景、logo 的作圖程式整理出來）。
 *
 * - 純函式、不 import 任何模組：寵物舞台（WebView）會把本檔一起包進去（app/scripts/gen-pet-stage.js）。
 * - 顏色一律由呼叫端傳入（design/tokens.json），這裡不放任何色碼。
 * - 名稱以 `Path` 結尾的回傳路徑字串（給 <path d>），其餘回傳 SVG 片段。
 * - 從 `@home/shared` 用時掛在 `draw` 底下（`draw.sparkle(...)`），避免與其他匯出撞名。
 * 用法與作品集：design/art/README.md。
 */
export type Pt = readonly [number, number];

// ── 數字與亂數 ───────────────────────────────────────────
/** 座標取到小數一位，檔案才不會塞滿長小數 */
export const r1 = (n: number) => Math.round(n * 10) / 10;
/** 固定種子的亂數（0～1）：同一個種子每次畫出來都一樣，作圖不可用 Math.random */
export const seeded = (n: number) => { let s = n; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

// ── 顏色（只處理 #rrggbb）────────────────────────────────
const hex = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16);
/** 兩色混合：c 往 to 靠 f（0～1） */
export const mix = (c: string, to: string, f: number) => '#' + [1, 3, 5].map((i) => Math.round(hex(c, i) + (hex(to, i) - hex(c, i)) * f).toString(16).padStart(2, '0')).join('');
/** 依比例調暗（粗外框用 0.35） */
export const darken = (c: string, f: number) => '#' + [1, 3, 5].map((i) => Math.round(hex(c, i) * (1 - f)).toString(16).padStart(2, '0')).join('');
/**
 * 立體上色：lin＝直向漸層（上亮下暗）、rad＝球面漸層，hi／lo＝亮面與暗面色；def 要一起放進圖裡。
 * id 由顏色決定，同色共用同一組定義；同一頁有不同亮暗色時用 prefix 分開。
 */
export function tone(c: string, light: string, dark: string, prefix = 'to') {
  const id = c.slice(1), hi = mix(c, light, 0.55), lt = mix(c, light, 0.3), lo = mix(c, dark, 0.22);
  return {
    hi, lo,
    def: `<defs><linearGradient id="${prefix}l${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${lt}"/><stop offset=".55" stop-color="${c}"/><stop offset="1" stop-color="${lo}"/></linearGradient><radialGradient id="${prefix}r${id}" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="${hi}"/><stop offset=".5" stop-color="${c}"/><stop offset="1" stop-color="${lo}"/></radialGradient></defs>`,
    lin: `url(#${prefix}l${id})`, rad: `url(#${prefix}r${id})`,
  };
}
/** 直向漸層的定義（天空、牆面）：colors 由上到下平均分布 */
export const verticalGradient = (id: string, colors: readonly string[]) =>
  `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${colors.map((c, i) => `<stop offset="${Math.round((i / Math.max(1, colors.length - 1)) * 100) / 100}" stop-color="${c}"/>`).join('')}</linearGradient></defs>`;

// ── 路徑 ─────────────────────────────────────────────────
/** 折線的點：`M${linePath(p)}` */
export const linePath = (p: ReadonlyArray<readonly number[]>) => p.map(([x, y]) => `${r1(x)},${r1(y)}`).join('L');
/** 五角星（原點置中），k＝內圈比例 */
export const starPath = (R: number, k = 0.42) => 'M' + Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? R * k : R; return `${r1(Math.cos(a) * q)},${r1(Math.sin(a) * q)}`; }).join('L') + 'Z';
/** 愛心（原點置中） */
export const heartPath = (R: number) => `M0,${r1(R * 0.9)}C${r1(-R * 1.4)},${r1(-R * 0.1)} ${r1(-R * 0.7)},${r1(-R * 1.1)} 0,${r1(-R * 0.35)}C${r1(R * 0.7)},${r1(-R * 1.1)} ${r1(R * 1.4)},${r1(-R * 0.1)} 0,${r1(R * 0.9)}Z`;
/** 把一圈點接成圓滑的封閉外框（Catmull-Rom）：d＝路徑、poly＝取樣點（量輪廓、判斷點在不在裡面用） */
export function smoothPath(ring: readonly Pt[]): { d: string; poly: Array<[number, number]> } {
  const n = ring.length, at = (i: number) => ring[(i + n) % n];
  let d = `M${r1(ring[0][0])},${r1(ring[0][1])}`;
  const poly: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${r1(c1[0])},${r1(c1[1])} ${r1(c2[0])},${r1(c2[1])} ${r1(p2[0])},${r1(p2[1])}`;
    for (let k = 0; k < 8; k++) { const t = k / 8, u = 1 - t; poly.push([u * u * u * p1[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p2[0], u * u * u * p1[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p2[1]]); }
  }
  return { d: d + 'Z', poly };
}
/** 稜線在 x 的高度：y0 疊上幾個正弦 [振幅, 整數頻率, 相位]；頻率是整數，x＝0 與 x＝width 才接得起來 */
export const ridgeAt = (y0: number, harm: ReadonlyArray<readonly number[]>, x: number, width: number) => y0 + harm.reduce((s, [a, k, ph]) => s + a * Math.sin((2 * Math.PI * k * x) / width + ph), 0);
/** 稜線的點（左右各多畫 16，接縫才不會露出來） */
export const ridgePts = (y0: number, harm: ReadonlyArray<readonly number[]>, width: number) => { const p: number[][] = []; for (let x = -16; x <= width + 16; x += 8) p.push([x, ridgeAt(y0, harm, x, width)]); return p; };

// ── 位置 ─────────────────────────────────────────────────
/** 放到 (x, y)，可再縮放、旋轉（順序：移動 → 旋轉 → 縮放） */
export const place = (x: number, y: number, inner: string, opt: { scale?: number; rot?: number } = {}) =>
  `<g transform="translate(${r1(x)},${r1(y)})${opt.rot ? ` rotate(${opt.rot})` : ''}${opt.scale != null && opt.scale !== 1 ? ` scale(${opt.scale})` : ''}">${inner}</g>`;
/** 左右對稱：原圖＋以 x＝0 鏡射的一份 */
export const mirror = (x: string) => `${x}<g transform="scale(-1,1)">${x}</g>`;

// ── 質感 ─────────────────────────────────────────────────
/** 反光線 */
export const highlight = (d: string, color: string, w = 1.6, o = 0.75) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" opacity="${o}"/>`;
/** 縫線 */
export const stitch = (d: string, color: string, o = 0.7) => `<path d="${d}" fill="none" stroke="${color}" stroke-width=".9" stroke-dasharray="2 1.8" stroke-linecap="round" opacity="${o}"/>`;
/** 地面投影（扁橢圓） */
export const groundShadow = (color: string, rx: number, cy = 2) => `<ellipse cy="${cy}" rx="${rx}" ry="${r1(rx * 0.12 + 2)}" fill="${color}" opacity=".12"/>`;
/** 粗外框的屬性：框色是底色往 dark 調 35%（brand.md 的插畫風格） */
export const outline = (c: string, dark: string, w = 1.3) => `stroke="${mix(c, dark, 0.35)}" stroke-width="${w}"`;
/** 手繪墨線：色塊往右下錯開 shift，再描墨線（logo 的畫法） */
export const inked = (d: string, fill: string, ink: string, w = 3.4, shift = 2.5) =>
  `<path d="${d}" fill="${fill}" stroke="none" transform="translate(${shift} ${shift})"/><path d="${d}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
/** 手繪抖動濾鏡的定義，用 `filter="url(#id)"` 套用；react-native-svg 不支援，只能用在輸出成圖檔的作品 */
export const handFilter = (id = 'hand', scale = 1.8, freq = 0.05) => `<filter id="${id}" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="${scale}"/></filter>`;

// ── 小元件 ───────────────────────────────────────────────
/** 小閃光（十字星） */
export const sparkle = (x: number, y: number, s: number, color: string) => `<path d="M${x},${r1(y - s)}Q${x},${y} ${r1(x + s)},${y}Q${x},${y} ${x},${r1(y + s)}Q${x},${y} ${r1(x - s)},${y}Q${x},${y} ${x},${r1(y - s)}Z" fill="${color}"/>`;
/** 雲（原點在底部中央，w＝半寬） */
export const cloud = (w: number, color: string) => `<g fill="${color}"><ellipse cx="0" cy="0" rx="${w}" ry="${w * 0.45}"/><circle cx="${-w * 0.35}" cy="${-w * 0.25}" r="${w * 0.38}"/><circle cx="${w * 0.2}" cy="${-w * 0.38}" r="${w * 0.48}"/></g>`;
/** 葉子（含葉脈），從 (x, y) 往 rot 方向長 len */
export const leaf = (x: number, y: number, len: number, rot: number, fill: string, line: string) => `<g transform="translate(${r1(x)},${r1(y)}) rotate(${rot})"><path d="M0,0Q${r1(len * 0.45)},${r1(-len * 0.35)} ${r1(len)},0Q${r1(len * 0.45)},${r1(len * 0.35)} 0,0Z" fill="${fill}" stroke="${line}" stroke-width=".7"/><path d="M0,0H${r1(len * 0.85)}" stroke="${line}" stroke-width=".6" opacity=".8"/></g>`;
/** 花：五片花瓣＋花心；給 W（亮面色）時多畫花瓣紋路與亮點 */
export const flower = (cx: number, cy: number, R: number, fill: string, mid: string, line: string, W = '') =>
  `<g transform="translate(${r1(cx)},${r1(cy)})">${[0, 72, 144, 216, 288].map((a) => { const x = r1(Math.cos(((a - 90) * Math.PI) / 180) * R), y = r1(Math.sin(((a - 90) * Math.PI) / 180) * R); return `<ellipse cx="${x}" cy="${y}" rx="${r1(R * 0.72)}" ry="${r1(R * 0.9)}" transform="rotate(${a} ${x} ${y})" fill="${fill}" stroke="${line}" stroke-width=".6"/>`; }).join('')}${W ? [0, 72, 144, 216, 288].map((a) => `<path d="M0,0L${r1(Math.cos(((a - 90) * Math.PI) / 180) * R * 1.2)},${r1(Math.sin(((a - 90) * Math.PI) / 180) * R * 1.2)}" stroke="${line}" stroke-width=".5" opacity=".6"/>`).join('') : ''}<circle r="${r1(R * 0.55)}" fill="${mid}" stroke="${line}" stroke-width=".5"/>${W ? `<circle cx="${r1(-R * 0.15)}" cy="${r1(-R * 0.15)}" r="${r1(R * 0.18)}" fill="${W}" opacity=".7"/>` : ''}</g>`;
/** 寶石：菱形切面＋亮點 */
export const gem = (x: number, y: number, R: number, c: string, light: string, dark: string) => `<g transform="translate(${x},${y})"><path d="M0,${-R}L${R},0L0,${R}L${-R},0Z" fill="${c}" stroke="${mix(c, dark, 0.35)}" stroke-width=".7"/><path d="M0,${-R}L${r1(R * 0.35)},0L0,${R}M${-R},0H${R}" fill="none" stroke="${mix(c, light, 0.5)}" stroke-width=".5"/><circle cx="${r1(-R * 0.35)}" cy="${r1(-R * 0.35)}" r="${r1(R * 0.22)}" fill="${light}"/></g>`;
/** 毛絨球 */
export const pom = (x: number, y: number, R: number, fill: string, line: string) => `<g fill="${fill}" stroke="${line}" stroke-width="1">${[0, 60, 120, 180, 240, 300].map((a) => `<circle cx="${r1(x + Math.cos((a * Math.PI) / 180) * R * 0.45)}" cy="${r1(y + Math.sin((a * Math.PI) / 180) * R * 0.45)}" r="${r1(R * 0.6)}"/>`).join('')}</g><circle cx="${x}" cy="${y}" r="${r1(R * 0.75)}" fill="${fill}"/><path d="M${r1(x - R * 0.3)},${r1(y - R * 0.1)}q2,-2 4,0M${r1(x + R * 0.1)},${r1(y + R * 0.3)}q2,-1 3,1" fill="none" stroke="${line}" stroke-width=".8"/>`;
/** 毛絨邊（帽簷的白毛）：一排圓疊成，從 x0 到 x1、高 h */
export const fluff = (x0: number, x1: number, y: number, h: number, fill: string, line: string) => {
  const n = Math.max(3, Math.round((x1 - x0) / 3.6)), dx = (x1 - x0) / n;
  const dots = Array.from({ length: n + 1 }, (_, i) => `<circle cx="${r1(x0 + i * dx)}" cy="${r1(y - h / 2 + 0.6 + (i % 2) * 0.5)}" r="${r1(h / 3.6)}"/>${i < n ? `<circle cx="${r1(x0 + i * dx + dx / 2)}" cy="${r1(y + h / 2 - 0.6 - (i % 2) * 0.5)}" r="${r1(h / 3.6)}"/>` : ''}`).join('');
  return `<g fill="${fill}" stroke="${line}" stroke-width="1">${dots}</g><rect x="${r1(x0)}" y="${r1(y - h / 2)}" width="${r1(x1 - x0)}" height="${r1(h)}" fill="${fill}"/><path d="M${r1(x0 + 3)},${r1(y)}h2M${r1(x0 + 12)},${r1(y - 1.5)}h2M${r1((x0 + x1) / 2)},${r1(y + 1)}h2M${r1(x1 - 9)},${r1(y - 1)}h2" stroke="${line}" stroke-width="1" stroke-linecap="round"/>`;
};
