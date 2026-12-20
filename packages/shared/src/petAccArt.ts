/**
 * 寵物配件第二批（50 個）：依「戴的位置」分五類，每個配件只畫一次（本地座標），
 * 正面（petSvg）與側面（petSideSvg）依位置套用錨點與縮放。純函式，顏色一律取 tokens（PetArtColors）。
 *
 * 位置：
 * - head：頭頂，底線 y＝0、設計寬度 ±30（往上畫）
 * - float：頭上漂浮，原點在頭頂上方
 * - ear：耳邊（髮夾、花），大小約 ±11
 * - face：眼部，只畫一邊鏡片（半徑 g，外側往 -x）；正面左右各一（右邊鏡射），側面一個
 * - neck：頸部；strap＝繩子樣式，pendant 畫在繩子中央下方（nw＝脖子半寬）
 */

type Art = Record<string, string>;
export type PetAccSlot = 'head' | 'float' | 'ear' | 'face' | 'neck';
export interface PetAccPaint { c: string; d: string; s: string; A: Art }
type Draw = (k: PetAccPaint) => string;
type FaceDraw = (k: PetAccPaint, g: number) => string;
type NeckDraw = (k: PetAccPaint, nw: number, side?: boolean) => string;

interface Base { slot: PetAccSlot; tint: boolean; base: number | ((A: Art) => [string, string]) }
interface HeadDef extends Base { slot: 'head' | 'float' | 'ear'; draw: Draw }
interface FaceDef extends Base { slot: 'face'; lens: FaceDraw; single?: boolean }
interface NeckDef extends Base { slot: 'neck'; strap: 'cord' | 'band' | 'beads' | 'flowers' | 'none'; pendant: NeckDraw }
export type PetAccDef = HeadDef | FaceDef | NeckDef;

const r = (n: number) => Math.round(n * 10) / 10;
const mirror = (x: string) => `${x}<g transform="scale(-1,1)">${x}</g>`;
const star = (R: number, k = 0.42) => 'M' + Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? R * k : R; return `${r(Math.cos(a) * q)},${r(Math.sin(a) * q)}`; }).join('L') + 'Z';
const heart = (R: number) => `M0,${r(R * 0.9)}C${r(-R * 1.4)},${r(-R * 0.1)} ${r(-R * 0.7)},${r(-R * 1.1)} 0,${r(-R * 0.35)}C${r(R * 0.7)},${r(-R * 1.1)} ${r(R * 1.4)},${r(-R * 0.1)} 0,${r(R * 0.9)}Z`;
const flower = (cx: number, cy: number, R: number, fill: string, mid: string, line: string) =>
  `<g transform="translate(${r(cx)},${r(cy)})">${[0, 72, 144, 216, 288].map((a) => `<circle cx="${r(Math.cos((a * Math.PI) / 180) * R)}" cy="${r(Math.sin((a * Math.PI) / 180) * R)}" r="${r(R * 0.8)}" fill="${fill}" stroke="${line}" stroke-width=".6"/>`).join('')}<circle r="${r(R * 0.65)}" fill="${mid}"/></g>`;
const band = (k: PetAccPaint) => `<path d="M-27,4Q0,-12 27,4" fill="none" stroke="${k.d}" stroke-width="4.5" stroke-linecap="round"/><path d="M-27,4Q0,-12 27,4" fill="none" stroke="${k.c}" stroke-width="2.2" stroke-linecap="round"/>`;

/** 第二批配件的定義（順序＝選單順序；base 是 petAccColors 的顏色索引或自訂原色） */
export const PET_ACC_ART: Record<string, PetAccDef> = {
  // ── 頭頂 ──
  beret: { slot: 'head', tint: true, base: 1, draw: (k) => `<path d="M-26,0C-30,-18 22,-24 28,-6C30,0 -20,4 -26,0Z" fill="${k.c}" ${k.s}/><path d="M2,-19l1,-6" stroke="${k.d}" stroke-width="3" stroke-linecap="round"/><path d="M-22,-2Q0,2 24,-4" fill="none" stroke="${k.d}" stroke-width="1.2" opacity=".6"/>` },
  cap: { slot: 'head', tint: true, base: 4, draw: (k) => `<path d="M-24,0C-24,-30 24,-30 24,0Z" fill="${k.c}" ${k.s}/><path d="M14,-2Q34,-4 40,2Q28,6 12,3Z" fill="${k.d}" ${k.s}/><path d="M0,-22V-1M-12,-18Q-8,-8 -8,-1M12,-18Q8,-8 8,-1" fill="none" stroke="${k.d}" stroke-width="1" opacity=".5"/><circle cy="-22" r="2.5" fill="${k.d}"/>` },
  bucket: { slot: 'head', tint: true, base: 2, draw: (k) => `<path d="M-32,2Q0,-8 32,2L26,-4H-26Z" fill="${k.c}" ${k.s}/><path d="M-20,-3C-20,-26 20,-26 20,-3Z" fill="${k.c}" ${k.s}/><path d="M-20,-8Q0,-11 20,-8" fill="none" stroke="${k.d}" stroke-width="2"/><path d="M-28,0Q0,-6 28,0" fill="none" stroke="${k.d}" stroke-width="1" stroke-dasharray="3 3" opacity=".6"/>` },
  santa: { slot: 'head', tint: true, base: 1, draw: (k) => `<path d="M-22,-2Q-14,-34 14,-36Q28,-34 32,-18Q24,-26 14,-25Q10,-22 22,-2Z" fill="${k.c}" ${k.s}/><rect x="-26" y="-6" width="50" height="10" rx="5" fill="${k.A.white}" stroke="${k.A.scene30}" stroke-width="1"/><circle cx="32" cy="-16" r="5.5" fill="${k.A.white}" stroke="${k.A.scene30}" stroke-width="1"/>` },
  cowboy: { slot: 'head', tint: true, base: (A) => [A.scene25, A.scene19], draw: (k) => `<path d="M-38,-2Q-34,6 0,4Q34,6 38,-2Q32,-6 22,-2H-22Q-32,-6 -38,-2Z" fill="${k.c}" ${k.s}/><path d="M-20,-1C-22,-30 -6,-26 0,-30C6,-26 22,-30 20,-1Z" fill="${k.c}" ${k.s}/><path d="M-20,-6Q0,-3 20,-6V-10Q0,-7 -20,-10Z" fill="${k.d}"/>` },
  pirate: { slot: 'head', tint: false, base: (A) => [A.ink, A.ink], draw: (k) => `<path d="M-30,0Q-26,-30 0,-28Q26,-30 30,0Q0,-6 -30,0Z" fill="${k.c}" ${k.s}/><path d="M-30,0Q0,-6 30,0" fill="none" stroke="${k.A.pet23}" stroke-width="2"/><circle cy="-16" r="5" fill="${k.A.white}"/><path d="M-5,-8l10,-4M5,-8l-10,-4" stroke="${k.A.white}" stroke-width="2" stroke-linecap="round"/><circle cx="-1.8" cy="-17" r="1.1" fill="${k.c}"/><circle cx="1.8" cy="-17" r="1.1" fill="${k.c}"/>` },
  witchhat: { slot: 'head', tint: true, base: 6, draw: (k) => `<ellipse rx="34" ry="5" fill="${k.c}" ${k.s}/><path d="M-18,-2Q-8,-24 6,-46Q4,-34 18,-2Z" fill="${k.c}" ${k.s}/><path d="M-17,-6H17L16,-11H-16Z" fill="${k.d}"/><rect x="-4" y="-12" width="8" height="7" rx="1" fill="none" stroke="${k.A.pet23}" stroke-width="1.6"/>` },
  tophat: { slot: 'head', tint: true, base: (A) => [A.ink, A.props1], draw: (k) => `<ellipse rx="30" ry="5" fill="${k.c}" ${k.s}/><rect x="-18" y="-34" width="36" height="33" rx="3" fill="${k.c}" ${k.s}/><rect x="-18" y="-10" width="36" height="6" fill="${k.A.pet20}"/><ellipse cy="-34" rx="18" ry="3.5" fill="${k.d}"/>` },
  bunnyband: { slot: 'head', tint: true, base: 3, draw: (k) => `${band(k)}${mirror(`<path d="M-15,-4C-24,-40 -6,-46 -6,-6Z" fill="${k.c}" ${k.s}/><path d="M-13,-9C-17,-32 -9,-37 -9,-9Z" fill="${k.A.white}" opacity=".6"/>`)}` },
  catband: { slot: 'head', tint: true, base: (A) => [A.ink, A.props1], draw: (k) => `${band(k)}${mirror(`<path d="M-24,-1L-17,-26L-5,-8Z" fill="${k.c}" ${k.s} stroke-linejoin="round"/><path d="M-19,-6L-16,-19L-9,-9Z" fill="${k.A.pet15}"/>`)}` },
  flowercrown: { slot: 'head', tint: false, base: 5, draw: (k) => `<path d="M-26,0Q0,-12 26,0" fill="none" stroke="${k.A.pet17}" stroke-width="2.5"/>${[-24, -12, 0, 12, 24].map((x, i) => `<ellipse cx="${x + 5}" cy="${r(-2 - (1 - (x / 26) ** 2) * 5)}" rx="4" ry="2" fill="${k.A.pet18}"/>` + flower(x, -4 - (1 - (x / 26) ** 2) * 6, 3.6, [k.A.pet20, k.A.pet23, k.A.white, k.A.pet15, k.A.pet12][i], k.A.pet23, k.A.pet25)).join('')}` },
  leafcrown: { slot: 'head', tint: false, base: (A) => [A.pet18, A.pet17], draw: (k) => mirror(`<path d="M-2,-2Q-20,-4 -28,4" fill="none" stroke="${k.d}" stroke-width="2"/>${[0, 1, 2, 3, 4].map((i) => { const x = -6 - i * 5, y = -3 + i * 1.4; return `<ellipse cx="${x}" cy="${r(y - 3)}" rx="4.5" ry="2" transform="rotate(${-30 + i * 6} ${x} ${r(y - 3)})" fill="${k.c}" ${k.s}/><ellipse cx="${x - 1}" cy="${r(y + 3)}" rx="4.5" ry="2" transform="rotate(${25 + i * 6} ${x - 1} ${r(y + 3)})" fill="${k.c}" ${k.s}/>`; }).join('')}`) },
  unicorn: { slot: 'head', tint: true, base: (A) => [A.white, A.pet23], draw: (k) => `<path d="M-7,0L0,-36L7,0Z" fill="${k.c}" stroke="${k.d}" stroke-width="1.4" stroke-linejoin="round"/><path d="M-6,-5L5,-9M-4,-14L4,-17M-2.5,-23L2.5,-25" stroke="${k.d}" stroke-width="1.4" stroke-linecap="round"/><path d="${star(4)}" transform="translate(12,-26)" fill="${k.A.pet23}"/><path d="${star(3)}" transform="translate(-12,-18)" fill="${k.A.pet15}"/>` },
  devilhorns: { slot: 'head', tint: true, base: 1, draw: (k) => `${band(k)}${mirror(`<path d="M-21,0Q-30,-16 -19,-27Q-19,-13 -10,-5Z" fill="${k.c}" ${k.s} stroke-linejoin="round"/>`)}` },
  propeller: { slot: 'head', tint: true, base: 4, draw: (k) => `<path d="M-22,0C-22,-26 22,-26 22,0Z" fill="${k.c}" ${k.s}/><path d="M-22,0C-22,-26 0,-26 0,-19V0Z" fill="${k.A.pet23}" opacity=".85"/><path d="M0,-19V-27" stroke="${k.A.props1}" stroke-width="2.5"/><ellipse cx="-10" cy="-28" rx="10" ry="3" fill="${k.A.pet20}" ${k.s}/><ellipse cx="10" cy="-28" rx="10" ry="3" fill="${k.A.pet18}" ${k.s}/><circle cy="-28" r="2.5" fill="${k.A.props1}"/>` },
  helmet: { slot: 'head', tint: true, base: 2, draw: (k) => `<path d="M-31,2Q0,-5 31,2L29,-4H-29Z" fill="${k.d}"/><path d="M-24,-3C-24,-31 24,-31 24,-3Z" fill="${k.c}" ${k.s}/><path d="M0,-28V-4" stroke="${k.d}" stroke-width="5"/><path d="M-14,-20q2,-4 6,-5" fill="none" stroke="${k.A.white}" stroke-width="2" stroke-linecap="round" opacity=".7"/>` },
  graduation: { slot: 'head', tint: true, base: (A) => [A.ink, A.props1], draw: (k) => `<path d="M-16,-9V0Q0,6 16,0V-9" fill="${k.c}" ${k.s}/><path d="M-30,-14L0,-24L30,-14L0,-4Z" fill="${k.c}" ${k.s} stroke-linejoin="round"/><path d="M0,-14L22,-10V6" fill="none" stroke="${k.A.pet23}" stroke-width="1.6"/><path d="M20,6l2,8l2,-8Z" fill="${k.A.pet23}"/><circle cy="-14" r="2" fill="${k.A.pet23}"/>` },
  tiara: { slot: 'head', tint: true, base: 2, draw: (k) => `<path d="M-22,0Q0,-6 22,0L18,-6Q12,-12 6,-10L0,-20L-6,-10Q-12,-12 -18,-6Z" fill="${k.c}" ${k.s} stroke-linejoin="round"/><circle cy="-11" r="3" fill="${k.A.pet12}" stroke="${k.A.white}" stroke-width=".8"/><circle cx="-12" cy="-5" r="1.6" fill="${k.A.pet15}"/><circle cx="12" cy="-5" r="1.6" fill="${k.A.pet15}"/>` },
  frog: { slot: 'head', tint: false, base: 5, draw: (k) => `<path d="M-26,0C-26,-26 26,-26 26,0Z" fill="${k.A.pet18}" stroke="${k.A.pet17}" stroke-width="1.2"/>${[-1, 1].map((sd) => `<circle cx="${sd * 12}" cy="-22" r="8" fill="${k.A.pet18}" stroke="${k.A.pet17}" stroke-width="1.2"/><circle cx="${sd * 12}" cy="-22" r="5" fill="${k.A.white}"/><circle cx="${sd * 12 + 1}" cy="-21" r="2.6" fill="${k.A.ink}"/>`).join('')}<path d="M-10,-8Q0,-3 10,-8" fill="none" stroke="${k.A.pet17}" stroke-width="1.6" stroke-linecap="round"/><circle cx="-17" cy="-9" r="2.5" fill="${k.A.pet15}" opacity=".7"/><circle cx="17" cy="-9" r="2.5" fill="${k.A.pet15}" opacity=".7"/>` },
  mushroom: { slot: 'head', tint: true, base: 1, draw: (k) => `<path d="M-30,0C-30,-32 30,-32 30,0Q0,-6 -30,0Z" fill="${k.c}" ${k.s}/>${[[-16, -10, 4], [0, -20, 5], [15, -11, 3.5], [-6, -6, 2.5], [22, -4, 2.2]].map(([x, y, rr]) => `<circle cx="${x}" cy="${y}" r="${rr}" fill="${k.A.white}"/>`).join('')}` },
  egg: { slot: 'head', tint: false, base: 7, draw: (k) => `<path d="M-22,-2C-22,-34 22,-34 22,-2L16,-8L10,-2L4,-8L-2,-2L-8,-8L-14,-2Z" fill="${k.A.white}" stroke="${k.A.scene30}" stroke-width="1.2" stroke-linejoin="round"/><path d="M-12,-22q3,-5 8,-6" fill="none" stroke="${k.A.scene30}" stroke-width="1.4" stroke-linecap="round"/>` },
  pudding: { slot: 'head', tint: false, base: 2, draw: (k) => `<path d="M-18,0L-12,-22Q0,-26 12,-22L18,0Q0,4 -18,0Z" fill="${k.A.pet23}" stroke="${k.A.pet24}" stroke-width="1.2"/><path d="M-12,-22Q0,-26 12,-22L13,-17Q6,-13 3,-17Q0,-12 -4,-17Q-8,-13 -13,-17Z" fill="${k.A.scene19}"/><circle cy="-27" r="4" fill="${k.A.pet20}"/><path d="M0,-31q2,-4 5,-5" fill="none" stroke="${k.A.pet17}" stroke-width="1.4"/>` },
  headband: { slot: 'head', tint: true, base: 1, draw: (k) => `<path d="M-30,6Q0,-4 30,6L30,13Q0,3 -30,13Z" fill="${k.c}" ${k.s}/><path d="M-30,9.5Q0,0 30,9.5" stroke="${k.A.white}" stroke-width="1.6" fill="none" opacity=".8"/>` },
  sailor: { slot: 'head', tint: true, base: 4, draw: (k) => `<path d="M-22,0C-22,-18 22,-18 22,0Z" fill="${k.A.white}" stroke="${k.A.scene30}" stroke-width="1.2"/><rect x="-24" y="-4" width="48" height="7" rx="3" fill="${k.c}"/><path d="M18,1l8,10l3,-2l-7,-9Z" fill="${k.c}"/><path d="${star(2.6)}" transform="translate(0,-10)" fill="${k.c}"/>` },
  nightcap: { slot: 'head', tint: true, base: 4, draw: (k) => `<path d="M-22,0C-20,-26 6,-34 30,-14Q34,-6 36,4Q26,-12 12,-14Q22,-6 22,0Z" fill="${k.c}" ${k.s}/><path d="${star(2.4)}" transform="translate(-6,-16)" fill="${k.A.pet23}"/><path d="${star(2)}" transform="translate(10,-22)" fill="${k.A.pet23}"/><circle cx="36" cy="6" r="5" fill="${k.A.white}" stroke="${k.d}" stroke-width="1"/><rect x="-24" y="-4" width="48" height="7" rx="3.5" fill="${k.A.white}" stroke="${k.d}" stroke-width="1"/>` },
  strawberry: { slot: 'head', tint: false, base: 1, draw: (k) => `<path d="M-22,-2C-22,-32 22,-32 22,-2Q0,4 -22,-2Z" fill="${k.A.pet20}" stroke="${k.A.pet21}" stroke-width="1.2"/>${[[-12, -8], [0, -6], [12, -8], [-6, -16], [6, -16], [0, -24], [-15, -16], [15, -16]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="1.2" ry="1.8" fill="${k.A.pet23}"/>`).join('')}<path d="M-10,-24L-4,-27L0,-34L4,-27L10,-24L3,-24L0,-21L-3,-24Z" fill="${k.A.pet18}" stroke="${k.A.pet17}" stroke-width="1"/>` },
  // ── 頭上漂浮 ──
  star: { slot: 'float', tint: true, base: 2, draw: (k) => `<g transform="translate(16,-2) rotate(12)"><circle r="16" fill="${k.c}" opacity=".18"/><path d="${star(12)}" fill="${k.c}" ${k.s} stroke-linejoin="round"/><path d="M-4,-4l3,-2" stroke="${k.A.white}" stroke-width="1.6" stroke-linecap="round" opacity=".8"/></g>` },
  cloud: { slot: 'float', tint: true, base: 7, draw: (k) => `<g transform="translate(14,-6)"><path d="M-18,4Q-24,4 -22,-3Q-22,-10 -14,-9Q-12,-18 -2,-16Q6,-22 12,-14Q22,-14 20,-5Q26,0 20,4Z" fill="${k.c}" ${k.s}/>${[-10, 0, 10].map((x, i) => `<path d="M${x},${9 + i * 2}q-2,3 0,4q2,-1 0,-4Z" fill="${k.A.pet12}"/>`).join('')}</g>` },
  heartfloat: { slot: 'float', tint: true, base: 3, draw: (k) => `<path d="${heart(8)}" transform="translate(12,-2) rotate(12)" fill="${k.c}" ${k.s}/><path d="${heart(5)}" transform="translate(-6,-10) rotate(-14)" fill="${k.c}" ${k.s}/><path d="${heart(3.5)}" transform="translate(24,-14)" fill="${k.c}" opacity=".7"/>` },
  // ── 耳邊 ──
  hairclip: { slot: 'ear', tint: true, base: 2, draw: (k) => `<path d="${star(9)}" fill="${k.c}" ${k.s} stroke-linejoin="round"/><circle cx="-2" cy="-2" r="1.4" fill="${k.A.white}" opacity=".8"/>` },
  hibiscus: { slot: 'ear', tint: false, base: 1, draw: (k) => `<ellipse cx="6" cy="8" rx="6" ry="3" transform="rotate(30 6 8)" fill="${k.A.pet18}"/>${flower(0, 0, 6, k.A.pet20, k.A.pet23, k.A.pet21)}<path d="M0,0l7,-6" stroke="${k.A.pet23}" stroke-width="1.6" stroke-linecap="round"/><circle cx="7" cy="-6" r="1.6" fill="${k.A.pet16}"/>` },
  cherry: { slot: 'ear', tint: false, base: 1, draw: (k) => `<path d="M-5,6Q-3,-6 3,-10M5,7Q4,-4 3,-10" fill="none" stroke="${k.A.pet17}" stroke-width="1.6"/><ellipse cx="7" cy="-10" rx="5" ry="2.4" transform="rotate(-20 7 -10)" fill="${k.A.pet18}"/><circle cx="-5" cy="8" r="5" fill="${k.A.pet20}" stroke="${k.A.pet21}" stroke-width="1"/><circle cx="6" cy="9" r="5" fill="${k.A.pet20}" stroke="${k.A.pet21}" stroke-width="1"/><circle cx="-6.5" cy="6.5" r="1.3" fill="${k.A.white}" opacity=".8"/>` },
  feather: { slot: 'ear', tint: true, base: 4, draw: (k) => `<path d="M0,8C-6,-4 -3,-18 7,-26C11,-14 9,-1 0,8Z" fill="${k.c}" ${k.s}/><path d="M0,8Q3,-8 6,-22" fill="none" stroke="${k.d}" stroke-width="1.2"/><path d="M2,-4l-4,-3M3,-10l-4,-3M4,-16l-3,-3" stroke="${k.A.white}" stroke-width="1" opacity=".6"/>` },
  earring: { slot: 'ear', tint: true, base: 2, draw: (k) => `<circle cy="4" r="6" fill="none" stroke="${k.c}" stroke-width="2.4"/><circle cy="11" r="3" fill="${k.A.pet12}" stroke="${k.d}" stroke-width="1"/><circle cx="-1" cy="10" r="1" fill="${k.A.white}"/>` },
  maple: { slot: 'ear', tint: false, base: 1, draw: (k) => `<path d="M0,10V2M0,2L-3,4L-10,2L-8,-1L-12,-6L-6,-6L-6,-10L-2,-7L0,-13L2,-7L6,-10L6,-6L12,-6L8,-1L10,2L3,4Z" fill="${k.A.props16}" stroke="${k.A.props17}" stroke-width="1" stroke-linejoin="round"/>` },
  clover: { slot: 'ear', tint: false, base: 5, draw: (k) => `<path d="M0,0Q3,8 1,12" fill="none" stroke="${k.A.pet17}" stroke-width="1.6"/>${[0, 90, 180, 270].map((a) => `<path d="${heart(4.5)}" transform="rotate(${a + 45}) translate(0,-5) rotate(180)" fill="${k.A.pet18}" stroke="${k.A.pet17}" stroke-width=".8"/>`).join('')}` },
};

const FACE: Record<string, FaceDef> = {
  monocle: { slot: 'face', tint: true, base: 2, single: true, lens: (k, g) => `<circle r="${r(g)}" fill="${k.A.white}" fill-opacity=".2" stroke="${k.c}" stroke-width="2.6"/><path d="M${r(g * 0.7)},${r(g * 0.7)}Q${r(g * 1.4)},${r(g * 1.8)} ${r(g * 0.6)},${r(g * 2.6)}" fill="none" stroke="${k.c}" stroke-width="1.4" stroke-dasharray="2 1.5"/><path d="M${r(-g * 0.4)},${r(-g * 0.5)}q3,-2 6,0" fill="none" stroke="${k.A.white}" stroke-width="1.4" stroke-linecap="round" opacity=".8"/>` },
  squareglasses: { slot: 'face', tint: true, base: (A) => [A.ink, A.props1], lens: (k, g) => `<rect x="${r(-g)}" y="${r(-g * 0.75)}" width="${r(g * 2)}" height="${r(g * 1.5)}" rx="${r(g * 0.25)}" fill="${k.A.white}" fill-opacity=".18" stroke="${k.c}" stroke-width="2.6"/>` },
  heartglasses: { slot: 'face', tint: true, base: 3, lens: (k, g) => `<path d="${heart(g * 1.05)}" transform="translate(0,${r(g * 0.1)})" fill="${k.c}" fill-opacity=".35" stroke="${k.c}" stroke-width="2.4" stroke-linejoin="round"/>` },
  starglasses: { slot: 'face', tint: true, base: 2, lens: (k, g) => `<path d="${star(g * 1.3, 0.55)}" fill="${k.c}" fill-opacity=".3" stroke="${k.c}" stroke-width="2.2" stroke-linejoin="round"/>` },
  goggles: { slot: 'face', tint: true, base: 4, lens: (k, g) => `<circle r="${r(g * 1.05)}" fill="${k.A.pet12}" fill-opacity=".3" stroke="${k.c}" stroke-width="3.6"/><circle r="${r(g * 1.05)}" fill="none" stroke="${k.d}" stroke-width="1"/><path d="M${r(-g * 0.45)},${r(-g * 0.45)}q3,-2 6,0" fill="none" stroke="${k.A.white}" stroke-width="1.6" stroke-linecap="round"/>` },
  eyepatch: { slot: 'face', tint: false, base: (A) => [A.ink, A.ink], single: true, lens: (k, g) => `<path d="M${r(-g * 0.9)},${r(-g * 0.6)}L${r(-g * 3.2)},${r(-g * 1.8)}M${r(g * 0.9)},${r(-g * 0.6)}L${r(g * 2.2)},${r(-g * 1.9)}" stroke="${k.c}" stroke-width="1.6" stroke-linecap="round"/><ellipse rx="${r(g * 0.95)}" ry="${r(g * 0.8)}" fill="${k.c}"/>` },
  mask: { slot: 'face', tint: true, base: 6, lens: (k, g) => `<path d="M${r(g * 1.1)},${r(-g * 0.5)}Q${r(-g * 0.4)},${r(-g * 1.3)} ${r(-g * 1.7)},${r(-g * 1.1)}Q${r(-g * 1.3)},${r(g * 0.9)} ${r(g * 1.1)},${r(g * 0.6)}Z" fill="none" stroke="${k.c}" stroke-width="${r(g * 0.4)}" stroke-linejoin="round"/><circle cx="${r(-g * 1.7)}" cy="${r(-g * 1.1)}" r="1.8" fill="${k.A.pet23}"/>` },
};

const NECK: Record<string, NeckDef> = {
  medal: { slot: 'neck', tint: true, base: 2, strap: 'cord', pendant: (k) => `<path d="M-4,-2L0,6L4,-2" fill="${k.A.pet12}"/><circle cy="12" r="8" fill="${k.c}" ${k.s}/><path d="${star(4.5)}" transform="translate(0,12)" fill="${k.d}"/><circle cx="-3" cy="9" r="1.4" fill="${k.A.white}" opacity=".8"/>` },
  pearls: { slot: 'neck', tint: true, base: 7, strap: 'beads', pendant: (k) => `<circle cy="5" r="3.6" fill="${k.c}" ${k.s}/><circle cx="-1" cy="4" r="1" fill="${k.A.white}"/>` },
  heartlocket: { slot: 'neck', tint: true, base: 3, strap: 'cord', pendant: (k) => `<path d="${heart(6.5)}" transform="translate(0,9)" fill="${k.c}" ${k.s}/><path d="M-2.5,6q1.5,-2 3,-1" fill="none" stroke="${k.A.white}" stroke-width="1.2" stroke-linecap="round" opacity=".8"/>` },
  cape: { slot: 'neck', tint: true, base: 1, strap: 'none', pendant: (k, nw, side) => (side ? `<path d="M2,-1L${r(-nw * 1.4)},-6Q${r(-nw * 2.2)},10 ${r(-nw * 2)},30L${r(-nw * 0.9)},24Q-4,12 2,-1Z" fill="${k.c}" ${k.s}/>` : mirror(`<path d="M-4,-1L${r(-nw)},-3Q${r(-nw - 10)},14 ${r(-nw - 8)},28L${r(-nw + 4)},22Q-6,10 -4,-1Z" fill="${k.c}" ${k.s}/>`)) + `<circle cy="0" r="3.6" fill="${k.A.pet23}" stroke="${k.A.pet24}" stroke-width="1"/>` },
  lei: { slot: 'neck', tint: false, base: 3, strap: 'flowers', pendant: () => '' },
  bib: { slot: 'neck', tint: true, base: 7, strap: 'none', pendant: (k, nw) => `<path d="M${r(-nw * 0.7)},-4Q0,1 ${r(nw * 0.7)},-4Q${r(nw * 0.7)},18 0,20Q${r(-nw * 0.7)},18 ${r(-nw * 0.7)},-4Z" fill="${k.c}" ${k.s}/><path d="M${r(-nw * 0.62)},0Q0,5 ${r(nw * 0.62)},0" fill="none" stroke="${k.A.pet15}" stroke-width="1.4" stroke-dasharray="2 2"/><path d="${heart(3.5)}" transform="translate(0,10)" fill="${k.A.pet15}"/>` },
  collartag: { slot: 'neck', tint: true, base: 4, strap: 'band', pendant: (k) => `<circle cy="2" r="1.6" fill="none" stroke="${k.A.pet24}" stroke-width="1.2"/><path d="M-5,5h10a3,3 0 0 1 0,6a3,3 0 0 1 -3,3h-4a3,3 0 0 1 -3,-3a3,3 0 0 1 0,-6Z" fill="${k.A.pet23}" stroke="${k.A.pet24}" stroke-width="1"/>` },
};
Object.assign(PET_ACC_ART, FACE, NECK);

/** 第二批配件的 id（依選單順序） */
export const PET_ACC_ART_KEYS = Object.keys(PET_ACC_ART);
export const petAccDef = (acc: string): PetAccDef | undefined => PET_ACC_ART[acc];
export const isPetNeckAcc = (acc: string) => PET_ACC_ART[acc]?.slot === 'neck';

/** 二次貝茲曲線上的點（頸繩上的珠子、花） */
const qpt = (x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, t: number) => [(1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1];

function strapSvg(def: NeckDef, k: PetAccPaint, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, size: number): string {
  const path = `M${r(x0)},${r(y0)}Q${r(cx)},${r(cy)} ${r(x1)},${r(y1)}`;
  if (def.strap === 'cord') return `<path d="${path}" fill="none" stroke="${k.A.pet24}" stroke-width="${r(1.8 * size)}" stroke-linecap="round"/>`;
  if (def.strap === 'band') return `<path d="${path}" fill="none" stroke="${k.d}" stroke-width="${r(6 * size)}" stroke-linecap="round"/><path d="${path}" fill="none" stroke="${k.c}" stroke-width="${r(4 * size)}" stroke-linecap="round"/>`;
  if (def.strap === 'beads' || def.strap === 'flowers') {
    const n = def.strap === 'beads' ? 11 : 7, cols = [k.A.pet20, k.A.pet23, k.A.white, k.A.pet15, k.A.pet12];
    return Array.from({ length: n }, (_, i) => { const [x, y] = qpt(x0, y0, cx, cy, x1, y1, i / (n - 1)); return def.strap === 'beads' ? `<circle cx="${r(x)}" cy="${r(y)}" r="${r(2.4 * size)}" fill="${k.c}" ${k.s}/>` : flower(x, y, 3.4 * size, cols[i % cols.length], k.A.pet23, k.A.pet25); }).join('');
  }
  return '';
}

export interface PetAccFrontAnchor { top: number; ny: number; ex: number; eb: number; exx: number; fy: number; gr: number; headW: number; neckW: (y: number) => number }

/** 正面：回傳配件的 SVG（不是第二批配件時回傳 null） */
export function petAccFrontSvg(acc: string, k: PetAccPaint, a: PetAccFrontAnchor): string | null {
  const def = PET_ACC_ART[acc];
  if (!def) return null;
  if (def.slot === 'neck') {
    const cy = a.ny + 5, nw = a.neckW(cy + 2) * 0.96;
    return strapSvg(def, k, -nw, cy, 0, cy + 9, nw, cy, 1) + `<g transform="translate(0,${r(cy + 4.5)})">${def.pendant(k, nw)}</g>`;
  }
  if (def.slot === 'head') return `<g transform="translate(0,${r(a.top + 6)}) scale(${r(a.headW / 30 * 100) / 100})">${def.draw(k)}</g>`;
  if (def.slot === 'float') return `<g transform="translate(0,${r(a.top - 12)})">${def.draw(k)}</g>`;
  if (def.slot === 'ear') return `<g transform="translate(${r(-a.ex - 2)},${r(a.eb + 4)}) rotate(-18)">${def.draw(k)}</g>`;
  if (def.slot === 'face') {
    const g = a.gr;
    if (def.single) return `<g transform="translate(${r(a.exx)},${r(a.fy)}) scale(-1,1)">${def.lens(k, g)}</g>`;
    const lensL = `<g transform="translate(${r(-a.exx)},${r(a.fy)})">${def.lens(k, g)}</g>`, lensR = `<g transform="translate(${r(a.exx)},${r(a.fy)}) scale(-1,1)">${def.lens(k, g)}</g>`;
    const bridge = `<path d="M${r(-a.exx + g)},${r(a.fy)}Q0,${r(a.fy - 5)} ${r(a.exx - g)},${r(a.fy)}M${r(-a.exx - g)},${r(a.fy)}l-6,-3M${r(a.exx + g)},${r(a.fy)}l6,-3" fill="none" stroke="${k.c}" stroke-width="2.4" stroke-linecap="round"/>`;
    return lensL + lensR + bridge;
  }
  return null;
}

export interface PetAccSideAnchor { hr: number; ex: number; ey: number }

/** 側面（頭部座標，原點在頭中心）：頭頂、漂浮、耳邊、眼部配件；頸部配件回傳 '' */
export function petAccSideHeadSvg(acc: string, k: PetAccPaint, a: PetAccSideAnchor): string | null {
  const def = PET_ACC_ART[acc];
  if (!def) return null;
  const { hr } = a;
  if (def.slot === 'head') return `<g transform="translate(-1,${r(-hr * 0.7)}) rotate(-8) scale(${r((hr * 0.85) / 30 * 100) / 100})">${def.draw(k)}</g>`;
  if (def.slot === 'float') return `<g transform="translate(-2,${r(-hr * 1.35)}) scale(${r(Math.min(1, hr / 26) * 100) / 100})">${def.draw(k)}</g>`;
  if (def.slot === 'ear') return `<g transform="translate(-4,${r(-hr * 0.78)}) rotate(-15) scale(.75)">${def.draw(k)}</g>`;
  if (def.slot === 'face') {
    const g = hr * 0.3;
    const temple = def.single ? '' : `<path d="M${r(a.ex - g)},${r(a.ey)}L${r(-hr * 0.35)},${r(a.ey - hr * 0.08)}" stroke="${k.c}" stroke-width="2" stroke-linecap="round"/>`;
    return `<g transform="translate(${r(a.ex)},${r(a.ey)})">${def.lens(k, g)}</g>${temple}`;
  }
  return '';
}

export interface PetAccNeckSideAnchor { hx: number; hy: number; hrE: number }

/** 側面頸部配件（身體座標）；不是第二批頸部配件時回傳 null */
export function petAccSideNeckSvg(acc: string, k: PetAccPaint, a: PetAccNeckSideAnchor): string | null {
  const def = PET_ACC_ART[acc];
  if (!def || def.slot !== 'neck') return null;
  const { hx, hy, hrE } = a;
  return strapSvg(def, k, hx - hrE * 0.78, hy + hrE * 0.5, hx - hrE * 0.15, hy + hrE * 1.0, hx + hrE * 0.4, hy + hrE * 0.85, 0.75)
    + `<g transform="translate(${r(hx - hrE * 0.08)},${r(hy + hrE * 0.82)}) scale(.7)">${def.pendant(k, hrE * 0.9, true)}</g>`;
}

/** 第二批配件的原色 */
export function petAccBaseColor(acc: string, A: Art, list: ReadonlyArray<[string, string]>): [string, string] | null {
  const def = PET_ACC_ART[acc];
  if (!def) return null;
  return typeof def.base === 'number' ? list[def.base] : def.base(A);
}
