/**
 * 電子寵物作圖（#147）：寵物、背景、擺設、手、食物、球、特效都由程式產生 SVG 字串。
 * 純函式、不 import 任何執行期模組：App 用 SvgXml 顯示靜態圖（今天頁卡片、家人的寵物），
 * scripts/gen-pet-stage.js 也把本檔轉成 JS 嵌進動畫舞台（WebView）。
 * 顏色一律由呼叫端傳入（design/tokens.json 的 pet 區段 → app/src/theme/tokens.ts petColors）。
 */
import { isPetNeckAcc, petAccBaseColor, petAccDef, petAccFrontMidSvg, petAccFrontSvg, petAccSideHeadSvg, petAccSideNeckSvg } from './petAccArt';
import type { PetParts, PetScene } from './pet';
import { petBgDecorLayers, petFurnitureSvg, PET_FURNITURE, PET_FURNITURE_X, PET_WALL_DECOR_X } from './petPropArt';

export interface PetArtColors {
  /** 10 組身體配色：[底色, 深色, 亮色, 腮紅]（順序同 PET_COLOR_NAMES） */
  palettes: readonly (readonly string[])[];
  /** 其餘插圖用色 */
  art: Readonly<Record<string, string>>;
}

/**
 * 主要表情（一次只顯示一個）：病倒 > 生病 > 餓 > 髒 > 想睡 > 無聊 > 普通／開心。
 * 有生理需求時由 petVitals 的 petFace 決定；沒有時由 petFaceOf 依全家狀態推算。
 */
export type PetFace = 'happy' | 'ok' | 'bored' | 'sleepy' | 'dirty' | 'hungry' | 'sick' | 'down';
export const PET_FACES: readonly PetFace[] = ['happy', 'ok', 'bored', 'sleepy', 'dirty', 'hungry', 'sick', 'down'];
export interface PetLookState { full: number; mood: number; clean: number; stage: number; face?: PetFace }
/** 成長階段（幼年、少年、成年）的身體大小比例 */
export const PET_STAGE_K: readonly number[] = [0.62, 0.82, 1];
/** 用傢俱時寵物縮到跟傢俱相稱的大小（相對成熟期原寸，約坐在沙發上剛好到椅背）；幼體本來就小，縮得少 */
export const PET_FURN_SIZE = 0.3;
/** 遠景：傢俱擺在後面一排（往上移），寵物平常站在前景；去用傢俱時邊縮小邊走進遠景（PET_FAR_DY 為往上移的距離） */
export const PET_FAR_DY = -14;
/** 地面前景與遠景的分界（y） */
export const PET_FAR_EDGE = 246;
/** 留在前景的擺設（睡覺、吃飯用原本大小）；其餘傢俱、玩具、盆栽、路燈都在遠景 */
export const PET_NEAR_PROPS: readonly string[] = ['bed', 'bowl'];
/** 寵物在舞台上平常的大小（相對原寸）：跟傢俱相稱；帶出門（AR）不縮 */
export const PET_HOME_ZOOM = 0.45;
/** 用傢俱時再縮多少（相對平常大小）：跑向遠景，到成熟期原寸的 PET_FURN_SIZE */
export const petFurnScale = (stage: number, zoom: number = PET_HOME_ZOOM) => Math.min(1, PET_FURN_SIZE / ((PET_STAGE_K[stage] ?? 1) * zoom));
/** issue 198 成長比例：幼體頭大（頭身比高）、腿短；成長期介於中間；成熟期為原比例（正面、側面、轉身共用同一組，頭才接得起來） */
export const PET_STAGE_HEAD: readonly number[] = [1.14, 1.06, 1];
export const PET_STAGE_LEG: readonly number[] = [0.8, 0.9, 1];
/**
 * 進化動畫（舞台 evolve）：p＝0～1 的進度、R＝新外型／舊外型的大小比。
 * 0～0.15 縮起來蓄力；0.15～0.5 發光變白色剪影，在舊、新大小之間越閃越快；0.5 最亮時換外型（之後大小以新外型為準）；
 * 0.5～0.62 再閃一下穩定下來；0.62～0.82 光散開、慢慢落地；0.82～1 開心彈一下。
 * 回傳 s＝整體縮放、sx/sy＝擠壓、y＝往上浮（負值）、glow＝0～1 的發光量。
 */
export function petEvolveShape(p: number, R: number): { s: number; sx: number; sy: number; y: number; glow: number } {
  const e = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
  const cl = (x: number) => Math.max(0, Math.min(1, x));
  if (p < 0.15) { const q = Math.sin((Math.PI / 2) * (p / 0.15)); return { s: 1, sx: 1 + 0.06 * q, sy: 1 - 0.1 * q, y: 0, glow: 0 }; }
  if (p < 0.62) {
    const g = e(cl((p - 0.15) / 0.2)), relax = 1 - e(cl((p - 0.15) / 0.12));
    /* 越閃越快：相位隨時間平方增加，共約 7 次 */
    const ph = ((p - 0.15) / 0.47) ** 2 * 7, big = Math.sin(ph * Math.PI * 2) > 0;
    const s = p < 0.5 ? (big ? R : 1) : big ? 1 / R : 1;
    return { s, sx: 1 + 0.06 * relax, sy: 1 - 0.1 * relax, y: -8 * g, glow: g };
  }
  if (p < 0.82) { const g = 1 - e((p - 0.62) / 0.2); return { s: 1, sx: 1, sy: 1, y: -8 * g, glow: g }; }
  const b = Math.sin(Math.PI * ((p - 0.82) / 0.18));
  return { s: 1, sx: 1 - 0.04 * b, sy: 1 + 0.06 * b, y: -12 * b, glow: 0 };
}
/** 表情的門檻：低於這個值才會顯示對應的表情 */
export const PET_FACE_LOW = 30;
/** 沒有指定表情時，由全家狀態推算（餓 > 髒 > 無聊；平均 ≥ 67 開心） */
export function petFaceOf(s: { full: number; mood: number; clean: number; face?: PetFace }): PetFace {
  if (s.face) return s.face;
  if (s.full < PET_FACE_LOW) return 'hungry';
  if (s.clean < PET_FACE_LOW) return 'dirty';
  if (s.mood < PET_FACE_LOW) return 'bored';
  return (s.full + s.mood + s.clean) / 3 >= 67 ? 'happy' : 'ok';
}
/** 表情的大致分級（舞台的待機動作與姿勢用）：2 開心、1 普通（含餓、髒）、0 低落（無聊、想睡、生病、病倒） */
export const petFaceGrade = (f: PetFace): 0 | 1 | 2 => (f === 'happy' ? 2 : f === 'ok' || f === 'hungry' || f === 'dirty' ? 1 : 0);
/** 頭上的心情小圖示（普通時沒有） */
export const PET_FACE_ICON: Record<PetFace, string> = { happy: '愛心', ok: '', bored: '球', sleepy: 'Zz', dirty: '臭臭', hungry: '飯糰', sick: '溫度計', down: '驚嘆號' };
/** 讀屏用的樣子描述（與小圖示對應） */
export const PET_FACE_LABEL: Record<PetFace, string> = { happy: '心情很好', ok: '看起來還不錯', bored: '有點無聊', sleepy: '想睡覺', dirty: '身上髒髒的', hungry: '肚子餓了', sick: '不太舒服', down: '病倒了' };
export type PetEyeMode = 'open' | 'happy' | 'closed' | 'love' | 'star' | 'wow' | 'anim';
export const PET_EYE_MODES = ['open', 'happy', 'closed', 'love', 'star', 'wow'] as const;
export interface PetMeta { k: number; fy: number; top: number; hw: number; /** 側面圖：趴下時身體往下移多少（已乘 k） */ lie?: number; /** 側面圖：趴下時頭往下放多少（頭的座標，未乘 k） */ lieHead?: number; /** 側面圖：頭的放大倍數（頭的群組內座標要再乘上它） */ hs?: number; /** 側面圖（已乘 k）：頭中心 x、頭半徑、背的高度、肚子的高度（互動時算手、食物的位置） */ hx?: number; hr?: number; bt?: number; bb?: number; /** 轉身用（已乘 k）：眼睛位置（正面＝近側眼，側面＝側面眼）、正面頭中心高度 */ ex?: number; ey?: number; hcy?: number }
/** 轉身中間格的畫法：turn＝正面往右轉的程度（0～1.2），headOnly＝只畫脖子以上（接在側面身體上） */
export interface PetTurnOpt { turn?: number; headOnly?: boolean }

const r = (n: number) => Math.round(n * 10) / 10;
/** 依比例調暗色碼 */
export const petDarken = (h: string, f: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(h.substr(i, 2), 16) * (1 - f)).toString(16).padStart(2, '0')).join('');
/**
 * 身形（依習性）：正面 Q 版坐姿，外框由「頭（橢圓）＋身體（橢圓，可上寬下窄）＋脖子」平滑接合而成，左右對稱、腳底 y=0。
 * 寬度是身體半寬的倍數；fy＝眼睛高度、eb＝耳朵根部、ny＝脖子（圍巾、領結）、w＝整體寬度倍數。
 */
interface Ell { w: number; cy: number; ry: number; taper?: number; /** 超橢圓指數（>2 較方、頭頂較平） */ p?: number }
interface PetShape { head: Ell; body: Ell; /** 額外的鼓起：兔子坐姿的圓後腿、倉鼠的頰囊 */ hip?: Ell; neck?: { w: number; y0: number; y1: number }; /** 兩頰蓬毛：在 y 附近的外框長出往外下方的尖毛 */ cheek?: { y: number; a: number; h?: number; n?: number }; fy: number; eb: number; ny: number; w: number }
const CAT_SHAPE: PetShape = { head: { w: 0.74, cy: -70, ry: 22 }, body: { w: 1, cy: -26, ry: 32 }, fy: -70, eb: -86, ny: -50, w: 1 };
/** 鳥：身體離地，用細腳站著 */
/** 家貓：頭較寬、頭頂較平、兩頰有蓬毛（臉呈飯糰形） */
const HOUSECAT_SHAPE: PetShape = { head: { w: 0.82, cy: -69, ry: 22, p: 2.25 }, body: { w: 1, cy: -27, ry: 33 }, cheek: { y: -62, a: 0.1 }, fy: -70, eb: -85, ny: -50, w: 1 };
/** 布偶貓：兩頰長毛蓬成一圈往下垂的鬃毛（較長、較寬、毛束較多） */
const RAGDOLL_SHAPE: PetShape = { ...HOUSECAT_SHAPE, cheek: { y: -56, a: 0.24, h: 13, n: 3 } };
/** 兔：頭略方圓、兩頰微蓬，身體下寬（坐姿梨形）；獅子兔兩頰是一圈蓬鬆鬃毛 */
const RABBIT_SHAPE: PetShape = { head: { w: 0.84, cy: -66, ry: 22, p: 1.9 }, body: { w: 0.74, cy: -32, ry: 27 }, hip: { w: 0.96, cy: -20, ry: 20, p: 2.3 }, cheek: { y: -58, a: 0.1, h: 10 }, fy: -66, eb: -80, ny: -47, w: 1 };
const LIONHEAD_SHAPE: PetShape = { ...RABBIT_SHAPE, cheek: { y: -58, a: 0.26, h: 14, n: 4 } };
/** 倉鼠：頭身連成一顆飯糰、沒有脖子，兩頰頰囊鼓起 */
const HAMSTER_SHAPE: PetShape = { head: { w: 0.86, cy: -58, ry: 26, p: 2 }, body: { w: 1, cy: -31, ry: 31 }, hip: { w: 0.98, cy: -49, ry: 15 }, fy: -60, eb: -78, ny: -37, w: 0.98 };
/** 鷹：站得直挺、頭小頂平、肩寬胸厚的長身形，與圓胖的寵物鳥區分 */
const EAGLE_SHAPE: PetShape = { head: { w: 0.6, cy: -96, ry: 19, p: 2.3 }, body: { w: 0.98, cy: -50, ry: 44, taper: 0.55 }, fy: -97, eb: -110, ny: -78, w: 0.96 };
/** 貓頭鷹：大圓頭幾乎和身體連成一體、沒有脖子 */
const OWL_SHAPE: PetShape = { head: { w: 0.94, cy: -66, ry: 28, p: 2.2 }, body: { w: 1, cy: -36, ry: 36, taper: 0.22 }, fy: -66, eb: -88, ny: -42, w: 1 };
/** 猛禽各品種頭型（正面 w／ry／p、側面寬高倍率與超橢圓指數）：白頭海鵰大而頂平、游隼小圓頭、大冠鷲寬頭、鳳頭蒼鷹小頭；雪鴞最圓最大、倉鴞寬而頂平、領角鴞較小偏方、褐林鴞大圓頭 */
export const RAPTOR_HEAD: Record<string, { w: number; ry: number; p: number; sx: number; sy: number; sp: number }> = {
  vmark: { w: 0.68, ry: 21, p: 2.8, sx: 1.1, sy: 0.9, sp: 2.8 },
  solid: { w: 0.55, ry: 18, p: 2, sx: 0.96, sy: 0.96, sp: 2 },
  belly: { w: 0.65, ry: 20, p: 2.5, sx: 1.06, sy: 0.92, sp: 2.5 },
  stripes: { w: 0.53, ry: 17.5, p: 2.3, sx: 0.98, sy: 0.88, sp: 2.3 },
  feather: { w: 1, ry: 30, p: 2, sx: 1.14, sy: 1.1, sp: 2 },
  scales: { w: 0.93, ry: 27, p: 2.9, sx: 1.08, sy: 1.02, sp: 2.9 },
  spots: { w: 0.84, ry: 25, p: 2.7, sx: 1, sy: 0.98, sp: 2.7 },
  none: { w: 0.97, ry: 29, p: 2.05, sx: 1.12, sy: 1.06, sp: 2.05 },
};
const BIRD_SHAPE: PetShape = { head: { w: 0.62, cy: -84, ry: 18 }, body: { w: 1, cy: -46, ry: 34, taper: 0.4 }, fy: -84, eb: -96, ny: -68, w: 1 };
/** 寵物鳥：圓頭與水滴身體連成一體（鸚鵡、文鳥的胖胖坐姿） */
const PETBIRD_SHAPE: PetShape = { head: { w: 0.7, cy: -80, ry: 22 }, body: { w: 0.98, cy: -42, ry: 37, taper: 0.42 }, fy: -82, eb: -96, ny: -64, w: 0.98 };
export const PET_SHAPES: Record<string, PetShape> = {
  cat: CAT_SHAPE,
  /** 貓科（野生）：頭略寬、口鼻較長，身體結實 */
  leopardcat: { head: { w: 0.8, cy: -70, ry: 22, p: 2.1 }, body: { w: 1, cy: -27, ry: 33 }, cheek: { y: -62, a: 0.06 }, fy: -70, eb: -86, ny: -50, w: 1 },
  dog: { head: { w: 0.78, cy: -68, ry: 22 }, body: { w: 1, cy: -26, ry: 34 }, fy: -68, eb: -84, ny: -48, w: 1 },
  rabbit: RABBIT_SHAPE,
  hamster: HAMSTER_SHAPE,
  bird: PETBIRD_SHAPE,
  raptor: EAGLE_SHAPE,
  magpie: { ...BIRD_SHAPE, body: { w: 0.86, cy: -46, ry: 36, taper: 0.45 }, w: 0.94 },
  /** 熊：大圓頭、寬肩、身體下寬厚實 */
  twbear: { head: { w: 0.84, cy: -68, ry: 24, p: 2.1 }, body: { w: 1.06, cy: -31, ry: 32, taper: -0.08 }, fy: -68, eb: -88, ny: -46, w: 1.04 },
  pangolin: { head: { w: 0.42, cy: -80, ry: 20 }, body: { w: 1, cy: -38, ry: 40 }, fy: -46, eb: -76, ny: -22, w: 1 },
  macaque: { head: { w: 0.66, cy: -76, ry: 19 }, body: { w: 0.98, cy: -30, ry: 30 }, fy: -76, eb: -88, ny: -56, w: 1 },
  deer: { head: { w: 0.58, cy: -88, ry: 16 }, body: { w: 0.95, cy: -24, ry: 28 }, neck: { w: 0.36, y0: -84, y1: -42 }, fy: -88, eb: -100, ny: -66, w: 0.92 },
};
/** 米克斯（修長獵犬）：上寬下窄的楔形頭、長脖子、深胸細腰、長腿（頭不可太圓，避免像吉娃娃） */
const HOUND_SHAPE: PetShape = { head: { w: 0.64, cy: -90, ry: 22, taper: 0.6 }, body: { w: 0.8, cy: -40, ry: 36, taper: 0.38 }, neck: { w: 0.46, y0: -80, y1: -58 }, fy: -95, eb: -104, ny: -68, w: 0.9 };
/** 拉不拉多：寬頭、厚實胸；黃金獵犬：頭稍寬、蓬鬆身形 */
const LAB_SHAPE: PetShape = { head: { w: 0.86, cy: -70, ry: 22 }, body: { w: 1.02, cy: -27, ry: 35 }, fy: -70, eb: -86, ny: -49, w: 1 };
const GOLD_SHAPE: PetShape = { head: { w: 0.8, cy: -70, ry: 22 }, body: { w: 1.04, cy: -28, ry: 35 }, fy: -70, eb: -86, ny: -49, w: 1 };
const ellX = (e: Ell, y: number) => { const u = (y - e.cy) / e.ry; if (Math.abs(u) >= 1) return 0; const x = e.p ? e.w * Math.pow(1 - Math.pow(Math.abs(u), e.p), 1 / e.p) : e.w * Math.sqrt(1 - u * u); return u > 0 && e.taper ? x * (1 - e.taper * u) : x; };
/** 外框右半邊的點（x 為身體半寬的倍數） */
function shapePts(sh: PetShape): Array<[number, number]> {
  const top = Math.min(sh.head.cy - sh.head.ry, sh.body.cy - sh.body.ry);
  const smax = (a: number, b: number) => (a + b + Math.sqrt((a - b) ** 2 + 0.012)) / 2;
  const out: Array<[number, number]> = [[0, top]];
  const bot = Math.min(0, Math.max(sh.body.cy + sh.body.ry, sh.hip ? sh.hip.cy + sh.hip.ry : -99));
  const ck = sh.cheek;
  for (let y = top + 3; y < bot; y += ck && Math.abs(y - ck.y) < (ck.h ?? 9) + 1 ? 1.2 : 4) {
    let x = smax(ellX(sh.head, y), ellX(sh.body, y));
    if (sh.hip) x = smax(x, ellX(sh.hip, y));
    if (sh.neck && y >= sh.neck.y0 && y <= sh.neck.y1) x = smax(x, sh.neck.w);
    // 兩頰蓬毛：兩撮往下的尖毛（鋸齒，往下尖、往上收）
    if (ck && Math.abs(y - ck.y) < (ck.h ?? 9)) { const hh = ck.h ?? 9, u = (y - ck.y + hh) / (2 * hh), ph = (u * (ck.n ?? 3)) % 1; x += ck.a * Math.pow(Math.sin(u * Math.PI), 0.7) * (0.25 + 0.95 * Math.pow(ph, 1.2) * Math.pow(1 - ph, 0.35)) * (0.6 + 0.4 * u); }
    out.push([Math.max(0.05, x), y]);
  }
  if (bot === 0) out.push([Math.max(0.3, ellX(sh.body, 0), sh.hip ? ellX(sh.hip, 0) : 0), 0]);
  return out;
}
/** 「身體」選項只微調胖瘦：標準、修長、圓胖 */
const BODY_FIT: Record<string, [number, number]> = { round: [1, 1], drop: [0.9, 1.08], square: [1.12, 0.94] };

/** 平滑外框：回傳 SVG 路徑與取樣點（給輪廓量測用） */
function shapeOutline(shape: PetShape, hw: number, sy: number, feather?: [number, number]): { d: string; poly: Array<[number, number]> } {
  let R = shapePts(shape).map(([x, y]) => [x * hw, y * sy] as [number, number]);
  if (feather) {
    // 長毛直接長在外框上：身側那段加密取樣，往下每 11 單位一束，越往下越往外翹、到束尾收回，形成往下垂的柔軟毛尖
    const [y0, y1] = feather, P = 9.5, out: Array<[number, number]> = [R[0]];
    for (let i = 1; i < R.length; i++) {
      const [ax, ay] = R[i - 1], [bx, by] = R[i], steps = by > y0 && ay < y1 ? Math.ceil((by - ay) / 1.4) : 1;
      for (let k = 1; k <= steps; k++) { const t = k / steps; out.push([ax + (bx - ax) * t, ay + (by - ay) * t]); }
    }
    R = out.map(([x, y]) => { if (y <= y0 || y >= y1) return [x, y]; const u = (y - y0) / (y1 - y0), ph = ((y - y0) % P) / P; const env = Math.min(1, u * 3) * Math.min(1, (1 - u) * 5); return [x + 7.5 * env * Math.pow(ph, 1.2) * Math.pow(1 - ph, 0.3), y] as [number, number]; });
  }
  const ring: Array<[number, number]> = [...R, [0, R[R.length - 1][1] < 0 && R[R.length - 1][0] < hw * 0.3 ? R[R.length - 1][1] + 2 : 0], ...R.slice(1).reverse().map(([x, y]) => [-x, y] as [number, number])];
  const n = ring.length, at = (i: number) => ring[(i + n) % n];
  let d = `M${r(ring[0][0])},${r(ring[0][1])}`;
  const poly: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const c1: [number, number] = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: [number, number] = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${r(c1[0])},${r(c1[1])} ${r(c2[0])},${r(c2[1])} ${r(p2[0])},${r(p2[1])}`;
    for (let k = 0; k < 8; k++) { const t = k / 8, u = 1 - t; poly.push([u * u * u * p1[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p2[0], u * u * u * p1[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p2[1]]); }
  }
  return { d: d + 'Z', poly };
}
const seed = (n: number) => { let s = n; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

/** 寵物本體；em='anim' 時輸出所有表情（舞台切換用），其餘輸出單一表情 */
/** 台灣藍鵲習性：顏色依鳥種固定（藍鵲藍、喜鵲黑、綠鵲綠…），不套用所選顏色 */
export const MAGPIE_PALETTE: Record<PetParts['pattern'], number> = { belly: 8, feather: 8, spots: 9, stripes: 1, vmark: 7, scales: 0, solid: 9, none: 4 };
/** 台灣獼猴習性：毛色依猴種固定（金絲猴、紅毛猩猩另用專屬色） */
export const DEER_PALETTE: Record<PetParts['pattern'], number> = { spots: 9, belly: 9, stripes: 9, vmark: 4, scales: 9, solid: 9, feather: 9, none: 9 };
export const MACAQUE_PALETTE: Record<PetParts['pattern'], number> = { belly: 9, spots: 4, stripes: 4, vmark: 5, scales: 9, solid: 7, feather: 5, none: 1 };
/** 寵物配色 [主色, 深色, 淺色, 鼻／肉墊]；鹿、鵲、獼猴依種類固定 */
export function petPalette(p: PetParts, C: PetArtColors): readonly string[] {
  const dk = petDarken, H = p.habit, DEER = H === 'deer', MAC = H === 'macaque';
  const dr = DEER ? p.pattern : '', SIKA = dr === 'spots' || dr === 'feather' || dr === 'none', MUNT = dr === 'stripes', REIN = dr === 'vmark', MOOSE = dr === 'scales', SAMB = dr === 'solid';
  const mq = MAC ? p.pattern : '', LEM = mq === 'stripes', GSM = mq === 'vmark', ORG = mq === 'scales';
  return SIKA ? [C.art.props12, C.art.props11, C.art.props7, C.art.pet25] : MUNT ? [C.art.props16, C.art.props17, C.art.props13, C.art.pet25]
    : REIN ? [C.art.fx7, dk(C.art.fx7, 0.22), C.art.pet6, C.art.pet25] : MOOSE ? [C.art.pet7, C.art.pet4, C.art.pet26, C.art.pet25]
    : SAMB ? [C.art.props9, dk(C.art.props9, 0.2), C.art.pet26, C.art.pet25]
    : DEER ? C.palettes[DEER_PALETTE[p.pattern]]
    : H === 'magpie' ? C.palettes[MAGPIE_PALETTE[p.pattern]]
    : GSM ? [C.art.pet16, C.art.props12, C.art.pet3, C.art.pet25] : ORG ? [C.art.props16, C.art.props17, C.art.props13, C.art.pet25]
    : LEM ? [C.palettes[4][1], dk(C.palettes[4][1], 0.2), C.palettes[4][0], C.palettes[4][3]]
    : MAC ? C.palettes[MACAQUE_PALETTE[p.pattern]] : C.palettes[p.color] ?? C.palettes[0];;
}
/** 配件顏色：[主色, 深色]；accColor 0（原色）時依配件決定（順序同 PET_ACC_COLOR_NAMES） */
export function petAccColors(p: Pick<PetParts, 'acc' | 'accColor'>, C: PetArtColors): [string, string] {
  const A = C.art, list: [string, string][] = [[A.pet20, A.pet21], [A.pet20, A.pet21], [A.pet23, A.pet24], [A.pet15, A.pet9], [A.pet12, A.pet13], [A.pet18, A.pet17], [C.palettes[6][0], C.palettes[6][1]], [A.white, C.palettes[4][1]]];
  const i = p.accColor ?? 0;
  if (i > 0 && i < list.length) return list[i];
  const b2 = petAccBaseColor(p.acc, A, list);
  if (b2) return b2;
  if (p.acc === 'glasses') return [A.pet4, petDarken(A.pet4, 0.3)];
  if (p.acc === 'headphones') return [A.props1, petDarken(A.props1, 0.35)];
  if (p.acc === 'hairbow') return list[3];
  if (p.acc === 'bandana') return list[4];
  if (p.acc === 'sunglasses') return [A.ink, A.ink];
  if (p.acc === 'necktie') return list[4];
  return p.acc === 'hat' || p.acc === 'bell' || p.acc === 'crown' || p.acc === 'halo' ? list[2] : list[1];
}

export function petSvg(p: PetParts, s: PetLookState, id: string, em: PetEyeMode, C: PetArtColors, opt: PetTurnOpt = {}): { svg: string; meta: PetMeta } {
  const T = opt.turn ?? 0, HO = !!opt.headOnly;
  const dk = petDarken;
  const INK = C.art.ink;
  const H = p.habit;
  const PANG = H === 'pangolin', MAC = H === 'macaque', DEER = H === 'deer', DOG = H === 'dog', BIRD = H === 'bird' || H === 'magpie' || H === 'raptor';
  /** 狗的花紋對應名犬特徵：白肚＝柴犬、斑點＝大麥町、條紋＝台灣犬（修長獵犬身形、全身虎斑、黑吻、鐮刀尾）、胸前白 V＝哈士奇、鱗片＝貴賓（泰迪熊剪）、沒有＝米克斯（圓胖身形、淡色條紋） */
  const breed = DOG ? p.pattern : '', HUSKY = breed === 'vmark', POODLE = breed === 'scales', LAB = breed === 'solid', GOLD = breed === 'feather', MIX = breed === 'stripes';
  /* ↑ 變數名 MIX 沿用舊稱，現在是台灣犬（條紋）的坐姿造型，與側面一致 */
  /** 獼猴的花紋對應猴種：白肚＝台灣獼猴、斑點＝日本獼猴、條紋＝環尾狐猴、胸前白 V＝金絲猴、鱗片＝紅毛猩猩、純色＝黑猩猩、長飾毛＝松鼠猴、沒有＝白掌長臂猿 */
  const mq = MAC ? p.pattern : '', TWM = mq === 'belly', JPM = mq === 'spots', LEM = mq === 'stripes', GSM = mq === 'vmark', ORG = mq === 'scales', CHP = mq === 'solid', SQM = mq === 'feather', GIB = mq === 'none';
  /** 梅花鹿的花紋對應鹿種：斑點＝台灣梅花鹿、白肚＝白尾鹿、條紋＝山羌、胸前白 V＝馴鹿、鱗片＝駝鹿、純色＝水鹿；長飾毛與沒有不提供（舊資料畫成台灣梅花鹿） */
  const dr = DEER ? p.pattern : '', SIKA = dr === 'spots' || dr === 'feather' || dr === 'none', WTD = dr === 'belly', MUNT = dr === 'stripes', REIN = dr === 'vmark', MOOSE = dr === 'scales', SAMB = dr === 'solid';
  const pal = petPalette(p, C);
  const c = ['', pal[0], pal[1], pal[2], pal[3]];
  /** 獼猴臉色與手色：日本獼猴紅臉、金絲猴藍臉、紅毛猩猩／長臂猿深色臉、狐猴與松鼠猴白臉 */
  const mFace = JPM ? C.art.pet15 : GSM ? C.art.pet12 : ORG ? dk(C.art.pet26, 0.35) : CHP ? C.art.hand1 : LEM || SQM ? C.art.white : GIB ? dk(c[1], 0.62) : C.art.pet25;
  const mHand = GIB ? C.art.white : LEM ? dk(c[1], 0.35) : SQM ? c[2] : GSM ? dk(c[2], 0.45) : mFace;
  /** 貓的花紋對應品種：白肚＝賓士貓、斑點＝三花、條紋＝虎斑、胸前白 V＝暹羅、鱗片＝玳瑁、純色短毛＝純色貓、長飾毛＝布偶貓（長毛重點色＋白手套）、沒有＝米克斯（白襪花貓） */
  const cb = H === 'cat' ? p.pattern : '', TUX = cb === 'belly', CALI = cb === 'spots', TABBY = cb === 'stripes', SIAM = cb === 'vmark', TORT = cb === 'scales', CSOLID = cb === 'solid', CLONG = cb === 'feather', CMIX = cb === 'none';
  /** 貓的深色（暹羅重點色、三花／玳瑁的深色塊、虎斑紋） */
  const catD = dk(c[1], 0.5), catWhite = TUX || CALI || CMIX || CLONG, catPoint = SIAM || CLONG;
  const catEar = (sd: number) => catPoint ? catD : CALI ? (sd < 0 ? c[1] : catD) : '';
  const catTail = catPoint ? catD : CALI ? c[1] : '';
  /** 兔的花紋對應品種：白肚＝荷蘭兔、斑點＝英國斑點兔、條紋＝野兔色、胸前白 V＝喜馬拉雅兔、鱗片＝雷克斯兔、純色短毛＝純色兔、長飾毛＝獅子兔、沒有＝米克斯 */
  const rb = H === 'rabbit' ? p.pattern : '', DUTCH = rb === 'belly', ENGS = rb === 'spots', AGOU = rb === 'stripes', HIMA = rb === 'vmark', REX = rb === 'scales', LION = rb === 'feather', RMIX = rb === 'none';
  /** 兔的深色（喜馬拉雅重點色、米克斯色塊）；白底品種的手腳是白的 */
  /** 倉鼠的花紋對應品種：白肚＝黃金鼠、斑點＝三線鼠、條紋＝公婆鼠、胸前白 V＝布丁鼠、鱗片＝熊貓鼠、純色短毛＝純色鼠、長飾毛＝長毛鼠、沒有＝米克斯 */
  const hm = H === 'hamster' ? p.pattern : '', GOLDH = hm === 'belly', DJUN = hm === 'spots', CAMP = hm === 'stripes', PUDD = hm === 'vmark', PANDA = hm === 'scales', LONGH = hm === 'feather', HMIX = hm === 'none';
  /** 鳥的花紋對應品種：白肚＝文鳥、斑點＝玄鳳鸚鵡、條紋＝虎皮鸚鵡、胸前白 V＝愛情鳥、鱗片＝和尚鸚鵡、純色短毛＝金絲雀、長飾毛＝鳳頭鸚鵡、沒有＝米克斯 */
  const bd = H === 'bird' ? p.pattern : '', JAVA = bd === 'belly', TIEL = bd === 'spots', BUDG = bd === 'stripes', LOVE = bd === 'vmark', QUAK = bd === 'scales', CANA = bd === 'solid', COCK = bd === 'feather', BMIX = bd === 'none';
  /** 猛禽的花紋對應品種：白肚＝大冠鷲、斑點＝領角鴞、條紋＝鳳頭蒼鷹、胸前白 V＝白頭海鵰、鱗片＝倉鴞、純色短毛＝遊隼、長飾毛＝雪鴞、沒有＝褐林鴞；鷹類直挺長身，鴞類大圓頭 */
  const rp = H === 'raptor' ? p.pattern : '', CSE = rp === 'belly', SCOPS = rp === 'spots', CGH = rp === 'stripes', BALD = rp === 'vmark', BARN = rp === 'scales', FALC = rp === 'solid', SNOWY = rp === 'feather', BROWN = rp === 'none';
  const OWL = SCOPS || BARN || SNOWY || BROWN, EAGLE = !!rp && !OWL, rpD = dk(c[1], 0.45);
  /** 熊的花紋對應種類：白肚＝馬來熊、斑點＝貓熊、條紋＝小熊貓、胸前白 V＝台灣黑熊、鱗片＝眼鏡熊、純色短毛＝棕熊、長飾毛＝北極熊、沒有＝泰迪熊 */
  const br = H === 'twbear' ? p.pattern : '', SUN = br === 'belly', BPANDA = br === 'spots', RPAN = br === 'stripes', TWB = br === 'vmark', SPEC = br === 'scales', GRIZ = br === 'solid', POLAR = br === 'feather', TEDDY = br === 'none';
  const bD = BPANDA ? dk(C.art.white, 0.82) : dk(c[1], 0.5), bWhite = BPANDA || POLAR, bLimb = BPANDA || RPAN ? bD : bWhite ? C.art.white : c[1];
  /** 貓科的花紋對應種類：白肚＝獵豹、斑點＝石虎、條紋＝老虎、胸前白 V＝山貓、鱗片＝花豹、純色短毛＝美洲獅、長飾毛＝獅子、沒有＝雲豹 */
  const wc = H === 'leopardcat' ? p.pattern : '', CHEE = wc === 'belly', LEO = wc === 'spots', TIGER = wc === 'stripes', LYNX = wc === 'vmark', PANTH = wc === 'scales', PUMA = wc === 'solid', LIONW = wc === 'feather', CLOUD = wc === 'none', BIGC = !!wc && !LEO && !LYNX;
  const wD = dk(c[1], 0.62);
  /** 穿山甲的花紋對應種類（全世界 8 種）：白肚＝馬來穿山甲、斑點＝印度穿山甲、條紋＝菲律賓穿山甲、胸前白 V＝白腹穿山甲（三尖鱗）、鱗片＝中華穿山甲（台灣，有外耳與鱗間毛）、純色短毛＝黑腹穿山甲（長尾）、長飾毛＝巨地穿山甲（大鱗大體型）、沒有＝南非地穿山甲（圓鱗短尾） */
  const pg = PANG ? p.pattern : '', PSUN = pg === 'belly', PIND = pg === 'spots', PPHI = pg === 'stripes', PWHT = pg === 'vmark', PCHN = pg === 'scales', PBLK = pg === 'solid', PGNT = pg === 'feather', PTEM = pg === 'none';
  const pgS = PGNT ? 1.45 : PIND ? 1.28 : PTEM ? 1.12 : 1, pgC = PBLK ? dk(c[1], 0.3) : PPHI ? dk(c[1], 0.25) : PIND ? dk(c[3], 0.06) : PWHT ? dk(c[1], 0.15) : PGNT ? dk(c[1], 0.1) : c[1];
  const pgFace = PSUN || PWHT ? C.art.white : PBLK ? c[2] : c[3], pgHair = PCHN || PSUN;
  const pgShape = PWHT ? 'M-11,-12Q-12,1 -6.5,3L-3.5,0.5L0,5L3.5,0.5L6.5,3Q12,1 11,-12Z' : PTEM ? 'M-11,-12Q-13,4 0,6Q13,4 11,-12Z' : 'M-11,-12Q-12,2 0,5Q12,2 11,-12Z';
  /** 台灣藍鵲習性的花紋對應鵲鳥：白肚＝台灣藍鵲、斑點＝星鴉、條紋＝松鴉、胸前白 V＝喜鵲、鱗片＝綠鵲、純色短毛＝樹鵲、長飾毛＝紅嘴藍鵲、沒有＝灰喜鵲 */
  const mg = H === 'magpie' ? p.pattern : '', TWBM = mg === 'belly', NUTC = mg === 'spots', JAY = mg === 'stripes', PICA = mg === 'vmark', GRNM = mg === 'scales', TREE = mg === 'solid', RBBM = mg === 'feather', AZUR = mg === 'none';
  const mgD = NUTC ? dk(c[2], 0.45) : INK, mgRed = TWBM || RBBM || GRNM, mgBeak = mgRed ? C.art.pet20 : dk(C.art.white, 0.5), mgLeg = mgRed ? C.art.pet20 : dk(C.art.white, 0.6);
  const mgTail = TWBM || RBBM ? 1 : TREE ? 0.95 : PICA ? 0.85 : AZUR ? 0.8 : GRNM ? 0.75 : NUTC ? 0.64 : 0.6, mgTailC = PICA || JAY ? INK : NUTC ? dk(c[1], 0.45) : AZUR ? C.palettes[8][0] : TREE ? C.palettes[4][1] : c[1], mgTip = !(PICA || JAY || TREE);
  const hamD = dk(c[1], 0.55), hamWhite = PANDA || HMIX;
  const rabD = dk(c[1], 0.5), rabWhite = ENGS || HIMA || RMIX || DUTCH, rabTail = HIMA ? rabD : rabWhite || AGOU ? C.art.white : c[3];
  /** 米克斯（黃土狗）的黑嘴 */
  /** 大麥町：白底＋深色斑點（深色依所選顏色：灰黑或肝紅），耳朵深色 */
  const DAL = breed === 'spots', dalC = dk(c[2], 0.55), dogBase = DAL ? C.art.white : c[1];
  const mixDark = dk(c[1], 0.55), dogEarC = HUSKY ? dk(c[1], 0.5) : DAL ? dalC : '';
  const OL = dk(c[2], 0.35), st = s.stage, k = PET_STAGE_K[st], es = [1.35, 1.12, 1][st], f = 0.9 + 0.2 * s.full / 100, F = petFaceOf(s);
  /** 表情的各部位（一次只有一個主要表情） */
  const HAPPY = F === 'happy', CALM = F === 'happy' || F === 'ok' || F === 'sleepy', LID = F === 'sleepy' || F === 'sick', OMOUTH = F === 'hungry';
  const shape0 = PGNT ? { ...PET_SHAPES.pangolin, w: 1.12 } : LYNX ? { ...PET_SHAPES.leopardcat, cheek: { y: -58, a: 0.22, h: 13, n: 3 } } : rp ? (() => { const b = OWL ? OWL_SHAPE : EAGLE_SHAPE, k = RAPTOR_HEAD[rp]; return k ? { ...b, head: { ...b.head, w: k.w, ry: k.ry, p: k.p } } : b; })() : LION ? LIONHEAD_SHAPE : CLONG ? RAGDOLL_SHAPE : H === 'cat' ? HOUSECAT_SHAPE : MIX ? HOUND_SHAPE : LAB ? LAB_SHAPE : GOLD ? GOLD_SHAPE : PET_SHAPES[H] ?? CAT_SHAPE, [sx, sy] = BODY_FIT[p.body] ?? BODY_FIT.round;
  /* issue 198 幼體、成長期頭比較大 */
  const GH = PET_STAGE_HEAD[s.stage] ?? 1, shape: typeof shape0 = GH === 1 ? shape0 : { ...shape0, head: { ...shape0.head, w: shape0.head.w * GH, ry: shape0.head.ry * GH } };
  const hw = 50 * f * sx * shape.w, top = shapePts(shape)[0][1] * sy, fy = shape.fy * sy, eb = shape.eb * sy, ny = shape.ny * sy;
  const { d: bodyD, poly } = shapeOutline(shape, hw, sy, GOLD || CLONG ? [shape.ny * sy + 4, -4] : LONGH ? [-40 * sy, -3] : SNOWY || POLAR ? [-50 * sy, -4] : undefined);
  const sh = `<path d="${bodyD}"/>`;
  /** 貴賓（泰迪熊剪）：沿輪廓畫細捲毛線 */
  const curlPts: number[][] = [];
  if (POODLE) for (let i = 0, acc = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; acc += Math.hypot(b[0] - a[0], b[1] - a[1]); if (acc >= 11) { acc = 0; if (b[1] < -8) curlPts.push(b); } }
  /** 身體在某個高度的半寬 */
  const halfAt = (y: number) => { let w = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; if (a[0] < 0 || b[0] < 0) continue; if ((a[1] - y) * (b[1] - y) <= 0 && a[1] !== b[1]) w = Math.max(w, a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1])); } return w || hw * 0.5; };
  const hhw = hw * shape.head.w;
  /** 泰迪熊剪的圓頭（畫在身體前面） */
  const PRX = hhw + 3, PRY = shape.head.ry * sy + 9;
  // 米克斯虎斑（火焰紋）：兩端尖的深色長紋從身體兩側往上、往中間竄，密集且不規則；額側與前腳也有（固定亂數，畫面不跳動）
  const exx0 = Math.min(18, hhw * 0.5);
  const brB = dk(c[1], 0.45), brR = (n: number) => { const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return v - Math.floor(v); };
  const brS = (x: number, y: number, len: number, ang: number, w0: number, o0: number) => { const w = w0 * 1.6, o = Math.min(0.95, o0 + 0.2); const dx = Math.sin(ang) * len, dy = Math.cos(ang) * len, px = Math.cos(ang) * w, py = -Math.sin(ang) * w, bend = (brR(x * 3 + y) - 0.5) * len * 0.5; return `<path d="M${r(x)},${r(y)}Q${r(x + dx / 2 + px + bend)},${r(y + dy / 2 + py)} ${r(x + dx)},${r(y + dy)}Q${r(x + dx / 2 - px + bend)},${r(y + dy / 2 - py)} ${r(x)},${r(y)}Z" fill="${brB}" opacity="${r(o)}"/>`; };
  const droop = [30, 10, 0][petFaceGrade(F)], ex = Math.min(28, hhw * 0.7), stk = `stroke="${OL}" stroke-width="2" stroke-linejoin="round"`;
  let back = '', ears = '', antl = '';
  if (p.extra === 'wings' && !BIRD) back = [-1, 1].map((sd) => `<g transform="translate(${r(sd * halfAt(-56) * 0.7)},-56)"><g id="${id}w${sd < 0 ? 'l' : 'r'}"><path d="M0,0C${sd * 20},-24 ${sd * 40},-12 ${sd * 36},6C${sd * 28},2 ${sd * 22},10 ${sd * 13},6C${sd * 8},11 ${sd * 2},8 0,0Z" fill="${C.art.white}" stroke="${C.art.pet1}" stroke-width="2"/><path d="M${sd * 10},-4Q${sd * 20},-8 ${sd * 28},0" fill="none" stroke="${C.art.pet2}" stroke-width="1.5"/></g></g>`).join('');
  /* 小角：兩耳之間的額頭上（畫在耳朵之後、頭之前，不被耳朵擋住） */
  const hornsF = p.extra !== 'horns' ? '' : [-1, 1].map((sd) => `<path transform="translate(${sd * 9},${r(top + 5)}) rotate(${sd * 14})" d="M-4.5,6Q-2,-6 0,-13Q2,-6 4.5,6Z" fill="${C.art.pet3}" ${stk}/>`).join('');
  if (p.extra === 'antlers' && !DEER) antl = [-1, 1].map((sd) => `<path d="M${sd * 10},${eb + 2}L${sd * 22},${eb - 26}M${sd * 17},${eb - 14}L${sd * 34},${eb - 22}M${sd * 22},${eb - 26}L${sd * 16},${eb - 40}M${sd * 22},${eb - 26}L${sd * 32},${eb - 40}" fill="none" stroke="${C.art.pet4}" stroke-width="4.5" stroke-linecap="round"/>`).join('');
  if (DEER && p.extra === 'antlers') {
    /** 鹿角依鹿種：梅花鹿四叉、白尾鹿往前彎、山羌短角長在毛柄上、馴鹿大而往後掃（眉叉成鏟）、駝鹿寬大掌狀、水鹿粗壯三叉 */
    const aw = (d: string, w: number, col = C.art.pet4) => `<path d="${d}" fill="none" stroke="${OL}" stroke-width="${w + 3}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
    const b = eb + 2, pale = dk(C.art.pet26, 0.12);
    antl = [-1, 1].map((sd) => { const X = (v: number) => sd * v;
      if (WTD) return aw(`M${X(10)},${b}C${X(30)},${b - 8} ${X(40)},${b - 26} ${X(26)},${b - 40}M${X(24)},${b - 9}L${X(22)},${b - 26}M${X(33)},${b - 19}L${X(30)},${b - 36}`, 4.5);
      if (MUNT) return `<path d="M${X(5)},${b + 2}L${X(9)},${b - 12}L${X(15)},${b - 12}L${X(14)},${b + 2}Z" fill="${c[1]}" ${stk}/>` + aw(`M${X(12)},${b - 12}Q${X(17)},${b - 24} ${X(8)},${b - 28}M${X(13)},${b - 15}L${X(18)},${b - 18}`, 3.6);
      if (REIN) return `<g transform="translate(${X(10)},${b}) scale(.7) translate(${X(-10)},${-b})">` + aw(`M${X(10)},${b}C${X(34)},${b - 14} ${X(50)},${b - 40} ${X(36)},${b - 66}M${X(30)},${b - 16}L${X(46)},${b - 20}M${X(42)},${b - 38}L${X(55)},${b - 40}M${X(42)},${b - 54}L${X(30)},${b - 66}M${X(37)},${b - 66}L${X(44)},${b - 76}`, 4, pale) + `<path d="M${X(12)},${b - 3}Q${X(6)},${b - 16} ${X(-1)},${b - 18}L${X(1)},${b - 12}L${X(-4)},${b - 10}Q${X(4)},${b - 6} ${X(8)},${b + 1}Z" fill="${pale}" ${stk}/></g>`;
      if (MOOSE) return aw(`M${X(9)},${b}L${X(20)},${b - 6}`, 5, pale) + `<path d="M${X(17)},${b - 2}C${X(30)},${b + 3} ${X(50)},${b - 2} ${X(58)},${b - 12}L${X(62)},${b - 24}L${X(55)},${b - 19}L${X(56)},${b - 32}L${X(49)},${b - 23}L${X(47)},${b - 36}L${X(41)},${b - 24}L${X(37)},${b - 33}L${X(33)},${b - 20}L${X(28)},${b - 26}L${X(26)},${b - 15}C${X(22)},${b - 14} ${X(18)},${b - 10} ${X(17)},${b - 2}Z" fill="${pale}" ${stk}/><path d="M${X(24)},${b - 6}Q${X(40)},${b - 8} ${X(52)},${b - 16}" fill="none" stroke="${dk(pale, 0.2)}" stroke-width="1.4" stroke-linecap="round"/>`;
      if (SAMB) return aw(`M${X(10)},${b}L${X(19)},${b - 34}M${X(12)},${b - 6}L${X(26)},${b - 13}M${X(19)},${b - 34}L${X(13)},${b - 46}M${X(19)},${b - 34}L${X(29)},${b - 44}`, 5.5);
      return aw(`M${X(10)},${b}L${X(22)},${b - 28}M${X(17)},${b - 14}L${X(33)},${b - 21}M${X(22)},${b - 28}L${X(16)},${b - 42}M${X(22)},${b - 28}L${X(32)},${b - 41}`, 4.2);
    }).join('');
  }
  if (p.extra === 'antenna') back = `<path d="M0,${top + 4}q-6,-16 6,-26" fill="none" stroke="${OL}" stroke-width="2.5" stroke-linecap="round"/><circle cx="6" cy="${top - 22}" r="5.5" fill="${C.art.pet5}" ${stk}/><circle cx="4.5" cy="${top - 24}" r="1.8" fill="${C.art.white}"/>`;
  if (LION || LIONW) {
    // 獅子兔、獅子：頭頂到兩側一圈蓬鬆鬃毛（畫在身體後面，只露出外緣的毛束）
    const hcy = shape.head.cy * sy + (LIONW ? 4 : 0), mx = hhw + (LIONW ? 15 : 9), my0 = shape.head.ry * sy + (LIONW ? 17 : 10), n = LIONW ? 17 : 13; let d = '';
    for (let i = 0; i <= n; i++) { const a = LIONW ? Math.PI * (0.62 + 1.76 * i / n) : Math.PI * (0.92 + 1.16 * i / n), rr = i % 2 ? 1 : 0.86, x = Math.cos(a) * mx * rr, y = hcy + Math.sin(a) * my0 * rr; if (!i) d = `M${r(x)},${r(y)}`; else { const am = LIONW ? Math.PI * (0.62 + 1.76 * (i - 0.5) / n) : Math.PI * (0.92 + 1.16 * (i - 0.5) / n); d += `Q${r(Math.cos(am) * mx * 1.08)},${r(hcy + Math.sin(am) * my0 * 1.08)} ${r(x)},${r(y)}`; } }
    back += `<path d="${d}L0,${r(hcy + 6)}Z" fill="${LIONW ? dk(c[1], 0.32) : dk(c[1], 0.06)}" ${stk}/>` + [0.25, 0.5, 0.75].map((f) => { const a = Math.PI * (0.92 + 1.16 * f); return `<path d="M${r(Math.cos(a) * mx * 0.9)},${r(hcy + Math.sin(a) * my0 * 0.9)}q${r(Math.cos(a) * 4)},${r(Math.sin(a) * 4)} ${r(Math.cos(a) * 8)},${r(Math.sin(a) * 6)}" fill="none" stroke="${c[2]}" stroke-width="1.3" stroke-linecap="round" opacity=".6"/>`; }).join('');
  }
  if (JPM) back += [-1, 1].map((sd) => [[2, 0, 9], [5, 11, 9], [1, 21, 8]].map(([dx, dy, rr]) => `<circle cx="${r(sd * (hhw + dx - 4))}" cy="${r(fy + dy)}" r="${rr}" fill="${c[1]}" ${stk}/>`).join('')).join('');
  if (GSM) back += [-1, 1].map((sd) => `<path d="M${r(sd * (hhw - 6))},${r(fy - 14)}l${sd * 14},2l${-sd * 6},7l${sd * 13},5l${-sd * 7},6l${sd * 11},7l${-sd * 9},4l${sd * 6},8l${-sd * 14},-2Z" fill="${c[1]}" ${stk}/>`).join('');
  if (ORG) back += [-1, 1].map((sd) => `<ellipse cx="${r(sd * (hhw + 4))}" cy="${r(fy + 8)}" rx="15" ry="21" fill="${dk(C.art.pet26, 0.2)}" ${stk}/><ellipse cx="${r(sd * (hhw + 6))}" cy="${r(fy + 6)}" rx="7" ry="12" fill="${C.art.white}" opacity=".12"/>`).join('');
  if (SCOPS) back += [-1, 1].map((sd) => `<path transform="translate(${r(sd * hhw * 0.62)},${r(top + 6)}) rotate(${sd * 18})" d="M-7,6Q-6,-8 ${sd * 2},-18Q6,-6 7,6Z" fill="${c[1]}" ${stk}/>`).join(''); // 領角鴞的耳羽
  if (CSE || CGH) back += `<path d="M${r(-hhw * 0.55)},${r(top + 8)}Q${r(-hhw * 0.4)},${r(top - 12)} 0,${r(top - 14)}Q${r(hhw * 0.4)},${r(top - 12)} ${r(hhw * 0.55)},${r(top + 8)}Z" fill="${CSE ? rpD : dk(c[1], 0.2)}" ${stk}/>` + (CSE ? `<path d="M${r(-hhw * 0.4)},${r(top - 4)}Q0,${r(top - 10)} ${r(hhw * 0.4)},${r(top - 4)}" fill="none" stroke="${C.art.white}" stroke-width="2.2" stroke-linecap="round" opacity=".85"/>` : ''); // 大冠鷲、鳳頭蒼鷹的冠羽
  if (TIEL || COCK) {
    // 冠羽：玄鳳是幾根細長往後彎的羽毛，鳳頭鸚鵡是一大片扇形冠
    const cx0 = 0, cy0 = top + 8, F = COCK ? [[-30, 30], [-14, 36], [2, 38], [18, 34]] : [[-14, 28], [-2, 32], [10, 27]];
    back += F.map(([a, l]) => `<g transform="translate(${cx0},${r(cy0)}) rotate(${a})"><path d="M-${COCK ? 4.5 : 2.6},0Q-${COCK ? 6 : 3.5},-${r(l * 0.55)} ${COCK ? 4 : 3},-${l}Q${COCK ? 5 : 3},-${r(l * 0.5)} ${COCK ? 4.5 : 2.6},0Z" fill="${COCK ? C.art.pet3 : C.art.pet10}" ${stk}/></g>`).join('');
  }
  let dogEars = '';
  /* 左右耳各包一組 `${id}el`／`${id}er`（data-bx/by 是耳根），舞台讓耳朵往後貼（不安、受驚） */
  for (const sd of [-1, 1]) {
    if (sd > 0) ears += '</g>';
    ears += `<g id="${id}e${sd < 0 ? 'l' : 'r'}" data-bx="${r(sd * ex)}" data-by="${r(eb)}">`;
    // 狗：耳朵依選項變成狗耳（立耳＝台灣犬／柴犬、垂耳、折耳）；貴賓（泰迪熊剪）一律是圓垂耳
    if (LAB) { dogEars += `<g transform="translate(${r(sd * (hhw - 5))},${r(eb + 6)})"><path d="M${-sd * 4},-3C${sd * 8},-6 ${sd * 15},-2 ${sd * 15},8C${sd * 15},18 ${sd * 9},26 ${sd * 3},27C${-sd * 2},20 ${-sd * 5},8 ${-sd * 4},-3Z" fill="${dk(c[1], 0.12)}" ${stk}/></g>`; continue; }
    if (GOLD) { dogEars += `<g transform="translate(${r(sd * (hhw - 5))},${r(eb + 6)})"><path d="M${-sd * 4},-3C${sd * 9},-7 ${sd * 17},-1 ${sd * 17},10C${sd * 18},16 ${sd * 15},19 ${sd * 16},23C${sd * 13},25 ${sd * 12},30 ${sd * 8},29C${sd * 6},33 ${sd * 2},32 ${sd * 1},28C${-sd * 3},20 ${-sd * 6},8 ${-sd * 4},-3Z" fill="${dk(c[1], 0.08)}" ${stk}/><path d="M${sd * 5},4q${sd * 4},8 ${sd * 3},18M${sd * 9},6q${sd * 4},7 ${sd * 3},14" fill="none" stroke="${c[2]}" stroke-width="1.3" stroke-linecap="round" opacity=".6"/></g>`; continue; }
    if (POODLE) { const ecx = r(sd * (hhw + 4)), ecy = r(fy + 6); dogEars += `<ellipse cx="${ecx}" cy="${ecy}" rx="12" ry="16" transform="rotate(${sd * -8} ${ecx} ${ecy})" fill="${dk(c[1], 0.08)}" ${stk}/>` + [-6, 3, 11].map((y) => `<path d="M${r(sd * (hhw + 1))},${r(fy + y)}q${sd * 4},-3 ${sd * 7},0" fill="none" stroke="${c[2]}" stroke-width="1.3" stroke-linecap="round" opacity=".6"/>`).join(''); continue; }
    if (DOG && p.ears === 'cat') { ears += `<g transform="translate(${r(sd * ex)},${eb + 2}) rotate(${sd * (droop + 10)}) scale(${r(sd * (MIX ? 0.78 : 1))},${MIX ? 0.78 : 1})"><path d="M-15,8C-14,-6 -8,-20 -1,-25C5,-18 13,-4 14,6Z" fill="${dogEarC || c[1]}" ${stk}/><path d="M-8,4C-7,-5 -4,-12 -1,-16C3,-11 7,-3 7,3Z" fill="${HUSKY ? C.art.white : c[4]}"/></g>`; continue; }
    if (DOG && (p.ears === 'bunny' || p.ears === 'lop')) { dogEars += `<g transform="translate(${r(sd * (hhw - 4))},${eb + 6}) rotate(${sd * (8 + droop * 0.5)})"><path d="M${-sd * 6},-4C${sd * 8},-10 ${sd * 18},0 ${sd * 16},22C${sd * 15},34 ${sd * 6},38 ${sd * 1},30C${-sd * 4},20 ${-sd * 8},6 ${-sd * 6},-4Z" fill="${dogEarC || dk(c[1], 0.12)}" ${stk}/></g>`; continue; }
    if (DOG && p.ears === 'bear') { dogEars += `<g transform="translate(${r(sd * (hhw - 8))},${eb + 4}) rotate(${sd * (droop + 8)})"><path d="M${-sd * 10},4C${-sd * 6},-10 ${sd * 10},-12 ${sd * 15},-2C${sd * 18},6 ${sd * 12},14 ${sd * 6},10C${sd * 2},6 ${-sd * 4},6 ${-sd * 10},4Z" fill="${dogEarC || dk(c[1], 0.12)}" ${stk}/></g>`; continue; }
    if (MAC && p.ears !== 'none') {
      if (ORG || GIB || JPM || GSM) continue; // 耳朵藏在毛裡或被頰墊擋住
      if (LEM) { ears += `<g transform="translate(${r(sd * (hhw - 6))},${r(fy - 16)}) rotate(${sd * 34})"><path d="M-8,5Q-4,-8 0,-17Q4,-8 8,5Z" fill="${c[1]}" ${stk}/><path d="M-4,3Q-2,-4 0,-10Q2,-4 4,3Z" fill="${C.art.white}" opacity=".85"/></g>`; continue; }
      const er = CHP ? 14 : SQM ? 8 : 11, ef = CHP ? mFace : SQM ? C.art.white : c[1];
      ears += `<g transform="translate(${r(sd * (hhw + 1 + (CHP ? 3 : 0)))},${fy - 2})"><circle cx="${sd * 3}" r="${er}" fill="${ef}" ${stk}/><path d="M${sd * 1},-6Q${sd * (er)},-6 ${sd * (er - 1)},2Q${sd * 8},7 ${sd * 2},5" fill="${CHP ? dk(mFace, 0.18) : SQM ? C.palettes[4][0] : mFace}"/></g>`; continue;
    }
    if (DEER && p.ears === 'none') {
      /** 耳朵：水鹿大圓耳、駝鹿／馴鹿小耳 */
      const [erx, ery, rot] = SAMB ? [19, 12, -18] : MOOSE ? [14, 7, -12] : REIN ? [11, 6, -30] : MUNT ? [13, 6.5, -30] : WTD ? [17, 8.5, -26] : [16, 7.5, -28];
      ears += `<g transform="translate(${r(sd * (ex + 6))},${eb + 10}) rotate(${sd * (droop + rot)})"><ellipse cx="${sd * (erx - 2)}" cy="0" rx="${erx}" ry="${ery}" fill="${c[1]}" ${stk}/><ellipse cx="${sd * (erx - 1)}" cy="0" rx="${r(erx * 0.62)}" ry="${r(ery * 0.5)}" fill="${WTD || REIN ? C.art.white : c[4]}"/>${WTD ? `<path d="M${sd * (erx * 2 - 6)},${-ery + 2}Q${sd * (erx * 2)},0 ${sd * (erx * 2 - 6)},${ery - 2}" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>` : ''}</g>`; continue;
    }
    // 垂耳（垂耳兔）：從頭頂兩側垂到臉頰旁，耳尖圓、外緣微翹，畫在頭前面；頭頂有一團「冠毛」
    if (p.ears === 'lop') { const s2 = LION ? 0.86 : 1, ec = HIMA ? rabD : dk(c[1], 0.06), L2 = (fy - eb) + 24; dogEars += `<g transform="translate(${r(sd * hhw * 0.74)},${r(eb + 6)}) rotate(${sd * (-2 + droop * 0.3)}) scale(${r(sd * s2)},${s2})"><path d="M-6,-3C2,-8 12,-6 15,4C19,${r(L2 * 0.45)} 19,${r(L2 * 0.8)} 15,${r(L2)}Q11,${r(L2 + 7)} 5,${r(L2 + 2)}C2,${r(L2 * 0.7)} -1,${r(L2 * 0.35)} -6,-3Z" fill="${ec}" ${stk}/><path d="M13,8C16,${r(L2 * 0.45)} 16,${r(L2 * 0.75)} 13,${r(L2 - 2)}" fill="none" stroke="${c[4]}" stroke-width="2.4" stroke-linecap="round" opacity="${HIMA ? 0.5 : 0.8}"/><path d="M6,6C8,${r(L2 * 0.4)} 9,${r(L2 * 0.65)} 8,${r(L2 * 0.85)}" fill="none" stroke="${HIMA ? dk(rabD, 0.25) : c[2]}" stroke-width="1.2" stroke-linecap="round" opacity=".5"/></g>`; if (sd > 0) dogEars += `<path d="M${r(-hhw * 0.42)},${r(eb + 5)}Q0,${r(eb - 5)} ${r(hhw * 0.42)},${r(eb + 5)}Q0,${r(eb + 1)} ${r(-hhw * 0.42)},${r(eb + 5)}Z" fill="${ec}" stroke="${OL}" stroke-width="1.6" stroke-linejoin="round"/>`; continue; }
    // 兔的立耳：一支直立微往外翻、一支約三分之一處柔軟彎過去往外垂（垂下段是耳背）
    if (p.ears === 'bunny' && rb) {
      const s2 = LION ? 0.78 : REX ? 0.9 : 1, ec = HIMA ? rabD : c[1], lop = sd > 0;
      const base = `<path d="M-7,8C-11,-10 -11,-38 -5,-52Q0,-59 5,-52C12,-38 11,-10 7,8Z" fill="${ec}" ${stk}/><path d="M-3.8,2C-6.4,-12 -6.4,-34 -2,-46Q0.4,-50 2.6,-46C6,-34 5.6,-12 3.4,2Q0,0 -3.8,2Z" fill="${c[4]}" opacity="${HIMA ? 0.55 : 1}"/><path d="M-1,-4Q-2,-24 0,-40" fill="none" stroke="${dk(c[4], 0.15)}" stroke-width="1" stroke-linecap="round" opacity=".5"/><path d="M8,-6Q10,-24 5,-44M9.5,-16Q10,-30 7,-40" fill="none" stroke="${HIMA ? dk(rabD, 0.25) : C.art.white}" stroke-width="1.2" stroke-linecap="round" opacity=".55"/>`;
      // 軟垂耳：一條連續的耳朵，從耳根直立、在三分之一處柔軟地彎過去往外下垂（沿中心線取樣、依寬度往兩側展開）
      const B = [[0, 8], [0, -38], [32, -46], [31, -6]], bz = (t: number, j: number) => (1 - t) ** 3 * B[0][j] + 3 * (1 - t) ** 2 * t * B[1][j] + 3 * (1 - t) * t * t * B[2][j] + t ** 3 * B[3][j];
      const side = (t0: number, t1: number, wf: (t: number) => number) => { const a: number[][] = [], b: number[][] = []; for (let k = 0; k <= 20; k++) { const t = t0 + (t1 - t0) * k / 20, x = bz(t, 0), y = bz(t, 1), dx = bz(Math.min(1, t + 0.01), 0) - bz(Math.max(0, t - 0.01), 0), dy = bz(Math.min(1, t + 0.01), 1) - bz(Math.max(0, t - 0.01), 1), n = Math.hypot(dx, dy) || 1, w = wf(t); a.push([x - dy / n * w, y + dx / n * w]); b.push([x + dy / n * w, y - dx / n * w]); } const tx = bz(t1, 0) - bz(t1 - 0.02, 0), ty = bz(t1, 1) - bz(t1 - 0.02, 1), tn = Math.hypot(tx, ty) || 1; return { a, b, tip: [bz(t1, 0) + tx / tn * wf(t1) * 1.6, bz(t1, 1) + ty / tn * wf(t1) * 1.6] }; };
      const earD = (t0: number, t1: number, wf: (t: number) => number, cap: boolean) => { const { a, b, tip } = side(t0, t1, wf), A = a.map(([x, y], k) => `${k ? 'L' : 'M'}${r(x)},${r(y)}`).join(''), Bp = b.reverse().map(([x, y]) => `L${r(x)},${r(y)}`).join(''); const s0 = b[0]; return A + (cap ? `Q${r(tip[0])},${r(tip[1])} ${r(s0[0])},${r(s0[1])}` : `L${r(s0[0])},${r(s0[1])}`) + Bp.slice(Bp.indexOf('L', 1)) + 'Z'; };
      const W = (t: number) => 8.4 + 0.8 * Math.sin(t * Math.PI) - 4 * t ** 2;
      const folded = `<path d="${earD(0, 1, W, true)}" fill="${ec}" ${stk}/><path d="${earD(0.04, 0.34, (t) => W(t) * 0.5 * Math.min(1, (0.34 - t) * 7), true)}" fill="${c[4]}" opacity="${HIMA ? 0.55 : 1}"/><path d="${earD(0.55, 0.97, (t) => W(t) * 0.8, false)}" fill="${dk(ec, 0.07)}"/><path d="M${r(bz(0.3, 0) + 4)},${r(bz(0.3, 1) - 2)}Q${r(bz(0.45, 0))},${r(bz(0.45, 1) - 6)} ${r(bz(0.62, 0) + 3)},${r(bz(0.62, 1) - 4)}" fill="none" stroke="${HIMA ? dk(rabD, 0.25) : C.art.white}" stroke-width="1.4" stroke-linecap="round" opacity=".55"/><path d="M${r(bz(0.62, 0))},${r(bz(0.62, 1) + 1)}Q${r(bz(0.8, 0) + 1)},${r(bz(0.8, 1))} ${r(bz(0.93, 0))},${r(bz(0.93, 1))}" fill="none" stroke="${HIMA ? dk(rabD, 0.25) : c[2]}" stroke-width="1.1" stroke-linecap="round" opacity=".5"/>`;
      ears += `<g transform="translate(${r(sd * ex * 0.6)},${eb + 6}) rotate(${sd * (lop ? 4 + droop : droop * 2 + 17)}) scale(${r(sd * s2)},${s2})">${lop ? folded : base}</g>`; continue;
    }
    // 貓耳：外側飽滿、內側較直、耳尖微圓；內耳粉紅＋從外側長出的耳毛。暹羅耳大、長毛貓耳小圓且耳毛蓬
    /* 大型貓科（老虎、獵豹、花豹、美洲獅、獅子、雲豹）：不論耳型都畫小圓耳，和側面一致；老虎深色耳、有斑紋的種類耳上白斑 */
    if (BIGC) { const er = CHEE ? 10.5 : LIONW ? 11 : PUMA ? 12 : 13; ears += `<g transform="translate(${r(sd * hhw * 0.66)},${r(eb - 1 + (13 - er))}) rotate(${sd * (droop + 18)})"><circle r="${er}" fill="${TIGER ? dk(c[1], 0.6) : dk(c[1], 0.12)}" ${stk}/><circle cy="1" r="${r(er * 0.54)}" fill="${c[4]}" opacity=".85"/>${TIGER || PANTH || CLOUD || CHEE ? `<ellipse cx="0" cy="${r(-er * 0.3)}" rx="${r(er * 0.28)}" ry="${r(er * 0.21)}" fill="${C.art.white}"/>` : ''}</g>`; continue; }
    if (p.ears === 'cat') { const es2 = SIAM ? 1.16 : CLONG ? 0.94 : LIONW || TIGER ? 0.78 : PUMA || CHEE ? 0.86 : 1, tilt = SIAM ? 10 : CLONG ? 4 : 6; ears += `<g transform="translate(${r(sd * ex * 0.94)},${eb + 1}) rotate(${sd * (droop + tilt)}) scale(${r(sd * es2)},${es2})"><path d="M-14,14C-15,-2 -9,-17 -4,-25Q-1.5,-29 1,-25.5C8,-17 14,-5 12,14Z" fill="${catEar(sd) || c[1]}" ${stk}/><path d="M-8.5,6C-8.5,-2 -5.5,-11 -2.5,-17Q-1,-19 0.5,-17C4.5,-11 8,-3 8.5,5Q0,2 -8.5,6Z" fill="${c[4]}"/><path d="M-6,4Q-4,-4 -2,-12" fill="none" stroke="${dk(c[4], 0.12)}" stroke-width="1" stroke-linecap="round" opacity=".5"/><path d="M9,5Q3,-1 0,-${CLONG ? 13 : 9}M10,1Q5,-4 2,-${CLONG ? 15 : 12}M8.5,-3Q5,-7 3,-${CLONG ? 15 : 13}${CLONG ? 'M7,6Q1,1 -3,-6' : ''}" fill="none" stroke="${catPoint ? c[3] : C.art.white}" stroke-width="${CLONG ? 1.5 : 1.2}" stroke-linecap="round" opacity=".85"/>${LEO || TIGER || CLOUD ? `<circle cx="-1" cy="-6" r="2.4" fill="${C.art.white}" opacity=".85"/>` : ''}${LYNX ? `<path d="M-2.5,-26Q-1,-38 1,-42Q1.5,-34 1,-25Z" fill="${INK}"/>` : ''}</g>`; }
    else if (p.ears === 'bunny') ears += `<g transform="translate(${r(sd * ex * 0.7)},${eb}) rotate(${sd * (droop * 2 + 8)})"><ellipse cx="0" cy="-26" rx="9" ry="28" fill="${c[1]}" ${stk}/><ellipse cx="0" cy="-24" rx="4.5" ry="19" fill="${c[4]}"/></g>`;
    // 熊：頭頂兩側圓耳（貓熊黑耳、小熊貓尖圓耳＋白耳緣、北極熊小耳、泰迪熊耳內縫線）
    if (br && p.ears === 'bear') { const er = POLAR ? 9 : RPAN ? 12 : 12.5; ears += RPAN ? `<g transform="translate(${r(sd * hhw * 0.66)},${r(eb + 6)}) rotate(${sd * (droop + 22)})"><path d="M-12,8Q-13,-10 0,-16Q13,-10 12,8Z" fill="${C.art.white}" ${stk}/><path d="M-8,7Q-8.5,-6 0,-10Q8.5,-6 8,7Z" fill="${bD}"/></g>` : `<g transform="translate(${r(sd * hhw * 0.7)},${r(eb + 6)}) rotate(${sd * droop})"><circle r="${er}" fill="${BPANDA ? bD : c[1]}" ${stk}/><circle r="${er * 0.55}" cx="${sd * 1}" cy="1" fill="${BPANDA ? dk(bD, -0.4) : TEDDY ? c[3] : POLAR ? c[4] : dk(c[1], 0.25)}" opacity="${BPANDA ? 0.4 : 1}"/>${TEDDY ? `<circle r="${er * 0.72}" fill="none" stroke="${dk(c[1], 0.35)}" stroke-width="1" stroke-dasharray="2 2"/>` : ''}</g>`; continue; }
    // 倉鼠：頭頂兩側小圓耳，內耳粉紅（熊貓鼠耳朵黑）
    else if (hm && p.ears === 'bear') ears += `<g transform="translate(${r(sd * hhw * 0.68)},${r(eb + 1)}) rotate(${sd * (droop + 20)})"><ellipse cx="0" cy="-3" rx="9.5" ry="9" fill="${PANDA ? hamD : c[1]}" ${stk}/><ellipse cx="0.5" cy="-2" rx="5.5" ry="5.2" fill="${c[4]}" opacity="${PANDA ? 0.5 : 1}"/><path d="M5,-8Q8,-4 7,1" fill="none" stroke="${PANDA ? dk(hamD, 0.2) : C.art.white}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/></g>`;
    else if (p.ears === 'bear') ears += `<g transform="translate(${r(sd * (ex + 6))},${eb + 6}) rotate(${sd * droop})"><circle r="15" fill="${c[1]}" ${stk}/><circle r="8" fill="${c[4]}"/></g>`;
  }
  ears += '</g>';
  if (PANG) {
    // 沿著身體外框放鱗片（鋸齒邊），方向朝外
    const cy = top / 2;
    const edge = (t: number): [number, number] => { let best = poly[0], bd = 9; for (const q of poly) { let dd = Math.abs(Math.atan2(q[1] - cy, q[0]) - (t > Math.PI ? t - 2 * Math.PI : t)); if (dd > Math.PI) dd = 2 * Math.PI - dd; if (dd < bd) { bd = dd; best = q; } } return [best[0], best[1]]; };
    for (let a = 165; a <= 375; a += r(13 * pgS)) {
      const t = a * Math.PI / 180, [x, y] = edge(t);
      if (y > -18) continue;
      const [x2, y2] = edge(t + 0.05), ang = Math.atan2(y2 - y, x2 - x) * 180 / Math.PI;
      back += `<path transform="translate(${r(x)},${r(y)}) rotate(${r(ang)}) scale(${pgS})" d="${PWHT ? 'M-10,3Q-9,-8 -3,-9L0,-13L3,-9Q9,-8 10,3Z' : 'M-10,3Q-9,-8 0,-11Q9,-8 10,3Z'}" fill="${pgC}" stroke="${OL}" stroke-width="${r(2 / pgS)}" stroke-linejoin="round"/>`;
    }
  }
  const tx = r(halfAt(-26) * 0.82), ty = -26;
  const tails: Record<string, string> = {
    curl: `<path d="M0,0C18,-2 30,-18 22,-32C16,-42 4,-36 10,-26" fill="none" stroke="${OL}" stroke-width="13" stroke-linecap="round"/><path d="M0,0C18,-2 30,-18 22,-32C16,-42 4,-36 10,-26" fill="none" stroke="${catTail || c[2]}" stroke-width="9" stroke-linecap="round"/>${TABBY ? `<path d="M0,0C18,-2 30,-18 22,-32C16,-42 4,-36 10,-26" fill="none" stroke="${dk(c[1], 0.42)}" stroke-width="9" stroke-dasharray="3 6" opacity=".75"/>` : ''}<path d="M16,-30C12,-36 6,-34 10,-26" fill="none" stroke="${CALI ? catD : SIAM ? dk(catD, 0.2) : c[3]}" stroke-width="5" stroke-linecap="round"/><path d="M4,-2C16,-4 25,-16 21,-27" fill="none" stroke="${C.art.white}" stroke-width="1.6" stroke-linecap="round" opacity=".35"/>`,
    long: `<path d="M0,0Q26,-4 36,-34" fill="none" stroke="${OL}" stroke-width="12" stroke-linecap="round"/><path d="M0,0Q26,-4 36,-34" fill="none" stroke="${DAL ? C.art.white : catTail || c[2]}" stroke-width="8" stroke-linecap="round"/>${H === 'leopardcat' || p.pattern === 'stripes' || (p.pattern === 'spots' && !CALI) ? `<path d="M0,0Q26,-4 36,-34" fill="none" stroke="${DAL ? dalC : OL}" stroke-width="8" stroke-dasharray="3 7" opacity=".55"/>` : ''}<path d="M4,-3Q24,-7 33,-30" fill="none" stroke="${C.art.white}" stroke-width="1.6" stroke-linecap="round" opacity=".35"/><circle cx="36" cy="-36" r="7" fill="${H === 'magpie' ? C.art.white : c[3]}" ${stk}/>`,
    puff: `<circle cx="8" cy="-4" r="13" fill="${c[3]}" ${stk}/><path d="M2,-8q4,-4 8,0M4,0q4,-3 8,0" fill="none" stroke="${c[2]}" stroke-width="1.5"/>`,
    none: '',
  };
  /* 台灣犬（與側面一致）：鐮刀尾——往上翹、尾端微勾向身體 */
  if (MIX && p.tail !== 'none') tails.long = tails.curl = tails.puff = `<path d="M0,0C20,-3 29,-20 23,-36Q20,-42 14,-40" fill="none" stroke="${OL}" stroke-width="12" stroke-linecap="round"/><path d="M0,0C20,-3 29,-20 23,-36Q20,-42 14,-40" fill="none" stroke="${c[2]}" stroke-width="8" stroke-linecap="round"/><path d="M8,-4Q22,-14 22,-28" fill="none" stroke="${dk(c[1], 0.5)}" stroke-width="1.3" stroke-linecap="round" opacity=".5"/>`;
  if (br && p.tail !== 'none') tails.long = tails.curl = tails.puff = RPAN ? `<path d="M-2,-8C14,-14 30,-10 34,4C37,16 28,24 20,20C14,16 18,8 10,6C4,5 0,6 -2,8Z" fill="${c[1]}" ${stk}/>` + [[12, -11, 13, -3], [22, -8, 22, 2], [30, -2, 26, 8]].map(([x1, y1, x2, y2]) => `<path d="M${x1},${y1}Q${(x1 + x2) / 2 + 4},${(y1 + y2) / 2} ${x2},${y2 + 4}" fill="none" stroke="${bD}" stroke-width="4" stroke-linecap="round" opacity=".8"/>`).join('') : `<ellipse cx="3" cy="-2" rx="7.5" ry="6" fill="${bWhite ? C.art.white : BPANDA ? C.art.white : c[1]}" ${stk}/>`;
  if (wc && p.tail !== 'none') {
    // 貓科尾巴：粗長尾＋依種類的環紋與尾尖（山貓短尾黑尖、獅子尾端毛球）
    const tc = c[1], tip = LIONW ? `<ellipse cx="38" cy="-37" rx="6" ry="7.5" fill="${wD}" ${stk}/>` : CHEE ? `<circle cx="36" cy="-35" r="5.5" fill="${C.art.white}" ${stk}/>` : `<circle cx="36" cy="-35" r="5.5" fill="${TIGER ? INK : LEO || CLOUD || PUMA || PANTH ? wD : tc}" ${stk}/>`;
    tails.long = tails.curl = tails.puff = LYNX ? `<ellipse cx="6" cy="-6" rx="9" ry="7" fill="${tc}" ${stk}/><path d="M11,-11Q16,-6 12,0" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>` : `<path d="M0,0Q26,-4 36,-34" fill="none" stroke="${OL}" stroke-width="13" stroke-linecap="round"/><path d="M0,0Q26,-4 36,-34" fill="none" stroke="${tc}" stroke-width="9" stroke-linecap="round"/>${LEO || TIGER || CLOUD || CHEE || PANTH ? `<path d="M0,0Q26,-4 36,-34" fill="none" stroke="${TIGER ? INK : wD}" stroke-width="9" stroke-dasharray="${CHEE ? '0 26 3 6' : TIGER ? '3.5 6.5' : '3 7'}" opacity="${TIGER ? 0.9 : 0.8}"/>` : ''}<path d="M4,-3Q24,-7 33,-30" fill="none" stroke="${C.art.white}" stroke-width="1.6" stroke-linecap="round" opacity=".35"/>${tip}`;
  }
  if (MAC && p.tail !== 'none') {
    const mt = (d: string, w: number, col: string) => `<path d="${d}" fill="none" stroke="${OL}" stroke-width="${w + 4}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/>`;
    const LD = 'M0,0C26,0 40,-24 34,-52C30,-66 18,-64 20,-54', SD = 'M0,0C22,4 38,-4 38,-26';
    tails.long = tails.curl = tails.puff = ORG || CHP || GIB ? '' : JPM ? `<ellipse cx="2" cy="-2" rx="6" ry="5" fill="${c[1]}" ${stk}/>`
      : LEM ? mt(LD, 9, C.art.white) + `<path d="${LD}" fill="none" stroke="${INK}" stroke-width="9" stroke-dasharray="6 6" stroke-dashoffset="-3"/>`
      : SQM ? mt(SD, 6, c[1]) + mt('M38,-26C38,-38 30,-42 28,-34', 6, INK)
      : GSM ? mt('M0,0C22,0 34,-10 36,-38', 10, c[1]) + `<path d="M4,-2C20,-3 30,-12 33,-34" fill="none" stroke="${c[3]}" stroke-width="2" stroke-linecap="round" opacity=".6"/>`
      : mt('M0,0C16,-2 26,8 24,24', 8, c[1]);
  }
  if (DEER && p.tail !== 'none') {
    /** 尾巴：梅花鹿白臀黑紋短尾、白尾鹿舉起的白旗尾、山羌長尾、水鹿蓬尾；駝鹿幾乎沒有尾巴 */
    tails.long = tails.curl = tails.puff = MOOSE ? ''
      : SIKA ? `<ellipse cx="6" cy="-4" rx="11" ry="12" fill="${C.art.white}" ${stk}/><path d="M6,-15V5" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`
      : WTD ? `<g transform="rotate(-28)"><path d="M0,0C-4,-14 2,-30 10,-34C18,-30 22,-14 18,0Z" fill="${C.art.white}" ${stk}/><path d="M4,-4C2,-14 6,-26 10,-30C13,-24 14,-14 13,-4Z" fill="${c[2]}" opacity=".55"/></g>`
      : MUNT ? `<path d="M0,-6C10,-9 18,-6 20,2C15,6 8,6 0,5Z" fill="${c[1]}" ${stk}/><path d="M4,3C10,5 15,4 18,2" fill="none" stroke="${C.art.white}" stroke-width="2.4" stroke-linecap="round"/>`
      : REIN ? `<ellipse cx="4" cy="-3" rx="7" ry="6" fill="${C.art.white}" ${stk}/>`
      : SAMB ? `<path d="M0,-7C12,-8 20,0 22,14C16,18 10,16 6,10C4,4 2,2 0,6Z" fill="${dk(c[1], 0.25)}" ${stk}/>`
      : tails.puff;
  }
  if (hm && p.tail !== 'none') tails.long = tails.curl = tails.puff = `<ellipse cx="2" cy="-2" rx="6" ry="4.5" fill="${hamWhite ? C.art.white : c[1]}" ${stk}/>`;
  if (rb && p.tail !== 'none') {
    // 兔：短短一團棉花尾
    const pf = [[8, -10, 7], [15, -5, 7], [12, 3, 7.5], [3, 1, 7], [4, -7, 6.5], [9, -3, 8]];
    tails.long = tails.curl = tails.puff = pf.map(([x, y, rr]) => `<circle cx="${x}" cy="${y}" r="${rr}" fill="none" stroke="${OL}" stroke-width="4"/>`).join('') + pf.map(([x, y, rr]) => `<circle cx="${x}" cy="${y}" r="${rr}" fill="${rabTail}"/>`).join('') + `<path d="M5,-4q3,-3 6,0M8,2q3,-2 6,0" fill="none" stroke="${dk(rabTail, 0.15)}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>`;
  }
  if (PANG && p.tail !== 'none') {
    let pl = '';
    for (let i = 3; i >= 0; i--) { const x = 6 + i * 10, w = 9 - i * 1.2, y = -6 + i * 3; pl += `<path d="M${r(x - w)},${r(y - w * 0.6)}Q${r(x + w * 0.3)},${r(y - w * 0.7)} ${r(x + w)},${r(y)}Q${r(x + w * 0.3)},${r(y + w * 0.7)} ${r(x - w)},${r(y + w * 0.6)}" fill="${pgC}" stroke="${OL}" stroke-width="1.4"/>`; }
    const tl = PBLK ? 1.2 : PSUN ? 1.15 : PTEM ? 0.8 : 1, tw = PTEM || PGNT ? 1.2 : 1;
    tails.long = tails.curl = tails.puff = `<g transform="${PBLK ? 'rotate(-38) ' : ''}scale(${tl},${tw})"><path d="M-4,-16Q26,-20 44,-6Q54,4 46,12Q40,16 34,10Q24,8 -4,10Z" fill="${PBLK ? dk(c[2], 0.3) : c[2]}" ${stk}/>${pl}<path d="M44,-4Q50,4 44,10" fill="none" stroke="${c[3]}" stroke-width="2" stroke-linecap="round" opacity=".6"/></g>`;
  }
  if (BIRD && p.tail !== 'none') {
    const L = mg ? [72, 62, 50] : EAGLE ? [44, 40, 34] : OWL ? [26, 23, 20] : [34, 30, 26];
    /** 鵲：階梯狀長尾（中央最長），每根尾羽依鳥種有白尖、黑帶或黑尖 */
    const mgFan: number[][] = TWBM || RBBM ? [[28, 40], [20, 54], [12, 68], [5, 84]] : TREE ? [[26, 50], [16, 66], [7, 82]] : PICA ? [[28, 48], [18, 62], [8, 78]] : AZUR ? [[28, 46], [18, 60], [9, 74]] : GRNM ? [[32, 42], [22, 52], [12, 62]] : [[40, 30], [28, 38], [16, 44]];
    if (mg) tails.long = tails.curl = tails.puff = mgFan.map(([a, l]) => `<g transform="rotate(${a})"><path d="M0,-5Q${r(l * 0.5)},-6.5 ${l},-4Q${l + 4},0 ${l},4Q${r(l * 0.5)},6.5 0,5Z" fill="${mgTailC}" ${stk}/><path d="M4,0H${l - 3}" stroke="${dk(mgTailC, 0.3)}" stroke-width="1.2"/>${mgTip ? `${TWBM || RBBM || GRNM ? `<path d="M${l - 14},-5V5" stroke="${INK}" stroke-width="5"/>` : ''}<path d="M${l - 10},-4.4Q${l + 4},-1 ${l},4Q${l - 4},5.4 ${l - 10},4.6Z" fill="${C.art.white}"/>` : TREE ? `<path d="M${l - 16},-4.6Q${l + 4},-1 ${l},4Q${l - 4},5.8 ${l - 16},5Z" fill="${INK}"/>` : PICA ? `<path d="M4,-1.6H${l - 4}" stroke="${C.palettes[8][0]}" stroke-width="2.4" opacity=".7"/>` : ''}</g>`).join('');
    else tails.long = tails.curl = tails.puff = [[38, L[2]], [24, L[0]], [10, L[1]]].map(([a, l]) => `<g transform="rotate(${a})"><path d="M0,-5Q${r(l * 0.5)},-7 ${l},-3.5Q${l + 4},0 ${l},3.5Q${r(l * 0.5)},7 0,5Z" fill="${mg ? mgTailC : BALD || SNOWY ? C.art.white : CSE ? rpD : c[1]}" ${stk}/><path d="M4,0H${l - 3}" stroke="${BALD || SNOWY ? dk(C.art.white, 0.15) : c[2]}" stroke-width="1.2"/>${CSE ? `<path d="M${r(l * 0.55)},-5.5V5.5" stroke="${C.art.white}" stroke-width="3"/>` : CGH || FALC ? `<path d="M${r(l * 0.4)},-5.5V5.5M${r(l * 0.7)},-4.5V4.5" stroke="${rpD}" stroke-width="2" opacity=".7"/>` : ''}${mg && mgTip ? `${TWBM || RBBM ? `<path d="M${l - 13},-5V5" stroke="${INK}" stroke-width="5"/>` : ''}<path d="M${l - 9},-4.6Q${l + 4},-1 ${l},3.5Q${l - 4},5.2 ${l - 9},4.8Z" fill="${C.art.white}"/>` : TREE ? `<path d="M${l - 12},-4.8Q${l + 4},-1 ${l},3.5Q${l - 4},5.6 ${l - 12},5Z" fill="${INK}" opacity=".85"/>` : PICA ? `<path d="M4,-1.5H${l - 4}" stroke="${c[1]}" stroke-width="2.4" opacity=".6"/>` : ''}</g>`).join('');
  }
  const tail = `<g transform="translate(${mg ? r(halfAt(-30) * 0.3) : BIRD ? r(halfAt(-30) * 0.6) : tx},${mg ? -24 : BIRD ? -30 : ty})"><g id="${id}tw">${p.tail !== 'none' && LAB ? `<path d="M0,-10Q20,-12 31,-27Q36,-34 39,-28Q32,0 0,10Z" fill="${c[1]}" ${stk}/><path d="M6,-3Q22,-6 31,-24" fill="none" stroke="${C.art.white}" stroke-width="1.6" stroke-linecap="round" opacity=".35"/>` : p.tail !== 'none' && GOLD ? `<path d="M0,-6Q22,-8 33,-32Q37,-38 39,-31C42,-22 40,-10 33,-4C30,2 22,8 14,9C9,10 4,8 0,6Z" fill="${c[1]}" ${stk}/><path d="M6,2C14,4 24,0 31,-8M10,6C18,6 26,2 33,-14M31,-26C34,-20 34,-14 32,-10" fill="none" stroke="${c[2]}" stroke-width="1.2" stroke-linecap="round" opacity=".55"/>` : tails[p.tail]}</g></g>`;
  const footC = mg ? mgLeg : c[2];
  const legC = mg ? mgLeg : C.art.pet16;
  const legTop = r(Math.min(0, shape.body.cy + shape.body.ry) * sy + 4);
  /** 兔：大大的後腳往前平放，腳尖三道趾線 */
  const rabFeet = [-1, 1].map((sd) => `<ellipse cx="${r(sd * 23)}" cy="-5" rx="11" ry="9" fill="${HIMA ? rabD : rabWhite ? C.art.white : footC}" ${stk}/><ellipse cx="${r(sd * 21)}" cy="-9" rx="5" ry="2" fill="${C.art.white}" opacity=".3"/><path d="M${r(sd * 23 - 4)},-1.5v-3.5M${r(sd * 23)},-0.5v-4M${r(sd * 23 + 4)},-1.5v-3.5" stroke="${OL}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>`);
  /** 倉鼠：小小的粉紅腳掌 */
  const hamFeet = [-1, 1].map((sd) => `<ellipse cx="${r(sd * 17)}" cy="-3.5" rx="8" ry="5" fill="${C.art.pet25}" stroke="${dk(C.art.pet25, 0.35)}" stroke-width="1.6"/><path d="M${r(sd * 17 - 3)},-1v-2.4M${r(sd * 17)},-0.6v-2.6M${r(sd * 17 + 3)},-1v-2.4" stroke="${dk(C.art.pet25, 0.35)}" stroke-width="1" stroke-linecap="round"/>`);
  /** 鷹：羽毛褲＋黃色粗腳趾與深色利爪 */
  const pantsC = SNOWY ? C.art.white : OWL ? c[3] : CGH || FALC ? C.art.white : dk(c[1], 0.3);
  const eagleFeet = [-1, 1].map((sd) => `<ellipse cx="${sd * 11}" cy="-11" rx="9" ry="11" fill="${pantsC}" ${stk}/><path d="M${sd * 11 - 4},-14l2,4M${sd * 11 + 3},-16l2,4M${sd * 11},-8l2,4" stroke="${dk(c[1], 0.55)}" stroke-width="1.3" stroke-linecap="round"/>` + [-6, 0, 6].map((dx) => `<path d="M${sd * 11 + dx * 0.4},-3L${sd * 11 + dx},2" stroke="${dk(C.art.pet10, 0.35)}" stroke-width="5" stroke-linecap="round"/><path d="M${sd * 11 + dx * 0.4},-3L${sd * 11 + dx},2" stroke="${C.art.pet10}" stroke-width="3" stroke-linecap="round"/><path d="M${sd * 11 + dx * 1.1},1.5q${dx * 0.2 + sd * 0.5},2 ${dx * 0.1},3" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>`).join(''));
  /** 熊：厚腳掌，正面看得到大肉墊和三顆趾墊 */
  const padC = BPANDA || RPAN || TWB || SUN || SPEC ? dk(bLimb, 0.35) : C.art.pet25;
  const bearFeet = [-1, 1].map((sd) => `<ellipse cx="${r(sd * 22)}" cy="-5" rx="13" ry="9" fill="${BPANDA || RPAN ? bD : bWhite ? C.art.white : c[1]}" ${stk}/><ellipse cx="${r(sd * 22)}" cy="-3.5" rx="5.5" ry="3.6" fill="${padC}"/>` + [-5, 0, 5].map((dx) => `<circle cx="${r(sd * 22 + dx)}" cy="${dx ? -9 : -10}" r="1.9" fill="${padC}"/>`).join(''));
  /** 一般款後腳：坐著時往外側擺，前腳在中間 */
  const gFootX = r(Math.max(24, Math.min(30, halfAt(-8) * 0.64)));
  const feet = br ? bearFeet : rp ? eagleFeet : hm ? hamFeet : rb ? rabFeet : BIRD ? [-1, 1].map((sd) => `<path d="M${sd * 10},${legTop}V-2M${sd * 10},-2l${sd * -7},2.5M${sd * 10},-2l${sd * 1},3.5M${sd * 10},-2l${sd * 7},2M${sd * 10},-2l${sd * -2},-3" fill="none" stroke="${dk(legC, 0.35)}" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M${sd * 10},${legTop}V-2M${sd * 10},-2l${sd * -7},2.5M${sd * 10},-2l${sd * 1},3.5M${sd * 10},-2l${sd * 7},2" fill="none" stroke="${legC}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`) : [-1, 1].map((sd) => DOG ? `<ellipse cx="${r(sd * (MIX ? hw * 0.6 : halfAt(-6) * 0.72))}" cy="-4" rx="12" ry="7" fill="${dogBase}" ${stk}/>${MIX ? [-5, 0, 5].map((dx, i) => brS(sd * hw * 0.6 + dx, -1, 5 + brR(i + sd * 9) * 2, Math.PI + dx * 0.05, 0.6, 0.45)).join('') : ''}<path d="M${r(sd * (MIX ? hw * 0.6 : halfAt(-6) * 0.72) - 3.5)},-7v3.5M${r(sd * (MIX ? hw * 0.6 : halfAt(-6) * 0.72) + 3.5)},-7v3.5" stroke="${OL}" stroke-width="1.2" opacity=".6"/>` : `<ellipse cx="${r(sd * gFootX)}" cy="-3.5" rx="12.5" ry="7" fill="${catWhite ? C.art.white : SIAM ? catD : DEER ? dk(c[1], 0.55) : footC}" ${stk}/><ellipse cx="${r(sd * (gFootX - 3))}" cy="-6" rx="5.5" ry="1.8" fill="${C.art.white}" opacity=".25"/>${DEER ? `<path d="M${r(sd * gFootX)},-8v6" stroke="${OL}" stroke-width="1.4" stroke-linecap="round"/>` : `<path d="M${r(sd * gFootX - 4)},-6.5v3.5M${r(sd * gFootX + 4)},-6.5v3.5" stroke="${OL}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>`}`);
  /** 左右腳分組（舞台走路、跳躍時抬腳） */
  const feetSvg = feet.map((f, i) => `<g id="${id}f${i ? 'r' : 'l'}">${f}</g>`).join('');
  let pat = '';
  if (PANG || mg || MAC || DEER) pat = '';
  else if (p.pattern === 'belly') pat = `<ellipse cx="0" cy="-8" rx="${r(hw * 0.62)}" ry="30" fill="${C.art.white}" opacity=".7"/>`;
  else if (p.pattern === 'spots') pat = [[-0.78, 0.55, 9], [0.72, 0.35, 11], [0.5, 0.8, 7], [-0.4, 0.88, 6], [0.82, 0.62, 5], [-0.7, 0.25, 5]].slice(0, DEER ? 6 : 4).map(([a, b, rr]) => `<circle cx="${r(a * hw)}" cy="${r(b * top)}" r="${DEER ? rr * 0.6 : rr}" fill="${DEER ? C.art.white : c[2]}" opacity="${DEER ? 0.85 : 0.6}"/>`).join('');
  else if (p.pattern === 'vmark') pat = `<path d="M${r(-hw * 0.5)},${fy + 20}L0,${fy + 38}L${r(hw * 0.5)},${fy + 20}L${r(hw * 0.32)},${fy + 20}L0,${fy + 29}L${r(-hw * 0.32)},${fy + 20}Z" fill="${C.art.pet6}"/>`;
  else if (p.pattern === 'scales') { for (let yy = top + 16, row = 0; yy < -6; yy += 11, row++) for (let xx = -hw + (row % 2) * 7; xx < hw; xx += 14) pat += `<path d="M${r(xx - 7)},${yy}q7,9 14,0" fill="${c[3]}" fill-opacity=".35" stroke="${c[2]}" stroke-width="1.6"/>`; }
  else if (p.pattern === 'stripes') pat = [-14, 0, 14].map((x) => `<path d="M${x},${top - 2}q5,14 0,24" fill="none" stroke="${c[2]}" stroke-width="5" stroke-linecap="round" opacity=".6"/>`).join('');
  const xs = hw / 54;
  if (breed === 'belly') pat = `<ellipse cx="0" cy="-16" rx="${r(hw * 0.5)}" ry="24" fill="${C.art.white}" opacity=".85"/><ellipse cx="0" cy="${r(ny + 4)}" rx="${r(hhw * 0.6)}" ry="14" fill="${C.art.white}" opacity=".85"/><ellipse cx="0" cy="${r(fy + 13)}" rx="${r(hhw * 0.82)}" ry="11" fill="${C.art.white}" opacity=".8"/>`;
  else if (DAL) {
    // 白底鋪滿，斑點大小不一、不規則散布（避開眼睛與口鼻；固定亂數）
    const dR = (n: number) => { const v = Math.sin(n * 91.345 + 4.7) * 24634.6345; return v - Math.floor(v); };
    pat = `<rect x="${r(-hw * 1.5)}" y="${r(top - 12)}" width="${r(hw * 3)}" height="${r(-top + 14)}" fill="${C.art.white}" opacity=".94"/>`;
    for (let y = top + 3, row = 0; y < -2; y += 7.5, row++) for (let x = -hw * 1.2 + (row % 2) * 4; x < hw * 1.2; x += 8.5) {
      const n = row * 53 + Math.round(x * 3), jx = x + (dR(n) - 0.5) * 6, jy = y + (dR(n + 1) - 0.5) * 6;
      if (dR(n + 2) < 0.55) continue;
      if (Math.abs(jy - fy) < 8 && Math.abs(Math.abs(jx) - Math.min(18, hhw * 0.5)) < 9) continue;
      if (Math.abs(jx) < 13 && jy > fy - 2 && jy < fy + 26) continue;
      const big = dR(n + 3) < 0.2, rx = big ? 3.6 + dR(n + 4) * 1.6 : 1.4 + dR(n + 4) * 1.6;
      pat += `<ellipse cx="${r(jx)}" cy="${r(jy)}" rx="${r(rx)}" ry="${r(rx * (0.7 + dR(n + 5) * 0.4))}" transform="rotate(${Math.round(dR(n + 6) * 180)} ${r(jx)} ${r(jy)})" fill="${dalC}"/>`;
    }
  }
  else if (breed === 'none') pat = [-1, 1].map((sd) => [-50, -38, -26, -14].map((y) => { const yy = r(y * sy), x = r(sd * (halfAt(yy) + 2)); return `<path d="M${x},${yy}q${-sd * 8},3 ${-sd * 14},1q${-sd * 5},-1 ${-sd * 8},3" fill="none" stroke="${dk(c[2], 0.3)}" stroke-width="2.6" stroke-linecap="round" opacity=".55"/>`; }).join('') + [-1, 1].map((sd) => `<path d="M${r(sd * (hhw + 2))},${r(fy - 4)}q${-sd * 6},2 ${-sd * 10},0" fill="none" stroke="${dk(c[2], 0.3)}" stroke-width="2.2" stroke-linecap="round" opacity=".5"/>`).join('')).join('');
  else if (LAB) pat = `<ellipse cx="0" cy="${r(ny + 10)}" rx="${r(hhw * 0.7)}" ry="16" fill="${c[3]}" opacity=".35"/>`;
  else if (GOLD) { const t = ny + 12, w = hhw * 0.74, tips = [[-0.8, 12], [-0.5, 22], [-0.2, 28], [0.15, 30], [0.48, 22], [0.8, 12]]; let d = `M${r(-w)},${r(t)}Q0,${r(t - 4)} ${r(w)},${r(t)}`; let px = w; for (let k = tips.length - 1; k >= 0; k--) { const [f, dep] = tips[k], tx = f * w, nx = k > 0 ? (f + tips[k - 1][0]) / 2 * w : -w; d += `Q${r((px + tx) / 2)},${r(t + dep * 0.55)} ${r(tx)},${r(t + dep)}Q${r((tx + nx) / 2)},${r(t + dep * 0.55)} ${r(nx)},${r(t + (k > 0 ? 8 : 0))}`; px = nx; } pat = `<path d="${d}Z" fill="${c[3]}" opacity=".8"/>` + [-0.5, -0.15, 0.2, 0.5].map((f, k) => `<path d="M${r(f * w)},${r(t + 4)}C${r(f * w + 2)},${r(t + 10)} ${r(f * w - 1)},${r(t + 16)} ${r(f * w + 1)},${r(t + 20 + (k % 2) * 4)}" fill="none" stroke="${c[2]}" stroke-width="1.2" stroke-linecap="round" opacity=".45"/>`).join(''); }
  else if (HUSKY) {
    const W = hw * 1.3, D = dk(c[1], 0.5), mw = hhw * 0.92, ax = Math.min(18, hhw * 0.5);
    pat = `<path d="M${r(-W)},${r(top - 4)}H${r(W)}V${r(ny + 6)}H${r(-W)}Z" fill="${D}"/>` + [-1, 1].map((sd) => `<ellipse cx="${r(sd * hw * 0.95)}" cy="${r(-26 * sy)}" rx="${r(hw * 0.32)}" ry="34" fill="${D}"/>`).join('')
      + `<path d="M${r(-hhw * 0.5)},${r(ny + 10)}Q${r(-mw)},${r(ny + 2)} ${r(-mw)},${r(fy + 2)}Q${r(-mw)},${r(fy - 9)} ${r(-ax)},${r(fy - 8)}Q-7,${r(fy - 8)} -5,${r(fy - 12)}L0,${r(fy - 1)}L5,${r(fy - 12)}Q7,${r(fy - 8)} ${r(ax)},${r(fy - 8)}Q${r(mw)},${r(fy - 9)} ${r(mw)},${r(fy + 2)}Q${r(mw)},${r(ny + 2)} ${r(hhw * 0.5)},${r(ny + 10)}Z" fill="${C.art.white}"/>`
      + `<ellipse cx="0" cy="${r(ny + 16)}" rx="${r(hhw * 0.62)}" ry="24" fill="${C.art.white}"/><ellipse cx="0" cy="-12" rx="${r(hw * 0.42)}" ry="20" fill="${C.art.white}" opacity=".9"/>`;
  }
  else if (POODLE) pat = [[-24, -36], [22, -30], [-10, -18], [30, -14], [-34, -16], [6, -38]].map(([x, y]) => `<path d="M${r(x * xs - 3)},${r(y * sy)}a3.5,3.5 0 1,1 4,3" fill="none" stroke="${c[2]}" stroke-width="1.3" stroke-linecap="round" opacity=".45"/>`).join('') + curlPts.filter(([, y]) => y > ny + 6).map(([x, y]) => { const sd = x < 0 ? 1 : -1; return `<path d="M${r(x + sd * 3)},${r(y + 3)}q${sd * 3},-3 ${sd * 1},-6" fill="none" stroke="${c[2]}" stroke-width="1.3" stroke-linecap="round" opacity=".55"/>`; }).join('');
  if (MIX) {
    // 仿台灣犬實際虎斑：密集、細、會斷開的深色波浪直紋，由背往下流到腹側；底色加深成斑駁
    pat = `<ellipse cx="0" cy="${r(-34 * sy)}" rx="${r(hw * 1.1)}" ry="${r(40 * sy)}" fill="${dk(c[1], 0.3)}" opacity=".35"/>`;
    for (let x = -hw + 2, col = 0; x < hw; x += 4.2, col++) {
      const q = col * 31, ph = brR(q) * 6.28;
      let y = ny + 6 + brR(q + 1) * 6, seg = '';
      while (y < -3) {
        const len = 6 + brR(q + y * 7) * 14, w = 0.8 + brR(q + y * 3) * 1.5;
        let d = '';
        for (let t = 0; t <= len; t += 3) { const yy = y + t, xx = x + Math.sin(yy * 0.35 + ph) * 1.6 + (brR(q + yy) - 0.5) * 1.2; if (Math.abs(xx) > halfAt(yy) + 2) break; d += `${d ? 'L' : 'M'}${r(xx)},${r(yy)}`; }
        if (d.includes('L')) seg += `<path d="${d}" fill="none" stroke="${brB}" stroke-width="${r(w)}" stroke-linecap="round" stroke-linejoin="round" opacity="${r(0.5 + brR(q + y) * 0.35)}"/>`;
        y += len + 2 + brR(q + y * 5) * 6;
      }
      pat += seg;
    }
    // 頭：額頭與臉頰細紋
    for (let x = -hhw + 3, col = 0; x < hhw - 2; x += 4, col++) { if (Math.abs(x) < 7) continue; const q = col * 13 + 900, y0 = top + 4 + brR(q) * 4, len = 8 + brR(q + 1) * 10; let d = ''; for (let t = 0; t <= len; t += 3) { const yy = y0 + t; if (Math.abs(Math.abs(x) - exx0) < 6 && Math.abs(yy - fy) < 6) break; d += `${d ? 'L' : 'M'}${r(x + Math.sin(yy * 0.4 + col) * 1.2)},${r(yy)}`; } if (d.includes('L')) pat += `<path d="${d}" fill="none" stroke="${brB}" stroke-width="${r(0.7 + brR(q + 2) * 0.8)}" stroke-linecap="round" opacity=".5"/>`; }
  }





  if (cb || rb || hm || bd || rp || br || wc) {
    const eX = Math.min(18, hhw * 0.5), W = hw * 1.5, cR = brR;
    /** 不規則色塊：以數個重疊圓組成 */
    const blob = (x: number, y: number, rr: number, n: number, col: string) => Array.from({ length: 5 }, (_, i) => { const a = cR(n + i) * 6.28, d = rr * 0.45 * cR(n + i + 9); return `<circle cx="${r(x + Math.cos(a) * d)}" cy="${r(y + Math.sin(a) * d)}" r="${r(rr * (0.55 + cR(n + i + 3) * 0.35))}" fill="${col}"/>`; }).join('');
    const bib = (op: number) => `<path d="M${r(-hhw * 0.55)},${r(ny - 2)}Q0,${r(ny + 4)} ${r(hhw * 0.55)},${r(ny - 2)}Q${r(hw * 0.5)},${r(ny + 30)} 0,${r(ny + 40)}Q${r(-hw * 0.5)},${r(ny + 30)} ${r(-hhw * 0.55)},${r(ny - 2)}Z" fill="${C.art.white}" opacity="${op}"/>`;
    /** 臉中央的白：倒 V 從兩眼之間往下包住口鼻與下巴 */
    const blaze = `<path d="M0,${r(fy - 12)}C4,${r(fy - 4)} ${r(eX + 2)},${r(fy + 4)} ${r(hhw * 0.8)},${r(fy + 12)}Q${r(hhw * 0.6)},${r(ny + 2)} 0,${r(ny + 4)}Q${r(-hhw * 0.6)},${r(ny + 2)} ${r(-hhw * 0.8)},${r(fy + 12)}C${r(-eX - 2)},${r(fy + 4)} -4,${r(fy - 4)} 0,${r(fy - 12)}Z" fill="${C.art.white}"/>`;
    /** 布偶貓胸前鬃毛：下巴下方一大片白色蓬毛，兩側與下緣是柔軟下垂的毛束，裡面有一層層往下的毛尖 */
    const ragRuff = () => {
      const t = ny - 3, w0 = hhw * 0.62, yb = -24 * sy, wb = hw * 0.6, ln = dk(C.art.white, 0.17);
      const side = (sd: number) => { let d = ''; for (let k = 1; k <= 3; k++) { const a = (k - 1) / 3, b = k / 3, ya = t + (yb - t) * a, yb2 = t + (yb - t) * b, xa = sd * (w0 + (wb - w0) * a), xb = sd * (w0 + (wb - w0) * b); d += `Q${r(xa + sd * 7)},${r((ya + yb2) / 2 + 3)} ${r(xb + sd * 1.5)},${r(yb2)}`; } return d; };
      const tips = [0.62, 0.22, -0.2, -0.6].map((f, k) => [f * wb, yb + 9 + (k === 1 || k === 2 ? 4 : 0)]);
      let d = `M${r(-w0)},${r(t)}Q0,${r(t + 6)} ${r(w0)},${r(t)}` + side(1), px = wb + 1.5;
      tips.forEach(([tx, ty], k) => { const nx = k < tips.length - 1 ? (tx + tips[k + 1][0]) / 2 : -wb - 1.5; d += `Q${r((px + tx) / 2 + 1)},${r(ty - 1)} ${r(tx)},${r(ty)}Q${r((tx + nx) / 2 - 1)},${r(ty - 2)} ${r(nx)},${r(k < tips.length - 1 ? yb + 2 : yb)}`; px = nx; });
      let up = ''; /* 左側由下往上 */ { const pts: number[][] = [[-w0, t]]; for (let k = 1; k <= 3; k++) { const b = k / 3; pts.push([-(w0 + (wb - w0) * b) - 1.5, t + (yb - t) * b]); } for (let k = 3; k >= 1; k--) { const [ax, ay] = pts[k], [bx, by] = pts[k - 1]; up += `Q${r((ax + bx) / 2 - 7)},${r((ay + by) / 2 + 3)} ${r(bx)},${r(by)}`; } }
      // 毛束紋：兩層錯開、大小不一的柔軟下垂弧線（不規則，避免像鱗片）
      const marks = [[ny + 9, [-0.62, -0.2, 0.25, 0.66]], [ny + 21, [-0.42, 0.02, 0.45]]].map(([y, fs]) => (fs as number[]).map((f, k) => { const n = Math.round(f * 100) + (y as number), len = 7 + brR(n) * 5, x = f * wb + (brR(n + 1) - 0.5) * 3, yy = (y as number) + (brR(n + 2) - 0.5) * 3, sd = f < 0 ? -1 : 1; return `M${r(x - sd * 2)},${r(yy)}q${r(sd * 2.5)},${r(len * 0.5)} ${r(sd * 0.5)},${r(len)}` + (k % 2 ? `M${r(x + sd * 2.5)},${r(yy + 2)}q${r(sd * 1.5)},${r(len * 0.4)} 0,${r(len * 0.75)}` : ''); }).join('')).join('');
      return `<path d="${d}${up}Z" fill="${C.art.white}" stroke="${ln}" stroke-width="1.2" stroke-linejoin="round"/><path d="${marks}" fill="none" stroke="${ln}" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>`;
    };
    if (TUX) pat = blaze + bib(1) + `<ellipse cx="0" cy="-12" rx="${r(hw * 0.4)}" ry="18" fill="${C.art.white}"/>`;
    else if (CALI) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${C.art.white}"/>` + blob(-hhw * 0.55, top + 8, 15, 11, c[1]) + blob(hhw * 0.6, top + 6, 13, 23, catD) + blob(-hw * 0.75, -36 * sy, 20, 37, catD) + blob(hw * 0.8, -26 * sy, 22, 51, c[1]) + blob(hw * 0.3, -46 * sy, 9, 67, catD) + blob(-hw * 0.5, -14, 12, 79, c[1]);
    /* 虎斑貓：仿老虎的紋路（額頭三層弧紋、頰側兩道收尖細紋、身側一道道由外往內收細的條紋），顏色為深棕 */
    else if (TABBY) { const T = dk(c[1], 0.42), tl = (x0: number, y0: number, x1: number, y1: number, W: number, bend: number) => { const N = 10, A: string[] = [], B: string[] = [], dx = x1 - x0, dy = y1 - y0, m = Math.hypot(dx, dy) || 1, nx = -dy / m, ny2 = dx / m;
        for (let k = 0; k <= N; k++) { const v = k / N, w = W * (1 - 0.55 * v * v) + 0.1, bb = bend * 4 * v * (1 - v), px = x0 + dx * v + nx * bb, py = y0 + dy * v + ny2 * bb; A.push(`${r(px + nx * w)},${r(py + ny2 * w)}`); B.push(`${r(px - nx * w)},${r(py - ny2 * w)}`); }
        return `<path d="M${A.join('L')}L${B.reverse().join('L')}Z" fill="${T}" opacity=".85"/>`; };
      const arcs = [[0.62, [[238, 262], [278, 302]]], [0.8, [[226, 252], [262, 278], [288, 314]]], [0.96, [[232, 258], [282, 308]]]] as [number, number[][]][], acx = 0, acy = fy + 2, aR = acy - top;
      pat = [-1, 1].map((sd) => [0, 6].map((dy) => tl(sd * (hhw + 2), fy + 4 + dy, sd * (hhw - 11), fy + 6 + dy, 1.3, -1.5)).join('')
        + [-56, -47, -38, -29, -20].map((y, k) => { const yy = y * sy + (sd > 0 ? 2 : 0), x0 = sd * (halfAt(yy) + 3), ex2 = sd * hw * 0.42 * 0.85, ey = -12, f2 = (k % 2 ? 0.55 : 0.7) * (0.92 + cR(611 + k * 2 + (sd > 0 ? 1 : 0)) * 0.12), W = 1.8 * (0.85 + cR(631 + k + (sd > 0 ? 7 : 0)) * 0.3);
          return tl(x0, yy, x0 + (ex2 - x0) * f2, yy + (ey - yy) * f2 * 0.35, W, sd * (cR(651 + k) - 0.5) * 4); }).join('')).join('')
        + arcs.map(([rf, segs]) => segs.map(([a0, a1]) => { const R2 = aR * rf, P = (t: number) => [acx + Math.cos((t * Math.PI) / 180) * R2 * 1.15, acy + Math.sin((t * Math.PI) / 180) * R2]; const [x1, y1] = P(a0), [x2, y2] = P(a1); return `<path d="M${r(x1)},${r(y1)}A${r(R2 * 1.15)} ${r(R2)} 0 0 1 ${r(x2)},${r(y2)}" fill="none" stroke="${T}" stroke-width="${rf > 0.9 ? 2 : rf > 0.7 ? 2.2 : 1.8}" stroke-linecap="round" opacity=".9"/>`; }).join('')).join(''); }
    else if (SIAM) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${c[3]}"/><ellipse cx="0" cy="${r(-26 * sy)}" rx="${r(hw * 1.1)}" ry="${r(36 * sy)}" fill="${dk(c[3], 0.08)}"/><ellipse cx="0" cy="${r(fy + 9)}" rx="${r(hhw * 0.62)}" ry="${r(17)}" fill="${catD}" opacity=".9"/><ellipse cx="0" cy="${r(fy + 3)}" rx="${r(hhw * 0.9)}" ry="16" fill="${catD}" opacity=".35"/>`;
    else if (TORT) { pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${catD}" opacity=".85"/>`; for (let i = 0; i < 26; i++) { const x = (cR(i * 7 + 1) - 0.5) * hw * 2.2, y = top + cR(i * 7 + 2) * (-top - 4); if (Math.abs(x) < 12 && y > fy - 4 && y < fy + 22) continue; pat += blob(x, y, 5 + cR(i * 7 + 3) * 8, i * 13, i % 3 ? c[1] : dk(c[1], 0.2)); } pat += `<path d="M0,${r(fy - 14)}L-3,${r(top + 2)}L3,${r(top + 2)}Z" fill="${c[1]}"/>`; }
    else if (CLONG) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${c[3]}"/><ellipse cx="0" cy="${r(-30 * sy)}" rx="${r(hw * 1.1)}" ry="${r(30 * sy)}" fill="${dk(c[3], 0.1)}"/>`
      + `<radialGradient id="${id}rm" cx=".5" cy=".55" r=".5"><stop offset=".55" stop-color="${catD}" stop-opacity=".92"/><stop offset="1" stop-color="${catD}" stop-opacity="0"/></radialGradient><ellipse cx="0" cy="${r(fy - 2)}" rx="${r(hhw * 1.25)}" ry="${r(-(top - fy) + 8)}" fill="url(#${id}rm)"/>` + `<ellipse cx="0" cy="-10" rx="${r(hw * 0.42)}" ry="18" fill="${C.art.white}"/>` + blaze + ragRuff()
      + [-1, 1].map((sd) => [0, 5, 10].map((dy, k) => { const x0 = sd * (halfAt(-66 * sy + dy) - 3); return `<path d="M${r(x0)},${r(-66 * sy + dy)}q${sd * 4},5 ${sd * (5 + k)},${10 + k * 2}" fill="none" stroke="${dk(c[3], 0.2)}" stroke-width="1.2" stroke-linecap="round" opacity=".7"/>`; }).join('')).join('')
      + '';
    else if (DUTCH) pat = `<path d="M${r(-W)},${r(ny - 2)}Q0,${r(ny + 7)} ${r(W)},${r(ny - 2)}V${r(-28 * sy)}Q0,${r(-20 * sy)} ${r(-W)},${r(-28 * sy)}Z" fill="${C.art.white}"/><path d="M-2.5,${r(top + 7)}L2.5,${r(top + 7)}Q${r(eX * 0.5)},${r(fy)} ${r(hhw * 0.5)},${r(fy + 14)}Q${r(hhw * 0.56)},${r(ny + 4)} 0,${r(ny + 4)}Q${r(-hhw * 0.56)},${r(ny + 4)} ${r(-hhw * 0.5)},${r(fy + 14)}Q${r(-eX * 0.5)},${r(fy)} -2.5,${r(top + 7)}Z" fill="${C.art.white}"/>`;
    else if (ENGS) { const sc = dk(c[1], 0.08); pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${C.art.white}"/>` + [-1, 1].map((sd) => `<ellipse cx="${r(sd * eX)}" cy="${r(fy)}" rx="9.5" ry="8.5" fill="${sc}"/><ellipse cx="${r(sd * 5)}" cy="${r(fy + 6)}" rx="5.5" ry="3.6" transform="rotate(${sd * 28} ${r(sd * 5)} ${r(fy + 6)})" fill="${sc}"/><circle cx="${r(sd * hhw * 0.74)}" cy="${r(fy + 9)}" r="2.3" fill="${sc}"/>` + [-50, -42, -34, -27, -20, -13].map((y, k) => { const yy = y * sy; return `<circle cx="${r(sd * (halfAt(yy) - 7 - k * 0.6))}" cy="${r(yy)}" r="${r(4.2 - k * 0.4)}" fill="${sc}"/>`; }).join('')).join('') + `<path d="M0,${r(fy + 2)}V${r(fy + 9)}" stroke="${sc}" stroke-width="2.4" stroke-linecap="round"/>`; }
    else if (AGOU) { const T = dk(c[1], 0.35); pat = `<ellipse cx="0" cy="-12" rx="${r(hw * 0.44)}" ry="19" fill="${C.art.white}" opacity=".9"/><ellipse cx="0" cy="${r(ny + 2)}" rx="${r(hhw * 0.4)}" ry="7" fill="${C.art.white}" opacity=".85"/>` + [-1, 1].map((sd) => `<ellipse cx="${r(sd * eX)}" cy="${r(fy)}" rx="9.5" ry="8.5" fill="${c[3]}" opacity=".9"/>`).join(''); for (let i = 0; i < 46; i++) { const x = (cR(i * 5 + 1) - 0.5) * hw * 2.1, y = top + 3 + cR(i * 5 + 2) * (-top - 8); if (Math.abs(x) < hw * 0.46 && y > -32) continue; if (Math.abs(Math.abs(x) - eX) < 11 && Math.abs(y - fy) < 10) continue; if (Math.abs(x) < 10 && y > fy - 2 && y < ny + 6) continue; const a = (cR(i * 5 + 3) - 0.5) * 0.8; pat += `<path d="M${r(x)},${r(y)}l${r(Math.sin(a) * 3)},${r(Math.cos(a) * 3)}" stroke="${T}" stroke-width="1.4" stroke-linecap="round" opacity=".5"/>`; } }
    else if (HIMA) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${C.art.white}"/><radialGradient id="${id}hm" cx=".5" cy=".5" r=".5"><stop offset=".7" stop-color="${rabD}" stop-opacity=".95"/><stop offset="1" stop-color="${rabD}" stop-opacity="0"/></radialGradient><ellipse cx="0" cy="${r(fy + 9)}" rx="${r(hhw * 0.42)}" ry="13" fill="url(#${id}hm)"/>`;
    else if (REX) { pat = `<ellipse cx="0" cy="-12" rx="${r(hw * 0.4)}" ry="18" fill="${c[3]}" opacity=".45"/>`; for (let y = top + 6, row = 0; y < -4; y += 6, row++) for (let x = -hw + (row % 2) * 3; x < hw; x += 6) { if (Math.abs(Math.abs(x) - eX) < 9 && Math.abs(y - fy) < 8) continue; if (Math.abs(x) < 11 && y > fy - 2 && y < ny + 6) continue; pat += `<path d="M${r(x - 1.4)},${r(y)}q1.4,1.4 2.8,0" fill="none" stroke="${c[2]}" stroke-width="1" stroke-linecap="round" opacity=".35"/>`; } }
    else if (LION) pat = `<ellipse cx="0" cy="-12" rx="${r(hw * 0.42)}" ry="18" fill="${c[3]}" opacity=".6"/>` + [-0.5, -0.17, 0.17, 0.5].map((f) => `<path d="M${r(f * hhw * 0.8)},${r(top + 3)}q${r(f * 4)},5 ${r(f * 2)},10" fill="none" stroke="${c[2]}" stroke-width="1.3" stroke-linecap="round" opacity=".6"/>`).join('') + [-1, 1].map((sd) => [0, 5, 10].map((dy, k) => { const x0 = sd * (halfAt(-62 * sy + dy) - 3); return `<path d="M${r(x0)},${r(-62 * sy + dy)}q${sd * 4},5 ${sd * (5 + k)},${10 + k * 2}" fill="none" stroke="${c[2]}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>`; }).join('')).join('');
    else if (RMIX) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${C.art.white}"/>` + blob(-eX, fy - 1, 11, 7, c[1]) + blob(hhw * 0.55, top + 6, 11, 19, c[1]) + blob(hw * 0.72, -32 * sy, 18, 29, c[1]) + blob(-hw * 0.7, -20 * sy, 14, 41, rabD) + blob(hw * 0.2, -12, 7, 53, c[1]);
    else if (CMIX) pat = bib(0.95) + `<ellipse cx="0" cy="${r(fy + 13)}" rx="${r(hhw * 0.55)}" ry="10" fill="${C.art.white}"/>` + blob(-hw * 0.6, -40 * sy, 14, 91, catD) + blob(hw * 0.7, -22 * sy, 12, 97, catD) + blob(hhw * 0.45, top + 6, 10, 103, catD);
    /** 倉鼠白肚：上緣是三道往上的弧（公婆鼠、三線鼠的三色分界） */
    const arch = (y0: number, op: number, edge = '') => { const xs = [-0.86, -0.3, 0.3, 0.86].map((f) => f * hw); let d = `M${r(-W)},${r(y0 + 4)}L${r(xs[0])},${r(y0 + 4)}`; for (let k = 0; k < 3; k++) d += `Q${r((xs[k] + xs[k + 1]) / 2)},${r(y0 - 10)} ${r(xs[k + 1])},${r(y0 + 4)}`; return `<path d="${d}L${r(W)},${r(y0 + 4)}V4H${r(-W)}Z" fill="${C.art.white}" opacity="${op}"/>` + (edge ? `<path d="${d.slice(d.indexOf('L'))}" fill="none" stroke="${edge}" stroke-width="2.2" stroke-linecap="round" opacity=".55"/>` : ''); };
    const pouch = (col: string, op: number) => [-1, 1].map((sd) => `<ellipse cx="${r(sd * hhw * 0.86)}" cy="${r(fy + 11)}" rx="12" ry="9" fill="${col}" opacity="${op}"/>`).join('');
    const dorsal = (w: number) => `<path d="M0,${r(top - 2)}Q-1,${r((top + fy) / 2)} 0,${r(fy - 12)}" fill="none" stroke="${hamD}" stroke-width="${w}" stroke-linecap="round" opacity=".85"/>`;
    if (GOLDH) pat = `<ellipse cx="0" cy="-12" rx="${r(hw * 0.56)}" ry="22" fill="${C.art.white}" opacity=".92"/>` + pouch(C.art.white, 0.85) + `<ellipse cx="0" cy="${r(fy + 13)}" rx="${r(hhw * 0.36)}" ry="9" fill="${C.art.white}" opacity=".8"/>`;
    else if (DJUN) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${C.art.white}" opacity=".58"/>` + arch(-28 * sy, 0.9) + dorsal(1.8) + pouch(C.art.white, 0.6);
    else if (CAMP) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${dk(c[1], 0.22)}" opacity=".55"/>` + arch(-36 * sy, 1, hamD) + dorsal(4.6) + pouch(C.art.white, 0.75) + `<ellipse cx="0" cy="${r(fy + 13)}" rx="${r(hhw * 0.34)}" ry="8" fill="${C.art.white}" opacity=".85"/>`;
    else if (PUDD) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${c[3]}" opacity=".55"/><ellipse cx="0" cy="-12" rx="${r(hw * 0.5)}" ry="20" fill="${C.art.white}" opacity=".8"/>` + pouch(C.art.white, 0.5);
    else if (PANDA) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${C.art.white}"/><path d="M${r(-W)},${r(-30 * sy)}Q0,${r(-36 * sy)} ${r(W)},${r(-30 * sy)}V${r(-14 * sy)}Q0,${r(-20 * sy)} ${r(-W)},${r(-14 * sy)}Z" fill="${hamD}"/>` + [-1, 1].map((sd) => `<ellipse cx="${r(sd * (eX + 1))}" cy="${r(fy + 1)}" rx="9" ry="8" transform="rotate(${sd * -15} ${r(sd * (eX + 1))} ${r(fy + 1)})" fill="${hamD}"/>`).join('');
    else if (LONGH) pat = `<ellipse cx="0" cy="-12" rx="${r(hw * 0.46)}" ry="18" fill="${c[3]}" opacity=".55"/>` + [-1, 1].map((sd) => [0, 6, 12, 18].map((dy, k) => { const y0 = -34 * sy + dy, x0 = sd * (halfAt(y0) - 3); return `<path d="M${r(x0)},${r(y0)}q${sd * 3},5 ${sd * (3 + k * 0.6)},${10 + k}" fill="none" stroke="${c[2]}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>`; }).join('')).join('');
    else if (HMIX) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${C.art.white}"/>` + blob(-eX - 2, fy - 2, 12, 113, c[1]) + blob(hw * 0.7, -34 * sy, 16, 127, c[1]) + blob(-hw * 0.7, -18 * sy, 12, 139, hamD) + blob(hhw * 0.4, top + 6, 9, 151, c[1]);
    if (bd) {
      const hcy = shape.head.cy * sy, hr = shape.head.ry * sy, eR = (col: string, w: number) => [-1, 1].map((sd) => `<circle cx="${r(sd * eX)}" cy="${r(fy)}" r="${r(7 * es * 0.74 + w)}" fill="none" stroke="${col}" stroke-width="${w * 1.6}"/>`).join('');
      if (JAVA) pat = `<ellipse cx="0" cy="${r(-20 * sy)}" rx="${r(hw * 0.5)}" ry="20" fill="${C.art.white}" opacity=".35"/><path d="M${r(-W)},${r(top - 4)}H${r(W)}V${r(fy - 4)}Q0,${r(fy - 10)} ${r(-W)},${r(fy - 4)}Z" fill="${dk(c[1], 0.7)}"/>` + [-1, 1].map((sd) => `<ellipse cx="${r(sd * hhw * 0.62)}" cy="${r(fy + 8)}" rx="${r(hhw * 0.42)}" ry="11" fill="${C.art.white}"/>`).join('') + `<path d="M-7,${r(fy + 12)}Q0,${r(fy + 10)} 7,${r(fy + 12)}Q6,${r(fy + 22)} 0,${r(fy + 23)}Q-6,${r(fy + 22)} -7,${r(fy + 12)}Z" fill="${dk(c[1], 0.7)}"/>` + eR(C.art.pet20, 1.4);
      else if (TIEL) pat = `<ellipse cx="0" cy="${r(hcy + 2)}" rx="${r(hhw * 1.05)}" ry="${r(hr + 2)}" fill="${C.art.pet10}" opacity=".85"/>` + [-1, 1].map((sd) => `<circle cx="${r(sd * hhw * 0.68)}" cy="${r(fy + 9)}" r="7" fill="${C.art.pet16}"/>`).join('') + [-1, 1].map((sd) => `<path d="M${r(sd * hw * 0.92)},${r(-56 * sy)}Q${r(sd * hw * 0.6)},${r(-46 * sy)} ${r(sd * hw * 0.7)},${r(-34 * sy)}" fill="none" stroke="${C.art.white}" stroke-width="5" stroke-linecap="round" opacity=".8"/>`).join('');
      else if (BUDG) { pat = `<ellipse cx="0" cy="${r(fy + 14)}" rx="${r(hhw * 0.9)}" ry="18" fill="${C.art.pet10}" opacity=".9"/>`; for (let y = top + 4, k = 0; y < fy - 6; y += 4.5, k++) pat += `<path d="M${r(-hhw)},${r(y + 2)}${Array.from({ length: 6 }, (_, i) => `q${r(hhw / 6)},-3 ${r(hhw / 3)},0`).join('')}" fill="none" stroke="${INK}" stroke-width="1.6" opacity=".7"/>`; pat += [-1, 1].map((sd) => [0.25, 0.55].map((f) => `<circle cx="${r(sd * hhw * f)}" cy="${r(fy + 25)}" r="2.2" fill="${INK}"/>`).join('') + [0, 6, 12].map((dy) => `<path d="M${r(sd * hw * 0.95)},${r(-58 * sy + dy)}q${-sd * 6},-2.5 ${-sd * 12},0" fill="none" stroke="${INK}" stroke-width="1.6" opacity=".6"/>`).join('')).join(''); }
      else if (LOVE) pat = `<ellipse cx="0" cy="${r(fy + 8)}" rx="${r(hhw * 1.02)}" ry="${r(hr * 0.9)}" fill="${C.art.pet8}" opacity=".9"/><ellipse cx="0" cy="${r(fy - 10)}" rx="${r(hhw * 0.5)}" ry="7" fill="${C.art.pet20}" opacity=".7"/>` + eR(C.art.white, 1.8);
      else if (QUAK) { pat = `<ellipse cx="0" cy="${r(fy + 16)}" rx="${r(hhw * 1.05)}" ry="${r(hr + 12)}" fill="${C.palettes[4][2]}" opacity=".95"/>`; for (let y = fy + 16, row = 0; y < -26 * sy; y += 6, row++) for (let x = -hhw * 0.8 + (row % 2) * 3.5; x < hhw * 0.8; x += 7) pat += `<path d="M${r(x - 3.5)},${r(y)}q3.5,4 7,0" fill="none" stroke="${C.palettes[4][1]}" stroke-width="1.2" opacity=".8"/>`; }
      else if (COCK) pat = `<ellipse cx="0" cy="${r(-22 * sy)}" rx="${r(hw * 0.5)}" ry="22" fill="${C.art.white}" opacity=".4"/>` + eR(C.art.white, 2);
      else if (BMIX) pat = blob(-hhw * 0.4, top + 6, 11, 163, C.art.white) + blob(hw * 0.6, -40 * sy, 14, 171, C.art.white) + blob(-hw * 0.55, -26 * sy, 10, 179, dk(c[1], 0.3));
      else if (CANA) pat = `<ellipse cx="0" cy="${r(-22 * sy)}" rx="${r(hw * 0.5)}" ry="22" fill="${c[3]}" opacity=".5"/>`;
    }
    if (rp) {
      const hcy = shape.head.cy * sy, hr = shape.head.ry * sy;
      const disc = (col: string, rim: string) => [-1, 1].map((sd) => `<circle cx="${r(sd * eX * 0.95)}" cy="${r(fy + 2)}" r="${r(hhw * 0.56)}" fill="${col}"/>`).join('') + `<path d="M${r(-hhw * 0.95)},${r(fy - 6)}Q${r(-hhw * 1.02)},${r(fy + 18)} 0,${r(fy + 24)}Q${r(hhw * 1.02)},${r(fy + 18)} ${r(hhw * 0.95)},${r(fy - 6)}" fill="none" stroke="${rim}" stroke-width="2.4" stroke-linecap="round"/>`;
      const dots = (n: number, col: string, y0: number, y1: number, rr: number, seedN: number) => { let o = ''; for (let i = 0; i < n; i++) { const x = (cR(seedN + i * 3) - 0.5) * hw * 1.8, y = y0 + cR(seedN + i * 3 + 1) * (y1 - y0); if (Math.abs(x) > halfAt(y) - 3) continue; o += `<ellipse cx="${r(x)}" cy="${r(y)}" rx="${r(rr)}" ry="${r(rr * 0.75)}" fill="${col}"/>`; } return o; };
      const bars = (col: string, y0: number, y1: number) => { let o = ''; for (let y = y0; y < y1; y += 5) o += `<path d="M${r(-halfAt(y) * 0.6)},${r(y)}q${r(halfAt(y) * 0.3)},2 ${r(halfAt(y) * 0.6)},0t${r(halfAt(y) * 0.6)},0" fill="none" stroke="${col}" stroke-width="1.4" opacity=".6"/>`; return o; };
      if (BALD) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${dk(c[1], 0.3)}" opacity=".6"/><path d="M${r(-W)},${r(top - 6)}H${r(W)}V${r(ny + 2)}Q${r(hhw * 0.6)},${r(ny + 12)} ${r(hhw * 0.3)},${r(ny + 6)}Q0,${r(ny + 16)} ${r(-hhw * 0.3)},${r(ny + 6)}Q${r(-hhw * 0.6)},${r(ny + 12)} ${r(-W)},${r(ny + 2)}Z" fill="${C.art.white}"/>` + [-0.4, 0, 0.4].map((f) => `<path d="M${r(f * hw)},${r(ny + 22)}l-2,5M${r(f * hw + 7)},${r(ny + 32)}l-2,5M${r(f * hw - 7)},${r(ny + 34)}l-2,5" stroke="${dk(c[1], 0.55)}" stroke-width="1.6" stroke-linecap="round" opacity=".6"/>`).join('');
      else if (CSE) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${rpD}" opacity=".75"/><ellipse cx="0" cy="${r(-30 * sy)}" rx="${r(hw * 0.5)}" ry="${r(26 * sy)}" fill="${c[1]}" opacity=".7"/>` + dots(40, C.art.white, ny + 14, -10, 1.8, 211) + [-1, 1].map((sd) => `<path d="M${r(sd * (eX - 7))},${r(fy - 2)}Q${r(sd * (eX + 9))},${r(fy - 2)} ${r(sd * 4)},${r(fy + 12)}Z" fill="${C.art.pet10}"/>`).join('');
      else if (CGH) pat = `<path d="M${r(-W)},${r(top - 6)}H${r(W)}V${r(ny)}H${r(-W)}Z" fill="${C.palettes[4][1]}"/><ellipse cx="0" cy="${r(-34 * sy)}" rx="${r(hw * 0.62)}" ry="${r(34 * sy)}" fill="${C.art.white}"/><path d="M0,${r(ny - 2)}V${r(ny + 14)}" stroke="${INK}" stroke-width="2" stroke-linecap="round" opacity=".7"/>` + [-0.3, -0.12, 0.12, 0.3].map((f) => `<path d="M${r(f * hw)},${r(ny + 10)}v8" stroke="${C.art.pet7}" stroke-width="2.4" stroke-linecap="round" opacity=".7"/>`).join('') + bars(C.art.pet7, -44 * sy, -6);
      else if (FALC) pat = `<path d="M${r(-W)},${r(top - 6)}H${r(W)}V${r(fy + 4)}Q${r(hhw * 0.5)},${r(fy + 26)} ${r(hhw * 0.3)},${r(fy + 22)}Q0,${r(fy + 12)} ${r(-hhw * 0.3)},${r(fy + 22)}Q${r(-hhw * 0.5)},${r(fy + 26)} ${r(-W)},${r(fy + 4)}Z" fill="${rpD}"/><ellipse cx="0" cy="${r(-32 * sy)}" rx="${r(hw * 0.55)}" ry="${r(32 * sy)}" fill="${C.art.white}" opacity=".9"/>` + bars(rpD, -46 * sy, -6) + [-1, 1].map((sd) => `<circle cx="${r(sd * eX)}" cy="${r(fy)}" r="${r(7 * es * 0.74 + 1.6)}" fill="none" stroke="${C.art.pet10}" stroke-width="2.4"/>`).join('');
      else if (SCOPS) pat = disc(c[3], rpD) + `<path d="M${r(-hhw * 0.7)},${r(fy + 22)}Q0,${r(fy + 30)} ${r(hhw * 0.7)},${r(fy + 22)}" fill="none" stroke="${C.art.white}" stroke-width="4" stroke-linecap="round" opacity=".85"/>` + dots(34, rpD, ny + 8, -8, 1.5, 233) + dots(10, rpD, top + 4, fy - 10, 1.2, 251);
      else if (BARN) pat = `<ellipse cx="0" cy="${r(-26 * sy)}" rx="${r(hw * 0.55)}" ry="${r(26 * sy)}" fill="${C.art.white}" opacity=".95"/><path d="M0,${r(fy - 10)}C${r(hhw * 0.4)},${r(fy - 24)} ${r(hhw * 1.1)},${r(fy - 16)} ${r(hhw * 0.95)},${r(fy + 4)}C${r(hhw * 0.85)},${r(fy + 18)} ${r(hhw * 0.3)},${r(fy + 26)} 0,${r(fy + 30)}C${r(-hhw * 0.3)},${r(fy + 26)} ${r(-hhw * 0.85)},${r(fy + 18)} ${r(-hhw * 0.95)},${r(fy + 4)}C${r(-hhw * 1.1)},${r(fy - 16)} ${r(-hhw * 0.4)},${r(fy - 24)} 0,${r(fy - 10)}Z" fill="${C.art.white}" stroke="${dk(c[1], 0.2)}" stroke-width="2.4"/>` + dots(18, dk(c[1], 0.4), ny + 8, -10, 1, 271) + dots(10, C.art.white, top + 4, fy - 14, 1.2, 289);
      else if (SNOWY) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${C.art.white}"/>` + dots(28, dk(c[1], 0.35), ny + 6, -8, 2, 307);
      else if (BROWN) pat = disc(dk(c[1], 0.1), rpD) + [-1, 1].map((sd) => `<path d="M${r(sd * 3)},${r(fy - 10)}Q${r(sd * eX)},${r(fy - 16)} ${r(sd * (eX + 10))},${r(fy - 9)}" fill="none" stroke="${C.art.white}" stroke-width="2.6" stroke-linecap="round"/>`).join('') + `<ellipse cx="0" cy="${r(-26 * sy)}" rx="${r(hw * 0.5)}" ry="${r(26 * sy)}" fill="${c[3]}" opacity=".7"/>` + bars(rpD, ny + 10, -8);
      void hcy; void hr;
    }
    if (br) {
      if (TWB) { const t = ny + 7, w = hw * 0.66; pat = `<path d="M${r(-w)},${r(t)}Q${r(-w * 0.8)},${r(t + 5)} ${r(-w * 0.55)},${r(t + 6)}Q${r(-w * 0.2)},${r(t + 9)} 0,${r(t + 15)}Q${r(w * 0.2)},${r(t + 9)} ${r(w * 0.55)},${r(t + 6)}Q${r(w * 0.8)},${r(t + 5)} ${r(w)},${r(t)}Q${r(w * 0.85)},${r(t + 12)} ${r(w * 0.5)},${r(t + 14)}Q${r(w * 0.2)},${r(t + 16)} 0,${r(t + 26)}Q${r(-w * 0.2)},${r(t + 16)} ${r(-w * 0.5)},${r(t + 14)}Q${r(-w * 0.85)},${r(t + 12)} ${r(-w)},${r(t)}Z" fill="${C.art.pet6}"/>`; }
      else if (SUN) { const t = ny + 8, w = hw * 0.5; pat = `<path d="M${r(-w)},${r(t)}Q${r(-w * 0.9)},${r(t + 22)} 0,${r(t + 24)}Q${r(w * 0.9)},${r(t + 22)} ${r(w)},${r(t)}Q${r(w * 0.6)},${r(t + 4)} ${r(w * 0.55)},${r(t + 8)}Q0,${r(t + 18)} ${r(-w * 0.55)},${r(t + 8)}Q${r(-w * 0.6)},${r(t + 4)} ${r(-w)},${r(t)}Z" fill="${C.art.pet23}"/>`; }
      else if (BPANDA) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${C.art.white}"/><path d="M${r(-W)},${r(ny + 4)}Q0,${r(ny + 12)} ${r(W)},${r(ny + 4)}V${r(ny + 22)}Q0,${r(ny + 30)} ${r(-W)},${r(ny + 22)}Z" fill="${bD}"/>` + [-1, 1].map((sd) => `<ellipse cx="${r(sd * (eX + 1))}" cy="${r(fy + 2)}" rx="8" ry="10.5" transform="rotate(${sd * 28} ${r(sd * (eX + 1))} ${r(fy + 2)})" fill="${bD}"/>`).join('');
      else if (RPAN) pat = `<ellipse cx="0" cy="${r(-20 * sy)}" rx="${r(hw * 0.8)}" ry="${r(22 * sy)}" fill="${bD}" opacity=".85"/>` + [-1, 1].map((sd) => `<ellipse cx="${r(sd * (eX + 4))}" cy="${r(fy - 9)}" rx="5" ry="3" fill="${C.art.white}"/><path d="M${r(sd * (eX + 2))},${r(fy + 4)}Q${r(sd * (eX + 3))},${r(fy + 14)} ${r(sd * (eX - 2))},${r(fy + 22)}" fill="none" stroke="${dk(c[1], 0.3)}" stroke-width="4" stroke-linecap="round"/><ellipse cx="${r(sd * hhw * 0.8)}" cy="${r(fy + 10)}" rx="8" ry="7" fill="${C.art.white}"/>`).join('');
      else if (SPEC) pat = [-1, 1].map((sd) => `<path d="M${r(sd * (eX + 8))},${r(fy - 4)}Q${r(sd * eX)},${r(fy - 13)} ${r(sd * (eX - 7))},${r(fy - 4)}Q${r(sd * (eX - 4))},${r(fy + 8)} ${r(sd * 6)},${r(fy + 14)}" fill="none" stroke="${C.art.pet3}" stroke-width="3.6" stroke-linecap="round"/>`).join('') + `<path d="M${r(-hhw * 0.4)},${r(ny + 4)}Q0,${r(ny + 16)} ${r(hhw * 0.4)},${r(ny + 4)}" fill="none" stroke="${C.art.pet3}" stroke-width="5" stroke-linecap="round" opacity=".9"/>`;
      else if (GRIZ) pat = `<ellipse cx="0" cy="${r(top + 10)}" rx="${r(hw * 1.1)}" ry="14" fill="${c[3]}" opacity=".35"/>`;
      else if (POLAR) pat = `<rect x="${r(-W)}" y="${r(top - 12)}" width="${r(W * 2)}" height="${r(-top + 14)}" fill="${C.art.white}" opacity=".92"/><ellipse cx="0" cy="${r(-24 * sy)}" rx="${r(hw * 0.7)}" ry="${r(26 * sy)}" fill="${C.art.pet6}" opacity=".7"/>`;
      else if (TEDDY) { const sc = dk(c[1], 0.4); pat = `<ellipse cx="0" cy="${r(-22 * sy)}" rx="${r(hw * 0.46)}" ry="${r(20 * sy)}" fill="${c[3]}" stroke="${sc}" stroke-width="1.2" stroke-dasharray="2.5 2.5"/><path d="M0,${r(top + 2)}V${r(fy - 10)}M0,${r(ny + 4)}V${r(-42 * sy)}" stroke="${sc}" stroke-width="1.2" stroke-dasharray="2.5 2.5"/><path d="M${r(-hw * 0.62)},${r(-24 * sy)}l7,-1l1,7l-7,1Z" fill="${c[3]}" stroke="${sc}" stroke-width="1" stroke-dasharray="2 1.6"/>`; }
    }
    if (wc) {
      /** 斑點散布（避開眼睛與口鼻；固定亂數） */
      const spots = (n: number, seedN: number, f: (x: number, y: number, k: number) => string, y0 = top + 4) => { let o = ''; for (let i = 0; i < n; i++) { const x = (cR(seedN + i * 3) - 0.5) * hw * 2.1, y = y0 + cR(seedN + i * 3 + 1) * (-4 - y0); if (Math.abs(x) > halfAt(y) - 2) continue; if (Math.abs(Math.abs(x) - eX) < 10 && Math.abs(y - fy) < 9) continue; if (Math.abs(x) < 12 && y > fy - 4 && y < ny + 4) continue; o += f(x, y, i); } return o; };
      /** 身體兩側固定位置（避開白肚） */
      const side = (f: (x: number, y: number, k: number) => string) => [-1, 1].map((sd) => [[-48, 0.62], [-40, 0.86], [-32, 0.58], [-24, 0.84], [-16, 0.6], [-9, 0.86]].map(([y, fx], k) => { const yy = y * sy + (sd > 0 ? 3 : 0); return f(sd * halfAt(yy) * fx, yy, k * 2 + (sd > 0 ? 1 : 0)); }).join('')).join('');
      const muzzleW = `<ellipse cx="0" cy="${r(fy + 15)}" rx="${r(hhw * 0.5)}" ry="11" fill="${C.art.white}" opacity=".9"/>`, bellyW = `<ellipse cx="0" cy="-12" rx="${r(hw * 0.42)}" ry="18" fill="${C.art.white}" opacity=".85"/>`;
      if (LEO) pat = bellyW + muzzleW + spots(36, 401, (x, y, k) => `<ellipse cx="${r(x)}" cy="${r(y)}" rx="${r(2.6 + cR(k) * 1.4)}" ry="${r(1.8 + cR(k + 1))}" fill="${wD}" opacity=".85"/>`, ny) + [-1, 1].map((sd) => [0, 6].map((dy) => `<path d="M${r(sd * (hhw + 1))},${r(fy + 3 + dy)}q${-sd * 6},-2 ${-sd * 11},1" fill="none" stroke="${wD}" stroke-width="2" stroke-linecap="round" opacity=".8"/>`).join('')).join('');
      else if (CHEE) pat = bellyW + muzzleW + spots(60, 431, (x, y) => `<circle cx="${r(x)}" cy="${r(y)}" r="1.8" fill="${INK}" opacity=".85"/>`) + [-1, 1].map((sd) => `<path d="M${r(sd * (eX - 4))},${r(fy + 4)}Q${r(sd * (eX - 2))},${r(fy + 12)} ${r(sd * 7)},${r(fy + 18)}" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`).join('');
      /* 老虎正面（與側面一致）：白肚、白吻、白頰、眼上白斑；身上條紋從兩側輪廓往肚子中心伸（寬度略有差異、往內收細的線條，長度到白肚前）；
         額頭是以臉中心為圓心的同心弧（斷成數段，看起來像圓環），臉頰兩道橫紋 */
      else if (TIGER) { const tl = (x0: number, y0: number, x1: number, y1: number, W: number, bend: number) => { const N = 10, A: string[] = [], B: string[] = [], dx = x1 - x0, dy = y1 - y0, m = Math.hypot(dx, dy) || 1, nx = -dy / m, ny2 = dx / m;
          for (let k = 0; k <= N; k++) { const v = k / N, w = W * (1 - 0.55 * v * v) + 0.1, bb = bend * 4 * v * (1 - v), px = x0 + dx * v + nx * bb, py = y0 + dy * v + ny2 * bb; A.push(`${r(px + nx * w)},${r(py + ny2 * w)}`); B.push(`${r(px - nx * w)},${r(py - ny2 * w)}`); }
          return `<path d="M${A.join('L')}L${B.reverse().join('L')}Z" fill="${INK}" opacity=".88"/>`; };
        const arcs = [[0.62, [[238, 262], [278, 302]]], [0.8, [[226, 252], [262, 278], [288, 314]]], [0.96, [[232, 258], [282, 308]]]] as [number, number[][]][], acx = 0, acy = fy + 2, aR = acy - top;
        pat = bellyW + muzzleW + [-1, 1].map((sd) => `<ellipse cx="${r(sd * hhw * 0.72)}" cy="${r(fy + 10)}" rx="10" ry="8" fill="${C.art.white}" opacity=".9"/><ellipse cx="${r(sd * (eX + 3))}" cy="${r(fy - 9)}" rx="5" ry="2.6" fill="${C.art.white}" opacity=".9"/>`
          + [0, 6].map((dy) => tl(sd * (hhw + 2), fy + 4 + dy, sd * (hhw - 11), fy + 6 + dy, 1.3, -1.5)).join('')
          + [-56, -47, -38, -29, -20].map((y, k) => { const yy = y * sy + (sd > 0 ? 2 : 0), x0 = sd * (halfAt(yy) + 3), ex2 = sd * hw * 0.42 * 0.85, ey = -12, f2 = (k % 2 ? 0.62 : 0.78) * (0.92 + cR(611 + k * 2 + (sd > 0 ? 1 : 0)) * 0.12), W = 1.9 * (0.85 + cR(631 + k + (sd > 0 ? 7 : 0)) * 0.3);
            return tl(x0, yy, x0 + (ex2 - x0) * f2, yy + (ey - yy) * f2 * 0.35, W, sd * (cR(651 + k) - 0.5) * 4); }).join('')).join('')
          + arcs.map(([rf, segs]) => segs.map(([a0, a1]) => { const R2 = aR * rf, P = (t: number) => [acx + Math.cos((t * Math.PI) / 180) * R2 * 1.15, acy + Math.sin((t * Math.PI) / 180) * R2]; const [x1, y1] = P(a0), [x2, y2] = P(a1); return `<path d="M${r(x1)},${r(y1)}A${r(R2 * 1.15)} ${r(R2)} 0 0 1 ${r(x2)},${r(y2)}" fill="none" stroke="${INK}" stroke-width="${rf > 0.9 ? 2.2 : rf > 0.7 ? 2.4 : 1.9}" stroke-linecap="round"/>`; }).join('')).join(''); }
      else if (LYNX) pat = bellyW + muzzleW + spots(18, 461, (x, y) => `<circle cx="${r(x)}" cy="${r(y)}" r="1.4" fill="${wD}" opacity=".6"/>`, ny) + [-1, 1].map((sd) => [0, 5].map((dy) => `<path d="M${r(sd * (hhw - 2))},${r(fy + 8 + dy)}q${-sd * 4},0 ${-sd * 8},2" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>`).join('')).join('');
      else if (PANTH) pat = bellyW + muzzleW + side((x, y, k) => { const rr = 3.4 + cR(k + 2) * 1.2; return `<circle cx="${r(x)}" cy="${r(y)}" r="${r(rr)}" fill="${dk(c[1], 0.22)}"/><circle cx="${r(x)}" cy="${r(y)}" r="${r(rr)}" fill="none" stroke="${INK}" stroke-width="1.8" stroke-dasharray="${r(rr * 1.4)} ${r(rr * 0.7)}" opacity=".85"/>`; }) + spots(14, 521, (x, y) => `<circle cx="${r(x)}" cy="${r(y)}" r="1.3" fill="${INK}" opacity=".8"/>`, top + 4).slice(0, 2000);
      else if (PUMA) pat = bellyW + muzzleW + [-1, 1].map((sd) => `<path d="M${r(sd * 8)},${r(fy + 10)}Q${r(sd * 12)},${r(fy + 13)} ${r(sd * 11)},${r(fy + 18)}" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" opacity=".7"/>`).join('');
      else if (LIONW) pat = `<ellipse cx="0" cy="-12" rx="${r(hw * 0.42)}" ry="18" fill="${c[3]}" opacity=".6"/>` + muzzleW;
      else if (CLOUD) pat = bellyW + muzzleW + side((x, y, k) => { if (k % 4 > 1) return ''; const w = 7 + cR(k) * 3, h = 5 + cR(k + 1) * 2; return `<path d="M${r(x - w)},${r(y)}Q${r(x - w * 0.7)},${r(y - h)} ${r(x)},${r(y - h * 0.9)}Q${r(x + w * 0.8)},${r(y - h)} ${r(x + w)},${r(y)}Q${r(x + w * 0.6)},${r(y + h)} ${r(x)},${r(y + h * 0.8)}Q${r(x - w * 0.7)},${r(y + h)} ${r(x - w)},${r(y)}Z" fill="${dk(c[1], 0.25)}" stroke="${INK}" stroke-width="1.8" opacity=".85"/>`; }) + spots(16, 571, (x, y) => `<circle cx="${r(x)}" cy="${r(y)}" r="1.4" fill="${INK}" opacity=".8"/>`, top + 4).slice(0, 2000);
    }
    if (rb) pat += [-1, 1].map((sd) => `<path d="M${r(sd * hw * 0.8)},${r(-37 * sy)}Q${r(sd * hw * 0.36)},${r(-30 * sy)} ${r(sd * hw * 0.44)},-5" fill="none" stroke="${c[2]}" stroke-width="1.6" stroke-linecap="round" opacity=".45"/>`).join('');
  }

  let dirt = '';
  if (s.clean < 60) {
    const n = Math.ceil((60 - s.clean) / 12);
    [[-0.6, 0.3], [0.5, 0.2], [0.2, 0.62], [-0.3, 0.12], [0.7, 0.55]].slice(0, n).forEach(([a, b], i) => (dirt += `<circle cx="${r(a * hw)}" cy="${r(b * top)}" r="${3 + (i % 3)}" fill="${C.art.pet7}" opacity=".5"/>`));
    if (s.clean < 30) dirt += `<ellipse cx="${r(-hw * 0.35)}" cy="-14" rx="12" ry="6" fill="${C.art.pet7}" opacity=".3"/>`;
  }
  const furLines = p.fur === 'smooth' ? '' : [-1, 1].map((sd) => [0.42, 0.62, 0.8].map((b, i) => { const y = r(top * b), x = r(sd * (halfAt(y) - 5 - i)); return `<path d="M${x},${y}q${-sd * 5},2 ${-sd * 8},6" fill="none" stroke="${c[2]}" stroke-width="1.4" stroke-linecap="round" opacity=".45"/>`; }).join('')).join('');
  const shade = `<ellipse cx="0" cy="${r(top * 0.15)}" rx="${r(hw * 1.1)}" ry="${r(-top * 0.22)}" fill="${c[2]}" opacity=".18"/>` + [-1, 1].map((sd) => `<ellipse cx="${r(sd * hw * 0.74)}" cy="-24" rx="9" ry="5" fill="${c[2]}" opacity=".3"/>`).join('') + `<ellipse cx="${r(-hw * 0.2)}" cy="${r(top * 0.8)}" rx="${r(hw * 0.55)}" ry="${r(-top * 0.14)}" fill="${C.art.white}" opacity=".18"/>`;
  let mark = '';
  if (LEO) mark = [-1, 1].map((sd) => `<path d="M${sd * 4},${fy - 10}Q${sd * 6},${r((fy + top) / 2)} ${sd * 3},${top + 6}" fill="none" stroke="${C.art.white}" stroke-width="3" stroke-linecap="round" opacity=".85"/><path d="M${sd * 10},${fy - 11}Q${sd * 14},${r((fy + top) / 2)} ${sd * 12},${top + 9}" fill="none" stroke="${OL}" stroke-width="2" stroke-linecap="round" opacity=".45"/>`).join('');
  else if (mg) {
    const hood = (y1: number, col = mgD) => `<path d="M${r(-hw * 1.3)},${top - 6}H${r(hw * 1.3)}V${r(y1)}Q0,${r(y1 + 12)} ${r(-hw * 1.3)},${r(y1)}Z" fill="${col}"/>`;
    const cap = (y1: number) => `<path d="M${r(-hw * 1.3)},${top - 6}H${r(hw * 1.3)}V${r(y1)}Q0,${r(y1 - 6)} ${r(-hw * 1.3)},${r(y1)}Z" fill="${mgD}"/>`;
    const fw = (col: string, extra: (sd: number) => string = () => '') => [-1, 1].map((sd) => { const y0 = r(-62 * sy), y1 = -4; return `<path d="M${r(sd * hw * 1.4)},${y0 - 6}L${r(sd * hw * 0.66)},${y0}Q${r(sd * hw * 0.36)},${r(y0 * 0.5)} ${r(sd * hw * 0.52)},${y1}L${r(sd * hw * 1.4)},${y1}Z" fill="${col}" stroke="${OL}" stroke-width="1.6"/>` + extra(sd); }).join('');
    const wTips = (col: string) => (sd: number) => [-30, -21, -12].map((yy, k) => `<ellipse cx="${r(sd * hw * (0.6 + k * 0.03))}" cy="${r(yy * sy)}" rx="4.5" ry="2.6" transform="rotate(${sd * -25} ${r(sd * hw * (0.6 + k * 0.03))} ${r(yy * sy)})" fill="${col}"/>`).join('');
    const wing2 = TWBM || RBBM ? fw(c[2], wTips(C.art.white)) : AZUR ? fw(C.palettes[8][0], wTips(C.palettes[8][2])) : PICA ? fw(INK, (sd) => `<path d="M${r(sd * hw * 0.62)},${r(-60 * sy)}Q${r(sd * hw * 0.42)},${r(-46 * sy)} ${r(sd * hw * 0.48)},${r(-32 * sy)}L${r(sd * hw * 1.2)},${r(-30 * sy)}V${r(-62 * sy)}Z" fill="${C.art.white}"/><path d="M${r(sd * hw * 0.52)},${r(-20 * sy)}L${r(sd * hw * 1.2)},${r(-20 * sy)}" stroke="${C.palettes[8][0]}" stroke-width="5" opacity=".8"/>`) : JAY ? fw(c[2], (sd) => `<path d="M${r(sd * hw * 0.6)},${r(-54 * sy)}L${r(sd * hw * 1.2)},${r(-54 * sy)}V${r(-40 * sy)}L${r(sd * hw * 0.5)},${r(-40 * sy)}Z" fill="${C.palettes[8][0]}"/>` + [0.66, 0.8, 0.94, 1.08].map((fx) => `<path d="M${r(sd * hw * fx)},${r(-53 * sy)}V${r(-41 * sy)}" stroke="${INK}" stroke-width="1.1" opacity=".8"/><path d="M${r(sd * hw * (fx + 0.06))},${r(-53 * sy)}V${r(-41 * sy)}" stroke="${C.palettes[8][2]}" stroke-width="1.1" opacity=".9"/>`).join('') + `<path d="M${r(sd * hw * 0.52)},${r(-38 * sy)}L${r(sd * hw * 1.2)},${r(-38 * sy)}V${r(-30 * sy)}L${r(sd * hw * 0.5)},${r(-30 * sy)}Z" fill="${C.art.white}"/><path d="M${r(sd * hw * 0.52)},${r(-28 * sy)}L${r(sd * hw * 1.2)},${r(-28 * sy)}V-4L${r(sd * hw * 0.52)},-4Z" fill="${INK}"/>`) : GRNM ? fw(C.art.pet14, wTips(C.art.white)) : NUTC ? fw(dk(c[1], 0.4), wTips(C.art.white)) : fw(INK, (sd) => `<path d="M${r(sd * hw * 0.55)},${r(-34 * sy)}L${r(sd * hw * 1.2)},${r(-34 * sy)}V${r(-24 * sy)}L${r(sd * hw * 0.52)},${r(-24 * sy)}Z" fill="${C.art.white}"/>`);
    if (TWBM) mark = hood(ny + 2);
    else if (RBBM) mark = hood(ny + 2) + `<path d="M${r(-hhw * 0.4)},${top - 4}Q0,${top - 8} ${r(hhw * 0.4)},${top - 4}Q${r(hhw * 0.3)},${r(fy - 12)} 0,${r(fy - 9)}Q${r(-hhw * 0.3)},${r(fy - 12)} ${r(-hhw * 0.4)},${top - 4}Z" fill="${C.art.white}" opacity=".95"/>`;
    else if (PICA) mark = hood(ny + 16) + `<ellipse cx="0" cy="${r(-14 * sy)}" rx="${r(hw * 0.62)}" ry="${r(22 * sy)}" fill="${C.art.white}"/>`;
    else if (AZUR) mark = cap(fy + 9) + `<ellipse cx="0" cy="${r(ny + 4)}" rx="${r(hhw * 0.6)}" ry="12" fill="${C.art.white}"/>`;
    else if (NUTC) mark = cap(fy - 6) + Array.from({ length: 34 }, (_, i) => { const x = (brR(511 + i * 3) - 0.5) * hw * 1.9, y = fy + 4 + brR(512 + i * 3) * (-8 - fy); if (Math.abs(x) > halfAt(y) - 3 || (Math.abs(x) < 12 && y < fy + 20)) return ''; return `<ellipse cx="${r(x)}" cy="${r(y)}" rx="2.4" ry="3" fill="${C.art.white}" opacity=".92"/>`; }).join('');
    else if (JAY) mark = `<ellipse cx="0" cy="${r(top + 10)}" rx="${r(hhw * 0.75)}" ry="14" fill="${C.art.white}" opacity=".85"/>` + [-0.36, -0.12, 0.12, 0.36].map((a, k) => `<path d="M${r(a * hhw)},${top + 4 + (k % 2) * 2}v4" stroke="${dk(c[1], 0.55)}" stroke-width="1.5" stroke-linecap="round"/>`).join('') + `<ellipse cx="0" cy="${r(ny + 2)}" rx="${r(hhw * 0.5)}" ry="11" fill="${C.art.white}"/>` + [-1, 1].map((sd) => `<path d="M${r(sd * 10)},${r(fy + 12)}Q${r(sd * 14.5)},${r(fy + 14)} ${r(sd * 16.5)},${r(fy + 22)}Q${r(sd * 11.5)},${r(fy + 19)} ${r(sd * 10)},${r(fy + 12)}Z" fill="${INK}" stroke="${INK}" stroke-width="2" stroke-linejoin="round" opacity=".72"/>`).join('');
    else if (GRNM) mark = `<path d="M${r(-hw * 1.3)},${r(fy - 7)}Q0,${r(fy - 4)} ${r(hw * 1.3)},${r(fy - 7)}V${r(fy + 8)}Q0,${r(fy + 12)} ${r(-hw * 1.3)},${r(fy + 8)}Z" fill="${INK}" opacity=".9"/><ellipse cx="0" cy="${r(ny + 6)}" rx="${r(hhw * 0.55)}" ry="12" fill="${c[3]}" opacity=".7"/>`;
    else if (TREE) mark = `<path d="M${r(-hw * 1.3)},${top - 6}H${r(hw * 1.3)}V${r(fy - 10)}Q0,${r(fy - 16)} ${r(-hw * 1.3)},${r(fy - 10)}Z" fill="${C.art.white}" opacity=".5"/><ellipse cx="0" cy="${r(fy + 8)}" rx="${r(hhw * 0.82)}" ry="${r(19)}" fill="${INK}" opacity=".88"/>`;
    const fDet = [-1, 1].map((sd) => [0.86, 1.02].map((fx) => `<path d="M${r(sd * hw * fx)},${r(-56 * sy)}Q${r(sd * hw * (fx - 0.12))},${r(-34 * sy)} ${r(sd * hw * (fx - 0.06))},-8" fill="none" stroke="${OL}" stroke-width="1" opacity=".4"/>`).join('')).join('')
      + [[-8, -40], [8, -40], [0, -32], [-10, -26], [10, -26], [0, -18]].map(([x, y]) => `<path d="M${r(x - 3)},${r(y * sy)}q3,3 6,0" fill="none" stroke="${dk(PICA && y > -30 ? C.art.white : c[1], 0.25)}" stroke-width="1" opacity=".5"/>`).join('');
    mark = wing2 + fDet + mark;
  }
  else if (DOG && breed === 'belly') mark = `<ellipse cx="0" cy="${r(ny + 18)}" rx="${r(hhw * 0.55)}" ry="18" fill="${C.art.white}" opacity=".75"/>`;
  else if (MAC) {
    const fw = hhw * 0.95, ex0 = Math.min(18, hhw * 0.5);
    const face = (w: number, t: number, b: number, col: string) => `<path d="M0,${r(fy + b)}C${r(-w)},${r(fy + b - 2)} ${r(-w * 1.05)},${r(fy - t + 4)} ${r(-w * 0.5)},${r(fy - t + 1)}C${r(-w * 0.2)},${r(fy - t)} 0,${r(fy - t + 5)} 0,${r(fy - t + 7)}C0,${r(fy - t + 5)} ${r(w * 0.2)},${r(fy - t)} ${r(w * 0.5)},${r(fy - t + 1)}C${r(w * 1.05)},${r(fy - t + 4)} ${r(w)},${r(fy + b - 2)} 0,${r(fy + b)}Z" fill="${col}" stroke="${dk(col, 0.2)}" stroke-width="1.2"/>`;
    const cap = (col: string, y = fy - 6) => `<path d="M${r(-hw - 6)},${y}Q${r(-hhw * 0.5)},${fy - 30} 0,${fy - 20}Q${r(hhw * 0.5)},${fy - 30} ${r(hw + 6)},${y}V${top - 6}H${r(-hw - 6)}Z" fill="${col}"/>`;
    const hair = (col: string) => [-0.5, -0.2, 0.15, 0.45].map((a) => `<path d="M${r(a * hhw)},${top + 6}q${r(a * 6)},10 ${r(a * 4)},${r((fy - 22 - top) * 0.8)}" fill="none" stroke="${col}" stroke-width="1.4" stroke-linecap="round" opacity=".5"/>`).join('');
    const strands = (col: string) => [-0.7, -0.45, -0.2, 0.2, 0.45, 0.7].map((a, k) => `<path d="M${r(a * hw)},${r(ny + 8 + (k % 2) * 6)}q${r(a * 4)},14 ${r(a * 2)},${26 + (k % 3) * 4}" fill="none" stroke="${col}" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>`).join('');
    if (TWM) mark = cap(dk(c[1], 0.15)) + hair(dk(c[2], 0.2)) + face(fw, 20, 30, mFace);
    else if (JPM) mark = cap(dk(c[1], 0.08)) + hair(c[2]) + face(fw * 1.02, 21, 32, c[3]) + face(fw * 0.76, 15, 27, mFace);
    else if (LEM) mark = `<ellipse cx="0" cy="${r(ny + 28)}" rx="${r(hw * 0.6)}" ry="26" fill="${C.art.white}" opacity=".7"/>` + face(fw * 1.04, 22, 32, C.art.white) + `<path d="M${r(-hhw * 0.35)},${top - 4}H${r(hhw * 0.35)}L0,${r(fy - 4)}Z" fill="${dk(c[1], 0.35)}"/>`
      + [-1, 1].map((sd) => `<ellipse cx="${r(sd * ex0)}" cy="${fy + 1}" rx="9.5" ry="7.5" transform="rotate(${sd * -28} ${r(sd * ex0)} ${fy + 1})" fill="${INK}"/>`).join('') + `<path d="M-6,${fy + 8}Q0,${fy + 4} 6,${fy + 8}L4,${fy + 20}Q0,${fy + 24} -4,${fy + 20}Z" fill="${dk(c[1], 0.5)}"/>`;
    else if (GSM) mark = `<ellipse cx="0" cy="${r(ny + 24)}" rx="${r(hw * 0.62)}" ry="28" fill="${c[3]}" opacity=".75"/>` + strands(c[2]) + cap(dk(c[1], 0.55), fy - 14) + face(fw * 1.0, 18, 32, c[3]) + face(fw * 0.66, 13, 25, mFace);
    else if (ORG) mark = strands(c[2]) + hair(c[2]) + face(fw * 0.88, 17, 31, mFace) + [-1, 1].map((sd) => `<ellipse cx="${r(sd * ex0)}" cy="${fy}" rx="7" ry="6" fill="${C.art.white}" opacity=".18"/>`).join('');
    else if (CHP) mark = face(fw * 1.04, 21, 31, mFace) + `<path d="M${r(-fw * 0.78)},${fy - 6}Q${r(-ex0)},${fy - 14} 0,${fy - 8}Q${r(ex0)},${fy - 14} ${r(fw * 0.78)},${fy - 6}" fill="none" stroke="${dk(mFace, 0.25)}" stroke-width="2.4" stroke-linecap="round"/>`;
    else if (SQM) mark = face(fw * 1.02, 21, 31, C.art.white) + `<path d="M${r(-hw - 6)},${r(fy - 12)}Q${r(-ex0)},${fy - 22} 0,${fy - 6}Q${r(ex0)},${fy - 22} ${r(hw + 6)},${r(fy - 12)}V${top - 6}H${r(-hw - 6)}Z" fill="${C.palettes[4][1]}"/>` + `<ellipse cx="0" cy="${fy + 16}" rx="9" ry="10" fill="${dk(c[1], 0.6)}"/>`;
    else if (GIB) mark = face(fw * 1.02, 22, 33, C.art.white) + face(fw * 0.8, 17, 27, mFace);
    } else if (DEER) {
    /** 鹿的花色：梅花鹿兩側成排白點、白尾鹿白喉白眼圈、山羌額頭黑 V 線與眼下腺、馴鹿白頸鬃、駝鹿垂肉、水鹿深色頸鬃 */
    const exD = Math.min(18, hhw * 0.5), bellyL = (col: string, o = 0.8) => `<ellipse cx="0" cy="${r(-14 * sy)}" rx="${r(hw * 0.5)}" ry="${r(20 * sy)}" fill="${col}" opacity="${o}"/>`;
    const chin = (col: string, w = 0.42, h = 9) => `<ellipse cx="0" cy="${r(ny + 1)}" rx="${r(hhw * w)}" ry="${h}" fill="${col}"/>`;
    const ruff = (col: string, y0: number, n: number, len: number) => { let d = `M${r(-halfAt(y0) - 4)},${r(y0 - 6)}`; for (let i = 0; i <= n; i++) { const x = -halfAt(y0) * 0.9 + (i / n) * halfAt(y0) * 1.8; d += `L${r(x - 3)},${r(y0 + len * (i % 2 ? 1 : 0.7))}L${r(x + 3)},${r(y0 + 2)}`; } return `<path d="${d}L${r(halfAt(y0) + 4)},${r(y0 - 6)}V${r(y0 - 20)}H${r(-halfAt(y0) - 4)}Z" fill="${col}"/>`; };
    if (SIKA) mark = bellyL(c[3], 0.6) + chin(C.art.white) + [-1, 1].map((sd) => [[-56, 0.72, 3.4], [-46, 0.84, 3.8], [-36, 0.88, 4], [-26, 0.86, 4], [-16, 0.8, 3.6], [-50, 0.52, 3], [-40, 0.62, 3.4], [-30, 0.66, 3.4], [-20, 0.62, 3]].map(([y, fx, rr]) => `<circle cx="${r(sd * halfAt(y * sy) * fx)}" cy="${r(y * sy)}" r="${rr}" fill="${C.art.white}" opacity=".92"/>`).join('')).join('') + `<path d="M0,${top}V${r(fy - 12)}" stroke="${dk(c[1], 0.3)}" stroke-width="3" stroke-linecap="round" opacity=".55"/>`;
    else if (WTD) mark = bellyL(C.art.white, 0.85) + `<ellipse cx="0" cy="${r(ny + 6)}" rx="${r(hhw * 0.4)}" ry="9" fill="${C.art.white}"/>` + [-1, 1].map((sd) => `<ellipse cx="${r(sd * exD)}" cy="${fy}" rx="9" ry="8" fill="${C.art.white}" opacity=".9"/>`).join('');
    else if (MUNT) mark = bellyL(c[3], 0.7) + chin(c[3]) + [-1, 1].map((sd) => `<path d="M${r(sd * 4)},${r(fy - 10)}Q${r(sd * 6)},${r(top + 14)} ${r(sd * 12)},${r(top + 2)}" fill="none" stroke="${INK}" stroke-width="3.4" stroke-linecap="round" opacity=".85"/><path d="M${r(sd * (exD - 8))},${r(fy + 6)}l${-sd * 4},6" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`).join('');
    else if (REIN) mark = ruff(C.art.white, ny + 8, 7, 22) + `<path d="M${r(-hhw)},${top - 4}H${r(hhw)}V${r(fy - 8)}Q0,${r(fy - 2)} ${r(-hhw)},${r(fy - 8)}Z" fill="${c[2]}" opacity=".35"/>` + chin(c[3], 0.4, 8);
    else if (MOOSE) mark = `<path d="M-5,${r(ny + 2)}Q-8,${r(ny + 12)} 0,${r(ny + 16)}Q8,${r(ny + 12)} 5,${r(ny + 2)}Z" fill="${dk(c[1], 0.3)}" stroke="${OL}" stroke-width="1.4"/>` + bellyL(dk(c[1], 0.2), 0.5);
    else if (SAMB) mark = ruff(dk(c[1], 0.3), ny + 2, 9, 18) + chin(c[3], 0.36, 7) + [-1, 1].map((sd) => `<ellipse cx="${r(sd * exD)}" cy="${fy}" rx="8.5" ry="7.5" fill="${c[3]}" opacity=".45"/>`).join('');
  } else if (PANG) {
    for (let yy = -2, row = 0; yy > top - 16; yy -= 12 * pgS, row++) for (let xx = -hw - 12 + (row % 2) * 11 * pgS; xx < hw + 12; xx += 22 * pgS) mark += `<g transform="translate(${r(xx)},${r(yy)}) scale(${pgS})"><path d="${pgShape}" fill="${row % 2 ? pgC : dk(pgC, 0.06)}" stroke="${OL}" stroke-width="${r(1.5 / pgS)}"/>${PPHI ? `<path d="M-9.5,-1Q0,6 9.5,-1" fill="none" stroke="${c[3]}" stroke-width="2.2" stroke-linecap="round" opacity=".75"/>` : `<path d="M-6,-6Q0,-1 6,-6" fill="none" stroke="${c[3]}" stroke-width="1.5" stroke-linecap="round" opacity=".55"/>`}${pgHair ? `<path d="M-3,5l-1,4M2.5,4.6l1,4" stroke="${c[3]}" stroke-width="1" stroke-linecap="round" opacity=".8"/>` : ''}</g>`;
    const fw = Math.max(26, hw * 0.56);
    mark += `<ellipse cx="0" cy="-10" rx="${r(hw * 0.5)}" ry="18" fill="${pgFace}" stroke="${OL}" stroke-width="1.6"/><path d="M${r(-hw * 0.3)},-14q${r(hw * 0.3)},5 ${r(hw * 0.6)},0M${r(-hw * 0.25)},-6q${r(hw * 0.25)},4 ${r(hw * 0.5)},0" fill="none" stroke="${c[2]}" stroke-width="1.2" opacity=".45"/>`
      + `<path d="M0,${fy - 22}C${r(fw)},${fy - 22} ${r(fw)},${fy + 6} 6,${fy + 24}Q0,${fy + 31} -6,${fy + 24}C${r(-fw)},${fy + 6} ${r(-fw)},${fy - 22} 0,${fy - 22}Z" fill="${pgFace}" stroke="${OL}" stroke-width="1.8"/>`
      + (PCHN ? [-1, 1].map((sd) => `<ellipse cx="${r(sd * fw * 0.78)}" cy="${fy - 12}" rx="5" ry="6.5" transform="rotate(${sd * 20} ${r(sd * fw * 0.78)} ${fy - 12})" fill="${pgFace}" stroke="${OL}" stroke-width="1.6"/><ellipse cx="${r(sd * fw * 0.78)}" cy="${fy - 11}" rx="2.4" ry="3.6" transform="rotate(${sd * 20} ${r(sd * fw * 0.78)} ${fy - 11})" fill="${dk(pgFace, 0.2)}"/>`).join('') : '');
  }
  const hl = shade + `<ellipse cx="${r(hw * 0.35)}" cy="-4" rx="${r(hw)}" ry="20" fill="${c[2]}" opacity=".3"/>` + (p.fur === 'smooth' ? `<ellipse cx="${r(-hw * 0.38)}" cy="${r(top * 0.72)}" rx="10" ry="6" fill="${C.art.white}" opacity=".8" transform="rotate(-25 ${r(-hw * 0.38)} ${r(top * 0.72)})"/>` : '');
  let fur = '';
  if (p.fur === 'tuft' && !wc && !br && !MAC && !DEER && !rb && !hm && !bd && !rp) fur = `<path d="M-2,${top + 4}c-6,-12 4,-22 11,-15c-7,-2 -10,4 -5,11" fill="${c[1]}" ${stk}/>`;
  // 黃金獵犬長毛：柔軟往下垂的波浪毛束（不是尖刺），身側由上而下層層覆蓋
  if (GOLD) fur = `<path d="M-7,${r(top + 4)}C-5,${r(top - 3)} -1,${r(top - 3)} 0,${r(top + 2)}C1,${r(top - 4)} 6,${r(top - 3)} 7,${r(top + 4)}" fill="none" stroke="${OL}" stroke-width="1.6" stroke-linecap="round"/>`;
  else if (POODLE) { const rx = PRX, ry = PRY; fur = [200, 225, 250, 270, 290, 315, 340].map((deg) => { const t = deg * Math.PI / 180, x = Math.cos(t) * (rx - 4), y = fy - 2 + Math.sin(t) * (ry - 4); return `<path d="M${r(x - 3)},${r(y)}a3,3 0 1,1 3.5,2.6" fill="none" stroke="${c[2]}" stroke-width="1.3" stroke-linecap="round" opacity=".5"/>`; }).join(''); }
  else if (p.fur === 'fluffy') fur = [-1, 1].map((sd) => `<path d="M${r(sd * (halfAt(-52) - 4))},-52l${sd * 10},5l${-sd * 6},5l${sd * 9},5l${-sd * 11},5" fill="${c[1]}" ${stk}/>`).join('') + `<path d="M-10,${top + 3}l4,-9l4,7l4,-9l4,7l4,-8l2,10" fill="${c[1]}" ${stk}/>`;
  const exx = Math.min(18, hhw * 0.5);
  const cheeks = [-1, 1].map((sd) => { const cx = r(sd * Math.min(hhw - 6, Math.max(exx + 11, hhw * 0.68))); return `<ellipse cx="${cx}" cy="${fy + 12}" rx="7" ry="4.5" fill="${C.art.pet8}" opacity="${HAPPY ? 0.72 : F === 'ok' ? 0.45 : F === 'sick' || F === 'down' ? 0 : 0.2}"/>` + (HAPPY ? `<path d="M${r(cx - 4)},${fy + 13}l2,-3M${cx},${fy + 13}l2,-3M${r(cx + 4)},${fy + 13}l2,-3" stroke="${C.art.pet9}" stroke-width="1.1" stroke-linecap="round" opacity=".5"/>` : ''); }).join('');
  // 眼睛比例（擁有者回饋：原本太大）
  const ee = es * (MIX ? 0.6 : 0.74);
  const one = (x: number, mode: string) => {
    const arc = (d: string) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
    if (mode === 'happy') return arc(`M${r(x - 7 * ee)},${fy + 2}Q${x},${r(fy - 7 * ee)} ${r(x + 7 * ee)},${fy + 2}`);
    if (mode === 'closed') return arc(`M${r(x - 7 * ee)},${fy}Q${x},${r(fy + 5 * ee)} ${r(x + 7 * ee)},${fy}`);
    if (mode === 'love') return `<path transform="translate(${x},${fy}) scale(${r(ee * 1.1)})" d="M0,6C-10,-1 -10,-10 -4,-10C-1.5,-10 0,-8 0,-7C0,-8 1.5,-10 4,-10C10,-10 10,-1 0,6Z" fill="${C.art.pet9}" stroke="${INK}" stroke-width="1"/>`;
    if (mode === 'star') return `<path transform="translate(${x},${fy}) scale(${r(ee * 1.15)})" d="M0,-9L2.6,-2.8L9,-2.8L3.8,1.3L5.6,8L0,4L-5.6,8L-3.8,1.3L-9,-2.8L-2.6,-2.8Z" fill="${C.art.pet10}" stroke="${INK}" stroke-width="1"/>`;
    if (mode === 'wow') return `<circle cx="${x}" cy="${fy}" r="${r(10 * ee)}" fill="${C.art.white}" stroke="${INK}" stroke-width="2"/><circle cx="${x}" cy="${fy}" r="${r(3 * ee)}" fill="${INK}"/>`;
    let e: string;
    // 簡單風格（擁有者決定）：實心黑眼＋一個小亮點，不畫睫毛、眼皮、多重反光
    if (GOLD && p.eyes !== 'bean') e = `<ellipse cx="${x}" cy="${r(fy + 0.5)}" rx="${r(8.2 * ee)}" ry="${r(6.4 * ee)}" fill="${dk(c[1], 0.32)}" opacity=".55"/><path d="M${r(x - 6.2 * ee)},${r(fy + 0.5)}C${r(x - 5 * ee)},${r(fy - 8 * ee)} ${r(x + 5 * ee)},${r(fy - 8 * ee)} ${r(x + 6.2 * ee)},${r(fy + 0.5)}C${r(x + 4 * ee)},${r(fy + 6 * ee)} ${r(x - 4 * ee)},${r(fy + 6 * ee)} ${r(x - 6.2 * ee)},${r(fy + 0.5)}Z" fill="${INK}"/><circle cx="${r(x + 2 * ee)}" cy="${r(fy - 2.2 * ee)}" r="${r(1.9 * ee)}" fill="${C.art.white}"/><path d="M${r(x - 7 * ee)},${r(fy - 7 * ee)}Q${x},${r(fy - 11 * ee)} ${r(x + 7 * ee)},${r(fy - 7.5 * ee)}" fill="none" stroke="${c[3]}" stroke-width="2.6" stroke-linecap="round" opacity=".9"/>`;
    else if (HUSKY && p.eyes !== 'bean') e = `<circle cx="${x}" cy="${fy}" r="${r(7 * ee)}" fill="${C.palettes[3][1]}" stroke="${INK}" stroke-width="1.6"/><circle cx="${x}" cy="${fy}" r="${r(3.6 * ee)}" fill="${INK}"/><circle cx="${r(x + 2.2 * ee)}" cy="${r(fy - 2.4 * ee)}" r="${r(1.8 * ee)}" fill="${C.art.white}"/>`;
    else if (OWL && p.eyes !== 'bean') { const ic = SCOPS ? C.art.pet16 : SNOWY ? C.art.pet10 : ''; e = ic ? `<circle cx="${x}" cy="${fy}" r="${r(9.5 * ee)}" fill="${ic}" stroke="${INK}" stroke-width="1.8"/><circle cx="${x}" cy="${fy}" r="${r(5 * ee)}" fill="${INK}"/><circle cx="${r(x + 2.6 * ee)}" cy="${r(fy - 2.8 * ee)}" r="${r(2.2 * ee)}" fill="${C.art.white}"/>` : `<circle cx="${x}" cy="${fy}" r="${r(9 * ee)}" fill="${INK}"/><circle cx="${r(x + 2.8 * ee)}" cy="${r(fy - 3 * ee)}" r="${r(2.6 * ee)}" fill="${C.art.white}"/><circle cx="${r(x - 2.6 * ee)}" cy="${r(fy + 2.8 * ee)}" r="${r(1.2 * ee)}" fill="${C.art.white}"/>`; }
    else if (wc && p.eyes !== 'bean') e = `<circle cx="${x}" cy="${fy}" r="${r(7 * ee)}" fill="${C.art.pet16}" stroke="${INK}" stroke-width="1.8"/><circle cx="${x}" cy="${fy}" r="${r(3.6 * ee)}" fill="${INK}"/><circle cx="${r(x + 2.2 * ee)}" cy="${r(fy - 2.4 * ee)}" r="${r(1.9 * ee)}" fill="${C.art.white}"/><path d="M${r(x + Math.sign(x) * 6.5 * ee)},${r(fy + 1)}l${r(Math.sign(x) * 4 * ee)},${r(-2.5 * ee)}" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>`;
    else if (LEM && p.eyes !== 'bean') e = `<circle cx="${x}" cy="${fy}" r="${r(7 * ee)}" fill="${C.art.pet16}" stroke="${dk(C.art.pet16, 0.4)}" stroke-width="1.4"/><circle cx="${x}" cy="${fy}" r="${r(3.4 * ee)}" fill="${INK}"/><circle cx="${r(x + 2.2 * ee)}" cy="${r(fy - 2.4 * ee)}" r="${r(1.8 * ee)}" fill="${C.art.white}"/>`;
    else if (mg && p.eyes !== 'bean') { const ic = TWBM ? C.art.pet10 : RBBM ? C.art.pet16 : ''; e = `<circle cx="${x}" cy="${fy}" r="${r(7 * ee)}" fill="${ic || INK}" stroke="${ic ? INK : dk(C.art.white, 0.25)}" stroke-width="1.6"/><circle cx="${x}" cy="${fy}" r="${r(3.6 * ee)}" fill="${INK}"/><circle cx="${r(x + 2.2 * ee)}" cy="${r(fy - 2.4 * ee)}" r="${r(1.8 * ee)}" fill="${C.art.white}"/>`; }
    else if (EAGLE && p.eyes !== 'bean') e = `<circle cx="${x}" cy="${fy}" r="${r(7 * ee)}" fill="${FALC ? INK : C.art.pet10}" stroke="${INK}" stroke-width="1.6"/><circle cx="${x}" cy="${fy}" r="${r(3.6 * ee)}" fill="${INK}"/><circle cx="${r(x + 2.2 * ee)}" cy="${r(fy - 2.4 * ee)}" r="${r(1.8 * ee)}" fill="${C.art.white}"/>`;
    else if (HIMA && p.eyes !== 'bean') e = `<circle cx="${x}" cy="${fy}" r="${r(7 * ee)}" fill="${C.art.pet9}" stroke="${INK}" stroke-width="1.6"/><circle cx="${x}" cy="${fy}" r="${r(3.4 * ee)}" fill="${dk(C.art.pet9, 0.5)}"/><circle cx="${r(x + 2.2 * ee)}" cy="${r(fy - 2.4 * ee)}" r="${r(1.8 * ee)}" fill="${C.art.white}"/>`;
    else if (catPoint && p.eyes !== 'bean') e = `<circle cx="${x}" cy="${fy}" r="${r(7 * ee)}" fill="${C.art.pet13}" stroke="${INK}" stroke-width="1.6"/><circle cx="${x}" cy="${fy}" r="${r(3.4 * ee)}" fill="${INK}"/><circle cx="${r(x + 2.2 * ee)}" cy="${r(fy - 2.4 * ee)}" r="${r(1.8 * ee)}" fill="${C.art.white}"/>`;
    else if (p.eyes === 'round') e = `<circle cx="${x}" cy="${fy}" r="${r(7 * ee)}" fill="${INK}"/><circle cx="${r(x + 2.2 * ee)}" cy="${r(fy - 2.4 * ee)}" r="${r(2 * ee)}" fill="${C.art.white}"/>`;
    else if (p.eyes === 'bean') e = `<ellipse cx="${x}" cy="${fy}" rx="${r(4 * ee)}" ry="${r(6 * ee)}" fill="${INK}"/>`;
    else e = `<circle cx="${x}" cy="${fy}" r="${r(7.5 * ee)}" fill="${INK}"/><circle cx="${r(x + 2.4 * ee)}" cy="${r(fy - 2.6 * ee)}" r="${r(2.6 * ee)}" fill="${C.art.white}"/><circle cx="${r(x - 2.4 * ee)}" cy="${r(fy + 2.6 * ee)}" r="${r(1.1 * ee)}" fill="${C.art.white}"/>`;
    if (F === 'down' && mode === 'open') e = `<circle cx="${x}" cy="${fy}" r="${r(9 * ee)}" fill="${C.art.white}" stroke="${INK}" stroke-width="1.2"/><path d="M${x},${fy}m0,-1.2a1.2,1.2 0 1,1 -1.2,1.2a3,3 0 1,1 3,3a5,5 0 1,1 -5,-5a6.5,6.5 0 0,1 6.5,6.5" transform="translate(${x},${fy}) scale(${r(ee * 1.15)}) translate(${-x},${-fy})" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`;
    if (LID) e += `<path d="M${r(x - 11 * ee)},${r(fy - 12 * ee)}H${r(x + 11 * ee)}V${fy - 1}H${r(x - 11 * ee)}Z" fill="${c[1]}"/><path d="M${r(x - 8 * ee)},${fy - 1}H${r(x + 8 * ee)}" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`;
    return e;
  };
  /* 轉身時遠側（左）眼睛變窄 */
  const sxAt = (cx: number, f: number) => ` transform="translate(${r(cx)},0) scale(${r(f)},1) translate(${r(-cx)},0)"`;
  const eyesOf = (m: string) => T ? `<g${sxAt(-exx, 1 - 0.22 * T)}>${one(-exx, m)}</g>${one(exx, m)}` : one(-exx, m) + one(exx, m);
  const eyes = em === 'anim' ? PET_EYE_MODES.map((m) => `<g id="${id}e_${m}"${m === 'open' ? '' : ' style="display:none"'}>${eyesOf(m)}</g>`).join('') : eyesOf(em);
  const my = r(fy + (MIX ? 20 : 15 * 0.85) * es);
  /** 生病：額頭的藍色陰影線＋冷汗；病倒：冷汗；無聊：眼淚；髒：臉頰污漬 */
  const sweatAt = (x: number, y: number) => `<path d="M${r(x)},${r(y)}q-4,6 0,8q4,-2 0,-8Z" fill="${C.art.pet12}" stroke="${C.art.pet13}" stroke-width=".8"/>`;
  const faceFx = (F === 'sick' ? [-6, -2, 2, 6].map((dx) => `<path d="M${r(dx * es)},${r(fy - 26 * ee)}v${r(9 * ee)}" stroke="${C.art.pet13}" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>`).join('') : '')
    + (F === 'sick' || F === 'down' ? sweatAt(exx + 13 * ee, fy - 16 * ee) : '')
    // 無聊：一滴眼淚；髒：臉頰一塊污漬（不加眉毛）
    + (F === 'bored' ? `<path d="M${r(exx + 5 * ee)},${r(fy + 6 * ee)}q-3,5 0,7q3,-2 0,-7Z" fill="${C.art.pet12}" stroke="${C.art.pet13}" stroke-width=".8"/>` : '')
    + (F === 'dirty' ? `<ellipse cx="${r(-exx - 6 * ee)}" cy="${r(fy + 12)}" rx="6" ry="3.5" fill="${C.art.pet7}" opacity=".45"/><circle cx="${r(exx + 9 * ee)}" cy="${r(fy + 15)}" r="2" fill="${C.art.pet7}" opacity=".4"/>` : '');
  let mouth: string;
  if (OMOUTH) mouth = `<ellipse cx="0" cy="${my}" rx="3.5" ry="4.5" fill="${INK}"/>`;
  else {
    const cv = HAPPY ? 6 : F === 'ok' ? 3 : F === 'sleepy' ? 1 : -4;
    if (GOLD && CALM && F !== 'sleepy' && p.mouth !== 'beak') mouth = `<path d="M-12,${my - 3}Q-6,${my + 2} 0,${my}Q6,${my + 2} 12,${my - 3}Q8,${my + 12} 0,${my + 12}Q-8,${my + 12} -12,${my - 3}Z" fill="${C.art.pet14}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/><path d="M-5,${my + 5}Q0,${my + 3} 5,${my + 5}L5,${my + 15}Q0,${my + 20} -5,${my + 15}Z" fill="${C.art.pet15}"/><path d="M0,${my + 6}V${my + 14}" stroke="${dk(C.art.pet15, 0.25)}" stroke-width="1" stroke-linecap="round"/>`;
    else if (p.mouth === 'cat') mouth = `<path d="M-8,${my}q4,${cv} 8,0q4,${cv} 8,0" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>`;
    else if (p.mouth === 'smile') mouth = HAPPY ? `<path d="M-8,${my}Q0,${my + 13} 8,${my}Z" fill="${C.art.pet14}"/><ellipse cx="0" cy="${my + 6}" rx="3.5" ry="2.5" fill="${C.art.pet15}"/>` : `<path d="M-7,${my}Q0,${my + cv} 7,${my}" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>`;
    else mouth = `<path d="M-6,${my - 2}L6,${my - 2}L0,${my + 6}Z" fill="${C.art.pet16}" stroke="${dk(C.art.pet16, 0.3)}" stroke-width="1"/>`;
  }
  const muzzle = MIX ? `<ellipse cx="0" cy="${r(my - 5 * es)}" rx="${r(9 * es)}" ry="${r(14 * es)}" fill="${c[3]}"/>${MIX ? `<path d="M${r(-8 * es)},${r(my - 12 * es)}Q0,${r(my - 15 * es)} ${r(8 * es)},${r(my - 12 * es)}Q${r(9 * es)},${r(my + 4 * es)} 0,${r(my + 6 * es)}Q${r(-9 * es)},${r(my + 4 * es)} ${r(-8 * es)},${r(my - 12 * es)}Z" fill="${mixDark}"/>` : ''}` : DOG ? `<path d="M0,${r(my - 12 * es)}C${r(15 * es)},${r(my - 12 * es)} ${r(17 * es)},${r(my + 8 * es)} 0,${r(my + 9 * es)}C${r(-17 * es)},${r(my + 8 * es)} ${r(-15 * es)},${r(my - 12 * es)} 0,${r(my - 12 * es)}Z" fill="${POODLE || LAB || GOLD ? c[3] : C.art.white}" opacity=".85"/>` + [-1, 1].map((sd) => `<ellipse cx="${r(sd * Math.max(exx + 9, hhw * 0.66))}" cy="${r(fy + 13)}" rx="8" ry="6" fill="${C.art.white}" opacity=".5"/>`).join('')
    : DEER ? (MOOSE ? `<path d="M${r(-15 * es)},${r(my - 14)}C${r(-18 * es)},${r(my + 2)} ${r(-12 * es)},${r(my + 8)} 0,${r(my + 8)}C${r(12 * es)},${r(my + 8)} ${r(18 * es)},${r(my + 2)} ${r(15 * es)},${r(my - 14)}Q0,${r(my - 20)} ${r(-15 * es)},${r(my - 14)}Z" fill="${dk(c[1], 0.15)}" stroke="${OL}" stroke-width="1.6"/>`
      : `<ellipse cx="0" cy="${r(my - 3)}" rx="${r((SAMB ? 14 : 12.5) * es)}" ry="${r(9 * es)}" fill="${WTD ? C.art.white : c[3]}" opacity="${WTD ? 0.95 : 0.85}"/>${WTD ? `<path d="M${r(-11 * es)},${r(my - 9)}Q0,${r(my - 5)} ${r(11 * es)},${r(my - 9)}" fill="none" stroke="${INK}" stroke-width="2" opacity=".35"/>` : ''}`)
    : PANG || LEM || SQM ? '' : MAC ? `<ellipse cx="0" cy="${r(my - 1)}" rx="${r(12 * es)}" ry="${r(8.5 * es)}" fill="${C.art.white}" opacity=".35"/>` : br ? `<ellipse cx="0" cy="${r(my - 3 * es)}" rx="${r(14 * es)}" ry="${r(10.5 * es)}" fill="${TWB || GRIZ ? C.art.pet26 : SUN || SPEC ? C.art.pet3 : BPANDA || RPAN ? C.art.white : POLAR ? C.art.pet6 : c[3]}" stroke="${OL}" stroke-width="1.2" stroke-opacity=".4"/>${TEDDY ? `<path d="M0,${r(my - 3 * es)}V${r(my + 4 * es)}" stroke="${dk(c[1], 0.4)}" stroke-width="1" stroke-dasharray="2 2"/>` : ''}` : H === 'twbear' || p.ears === 'bear' ? `<ellipse cx="0" cy="${r(my - 3)}" rx="${r(13 * es)}" ry="${r(9 * es)}" fill="${H === 'twbear' ? C.art.pet26 : c[3]}" opacity=".85"/>` : '';
  const brow = EAGLE ? [-1, 1].map((sd) => `<path d="M${r(sd * (exx + 9 * es))},${r(fy - 8 * es)}Q${r(sd * exx)},${r(fy - 11 * es)} ${r(sd * (exx - 8 * es))},${r(fy - 5.5 * es)}L${r(sd * (exx - 7 * es))},${r(fy - 8.5 * es)}Q${r(sd * exx)},${r(fy - 14 * es)} ${r(sd * (exx + 9 * es))},${r(fy - 8 * es)}Z" fill="${dk(C.art.white, 0.5)}"/>`).join('') : DOG && !DAL && !LAB && !GOLD ? [-1, 1].map((sd) => `<ellipse cx="${r(sd * (exx - 1))}" cy="${r(fy - (HUSKY ? 13 : MIX ? 8 : 11) * es)}" rx="3.4" ry="2.2" fill="${breed === 'belly' || HUSKY ? C.art.white : c[3]}" stroke="${OL}" stroke-width=".8" opacity=".9"/>`).join('') : MAC && !(LEM || SQM || GIB || CHP) ? [-1, 1].map((sd) => `<path d="M${r(sd * (exx + 9 * es))},${r(fy - 9 * es)}Q${r(sd * exx)},${r(fy - 15 * es)} ${r(sd * (exx - 9 * es))},${r(fy - 10 * es)}" fill="none" stroke="${dk(mFace, 0.25)}" stroke-width="3" stroke-linecap="round"/>`).join('') : '';
  /** 家貓鬍鬚墊：鼻子下方左右兩團蓬起的口鼻，上面有鬍鬚點 */
  const catPad = wc ? (LIONW ? c[3] : C.art.white) : hm ? (PANDA || HMIX || GOLDH || CAMP ? C.art.white : c[3]) : rb ? (HIMA ? rabD : rabWhite || AGOU ? C.art.white : c[3]) : TUX || CALI || CMIX || CLONG ? C.art.white : c[3];
  const catSnout = (cb || rb || hm || wc) && p.mouth !== 'beak' ? [-1, 1].map((sd) => `<ellipse cx="${r(sd * 4.6 * es)}" cy="${r(my - 0.6 * es)}" rx="${r(5.6 * es)}" ry="${r(4.4 * es)}" fill="${catPad}" opacity="${catPad === C.art.white ? 1 : 0.8}"/>` + [[3.2, -2.2], [6, -1.6], [4.6, 0.6]].map(([x, y]) => `<circle cx="${r(sd * x * es)}" cy="${r(my + y * es)}" r=".7" fill="${OL}" opacity=".55"/>`).join('')).join('') : '';
  /** 兔：嘴下兩顆小門牙 */
  const teeth = (rb || hm) && p.mouth !== 'beak' && !OMOUTH ? `<path d="M-2.8,${r(my + 0.5)}H2.8V${r(my + 4.4)}Q2.8,${r(my + 5.4)} 1.8,${r(my + 5.4)}H-1.8Q-2.8,${r(my + 5.4)} -2.8,${r(my + 4.4)}Z" fill="${C.art.white}" stroke="${OL}" stroke-width=".9"/><path d="M0,${r(my + 0.5)}V${r(my + 5.2)}" stroke="${OL}" stroke-width=".8"/>` : '';
  /** 山羌：公的有長出嘴外的小獠牙 */
  const tusk = MUNT && p.mouth !== 'beak' ? [-1, 1].map((sd) => { const L2 = 8; return `<path d="M${r(sd * 5 * es)},${r(my)}Q${r(sd * 6 * es)},${r(my + L2 * 0.6)} ${r(sd * 4 * es)},${r(my + L2)}L${r(sd * 3 * es)},${r(my + 1)}Z" fill="${C.art.white}" stroke="${OL}" stroke-width="1" stroke-linejoin="round"/>`; }).join('') : '';
  const snout = catSnout + teeth + (PANG ? `<path d="M-5,${fy + 6}q5,2 10,0M-4,${fy + 12}q4,2 8,0" fill="none" stroke="${c[2]}" stroke-width="1.1" opacity=".55"/><ellipse cx="0" cy="${fy + 22}" rx="4.2" ry="2.8" fill="${dk(c[2], 0.5)}"/><ellipse cx="-1.2" cy="${fy + 21.2}" rx="1.2" ry=".6" fill="${C.art.white}" opacity=".7"/>` : '');
  if (PANG) {
    const m2 = fy + 27.5;
    mouth = OMOUTH ? `<ellipse cx="0" cy="${m2}" rx="2.2" ry="2.8" fill="${INK}"/>` : `<path d="M-3.5,${m2}q3.5,${CALM ? 2.5 : -2} 7,0" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`;
  }
  const nose = (DOG || br) && p.mouth !== 'beak' ? `<path d="M${r(-5.5 * es)},${r(my - 8 * es)}Q0,${r(my - 10.5 * es)} ${r(5.5 * es)},${r(my - 8 * es)}Q${r(5 * es)},${r(my - 3.5 * es)} 0,${r(my - 3 * es)}Q${r(-5 * es)},${r(my - 3.5 * es)} ${r(-5.5 * es)},${r(my - 8 * es)}Z" fill="${INK}"/><ellipse cx="${r(-2 * es)}" cy="${r(my - 8 * es)}" rx="${r(1.8 * es)}" ry="1" fill="${C.art.white}" opacity=".75"/><path d="M0,${r(my - 3 * es)}V${r(my - 0.5)}" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>`
    : p.mouth === 'beak' || PANG ? '' : cb || rb || hm || wc ? (() => { const E = (v: number) => r(v * es), nc = TIGER || LIONW || PUMA || CHEE || CLOUD || PANTH ? dk(C.art.pet15, 0.45) : HIMA ? dk(rabD, 0.25) : catPoint || (CSOLID && p.color === 7) ? dk(catD, 0.25) : C.art.pet15; return `<path d="M${E(-4.4)},${r(my - 7.4 * es)}Q0,${r(my - 9 * es)} ${E(4.4)},${r(my - 7.4 * es)}Q${E(4.6)},${r(my - 6.2 * es)} ${E(1.2)},${r(my - 3.6 * es)}Q0,${r(my - 2.8 * es)} ${E(-1.2)},${r(my - 3.6 * es)}Q${E(-4.6)},${r(my - 6.2 * es)} ${E(-4.4)},${r(my - 7.4 * es)}Z" fill="${nc}" stroke="${dk(nc, 0.3)}" stroke-width="1" stroke-linejoin="round"/><ellipse cx="${E(-1.6)}" cy="${r(my - 7 * es)}" rx="${E(1.4)}" ry=".8" fill="${C.art.white}" opacity=".7"/><path d="M0,${r(my - 3.2 * es)}V${r(my - 0.3)}" stroke="${INK}" stroke-width="1.4" stroke-linecap="round"/>`; })() : DEER ? (MOOSE ? `<ellipse cx="${r(-6 * es)}" cy="${r(my - 2)}" rx="${r(2.6 * es)}" ry="${r(3.6 * es)}" fill="${INK}" transform="rotate(-20 ${r(-6 * es)} ${r(my - 2)})"/><ellipse cx="${r(6 * es)}" cy="${r(my - 2)}" rx="${r(2.6 * es)}" ry="${r(3.6 * es)}" fill="${INK}" transform="rotate(20 ${r(6 * es)} ${r(my - 2)})"/>`
    : (() => { const nw = (REIN || SAMB || WTD ? 5.2 : 4.4) * es; return `<path d="M${r(-nw)},${r(my - 8)}Q0,${r(my - 10.5)} ${r(nw)},${r(my - 8)}Q${r(nw * 0.9)},${r(my - 3.5)} 0,${r(my - 2.5)}Q${r(-nw * 0.9)},${r(my - 3.5)} ${r(-nw)},${r(my - 8)}Z" fill="${INK}"/><ellipse cx="${r(-nw * 0.35)}" cy="${r(my - 7.6)}" rx="${r(nw * 0.3)}" ry=".8" fill="${C.art.white}" opacity=".6"/>`; })()) : MAC ? (LEM ? `<path d="M-4,${r(my - 8)}H4L0,${r(my - 3.5)}Z" fill="${INK}"/>` : `${GSM ? `<path d="M-4.5,${r(my - 4)}Q0,${r(my - 10)} 4.5,${r(my - 4)}Z" fill="${dk(mFace, 0.15)}"/>` : ''}<ellipse cx="-2.4" cy="${r(my - 5)}" rx="1.4" ry="${GSM ? 1.4 : 1.9}" fill="${ORG || GIB || SQM ? INK : dk(mFace, 0.55)}"/><ellipse cx="2.4" cy="${r(my - 5)}" rx="1.4" ry="${GSM ? 1.4 : 1.9}" fill="${ORG || GIB || SQM ? INK : dk(mFace, 0.55)}"/>`) : `<path d="M${r(-3.6 * es)},${r(my - 6.5)}Q0,${r(my - 8.5)} ${r(3.6 * es)},${r(my - 6.5)}Q${r(1.4 * es)},${r(my - 2.4)} 0,${r(my - 2.2)}Q${r(-1.4 * es)},${r(my - 2.4)} ${r(-3.6 * es)},${r(my - 6.5)}Z" fill="${dk(c[2], 0.5)}"/><ellipse cx="${r(-1 * es)}" cy="${r(my - 6.3)}" rx="${r(1.2 * es)}" ry=".7" fill="${C.art.white}" opacity=".7"/>`;
  /** 寵物鳥的嘴：文鳥粗圓錐紅嘴、金絲雀小尖嘴、鸚鵡類是往下勾的鉤嘴（張嘴時下嘴喙打開、露出舌頭） */
  const birdBeak = (open: boolean) => { const E = (v: number) => r(v * es), y = (v: number) => r(my + v * es), col = BALD ? C.art.pet10 : EAGLE ? dk(C.art.white, 0.6) : OWL ? (SNOWY || SCOPS ? dk(C.art.white, 0.35) : C.art.pet6) : JAVA ? C.art.pet9 : CANA ? C.art.pet16 : COCK ? dk(C.art.white, 0.55) : TIEL ? dk(C.art.white, 0.4) : QUAK ? C.art.pet6 : C.art.pet3, sk = `stroke="${dk(col, 0.35)}" stroke-width="1.3" stroke-linejoin="round"`;
    const low = open ? `<path d="M${E(-3.6)},${y(1)}Q0,${y(9)} ${E(3.6)},${y(1)}Z" fill="${C.art.pet14}"/><ellipse cx="0" cy="${y(4)}" rx="${E(2)}" ry="${E(1.5)}" fill="${C.art.pet15}"/><path d="M${E(-4)},${y(4)}Q0,${y(11)} ${E(4)},${y(4)}" fill="${col}" ${sk}/>` : `<path d="M${E(-3.4)},${y(-0.5)}Q0,${y(3.5)} ${E(3.4)},${y(-0.5)}" fill="${col}" ${sk}/>`;
    const up = EAGLE && !BALD ? `<path d="M${E(-5)},${y(-7.5)}Q0,${y(-9.5)} ${E(5)},${y(-7.5)}Q0,${y(-5)} ${E(-5)},${y(-7.5)}Z" fill="${C.art.pet10}"/>` : '';
    const up0 = EAGLE ? `<path d="M${E(-6.5)},${y(-7)}Q0,${y(-11)} ${E(6.5)},${y(-7)}Q${E(8)},${y(2)} ${E(2)},${y(8)}Q${E(-0.5)},${y(9.5)} ${E(-1)},${y(6)}Q${E(-6)},${y(0)} ${E(-6.5)},${y(-7)}Z" fill="${col}" ${sk}/><path d="M${E(2.6)},${y(4.5)}Q${E(1.5)},${y(8.5)} ${E(-0.4)},${y(7.8)}" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>` : JAVA ? `<path d="M${E(-6.5)},${y(-6)}Q0,${y(-9)} ${E(6.5)},${y(-6)}Q${E(5.5)},${y(1)} 0,${y(3)}Q${E(-5.5)},${y(1)} ${E(-6.5)},${y(-6)}Z" fill="${col}" ${sk}/>` : CANA ? `<path d="M${E(-4)},${y(-5)}Q0,${y(-7)} ${E(4)},${y(-5)}L0,${y(3)}Z" fill="${col}" ${sk}/>` : `<path d="M${E(-5.5)},${y(-6)}Q0,${y(-10)} ${E(5.5)},${y(-6)}Q${E(6.5)},${y(1)} ${E(1)},${y(5.5)}Q${E(-0.5)},${y(6.5)} ${E(-1)},${y(4.5)}Q${E(-5)},${y(0)} ${E(-5.5)},${y(-6)}Z" fill="${col}" ${sk}/>${BUDG ? `<path d="M${E(-4)},${y(-7.5)}Q0,${y(-10.5)} ${E(4)},${y(-7.5)}Q0,${y(-6.5)} ${E(-4)},${y(-7.5)}Z" fill="${C.art.pet13}"/>` : ''}`;
    return low + up0 + up + `<ellipse cx="${E(-2)}" cy="${y(-5.5)}" rx="${E(1.6)}" ry=".8" fill="${C.art.white}" opacity=".7"/>`; };
  if ((bd || rp) && p.mouth === 'beak') mouth = birdBeak(false);
  /** 鵲：鴉科粗壯尖嘴（星鴉最長），張嘴時下嘴喙打開 */
  const mgBill = (open: boolean) => { const E = (v: number) => r(v * es), y = (v: number) => r(my + v * es), L2 = NUTC ? 14 : 10, sk2 = `stroke="${dk(mgBeak, 0.4)}" stroke-width="1.2" stroke-linejoin="round"`, t = open ? L2 * 0.55 : L2;
    return (open ? `<path d="M${E(-4)},${y(-2)}L${E(4)},${y(-2)}L0,${y(L2 + 3)}Z" fill="${mgBeak}" ${sk2}/><ellipse cx="0" cy="${y(L2 * 0.45)}" rx="${E(2.6)}" ry="${E(3)}" fill="${C.art.pet14}"/>` : '') + `<path d="M${E(-5.5)},${y(-8)}Q0,${y(-10.5)} ${E(5.5)},${y(-8)}Q${E(3.5)},${y(t * 0.3)} 0,${y(t)}Q${E(-3.5)},${y(t * 0.3)} ${E(-5.5)},${y(-8)}Z" fill="${mgBeak}" ${sk2}/><path d="M${E(-2)},${y(-7)}Q${E(-1.5)},${y(t * 0.2)} ${E(-0.3)},${y(t * 0.7)}" fill="none" stroke="${C.art.white}" stroke-width="1" opacity=".55"/>`; };
  if (mg && p.mouth === 'beak' && !OMOUTH) mouth = mgBill(false);
  const mopen = mg && p.mouth === 'beak' ? mgBill(true) : (bd || rp) && p.mouth === 'beak' ? birdBeak(true) : PANG ? `<ellipse cx="0" cy="${fy + 33}" rx="3" ry="2.4" fill="${C.art.pet14}"/><path d="M0,${fy + 28}q3,8 -1,16" fill="none" stroke="${C.art.pet15}" stroke-width="2.6" stroke-linecap="round"/>` : p.mouth === 'beak' ? `<path d="M-6,${my - 4}L6,${my - 4}L0,${my}Z M-5,${my + 2}L5,${my + 2}L0,${my + 8}Z" fill="${C.art.pet16}"/>` : `<path d="M-7,${my - 1}Q0,${my + 15} 7,${my - 1}Z" fill="${C.art.pet14}"/><ellipse cx="0" cy="${my + 7}" rx="4" ry="3" fill="${C.art.pet15}"/>`;
  const beakC = (x: string) => (mg ? x.split(C.art.pet16).join(mgBeak) : x);
  const whisk = (cb || rb || hm || wc) && p.mouth !== 'beak' ? [-1, 1].map((sd) => [-4, 0, 4].map((a, k) => `<path d="M${r(sd * 9 * es)},${r(my - 1.5 * es + k * 1.6)}${REX ? `q${sd * 4},${r(a * 0.25 - 2.5)} ${sd * 8},${r(a * 0.4)}t${sd * 9},${r(a * 0.5)}` : `q${sd * 9},${r(a * 0.5 - 1)} ${sd * (19 - Math.abs(a) * 0.5)},${r(a - 0.5)}`}" fill="none" stroke="${OL}" stroke-width="1.1" stroke-linecap="round" opacity=".55"/>`).join('')).join('') : p.mouth === 'cat' && !MAC && !PANG ? [-1, 1].map((sd) => `<path d="M${r(sd * hhw * 0.6)},${my - 3}l${sd * 16},-4M${r(sd * hhw * 0.6)},${my + 1}l${sd * 17},1" stroke="${OL}" stroke-width="1.3" stroke-linecap="round" opacity=".55"/>`).join('') : '';
  const wingC = mg ? (PICA ? mgD : NUTC ? dk(c[1], 0.3) : AZUR ? C.palettes[3][1] : c[1]) : SNOWY ? C.art.white : CSE ? rpD : dk(c[1], 0.08), tipC = mg ? (PICA || TREE ? C.art.white : JAY ? INK : C.art.white) : SNOWY ? dk(c[1], 0.35) : c[3];
  const wing = (sd: number) => `<path d="M${-sd * 5},0C${sd * 9},-4 ${sd * 16},10 ${sd * 15},24C${sd * 14},32 ${sd * 11},38 ${sd * 7},44L${sd * 4},37L${sd * 1},42L${-sd * 1},34L${-sd * 4},37C${-sd * 8},26 ${-sd * 10},10 ${-sd * 5},0Z" fill="${wingC}" ${stk}/>`
    + `<path d="M${-sd * 4},3C${sd * 7},0 ${sd * 13},9 ${sd * 13},17C${sd * 6},21 ${-sd * 2},19 ${-sd * 7},15Z" fill="${c[3]}" opacity=".45"/>`
    + `<path d="M${sd * 2},18Q${sd * 5},30 ${sd * 7},42M${-sd * 1},19Q${sd * 1},28 ${sd * 2},38M${sd * 7},17Q${sd * 11},26 ${sd * 12},31" fill="none" stroke="${OL}" stroke-width="1.2" stroke-linecap="round" opacity=".55"/>`
    + `<path d="M${sd * 7},44L${sd * 5.5},40.5M${sd * 1},42L${sd * 0.5},38.5M${-sd * 4},37L${-sd * 3.5},34" stroke="${tipC}" stroke-width="3" stroke-linecap="round"/>`;
  // 鳥：翅膀往後收在身體後面，只露出側邊與翅尖
  const backWings = BIRD ? [-1, 1].map((sd) => `<g transform="translate(${r(sd * halfAt(EAGLE ? -64 : -50) * (mg ? 0.5 : 0.92))},${EAGLE ? -72 : -58}) rotate(${sd * (EAGLE ? 6 : 4)}) scale(${EAGLE ? 1.3 : 0.92})"><g id="${id}a${sd < 0 ? 'l' : 'r'}">${wing(sd)}</g></g>`).join('') : '';
  /** 前腳從項圈下方開始，腳掌落在地面 */
  const legY = r(ny + 14), L = -2 - legY;
  /** 黃金獵犬：前腳外側的長毛直接畫在腳的外框上 */
  const goldLeg = (sd: number) => { const o = -sd + sd * 7; let d = `M${-sd - sd * 7},-2V${L - 6}Q${-sd - sd * 7},${L} ${-sd},${L}Q${o},${L} ${o},${L - 6}`; for (let y = L - 8; y > 4; y -= 7) d += `L${o},${y}Q${o + sd * 5},${y - 1} ${o + sd * 3},${y - 7}`; return d + `L${o},-2Z`; };
  const dogLeg = (sd: number) => `<path d="${GOLD ? goldLeg(sd) : `M${-sd - 7},-2V${L - 6}Q${-sd - 7},${L} ${-sd},${L}Q${-sd + 7},${L} ${-sd + 7},${L - 6}V-2Z`}" fill="${dogBase}" ${stk}/><ellipse cx="${-sd}" cy="${L - 3}" rx="8.5" ry="4.5" fill="${dogBase}" ${stk}/><path d="M${-sd - 3},${L - 5.5}v3M${-sd + 3},${L - 5.5}v3" stroke="${OL}" stroke-width="1.2" opacity=".6"/><path d="M${-sd - 3},4V${L - 10}" stroke="${C.art.white}" stroke-width="2" stroke-linecap="round" opacity=".3"/>${MIX ? Array.from({ length: Math.max(3, Math.round((L - 8) / 5.5)) }, (_, i) => { const k = i * 7 + sd * 23, y = 3 + i * 5.5 + (brR(k) - 0.5) * 3, x0 = -sd - 5 + brR(k + 1) * 4, x1 = x0 + 3 + brR(k + 2) * 6; if (brR(k + 3) < 0.2) return ''; return `<path d="M${r(x0)},${r(y + 1 + brR(k + 4) * 2)}L${r((x0 + x1) / 2)},${r(y - 0.5 + (brR(k + 5) - 0.5) * 2)}L${r(x1)},${r(y - 1 - brR(k + 6) * 2)}" fill="none" stroke="${brB}" stroke-width="${r(0.8 + brR(k + 7) * 1.2)}" stroke-linecap="round" stroke-linejoin="round" opacity="${r(0.5 + brR(k + 8) * 0.3)}"/>`; }).join('') : ''}${DAL ? [[2, 0.3, 2.2], [-3, 0.55, 1.6], [1.5, 0.78, 1.9]].map(([dx, f, rr]) => `<circle cx="${r(-sd + dx * sd)}" cy="${r(L * f)}" r="${rr}" fill="${dalC}"/>`).join('') : ''}`;
  /** 一般款（貓、貓科、獼猴、穿山甲、鹿）正面坐姿：前腳從肩膀直直落到地面、兩腳靠攏在胸前；後腳在外側 */
  const gArmX = Math.max(9, Math.min(13, halfAt(-20) * 0.26)), gArmY = r(Math.max(-44, Math.min(-30, ny + 12))), gArmL = -gArmY, gLegC = catWhite ? C.art.white : catPoint ? c[3] : c[1], gPawC = SIAM ? catD : DEER ? dk(c[1], 0.55) : gLegC;
  const armsA = [-1, 1].map((sd) => br ? `<g transform="translate(${r(sd * halfAt(-40) * 0.74)},-44)"><g id="${id}a${sd < 0 ? 'l' : 'r'}"><ellipse cx="${-sd}" cy="13" rx="9.5" ry="12.5" fill="${bLimb}" ${stk}/><ellipse cx="${-sd}" cy="19" rx="4.2" ry="3" fill="${padC}"/>${[-3.5, 0, 3.5].map((dx) => `<circle cx="${-sd + dx}" cy="${dx ? 14.5 : 13.6}" r="1.4" fill="${padC}"/>`).join('')}</g></g>` : hm ? `<g transform="translate(${sd * 8},${r(ny + 3)})"><g id="${id}a${sd < 0 ? 'l' : 'r'}"><ellipse cx="${sd}" cy="6" rx="4.8" ry="6" fill="${hamWhite || GOLDH || CAMP || DJUN ? C.art.white : c[1]}" ${stk}/><ellipse cx="${sd}" cy="10.5" rx="4" ry="2.6" fill="${C.art.pet25}"/><path d="M${sd - 1.6},11.5v1.6M${sd + 1.6},11.5v1.6" stroke="${dk(C.art.pet25, 0.4)}" stroke-width="1"/></g></g>` : rb ? `<g transform="translate(${r(sd * halfAt(-20) * 0.34)},-27)"><g id="${id}a${sd < 0 ? 'l' : 'r'}"><ellipse cx="${-sd}" cy="12" rx="6.5" ry="9.5" fill="${rabWhite ? C.art.white : c[1]}" ${stk}/>${HIMA ? `<path d="M${-sd - 6},14Q${-sd},11 ${-sd + 6},14Q${-sd + 5},21.5 ${-sd},21.5Q${-sd - 5},21.5 ${-sd - 6},14Z" fill="${rabD}"/>` : ''}<path d="M${-sd - 2.4},18.5v2.4M${-sd + 2.4},18.5v2.4" stroke="${OL}" stroke-width="1.2"/></g></g>` : DOG ? `<g transform="translate(${r(sd * halfAt(legY) * 0.42)},${legY})"><g id="${id}a${sd < 0 ? 'l' : 'r'}" data-leg="${r(L - 3)}">${dogLeg(sd)}</g></g>` : BIRD ? '' : PANG ? `<g transform="translate(${r(sd * halfAt(-40) * 0.76)},-42)"><g id="${id}a${sd < 0 ? 'l' : 'r'}"><ellipse cx="${sd * -1}" cy="12" rx="8" ry="11" fill="${catPoint ? c[3] : c[1]}" ${stk}/>${catWhite || SIAM ? `<path d="M${sd * -1 - 7.4},15Q${sd * -1},12 ${sd * -1 + 7.4},15Q${sd * -1 + 6},23 ${sd * -1},23Q${sd * -1 - 6},23 ${sd * -1 - 7.4},15Z" fill="${SIAM ? catD : C.art.white}"/>` : ''}<path d="M${sd * -1 - 3},20v2M${sd * -1 + 3},20v2" stroke="${OL}" stroke-width="1.2"/>${PANG ? [-4, 0, 4].map((x) => `<path d="M${x - sd},21q1.5,6 -1.5,9" fill="none" stroke="${C.art.pet6}" stroke-width="2.4" stroke-linecap="round"/>`).join('') : TIGER ? [[6, 5.6], [11, 6.8]].map(([y, w], k) => `<path d="M${r(-sd - w)},${y}Q${r(-sd)},${y + 2.4} ${r(-sd + w)},${y - 0.5}" fill="none" stroke="${INK}" stroke-width="${2.1 - k * 0.3}" stroke-linecap="round" opacity=".85"/>`).join('') + `<ellipse cx="${-sd}" cy="18.5" rx="6.2" ry="4.2" fill="${C.art.white}" opacity=".45"/>` : MAC ? `<ellipse cx="${-sd}" cy="18" rx="6" ry="5" fill="${mHand}" stroke="${OL}" stroke-width="1.2"/><path d="M${-sd - 3},21v3M${-sd},22v3M${-sd + 3},21v3" stroke="${dk(mHand, 0.3)}" stroke-width="1.2" stroke-linecap="round"/>` : ''}</g></g>` : `<g transform="translate(${r(sd * gArmX)},${gArmY + 7})"><g id="${id}a${sd < 0 ? 'l' : 'r'}" data-leg="${r(gArmL - 13.5)}"><path d="M-6.8,${gArmL - 13}V8Q-6.8,1 0,1Q6.8,1 6.8,8V${gArmL - 13}Z" fill="${gLegC}"/><path d="M-6.8,7V${gArmL - 13}M6.8,7V${gArmL - 13}" fill="none" stroke="${OL}" stroke-width="2" stroke-linecap="round"/><path d="M${-sd * 2.8},6V${gArmL - 20}" stroke="${C.art.white}" stroke-width="2" stroke-linecap="round" opacity=".3"/>${catWhite ? `<path d="M${sd * 4},5V${gArmL - 17}" stroke="${dk(C.art.white, 0.14)}" stroke-width="2.6" stroke-linecap="round" opacity=".7"/>` : ""}${LEO ? [[-1.5, 9, 2], [2.4, 15, 1.7], [-1.8, 21, 1.8]].map(([x, y, rr]) => `<circle cx="${r(x * sd)}" cy="${y}" r="${rr}" fill="${wD}" opacity=".85"/>`).join("") : ""}<ellipse cx="0" cy="${gArmL - 13.5}" rx="8.6" ry="5.4" fill="${gPawC}" ${stk}/>${DEER ? `<path d="M0,${gArmL - 16}v5" stroke="${OL}" stroke-width="1.4" stroke-linecap="round"/>` : `<path d="M-3,${gArmL - 15}v3M3,${gArmL - 15}v3" stroke="${OL}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>`}<g transform="translate(${sd},${gArmL - 34})">${TIGER ? [[6, 5.6], [11, 6.8]].map(([y, w], k) => `<path d="M${r(-sd - w)},${y}Q${r(-sd)},${y + 2.4} ${r(-sd + w)},${y - 0.5}" fill="none" stroke="${INK}" stroke-width="${2.1 - k * 0.3}" stroke-linecap="round" opacity=".85"/>`).join('') + `<ellipse cx="${-sd}" cy="18.5" rx="6.2" ry="4.2" fill="${C.art.white}" opacity=".45"/>` : MAC ? `<ellipse cx="${-sd}" cy="18" rx="6" ry="5" fill="${mHand}" stroke="${OL}" stroke-width="1.2"/><path d="M${-sd - 3},21v3M${-sd},22v3M${-sd + 3},21v3" stroke="${dk(mHand, 0.3)}" stroke-width="1.2" stroke-linecap="round"/>` : ''}</g></g></g>`);
  const arms = armsA.join('');
  let acc = '';
  const collar = DOG && p.acc !== 'scarf' && p.acc !== 'bow' && p.acc !== 'bell' && p.acc !== 'bandana' && p.acc !== 'necktie' && !isPetNeckAcc(p.acc) ? (() => { const cy = ny + 5, nw = halfAt(cy + 2) * 0.96, y = r(cy); return `<path d="M${r(-nw)},${y}Q0,${r(cy + 9)} ${r(nw)},${y}L${r(nw)},${r(cy + 5)}Q0,${r(cy + 14)} ${r(-nw)},${r(cy + 5)}Z" fill="${C.art.pet20}" stroke="${C.art.pet21}" stroke-width="1"/><circle cx="0" cy="${r(cy + 15)}" r="4.5" fill="${C.art.pet23}" stroke="${C.art.pet24}" stroke-width="1"/>`; })() : '';
  const [aC, aD] = petAccColors(p, C), aS = `stroke="${aD}" stroke-width="1.2"`;
  /* 穿山甲的頭頂在鱗片裡的臉上緣（不是鱗片隆起的最高點），帽子戴在臉上方 */
  const atop = PANG ? fy - 24 : top;
  if (p.acc === 'sprout') acc = `<g transform="translate(${p.fur === 'tuft' ? -8 : 0},${atop + 2})"><path d="M0,0V-14" stroke="${C.art.pet17}" stroke-width="3"/><path d="M0,-12C-12,-22 -16,-12 -2,-10Z" fill="${C.art.pet18}"/><path d="M0,-14C12,-26 18,-14 2,-12Z" fill="${C.art.pet19}"/></g>`;
  else if (p.acc === 'bow') acc = `<g transform="translate(0,${r(ny + 4)})"><path d="M0,0C-6,-9 -15,-11 -15,-6V6C-15,11 -6,9 0,0ZM0,0C6,-9 15,-11 15,-6V6C15,11 6,9 0,0Z" fill="${aC}" ${aS}/><path d="M-11,-4q3,4 0,8M11,-4q-3,4 0,8" fill="none" stroke="${aD}" stroke-width="1" opacity=".6"/><rect x="-4" y="-4.5" width="8" height="9" rx="3" fill="${aD}"/></g>`;
  else if (p.acc === 'scarf') { const nw = halfAt(ny + 2), y = r(ny); acc = `<path d="M${r(-nw)},${y}Q0,${r(ny + 12)} ${r(nw)},${y}L${r(nw * 0.98)},${r(ny + 7)}Q0,${r(ny + 20)} ${r(-nw * 0.98)},${r(ny + 7)}Z" fill="${aC}" ${aS}/><path d="M${r(nw * 0.45)},${r(ny + 10)}l6,22l9,-3l-5,-20Z" fill="${aD}"/><path d="M${r(nw * 0.45 + 6)},${r(ny + 32)}l1,4M${r(nw * 0.45 + 10)},${r(ny + 31)}l1,4M${r(nw * 0.45 + 14)},${r(ny + 30)}l1,4" stroke="${aD}" stroke-width="1.6" stroke-linecap="round"/><path d="M${r(-nw * 0.75)},${r(ny + 4)}H${r(nw * 0.75)}" stroke="${C.art.white}" stroke-width="2" stroke-dasharray="4 5" opacity=".7"/>`; }
  else if (p.acc === 'hat') acc = `<g transform="translate(6,${atop + 4}) rotate(12)"><path d="M-14,2L0,-30L14,2Z" fill="${aC}" ${aS}/><path d="M-9,-8L9,-12M-5,-19L5,-21" stroke="${p.accColor ? C.art.white : C.art.pet20}" stroke-width="3"/><circle cx="0" cy="-30" r="4" fill="${p.accColor ? C.art.white : C.art.pet20}"/></g>`;
  else if (p.acc === 'flower') acc = `<g transform="translate(${r(ex + 2)},${eb + 6})"><path d="M2,4q8,4 12,-2q-8,-3 -12,2Z" fill="${C.art.pet18}" stroke="${C.art.pet17}" stroke-width=".8"/>${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="${r(7 * Math.cos(a * Math.PI / 180))}" cy="${r(7 * Math.sin(a * Math.PI / 180))}" rx="6.5" ry="5" transform="rotate(${a} ${r(7 * Math.cos(a * Math.PI / 180))} ${r(7 * Math.sin(a * Math.PI / 180))})" fill="${C.art.white}" stroke="${C.art.pet25}"/>`).join('')}<circle r="4.5" fill="${C.art.pet23}" stroke="${C.art.pet24}" stroke-width=".8"/></g>`;
  else if (p.acc === 'bell') { const cy = ny + 5, nw = halfAt(cy + 2) * 0.96; acc = `<path d="M${r(-nw)},${r(cy)}Q0,${r(cy + 9)} ${r(nw)},${r(cy)}" fill="none" stroke="${C.art.pet20}" stroke-width="5" stroke-linecap="round"/><g transform="translate(0,${r(cy + 12)})"><circle r="7" fill="${aC}" ${aS}/><path d="M-6,-1.5h12" stroke="${aD}" stroke-width="1.2"/><circle cy="3" r="1.6" fill="${aD}"/><path d="M0,3v4" stroke="${aD}" stroke-width="1.2"/><circle cx="-2.5" cy="-3" r="1.6" fill="${C.art.white}" opacity=".7"/></g>`; }
  else if (p.acc === 'glasses') { const gr = r(Math.max(8, 11 * ee)); acc = `<g fill="${C.art.white}" fill-opacity=".18" stroke="${aC}" stroke-width="2.6"><circle cx="${r(-exx)}" cy="${fy}" r="${gr}"/><circle cx="${r(exx)}" cy="${fy}" r="${gr}"/></g><path d="M${r(-exx + gr)},${fy}Q0,${r(fy - 5)} ${r(exx - gr)},${fy}M${r(-exx - gr)},${fy}l-6,-3M${r(exx + gr)},${fy}l6,-3" fill="none" stroke="${aC}" stroke-width="2.4" stroke-linecap="round"/><path d="M${r(exx - gr * 0.5)},${r(fy - gr * 0.45)}q3,-2 6,0" fill="none" stroke="${C.art.white}" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>`; }
  else if (p.acc === 'beanie') { const bw = Math.min(30, hhw * 0.62); acc = `<g transform="translate(0,${atop + 6})"><path d="M${r(-bw)},0C${r(-bw)},-30 ${r(bw)},-30 ${r(bw)},0Z" fill="${aC}" ${aS}/>${[-0.5, 0, 0.5].map((u) => `<path d="M${r(bw * u)},-3Q${r(bw * u * 1.1)},-14 ${r(bw * u * 0.7)},-21" fill="none" stroke="${aD}" stroke-width="1.4" opacity=".55"/>`).join('')}<rect x="${r(-bw - 3)}" y="-5" width="${r(bw * 2 + 6)}" height="9" rx="4.5" fill="${p.accColor === 7 ? C.art.pet25 : C.art.white}" stroke="${aD}" stroke-width="1"/><circle cy="-25" r="6" fill="${p.accColor === 7 ? C.art.pet25 : C.art.white}" stroke="${aD}" stroke-width="1"/></g>`; }
  else if (p.acc === 'crown') acc = `<g transform="translate(-4,${atop + 3}) rotate(-8)"><path d="M-14,0L-15,-16L-7,-8L0,-20L7,-8L15,-16L14,0Z" fill="${aC}" ${aS} stroke-linejoin="round"/><path d="M-14,-3H14" stroke="${aD}" stroke-width="1.4"/><circle cy="-9" r="2.4" fill="${C.art.pet20}"/><circle cx="-8.5" cy="-7" r="1.6" fill="${C.art.pet12}"/><circle cx="8.5" cy="-7" r="1.6" fill="${C.art.pet18}"/><path d="M-11,-12l3,-3" stroke="${C.art.white}" stroke-width="1.2" stroke-linecap="round" opacity=".7"/><circle cx="-15" cy="-17" r="2" fill="${C.art.white}"/><circle cx="15" cy="-17" r="2" fill="${C.art.white}"/><circle cy="-21" r="2.2" fill="${C.art.white}"/></g>`;
  else if (p.acc === 'hairbow') acc = `<g transform="translate(${r(-ex - 2)},${eb + 4}) rotate(-18)"><path d="M0,0C-4,-7 -11,-8 -11,-4V4C-11,8 -4,7 0,0ZM0,0C4,-7 11,-8 11,-4V4C11,8 4,7 0,0Z" fill="${aC}" ${aS}/><path d="M-8,-3q2,3 0,6M8,-3q-2,3 0,6" fill="none" stroke="${C.art.white}" stroke-width="1" opacity=".6"/><circle r="3" fill="${aD}"/><circle cx="-1" cy="-1" r="1" fill="${C.art.white}" opacity=".7"/></g>`;
  else if (p.acc === 'bandana') { const nw = halfAt(ny + 2) * 0.92, y = r(ny + 1); acc = `<path d="M${r(-nw)},${y}Q0,${r(ny + 8)} ${r(nw)},${y}L${r(nw * 0.55)},${r(ny + 10)}L0,${r(ny + 26)}L${r(-nw * 0.55)},${r(ny + 10)}Z" fill="${aC}" ${aS} stroke-linejoin="round"/>${[[-0.45, 6], [0.45, 6], [0, 11], [-0.2, 18], [0.2, 18], [0, 4]].map(([u, dy]) => `<circle cx="${r(nw * u)}" cy="${r(ny + dy)}" r="1.6" fill="${C.art.white}" opacity=".85"/>`).join('')}<path d="M${r(nw * 0.85)},${r(ny + 1)}l5,5l-2,3" fill="none" stroke="${aD}" stroke-width="2" stroke-linecap="round"/>`; }
  else if (p.acc === 'headphones') { const hw2 = Math.min(hhw * 0.98, 46), cy = eb + 4; acc = `<path d="M${r(-hw2)},${r(cy)}C${r(-hw2)},${atop - 8} ${r(hw2)},${atop - 8} ${r(hw2)},${r(cy)}" fill="none" stroke="${aD}" stroke-width="6" stroke-linecap="round"/><path d="M${r(-hw2)},${r(cy)}C${r(-hw2)},${atop - 8} ${r(hw2)},${atop - 8} ${r(hw2)},${r(cy)}" fill="none" stroke="${aC}" stroke-width="3.6" stroke-linecap="round"/>${[-1, 1].map((sd) => `<rect x="${r(sd * hw2 - 6)}" y="${r(cy - 9)}" width="12" height="18" rx="6" fill="${aC}" ${aS}/><rect x="${r(sd * hw2 - 3)}" y="${r(cy - 5)}" width="6" height="10" rx="3" fill="${C.art.pet15}"/>`).join('')}`; }
  else if (p.acc === 'straw') { const bw = Math.min(42, hhw * 0.95), y0 = atop + 8; acc = `<g transform="translate(0,${y0}) rotate(-6)"><ellipse rx="${r(bw)}" ry="7" fill="${C.art.scene25}" stroke="${C.art.scene19}" stroke-width="1.2"/><path d="M${r(-bw * 0.55)},-1C${r(-bw * 0.55)},-22 ${r(bw * 0.55)},-22 ${r(bw * 0.55)},-1Z" fill="${C.art.scene25}" stroke="${C.art.scene19}" stroke-width="1.2"/><path d="M${r(-bw * 0.56)},-4Q0,-1 ${r(bw * 0.56)},-4L${r(bw * 0.56)},-9Q0,-6 ${r(-bw * 0.56)},-9Z" fill="${aC}"/>${[-0.7, -0.35, 0.35, 0.7].map((u) => `<path d="M${r(bw * u)},${r(-1)}l${r(u * 6)},4" stroke="${C.art.scene19}" stroke-width=".8" opacity=".5"/>`).join('')}<path d="M${r(bw * 0.3)},-6q6,4 4,11" fill="none" stroke="${aC}" stroke-width="2" stroke-linecap="round"/></g>`; }
  else if (p.acc === 'sunglasses') { const gr = r(Math.max(9, 12 * ee)); acc = `${[-1, 1].map((sd) => `<path d="M${r(sd * exx - gr)},${r(fy - gr * 0.55)}H${r(sd * exx + gr)}Q${r(sd * exx + gr)},${r(fy + gr * 0.9)} ${r(sd * exx)},${r(fy + gr * 0.9)}Q${r(sd * exx - gr)},${r(fy + gr * 0.9)} ${r(sd * exx - gr)},${r(fy - gr * 0.55)}Z" fill="${C.art.props1}" stroke="${aC}" stroke-width="2.2" stroke-linejoin="round"/><path d="M${r(sd * exx - gr * 0.55)},${r(fy - gr * 0.2)}l${r(gr * 0.5)},${r(gr * 0.4)}" stroke="${C.art.white}" stroke-width="1.8" stroke-linecap="round" opacity=".7"/>`).join('')}<path d="M${r(-exx + gr)},${r(fy - gr * 0.4)}Q0,${r(fy - gr * 0.8)} ${r(exx - gr)},${r(fy - gr * 0.4)}M${r(-exx - gr)},${r(fy - gr * 0.5)}l-6,-2M${r(exx + gr)},${r(fy - gr * 0.5)}l6,-2" fill="none" stroke="${aC}" stroke-width="2.4" stroke-linecap="round"/>`; }
  else if (p.acc === 'necktie') { const y = ny + 3; acc = `<path d="M-5,${r(y)}H5L3.5,${r(y + 7)}H-3.5Z" fill="${aD}"/><path d="M-3.5,${r(y + 7)}H3.5L7,${r(y + 30)}L0,${r(y + 36)}L-7,${r(y + 30)}Z" fill="${aC}" ${aS} stroke-linejoin="round"/><path d="M-4,${r(y + 14)}L5,${r(y + 18)}M-6,${r(y + 22)}L6,${r(y + 26)}" stroke="${C.art.white}" stroke-width="1.6" opacity=".55"/><path d="M-10,${r(y)}L-5,${r(y + 3)}M10,${r(y)}L5,${r(y + 3)}" stroke="${C.art.white}" stroke-width="2.6" stroke-linecap="round"/>`; }
  else if (p.acc === 'chefhat') { const bw = Math.min(24, hhw * 0.55); acc = `<g transform="translate(2,${atop + 6}) rotate(5)"><rect x="${r(-bw)}" y="-10" width="${r(bw * 2)}" height="12" rx="2" fill="${C.art.white}" stroke="${C.art.scene30}" stroke-width="1.2"/><path d="M${r(-bw)},-9C${r(-bw - 14)},-14 ${r(-bw - 4)},-34 ${r(-bw * 0.4)},-28C${r(-bw * 0.3)},-42 ${r(bw * 0.4)},-42 ${r(bw * 0.4)},-30C${r(bw + 4)},-36 ${r(bw + 14)},-16 ${r(bw)},-9Z" fill="${C.art.white}" stroke="${C.art.scene30}" stroke-width="1.2"/><path d="M${r(-bw * 0.4)},-26q2,8 0,15M${r(bw * 0.4)},-28q-2,9 0,17" fill="none" stroke="${C.art.scene30}" stroke-width="1" opacity=".7"/></g>`; }
  else if (petAccDef(p.acc)) acc = petAccFrontSvg(p.acc, { c: aC, d: aD, s: aS, A: C.art }, { top: atop, ny, ex, eb, exx, fy, pang: PANG ? { fw: Math.max(26, hw * 0.56), hw } : undefined, gr: r(Math.max(8, 11 * ee)), headW: Math.min(30, hhw * 0.62), neckW: halfAt }) ?? '';
  else if (p.acc === 'halo') acc = `<g transform="translate(0,${atop - 12})"><ellipse rx="22" ry="6" fill="none" stroke="${aC}" stroke-width="9" opacity=".25"/><ellipse rx="22" ry="6" fill="none" stroke="${aC}" stroke-width="4.5"/><path d="M-14,-4q14,-4 28,0" fill="none" stroke="${C.art.white}" stroke-width="1.6" stroke-linecap="round" opacity=".7"/></g>`;
  /** 正面坐姿的大腿：後腿折起時在身體兩側鼓起的弧線（貓、狗、貓科、獼猴、鹿；穿山甲、鳥、兔、倉鼠、熊另有畫法） */
  const thighX = DOG ? (MIX ? hw * 0.6 : halfAt(-6) * 0.72) : gFootX;
  const thigh = BIRD || PANG || br || hm || rb ? '' : [-1, 1].map((sd) => { const cx = sd * thighX, x0 = cx - sd * 13, tY = -Math.min(40, Math.max(28, hw * 0.62)); return `<path d="M${r(x0)},-6C${r(x0 - sd * 2)},${r(tY * 0.55)} ${r(cx - sd * 8)},${r(tY)} ${r(cx + sd * 4)},${r(tY)}Q${r(cx + sd * 13)},${r(tY)} ${r(cx + sd * 17)},${r(tY + 9)}" fill="none" stroke="${OL}" stroke-width="2" stroke-linecap="round" opacity=".5"/><path d="M${r(cx - sd * 3)},${r(tY + 4)}Q${r(cx + sd * 6)},${r(tY + 2)} ${r(cx + sd * 12)},${r(tY + 8)}" fill="none" stroke="${C.art.white}" stroke-width="2.6" stroke-linecap="round" opacity=".28"/>`; }).join('');
  const defs = `<defs><clipPath id="${id}c">${sh}</clipPath><radialGradient id="${id}g" cx=".36" cy=".3" r=".85"><stop offset="0" stop-color="${c[3]}"/><stop offset=".5" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/></radialGradient></defs>`;
  /* 蓋在鱗片上、五官之下的配件（穿山甲披風） */
  const accMid = PANG ? petAccFrontMidSvg(p.acc, { c: aC, d: aD, s: aS, A: C.art }, { top: atop, ny, ex, eb, exx, fy, gr: 0, headW: 0, neckW: halfAt, pang: { fw: Math.max(26, hw * 0.56), hw } }) : '';
  const svgN = `<g transform="scale(${k})">${defs}${back}${tail}${backWings}${ears}${antl}<g fill="url(#${id}g)" stroke="${OL}" stroke-width="2.5">${sh}</g><g clip-path="url(#${id}c)">${hl}${pat}${furLines}${mark}${thigh}${dirt}</g>${accMid}${POODLE ? `<ellipse cx="0" cy="${r(fy - 2)}" rx="${r(PRX)}" ry="${r(PRY)}" fill="url(#${id}g)" stroke="${OL}" stroke-width="2.5"/>` : ''}${feetSvg}${dogEars}${fur}${hornsF}${muzzle}${cheeks}${whisk}${snout}${nose}<g id="${id}eyes">${eyes}</g>${brow}${faceFx}<g id="${id}mn">${beakC(mouth)}</g><g id="${id}mo"${em === 'anim' ? ' style="display:none"' : ' opacity="0"'}>${beakC(mopen)}</g>${tusk}${arms}${collar}${acc}</g>`;
  /* ── 轉身中間格（T>0）：五官依深度往右平移（鼻嘴最多、眼睛次之、耳朵最少），身體不壓縮；後半身與尾巴從後方露出 ── */
  const A = hhw, sq = (f: number, ox = A, dx = 0.12) => T ? ` transform="translate(${r(T * A * dx)},0) translate(${r(ox)},0) scale(${r(1 - f * T)},1) translate(${r(-ox)},0)"` : '';
  const mv = (dx: number) => T ? ` transform="translate(${r(dx * T)},0)"` : '';
  const tw = (dx: number, f = 1, dy = 0) => T ? ` transform="translate(${r(dx * T)},${r(dy * T)}) scale(${r(1 - (1 - f) * T)},1)"` : '';
  /* 耳朵：遠側（左）往中間靠、變窄，近側略往後；鳥的轉角頭不畫耳朵（側面鳥沒有耳朵，#161） */
  const earSplit = ears.indexOf(`<g id="${id}er"`);
  const earsT = T && earSplit > 0 ? `<g${tw(A * 0.32, 0.9, 1)}>${ears.slice(0, earSplit)}</g><g${mv(A * 0.06)}>${ears.slice(earSplit)}</g>` : ears;
  /* 後半身：轉身時從身體左後方露出，套用同一套花紋與後腳（鳥類只把尾巴移到後面） */
  const hcx = -hw * (0.2 + 0.55 * T), hrx = hw * (0.5 + 0.38 * T), hry = 22 + 6 * T, hcy = -22 - 2 * T;
  const haunch = T && !BIRD ? `<clipPath id="${id}hc"><ellipse cx="${r(hcx)}" cy="${r(hcy)}" rx="${r(hrx)}" ry="${r(hry)}"/></clipPath><ellipse cx="${r(hcx - hrx * 0.45)}" cy="-3" rx="11" ry="6" fill="${dk(c[1], 0.12)}" ${stk}/><ellipse cx="${r(hcx)}" cy="${r(hcy)}" rx="${r(hrx)}" ry="${r(hry)}" fill="url(#${id}g)" stroke="${OL}" stroke-width="2.5"/><g clip-path="url(#${id}hc)"><g transform="translate(${r(hcx)},0)">${pat}${furLines}</g><path d="M${r(hcx - hrx * 0.5)},${r(hcy - hry * 0.55)}Q${r(hcx)},${r(hcy - hry * 0.95)} ${r(hcx + hrx * 0.5)},${r(hcy - hry * 0.6)}" fill="none" stroke="${C.art.white}" stroke-width="3" stroke-linecap="round" opacity=".35"/></g><ellipse cx="${r(hcx - hrx * 0.1)}" cy="-3" rx="12" ry="6.5" fill="${c[1]}" ${stk}/>` : '';
  const tailT = T ? `<g transform="translate(${r(BIRD ? -hw * 0.9 * T : hcx - hrx * 0.55 - (tx || 0) * 0.4 * T)},${r(BIRD ? -6 * T : 2 * T)})">${tail}</g>` : tail;
  const feetT = T ? `<g${tw(A * 0.45, 0.85)}>${feet[0] ? `<g id="${id}fl">${feet[0]}</g>` : ''}</g><g${tw(A * 0.15)}>${feet[1] ? `<g id="${id}fr">${feet[1]}</g>` : ''}</g>` : feetSvg;
  const armFar = T && armsA[0] ? `<g${tw(hw * 0.55, 0.85)}>${armsA[0]}</g>` : '', armNear = T ? `<g${tw(hw * 0.12)}>${armsA[1] || ''}</g>` : arms;
  const svg0 = `<g transform="scale(${k})">${defs}<g${mv(A * 0.1)}>${back}</g>${HO ? '' : `${T && !BIRD ? '' : tailT}${haunch}${T && !BIRD ? tailT : ''}`}<g${mv(A * 0.1)}>${backWings}</g><g${mv(A * 0.08)}>${HO && BIRD ? '' : earsT}${antl}</g>${HO ? '' : armFar}<g fill="url(#${id}g)" stroke="${OL}" stroke-width="2.5">${sh}</g><g clip-path="url(#${id}c)"><g${mv(A * 0.18)}>${hl}${pat}${furLines}${mark}${dirt}</g></g>${accMid}${POODLE ? `<ellipse cx="0" cy="${r(fy - 2)}" rx="${r(PRX)}" ry="${r(PRY)}" fill="url(#${id}g)" stroke="${OL}" stroke-width="2.5"/>` : ''}${HO ? '' : feetT}<g${mv(A * 0.2)}>${dogEars}${fur}${hornsF}</g><g${mv(A * 0.36)}>${cheeks}${whisk}<g id="${id}eyes">${eyes}</g>${brow}${faceFx}</g><g${mv(A * 0.46)}>${muzzle}${snout}${nose}<g id="${id}mn">${beakC(mouth)}</g><g id="${id}mo"${em === 'anim' ? ' style="display:none"' : ' opacity="0"'}>${beakC(mopen)}</g>${tusk}</g>${HO ? '' : `${armNear}<g${mv(hw * 0.12)}>${collar}</g>`}${acc}</g>`;
  /* 裁切框與頭一樣乘上成長階段縮放 k（幼年頭比較低，沒乘會切掉下半部） */
  const svgT = HO ? `<clipPath id="${id}ho"><rect transform="scale(${k})" x="-150" y="-260" width="300" height="${r(260 + shape.head.cy * sy)}"/><ellipse transform="scale(${k})" cx="0" cy="${r(shape.head.cy * sy)}" rx="${r(hhw + 5)}" ry="${r(shape.head.ry * sy + 7)}"/></clipPath><g clip-path="url(#${id}ho)">${svg0}</g>` : svg0;
  const svg = T || HO ? svgT : svgN;
  return { svg, meta: { k, fy, top, hw, hcy: r(shape.head.cy * sy * k), ex: r((exx + hhw * 0.36 * T) * k), ey: r(fy * k) } };
}

const cloud = (w: number, col: string) => `<g fill="${col}"><ellipse cx="0" cy="0" rx="${w}" ry="${w * 0.45}"/><circle cx="${-w * 0.35}" cy="${-w * 0.25}" r="${w * 0.38}"/><circle cx="${w * 0.2}" cy="${-w * 0.38}" r="${w * 0.48}"/></g>`;

const season = (C: PetArtColors, se: string) => {
  const S: Record<string, { g: string[]; h: string[]; leaf: string[] }> = {
    spring: { g: [C.art.season1, C.art.season2], h: [C.art.season3, C.art.season4], leaf: [C.art.season5, C.art.season6] },
    summer: { g: [C.art.season7, C.art.season8], h: [C.art.season9, C.art.season10], leaf: [C.art.season11, C.art.season12] },
    autumn: { g: [C.art.season13, C.art.season14], h: [C.art.season15, C.art.season16], leaf: [C.art.season17, C.art.season18] },
    winter: { g: [C.art.season19, C.art.season20], h: [C.art.season21, C.art.season22], leaf: [C.art.white, C.art.season23] },
  };
  return S[se];
};

export type PetTime = 'dawn' | 'day' | 'dusk' | 'night';

/**
 * 背景分層（issue 158）：每層原生畫成 800 寬、首尾相接的一圈（360 度環景不再鏡像），
 * 舞台依 PET_PARALLAX 讓遠的層移動得比較慢（視差）；擺設與寵物在地面層（1）。
 */
export const PET_LAYERS = ['cel', 'clouds', 'far', 'mid', 'near', 'ground'] as const;
export type PetLayer = (typeof PET_LAYERS)[number];
export const PET_PARALLAX: Record<PetLayer, number> = { cel: 0.03, clouds: 0.12, far: 0.3, mid: 0.6, near: 0.8, ground: 1 };
/** 室內的牆面幾乎跟地板一起動 */
export const petParallax = (k: PetLayer, indoor: boolean) => (indoor && k === 'mid' ? 0.92 : PET_PARALLAX[k]);
/** 換遠景時帶入的地面（之後仍可改） */
export const PET_FAR_GROUND: Record<PetScene['far'], PetScene['ground']> = { hill: 'grass', city: 'brick', window: 'wood', sea: 'sand', forest: 'grass', street: 'brick' };

export interface PetSceneLayers {
  /** 天空（固定在畫面上） */
  sky: string;
  /** 各視差層，x 座標 0–800 一圈 */
  layers: Record<PetLayer, string>;
  /** 地面層之上、寵物之下的世界光源（路燈光暈） */
  night: string;
  /** 固定在畫面上的光線：時段濾色、森林光束、暗角 */
  fx: string;
  /** 室內：天氣只出現在窗外 */
  indoor: boolean;
  /** 下雨時地面映出中景倒影 */
  refl: boolean;
}

const LW = 800;
export type PetSeason = Exclude<PetScene['season'], 'auto'>;
/** 台北時間的季節：3–5 月春、6–8 月夏、9–11 月秋、12–2 月冬（寫在這裡，舞台 HTML 才包得進去） */
export function petSeasonNow(nowMs: number): PetSeason {
  const m = new Date(nowMs + 8 * 3600000).getUTCMonth() + 1;
  return m >= 3 && m <= 5 ? 'spring' : m >= 6 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter';
}
/** 季節「依現在月份」換成實際季節 */
export const petSeasonOf = (scene: Pick<PetScene, 'season'>, nowMs: number): PetSeason => (scene.season === 'auto' ? petSeasonNow(nowMs) : scene.season);
const mixC = (a: string, b: string, t: number) => '#' + [1, 3, 5].map((i) => { const x = parseInt(a.substr(i, 2), 16), y = parseInt(b.substr(i, 2), 16); return Math.round(x + (y - x) * t).toString(16).padStart(2, '0'); }).join('');
const ridgeAt = (y0: number, harm: number[][], x: number) => y0 + harm.reduce((s, [a, k, ph]) => s + a * Math.sin((2 * Math.PI * k * x) / LW + ph), 0);
/** 週期山稜線（整數頻率，x=0 與 x=800 相接） */
const ridgePts = (y0: number, harm: number[][]) => { const p: number[][] = []; for (let x = -16; x <= LW + 16; x += 8) p.push([x, ridgeAt(y0, harm, x)]); return p; };
const ptsD = (p: number[][]) => p.map(([x, y]) => `${r(x)},${r(y)}`).join('L');
const area = (p: number[][], yb: number, fill: string) => `<path d="M${ptsD(p)}L${LW + 16},${yb}L-16,${yb}Z" fill="${fill}"/>`;
const capOf = (p: number[][], th: number, fill: string, op: number) => `<path d="M${ptsD(p)}L${ptsD(p.slice().reverse().map(([x, y], i) => [x, y + th * (0.6 + 0.4 * Math.sin(i * 1.7))]))}Z" fill="${fill}" opacity="${op}"/>`;

/** 背景各層與光線；t＝時段（清晨只在「依現在時間」時出現）；id＝漸層 id 前綴（同頁多張卡片時避免撞名） */
export function petSceneLayers(B: PetScene, t: PetTime, C: PetArtColors, id = 's'): PetSceneLayers {
  const A = C.art, has = (k: string) => (B.props as readonly string[]).includes(k);
  const T = t.charAt(0).toUpperCase() + t.slice(1), tc = (k: string) => A['bg' + T + k];
  /* 季節「依現在月份」、天氣「跟著現在」應先由 resolvePetScene 換成實際值；沒換時季節用現在月份、天氣當晴 */
  const ssn = petSeasonOf(B, Date.now());
  B = ssn === B.season ? B : { ...B, season: ssn };
  const wt = B.weather === 'auto' ? 'sunny' : B.weather, se = season(C, ssn), gloom = wt !== 'sunny', snow = wt === 'snow', storm = wt === 'storm', rain = wt === 'rain' || storm, fog = wt === 'fog', night = t === 'night';
  const indoor = B.far === 'window', winter = ssn === 'winter';
  const g0 = storm ? 0.62 : rain ? 0.5 : fog ? 0.45 : wt === 'cloudy' ? 0.32 : snow ? 0.4 : 0, gray = night ? A.bgGloomNight : A.bgGloomDay;
  const sky = [tc('Sky0'), tc('Sky1'), tc('Sky2')].map((c) => mixC(c, gray, g0));
  const ta = ({ dawn: 0.12, day: 0, dusk: 0.18, night: 0.5 } as Record<PetTime, number>)[t];
  /** 大氣透視：d 0＝近、1＝遠，越遠越接近天色；再套時段色與陰天灰 */
  const sh = (c: string, d: number) => { let o = mixC(c, mixC(tc('Haze'), sky[2], 0.4), d * 0.62); o = mixC(o, tc('Tint'), ta * (1 - d * 0.3)); return g0 ? mixC(o, gray, g0 * 0.35) : o; };
  const L: Record<PetLayer, string> = { cel: '', clouds: '', far: '', mid: '', near: '', ground: '' };
  const rnd = seed(17);
  let fx = '', glowW = '';

  /* 天空：三段漸層；日月的光暈 */
  const skyS = `<defs><linearGradient id="${id}sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset=".62" stop-color="${sky[1]}"/><stop offset="1" stop-color="${sky[2]}"/></linearGradient>`
    + `<radialGradient id="${id}sun"><stop offset="0" stop-color="${tc('Glow')}" stop-opacity=".9"/><stop offset=".35" stop-color="${tc('Glow')}" stop-opacity=".35"/><stop offset="1" stop-color="${tc('Glow')}" stop-opacity="0"/></radialGradient>`
    + `<linearGradient id="${id}gnd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[2]}" stop-opacity=".35"/><stop offset=".25" stop-color="${sky[2]}" stop-opacity="0"/><stop offset="1" stop-color="${A.black}" stop-opacity="${night ? 0.25 : 0.12}"/></linearGradient>`
    + `<radialGradient id="${id}lamp"><stop offset="0" stop-color="${A.bgLampGlow}" stop-opacity=".75"/><stop offset="1" stop-color="${A.bgLampGlow}" stop-opacity="0"/></radialGradient>`
    + `<linearGradient id="${id}sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sh(night ? A.bgSeaNight0 : A.bgSea0, 0.5)}"/><stop offset="1" stop-color="${sh(night ? A.bgSeaNight1 : A.bgSea1, 0.1)}"/></linearGradient>`
    + `<radialGradient id="${id}vig" cx=".5" cy=".55" r=".75"><stop offset=".6" stop-color="${A.black}" stop-opacity="0"/><stop offset="1" stop-color="${A.black}" stop-opacity="${night ? 0.35 : 0.14}"/></radialGradient>`
    + `</defs><rect x="-1600" y="-20" width="4000" height="260" fill="url(#${id}sky)"/>`;

  /* 日月星（視差極小）：清晨太陽在左邊地平線、黃昏在右邊 */
  const [sx, sy] = ({ dawn: [120, 196], day: [318, 58], dusk: [300, 200], night: [300, 56] } as Record<PetTime, number[]>)[t];
  if (night) {
    for (let i = 0; i < 90; i++) { const big = rnd() < 0.12, tw = rnd() < 0.4; L.cel += `<circle${tw ? ` class="tw" style="animation-delay:${r(rnd() * 4)}s"` : ''} cx="${r(rnd() * LW)}" cy="${r(rnd() * 175)}" r="${r(big ? 1.4 + rnd() : 0.5 + rnd() * 0.8)}" fill="${A.white}" opacity="${r(gloom ? 0.12 : 0.35 + rnd() * 0.6)}"/>`; }
    L.cel += `<circle cx="${sx}" cy="${sy}" r="46" fill="url(#${id}sun)" opacity="${gloom ? 0.25 : 0.7}"/><circle cx="${sx}" cy="${sy}" r="15" fill="${tc('Sun')}" opacity="${gloom ? 0.3 : 1}"/><circle cx="${sx - 4}" cy="${sy - 3}" r="3" fill="${A.black}" opacity=".06"/><circle cx="${sx + 5}" cy="${sy + 4}" r="2.2" fill="${A.black}" opacity=".06"/>`;
  } else if (!gloom) L.cel += `<circle cx="${sx}" cy="${sy}" r="${t === 'day' ? 70 : 90}" fill="url(#${id}sun)"/><circle cx="${sx}" cy="${sy}" r="${t === 'day' ? 20 : 24}" fill="${tc('Sun')}"/>`;
  else L.cel += `<circle cx="${sx}" cy="${sy}" r="80" fill="url(#${id}sun)" opacity=".25"/>`;

  /* 雲：多雲／雨／雪更多更暗 */
  const nc = gloom ? 11 : 5, cc = night ? mixC(A.bgCloudNight, gray, g0) : mixC(t === 'day' ? A.white : mixC(A.white, tc('Glow'), 0.5), gray, Math.min(1, g0 * 1.1));
  for (let i = 0; i < nc; i++) { const w = 22 + rnd() * (gloom ? 40 : 24); L.clouds += `<g transform="translate(${r(rnd() * LW)},${r(30 + rnd() * (gloom ? 70 : 90))})" opacity="${gloom ? 0.85 : 0.75}">${cloud(r(w), cc)}</g>`; }

  const farC = A['bgFar' + ssn.charAt(0).toUpperCase() + ssn.slice(1)];
  if (B.far === 'hill' || B.far === 'forest') {
    const p1 = ridgePts(150, [[20, 2, 0.4], [12, 5, 1.3], [5, 13, 2.1]]);
    L.far += area(p1, 240, sh(farC, 1));
    if (snow || winter) L.far += capOf(p1, 9, A.white, 0.8);
    L.far += area(ridgePts(180, [[14, 3, 2.2], [7, 7, 0.4]]), 240, sh(mixC(farC, se.h[1], 0.5), 0.8));
  }
  if (B.far === 'hill') {
    const h3 = [[16, 2, 1.1], [6, 6, 2.5]], p3 = ridgePts(204, h3), tr = seed(5);
    L.mid += area(p3, 240, sh(se.h[0], 0.45));
    if (snow) L.mid += capOf(p3, 6, A.white, 0.9);
    for (let i = 0; i < 22; i++) { const x = tr() * LW, s = 0.5 + tr() * 0.5; L.mid += roundTree(x, ridgeAt(204, h3, x) + 4, s * 0.6, sh(se.leaf[i % 2], 0.45), sh(A.bgTrunk, 0.45), snow, A); }
    const h4 = [[8, 3, 0.2], [4, 9, 1.1]];
    L.near += area(ridgePts(222, h4), 240, sh(se.h[1], 0.18));
    for (let i = 0; i < 12; i++) { const x = tr() * LW; L.near += `<ellipse cx="${r(x)}" cy="${r(ridgeAt(222, h4, x) + 3)}" rx="${r(10 + tr() * 10)}" ry="7" fill="${sh(se.leaf[0], 0.2)}"/>`; }
  }
  if (B.far === 'forest') {
    const tr = seed(9);
    for (let row = 0; row < 2; row++) for (let i = 0; i < 30; i++) { const x = (i / 30) * LW + tr() * 20, s = (row ? 0.9 : 0.65) + tr() * 0.3; L[row ? 'mid' : 'far'] += pine(x, row ? 232 : 214, s, sh(row ? A.bgPine : A.bgPineFar, row ? 0.4 : 0.75), snow, A); }
    for (let i = 0; i < 9; i++) { const x = tr() * LW, s = 1 + tr() * 0.4; L.near += bigTree(x, 236, s, sh(se.leaf[i % 2], 0.12), sh(A.bgTrunkDark, 0.12), snow, winter, A); }
    if (t === 'day' && !gloom) for (let i = 0; i < 6; i++) { const x = 40 + i * 70 + rnd() * 20; fx += `<path d="M${r(x)},-10L${r(x + 26)},-10L${r(x + 90)},240L${r(x + 40)},240Z" fill="${A.bgRay}" opacity=".1"/>`; }
  }
  if (B.far === 'city') {
    L.far += area(ridgePts(176, [[10, 2, 1.7], [5, 5, 0.6]]), 240, sh(farC, 1));
    L.far += skyline(seed(31), 30, 85, sh(A.bgCityFar, 0.85), night, 0.25, snow, false, A);
    const tw = sh(A.bgTower, 0.8);
    L.far += `<g transform="translate(520,228)"><path d="M-9,0L-6,-120L6,-120L9,0Z" fill="${tw}"/><path d="M-12,-120H12L8,-132H-8Z" fill="${tw}"/><path d="M0,-132V-158" stroke="${tw}" stroke-width="2"/><circle class="blink" cy="-158" r="2.2" fill="${A.bgBeacon}"/></g>`;
    L.mid += skyline(seed(3), 45, 115, sh(A.bgCity, 0.4), night, 0.55, snow, true, A);
  }
  if (B.far === 'sea') {
    const isl = sh(A.bgIsland, 0.9);
    L.far += `<rect x="-16" y="184" width="${LW + 32}" height="56" fill="url(#${id}sea)"/><path d="M180,185Q220,160 260,170T340,185Z" fill="${isl}"/><path d="M600,185Q620,176 640,185Z" fill="${isl}"/>`;
    L.far += `<g transform="translate(470,186)"><g class="bob"><path d="M-12,0H12L8,5H-8Z" fill="${sh(A.white, 0.6)}"/><path d="M0,0V-20L10,-2Z" fill="${sh(A.white, 0.5)}"/><path d="M-1,-18L-9,-2H-1Z" fill="${sh(A.bgSail, 0.5)}"/></g></g>`;
    for (let i = 0; i < 26; i++) { const x = rnd() * LW, y = 192 + rnd() * 42, w = 6 + (y - 190) * 0.35; L.mid += `<path class="wave" style="animation-delay:${r(rnd() * 3)}s" d="M${r(x)},${r(y)}h${r(w)}" stroke="${A.white}" stroke-width="${r(0.8 + (y - 190) * 0.03)}" opacity=".45" stroke-linecap="round"/>`; }
    const cp: number[][] = []; for (let x = 20; x <= 190; x += 6) cp.push([x, 214 - Math.sin(((x - 20) / 170) * Math.PI) * 26 + ridgeAt(0, [[10, 1, 0.5], [4, 4, 0.2]], x) * 0.3]);
    const red = sh(A.bgRed, 0.15);
    L.near += `<path d="M20,232L${ptsD(cp)}L190,232Z" fill="${sh(A.bgCliff, 0.25)}"/>`;
    L.near += `<g transform="translate(96,${r(cp[13][1] + 2)})"><path d="M-7,0L-5,-44H5L7,0Z" fill="${sh(A.white, 0.15)}"/><path d="M-6.4,-14H6.4L6,-24H-6Z M-5.4,-34H5.4L5.2,-40H-5.2Z" fill="${red}"/><rect x="-6" y="-52" width="12" height="8" fill="${night ? A.bgBeam : sh(A.bgGlass, 0.15)}"/><path d="M-8,-52H8L0,-60Z" fill="${red}"/>`
      + (night ? `<g transform="translate(0,-48)"><defs><linearGradient id="${id}bm"><stop offset="0" stop-color="${A.scene11}" stop-opacity=".55"/><stop offset="1" stop-color="${A.scene11}" stop-opacity="0"/></linearGradient></defs><path class="beam" d="M0,-2L200,-26Q214,0 200,26L0,2Z" fill="url(#${id}bm)"/><circle r="5" fill="${A.scene11}" opacity=".9"/></g>` : '') + `</g>`;
  }
  if (B.far === 'street') {
    L.far += area(ridgePts(172, [[18, 2, 0.9], [7, 5, 2.2]]), 240, sh(farC, 1));
    L.far += skyline(seed(41), 35, 80, sh(A.bgCityFar, 0.85), night, 0.25, snow, false, A);
    L.mid += shophouses(seed(7), night, snow, sh, t, A);
  }
  if (indoor) L.mid += room(night, sh, snow, A, id, B.room?.wall ?? 'cream');
  /* 起霧：遠景、中景蓋一層白霧（越遠越濃） */
  if (fog && !indoor) { const fc = night ? mixC(A.bgGloomNight, A.white, 0.25) : mixC(A.white, gray, 0.25); L.far += `<rect x="-16" y="-20" width="${LW + 32}" height="260" fill="${fc}" opacity=".55"/>`; L.mid += `<rect x="-16" y="120" width="${LW + 32}" height="120" fill="${fc}" opacity=".35"/>`; }

  /* 地面 */
  L.ground += groundSvg(B, se, sh, night, rain, snow, indoor, A, id);
  L.ground += `<rect x="-16" y="228" width="${LW + 32}" height="80" fill="url(#${id}gnd)"/>`;
  /* 前景與遠景：分界以上的遠景（擺傢俱）比較淡、偏天色；分界畫一道柔和的高光與陰影（草地是一排草叢，室內是地板接縫） */
  {
    const E = PET_FAR_EDGE, edge = sh(indoor ? A.bgWood : se.g[1], 0.05), dk = mixC(edge, A.black, indoor ? 0.22 : 0.18);
    L.ground += indoor ? `<rect x="-16" y="228" width="${LW + 32}" height="${E - 228}" fill="${A.black}" opacity="${night ? 0.1 : 0.07}"/>` : `<rect x="-16" y="228" width="${LW + 32}" height="${E - 228}" fill="${sky[2]}" opacity=".16"/>`;
    L.ground += `<rect x="-16" y="${E}" width="${LW + 32}" height="6" fill="${A.black}" opacity=".05"/><path d="M-16,${E}H${LW + 16}" stroke="${A.white}" stroke-width="1" opacity=".22"/>`;
    if (!indoor && (B.ground === 'grass') && !snow) { const gg = seed(29); let d = ''; for (let x = -16; x < LW + 16; x += 7) { const hh = 3 + gg() * 4; d += `M${r(x)},${E + 1}l2,${r(-hh)}l2,${r(hh)}`; } L.ground += `<path d="${d}" fill="none" stroke="${dk}" stroke-width="1.2" stroke-linejoin="round" opacity=".5"/>`; }
    else L.ground += `<path d="M-16,${E + 1}H${LW + 16}" stroke="${dk}" stroke-width="1.6" opacity="${indoor ? 0.6 : 0.35}"/>`;
  }
  if (night && B.far === 'street') for (let x = 40; x < LW; x += 120) L.ground += `<ellipse cx="${x + 30}" cy="236" rx="46" ry="9" fill="${A.bgLampGlow}" opacity=".22"/>`;
  if (night && indoor) L.ground += `<ellipse cx="560" cy="250" rx="90" ry="22" fill="${A.bgLampGlow}" opacity=".18"/>`;
  if (!night && indoor && !gloom) L.ground += `<path d="M150,232H310L360,300H170Z" fill="${A.bgSunPatch}" opacity=".22"/>`;
  /* 舊擺設：樹與圍籬畫在地面層 */
  if (has('tree') && !indoor) {
    L.ground += `<g transform="translate(46,232)"><path d="M-6,0L-4,-50L4,-50L6,0Z" fill="${sh(A.scene19, 0)}"/><path d="M0,-40L-16,-62M2,-46L16,-66" stroke="${sh(A.scene19, 0)}" stroke-width="4" stroke-linecap="round"/>`;
    if (!winter) L.ground += [[-18, -66, 20], [14, -70, 22], [0, -86, 24], [-4, -62, 18]].map(([x, y, rr], i) => `<circle cx="${x}" cy="${y}" r="${rr}" fill="${sh(se.leaf[i % 2], 0)}"/>`).join('');
    else L.ground += `<path d="M-18,-64l-6,-8M16,-68l6,-8" stroke="${A.scene19}" stroke-width="3"/><path d="M-20,-63h8M12,-67h8" stroke="${A.white}" stroke-width="3" stroke-linecap="round"/>`;
    if (snow && !winter) L.ground += `<path d="M-30,-80Q0,-114 30,-82Q0,-100 -30,-80Z" fill="${A.white}"/>`;
    L.ground += `</g>`;
  }
  if (has('fence')) for (let x = 8; x < 400; x += 22) L.ground += `<path d="M${x},232v-26l5,-6l5,6v26Z" fill="${sh(A.white, 0)}" stroke="${A.scene30}" stroke-width="1.2"/>` + (x < 390 ? `<path d="M${x + 8},212h22M${x + 8},224h22" stroke="${sh(A.white, 0)}" stroke-width="3"/>` : '') + (snow ? `<path d="M${x},206l5,-6l5,6Z" fill="${A.white}"/>` : '');
  /* 第二批背景裝置（petPropArt.ts）：室外、室內限定的不在另一種場景出現 */
  const deco = petBgDecorLayers(B.props, { A, sh, night, snow, winter, rain, indoor, season: ssn, leaf: [se.leaf[0], se.leaf[1]] }, (k) => (B.layout as Record<string, number> | undefined)?.[k]);
  for (const k of Object.keys(deco) as (keyof typeof deco)[]) L[k] += deco[k];
  if (has('lamp') && night) glowW += `<circle cx="${r(petPropX(B, 'lamp'))}" cy="168" r="60" fill="url(#${id}lamp)"/>`;

  /* 整體光線：時段濾色＋暗角；室內夜晚是暖色燈光 */
  fx += indoor && night ? `<rect x="-200" width="800" height="300" fill="${A.bgRoomNight}" opacity=".22"/><rect x="-200" width="800" height="300" fill="${A.bgRoomWarm}" opacity=".06"/>`
    : ta ? `<rect x="-200" width="800" height="300" fill="${tc('Tint')}" opacity="${r(ta * 0.45)}"/>` : '';
  fx += `<rect x="-200" width="800" height="300" fill="url(#${id}vig)"/>`;
  return { sky: skyS, layers: L, night: glowW, fx, indoor, refl: rain && !indoor };
}

/** 靜態背景（卡片用）：各層不位移直接疊；fx 疊在擺設之上、寵物之下 */
export function petSceneSvg(B: PetScene, t: PetTime, C: PetArtColors, id = 's'): { bg: string; night: string } {
  const s = petSceneLayers(B, t, C, id);
  return { bg: s.sky + PET_LAYERS.map((k) => s.layers[k]).join(''), night: s.night + s.fx };
}

function roundTree(x: number, y: number, s: number, leaf: string, trunk: string, snow: boolean, A: PetArtColors['art']) {
  return `<g transform="translate(${r(x)},${r(y)}) scale(${r(s)})"><rect x="-3" y="-22" width="6" height="22" fill="${trunk}"/><circle cy="-30" r="16" fill="${leaf}"/><circle cx="-10" cy="-22" r="11" fill="${leaf}"/><circle cx="10" cy="-23" r="12" fill="${leaf}"/>${snow ? `<path d="M-14,-36Q0,-52 14,-36Q0,-42 -14,-36Z" fill="${A.white}"/>` : ''}</g>`;
}
function pine(x: number, y: number, s: number, col: string, snow: boolean, A: PetArtColors['art']) {
  return `<g transform="translate(${r(x)},${y}) scale(${r(s)})"><path d="M0,-58L-12,-30H-6L-16,-8H-7L-20,0H20L7,-8H16L6,-30H12Z" fill="${col}"/>${snow ? `<path d="M0,-58L-6,-44Q0,-40 6,-44Z M-8,-28Q0,-24 8,-28L5,-31Q0,-28 -5,-31Z" fill="${A.white}" opacity=".9"/>` : ''}</g>`;
}
function bigTree(x: number, y: number, s: number, leaf: string, trunk: string, snow: boolean, bare: boolean, A: PetArtColors['art']) {
  let h = `<g transform="translate(${r(x)},${y}) scale(${r(s)})"><path d="M-7,0L-5,-60H5L7,0Z" fill="${trunk}"/><path d="M-6,0Q-14,2 -18,6M6,0Q14,2 18,6" stroke="${trunk}" stroke-width="4" fill="none"/><path d="M0,-44L-18,-70M2,-50L20,-74" stroke="${trunk}" stroke-width="4" stroke-linecap="round"/>`;
  if (!bare) h += `<circle cx="-20" cy="-74" r="22" fill="${leaf}"/><circle cx="18" cy="-78" r="24" fill="${leaf}"/><circle cy="-96" r="26" fill="${leaf}"/><circle cx="-6" cy="-70" r="18" fill="${leaf}"/><circle cx="-8" cy="-100" r="10" fill="${A.white}" opacity=".12"/>`;
  if (snow || bare) h += `<path d="M-22,-72l-4,-6M20,-76l5,-6" stroke="${trunk}" stroke-width="3"/>` + (snow ? `<path d="M-40,-80Q-20,-100 0,-118Q20,-104 40,-82Q20,-96 0,-108Q-20,-94 -40,-80Z" fill="${A.white}"/>` : '');
  return h + '</g>';
}
/** 天際線；near＝近景大樓（窗格、屋頂水塔），夜晚窗燈隨機亮、少數會閃 */
function skyline(rr: () => number, hmin: number, hmax: number, col: string, night: boolean, lit: number, snow: boolean, near: boolean, A: PetArtColors['art']) {
  let h = '', x = -10;
  const base = 228;
  while (x < LW + 10) {
    const w = 24 + rr() * (near ? 34 : 26), hh = hmin + rr() * (hmax - hmin);
    h += `<rect x="${r(x)}" y="${r(base - hh)}" width="${r(w - 3)}" height="${r(hh)}" fill="${col}"/>`;
    if (near) {
      if (rr() < 0.45) { const tx = x + 4 + rr() * (w - 18); h += `<rect x="${r(tx)}" y="${r(base - hh - 9)}" width="10" height="9" rx="2" fill="${mixC(col, A.white, 0.25)}"/>`; }
      const off = mixC(col, night ? A.black : A.bgWinDay, night ? 0.2 : 0.35);
      for (let wy = base - hh + 8; wy < base - 10; wy += 11) for (let wx = x + 4; wx < x + w - 9; wx += 8) {
        const on = night && rr() < lit;
        h += `<rect x="${r(wx)}" y="${r(wy)}" width="4" height="5" fill="${on ? A.bgWinLit : off}"${on && rr() < 0.08 ? ' class="flick"' : ''}/>`;
      }
    } else if (night) for (let k = 0; k < hh / 12; k++) if (rr() < lit) h += `<rect x="${r(x + 3 + rr() * (w - 9))}" y="${r(base - hh + 5 + rr() * (hh - 10))}" width="2.5" height="3" fill="${A.bgWinLit}" opacity=".8"/>`;
    if (snow) h += `<rect x="${r(x - 1)}" y="${r(base - hh - 2)}" width="${r(w - 1)}" height="4" rx="2" fill="${A.white}"/>`;
    x += w;
  }
  return h;
}
/** 台灣街景：騎樓、鐵窗、冷氣、直式招牌、屋頂水塔、電線桿、機車 */
function shophouses(rr: () => number, night: boolean, snow: boolean, sh: (c: string, d: number) => string, t: PetTime, A: PetArtColors['art']) {
  const signs = ['麵', '藥', '茶', '冰', '飯', '書', '修', '豆花', '早餐', '五金'];
  const walls = [A.bgWall1, A.bgWall2, A.bgWall3, A.bgWall4, A.bgWall5, A.bgWall6];
  const signC = [A.bgSign1, A.bgSign2, A.bgSign3, A.bgSign4, A.bgSign5, A.bgSign6];
  let h = '', x = 0, i = 0;
  while (x < LW) {
    const w = 72 + rr() * 34, fl = 2 + Math.floor(rr() * 3), top = 228 - 34 - fl * 30, wc = sh(walls[i % 6], 0.3), ink = mixC(wc, A.black, 0.45);
    h += `<rect x="${r(x)}" y="${r(top)}" width="${r(w)}" height="${r(228 - top)}" fill="${wc}"/><rect x="${r(x)}" y="${r(top)}" width="${r(w)}" height="4" fill="${mixC(wc, A.black, 0.15)}"/>`;
    /* 騎樓：一樓內縮陰影＋柱子，夜晚店內亮燈 */
    const shop = night ? (i % 3 === 1 ? A.bgShopCool : A.bgShopLit) : mixC(wc, A.bgShade, 0.55);
    h += `<rect x="${r(x)}" y="194" width="${r(w)}" height="34" fill="${shop}" opacity="${night ? 0.85 : 1}"/><rect x="${r(x)}" y="194" width="${r(w)}" height="5" fill="${A.black}" opacity=".18"/><rect x="${r(x)}" y="194" width="7" height="34" fill="${mixC(wc, A.black, 0.08)}"/>`;
    for (let f = 0; f < fl; f++) {
      const wy = top + 10 + f * 30, ww = w - 28, lit = night && rr() < 0.55;
      h += `<rect x="${r(x + 14)}" y="${r(wy)}" width="${r(ww)}" height="16" fill="${lit ? A.bgWinLit : sh(t === 'day' || t === 'dawn' ? A.bgWinBlue : A.bgWinDim, 0.3)}"/>`;
      let grid = ''; for (let gx = x + 18; gx < x + 14 + ww; gx += 6) grid += `M${r(gx)},${r(wy - 2)}v20`;
      h += `<path d="${grid}M${r(x + 12)},${r(wy - 2)}h${r(ww + 4)}M${r(x + 12)},${r(wy + 18)}h${r(ww + 4)}" stroke="${ink}" stroke-width="1.1"/>`;
      if (rr() < 0.6) h += `<rect x="${r(x + 14 + rr() * (ww - 16))}" y="${r(wy + 18)}" width="14" height="9" rx="1" fill="${sh(A.bgAC, 0.3)}"/>`;
    }
    if (rr() < 0.6) { const tx = x + 10 + rr() * (w - 30); h += `<g transform="translate(${r(tx)},${r(top - 12)})"><rect width="16" height="12" rx="3" fill="${sh(A.bgTank, 0.3)}"/><path d="M2,12v3M14,12v3" stroke="${sh(A.bgTankLeg, 0.3)}" stroke-width="1.5"/></g>`; }
    if (snow) h += `<rect x="${r(x - 1)}" y="${r(top - 3)}" width="${r(w + 2)}" height="5" rx="2" fill="${A.white}"/>`;
    const sc = signC[i % 6], tx = signs[i % signs.length], sh2 = tx.length * 13 + 8;
    h += `<g transform="translate(${r(x + w - 14)},${150 - (i % 2) * 14})"><rect width="13" height="${sh2}" rx="2" fill="${night ? mixC(sc, A.white, 0.25) : sc}"${night ? ` class="neon" style="animation-delay:${r(i * 0.7)}s"` : ''}/><rect x="1" y="1" width="11" height="${sh2 - 2}" rx="1.5" fill="none" stroke="${A.white}" stroke-width=".8" opacity=".7"/>`
      + [...tx].map((c, k) => `<text x="6.5" y="${15 + k * 13}" font-size="10" text-anchor="middle" fill="${A.white}" font-weight="700">${c}</text>`).join('') + `</g>`;
    x += w; i++;
  }
  const pole = sh(A.bgPole, 0.25);
  for (let px = 60; px < LW; px += 200) h += `<rect x="${px - 2}" y="120" width="4" height="108" fill="${pole}"/><path d="M${px - 10},128h20M${px - 8},136h16" stroke="${pole}" stroke-width="2"/><path d="M${px - 10},128Q${px + 90},150 ${px + 190},128M${px - 8},136Q${px + 92},156 ${px + 192},136" stroke="${A.bgTire}" stroke-width=".8" fill="none" opacity=".6"/>`;
  for (let k = 0; k < 5; k++) { const mx = 30 + k * 160 + rr() * 30; h += `<g transform="translate(${r(mx)},226)"><circle cx="-9" cy="-4" r="4" fill="${A.bgTire}"/><circle cx="9" cy="-4" r="4" fill="${A.bgTire}"/><path d="M-12,-6Q-10,-14 -2,-14H6L12,-6Z" fill="${sh(signC[(k * 2) % 6], 0.2)}"/><path d="M8,-14L11,-22" stroke="${A.bgTire}" stroke-width="1.6"/><rect x="-8" y="-17" width="10" height="3" rx="1.5" fill="${A.bgTire}"/></g>`; }
  return h;
}
/** 室內：牆面挖兩扇窗看到外面的天空與天氣；窗簾、書櫃、相框、時鐘、立燈 */
/** 室內牆面顏色：由 tokens 混色（不寫死色碼） */
export function petRoomWallColor(wall: string, A: PetArtColors['art']): string {
  const base = A.bgRoomWall;
  return wall === 'mint' ? mixC(base, A.bgPine, 0.22) : wall === 'peach' ? mixC(base, A.bgPetal, 0.45) : wall === 'sky' ? mixC(base, A.bgGlassTint, 0.7) : wall === 'stone' ? mixC(A.bgWall3, base, 0.3) : base;
}
function room(night: boolean, sh: (c: string, d: number) => string, snow: boolean, A: PetArtColors['art'], id: string, wallK: string) {
  const day = petRoomWallColor(wallK, A);
  const wall = night ? mixC(A.bgRoomWallNight, day, 0.18) : sh(day, 0.05), wd = mixC(wall, A.black, 0.08), fr = night ? A.bgFrameNight : A.white;
  let h = `<path d="M-16,-20H${LW + 16}V232H-16Z M130,50H290V170H130Z M560,40H640V180H560Z" fill="${wall}" fill-rule="evenodd"/>`;
  for (let x = 0; x < LW; x += 24) { const wy = x >= 130 && x < 290 ? [50, 170] : x >= 560 && x < 640 ? [40, 180] : null; h += `<path d="${wy ? `M${x},-20h10V${wy[0]}H${x}ZM${x},${wy[1]}h10V232H${x}Z` : `M${x},-20h10V232H${x}Z`}" fill="${wd}" opacity=".35"/>`; }
  for (const [x, y, w, hh] of [[130, 50, 160, 120], [560, 40, 80, 140]]) {
    h += `<rect x="${x}" y="${y}" width="${w}" height="${hh}" fill="${A.bgGlassTint}" opacity=".12"/><path d="M${x + 6},${y + hh - 6}L${r(x + w * 0.45)},${y + 6}" stroke="${A.white}" stroke-width="8" opacity=".12"/>`;
    h += `<rect x="${x}" y="${y}" width="${w}" height="${hh}" fill="none" stroke="${fr}" stroke-width="6"/><path d="M${x + w / 2},${y}V${y + hh}" stroke="${fr}" stroke-width="4"/><rect x="${x - 8}" y="${y + hh}" width="${w + 16}" height="6" fill="${fr}"/>`;
    if (snow) h += `<path d="M${x + 3},${y + hh - 3}q12,-8 20,0q10,-6 18,0V${y + hh - 3}Z" fill="${A.white}" opacity=".9"/>`;
    const cu = sh(A.bgCurtain, 0.1);
    h += `<path d="M${x - 22},${y - 10}Q${x - 8},${y + hh * 0.5} ${x - 18},${y + hh + 30}H${x + 4}Q${x - 2},${y + hh * 0.5} ${x + 6},${y - 10}Z" fill="${cu}"/><path d="M${x + w + 22},${y - 10}Q${x + w + 8},${y + hh * 0.5} ${x + w + 18},${y + hh + 30}H${x + w - 4}Q${x + w + 2},${y + hh * 0.5} ${x + w - 6},${y - 10}Z" fill="${cu}"/><rect x="${x - 30}" y="${y - 14}" width="${w + 60}" height="4" rx="2" fill="${A.bgWoodDark}"/>`;
  }
  h += `<g transform="translate(360,232)"><rect x="0" y="-130" width="80" height="130" fill="${sh(A.bgShelf, 0.05)}"/>`;
  const br = seed(13), bc = [A.bgSign1, A.bgSign2, A.bgSign3, A.bgSign4, A.bgSign6, A.bgBook];
  for (let s = 0; s < 4; s++) { let bx = 6; const y = -124 + s * 31; for (;;) { const w = 5 + br() * 6, hh = 18 + br() * 8; if (bx + w > 74) break; h += `<rect x="${r(bx)}" y="${r(y + 26 - hh)}" width="${r(w)}" height="${r(hh)}" fill="${sh(bc[Math.floor(br() * 6)], 0.08)}"/>`; bx += w + 1; } h += `<rect x="3" y="${y + 26}" width="74" height="4" fill="${sh(A.bgShelfBoard, 0.05)}"/>`; }
  h += `</g>`;
  h += `<g transform="translate(470,90)"><rect x="-20" y="-16" width="40" height="32" fill="${A.white}" stroke="${A.bgWoodDark}" stroke-width="3"/><path d="M-16,10L-4,-4L4,4L10,-2L16,10Z" fill="${A.season11}"/><circle cx="10" cy="-8" r="3" fill="${A.bgSign3}"/></g>`;
  h += `<g transform="translate(720,80)"><circle r="14" fill="${A.white}" stroke="${A.bgLampPole}" stroke-width="3"/><path d="M0,0V-9M0,0L6,3" stroke="${A.ink}" stroke-width="2" stroke-linecap="round"/></g>`;
  /* 通往院子的門（寵物從這裡進出） */
  const dr = night ? A.bgWoodNight : sh(A.bgWoodDark, 0.05), dl = mixC(dr, A.white, 0.18);
  h += `<g transform="translate(0,232)"><rect x="0" y="-146" width="44" height="146" fill="${mixC(wall, A.black, 0.2)}"/><rect x="3" y="-142" width="38" height="142" rx="2" fill="${dr}"/><rect x="8" y="-132" width="28" height="54" rx="2" fill="${dl}"/><rect x="8" y="-70" width="28" height="56" rx="2" fill="${dl}"/><rect x="11" y="-128" width="22" height="20" fill="${A.bgGlassTint}" opacity=".5"/><circle cx="34" cy="-72" r="2.6" fill="${A.bgLampOn}"/><rect x="10" y="-20" width="24" height="20" rx="9" fill="${mixC(dr, A.black, 0.25)}"/></g>`;
  h += `<g transform="translate(690,232)"><path d="M-2,0V-110" stroke="${A.bgLampPole}" stroke-width="3"/><path d="M-16,-110H14L8,-134H-10Z" fill="${night ? A.bgLampOn : A.bgLampOff}"/><ellipse cx="0" cy="0" rx="12" ry="3" fill="${A.bgLampPole}"/>${night ? `<circle cx="-1" cy="-110" r="70" fill="url(#${id}lamp)"/>` : ''}</g>`;
  return h + `<rect x="-16" y="222" width="${LW + 32}" height="10" fill="${mixC(wall, A.black, 0.25)}"/>`;
}
function groundSvg(B: PetScene, se: { g: string[]; leaf: string[] }, sh: (c: string, d: number) => string, night: boolean, rain: boolean, snow: boolean, indoor: boolean, A: PetArtColors['art'], id: string) {
  let h = '', gk: string = B.ground;
  const g = seed(11), full = `x="-16" y="228" width="${LW + 32}" height="80"`;
  if (snow && !indoor && (gk === 'grass' || gk === 'sand')) gk = 'snow';
  if (gk === 'grass') {
    const c0 = sh(se.g[0], 0.05), c1 = sh(se.g[1], 0.05), hi = mixC(c0, A.white, 0.25);
    h += `<rect ${full} fill="${c0}"/>`;
    for (let i = 0; i < 6; i++) h += `<rect x="${i * 140 - 16}" y="228" width="70" height="80" fill="${c1}" opacity=".18"/>`;
    for (let i = 0; i < 160; i++) { const x = g() * LW, y = 232 + Math.pow(g(), 0.8) * 66, s = 0.5 + (y - 228) / 50; h += `<path d="M${r(x)},${r(y)}l${r(1.5 * s)},${r(-6 * s)}l${r(1.2 * s)},${r(6 * s)}l${r(1.6 * s)},${r(-4.5 * s)}l${r(s)},${r(4.5 * s)}" fill="none" stroke="${i % 3 ? c1 : hi}" stroke-width="${r(1 + s * 0.4)}" stroke-linejoin="round"/>`; }
    if (petSeasonOf(B, Date.now()) === 'spring') for (let i = 0; i < 30; i++) h += `<circle cx="${r(g() * LW)}" cy="${r(236 + g() * 60)}" r="1.6" fill="${[A.white, A.bgPetal, A.bgPollen][i % 3]}"/>`;
    if (petSeasonOf(B, Date.now()) === 'autumn') for (let i = 0; i < 40; i++) h += `<ellipse rx="3" ry="1.6" transform="translate(${r(g() * LW)},${r(236 + g() * 60)}) rotate(${r(g() * 180)})" fill="${[A.season17, A.season18, A.stage5][i % 3]}"/>`;
  } else if (gk === 'snow') {
    h += `<rect ${full} fill="${sh(A.bgSnow, 0.02)}"/><path d="M-16,232${Array.from({ length: 21 }, (_, i) => `Q${i * 40 + 4},${226 + (i % 2) * 3} ${i * 40 + 24},232`).join('')}V240H-16Z" fill="${A.white}"/>`;
    for (let i = 0; i < 40; i++) h += `<ellipse cx="${r(g() * LW)}" cy="${r(240 + g() * 56)}" rx="${r(8 + g() * 16)}" ry="2.5" fill="${sh(A.bgSnowShade, 0.05)}" opacity=".7"/>`;
    for (let k = 0; k < 9; k++) h += `<ellipse cx="${232 + k * 14}" cy="${292 - k * 4}" rx="2.6" ry="1.4" fill="${sh(A.bgPrint, 0)}"/>`;
  } else if (gk === 'sand') {
    h += `<rect ${full} fill="${sh(A.bgSand, 0.05)}"/><rect x="-16" y="228" width="${LW + 32}" height="12" fill="${sh(A.bgSandWet, 0.05)}"/>`;
    if (B.far === 'sea') h += `<path class="foam" d="M-16,232${Array.from({ length: 41 }, (_, i) => `Q${i * 20 - 6},${236 + (i % 2) * 2} ${i * 20 + 4},232`).join('')}V228H-16Z" fill="${A.white}" opacity="${night ? 0.4 : 0.85}"/>`;
    for (let i = 0; i < 30; i++) h += `<path d="M${r(g() * LW)},${r(246 + g() * 50)}q8,-3 16,0" stroke="${sh(A.bgSandLine, 0.05)}" stroke-width="1.4" fill="none"/>`;
    for (let i = 0; i < 8; i++) { const x = g() * LW, y = 256 + g() * 36; h += i % 3 ? `<path d="M${r(x)},${r(y)}a4,4 0 0 1 8,0Z" fill="${A.bgShell}"/>` : `<path transform="translate(${r(x)},${r(y)}) scale(.5)" d="M0,-10L3,-3L10,-3L4,2L6,9L0,5L-6,9L-4,2L-10,-3L-3,-3Z" fill="${A.bgStar}"/>`; }
  } else if (gk === 'brick') {
    const b0 = sh(A.bgBrick, 0.05), b1 = sh(A.bgBrickDark, 0.05), mo = mixC(b0, A.white, 0.35);
    h += `<rect ${full} fill="${b0}"/>`;
    let y = 230, i = 0;
    while (y < 300) { const hh = 4 + (y - 228) * 0.12, bw = 14 + (y - 228) * 0.5; h += `<path d="M-16,${r(y + hh)}H${LW + 16}" stroke="${mo}"/>`; for (let x = (i % 2) * bw * 0.5 - 16; x < LW + 16; x += bw) { h += `<path d="M${r(x)},${r(y)}v${r(hh)}" stroke="${mo}"/>`; if (g() < 0.2) h += `<rect x="${r(x + 1)}" y="${r(y + 0.5)}" width="${r(bw - 2)}" height="${r(hh - 1)}" fill="${b1}"/>`; } y += hh + 1; i++; }
    h += `<rect x="-16" y="228" width="${LW + 32}" height="3" fill="${sh(A.bgCurb, 0.1)}"/>`;
    if (snow && !indoor) h += `<rect ${full} fill="${A.white}" opacity=".55"/>`;
  } else {
    const w0 = night && indoor ? A.bgWoodNight : sh(A.bgWood, 0.03), w1 = mixC(w0, A.black, 0.18);
    h += `<rect ${full} fill="${w0}"/>`;
    let y = 228, i = 0;
    while (y < 300) { const hh = 6 + (y - 228) * 0.22; h += `<path d="M-16,${r(y)}H${LW + 16}" stroke="${w1}" stroke-width="1.2"/>`; for (let x = ((i * 37) % 90) - 16; x < LW + 16; x += 90) h += `<path d="M${r(x)},${r(y)}v${r(hh)}" stroke="${w1}"/>`; for (let k = 0; k < 10; k++) h += `<path d="M${r(g() * LW)},${r(y + hh * 0.5)}h${r(10 + g() * 18)}" stroke="${w1}" stroke-width=".6" opacity=".5"/>`; y += hh; i++; }
    if (gk === 'carpet') h += `<g transform="translate(200,264)"><ellipse rx="160" ry="30" fill="${sh(A.bgRug, 0.03)}"/><ellipse rx="140" ry="23" fill="none" stroke="${sh(A.bgRugLine, 0.03)}" stroke-width="3" stroke-dasharray="7 5"/><ellipse rx="96" ry="14" fill="${sh(A.bgRugIn, 0.03)}"/></g>`;
    if (snow && !indoor) h += `<rect ${full} fill="${A.white}" opacity=".5"/>`;
  }
  /* 雨天：水窪映出天色 */
  if (rain && !indoor) for (const [x, y, w] of [[150, 282, 34], [300, 290, 26], [520, 278, 40], [660, 286, 22]]) h += `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${r(w * 0.16)}" fill="url(#${id}sky)" opacity=".8"/><ellipse cx="${x}" cy="${y}" rx="${w}" ry="${r(w * 0.16)}" fill="none" stroke="${A.black}" stroke-opacity=".08"/>`;
  return h;
}

/** 擺設的預設位置（橫向 x，畫面寬 400）；玩家可在自訂畫面左右移動（scene.layout） */
export const PET_PROP_X: Readonly<Record<string, number>> = { bed: 78, bowl: 330, plant: 374, lamp: 128, rug: 200, toybox: 290, cushion: 300, sofa: 92, cattree: 32, fishtank: 356, swing: 312, shelf: 50, balloons: 286, tent: 330, pool: 122, piano: 66, mailbox: 22, bench: 252, clock: 112, hammock: 300, telescope: 364, ...PET_FURNITURE_X, ...PET_WALL_DECOR_X };
/** 擺設目前的位置（自訂位置優先） */
export const petPropX = (B: { layout?: Partial<Record<string, number>> }, k: string): number => B.layout?.[k] ?? PET_PROP_X[k] ?? 200;

/** 擺設：碗反映飽足、窩反映乾淨、夜晚路燈會亮；球在 ballX；位置依 petPropX（地墊最先畫，壓在其他擺設下面） */
/**
 * 用傢俱時蓋在寵物前面的前緣（浴缸、搖籃、玩具箱、戲水池）：寵物看起來在裡面，而不是坐在外面。
 * 座標以擺設的錨點為原點（與 petPropsSvg／petFurnitureSvg 畫的位置對齊）。
 */
/** 帳篷門洞（加高到寵物的臉看得到） */
const PET_TENT_DOOR = 'M-17,0C-17,-34 17,-34 17,0Z';
export const PET_FURN_FRONT: Readonly<Record<string, { y: number; draw: (A: PetArtColors['art']) => string }>> = {
  bathtub: { y: 256, draw: (A) => `<path d="M-40,-26H40Q40,0 24,0H-24Q-40,0 -40,-26Z" fill="${A.white}" stroke="${petDarken(A.props2, 0.35)}" stroke-width="1.3"/><path d="M-34,-2l-4,6M34,-2l4,6" stroke="${A.props3}" stroke-width="3" stroke-linecap="round"/><path d="M-42,-26H42" stroke="${A.props2}" stroke-width="3" stroke-linecap="round"/>${[[-26, -28, 6], [-14, -30, 7], [16, -30, 7], [28, -28, 5]].map(([x, y, rr]) => `<circle cx="${x}" cy="${y}" r="${rr}" fill="${A.fx4}" stroke="${A.fx5}" stroke-width=".8"/>`).join('')}` },
  cradle: { y: 256, draw: (A) => `<path d="M-30,-34Q-30,-8 0,-8Q30,-8 30,-34Z" fill="${A.props7}" stroke="${petDarken(A.props7, 0.35)}" stroke-width="1.3"/>${[-20, -10, 0, 10, 20].map((x) => `<path d="M${x},-10V-34" stroke="${petDarken(A.props7, 0.2)}" stroke-width="1"/>`).join('')}<path d="M-30,-34H30" stroke="${A.props9}" stroke-width="2.6" stroke-linecap="round"/>` },
  /* 搖椅：座板與扶手蓋在寵物前面，看起來坐進椅子裡（椅背在後面） */
  rocker: { y: 254, draw: (A) => `<rect x="-20" y="-28" width="40" height="6" rx="2" fill="${A.props9}"/><path d="M14,-28V-40H20" stroke="${A.props9}" stroke-width="2.6" fill="none" stroke-linecap="round"/>` },
  /* 吊床：布兜在寵物前面，看起來躺在吊床裡（跟著吊床一起晃） */
  hammock: { y: 254, draw: (A) => `<g class="sway" style="transform-origin:0 -52px"><path d="M-38,-52Q0,-14 38,-52Q0,0 -38,-52Z" fill="${A.props13}"/><path d="M-38,-52Q0,-14 38,-52" fill="none" stroke="${A.props13}" stroke-width="10" stroke-linecap="round"/><path d="M-36,-52Q0,-18 36,-52" fill="none" stroke="${A.props16}" stroke-width="1.6" stroke-dasharray="4 3"/><path d="M-30,-42Q0,-10 30,-42" fill="none" stroke="${A.white}" stroke-width="1" opacity=".4"/></g>` },
  toybox: { y: 258, draw: (A) => `<rect x="-22" y="-28" width="44" height="28" rx="3" fill="${A.props16}" stroke="${A.props17}" stroke-width="1.4"/><path d="M-20,-19h40M-20,-10h40" stroke="${A.props17}" stroke-width=".9" opacity=".5"/>` },
  /* 帳篷：門洞以外的布蓋在寵物前面，看起來躲在裡面探出頭 */
  tent: { y: 256, draw: (A) => `<path d="M-38,0L0,-66L38,0Z${PET_TENT_DOOR}" fill="${A.props4}" fill-rule="evenodd" stroke="${petDarken(A.props4, 0.3)}" stroke-width="1.4" stroke-linejoin="round"/><path d="M-19,-33L0,-66L4,-59L-14,-25ZM19,-33L8,-52L12,-58L24,-24Z" fill="${A.white}" opacity=".35"/><path d="M-17,0Q-12,-22 0,-27Q-11,-16 -10,0Z" fill="${A.props13}" opacity=".9"/>` },
  /* 寵物隧道：整條隧道蓋在寵物前面，鑽進去就看不到 */
  tunnel: { y: PET_FURNITURE.tunnel.y, draw: (A) => PET_FURNITURE.tunnel.draw({ A, night: false }).replace(/^<ellipse[^>]*\/>/, '') },
  pool: { y: 270, draw: (A) => `<path d="M-48,0A48,12 0 0 0 48,0L42,-1A42,8.5 0 0 1 -42,-1Z" fill="${A.props10}"/><path d="M-42,-1A42,8.5 0 0 0 42,-1A42,4 0 0 0 -42,-1Z" fill="${A.props15}" opacity=".75"/><path d="M-30,3q6,-2 12,0t12,0M8,4q6,-2 12,0" fill="none" stroke="${A.white}" stroke-width="1.2" opacity=".7"/>` },
};
/** 擺設 k 在 x 的前緣；沒有前緣的回空字串 */
export function petFurnFrontSvg(k: string, x: number, C: PetArtColors): string {
  const f = PET_FURN_FRONT[k];
  return f ? `<g transform="translate(${r(x)},${f.y + PET_FAR_DY})">${f.draw(C.art)}</g>` : '';
}

export function petPropsSvg(B: PetScene, look: { full: number; clean: number }, t: PetTime, ballX: number, ballK: string, C: PetArtColors): string {
  const has = (k: string) => (B.props as readonly string[]).includes(k), X = (k: string) => r(petPropX(B, k)), A = C.art;
  let h = '';
  const shd = (rx: number, cy = 2) => `<ellipse cy="${cy}" rx="${rx}" ry="${r(rx * 0.12 + 2)}" fill="${A.black}" opacity=".12"/>`, night = t === 'night';
  if (has('rug')) h += `<g data-k=\"rug\" transform=\"translate(${X('rug')},266)"><ellipse rx="64" ry="12" fill="${A.props10}"/><ellipse rx="56" ry="9.5" fill="none" stroke="${A.props14}" stroke-width="1.2" opacity=".6"/><ellipse rx="52" ry="8" fill="none" stroke="${A.white}" stroke-width="1.6" stroke-dasharray="5 4" opacity=".75"/>${[-36, -18, 0, 18, 36].map((x) => `<path d="M${x - 6},0L${x},-3.4L${x + 6},0L${x},3.4Z" fill="${A.props3}" opacity=".8"/>`).join('')}<ellipse rx="64" ry="12" fill="none" stroke="${A.black}" stroke-opacity=".08" stroke-width="2"/>${[-1, 1].map((sd) => [-4, -1.5, 1, 3.5].map((y) => `<path d="M${sd * 63},${y}h${sd * 6}" stroke="${A.props10}" stroke-width="1.4" stroke-linecap="round"/><circle cx="${sd * 69.5}" cy="${y}" r=".9" fill="${A.props14}"/>`).join('')).join('')}</g>`;
  /* 第二批傢俱（petPropArt.ts）：地毯之上、舊擺設之下 */
  h += petFurnitureSvg(B.props, (k) => petPropX(B, k), { A, night });
  if (has('swing')) h += `<g data-k=\"swing\" transform=\"translate(${X('swing')},248)">${shd(50)}<path d="M-46,0L-34,-104M46,0L34,-104" fill="none" stroke="${A.scene19}" stroke-width="5" stroke-linecap="round"/><path d="M-40,-102H40" stroke="${petDarken(A.scene19, 0.15)}" stroke-width="6" stroke-linecap="round"/><path d="M-43,-30L-36,-34M43,-30L36,-34" stroke="${petDarken(A.scene19, 0.2)}" stroke-width="2" stroke-linecap="round"/><circle cx="-24" cy="-102" r="2.6" fill="${A.props1}"/><circle cx="24" cy="-102" r="2.6" fill="${A.props1}"/><g class="sway"><path d="M-24,-102V-24M24,-102V-24" stroke="${A.props1}" stroke-width="1.6"/>${[-80, -60, -40].map((y) => `<path d="M-25.4,${y}h2.8M22.6,${y}h2.8" stroke="${A.props1}" stroke-width="1.4"/>`).join('')}<rect x="-29" y="-27" width="58" height="7" rx="3" fill="${A.props12}" stroke="${A.props9}" stroke-width="1.2"/><path d="M-24,-24.6h18M4,-22.6h16" stroke="${A.props9}" stroke-width=".8" opacity=".5"/></g></g>`;
  if (has('cattree')) { const p0 = `fill="${A.props7}" stroke="${A.props9}" stroke-width="1.4"`, fur = (x: number, y: number, w: number) => `<path d="M${x + 2},${y + 1}h${w - 4}" stroke="${A.white}" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>`; h += `<g data-k=\"cattree\" transform=\"translate(${X('cattree')},256)">${shd(30)}<rect x="-26" y="-8" width="52" height="10" rx="4" ${p0}/>${fur(-26, -8, 52)}<rect x="-6" y="-92" width="12" height="86" fill="${A.scene25}" stroke="${A.props9}" stroke-width="1.2"/>${Array.from({ length: 14 }, (_, i) => `<path d="M-6,${-12 - i * 6}l12,-3" stroke="${A.scene19}" stroke-width="1.3" opacity=".55"/>`).join('')}<rect x="-24" y="-50" width="36" height="8" rx="4" ${p0}/>${fur(-24, -50, 36)}<rect x="6" y="-38" width="22" height="18" rx="4" fill="${A.props8}" stroke="${A.props9}" stroke-width="1.2"/><ellipse cx="17" cy="-28" rx="6" ry="6.5" fill="${petDarken(A.props9, 0.3)}"/><rect x="-14" y="-98" width="38" height="9" rx="4.5" ${p0}/>${fur(-14, -98, 38)}<path d="M18,-89v8" stroke="${A.props9}" stroke-width="1"/><g class="sway" style="transform-origin:18px -89px"><circle cx="18" cy="-78" r="4" fill="${A.props4}"/><path d="M15,-80q3,-2 6,0" fill="none" stroke="${A.white}" stroke-width="1" opacity=".7"/></g></g>`; }
  if (has('sofa')) h += `<g data-k=\"sofa\" transform=\"translate(${X('sofa')},250)">${shd(54, 6)}<rect x="-46" y="-46" width="92" height="34" rx="12" fill="${A.props6}"/><path d="M-40,-42H40" stroke="${A.white}" stroke-width="2" stroke-linecap="round" opacity=".18"/>${[-24, 0, 24].map((x) => `<circle cx="${x}" cy="-30" r="1.6" fill="${petDarken(A.props6, 0.25)}"/>`).join('')}<path d="M-12,-44v26M12,-44v26" stroke="${petDarken(A.props6, 0.15)}" stroke-width="1" opacity=".6"/><rect x="-40" y="-22" width="80" height="18" rx="6" fill="${A.props13}"/><path d="M-36,-19H-4M4,-19H36" stroke="${A.white}" stroke-width="1.6" stroke-linecap="round" opacity=".3"/><path d="M0,-21v16" stroke="${A.props6}" stroke-width="1.4" opacity=".6"/><path d="M-38,-8H-2M2,-8H38" stroke="${petDarken(A.props13, 0.2)}" stroke-width="1" stroke-dasharray="2 2" opacity=".7"/><rect x="-54" y="-30" width="16" height="28" rx="7" fill="${A.props6}"/><rect x="38" y="-30" width="16" height="28" rx="7" fill="${A.props6}"/><path d="M-50,-26q4,-2 8,0M42,-26q4,-2 8,0" fill="none" stroke="${A.white}" stroke-width="1.4" stroke-linecap="round" opacity=".25"/><rect x="-46" y="-4" width="92" height="6" rx="2" fill="${A.props17}"/><path d="M-42,2v6M42,2v6" stroke="${A.props9}" stroke-width="4" stroke-linecap="round"/><rect x="-30" y="-40" width="18" height="14" rx="5" fill="${A.props3}" transform="rotate(-8 -21 -33)"/><path d="M-27,-36l12,-2" stroke="${A.props5}" stroke-width="1" stroke-dasharray="2 2" transform="rotate(-8 -21 -33)"/><rect x="14" y="-41" width="16" height="13" rx="5" fill="${A.props4}" transform="rotate(10 22 -34)"/></g>`;
  if (has('fishtank')) { const gr = seed(11); h += `<g data-k=\"fishtank\" transform=\"translate(${X('fishtank')},252)">${shd(28)}<rect x="-24" y="-16" width="48" height="18" rx="2" fill="${A.props9}"/><path d="M-20,-10h40M-20,-4h40" stroke="${petDarken(A.props9, 0.2)}" stroke-width=".8"/><circle cx="0" cy="-7" r="1.4" fill="${A.props3}"/>${night ? `<rect x="-34" y="-64" width="68" height="56" rx="14" fill="${A.props15}" opacity=".22"/>` : ''}<rect x="-26" y="-56" width="52" height="40" rx="3" fill="${A.props15}" fill-opacity="${night ? 0.7 : 0.45}" stroke="${A.props1}" stroke-width="1.6"/><rect x="-27" y="-59" width="54" height="4" rx="1.5" fill="${A.props1}"/>${night ? `<rect x="-20" y="-55" width="40" height="2" fill="${A.scene11}" opacity=".8"/>` : ''}<path d="M-25,-48H25" stroke="${A.white}" stroke-width="1.4" opacity=".7"/><path d="M-26,-18H26V-21Q0,-24 -26,-21Z" fill="${A.scene25}"/>${Array.from({ length: 10 }, () => `<circle cx="${r(-23 + gr() * 46)}" cy="${r(-19.5 + gr() * 2)}" r="1" fill="${[A.props12, A.white, A.props4][Math.floor(gr() * 3)]}"/>`).join('')}<path d="M-16,-20q-4,-12 2,-22M-12,-20q4,-10 -1,-18M18,-20q3,-8 -1,-14" fill="none" stroke="${A.pet17}" stroke-width="2" stroke-linecap="round"/><path d="M12,-20q0,-5 4,-6q2,4 -1,6Z" fill="${A.props11}"/><g class="bob"><g transform="translate(8,-34)"><ellipse rx="6" ry="3.6" fill="${A.props5}"/><path d="M5,0l5,-4v8Z" fill="${A.props5}"/><path d="M-1,-3.4v6.8" stroke="${A.white}" stroke-width="1.2" opacity=".7"/><circle cx="-3" cy="-0.6" r=".9" fill="${A.ink}"/></g><g transform="translate(-10,-42) scale(-.7,.7)"><ellipse rx="6" ry="3.6" fill="${A.pet15}"/><path d="M5,0l5,-4v8Z" fill="${A.pet15}"/><circle cx="-3" cy="-0.6" r="1" fill="${A.ink}"/></g></g><g class="bub"><circle cx="2" cy="-42" r="1.4" fill="none" stroke="${A.white}"/><circle cx="-1" cy="-46" r="1" fill="none" stroke="${A.white}"/><circle cx="3" cy="-50" r=".8" fill="none" stroke="${A.white}"/></g><path d="M-22,-52v26" stroke="${A.white}" stroke-width="2" stroke-linecap="round" opacity=".35"/></g>`; }
  if (has('pool')) h += `<g data-k=\"pool\" transform=\"translate(${X('pool')},270)"><ellipse cy="2" rx="50" ry="11" fill="${A.black}" opacity=".1"/><ellipse rx="48" ry="12" fill="${A.props10}"/><ellipse cy="-1" rx="42" ry="8.5" fill="${A.props15}"/><ellipse cy="-1" rx="42" ry="8.5" fill="none" stroke="${A.white}" stroke-width="1.4" opacity=".5"/><path class="wave" d="M-28,0q6,-2 12,0t12,0M6,2q6,-2 12,0t12,0" fill="none" stroke="${A.white}" stroke-width="1.2" opacity=".7"/><path d="M-48,-1q0,-4 6,-6M48,-1q0,-4 -6,-6" fill="none" stroke="${A.white}" stroke-width="1.6" stroke-linecap="round" opacity=".5"/><g class="bob" transform="translate(16,-6)"><ellipse rx="7" ry="4.5" fill="${A.props3}"/><circle cx="5" cy="-5" r="4" fill="${A.props3}"/><path d="M8.5,-5l3,1l-3,1Z" fill="${A.props5}"/><circle cx="6" cy="-6" r=".9" fill="${A.ink}"/></g></g>`;
  if (has('shelf')) h += `<g data-k=\"shelf\" transform=\"translate(${X('shelf')},252)">${shd(28)}<rect x="-24" y="-62" width="48" height="64" rx="2" fill="${A.props12}" stroke="${A.props9}" stroke-width="1.4"/><rect x="-20" y="-58" width="40" height="26" fill="${petDarken(A.props12, 0.35)}"/><rect x="-20" y="-28" width="40" height="26" fill="${petDarken(A.props12, 0.35)}"/>${[[-19, 7, A.pet20, 22], [-11, 6, A.props14, 19], [-4, 8, A.props3, 24], [5, 5, A.pet18, 20]].map(([x, w, c, ht]) => `<rect x="${x}" y="${-32 - (ht as number)}" width="${w}" height="${ht}" rx="1" fill="${c}"/>`).join('')}<rect x="11" y="-44" width="6" height="14" rx="1" fill="${A.props4}" transform="rotate(14 14 -37)"/>${[[-19, 8, A.props4, 20], [-10, 6, A.props16, 23], [-3, 7, A.white, 18]].map(([x, w, c, ht]) => `<rect x="${x}" y="${-2 - (ht as number)}" width="${w}" height="${ht}" rx="1" fill="${c}"/>`).join('')}<circle cx="12" cy="-10" r="6" fill="${A.props3}" stroke="${A.props5}" stroke-width="1"/><path d="M-22,-31H22" stroke="${A.props9}" stroke-width="1.4"/><g transform="translate(10,-62)"><path d="M-5,0L-4,-7H4L5,0Z" fill="${A.props16}"/><path d="M0,-7C-8,-14 -6,-20 0,-12C6,-20 8,-14 0,-7Z" fill="${A.pet18}"/></g></g>`;
  if (has('piano')) h += `<g data-k=\"piano\" transform=\"translate(${X('piano')},252)">${shd(34)}<rect x="-30" y="-58" width="60" height="44" rx="4" fill="${A.scene19}" stroke="${petDarken(A.scene19, 0.3)}" stroke-width="1.4"/><rect x="-26" y="-54" width="52" height="12" rx="2" fill="${petDarken(A.scene19, 0.2)}"/><path d="M-18,-50h36" stroke="${A.props3}" stroke-width="1" opacity=".6"/><rect x="-32" y="-18" width="64" height="8" rx="1.5" fill="${A.white}" stroke="${A.props1}" stroke-width="1"/>${Array.from({ length: 9 }, (_, i) => `<path d="M${-25 + i * 7},-18v8" stroke="${A.props1}" stroke-width=".6"/>`).join('')}${[-23, -16, -5, 2, 9, 20].map((x) => `<rect x="${x}" y="-18" width="3.4" height="4.6" fill="${A.ink}"/>`).join('')}<rect x="-30" y="-10" width="60" height="10" fill="${A.scene19}"/><path d="M-26,0v4M26,0v4" stroke="${petDarken(A.scene19, 0.3)}" stroke-width="3" stroke-linecap="round"/><g transform="translate(14,-66)"><path d="M0,0v-8l6,-2v8" fill="none" stroke="${A.ink}" stroke-width="1.2"/><ellipse cx="-1.6" cy="0" rx="2.2" ry="1.6" fill="${A.ink}"/><ellipse cx="4.4" cy="-2" rx="2.2" ry="1.6" fill="${A.ink}"/></g></g>`;
  if (has('tent')) h += `<g data-k=\"tent\" transform=\"translate(${X('tent')},256)">${shd(40)}<path d="M-38,0L0,-66L38,0Z" fill="${A.props4}" stroke="${petDarken(A.props4, 0.3)}" stroke-width="1.4" stroke-linejoin="round"/><path d="M-19,-33L0,-66L4,-59L-14,-25ZM19,-33L8,-52L12,-58L24,-24Z" fill="${A.white}" opacity=".35"/><path d="${PET_TENT_DOOR}" fill="${petDarken(A.props4, 0.45)}"/><path d="M-17,0Q-12,-22 0,-27Q-11,-16 -10,0Z" fill="${A.props13}"/><path d="M0,-66l-4,-8M0,-66l4,-8" stroke="${A.scene19}" stroke-width="2" stroke-linecap="round"/><path d="M4,-74l9,3l-9,3Z" fill="${A.pet20}"/>${[-30, -20, 20, 30].map((x) => `<circle cx="${x}" cy="${-Math.abs(x) * 0.3 - 2}" r="1.6" fill="${A.props3}"/>`).join('')}</g>`;
  if (has('balloons')) h += `<g data-k=\"balloons\" transform=\"translate(${X('balloons')},258)"><rect x="-5" y="-6" width="10" height="7" rx="2" fill="${A.props1}"/><g class="bob">${[[-14, -96, A.pet20], [0, -110, A.props3], [14, -94, A.props15]].map(([x, y, c]) => `<path d="M0,-6Q${(x as number) * 0.4},${(y as number) / 2} ${x},${(y as number) + 14}" fill="none" stroke="${A.props1}" stroke-width=".9"/><ellipse cx="${x}" cy="${y}" rx="11" ry="13.5" fill="${c}"/><path d="M${(x as number) - 2},${(y as number) + 13}l2,3l2,-3Z" fill="${c}"/><ellipse cx="${(x as number) - 4}" cy="${(y as number) - 5}" rx="2.6" ry="4" fill="${A.white}" opacity=".5"/>`).join('')}</g></g>`;
  if (has('telescope')) h += `<g data-k=\"telescope\" transform=\"translate(${X('telescope')},254)">${shd(20)}<path d="M0,-34L-16,0M0,-34L16,0M0,-34L0,0" stroke="${A.props1}" stroke-width="2.6" stroke-linecap="round"/><g transform="translate(0,-36) rotate(-32)"><rect x="-20" y="-6" width="40" height="12" rx="3" fill="${A.props14}" stroke="${petDarken(A.props14, 0.3)}" stroke-width="1.2"/><rect x="18" y="-8" width="8" height="16" rx="2" fill="${A.props3}"/><rect x="-26" y="-4" width="8" height="8" rx="2" fill="${A.props1}"/><path d="M-14,-3h26" stroke="${A.white}" stroke-width="1.4" opacity=".4"/></g><path class="tw" d="M24,-82l2,5l5,2l-5,2l-2,5l-2,-5l-5,-2l5,-2Z" fill="${A.props3}"/></g>`;
  if (has('hammock')) h += `<g data-k=\"hammock\" transform=\"translate(${X('hammock')},254)">${shd(44)}<path d="M-40,0V-60M40,0V-60" stroke="${A.scene19}" stroke-width="5" stroke-linecap="round"/><g class="sway" style="transform-origin:0 -52px"><path d="M-38,-52Q0,-14 38,-52" fill="none" stroke="${A.props13}" stroke-width="10" stroke-linecap="round"/><path d="M-36,-52Q0,-18 36,-52" fill="none" stroke="${A.props16}" stroke-width="1.6" stroke-dasharray="4 3"/><path d="M-30,-42Q0,-10 30,-42" fill="none" stroke="${A.white}" stroke-width="1" opacity=".4"/><ellipse cx="-22" cy="-40" rx="8" ry="5" fill="${A.white}" transform="rotate(-24 -22 -40)"/></g></g>`;
  if (has('clock')) h += `<g data-k=\"clock\" transform=\"translate(${X('clock')},252)">${shd(16)}<path d="M-14,0V-82Q0,-96 14,-82V0Z" fill="${A.scene19}" stroke="${petDarken(A.scene19, 0.3)}" stroke-width="1.4"/><circle cy="-76" r="10" fill="${A.white}" stroke="${A.props3}" stroke-width="1.6"/>${[0, 90, 180, 270].map((a) => `<circle cx="${r(Math.cos((a * Math.PI) / 180) * 7.5)}" cy="${r(-76 + Math.sin((a * Math.PI) / 180) * 7.5)}" r=".9" fill="${A.ink}"/>`).join('')}<path d="M0,-76V-82M0,-76l4,2" stroke="${A.ink}" stroke-width="1.2" stroke-linecap="round"/><rect x="-8" y="-60" width="16" height="44" rx="3" fill="${petDarken(A.scene19, 0.35)}"/><g class="sway" style="transform-origin:0 -58px"><path d="M0,-58V-26" stroke="${A.props3}" stroke-width="1.2"/><circle cy="-24" r="4.5" fill="${A.props3}" stroke="${A.props5}" stroke-width="1"/></g><rect x="-16" y="-4" width="32" height="5" rx="1.5" fill="${petDarken(A.scene19, 0.3)}"/></g>`;
  if (has('bench')) h += `<g data-k=\"bench\" transform=\"translate(${X('bench')},254)">${shd(46)}<path d="M-38,-4V8M38,-4V8M-34,-30V-4M34,-30V-4" stroke="${A.props1}" stroke-width="3.4" stroke-linecap="round"/>${[-36, -27].map((y) => `<rect x="-44" y="${y}" width="88" height="6" rx="2" fill="${A.props12}" stroke="${A.props9}" stroke-width="1"/>`).join('')}<rect x="-46" y="-10" width="92" height="7" rx="2" fill="${A.props12}" stroke="${A.props9}" stroke-width="1"/><path d="M-40,-7h20M10,-7h24" stroke="${A.white}" stroke-width="1" opacity=".35"/></g>`;
  if (has('mailbox')) h += `<g data-k=\"mailbox\" transform=\"translate(${X('mailbox')},252)">${shd(12)}<rect x="-2.5" y="-36" width="5" height="38" fill="${A.scene19}"/><path d="M-13,-36V-52Q-13,-60 0,-60Q13,-60 13,-52V-36Z" fill="${A.pet20}" stroke="${A.pet21}" stroke-width="1.4"/><path d="M-13,-52Q-13,-60 0,-60" fill="none" stroke="${A.white}" stroke-width="1.4" opacity=".35"/><rect x="-6" y="-48" width="10" height="7" rx="1" fill="${A.white}" transform="rotate(-10 -1 -44)"/><path d="M-6,-48l5,3.5l5,-4" fill="none" stroke="${A.pet15}" stroke-width=".8" transform="rotate(-10 -1 -44)"/><path d="M13,-50V-64" stroke="${A.props1}" stroke-width="1.6"/><path d="M13,-64h8v5h-8Z" fill="${A.props3}"/></g>`;
  if (has('lamp')) h += `<g data-k=\"lamp\" transform=\"translate(${X('lamp')},236)">${shd(10, 2)}${night ? `<ellipse cy="2" rx="30" ry="5" fill="${A.scene11}" opacity=".25"/>` : ''}<rect x="-2.5" y="-66" width="5" height="66" fill="${A.props1}"/><path d="M-10,-66h20l-4,-10h-12Z" fill="${A.props1}"/><circle cy="-62" r="5" fill="${night ? A.scene11 : A.props2}"/><path d="M-9,-76h18" stroke="${A.white}" stroke-width="1" opacity=".25"/><rect x="-7" y="-3" width="14" height="5" rx="2" fill="${A.props1}"/></g>`;
  if (has('flowers')) { const fr = seed(5); for (let i = 0; i < 9; i++) { const x = 170 + fr() * 80, y = 268 + fr() * 20, col = [A.pet15, A.props3, A.white, A.props4][i % 4]; h += `<path d="M${r(x)},${r(y)}v-9" stroke="${A.pet17}" stroke-width="2"/><circle cx="${r(x)}" cy="${r(y - 10)}" r="4.5" fill="${col}"/><circle cx="${r(x)}" cy="${r(y - 10)}" r="1.6" fill="${A.props5}"/>`; } }
  if (has('toybox')) h += `<g data-k=\"toybox\" transform=\"translate(${X('toybox')},258)">${shd(26)}<path d="M14,-32q-3,-6 2,-7q3,0 3,3q2,-3 5,-1q2,3 -2,5l-8,6Z" fill="${A.white}" stroke="${A.props9}" stroke-width="1"/><circle cx="-8" cy="-30" r="7" fill="${A.pet20}"/><path d="M-14,-31q6,3 12,0" fill="none" stroke="${A.white}" stroke-width="1.4"/><path d="M4,-40l2.4,5h5.4l-4.4,3.4 1.7,5.4 -5.1,-3.3 -5.1,3.3 1.7,-5.4 -4.4,-3.4h5.4Z" fill="${A.props3}" stroke="${A.props5}" stroke-width=".8"/><rect x="-22" y="-28" width="44" height="28" rx="3" fill="${A.props16}" stroke="${A.props17}" stroke-width="1.4"/><path d="M-20,-19h40M-20,-10h40" stroke="${A.props17}" stroke-width=".9" opacity=".5"/><path d="M-12,-27v26M12,-27v26" stroke="${A.props17}" stroke-width=".9" opacity=".35"/><rect x="-24" y="-31" width="48" height="6" rx="2" fill="${A.props17}"/><path d="M-6,-14h12" stroke="${A.white}" stroke-width="3" stroke-linecap="round" opacity=".8"/><circle cx="-16" cy="-6" r="2.6" fill="${A.props3}"/><circle cx="16" cy="-6" r="2.6" fill="${A.props10}"/></g>`;
  if (has('cushion')) h += `<g data-k=\"cushion\" transform=\"translate(${X('cushion')},262)"><ellipse cy="3" rx="28" ry="6" fill="${A.black}" opacity=".1"/><path d="M-26,-4Q-28,-14 -14,-15H14Q28,-14 26,-4Q26,4 14,4H-14Q-26,4 -26,-4Z" fill="${A.props4}"/><path d="M-22,-2Q0,6 22,-2" fill="none" stroke="${petDarken(A.props4, 0.15)}" stroke-width="1.2" opacity=".6"/><path d="M-20,-10Q0,-14 20,-10" fill="none" stroke="${A.white}" stroke-width="2" opacity=".5"/><circle cy="-6" r="2" fill="${A.props9}" opacity=".6"/>${[[-27, -8], [27, -8], [-25, 3], [25, 3]].map(([x, y]) => `<path d="M${x},${y}l${x < 0 ? -3 : 3},${y < 0 ? -2 : 2}" stroke="${A.props3}" stroke-width="2" stroke-linecap="round"/>`).join('')}</g>`;
  if (has('bed')) { h += `<g data-k=\"bed\" transform=\"translate(${X('bed')},252)">${shd(44, 6)}<ellipse rx="44" ry="15" fill="${A.props6}"/><ellipse rx="40" ry="12" fill="none" stroke="${A.white}" stroke-width="1.2" stroke-dasharray="3 3" opacity=".35"/><ellipse cy="-3" rx="34" ry="9" fill="${A.props7}"/><path d="M-30,-4q30,8 60,0" fill="none" stroke="${A.props8}" stroke-width="2"/><path d="M-22,-8q8,-3 16,0" fill="none" stroke="${A.white}" stroke-width="1.6" stroke-linecap="round" opacity=".45"/><path d="M14,-6q8,-6 16,-2q-4,6 -16,2Z" fill="${A.props10}" opacity=".85"/>`; if (look.clean < 40) h += `<path d="M-26,-6q6,-6 12,0t12,0M6,-4q5,-7 10,0" fill="none" stroke="${A.props9}" stroke-width="2"/><rect x="18" y="-12" width="12" height="7" rx="3" fill="${A.props10}" transform="rotate(-20 24 -8)"/>`; h += `</g>`; }
  if (has('bowl')) { h += `<g data-k=\"bowl\" transform=\"translate(${X('bowl')},254)">`; if (look.full >= 50) h += `<circle cx="-8" cy="-12" r="6" fill="${A.props11}"/><circle cx="2" cy="-14" r="7" fill="${A.props12}"/><circle cx="10" cy="-11" r="5" fill="${A.props11}"/><circle cx="-1" cy="-17" r="2" fill="${A.props13}"/>`; else if (look.full >= 25) h += `<circle cx="4" cy="-11" r="4" fill="${A.props11}"/>`; h += `${shd(18, 5)}<path d="M-20,-10H20L14,4H-14Z" fill="${A.props14}"/><g fill="${A.white}" opacity=".55"><circle cx="0" cy="-3" r="2"/><circle cx="-3" cy="-6.4" r=".9"/><circle cx="0" cy="-7.2" r=".9"/><circle cx="3" cy="-6.4" r=".9"/></g><path d="M-20,-10H20" stroke="${A.props15}" stroke-width="3"/><path d="M-16,-6l2,8" stroke="${A.white}" stroke-width="1.6" stroke-linecap="round" opacity=".4"/></g>`; }
  if (has('plant')) h += `<g data-k=\"plant\" transform=\"translate(${X('plant')},246)">${shd(12, 6)}<path d="M0,-18C-18,-40 -14,-56 0,-40C14,-58 20,-38 0,-18Z" fill="${A.season11}"/><path d="M0,-20C-22,-26 -24,-14 -2,-14Z" fill="${A.pet18}"/><path d="M-12,-16H12L9,6H-9Z" fill="${A.props16}"/><path d="M-12,-16H12" stroke="${A.props17}" stroke-width="3"/><path d="M0,-20Q-3,-32 0,-44M0,-22Q-10,-20 -18,-20" fill="none" stroke="${A.pet17}" stroke-width="1" opacity=".55"/><path d="M-8,-12l1.5,14" stroke="${A.white}" stroke-width="1.6" stroke-linecap="round" opacity=".35"/></g>`;
  if (has('ball')) h += `<g id="ballg" transform="translate(${r(ballX)},250)"><g id="ballr">${petBallSvg(ballK, C)}</g></g>`;
  if (look.clean < 30) for (const [x, y] of [[140, 280], [230, 290], [300, 276], [180, 268]]) h += `<circle cx="${x}" cy="${y}" r="3" fill="${A.pet7}" opacity=".45"/>`;
  /* 遠景：傢俱整排往後（往上）移，前景留給寵物與窩、碗 */
  return h.replace(/data-k="(\w+)" transform="translate\(([-\d.]+),([-\d.]+)\)/g, (m, k: string, x: string, y: string) => (PET_NEAR_PROPS.includes(k) ? m : `data-k="${k}" transform="translate(${x},${r(+y + PET_FAR_DY)})`));
}

/** 五種球 */
export function petBallSvg(k: string, C: PetArtColors): string {
  const o = 'stroke-width="1.6"';
  if (k === 'tennis') return `<circle r="12" fill="${C.art.ball1}" stroke="${C.art.ball2}" ${o}/><path d="M-11,-5C-4,-3 -4,3 -11,5M11,-5C4,-3 4,3 11,5" fill="none" stroke="${C.art.white}" stroke-width="2"/><ellipse cx="-4" cy="-6" rx="3" ry="1.8" fill="${C.art.white}" opacity=".5"/>`;
  if (k === 'soccer') return `<circle r="12" fill="${C.art.white}" stroke="${C.art.ball3}" ${o}/><path d="M0,-4.5L4.3,-1.4L2.6,3.6L-2.6,3.6L-4.3,-1.4Z" fill="${C.art.ball3}"/><path d="M0,-4.5V-11M4.3,-1.4L10.5,-3.5M2.6,3.6L6.5,9.5M-2.6,3.6L-6.5,9.5M-4.3,-1.4L-10.5,-3.5" stroke="${C.art.ball3}" stroke-width="1.2"/><path d="M-4,-11.3L4,-11.3L0,-12Z M10.8,-5L12,0L11,1Z M-10.8,-5L-12,0L-11,1Z" fill="${C.art.ball3}"/>`;
  if (k === 'yarn') return `<circle r="12" fill="${C.art.ball4}" stroke="${C.art.ball5}" ${o}/><path d="M-10,-6Q0,-14 10,-6M-12,0Q0,-9 12,0M-10,6Q0,-3 10,6M-6,-10Q-12,0 -6,10M2,-12Q-4,0 2,12" fill="none" stroke="${C.art.ball5}" stroke-width="1.2"/><path d="M10,7q8,4 6,10t6,8" fill="none" stroke="${C.art.ball5}" stroke-width="1.6"/>`;
  if (k === 'beach') return `<circle r="12" fill="${C.art.white}"/><path d="M0,0L0,-12A12,12 0 0 1 10.4,-6Z" fill="${C.art.pet20}"/><path d="M0,0L10.4,6A12,12 0 0 1 0,12Z" fill="${C.art.pet23}"/><path d="M0,0L-10.4,6A12,12 0 0 1 -10.4,-6Z" fill="${C.art.props14}"/><circle r="3" fill="${C.art.white}" stroke="${C.art.ball6}"/><circle r="12" fill="none" stroke="${C.art.ball7}" ${o}/>`;
  return `<circle r="12" fill="${C.art.season17}" stroke="${C.art.ball8}" ${o}/><path d="M-12,0H12M0,-12V12M-8.5,-8.5Q-3,0 -8.5,8.5M8.5,-8.5Q3,0 8.5,8.5" fill="none" stroke="${C.art.ball9}" stroke-width="1.3"/>`;
}

/** 五種食物；b＝被咬了幾口（0–3） */
export function petFoodSvg(f: string, b: number, id: string, C: PetArtColors): string {
  const sh = ({
    onigiri: `<path d="M0,-14C6,-14 14,4 12,8C10,12 -10,12 -12,8C-14,4 -6,-14 0,-14Z" fill="${C.art.white}" stroke="${C.art.ball7}" stroke-width="1.2"/><rect x="-7" y="2" width="14" height="10" rx="2" fill="${C.art.food1}"/><circle cx="-3" cy="-6" r="1" fill="${C.art.pet20}"/>`,
    fish: `<path d="M10,0L19,-8L19,8Z" fill="${C.art.food2}" stroke="${C.art.food3}" stroke-width="1.2"/><path d="M-13,0C-6,-10 6,-10 11,0C6,10 -6,10 -13,0Z" fill="${C.art.food2}" stroke="${C.art.food3}" stroke-width="1.2"/><circle cx="-6" cy="-2" r="1.8" fill="${C.art.ball3}"/><path d="M-1,-5q3,5 0,10M4,-5q3,5 0,10" fill="none" stroke="${C.art.food3}" stroke-width="1"/>`,
    apple: `<circle r="11" fill="${C.art.pet20}" stroke="${C.art.food4}" stroke-width="1.2"/><path d="M0,-11q1,-5 3,-7" stroke="${C.art.food5}" stroke-width="2" fill="none"/><path d="M2,-13c4,-5 9,-3 9,-1c-4,2 -7,2 -9,1Z" fill="${C.art.pet18}"/><ellipse cx="-4" cy="-4" rx="3" ry="2" fill="${C.art.white}" opacity=".5"/>`,
    cookie: `<circle r="11" fill="${C.art.scene25}" stroke="${C.art.food6}" stroke-width="1.2"/><circle cx="-4" cy="-3" r="2" fill="${C.art.food7}"/><circle cx="4" cy="2" r="2" fill="${C.art.food7}"/><circle cx="-2" cy="5" r="1.6" fill="${C.art.food7}"/><circle cx="5" cy="-5" r="1.4" fill="${C.art.food7}"/>`,
    milk: `<rect x="-7" y="-10" width="14" height="22" rx="4" fill="${C.art.white}" stroke="${C.art.food8}" stroke-width="1.2"/><rect x="-4" y="-15" width="8" height="6" rx="2" fill="${C.art.food9}"/><rect x="-7" y="1" width="14" height="6" fill="${C.art.food9}"/>`,
  } as Record<string, string>)[f] ?? '';
  const bites = [[11, -9], [12, 2], [3, -14]].slice(0, b).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="${C.art.black}"/>`).join('');
  return `<defs><mask id="${id}"><rect x="-30" y="-30" width="60" height="60" fill="${C.art.white}"/>${bites}</mask></defs><g mask="url(#${id})">${sh}</g>`;
}

/** 手（手形＋手腕＋袖口）：pat 摸頭、poke 搔癢、open 擊掌、hold 拿著、sponge 洗澡；skin＝膚色 0–2
 * 畫法：每一層先畫加粗的外框、再畫填色，同一層的形狀合成一個輪廓（沒有內部線條）；後面的層蓋在前面，手指之間才有分隔線 */
export function petHandSvg(tp: string, skin: number, C: PetArtColors): string {
  const SKIN = [[C.art.hand1, C.art.hand2], [C.art.hand3, C.art.hand4], [C.art.hand5, C.art.hand6]];
  const [S_, O] = SKIN[skin] ?? SKIN[0], W = C.art.white;
  /* 一層：f＝填色形狀的 d，c＝[d, 粗細] 圓頭線段（手指） */
  const L = (f: string[], c: Array<[string, number]> = []) =>
    `<g stroke="${O}" stroke-linejoin="round" stroke-linecap="round" fill="none">${f.map((d) => `<path d="${d}" fill="${O}" stroke-width="4"/>`).join('')}${c.map(([d, w]) => `<path d="${d}" stroke-width="${w + 4}"/>`).join('')}</g>`
    + `<g stroke="${S_}" stroke-linejoin="round" stroke-linecap="round" fill="none">${f.map((d) => `<path d="${d}" fill="${S_}" stroke="none"/>`).join('')}${c.map(([d, w]) => `<path d="${d}" stroke-width="${w}"/>`).join('')}</g>`;
  const ln = (d: string, op = 0.55, w = 1.3) => `<path d="${d}" fill="none" stroke="${O}" stroke-width="${w}" stroke-linecap="round" opacity="${op}"/>`;
  const hi = (d: string, op = 0.4) => `<path d="${d}" fill="none" stroke="${W}" stroke-width="2" stroke-linecap="round" opacity="${op}"/>`;
  const nail = (x: number, y: number, rt: number) => `<ellipse cx="${x}" cy="${y}" rx="2.6" ry="1.8" transform="rotate(${rt} ${x} ${y})" fill="${W}" opacity=".45"/>`;
  /* 袖口：中心 (x,y)、旋轉 rt（袖子朝 +x 方向） */
  const cuff = (x: number, y: number, rt: number) => `<g transform="translate(${x},${y}) rotate(${rt})"><path d="M-2,-13H16V13H-2Q-6,0 -2,-13Z" fill="${C.art.hand9}" stroke="${C.art.hand10}" stroke-width="2" stroke-linejoin="round"/><path d="M4,-12.5V12.5M9,-12.5V12.5" stroke="${C.art.hand10}" stroke-width="1.2" opacity=".6"/></g>`;
  if (tp === 'pat') {
    /* 側面、掌心朝下，手指往左下彎著貼在頭上；手腕往右上 */
    return L([], [['M26,-16L46,-33', 17]]) + cuff(48, -34, -40)
      + L([], [['M4,-22Q-14,-24 -24,-15', 8.5]]) + L([], [['M2,-18Q-20,-20 -31,-9', 9.5]]) + L([], [['M0,-13Q-24,-14 -36,-2', 10]]) + L([], [['M3,-8Q-20,-7 -32,5', 10]])
      + L(['M-3,-22Q12,-29 29,-24Q39,-17 34,-7Q26,1 10,0Q-3,-1 -5,-9Z'])
      + L([], [['M15,-1Q8,6 -3,7', 8.5]])
      + nail(-34, 3, 40) + ln('M-6,-14Q-4,-10 -6,-5', 0.4) + ln('M-2,-19Q0,-16 -2,-12', 0.4) + hi('M6,-24Q18,-28 28,-22');
  }
  if (tp === 'poke') {
    /* 握拳伸出食指往左（指尖在原點），拇指壓在彎著的中指上；手腕往右 */
    return L([], [['M44,1L56,1', 17]]) + cuff(56, 1, 0)
      + L(['M24,-11Q38,-15 47,-8Q52,2 46,11Q36,16 25,12Q19,0 24,-11Z'])
      + L([], [['M6,-4L28,-5', 10]])
      + L([], [['M37,6L27,6', 7]]) + L([], [['M38,12L30,12', 6.5]])
      + L([], [['M44,-3Q37,1.5 28,0.5', 7.5]])
      + nail(3, -5, 0) + ln('M17,-8Q18,-4 17,-1', 0.45) + hi('M30,-12Q40,-13 45,-7');
  }
  if (tp === 'open') {
    /* 掌心朝外、五指張開（擊掌）；原點在掌心 */
    return L([], [['M0,12V22', 19]]) + cuff(0, 21, 90)
      + L([], [['M-11,-10L-14,-35', 8.5], ['M-3.5,-12L-4.5,-40', 9], ['M4,-11L5,-37', 8.5], ['M11,-7L15,-29', 7.5]])
      + L(['M-15,-13Q-17,8 -9,15H9Q16,8 15,-12Q0,-19 -15,-13Z'])
      + L([], [['M-11,6Q-20,2 -25,-9', 9]])
      + ln('M-14,-24Q-12,-22 -10,-24', 0.5) + ln('M-6.5,-28Q-4.5,-26 -2.5,-28', 0.5) + ln('M2.5,-26Q4.5,-24 6.5,-26', 0.5) + ln('M10.5,-19Q12.5,-17 14.5,-19', 0.5)
      + ln('M-10,-6Q-1,-2 10,-8', 0.45) + ln('M-6,2Q1,4 8,0', 0.4) + hi('M-6,-12Q4,-14 10,-10', 0.35);
  }
  /* hold、sponge：從右邊握住物品（物品在原點），四根手指由上到下包在物品前面，拇指從上面扣住 */
  const grip = L([], [['M30,0L40,0', 17]]) + cuff(40, 0, 0)
    + L(['M14,-14Q30,-16 34,-4Q36,10 26,15Q14,16 12,4Z'])
    + L([], [['M20,-9L9,-9', 7]]) + L([], [['M21,-2L8,-2', 7]]) + L([], [['M21,5L8,5', 7]]) + L([], [['M20,11.5L10,11.5', 6.5]])
    + L([], [['M28,-12Q18,-19 8,-14', 7.5]])
    + nail(6, -14.5, -15) + hi('M24,-15Q30,-14 32,-8', 0.35);
  if (tp === 'sponge') return `<rect x="-16" y="-11" width="28" height="22" rx="6" fill="${C.art.props3}" stroke="${C.art.hand7}" stroke-width="1.5"/><circle cx="-8" cy="-3" r="2" fill="${C.art.hand8}"/><circle cx="-2" cy="4" r="1.6" fill="${C.art.hand8}"/><circle cx="-11" cy="5" r="1.4" fill="${C.art.hand8}"/>` + grip;
  return grip;
}

/** 特效粒子 */
export function petFxSvg(type: string, C: PetArtColors, txt = ''): string {
  /* issue 197 睡覺時的夢泡泡：txt＝最愛的食物（或 ball） */
  if (type === 'dream') return `<circle cx="-16" cy="18" r="2.4" fill="${C.art.white}" opacity=".85"/><circle cx="-10" cy="11" r="3.8" fill="${C.art.white}" opacity=".85"/><ellipse rx="19" ry="16" fill="${C.art.white}" fill-opacity=".9" stroke="${C.art.fx5}" stroke-width="1.2"/><g transform="scale(.72)">${txt === 'ball' ? `<circle r="11" fill="${C.art.fx2}"/><path d="M-11,0q11,-7 22,0" fill="none" stroke="${C.art.white}" stroke-width="2"/>` : petFoodSvg(txt, 0, 'dr', C)}</g>`;
  if (type === 'text') return `<text font-size="13" font-weight="700" fill="${C.art.fx1}" stroke="${C.art.white}" stroke-width="3" paint-order="stroke" text-anchor="middle">${txt}</text>`;
  const FXS: Record<string, string> = {
    heart: `<path d="M0,4C-8,-2 -8,-9 -3,-9C-1,-9 0,-7 0,-6C0,-7 1,-9 3,-9C8,-9 8,-2 0,4Z" fill="${C.art.fx2}"/>`,
    star: `<path d="M0,-8L2.4,-2.4L8,-2.4L3.5,1.2L5,7L0,3.6L-5,7L-3.5,1.2L-8,-2.4L-2.4,-2.4Z" fill="${C.art.props3}" stroke="${C.art.fx3}" stroke-width=".8"/>`,
    sparkle: `<path d="M0,-7L1.5,-1.5L7,0L1.5,1.5L0,7L-1.5,1.5L-7,0L-1.5,-1.5Z" fill="${C.art.white}"/>`,
    z: `<text font-size="14" font-weight="700" fill="${C.art.white}" stroke="${C.art.scene6}" stroke-width="3" paint-order="stroke">Z</text>`,
    crumb: `<circle r="2.5" fill="${C.art.props11}"/>`,
    glow: `<circle r="20" fill="${C.art.white}"/>`,
    bubble: `<circle r="5" fill="${C.art.fx4}" fill-opacity=".5" stroke="${C.art.fx5}" stroke-width="1.2"/><circle cx="-1.5" cy="-1.5" r="1.2" fill="${C.art.white}"/>`,
    note: `<g stroke="${C.art.white}" stroke-width="2.5" paint-order="stroke"><path d="M1,-12V3" stroke-width="5"/><path d="M1,-12V3" stroke="${C.art.fx6}" stroke-width="2.2"/><ellipse cx="-2.5" cy="4" rx="4.2" ry="3.2" fill="${C.art.fx6}" transform="rotate(-20 -2.5 4)"/><path d="M1,-12q6,2 7,8" fill="none" stroke="${C.art.fx6}" stroke-width="2.2" stroke-linecap="round"/></g>`,
    dust: `<circle r="3" fill="${C.art.fx7}" opacity=".7"/>`,
    drop: `<path d="M0,-5q-4,6 0,8q4,-2 0,-8Z" fill="${C.art.fx5}"/>`,
    /* 電風扇吹出來的風 */
    wind: `<path d="M-8,0H6q4,0 4,-3t-3,-3" fill="none" stroke="${C.art.white}" stroke-width="1.6" stroke-linecap="round" opacity=".85"/>`,
    /* 玩具箱翻出來的玩具：球、骨頭、星星 */
    toyball: `<circle r="6" fill="${C.art.pet20}"/><path d="M-6,-1q6,3 12,0" fill="none" stroke="${C.art.white}" stroke-width="1.4"/>`,
    bone: `<path d="M-7,-2.4q-3,-3 -0.4,-4.4q2.4,-0.6 2.6,2h9.6q0.2,-2.6 2.6,-2q2.6,1.4 -0.4,4.4q3,3 0.4,4.4q-2.4,0.6 -2.6,-2h-9.6q-0.2,2.6 -2.6,2q-2.6,-1.4 0.4,-4.4Z" fill="${C.art.white}" stroke="${C.art.props9}" stroke-width=".9"/>`,
    toystar: `<path d="M0,-6.5l1.9,4h4.3l-3.5,2.7 1.4,4.3 -4.1,-2.6 -4.1,2.6 1.4,-4.3 -3.5,-2.7h4.3Z" fill="${C.art.props3}" stroke="${C.art.props5}" stroke-width=".7"/>`,
    /* 寵物跳上傢俱時弄掉的東西：書、杯子、筆 */
    book: `<rect x="-6" y="-8" width="12" height="16" rx="1.2" fill="${C.art.pet20}" stroke="${C.art.props9}" stroke-width="1"/><path d="M-3.6,-8V8" stroke="${C.art.white}" stroke-width="1.2" opacity=".6"/><path d="M-1,-3h5" stroke="${C.art.white}" stroke-width="1" opacity=".7"/>`,
    cup: `<path d="M-4.5,-5h9l-1.2,9.5h-6.6Z" fill="${C.art.white}" stroke="${C.art.props1}" stroke-width="1"/><path d="M4.4,-3q3.4,0 3.2,2.6t-3.8,2.4" fill="none" stroke="${C.art.props1}" stroke-width="1.2"/>`,
    pen: `<path d="M-8,1.5L6,-2L7,0.4L-7,4Z" fill="${C.art.props5}" stroke="${C.art.props1}" stroke-width=".6"/><path d="M6,-2l3.4,1.1l-2.4,1.3Z" fill="${C.art.ink}"/>`,
    feather: `<path d="M0,-7C4,-3 4,3 0,7C-3,3 -3,-3 0,-7Z" fill="${C.art.white}" stroke="${C.art.pet2}"/>`,
    seed: `<ellipse rx="2.5" ry="1.6" fill="${C.art.fx8}"/>`,
    tongue: `<path d="M0,0q14,10 34,6" fill="none" stroke="${C.art.pet15}" stroke-width="4" stroke-linecap="round"/>`,
    /* issue 199 採購入庫時的購物袋（原點在袋底） */
    bag: `<path d="M-11,0L-13,-22H13L11,0Z" fill="${C.art.scene25}" stroke="${C.art.food6}" stroke-width="1.4" stroke-linejoin="round"/><path d="M-13,-22L-9,-26H9L13,-22" fill="${petDarken(C.art.scene25, 0.15)}" stroke="${C.art.food6}" stroke-width="1.2"/><path d="M-5,-22Q-5,-31 0,-31Q5,-31 5,-22" fill="none" stroke="${C.art.food6}" stroke-width="1.6"/><circle cx="-4" cy="-26" r="4" fill="${C.art.pet20}"/><path d="M4,-24V-32" stroke="${C.art.pet17}" stroke-width="2.4" stroke-linecap="round"/>`,
    flake: `<circle r="2.6" fill="${C.art.white}"/>`,
    print: `<g fill="${C.art.fx7}" opacity=".6"><ellipse rx="3.4" ry="1.7"/><circle cx="-3.2" cy="-3" r="1.1"/><circle cx="0" cy="-3.9" r="1.1"/><circle cx="3.2" cy="-3" r="1.1"/></g>`,
    sweat: `<path d="M0,-5q-4,6 0,8q4,-2 0,-8Z" fill="${C.art.pet12}"/>`,
  };
  return FXS[type] ?? '';
}

/** 靜態卡片：背景＋擺設＋寵物（今天頁）＋頭上的心情小圖示（晚上睡著時 Zz）；viewBox 0 0 400 300 */
/** dy＝寵物往上跳的位移（issue 199 今天頁卡片蹦一下；影子不動） */
export function petCardSvg(p: PetParts, scene: PetScene, s: PetLookState, t: PetTime, C: PetArtColors, id = 'c', withEmote = true, dy = 0): string {
  const { bg, night } = petSceneSvg(scene, t, C, id + 's');
  const F = petFaceOf(s), asleep = t === 'night' && F !== 'sick' && F !== 'down';
  const { svg: pet, meta } = petSvg(p, s, id, asleep ? 'closed' : F === 'happy' ? 'happy' : 'open', C);
  const emote = withEmote ? petEmoteSvg(asleep ? 'sleepy' : F, C) : '';
  const x = t === 'night' && (scene.props as readonly string[]).includes('bed') ? petPropX(scene, 'bed') : 200;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">${bg}${petPropsSvg(scene, s, t, 262, 'tennis', C)}${night}<g transform="translate(${x},255)"><ellipse cx="0" cy="2" rx="${r(56 * PET_STAGE_K[s.stage] * 1.35 * 0.72)}" ry="6" fill="${C.art.black}" opacity=".16"/><g transform="translate(0,${r(dy)})"><g transform="scale(1.35)">${pet}</g>${emoteAt(emote, meta, 1.35)}</g></g></svg>`;
}

/** 把心情小圖示放在頭的右上方（sc＝寵物的縮放） */
const emoteAt = (emote: string, m: PetMeta, sc: number, big = 1.4) => (emote ? `<g transform="translate(${r(m.hw * m.k * sc * 0.72 + 14)},${r(m.top * m.k * sc - 10)}) scale(${big})">${emote}</g>` : '');

/**
 * 頭上的心情小圖示（對話泡泡，中心在 0,0、半徑約 15）：開心愛心、無聊球、想睡 Zz、髒臭臭線、餓飯糰、生病溫度計、病倒驚嘆號；普通時沒有。
 * 只是提示樣子，不寫出原因（讓玩家自己猜）。
 */
/** face＝主要表情；cake＝紀念日（issue 198，開心或普通時顯示） */
export function petEmoteSvg(face: PetFace | 'cake', C: PetArtColors): string {
  const A = C.art, INK = A.ink;
  const icon: Record<PetFace | 'cake', string> = {
    cake: `<rect x="-8" y="-1" width="16" height="7" rx="1.5" fill="${A.pet9}" stroke="${INK}" stroke-width="1.1"/><rect x="-8" y="-5" width="16" height="5" rx="1.5" fill="${A.white}" stroke="${INK}" stroke-width="1.1"/><circle cx="0" cy="-5.5" r="1.8" fill="${A.pet20}"/><path d="M0,-7.5V-11" stroke="${A.pet23}" stroke-width="1.6" stroke-linecap="round"/>`,
    ok: '',
    happy: `<path d="M0,6C-9,0 -9,-8 -4,-8C-1.5,-8 0,-6 0,-5C0,-6 1.5,-8 4,-8C9,-8 9,0 0,6Z" fill="${A.pet9}"/>`,
    bored: `<circle r="7" fill="${A.pet18}" stroke="${petDarken(A.pet18, 0.35)}" stroke-width="1.2"/><path d="M-6.5,-2Q0,1.5 6.5,-2M-6.5,2.5Q0,-1 6.5,2.5" fill="none" stroke="${A.white}" stroke-width="1.4"/>`,
    sleepy: `<text x="-7" y="5" font-size="12" font-weight="700" fill="${A.scene6}">Z</text><text x="2" y="-1" font-size="8" font-weight="700" fill="${A.scene6}">z</text>`,
    dirty: [-5, 0, 5].map((x) => `<path d="M${x},7q-3,-3.5 0,-7t0,-7" fill="none" stroke="${A.pet7}" stroke-width="1.8" stroke-linecap="round"/>`).join(''),
    hungry: `<path d="M0,-8Q2,-8 7,1Q9,6 4,6H-4Q-9,6 -7,1Q-2,-8 0,-8Z" fill="${A.white}" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"/><rect x="-3.5" y="1" width="7" height="5" fill="${INK}"/>`,
    sick: `<g transform="rotate(35)"><rect x="-2.2" y="-9" width="4.4" height="13" rx="2.2" fill="${A.white}" stroke="${INK}" stroke-width="1.1"/><circle cy="5.5" r="3.4" fill="${A.pet20}" stroke="${INK}" stroke-width="1.1"/><path d="M0,4V-3" stroke="${A.pet20}" stroke-width="2" stroke-linecap="round"/></g>`,
    down: `<path d="M0,-8V2" stroke="${A.pet20}" stroke-width="3.6" stroke-linecap="round"/><circle cy="7" r="2" fill="${A.pet20}"/>`,
  };
  if (!icon[face]) return '';
  return `<g class="emote"><path d="M-6,11L-11,18L0,13Z" fill="${A.white}" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"/><circle r="14" fill="${A.white}" stroke="${INK}" stroke-width="1.2"/><path d="M-6,11.5L-1,12.5" stroke="${A.white}" stroke-width="2.5"/>${icon[face]}</g>`;
}

/** 只有寵物（縮圖、選項預覽）；viewBox -100 -170 200 185 */
export function petThumbSvg(p: PetParts, s: PetLookState, C: PetArtColors, id = 't', em: PetEyeMode = 'open', emote = false): string {
  const { svg, meta } = petSvg(p, s, id, em, C);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -170 200 185"><ellipse cx="0" cy="2" rx="40" ry="6" fill="${C.art.black}" opacity=".12"/>${svg}${emote ? emoteAt(petEmoteSvg(petFaceOf(s), C), meta, 1, 1.2) : ''}</svg>`;
}

/** 只有寵物、透明背景，與舞台同一個 400×300 座標（帶寵物出門的合照用；寵物腳底在 (x, 255)） */
export function petFrameSvg(p: PetParts, s: PetLookState, C: PetArtColors, em: PetEyeMode = 'happy', x = 200, id = 'f'): string {
  const { svg, meta } = petSvg(p, s, id, em, C);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><g transform="translate(${r(x)},255)"><ellipse cx="0" cy="2" rx="${r(56 * meta.k)}" ry="6" fill="${C.art.black}" opacity=".16"/><g transform="scale(1.35)">${svg}</g></g></svg>`;
}

// ── 合照姿勢（帶寵物出門：選一個動作再拍照）────────────────

export type PetPhotoPose = 'sit' | 'wave' | 'cheer' | 'jump' | 'tilt' | 'love' | 'sleep';
/** 姿勢、名稱、舞台上對應的動作（拍照前讓寵物先做一次） */
export const PET_PHOTO_POSES: ReadonlyArray<{ key: PetPhotoPose; label: string; motion: string | null }> = [
  { key: 'sit', label: '坐好', motion: null },
  { key: 'wave', label: '揮手', motion: 'wave' },
  { key: 'cheer', label: '舉雙手', motion: 'stretch' },
  { key: 'jump', label: '跳起來', motion: 'hop' },
  { key: 'tilt', label: '歪頭', motion: 'look' },
  { key: 'love', label: '比愛心', motion: 'wag' },
  { key: 'sleep', label: '睡覺', motion: 'doze' },
];
interface PoseCfg { aL: number; aR: number; rot: number; y: number; eye: PetEyeMode | null; deco?: 'hearts' | 'zzz' }
const POSE: Record<PetPhotoPose, PoseCfg> = {
  sit: { aL: 0, aR: 0, rot: 0, y: 0, eye: null },
  wave: { aL: 0, aR: -120, rot: -3, y: 0, eye: 'happy' },
  cheer: { aL: 150, aR: -150, rot: 0, y: 0, eye: 'happy' },
  jump: { aL: 90, aR: -90, rot: 0, y: -26, eye: 'happy' },
  tilt: { aL: 0, aR: 0, rot: 9, y: 0, eye: 'open' },
  love: { aL: 120, aR: -120, rot: 0, y: 0, eye: 'love', deco: 'hearts' },
  sleep: { aL: 0, aR: 0, rot: -6, y: 0, eye: 'closed', deco: 'zzz' },
};
/** 姿勢預設的眼睛（null＝跟著狀態或使用者選的表情） */
export const petPoseEye = (pose: PetPhotoPose): PetEyeMode | null => POSE[pose].eye;

/** 合照用的寵物圖（含姿勢）：前肢轉動、整隻以腳底為軸傾斜或跳起（影子變小變淡），比愛心加愛心、睡覺加 Zzz */
export function petPoseFrameSvg(p: PetParts, s: PetLookState, C: PetArtColors, em: PetEyeMode, pose: PetPhotoPose = 'sit', x = 200, id = 'f'): string {
  const cfg = POSE[pose] ?? POSE.sit;
  if (pose === 'sit') return petFrameSvg(p, s, C, em, x, id);
  const { svg: raw, meta } = petSvg(p, s, id, em, C);
  const svg = raw.replace(`id="${id}al"`, `id="${id}al" transform="rotate(${cfg.aL})"`).replace(`id="${id}ar"`, `id="${id}ar" transform="rotate(${cfg.aR})"`);
  const air = Math.min(1, -cfg.y / 30);
  const top = meta.top * 1.35;
  const heart = (hx: number, hy: number, k: number) => `<path transform="translate(${r(hx)},${r(hy)}) scale(${k})" d="M0,6C-10,-1 -10,-10 -4,-10C-1.5,-10 0,-8 0,-7C0,-8 1.5,-10 4,-10C10,-10 10,-1 0,6Z" fill="${C.art.pet9}" stroke="${C.art.ink}" stroke-width="1"/>`;
  const z = (zx: number, zy: number, k: number) => `<path transform="translate(${r(zx)},${r(zy)}) scale(${k})" d="M-5,-5H5L-5,5H5" fill="none" stroke="${C.art.ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
  const deco = cfg.deco === 'hearts' ? heart(-meta.hw * 1.1, top - 4, 1.3) + heart(meta.hw * 1.15, top + 10, 1) + heart(0, top - 18, 0.8)
    : cfg.deco === 'zzz' ? z(meta.hw * 0.9, top + 6, 0.9) + z(meta.hw * 1.25, top - 8, 1.2) + z(meta.hw * 1.65, top - 26, 1.5) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><g transform="translate(${r(x)},255)"><ellipse cx="0" cy="2" rx="${r(56 * meta.k * (1 - 0.3 * air))}" ry="${r(6 * (1 - 0.3 * air))}" fill="${C.art.black}" opacity="${r(0.16 - 0.06 * air)}"/><g transform="translate(0,${cfg.y}) rotate(${cfg.rot})"><g transform="scale(1.35)">${svg}</g>${deco}</g></g></svg>`;
}

// ── 側面走路（舞台移動時使用；正面圖是坐姿）────────────────

/** sz＝側面圖放大倍數：讓側面在畫面上佔的面積和正面坐姿差不多（正面是大頭 Q 版，切換時才不會忽大忽小） */
interface SideCfg { bl: number; bh: number; leg: number; lw: number; hr: number; sn: number; gait: 'walk' | 'hop' | 'bird'; sz: number; /** 頭的放大倍數（大頭比例，和正面坐姿一致） */ hs: number }
const SIDE: Record<string, SideCfg> = {
  cat: { bl: 30, bh: 20, leg: 16, lw: 8.5, hr: 20, sn: 4, gait: 'walk', sz: 1.31, hs: 1.4 },
  dog: { bl: 32, bh: 21, leg: 18, lw: 9.5, hr: 20, sn: 10, gait: 'walk', sz: 1.19, hs: 1.4 },
  rabbit: { bl: 28, bh: 20, leg: 11, lw: 10, hr: 18, sn: 4, gait: 'hop', sz: 1.42, hs: 1.4 },
  hamster: { bl: 26, bh: 18, leg: 7, lw: 7, hr: 16, sn: 5, gait: 'walk', sz: 1.62, hs: 1.4 },
  twbear: { bl: 38, bh: 24, leg: 20, lw: 13, hr: 20, sn: 9, gait: 'walk', sz: 1.23, hs: 1.4 },
  leopardcat: { bl: 38, bh: 16, leg: 24, lw: 8, hr: 17, sn: 5, gait: 'walk', sz: 1.28, hs: 1.4 },
  pangolin: { bl: 32, bh: 24, leg: 12, lw: 9, hr: 15, sn: 8, gait: 'walk', sz: 1.5, hs: 1.3 },
  macaque: { bl: 30, bh: 17, leg: 24, lw: 7, hr: 18, sn: 6, gait: 'walk', sz: 1.31, hs: 1.4 },
  deer: { bl: 34, bh: 17, leg: 32, lw: 6, hr: 15, sn: 11, gait: 'walk', sz: 1.18, hs: 1.15 },
  bird: { bl: 22, bh: 17, leg: 14, lw: 3, hr: 14, sn: 7, gait: 'bird', sz: 1.86, hs: 1.25 },
  magpie: { bl: 22, bh: 15, leg: 16, lw: 3, hr: 13, sn: 8, gait: 'bird', sz: 1.5, hs: 1.25 },
  raptor: { bl: 24, bh: 20, leg: 14, lw: 4, hr: 16, sn: 7, gait: 'bird', sz: 1.72, hs: 1.25 },
};

/**
 * 側面走路圖（面向右、腳底在 y=0）；舞台把 `${id}s0`–`${id}s3`（腿，原點在髖／肩）擺動、`${id}st`（尾巴）搖動、`${id}sw`（翅膀）拍動。
 * 依習性決定體型與步態，耳朵、尾巴、花紋、配件、顏色沿用坐姿的設定。
 */
/** 穿山甲側面脖子配件繞頭心旋轉的角度（脖子在頭後方） */
const PANG_NECK_TILT = 55;
export function petSideSvg(p: PetParts, s: PetLookState, id: string, C: PetArtColors, opt: { head?: 'none' | 'only' } = {}): { svg: string; meta: PetMeta } {
  const dk = petDarken, H = p.habit, cfg = SIDE[H] ?? SIDE.cat, BIRD = cfg.gait === 'bird';
  const pal = petPalette(p, C), c1 = pal[0], c2 = pal[1], c3 = pal[2], c4 = pal[3];
  const OL = dk(c2, 0.35), stk = `stroke="${OL}" stroke-width="2.2" stroke-linejoin="round"`;
  /* 側面比坐姿瘦長、頭比較小：依習性放大，讓份量和坐姿相近 */
  const k = (PET_STAGE_K[s.stage] ?? 1) * 1.25 * cfg.sz;
  const bm = p.body === 'drop' ? [1.08, 0.9] : p.body === 'square' ? [0.96, 1.15] : [1, 1];
  /* 台灣犬（狗＋條紋）：精瘦、腿較長、立耳、鐮刀尾、虎斑（細碎深色紋） */
  const TWD = H === 'dog' && p.pattern === 'stripes';
  /* 老虎（貓科＋條紋）：身體厚實、頭大、腿粗 */
  const TIG = H === 'leopardcat' && p.pattern === 'stripes';
  const PGNT = H === 'pangolin' && p.pattern === 'feather';
  const bl = cfg.bl * bm[0] * (TWD ? 1.04 : TIG ? 1.06 : PGNT ? 1.12 : 1), bh = cfg.bh * bm[1] * (TWD ? 0.8 : TIG ? 1.12 : PGNT ? 1.1 : 1), leg = cfg.leg * (TWD ? 1.55 : 1) * (PET_STAGE_LEG[s.stage] ?? 1), lw = cfg.lw * (TIG ? 1.2 : TWD ? 0.9 : 1), hr = cfg.hr * (TIG ? 1.12 : TWD ? 0.86 : 1);
  /* ↑ 台灣犬比例同坐姿（修長獵犬）：頭較小、身體較窄、腿較長，脖子拉長 */
  const by = -(leg + bh * 0.55), PANG = H === 'pangolin';
  /* 穿山甲的頭低低地接在身體前端 */
  /* 鹿、狗有脖子，頭抬高 */
  const NECK = H === 'deer' ? 1.5 : TWD ? 0.7 : H === 'dog' ? 0.3 : 0;
  /* 大頭：頭放大 HS 倍，往上（穿山甲往前）移，不陷進身體；hrE＝放大後的頭半徑 */
  const HS = cfg.hs * (PET_STAGE_HEAD[s.stage] ?? 1), hrE = hr * HS;
  const hx = (PANG ? bl * 1.02 + hr * (HS - 1) * 0.6 : NECK ? bl * (0.88 + NECK * 0.06) : bl * 0.82) - (PANG ? 0 : hr * (HS - 1) * 0.1), hy = (PANG ? by + bh * 0.2 : by - bh * 0.75 - hr * (0.35 + NECK)) - (PANG ? hr * (HS - 1) * 0.3 : hr * (HS - 1) * 0.75);
  /* 品種特徵（和坐姿同一套對照：花紋＝品種） */
  const P = p.pattern, is = (h: string, ...ps: string[]) => H === h && ps.includes(P);
  const TUX = is('cat', 'belly'), CALI = is('cat', 'spots'), TABBY = is('cat', 'stripes'), CPT = is('cat', 'vmark', 'feather'), CMIX = is('cat', 'none'), RAG = is('cat', 'feather'), TORTL = is('cat', 'scales');
  const SHIBA = is('dog', 'belly'), DAL = is('dog', 'spots'), HUSKY = is('dog', 'vmark'), POODLE = is('dog', 'scales'), GOLD = is('dog', 'feather'), DMIX = is('dog', 'none');
  const BPANDA = is('twbear', 'spots'), RPAN = is('twbear', 'stripes'), POLAR = is('twbear', 'feather'), BSUN = is('twbear', 'belly'), BTWB = is('twbear', 'vmark'), BSPEC = is('twbear', 'scales'), TEDDY = is('twbear', 'none');
  const CHEE = is('leopardcat', 'belly'), LEO = is('leopardcat', 'spots'), TIGER = is('leopardcat', 'stripes'), LYNX = is('leopardcat', 'vmark'), LIONW = is('leopardcat', 'feather'), CLOUD = is('leopardcat', 'none'), PANTH = is('leopardcat', 'scales'), PUMA = is('leopardcat', 'solid');
  /** 大型貓科（老虎以外）：小圓耳，和正面一致 */
  const BIGC = CHEE || PANTH || PUMA || LIONW || CLOUD;
  const DUTCH = is('rabbit', 'belly'), HIMA = is('rabbit', 'vmark'), DJUN = is('hamster', 'spots');
  const JAVA = is('bird', 'belly'), TIEL = is('bird', 'spots'), BUDG = is('bird', 'stripes'), COCK = is('bird', 'feather'), LOVE = is('bird', 'vmark'), QUAK = is('bird', 'scales'), CANA = is('bird', 'solid'), BMIX = is('bird', 'none');
  const OWL = is('raptor', 'spots', 'scales', 'feather', 'none'), SCOPS = is('raptor', 'spots'), BALD = is('raptor', 'vmark'), FALC = is('raptor', 'solid'), CSE = is('raptor', 'belly'), CGH = is('raptor', 'stripes'), BARN = is('raptor', 'scales'), SNOWY = is('raptor', 'feather'), BROWN = is('raptor', 'none'), rpD = dk(c1, 0.45);
  const catD = dk(c1, 0.5), dalC = dk(c2, 0.55);
  /* 底色：大麥町、北極熊白底 */
  const RWHITE = is('rabbit', 'spots', 'vmark', 'none'), HWHITE = is('hamster', 'scales', 'none'), base = DAL || POLAR || BPANDA || RWHITE || HWHITE || is('raptor', 'feather') || is('cat', 'spots') ? C.art.white : is('cat', 'vmark', 'feather') ? c3 : is('cat', 'scales') ? catD : H === 'pangolin' ? (is('pangolin', 'solid') ? dk(c1, 0.3) : is('pangolin', 'stripes') ? dk(c1, 0.25) : is('pangolin', 'spots') ? dk(c3, 0.06) : is('pangolin', 'vmark') ? dk(c1, 0.15) : PGNT ? dk(c1, 0.1) : c1) : c1;
  /* 四肢顏色：重點色（暹羅、喜馬拉雅）與貓熊的腳是深色；白襪（賓士、三花、米克斯貓、布偶）只有腳掌附近白 */
  /* 穿山甲各品種（與正面一致）：鱗片色、臉與腹色、鱗片大小與形狀、鱗間毛 */
  const PSUN = is('pangolin', 'belly'), PIND = is('pangolin', 'spots'), PPHI = is('pangolin', 'stripes'), PWHT = is('pangolin', 'vmark'), PCHN = is('pangolin', 'scales'), PBLK = is('pangolin', 'solid'), PTEM = is('pangolin', 'none');
  const pgC = PBLK ? dk(c1, 0.3) : PPHI ? dk(c1, 0.25) : PIND ? dk(c3, 0.06) : PWHT ? dk(c1, 0.15) : PGNT ? dk(c1, 0.1) : c1, pgFace = PSUN || PWHT ? C.art.white : PBLK ? c2 : c3, pgS = PGNT ? 1.3 : PIND ? 1.22 : PTEM ? 1.1 : 1, pgHair = PCHN || PSUN;
  /* 布偶貓（與正面一致）：腿是奶油色＋白手套，不是暹羅的深色腿 */
  const limbC = RAG ? dk(c3, 0.08) : is('cat', 'scales') ? c2 : CPT || HIMA ? catD : BPANDA ? dk(C.art.white, 0.82) : RPAN ? dk(c1, 0.55) : '';
  const sockC = TUX || CALI || CMIX || is('cat', 'feather') || SHIBA ? C.art.white : '';
  /* 虹膜色（坐姿同款）：哈士奇藍、重點色貓藍、鴞與鷹黃、喜馬拉雅兔紅 */
  const iris = is('magpie', 'belly') ? C.art.pet10 : is('magpie', 'feather') ? C.art.pet16 : H === 'leopardcat' || is('macaque', 'stripes') ? C.art.pet16 : HUSKY ? C.palettes[3][1] : CPT ? C.art.pet13 : SCOPS ? C.art.pet16 : is('raptor', 'feather') ? C.art.pet10 : H === 'raptor' && !OWL && !FALC ? C.art.pet10 : HIMA ? C.art.pet9 : '';
  /* 陰影（光從前上方來）：區塊內扣掉往前上方平移的自己，剩下後下緣的月牙形暗面；只平移「x,y」座標對（路徑都用絕對座標） */
  const shiftD = (d: string, dx: number, dy: number) => d.replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_m, x, y) => `${r(+x + dx)},${r(+y + dy)}`);
  const shadeD = (d: string, dx = 2.5, dy = -4.5, o = 0.14) => `<path d="M-400,-400H400V400H-400Z${shiftD(d, dx, dy)}" fill-rule="evenodd" fill="${C.art.ink}" opacity="${o}"/>`;
  const MUNT = is('deer', 'stripes'), REIN = is('deer', 'vmark'), MOOSE = is('deer', 'scales');
  /* 藍鵲各品種（與正面一致）：嘴腳顏色、翅膀顏色與羽端、尾色與長度 */
  const mTW = is('magpie', 'belly'), mPICA = is('magpie', 'vmark'), mGRN = is('magpie', 'scales'), mTREE = is('magpie', 'solid'), mRB = is('magpie', 'feather'), mAZ = is('magpie', 'none');
  const mRed = mTW || mRB || mGRN, mBeak = mRed ? C.art.pet20 : dk(C.art.white, 0.5), mLeg = mRed ? C.art.pet20 : dk(C.art.white, 0.6);
  const MGHOOD = is('magpie', 'belly', 'feather', 'vmark'), MGCAP = is('magpie', 'none'), NUTC = is('magpie', 'spots'), JAY = is('magpie', 'stripes');
  const mTailC = mPICA || JAY ? C.art.ink : NUTC ? dk(c1, 0.45) : mAZ ? C.palettes[8][0] : mTREE ? C.palettes[4][1] : c1, mTip = !(mPICA || JAY || mTREE), mBand = mTW || mRB || mGRN;
  const mTailL = mTW || mRB ? 1 : mTREE ? 0.95 : mPICA ? 0.85 : mAZ ? 0.8 : mGRN ? 0.75 : NUTC ? 0.64 : 0.6;
  const mWing = mTW || mRB || JAY ? c2 : mAZ ? C.palettes[8][0] : mGRN ? C.art.pet14 : NUTC ? dk(c1, 0.4) : C.art.ink;
  const mTips = (col: string) => [[-25, 10.5], [-19, 11], [-13, 9.8]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="3.2" ry="1.9" transform="rotate(-20 ${x} ${y})" fill="${col}"/>`).join('');
  const mWingFx = H !== 'magpie' ? '' : mTW || mRB || mGRN || NUTC ? mTips(C.art.white) : mAZ ? mTips(C.palettes[8][2])
    : mPICA ? `<ellipse cx="-7" cy="2.5" rx="8" ry="3.6" transform="rotate(10 -7 2.5)" fill="${C.art.white}"/><path d="M-28,10.5Q-16,11 -2,6.5" fill="none" stroke="${C.palettes[8][0]}" stroke-width="2.6" opacity=".85"/>`
    : JAY ? `<path d="M-14,2.5Q-14,0.6 -12,0.3L-5,-0.6Q-3,-0.8 -2.6,1.2L-2.2,4Q-2,5.6 -4,5.8L-12,6.8Q-14,7 -14,5Z" fill="${C.palettes[8][0]}"/><path d="M-11.4,1V6.4M-8.4,0.5V6M-5.4,0V5.6" stroke="${C.art.ink}" stroke-width=".9" opacity=".8"/><path d="M-9.9,0.8V6.2M-6.9,0.3V5.8" stroke="${C.palettes[8][2]}" stroke-width=".9"/><path d="M-24,9L-14,7L-13,10L-23,12Z" fill="${C.art.white}"/>`
    : mTREE ? `<path d="M-17,3L-12,1.5L-10,10L-15,11.5Z" fill="${C.art.white}"/>` : '';
  /* 藍鵲細節：飛羽分層、覆羽線、胸前羽鱗、腳鱗、嘴脊與鼻孔、喜鵲尾羽藍綠光澤、頭頂翹羽（正面同） */
  const mDet = H !== 'magpie' ? '' : `<path d="M-31,11.2q2.4,-3 5.2,-1q2.4,-3 5.2,-0.9q2.4,-2.8 5.2,-0.6" fill="none" stroke="${OL}" stroke-width="1" opacity=".55"/><path d="M-2,2.5Q-12,0.5 -21,5.5" fill="none" stroke="${OL}" stroke-width="1" opacity=".35"/>`;
  const R2 = seed(7331);
  /* 虎斑：一條條細碎、長短不一、方向各自偏斜（±25°）的深色紋，約一成五特別粗 */
  /* 不等寬筆觸：由 (x,y) 往下長 l 的二次曲線（控制點 x 為 cx、終點 x 為 ex），中段最粗 W、兩端收尖（起筆稍鈍、收筆較尖）；brk>0 時在該處斷開，兩段各自收尖；整筆以中點為軸轉 rot 度 */
  const brush = (x: number, y: number, cx: number, ex: number, l: number, W: number, rot: number, col: string, o: number, brk = 0, gap = 0) => {
    const at = (t: number) => { const u = 1 - t; return [u * u * x + 2 * u * t * cx + t * t * ex, y + l * t, 2 * u * (cx - x) + 2 * t * (ex - cx), l]; };
    const piece = (t0: number, t1: number) => {
      const N = 8, L: string[] = [], Rr: string[] = [];
      for (let k = 0; k <= N; k++) {
        const t = t0 + (t1 - t0) * k / N, v = k / N, [px, py, dx, dy] = at(t), m = Math.hypot(dx, dy) || 1;
        const ww = W * Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.15)), 0.75) + 0.05;
        L.push(`${r(px + dy / m * ww)},${r(py - dx / m * ww)}`); Rr.push(`${r(px - dy / m * ww)},${r(py + dx / m * ww)}`);
      }
      return `M${L.join('L')}L${Rr.reverse().join('L')}Z`;
    };
    const d = brk ? piece(0, brk) + piece(Math.min(0.95, brk + gap), 1) : piece(0, 1);
    return `<path d="${d}" transform="rotate(${r(rot)},${r(x)},${r(y + l / 2)})" fill="${col}" opacity="${o}"/>`;
  };
  /* 虎斑（台灣犬）：細碎、長短不一、方向各自偏斜（±25°）的筆觸，約一成五特別粗、七成中段有缺口 */
  const brindle = (x0: number, y0: number, w: number, hgt: number, n: number, sw: number, o: number) => Array.from({ length: n }, (_, j) => {
    const x = x0 + (j + 0.5) * w / n + (R2() - 0.5) * w / n * 0.6, l = hgt * (0.55 + R2() * 0.45), y = y0 + (hgt - l) * R2();
    const cx = x + (-1.5 - R2() * 2), ex = x + (-0.5 + R2()), rot = (R2() - 0.5) * 50, W = sw * (0.7 + R2() * 0.6) * (R2() < 0.15 ? 2.1 : 1) * 0.65;
    const brk = R2() < 0.7 ? 0.3 + R2() * 0.35 : 0, gap = (2 + sw) / l;
    return brush(x, y, cx, ex, l, W, rot, dk(c1, 0.5), o, brk, gap);
  }).join('');
  /* 虎斑貓／老虎的條紋：從背脊往下、兩端收尖的帶狀筆觸，老虎更多更粗、偶爾分叉；花豹的梅花斑＝三段短弧圍一圈 */
  const R3 = seed(911), STR = TABBY || TIGER, strC = TIGER ? C.art.ink : dk(c1, 0.48);
  /* 老虎的條紋＝從背脊往下的黑色楔形：上寬下尖、微彎，常成對或分叉 */
  const wedge = (x: number, y: number, l: number, W: number, bend: number) => `<path d="M${r(x - W)},${r(y)}Q${r(x - W * 0.5 + bend)},${r(y + l * 0.55)} ${r(x + bend * 1.6)},${r(y + l)}Q${r(x + W * 0.5 + bend)},${r(y + l * 0.5)} ${r(x + W)},${r(y)}Z" fill="${strC}" opacity=".88"/>`;
  const stripe = (x: number, y: number, l: number, W: number, rot: number) => brush(x, y, x - 2 - R3() * 2, x + (R3() - 0.5) * 2, l, W, rot, strC, 0.9, R3() < 0.2 ? 0.5 + R3() * 0.25 : 0, 0.1)
    + (TIGER && R3() < 0.35 ? brush(x + 2.5, y + l * 0.35, x + 4, x + 5, l * 0.45, W * 0.6, rot + 18, strC, 0.9) : '');
  /* 沿圓弧的不等寬筆觸（中段粗、兩端收尖）：角度以度為單位，0° 向前、-90° 向上 */
  const ringArc = (cx: number, cy: number, R: number, a0: number, a1: number, W: number, ry = 1) => {
    const N = 10, O: string[] = [], I: string[] = [];
    for (let k = 0; k <= N; k++) { const v = k / N, a = ((a0 + (a1 - a0) * v) * Math.PI) / 180, w = W * Math.pow(Math.sin(Math.PI * v), 0.7) + 0.05; O.push(`${r(cx + Math.cos(a) * (R + w))},${r(cy + Math.sin(a) * (R + w) * ry)}`); I.push(`${r(cx + Math.cos(a) * (R - w))},${r(cy + Math.sin(a) * (R - w) * ry)}`); }
    return `M${O.join('L')}L${I.reverse().join('L')}Z`;
  };
  /* 老虎身上的條紋：由 (x,y) 往下長 l、微彎（b）的線條，兩端圓頭、往內只微微變細 */
  const tstripe = (x: number, y: number, l: number, W: number, b: number, sp = 0) => {
    const N = 24, Lp: string[] = [], Rp: string[] = [], Hl: string[] = [], Hr: string[] = [], s0 = 0.28, s1 = 0.74;
    /* sp>0：中段分岔再合併——該段加寬、中間挖一道細長空隙（evenodd） */
    const bump = (v: number) => (sp && v > s0 && v < s1 ? Math.sin(((v - s0) / (s1 - s0)) * Math.PI) : 0);
    for (let k = 0; k <= N; k++) {
      const v = k / N, u = 1 - v, px = u * u * x + 2 * u * v * (x + b) + v * v * (x + b * 0.3), py = y + l * v;
      const dx = 2 * u * b + 2 * v * (b * 0.3 - b), dy = l, m = Math.hypot(dx, dy) || 1, w = W * (1 - 0.3 * Math.pow(v, 2)) + 0.05 + W * sp * 0.8 * bump(v), hw = W * sp * 0.75 * Math.pow(bump(v), 1.3);
      Lp.push(`${r(px + dy / m * w)},${r(py - dx / m * w)}`); Rp.push(`${r(px - dy / m * w)},${r(py + dx / m * w)}`);
      if (hw > 0.05) { Hl.push(`${r(px + dy / m * hw)},${r(py - dx / m * hw)}`); Hr.push(`${r(px - dy / m * hw)},${r(py + dx / m * hw)}`); }
    }
    const ex2 = x + b * 0.3, ey2 = y + l + W * 0.7;
    return `M${Lp[0]}Q${r(x)},${r(y - W * 1.3)} ${Rp[0]}L${Rp.slice(1).join('L')}Q${r(ex2)},${r(ey2)} ${Lp[N]}L${Lp.slice(0, N).reverse().join('L')}Z${Hl.length > 2 ? `M${Hl.join('L')}L${Hr.reverse().join('L')}Z` : ''}`;
  };
  /* 老虎腿上的環紋：從腿前緣（+x）繞到後緣，中段往下垂（像包住圓柱），前緣粗、往後收尖；part<1 只畫到一部分（斷紋） */
  const wrapS = (y: number, len: number, W: number, tilt: number, part = 1) => {
    const N = 10, T: string[] = [], B: string[] = [], x0 = len / 2, sag = len * 0.16;
    for (let k = 0; k <= N; k++) {
      const t = (k / N) * part, px = x0 - len * t, py = y + sag * (1 - Math.pow(2 * t - 1, 2)) + tilt * t, w = W * (1 - 0.7 * t) + 0.1;
      T.push(`${r(px)},${r(py - w)}`); B.push(`${r(px)},${r(py + w)}`);
    }
    return `<path d="M${T[0]}L${T.slice(1).join('L')}L${B.reverse().join('L')}Z" fill="${strC}" opacity=".88"/>`;
  };
  const band = (cx: number, cy: number, len: number, W: number) => brush(cx, cy - len / 2, cx + 1.5, cx + (R3() - 0.5), len, W, 90 + (R3() - 0.5) * 16, strC, 0.9);
  const rosette = (cx: number, cy: number, rr: number) => { const a0 = R3() * 360, arc = (a: number, b: number) => { const p = (t: number) => [cx + Math.cos((t * Math.PI) / 180) * rr, cy + Math.sin((t * Math.PI) / 180) * rr * 0.8]; const [x1, y1] = p(a), [x2, y2] = p(b); return `M${r(x1)},${r(y1)}A${r(rr)} ${r(rr * 0.8)} 0 0 1 ${r(x2)},${r(y2)}`; };
    return `<ellipse cx="${r(cx)}" cy="${r(cy)}" rx="${r(rr * 0.75)}" ry="${r(rr * 0.6)}" fill="${dk(c1, 0.2)}"/><path d="${arc(a0, a0 + 110)}${arc(a0 + 140, a0 + 230)}${arc(a0 + 260, a0 + 330)}" fill="none" stroke="${dk(c1, 0.62)}" stroke-width="${r(rr * 0.42)}" stroke-linecap="round"/>`; };
  const light = TUX ? C.art.white : H === 'deer' && (p.pattern === 'spots' || p.pattern === 'feather' || p.pattern === 'none') ? C.art.white : c3;
  /* 腿：大腿＋小腿兩段；0、2 是近側（前、後），1、3 是遠側（顏色較深、畫在身體後面）。
     `${id}s${i}` 在髖／肩轉動、`${id}k${i}` 在膝轉動；後腿靜止時大腿前傾、小腿後斜（跗關節） */
  const legSvg = (i: number) => {
    const front = i % 2 === 0 ? i === 0 : i === 1, far = i % 2 === 1;
    const fr = BIRD ? i === 0 : front;
    const x = BIRD ? (far ? -3 : 3) : (fr ? 1 : -1) * bl * 0.55 + (far ? -3 : 0), y = by + bh * 0.35;
    const L = -y, sh = (v: string) => far ? dk(v, 0.18) : v, col = sh(TORTL && front ? c1 : BPANDA || RPAN || RAG ? limbC : HUSKY && !front ? dk(c1, 0.5) : base), scol = sh(HUSKY && !front ? dk(c1, 0.5) : limbC || base);
    if (BIRD) {
      /* 猛禽黃腳＋黑爪；貓頭鷹腳上覆羽（與正面一致） */
      const L1 = Math.max(6, bh * 0.35), L2 = L - L1 * 0.6, leg2 = dk(H === 'raptor' ? C.art.pet10 : H === 'magpie' ? mLeg : C.art.pet16, far ? 0.25 : 0);
      const mScl = H === 'magpie' ? [0.35, 0.55, 0.75].map((t) => `<path d="M-1.8,${r(L2 * t)}h3.6" stroke="${dk(leg2, 0.35)}" stroke-width=".9"/>`).join('') : '', RP = H === 'raptor', fthC = dk(SNOWY ? C.art.white : c3, far ? 0.15 : 0), claws = RP ? `<path d="M${r(7.5)},${r(L2 + 1)}l1.2,1.4M${r(-4.6)},${r(L2 + 1.6)}l-1,1.2M${r(3.4)},${r(L2 - 1.2)}l1.2,0.6" stroke="${C.art.ink}" stroke-width="1.4" stroke-linecap="round"/>` : '', fth = RP && OWL ? `<path d="M0,0V${r(L2 * 0.8)}" stroke="${OL}" stroke-width="${r(lw + 5.4)}" stroke-linecap="round"/><path d="M0,0V${r(L2 * 0.8)}" stroke="${fthC}" stroke-width="${r(lw + 3)}" stroke-linecap="round"/>` : '';
      return `<g transform="translate(${r(x)},${r(y)})"><g id="${id}s${i}"><ellipse cx="0" cy="${r(L1 * 0.3)}" rx="${r(lw + 2.5)}" ry="${r(L1 * 0.65)}" fill="${far ? dk(c3, 0.15) : c3}" ${stk}/><g transform="translate(0,${r(L1 * 0.6)}) rotate(-14)"><g id="${id}k${i}"><path d="M0,0V${r(L2)}M0,${r(L2)}l7,1M0,${r(L2)}l-4,1.5M0,${r(L2)}l3,-1" fill="none" stroke="${leg2}" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round"/>${fth}${claws}${mScl}</g></g></g></g>`;
    }
    const hind = !front, L1 = L * (hind ? 0.5 : 0.48), L2 = L - L1 + 2;
    const tw = (hind ? 1.55 : 1.15) * lw * (H === 'rabbit' && hind ? 1.3 : 1), sw = lw * 0.9;
    /* 大腿上緣不畫框線，和身體接成一體 */
    const td = hind
      ? `M${r(-tw * 0.62)},-8C${r(-tw * 0.8)},${r(L1 * 0.5)} ${r(-sw * 0.7)},${r(L1 + 1)} 0,${r(L1 + 2)}C${r(sw * 0.7)},${r(L1 + 1)} ${r(tw * 0.75)},${r(L1 * 0.45)} ${r(tw * 0.5)},-8`
      : `M${r(-tw / 2)},-7C${r(-tw / 2)},${r(L1 * 0.5)} ${r(-sw * 0.6)},${r(L1)} ${r(-sw * 0.45)},${r(L1 + 2)}Q0,${r(L1 + 4)} ${r(sw * 0.45)},${r(L1 + 2)}C${r(sw * 0.6)},${r(L1)} ${r(tw / 2)},${r(L1 * 0.5)} ${HUSKY ? `${r(tw / 2)},${r(L1 * 0.22)}Q${r(tw / 2)},-6 ${r(-tw * 0.1)},-8` : `${r(tw / 2)},-7`}`;
    /* ↑ 哈士奇前腿：前上角改成往前下斜的圓肩，不在白胸上留方角 */
    /* 老虎：沿用原本 12 個 R3 亂數（不打亂後面花紋），當作腿紋的抖動 */
    const tr = TIGER ? Array.from({ length: 12 }, () => R3()) : [];
    /* 哈士奇腿（與正面一致）：前腿淺色、前緣一道深色；後腿深色、前緣一道淺色 */
    const hkD = sh(dk(c1, 0.5)), hkL = sh(c1);
    /* 深淺分界羽化：同一色塊往另一側微移、淡淡疊 6 層，做出漸層邊（不用模糊濾鏡） */
    const soft = (g: string, dx: number, dy: number) => [1, 2, 3, 4, 5, 6].map((k) => `<g transform="translate(${r(dx * k * 0.7)},${r(dy * k * 0.7)})" opacity=".14">${g}</g>`).join('') + g;
    const tbars = HUSKY ? (hind ? soft(`<path d="M${r(tw * 0.5)},${r(L1 * 0.12)}C${r(tw * 0.12)},${r(L1 * 0.4)} ${r(sw * 0.05)},${r(L1 * 0.8)} ${r(sw * 0.1)},${r(L1 + 4)}H${r(tw)}V${r(L1 * 0.12)}Z" fill="${hkL}"/>`, -0.7, -0.35) : soft(`<path d="M${r(-tw)},-10V-4Q${r(-tw * 0.05)},${r(L1 * 0.02)} ${r(tw * 0.16)},${r(L1 * 0.14)}C${r(tw * 0.06)},${r(L1 * 0.6)} ${r(-sw * 0.02)},${r(L1)} 0,${r(L1 + 4)}H${r(tw)}V-10Z" fill="${hkD}"/>`, -0.6, 0.7)) : TIGER ? (hind ? [0.66, 0.86] : [0.66, 0.88]).map((u, j) => wrapS(L1 * u, tw * 1.1, 1.4 * (0.85 + tr[j] * 0.3), -2 + tr[j + 3] * 2, j === 1 ? 0.75 : 1)).join('')
      + (hind ? `<path d="M${r(tw * 0.35)},${r(L1 * 0.1)}Q${r(-tw * 0.05)},${r(L1 * 0.45)} ${r(tw * 0.15)},${r(L1 * 0.85)}" fill="none" stroke="${C.art.ink}" stroke-width="1" stroke-linecap="round" opacity=".18"/>` : '')
      : TWD ? brindle(-tw * 0.55, -4, tw * 1.1, L1 * 0.6, 6, 1.2, far ? 0.4 : 0.6) + brindle(-tw * 0.45, L1 * 0.45, tw * 0.9, L1 * 0.6, 4, 1.1, far ? 0.4 : 0.6) : TABBY ? [0.4, 0.72].map((u, j) => wrapS(L1 * u, tw * 1.1, 1.3 * (0.85 + R3() * 0.3), -2 + R3() * 2, j === 1 ? 0.75 : 1)).join('') : STR ? [0.3, 0.6, 0.88].map((u) => band((R3() - 0.5) * 2, L1 * u, tw * 1.05, 1.6)).join('') : '';
    /* 老虎近側大腿：上緣用遮罩漸隱，框線、填色、腿紋都慢慢融進身體（身上條紋從下面透出來），髖／肩加一道淡肌肉弧線 */
    const blend = (TIGER || HUSKY) && !far, my0 = hind ? -8 : -7;
    if (blend && TIGER) tigTh[hind ? 0 : 2] = `translate(${r(x)},${r(y)}) rotate(${hind ? -12 : 0})`, tigTh[hind ? 1 : 3] = `${td}Z`;
    const mk = (n: string, y1: number) => `<linearGradient id="${id}${n}g${i}" gradientUnits="userSpaceOnUse" x1="0" y1="${r(my0)}" x2="0" y2="${r(y1)}"><stop offset="0" stop-color="${C.art.white}" stop-opacity="0"/><stop offset=".45" stop-color="${C.art.white}" stop-opacity="0"/><stop offset="1" stop-color="${C.art.white}"/></linearGradient><mask id="${id}${n}${i}" maskUnits="userSpaceOnUse" x="${r(-tw * 2)}" y="${r(my0 - 4)}" width="${r(tw * 4)}" height="${r(L1 + 16)}"><rect x="${r(-tw * 2)}" y="${r(my0 - 4)}" width="${r(tw * 4)}" height="${r(L1 + 16)}" fill="url(#${id}${n}g${i})"/></mask>`;
    /* 框線上半段完全不畫、往下漸漸出現（約大腿 85% 才完整），連結處幾乎沒有線 */
    const tmask = blend ? mk('to', L1 * 0.85) : '';
    const tdF = `${td}Z`;
    const thigh = `<defs><clipPath id="${id}tc${i}"><path d="${tdF}"/></clipPath>${tmask}</defs><g><path d="${tdF}" fill="${col}"/><g clip-path="url(#${id}tc${i})">${tbars}${shadeD(`${td}Z`, 2, -6, far ? 0.1 : 0.15)}</g></g><path d="${td}" fill="none" ${stk} stroke-linecap="round"${blend ? ` mask="url(#${id}to${i})"` : ''}/>`;
    /* 腳掌：鹿是分趾的蹄，其他動物有趾縫線（熊、穿山甲加爪） */
    const toe = `stroke="${OL}" stroke-width="1" stroke-linecap="round" opacity="${far ? 0.3 : 0.6}"`;
    /* 老虎大腳掌：前緣三顆趾頭鼓起、偏白，趾縫三條 */
    const tpw = sw * 1.05, tpx = 2, tpy = L2 - 2.5, tpb = tpy + 3.8;
    const tpd = `M${r(tpx - tpw * 0.7)},${r(tpb)}C${r(tpx - tpw * 1.1)},${r(tpb)} ${r(tpx - tpw * 1.05)},${r(tpy - 4)} ${r(tpx - tpw * 0.15)},${r(tpy - 4.2)}`
      + `Q${r(tpx + tpw * 0.25)},${r(tpy - 5.4)} ${r(tpx + tpw * 0.45)},${r(tpy - 3.2)}Q${r(tpx + tpw * 0.8)},${r(tpy - 4)} ${r(tpx + tpw * 0.9)},${r(tpy - 1.2)}`
      + `C${r(tpx + tpw * 1.25)},${r(tpy + 0.5)} ${r(tpx + tpw * 1.2)},${r(tpb)} ${r(tpx + tpw * 0.75)},${r(tpb)}Z`;
    const paw = TIGER ? `<path d="${tpd}" fill="${scol}" ${stk} stroke-linejoin="round"/><path d="${tpd}" fill="${C.art.white}" opacity="${far ? 0.15 : 0.35}"/>`
      + `<path d="M${r(tpx + tpw * 0.45)},${r(tpy - 2.8)}l-0.3,2.4M${r(tpx + tpw * 0.9)},${r(tpy - 0.8)}l-0.6,2" ${toe}/>`
      : H === 'deer'
      ? `<path d="M${r(-sw / 2)},${r(L2 - 4)}h${r(sw)}v4h${r(-sw)}Z" fill="${dk(c2, 0.4)}"/><path d="M0.5,${r(L2 - 3.5)}v3.5" ${toe}/>`
      : `<ellipse cx="2" cy="${r(L2 - 2.5)}" rx="${r(sw * (TIG ? 0.95 : 0.75))}" ry="${TIG ? 3.8 : 3.2}" fill="${H === 'twbear' && !BPANDA ? dk(c1, 0.3) : H === 'pangolin' ? dk(c1, 0.3) : sockC ? sh(sockC) : scol}" ${stk}/><path d="M${r(2 + sw * 0.15)},${r(L2 - 4)}v2.2M${r(2 + sw * 0.45)},${r(L2 - 3.6)}v2" ${toe}/>${H === 'twbear' || H === 'pangolin' ? `<path d="M${r(2 + sw * 0.6)},${r(L2 - 1.5)}l2.5,0.8M${r(2 + sw * 0.35)},${r(L2 - 0.8)}l2.2,0.9" stroke="${C.art.white}" stroke-width="1.1" stroke-linecap="round" opacity="${far ? 0.3 : 0.75}"/>` : ''}`;
    /* 細節：白襪、腿上的斑紋（虎斑、老虎）、黃金獵犬前腳後側的飾毛、小腿前緣的亮面 */
    const sock = sockC ? `<rect x="${r(-sw / 2 + 1)}" y="${r(L2 * 0.6)}" width="${r(sw - 2)}" height="${r(L2 * 0.4 - 2)}" fill="${sh(sockC)}"/>` : '';
    /* 老虎小腿：三道環紋越往下越細、最下面一道只畫半截；後側一條白色內側毛 */
    const bars = HUSKY ? soft(`<rect x="${r(sw * (hind ? 0.05 : 0))}" y="-3" width="${r(sw)}" height="${r(L2 * (hind ? 0.8 : 0.72))}" fill="${hind ? hkL : hkD}"/>`, -0.6, 0) : TIGER ? `<rect x="${r(-sw / 2)}" y="-2" width="${r(sw * 0.38)}" height="${r(L2)}" fill="${C.art.white}" opacity="${far ? 0.3 : 0.55}"/>` + [0.12, 0.34, 0.56].map((u, j) => wrapS(L2 * u, sw * 1.15, 1.25 * (1 - j * 0.15) * (0.9 + tr[6 + j] * 0.2), -1 + tr[9 + j] * 1.5, j === 2 ? 0.6 : 1)).join('')
      : TWD ? [0, 0.3, 0.58, 0.8].map((u) => brindle(-sw / 2, L2 * u - 1, sw, L2 * 0.32, 3, 1.1, far ? 0.4 : 0.6)).join('') : TABBY ? [0.15, 0.4, 0.65].map((u, j) => wrapS(L2 * u, sw * 1.15, 1.15 * (1 - j * 0.15), -1 + R3() * 1.5, j === 2 ? 0.6 : 1)).join('') : STR ? [0.3, 0.55, 0.8].map((u) => band((R3() - 0.5), L2 * u, sw * 1.2, 1.3)).join('') : '';
    const fringe = GOLD && !hind ? `<path d="M${r(-sw / 2)},2${furry(Array.from({ length: 5 }, (_, j) => [r(-sw / 2 - 1), r(2 + j * (L2 * 0.6 / 4))] as [number, number]), -3)}" fill="${scol}" stroke="${OL}" stroke-width="1.6" stroke-linejoin="round"/>` : '';
    const shine = far ? '' : `<path d="M${r(sw / 2 - 2)},2V${r(L2 * 0.55)}" stroke="${C.art.white}" stroke-width="1.6" stroke-linecap="round" opacity=".28"/>`;
    const shin = `${fringe}<rect x="${r(-sw / 2)}" y="-2" width="${r(sw)}" height="${r(L2)}" rx="${r(sw / 2)}" fill="${scol}" ${stk}/>${sock}${bars ? `<defs><clipPath id="${id}kc${i}"><rect x="${r(-sw / 2)}" y="-2" width="${r(sw)}" height="${r(L2)}" rx="${r(sw / 2)}"/></clipPath></defs><g clip-path="url(#${id}kc${i})">${bars}</g>` : ''}<path d="M${r(-sw / 2 + sw * 0.2)},1V${r(L2 - 3)}" stroke="${C.art.ink}" stroke-width="${r(sw * 0.3)}" stroke-linecap="round" opacity="${far ? 0.08 : 0.12}"/>${shine}${paw}`;
    return `<g transform="translate(${r(x)},${r(y)}) rotate(${hind ? -12 : 0})"><g id="${id}s${i}"><g transform="translate(0,${r(L1)}) rotate(${hind ? 20 : 0})"><g id="${id}k${i}">${shin}</g></g>${thigh}</g></g>`;
  };
  /* 尾巴（原點在臀部） */
  const tx = BIRD ? -bl * 0.98 : -bl * 0.95, ty = BIRD ? by - bh * 0.05 : by - bh * 0.35;
  /* 鳥尾：由臀部往後下方展開的尾羽；藍鵲是長短漸層的長尾＋白色羽端，猛禽是寬扇形加橫斑，其他鳥三片小扇尾 */
  const feather = (L: number, w: number, rot: number, fill: string, extra = '') => `<g transform="rotate(${rot})"><path d="M2,${r(-w * 0.45)}C${r(-L * 0.4)},${r(-w * 0.7)} ${r(-L * 0.85)},${r(-w * 0.55)} ${r(-L)},0C${r(-L * 0.85)},${r(w * 0.55)} ${r(-L * 0.4)},${r(w * 0.7)} 2,${r(w * 0.45)}Z" fill="${fill}" ${stk}/>${extra}<path d="M0,0L${r(-L * 0.9)},0" stroke="${OL}" stroke-width="1" opacity=".35"/></g>`;
  const birdTail = () => {
    if (H === 'magpie') {
      const tip = (L: number, w: number) => mTREE ? `<path d="M${r(-L + 10)},${r(-w * 0.4)}C${r(-L + 4)},${r(-w * 0.32)} ${r(-L + 1)},${r(-w * 0.2)} ${r(-L)},0C${r(-L + 1)},${r(w * 0.2)} ${r(-L + 4)},${r(w * 0.32)} ${r(-L + 10)},${r(w * 0.4)}Z" fill="${C.art.ink}"/>` : !mTip ? '' : `${mBand ? `<path d="M${r(-L + 9)},${r(-w * 0.42)}L${r(-L + 9)},${r(w * 0.42)}" stroke="${C.art.ink}" stroke-width="3"/>` : ''}<path d="M${r(-L + 6)},${r(-w * 0.38)}C${r(-L + 3)},${r(-w * 0.3)} ${r(-L + 1)},${r(-w * 0.2)} ${r(-L)},0C${r(-L + 1)},${r(w * 0.2)} ${r(-L + 3)},${r(w * 0.3)} ${r(-L + 6)},${r(w * 0.38)}Z" fill="${C.art.white}"/>`;
      return [[30, 8, 22], [42, 8, 16], [66, 9, 10], [54, 8, 4]].map(([L0, w, a]) => { const L = Math.max(22, L0 * mTailL); return feather(L, w, a, a === 10 ? mTailC : dk(mTailC, 0.08), tip(L, w) + (mPICA ? `<path d="M-4,-1.6H${r(-L + 8)}" stroke="${C.palettes[8][0]}" stroke-width="2" stroke-linecap="round" opacity=".6"/>` : '')); }).join('');
    }
    if (H === 'raptor') {
      const col = p.pattern === 'vmark' || p.pattern === 'feather' ? C.art.white : p.pattern === 'belly' ? dk(c2, 0.3) : c2;
      const bars = [9, 16, 23].map((x) => `<path d="M${-x},-6.5q-2,6.5 0,13" fill="none" stroke="${dk(col, 0.45)}" stroke-width="2.4"/>`).join('');
      return `<g transform="rotate(14)${OWL ? ' scale(.62,1)' : ''}"><path d="M3,-6C-10,-9 -24,-11 -30,-8Q-34,0 -30,8C-24,11 -10,9 3,6Z" fill="${col}" ${stk}/>${p.pattern === 'vmark' ? '' : bars}</g>`;
    }
    return [[20, 7, 24, dk(c2, 0.1)], [24, 7, 14, c2], [20, 7, 4, dk(c2, 0.05)]].map(([L, w, a, f]) => feather(L as number, w as number, a as number, f as string)).join('');
  };
  const tailKind = H === 'deer' ? 'flag' : H === 'pangolin' ? 'thick' : TWD ? 'sickle' : H === 'twbear' ? (RPAN ? 'long' : 'stub') : H === 'hamster' ? 'none' : H === 'rabbit' ? 'puff' : H === 'macaque' ? (P === 'scales' || P === 'solid' || P === 'none' ? 'none' : 'long') : H === 'leopardcat' ? 'long' : BIRD ? 'feather' : H === 'dog' && p.tail !== 'none' && (is('dog', 'solid') || GOLD || POODLE) ? (is('dog', 'solid') ? 'otter' : GOLD ? 'plume' : 'pom') : p.tail;
  const tailC = CPT || HIMA ? catD : CALI ? c1 : is('cat', 'scales') ? c2 : base, ringT = H === 'leopardcat' || RPAN || TABBY || (H === 'macaque' && p.pattern === 'stripes');
  const tailPath = {
    long: `<path d="M0,0C-18,-2 -26,-14 -22,-30" fill="none" stroke="${OL}" stroke-width="${H === 'leopardcat' || RPAN ? 11 : 9}" stroke-linecap="round"/><path d="M0,0C-18,-2 -26,-14 -22,-30" fill="none" stroke="${tailC}" stroke-width="${H === 'leopardcat' || RPAN ? 7 : 5.5}" stroke-linecap="round"/>${TIGER ? [0.3, 0.5, 0.7].map((u) => `<path d="M${r(-22 * u - 4 * Math.sin(u * 3) - 3.5)},${r(-30 * u * u + 1.5)}l7,-2.5" stroke="${C.art.ink}" stroke-width="2.6" stroke-linecap="round"/>`).join('') + `<path d="M-22.6,-28C-22.4,-29 -22.2,-29.6 -22,-30" fill="none" stroke="${C.art.ink}" stroke-width="6" stroke-linecap="round"/>` : ringT ? [0.35, 0.6, 0.85].map((u) => `<circle cx="${r(-22 * u - 4 * Math.sin(u * 3))}" cy="${r(-30 * u * u)}" r="3" fill="${dk(c1, 0.55)}"/>`).join('') : ''}`,
    sickle: `<path d="M0,0C-6,-10 -6,-24 2,-32Q6,-35 9,-33" fill="none" stroke="${OL}" stroke-width="10" stroke-linecap="round"/><path d="M0,0C-6,-10 -6,-24 2,-32Q6,-35 9,-33" fill="none" stroke="${tailC}" stroke-width="6.5" stroke-linecap="round"/><path d="M-3,-8Q-5,-18 0,-27" fill="none" stroke="${dk(c1, 0.5)}" stroke-width="1.2" stroke-linecap="round" opacity=".5"/>`,
    curl: `<path d="M0,0C-10,-4 -14,-16 -6,-22C2,-26 6,-16 -2,-14" fill="none" stroke="${OL}" stroke-width="10" stroke-linecap="round"/><path d="M0,0C-10,-4 -14,-16 -6,-22C2,-26 6,-16 -2,-14" fill="none" stroke="${tailC}" stroke-width="6.5" stroke-linecap="round"/>${HUSKY ? `<path d="M0,0C-10,-4 -14,-16 -6,-22C2,-26 6,-16 -2,-14" transform="translate(-4,-15) scale(.78) translate(4,15)" fill="none" stroke="${dk(c1, 0.5)}" stroke-width="2.6" stroke-linecap="round"/>` : ''}${SHIBA || is('cat', 'scales') ? `<path d="M0,0C-10,-4 -14,-16 -6,-22C2,-26 6,-16 -2,-14" transform="translate(-4,-15) scale(.8) translate(4,15)" fill="none" stroke="${SHIBA ? C.art.white : c3}" stroke-width="3.2" stroke-linecap="round"/>` : ''}${TABBY ? `<path d="M0,0C-10,-4 -14,-16 -6,-22C2,-26 6,-16 -2,-14" fill="none" stroke="${strC}" stroke-width="6.5" stroke-dasharray="3 5" opacity=".85"/>` : ''}`,
    puff: `<circle cx="-4" cy="-3" r="8" fill="${HIMA ? catD : H === 'rabbit' && (RWHITE || DUTCH || P === 'stripes') ? C.art.white : c3}" ${stk}/>`,
    stub: `<ellipse cx="-3" cy="-1" rx="6" ry="5" fill="${BPANDA ? C.art.white : base}" ${stk}/>`,
    flag: `<path d="M0,0Q-8,-6 -6,-14Q2,-12 2,-2Z" fill="${C.art.white}" ${stk}/><path d="M-1,-2Q-5,-7 -4,-12" stroke="${dk(c2, 0.4)}" stroke-width="2" fill="none"/>`,
    thick: H === 'pangolin' ? (() => { const tl = PBLK ? 1.2 : PSUN ? 1.15 : PTEM ? 0.8 : 1, tw = PTEM || PGNT ? 1.2 : 1;
      const plates = [[-32, 3, 5.5], [-23, 0, 7], [-13, -2, 8.5], [-2, -3, 9.5], [9, -2, 10]].map(([x, y, w]) => `<path d="M${x + w},${r(y - w * 0.6)}Q${r(x - w * 0.3)},${r(y - w * 0.7)} ${x - w},${y}Q${r(x - w * 0.3)},${r(y + w * 0.7)} ${x + w},${r(y + w * 0.6)}" fill="${pgC}" stroke="${OL}" stroke-width="1.4"/>`).join('');
      /* 尾根往身體裡收（上緣順著背線延伸、下緣接腹部），鱗片剪裁在尾巴輪廓內，接合處沒有硬邊 */
      const tD = 'M20,2C14,-9 2,-12 -10,-11C-24,-10 -36,-4 -43,6C-30,9 -14,11 2,11C10,11 16,8 20,2Z';
      return `<g transform="${PBLK ? 'rotate(24) ' : ''}scale(${tl},${tw})"><defs><clipPath id="${id}ptc"><path d="${tD}"/></clipPath></defs><path d="${tD}" fill="${PBLK ? dk(c2, 0.3) : dk(pgC, 0.12)}" ${stk}/><g clip-path="url(#${id}ptc)">${plates}</g><path d="${tD}" fill="none" ${stk}/></g>`; })()
      : `<path d="M4,-8Q-30,-12 -40,8Q-26,4 4,10Z" fill="${dk(c1, 0.12)}" ${stk}/>${[-6, -16, -26].map((x) => `<path d="M${x},-7q-4,7 0,13" fill="none" stroke="${OL}" stroke-width="1.5"/>`).join('')}`,
    feather: birdTail(),
    /* 狗尾（與正面一致）：拉布拉多粗直的水獺尾、黃金獵犬羽狀長毛尾、貴賓細尾＋尾端毛球 */
    otter: `<path d="M3,-6Q-14,-8 -30,-1Q-34,2 -30,5Q-14,8 3,7Z" fill="${base}" ${stk}/><path d="M-4,-4Q-16,-5 -27,0" fill="none" stroke="${C.art.white}" stroke-width="1.4" stroke-linecap="round" opacity=".35"/>`,
    plume: `<path d="M3,-6C-10,-10 -22,-18 -31,-14C-37,-11 -37,-4 -33,0Q-31,5 -27,3Q-25,10 -20,7Q-17,13 -12,9Q-8,13 -4,8Q-1,10 2,6Z" fill="${base}" ${stk}/><path d="M-4,4C-12,6 -20,4 -26,-1M-8,7C-16,8 -24,5 -29,-4M-26,-12C-30,-9 -31,-6 -30,-3" fill="none" stroke="${c2}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>`,
    pom: `<path d="M0,0Q-6,-8 -7,-17" fill="none" stroke="${OL}" stroke-width="7" stroke-linecap="round"/><path d="M0,0Q-6,-8 -7,-17" fill="none" stroke="${base}" stroke-width="4" stroke-linecap="round"/><circle cx="-8" cy="-22" r="7.5" fill="${dk(base, 0.06)}" ${stk}/>${[[-11, -24], [-5, -25], [-8, -19]].map(([x, y]) => `<path d="M${x - 2},${y}a2,2 0 1,1 2.4,1.6" fill="none" stroke="${c2}" stroke-width="1.1" stroke-linecap="round" opacity=".6"/>`).join('')}`,
    none: '',
  }[tailKind] ?? '';
  /* 炸毛時尾巴豎直變粗，輪廓呈毛邊（`${id}stp`） */
  /* 毛邊：沿著點列畫一個個往外鼓的毛簇（amp 正值往前進方向左側鼓） */
  const furry = (pts: Array<[number, number]>, amp: number) => pts.slice(1).map(([x, y], i) => {
    const [px, py] = pts[i], mx = (px + x) / 2, my = (py + y) / 2, dx = x - px, dy = y - py, L = Math.hypot(dx, dy) || 1;
    return `Q${r(mx + (dy / L) * amp)},${r(my - (dx / L) * amp)} ${r(x)},${r(y)}`;
  }).join('');
  const tailPuff = tailKind === 'long' || tailKind === 'curl' ? (() => {
    const N = 7, cen = Array.from({ length: N + 1 }, (_, i) => { const u = i / N; return [-3 * Math.sin(u * 2.2), -38 * u] as [number, number]; });
    const wid = (u: number) => 7.5 - 2.5 * u;
    const left = cen.map(([x, y], i) => [x - wid(i / N), y] as [number, number]), right = cen.map(([x, y], i) => [x + wid(i / N), y] as [number, number]).reverse();
    const tip: [number, number] = [cen[N][0], cen[N][1] - 5];
    const d = `M${r(left[0][0])},${r(left[0][1])}${furry(left, -3.5)}${furry([left[N], tip, right[0]], -3)}${furry(right, -3.5)}Z`;
    return `<g id="${id}stp" style="display:none"><path d="${d}" fill="${tailC}" ${stk}/>${H === 'leopardcat' || p.pattern === 'stripes' ? [0.3, 0.55, 0.8].map((u) => `<path d="M${r(-3 * Math.sin(u * 2.2) - wid(u) + 2)},${r(-38 * u)}h${r(wid(u) * 2 - 4)}" stroke="${dk(c1, 0.5)}" stroke-width="3" stroke-linecap="round"/>`).join('') : ''}</g>`;
  })() : '';
  const tail = tailPath ? `<g transform="translate(${r(tx)},${r(ty)})"><g id="${id}st"><g id="${id}stn">${tailPath}</g>${tailPuff}</g></g>` : '';
  /* 身體與花紋 */
  /* 穿山甲：拱背的高圓頂身體（與正面松果狀一致），背上一圈鱗片凸出成鋸齒外緣 */
  const pgSeg: number[][][] = [[[-bl, by + bh * 0.55], [-bl * 1.08, by - bh * 0.9], [-bl * 0.3, by - bh * 1.5], [bl * 0.25, by - bh * 1.32]], [[bl * 0.25, by - bh * 1.32], [bl * 0.85, by - bh * 1.15], [bl * 1.08, by - bh * 0.2], [bl * 0.95, by + bh * 0.5]]];
  const pgBody = H !== 'pangolin' ? '' : `M${r(pgSeg[0][0][0])},${r(pgSeg[0][0][1])}` + pgSeg.map((g) => `C${g.slice(1).map(([x, y]) => `${r(x)},${r(y)}`).join(' ')}`).join('') + `C${r(bl * 0.6)},${r(by + bh * 1.05)} ${r(-bl * 0.7)},${r(by + bh * 1.05)} ${r(-bl)},${r(by + bh * 0.55)}Z`;
  const pgEdge = H !== 'pangolin' ? '' : pgSeg.flatMap((g, gi) => [0.12, 0.3, 0.48, 0.66, 0.84].filter((t) => !(gi === 1 && t > 0.6)).map((t) => {
    const u = 1 - t, pt2 = (k: number) => u * u * u * g[0][k] + 3 * u * u * t * g[1][k] + 3 * u * t * t * g[2][k] + t * t * t * g[3][k], dv = (k: number) => 3 * u * u * (g[1][k] - g[0][k]) + 6 * u * t * (g[2][k] - g[1][k]) + 3 * t * t * (g[3][k] - g[2][k]);
    const dl = Math.hypot(dv(0), dv(1)) || 1, x = pt2(0) + (dv(1) / dl) * 3.5, y = pt2(1) - (dv(0) / dl) * 3.5, ang = Math.atan2(dv(1), dv(0)) * 180 / Math.PI, sc2 = 0.62 * (PGNT ? 1.3 : is('pangolin', 'spots') ? 1.22 : is('pangolin', 'none') ? 1.1 : 1);
    const d = is('pangolin', 'vmark') ? 'M-11,-12Q-12,1 -6.5,3L-3.5,0.5L0,5L3.5,0.5L6.5,3Q12,1 11,-12Z' : is('pangolin', 'none') ? 'M-11,-12Q-13,4 0,6Q13,4 11,-12Z' : 'M-11,-12Q-12,2 0,5Q12,2 11,-12Z';
    return `<g transform="translate(${r(x)},${r(y)}) rotate(${r(ang - 180 - 20)}) scale(${r(sc2)})"><path d="${d}" fill="${dk(base, 0.05)}" stroke="${OL}" stroke-width="${r(2.2 / sc2)}" stroke-linejoin="round"/></g>`;
  })).join('');
  /* 貴賓：身體輪廓本身就是一圈波浪捲毛邊（不另外疊圓圈） */
  const poodleBody = !POODLE ? '' : (() => {
    const segs: number[][][] = [[[-bl, by], [-bl, by - bh * 1.15], [bl, by - bh * 1.15], [bl, by]], [[bl, by], [bl, by + bh * 1.05], [-bl, by + bh * 1.05], [-bl, by]]];
    let d = `M${r(-bl)},${r(by)}`;
    segs.forEach((g, gi) => { const n = gi === 0 ? 12 : 9, P = (t: number) => { const u = 1 - t; return [0, 1].map((k) => u * u * u * g[0][k] + 3 * u * u * t * g[1][k] + 3 * u * t * t * g[2][k] + t * t * t * g[3][k]); };
      for (let k = 1; k <= n; k++) { const [x0, y0] = P((k - 1) / n), [x1, y1] = P(k / n), mx = (x0 + x1) / 2, my = (y0 + y1) / 2, dx = x1 - x0, dy = y1 - y0, m = Math.hypot(dx, dy) || 1, rr = m * (gi === 0 ? 0.62 : 0.75); d += `A${r(rr)} ${r(rr)} 0 0 1 ${r(x1)},${r(y1)}`; void mx; void my; } });
    return d + 'Z'; })();
  /* 黃金獵犬（與正面一致）：胸前到肚子下緣是一撮撮下垂的長飾毛（輪廓本身，不是疊上去的線） */
  const goldBody = !GOLD && !RAG ? '' : (() => {
    const B = (t: number) => { const u = 1 - t; return [u * u * u * bl + 3 * u * u * t * bl + 3 * u * t * t * -bl + t * t * t * -bl, by + (3 * u * u * t + 3 * u * t * t) * bh * 1.05]; };
    const n = 9, len = [0, 0, 6, 5, 5, 4, 3, 0, 0], [cx2, cy2] = B(2 / n);
    /* 前胸飾毛往前下翹兩撮，露在前腿前面 */
    let d = `M${r(-bl)},${r(by)}C${r(-bl)},${r(by - bh * 1.15)} ${r(bl)},${r(by - bh * 1.15)} ${r(bl)},${r(by)}`
      + `Q${r(bl * 1.12)},${r(by + bh * 0.3)} ${r(bl * 1.1)},${r(by + bh * 0.72)}Q${r(bl * 1.02)},${r(by + bh * 0.5)} ${r(bl * 0.97)},${r(by + bh * 0.56)}Q${r(bl * 0.97)},${r(by + bh * 0.72)} ${r(bl * 0.9)},${r(by + bh * 0.86)}Q${r(bl * 0.84)},${r(by + bh * 0.6)} ${r(cx2)},${r(cy2)}`;
    for (let k = 3; k <= n; k++) { const [x0, y0] = B((k - 1) / n), [x1, y1] = B(k / n), L = len[k - 1];
      if (!L) { const [xm, ym] = B((k - 0.5) / n); d += `Q${r(2 * xm - (x0 + x1) / 2)},${r(2 * ym - (y0 + y1) / 2)} ${r(x1)},${r(y1)}`; continue; }
      const tx = x0 + (x1 - x0) * 0.62, ty = Math.max(y0, y1) + L;
      d += `Q${r(x0 + (x1 - x0) * 0.2)},${r(y0 + L * 0.55)} ${r(tx)},${r(ty)}Q${r(tx + (x1 - tx) * 0.2)},${r(y1 + L * 0.2)} ${r(x1)},${r(y1)}`; }
    return d + 'Z'; })();
  const plainBody = `M${r(-bl)},${r(by)}C${r(-bl)},${r(by - bh * 1.15)} ${r(bl)},${r(by - bh * 1.15)} ${r(bl)},${r(by)}C${r(bl)},${r(by + bh * 1.05)} ${r(-bl)},${r(by + bh * 1.05)} ${r(-bl)},${r(by)}Z`;
  const bodyD = pgBody || poodleBody || goldBody || (BIRD
    ? `M${r(bl)},${r(by - bh * 0.6)}C${r(bl * 0.9)},${r(by + bh * 1.1)} ${r(-bl * 0.5)},${r(by + bh * 1.1)} ${r(-bl * 1.05)},${r(by - bh * 0.1)}C${r(-bl * 0.6)},${r(by - bh * 1.05)} ${r(bl * 0.6)},${r(by - bh * 1.3)} ${r(bl)},${r(by - bh * 0.6)}Z`
    : `M${r(-bl)},${r(by)}C${r(-bl)},${r(by - bh * 1.15)} ${r(bl)},${r(by - bh * 1.15)} ${r(bl)},${r(by)}C${r(bl)},${r(by + bh * 1.05)} ${r(-bl)},${r(by + bh * 1.05)} ${r(-bl)},${r(by)}Z`);
  const pt = p.pattern;
  const R = seed(H.length * 97 + pt.length * 13);
  let pat = '', tigRump = '', tigFore = '';
  const tigTh: string[] = [];
  if (H === 'pangolin') {
    /* 鱗片一排排朝尾巴方向疊（尖端朝後），下方露出臉色的腹部；鱗片大小、形狀依品種 */
    const sc = PWHT ? 'M-11,-12Q-12,1 -6.5,3L-3.5,0.5L0,5L3.5,0.5L6.5,3Q12,1 11,-12Z' : PTEM ? 'M-11,-12Q-13,4 0,6Q13,4 11,-12Z' : 'M-11,-12Q-12,2 0,5Q12,2 11,-12Z';
    const ss = 0.6 * pgS, dx = 12.5 * pgS, dy = 7.5 * pgS;
    pat = `<ellipse cx="${r(bl * 0.1)}" cy="${r(by + bh * 1.02)}" rx="${r(bl * 1.05)}" ry="${r(bh * 0.42)}" fill="${pgFace}"/>`;
    for (let row = 0, yy = by + bh * 0.42; yy > by - bh - 6; row++, yy -= dy) for (let xx = -bl * 1.15 + (row % 2) * dx * 0.5; xx < bl * 1.15; xx += dx)
      pat += `<g transform="translate(${r(xx)},${r(yy)}) rotate(22) scale(${r(ss)})"><path d="${sc}" fill="${(row + Math.round(xx / dx)) % 2 ? pgC : dk(pgC, 0.07)}" stroke="${OL}" stroke-width="${r(1.6 / ss)}" stroke-linejoin="round"/>${PPHI ? `<path d="M-9.5,-1Q0,6 9.5,-1" fill="none" stroke="${c3}" stroke-width="${r(2.2 / ss * 0.6)}" stroke-linecap="round" opacity=".75"/>` : `<path d="M-6,-6Q0,-1 6,-6" fill="none" stroke="${c3}" stroke-width="${r(1.5 / ss * 0.6)}" stroke-linecap="round" opacity=".55"/>`}</g>`;
    if (pgHair) pat += Array.from({ length: 9 }, (_, i) => `<path d="M${r(-bl * 0.9 + i * bl * 0.24)},${r(by + bh * 0.62)}l-1.2,4" stroke="${dk(pgFace, 0.35)}" stroke-width="1" stroke-linecap="round"/>`).join('');
  }
  else if ((pt === 'belly' || pt === 'vmark') && H !== 'hamster') pat = `<ellipse cx="${r(pt === 'vmark' ? bl * 0.75 : 0)}" cy="${r(by + bh * 0.85)}" rx="${r(pt === 'vmark' ? bl * 0.35 : bl * 0.85)}" ry="${r(bh * 0.55)}" fill="${pt === 'vmark' && H === 'twbear' ? C.art.white : light}"/>`;
  /* 靈長類（與正面一致）：身上不畫斑點、條紋、鱗片；狐猴、日本獼猴白／淺肚，紅毛猩猩長毛垂下 */
  else if (H === 'deer' && (pt === 'stripes' || pt === 'scales')) pat = '';
  /* 兔（與正面一致）：英國斑點兔背上一列由大到小的斑點、米克斯白底大色塊、野兔色白肚、雷克斯兔與獅子兔淺色肚子（不畫通用斑點／條紋／鱗片） */
  /* 倉鼠（與正面一致）：黃金鼠白肚；三線鼠淡色身體＋白肚（弧形分界）＋背線；公婆鼠背部較深、白肚有深色分界、粗背線；布丁鼠奶油色＋白肚；熊貓鼠白底＋腰間黑帶；長毛鼠毛束；米克斯白底色塊 */
  else if (H === 'bird' && (pt === 'spots' || pt === 'scales')) pat = '';
  else if (H === 'magpie') pat = '';
  /* 猛禽身體（與正面一致）：大冠鷲深褐＋白點、領角鴞斑點、鳳頭蒼鷹白胸＋紅褐橫紋、白頭海鵰深色身體、倉鴞白肚、遊隼白胸＋橫紋、雪鴞白底黑點、褐林鴞淺肚＋橫紋 */
  else if (H === 'bird' && pt === 'stripes') pat = [0, 1, 2, 3].map((k) => `<path d="M${r(-bl * 0.9)},${r(by - bh * (0.85 - k * 0.22))}${Array.from({ length: 8 }, () => `q${r(bl * 0.1)},-2.6 ${r(bl * 0.2)},0`).join('')}" fill="none" stroke="${C.art.ink}" stroke-width="1.3" opacity=".6"/>`).join('');
  else if (H === 'hamster') { const hD = dk(c1, 0.55), wb = (y: number, op: number, edge = '') => { const d = `M${r(-bl * 1.1)},${r(y + 3)}Q${r(-bl * 0.6)},${r(y - 5)} ${r(-bl * 0.2)},${r(y + 2)}Q${r(bl * 0.25)},${r(y - 6)} ${r(bl * 0.65)},${r(y + 1)}Q${r(bl * 0.9)},${r(y - 4)} ${r(bl * 1.1)},${r(y)}`; return `<path d="${d}V${r(by + bh * 2)}H${r(-bl * 1.1)}Z" fill="${C.art.white}" opacity="${op}"/>` + (edge ? `<path d="${d}" fill="none" stroke="${edge}" stroke-width="2" stroke-linecap="round" opacity=".55"/>` : ''); };
    const top = (col: string, op: number) => `<rect x="${r(-bl * 1.2)}" y="${r(by - bh * 2)}" width="${r(bl * 2.4)}" height="${r(bh * 4)}" fill="${col}" opacity="${op}"/>`, dors = (w: number) => `<path d="M${r(-bl * 0.95)},${r(by - bh * 0.92)}Q0,${r(by - bh * 1.12)} ${r(bl * 0.9)},${r(by - bh * 0.95)}" fill="none" stroke="${hD}" stroke-width="${w}" stroke-linecap="round" opacity=".85"/>`;
    pat = pt === 'belly' ? wb(by + bh * 0.25, 0.92)
      : pt === 'spots' ? top(C.art.white, 0.58) + wb(by + bh * 0.1, 0.9) + dors(1.8)
      : pt === 'stripes' ? top(dk(c1, 0.22), 0.55) + wb(by + bh * 0.2, 1, hD) + dors(4.2)
      : pt === 'vmark' ? top(c3, 0.55) + wb(by + bh * 0.35, 0.8)
      : pt === 'scales' ? `<path d="M${r(-bl * 0.35)},${r(by - bh * 1.5)}Q${r(-bl * 0.25)},${r(by)} ${r(-bl * 0.35)},${r(by + bh * 1.5)}H${r(bl * 0.15)}Q${r(bl * 0.05)},${r(by)} ${r(bl * 0.15)},${r(by - bh * 1.5)}Z" fill="${hD}"/>`
      : pt === 'feather' ? `<ellipse cx="0" cy="${r(by + bh * 0.9)}" rx="${r(bl * 0.88)}" ry="${r(bh * 0.5)}" fill="${c3}" opacity=".55"/>` + Array.from({ length: 7 }, (_, i) => `<path d="M${r(-bl * 0.8 + i * bl * 0.27)},${r(by - bh * 0.5 + (i % 2) * 3)}q-2,5 1,${r(bh * 0.9)}" fill="none" stroke="${c2}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>`).join('')
      : pt === 'none' ? `<ellipse cx="${r(-bl * 0.45)}" cy="${r(by - bh * 0.4)}" rx="${r(bl * 0.4)}" ry="${r(bh * 0.65)}" fill="${c1}"/><ellipse cx="${r(bl * 0.35)}" cy="${r(by + bh * 0.1)}" rx="${r(bl * 0.18)}" ry="${r(bh * 0.35)}" fill="${hD}"/>`
      : ''; }
  else if (H === 'rabbit') pat = pt === 'spots' ? Array.from({ length: 7 }, (_, i) => `<circle cx="${r(bl * (0.55 - i * 0.24))}" cy="${r(by - bh * (0.75 - i * 0.03) + (i % 2) * 2)}" r="${r(3.8 - i * 0.25)}" fill="${c1}"/>`).join('') + [0, 1, 2].map((i) => `<circle cx="${r(bl * (0.45 - i * 0.4))}" cy="${r(by + bh * 0.05)}" r="${r(2.6 - i * 0.3)}" fill="${c1}"/>`).join('')
    : pt === 'none' ? `<ellipse cx="${r(-bl * 0.4)}" cy="${r(by - bh * 0.45)}" rx="${r(bl * 0.38)}" ry="${r(bh * 0.6)}" fill="${c1}"/><ellipse cx="${r(bl * 0.45)}" cy="${r(by - bh * 0.6)}" rx="${r(bl * 0.22)}" ry="${r(bh * 0.4)}" fill="${catD}"/>`
    : `<ellipse cx="0" cy="${r(by + bh * 0.9)}" rx="${r(bl * 0.88)}" ry="${r(bh * 0.5)}" fill="${pt === 'stripes' ? C.art.white : c3}" opacity="${pt === 'stripes' ? 0.9 : 0.6}"/>`;
  else if (H === 'macaque') pat = P === 'stripes' || P === 'spots' ? `<ellipse cx="0" cy="${r(by + bh * 0.9)}" rx="${r(bl * 0.88)}" ry="${r(bh * 0.5)}" fill="${C.art.white}" opacity=".7"/>`
    : P === 'scales' ? Array.from({ length: 9 }, (_, i) => { const x = -bl * 0.8 + i * bl * 0.2; return `<path d="M${r(x)},${r(by - bh * 0.6 + (i % 2) * 3)}q-2,${r(bh * 0.6)} 1,${r(bh * 1.2)}" fill="none" stroke="${dk(c1, 0.25)}" stroke-width="1.4" stroke-linecap="round" opacity=".7"/>`; }).join('') : '';
  else if (pt === 'spots') pat = Array.from({ length: 7 }, (_, i) => `<circle cx="${r(-bl * 0.7 + i * bl * 0.24)}" cy="${r(by - bh * 0.35 + (R() - 0.5) * bh * 0.6)}" r="${r(2.4 + R() * 1.8)}" fill="${H === 'deer' ? C.art.white : DAL ? dalC : dk(c1, 0.5)}"/>`).join('');
  else if (TWD) pat = brindle(-bl * 0.95, by - bh * 1.15, bl * 1.9, bh * 1.5, 26, 1.4, 0.65);
  /* 老虎身上：條紋依身體中心向外分散——每道從輪廓往中心伸，由臀部繞過背脊到肩膀 */
  /* 虎斑貓沿用老虎的放射狀細條紋（顏色為深棕、不畫白肚；臀部與肩部條紋直接畫在身上，被腿蓋住） */
  else if (TIGER || TABBY) pat = (TIGER ? `<ellipse cx="${r(bl * 0.05)}" cy="${r(by + bh * 0.95)}" rx="${r(bl * 0.92)}" ry="${r(bh * 0.42)}" fill="${C.art.white}"/>` : '') + Array.from({ length: 13 }, (_, i) => {
    const bcx = 0, bcy = by + bh * 0.85, th = ((-196 + (i + 0.5) * 212 / 13 + (R3() - 0.5) * 5) * Math.PI) / 180;
    const px = bcx + Math.cos(th) * bl * 1.08, py = bcy + Math.sin(th) * bh * 2, vx = bcx - px, vy = bcy - py, L = Math.hypot(vx, vy);
    const ang = (Math.atan2(-vx, vy) * 180) / Math.PI, l = TABBY ? L * (i % 2 ? 0.5 : 0.66) * (0.9 + R3() * 0.15) : L * (i % 2 ? 0.62 : 0.8) * (0.9 + R3() * 0.15) * (i < 4 ? 0 : 1) + (i < 4 ? Math.max(0, Math.min(((by + bh * 0.35) * 0.7 - py) * L / vy, vx > 0 ? (-bl * 0.55 + lw * 1.55 * 0.25 - px) * L / vx : 1e9)) : 0);
    const fore = i >= 9, lf = TABBY ? l : fore ? Math.max(0, Math.min(l, ((by + bh * 0.35) * (1 - 0.48 * 0.6) - py) * L / vy, vx < 0 ? (bl * 0.55 - lw * 1.15 * 0.25 - px) * L / vx : 1e9)) : l;
    /* 寬度略有差異的線條（每道 0.85～1.15 倍，同一道只微微變細），兩端圓頭、微彎；第 4、8 道中段分岔再合併 */
    const W = 1.7 * (0.85 + R3() * 0.3), b = (R3() - 0.5) * 6;
    const g = `<g transform="rotate(${r(ang)},${r(px)},${r(py)})"><path d="${tstripe(px, py, lf, W, b, i === 4 || i === 8 ? 1 : 0)}" fill="${strC}" fill-rule="evenodd" opacity=".88"/></g>`;
    /* 臀部 4 道：長度改成剛好到大腿中線再下去一點（y＝大腿頂＋大腿長×0.6，且不越過大腿前半），另外畫在後大腿之上（tigRumpSvg）、不超出大腿 */
    if (TABBY) return g;
    if (i < 4) { tigRump += g; return ''; }
    /* 肩部 4 道（i≥9）同理：到前大腿中線再多一點、不越過前大腿後半 */
    if (fore) { tigFore += g; return ''; }
    return g;
  }).join('');
  else if (STR) { const N = TIGER ? 10 : 7; pat = Array.from({ length: N }, (_, i) => { const u = -0.82 + (i + 0.5) * 1.64 / N + (R3() - 0.5) * 0.08, l = bh * (TIGER ? 1.5 : 1.25) * (0.75 + R3() * 0.3); return stripe(bl * u, by - bh * 0.98 + Math.abs(u) * bh * 0.12, l, TIGER ? 3.4 : 2.8, (R3() - 0.5) * 14 + u * 10); }).join('') + (TABBY ? `<path d="M${r(-bl * 0.85)},${r(by - bh * 0.98)}Q0,${r(by - bh * 1.18)} ${r(bl * 0.75)},${r(by - bh * 1.0)}" fill="none" stroke="${strC}" stroke-width="2.4" stroke-linecap="round" opacity=".85"/>` : ''); }
  else if (pt === 'stripes') pat = [-0.6, -0.25, 0.1, 0.45].map((u) => `<path d="M${r(bl * u)},${r(by - bh * 1.1)}q-3,${r(bh * 0.6)} 0,${r(bh * 0.9)}" fill="none" stroke="${dk(c1, 0.45)}" stroke-width="3.2" stroke-linecap="round"/>`).join('');
  else if (pt === 'scales') pat = Array.from({ length: 5 }, (_, i) => `<path d="M${r(-bl * 0.6 + i * bl * 0.3)},${r(by - bh * 0.4)}q5,6 10,0" fill="none" stroke="${dk(c1, 0.35)}" stroke-width="1.6"/>`).join('');
  /* 米克斯狗（與正面一致）：一身短毛刷紋，不畫色塊 */
  else if (pt === 'none' && H === 'dog') pat = Array.from({ length: 22 }, (_, i) => { const x = bl * (-0.9 + ((i * 0.618) % 1) * 1.8), y = by + bh * (-0.85 + ((i * 0.382 + i * 0.13) % 1) * 1.5); return `<path d="M${r(x)},${r(y)}l-2.4,4.2M${r(x + 2.6)},${r(y + 0.6)}l-2,3.6" stroke="${dk(c1, 0.3)}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>`; }).join('');
  else if (pt === 'none' && (H === 'cat' || H === 'dog')) pat = `<ellipse cx="${r(-bl * 0.35)}" cy="${r(by - bh * 0.5)}" rx="${r(bl * 0.32)}" ry="${r(bh * 0.5)}" fill="${dk(c1, 0.35)}"/>`;
  if (QUAK) pat += `<ellipse cx="${r(bl * 0.65)}" cy="${r(by - bh * 0.05)}" rx="${r(bl * 0.45)}" ry="${r(bh * 0.95)}" fill="${C.palettes[4][2]}"/>` + [0, 1, 2, 3].map((row) => [0, 1, 2].map((k) => `<path d="M${r(bl * (0.4 + k * 0.17 + (row % 2) * 0.08))},${r(by - bh * 0.5 + row * 5)}q3,3.5 6,0" fill="none" stroke="${C.palettes[4][1]}" stroke-width="1.1" opacity=".8"/>`).join('')).join('');
  if (BMIX) pat += `<ellipse cx="${r(bl * 0.1)}" cy="${r(by - bh * 0.5)}" rx="${r(bl * 0.3)}" ry="${r(bh * 0.5)}" fill="${C.art.white}"/><ellipse cx="${r(-bl * 0.5)}" cy="${r(by)}" rx="${r(bl * 0.22)}" ry="${r(bh * 0.4)}" fill="${dk(c1, 0.3)}"/>`;
  if (BIRD) pat += `<ellipse cx="${r(bl * 0.35)}" cy="${r(by + bh * 0.25)}" rx="${r(bl * 0.55)}" ry="${r(bh * 0.6)}" fill="${H === 'magpie' || SNOWY ? C.art.white : c3}" opacity=".9"/>`.repeat(H !== 'magpie' || mPICA ? 1 : 0) + (H === 'magpie' ? [[0.62, -0.35], [0.78, -0.1], [0.55, 0.05], [0.72, 0.25], [0.5, 0.4], [0.35, -0.2]].map(([u, v]) => `<path d="M${r(bl * u - 2.6)},${r(by + bh * v)}q2.6,2.6 5.2,0" fill="none" stroke="${dk(mPICA && v > 0 ? C.art.white : c1, 0.25)}" stroke-width="1" opacity=".55"/>`).join('') : '') + (NUTC ? Array.from({ length: 16 }, (_, i) => `<ellipse cx="${r(bl * (-0.75 + ((i * 0.618) % 1) * 1.55))}" cy="${r(by + bh * (-0.55 + ((i * 0.382 + i * 0.07) % 1) * 1.15))}" rx="1.9" ry="2.4" fill="${C.art.white}" opacity=".92"/>`).join('') : '');
  /* 品種花紋（側面）：哈士奇深色背鞍、三花大色塊、貴賓捲毛、荷蘭兔白色腰帶、三線鼠背線、雲豹雲紋 */
  /* 哈士奇（與正面一致）：背與身側和頭同一深色，一路接到白腹（中間不留淺色帶），前胸白 */
  if (HUSKY) pat = `<path d="M${r(-bl * 1.1)},${r(by + bh * 0.72)}Q${r(0)},${r(by + bh * 0.64)} ${r(bl * 0.6)},${r(by + bh * 0.45)}Q${r(bl * 0.78)},${r(by - bh * 0.4)} ${r(bl * 1.1)},${r(by - bh * 0.6)}V${r(by - bh * 1.3)}H${r(-bl * 1.1)}Z" fill="${dk(c1, 0.5)}"/><ellipse cx="0" cy="${r(by + bh * 0.95)}" rx="${r(bl * 0.9)}" ry="${r(bh * 0.42)}" fill="${C.art.white}"/><ellipse cx="${r(bl * 0.9)}" cy="${r(by + bh * 0.22)}" rx="${r(bl * 0.28)}" ry="${r(bh * 0.75)}" fill="${C.art.white}"/>`;
  /* 黃金獵犬（與正面一致）：前胸到胸下飾毛一片奶油色，帶幾道順毛線 */
  if (GOLD) pat = `<path d="M${r(bl * 1.1)},${r(by - bh * 0.75)}Q${r(bl * 0.5)},${r(by - bh * 0.35)} ${r(bl * 0.42)},${r(by + bh * 0.3)}Q${r(bl * 0.38)},${r(by + bh * 0.9)} ${r(bl * 0.3)},${r(by + bh * 1.6)}H${r(bl * 1.2)}Z" fill="${c3}" opacity=".8"/>`
    + [0.62, 0.78, 0.92].map((f, k) => `<path d="M${r(bl * f)},${r(by - bh * (0.2 - k * 0.15))}C${r(bl * f - 1)},${r(by + bh * 0.2)} ${r(bl * f + 1)},${r(by + bh * 0.5)} ${r(bl * f - 2)},${r(by + bh * (0.85 + (k % 2) * 0.15))}" fill="none" stroke="${c2}" stroke-width="1.2" stroke-linecap="round" opacity=".45"/>`).join('');
  /* 柴犬（與正面一致）：喉嚨接前胸到肚子一片白 */
  if (SHIBA) pat = `<ellipse cx="0" cy="${r(by + bh * 0.9)}" rx="${r(bl * 0.88)}" ry="${r(bh * 0.5)}" fill="${C.art.white}"/><path d="M${r(bl * 1.15)},${r(by - bh * 0.9)}Q${r(bl * 0.62)},${r(by - bh * 0.5)} ${r(bl * 0.55)},${r(by + bh * 0.2)}Q${r(bl * 0.5)},${r(by + bh * 0.6)} ${r(bl * 0.3)},${r(by + bh * 0.8)}H${r(bl * 1.2)}Z" fill="${C.art.white}"/>`;
  if (CALI) pat = `<ellipse cx="0" cy="${r(by + bh * 0.85)}" rx="${r(bl * 0.85)}" ry="${r(bh * 0.55)}" fill="${C.art.white}"/><ellipse cx="${r(-bl * 0.45)}" cy="${r(by - bh * 0.55)}" rx="${r(bl * 0.38)}" ry="${r(bh * 0.5)}" fill="${catD}" transform="rotate(-12,${r(-bl * 0.45)},${r(by - bh * 0.55)})"/><ellipse cx="${r(bl * 0.3)}" cy="${r(by - bh * 0.7)}" rx="${r(bl * 0.26)}" ry="${r(bh * 0.38)}" fill="${C.art.pet16}" opacity=".8"/>`;
  /* 貓（與正面一致）：賓士白胸白腹、三花白底兩色塊、玳瑁深底斑駁、暹羅奶油色身體、布偶奶油色＋白胸長毛、米克斯白胸白腹＋深色塊 */
  if (H === 'cat') {
    const bw = `<ellipse cx="${r(bl * 0.05)}" cy="${r(by + bh * 0.88)}" rx="${r(bl * 0.88)}" ry="${r(bh * 0.55)}" fill="${C.art.white}"/>`, chW = `<ellipse cx="${r(bl * 0.82)}" cy="${r(by + bh * 0.2)}" rx="${r(bl * 0.3)}" ry="${r(bh * 0.75)}" fill="${C.art.white}"/>`;
    const blob2 = (x: number, y: number, rx: number, ry: number, col: string, rot = 0) => `<ellipse cx="${r(x)}" cy="${r(y)}" rx="${r(rx)}" ry="${r(ry)}" fill="${col}" transform="rotate(${rot},${r(x)},${r(y)})"/>`;
    if (TUX) pat = bw + chW;
    else if (CALI) pat = blob2(-bl * 0.45, by - bh * 0.5, bl * 0.42, bh * 0.55, catD, -12) + blob2(bl * 0.35, by - bh * 0.65, bl * 0.3, bh * 0.42, c1, 8) + blob2(-bl * 0.95, by + bh * 0.1, bl * 0.18, bh * 0.35, c1) + blob2(bl * 0.05, by - bh * 0.95, bl * 0.14, bh * 0.2, catD);
    else if (is('cat', 'scales')) pat = Array.from({ length: 16 }, (_, i) => blob2(bl * (-0.95 + ((i * 0.618) % 1) * 1.9), by + bh * (-0.95 + ((i * 0.382 + i * 0.11) % 1) * 1.6), 3 + ((i * 0.27) % 1) * 5, 2.5 + ((i * 0.41) % 1) * 3.5, i % 3 ? c1 : dk(c1, 0.2), i * 23)).join('');
    else if (is('cat', 'vmark')) pat = `<ellipse cx="${r(-bl * 0.1)}" cy="${r(by - bh * 0.7)}" rx="${r(bl * 0.9)}" ry="${r(bh * 0.5)}" fill="${dk(c3, 0.08)}"/>`;
    else if (is('cat', 'feather')) pat = `<ellipse cx="${r(-bl * 0.1)}" cy="${r(by - bh * 0.3)}" rx="${r(bl * 1.15)}" ry="${r(bh * 0.95)}" fill="${dk(c3, 0.12)}"/>` + bw
      + `<path d="M${r(bl * 1.05)},${r(by - bh * 0.8)}Q${r(bl * 0.55)},${r(by - bh * 0.4)} ${r(bl * 0.5)},${r(by + bh * 0.5)}L${r(bl * 0.3)},${r(by + bh * 1.6)}H${r(bl * 1.3)}V${r(by - bh * 0.8)}Z" fill="${C.art.white}"/>`
      + Array.from({ length: 7 }, (_, i) => `<path d="M${r(-bl * 0.85 + i * bl * 0.25)},${r(by - bh * 0.9 + Math.abs(i - 3) * 1.5)}q3,4 1,9" fill="none" stroke="${dk(c3, 0.22)}" stroke-width="1.2" stroke-linecap="round" opacity=".7"/>`).join('');
    else if (CMIX) pat = bw + chW + blob2(-bl * 0.4, by - bh * 0.55, bl * 0.34, bh * 0.45, catD, -10) + blob2(bl * 0.3, by - bh * 0.85, bl * 0.18, bh * 0.25, catD);
  }
  /* 貴賓：全身小捲毛（與正面一致），身體外緣另有一圈捲毛凸起（poodleEdge） */
  if (POODLE) pat = Array.from({ length: 24 }, (_, i) => { const x = bl * (-0.9 + ((i * 0.618) % 1) * 1.8), y = by + bh * (-0.85 + ((i * 0.382 + i * 0.13) % 1) * 1.6); return `<path d="M${r(x - 2.2)},${r(y)}a2.4,2.4 0 1,1 2.8,2" fill="none" stroke="${dk(c1, 0.25)}" stroke-width="1.2" stroke-linecap="round" opacity=".7"/>`; }).join('');
  if (DUTCH) pat = `<path d="M${r(bl * 0.15)},${r(by - bh * 1.2)}Q${r(bl * 0.3)},${r(by)} ${r(bl * 0.15)},${r(by + bh * 1.2)}H${r(bl * 1.2)}V${r(by - bh * 1.2)}Z" fill="${C.art.white}"/>`;
  if (BPANDA) pat = `<path d="M${r(bl * 0.15)},${r(by - bh * 1.2)}Q${r(bl * 0.35)},${r(by)} ${r(bl * 0.2)},${r(by + bh * 1.2)}H${r(bl * 0.85)}Q${r(bl * 0.7)},${r(by)} ${r(bl * 0.75)},${r(by - bh * 1.2)}Z" fill="${dk(C.art.white, 0.82)}"/>`;
  /* 熊胸前（與正面一致）：台灣黑熊白色 V 字月牙、馬來熊黃色胸斑、眼鏡熊淺色胸紋；泰迪熊肚子縫線布塊 */
  if (BTWB || BSUN || BSPEC) { const x0 = bl * 0.8, x1 = bl * 1.12, y0 = by - bh * 0.2, yb = by + bh * 0.75, y1 = by + bh * 0.05, th = BSUN ? 7 : BSPEC ? 4 : 5.5;
    pat = BSPEC
      ? `<path d="M${r(x0)},${r(y0)}Q${r(x0 + 3)},${r(yb)} ${r(x1)},${r(y1)}" fill="none" stroke="${C.art.pet3}" stroke-width="${th}" stroke-linecap="round" opacity=".9"/>`
      : `<path d="M${r(x0)},${r(y0)}Q${r(x0 + 3)},${r(yb + th)} ${r(x1)},${r(y1 + th * 0.6)}L${r(x1)},${r(y1 - th * 0.4)}Q${r(x0 + 6)},${r(yb - th)} ${r(x0 + th * 0.8)},${r(y0 - 1)}Z" fill="${BSUN ? C.art.pet23 : C.art.pet6}"/>`; }
  if (TEDDY) pat = `<ellipse cx="${r(bl * 0.15)}" cy="${r(by + bh * 0.45)}" rx="${r(bl * 0.5)}" ry="${r(bh * 0.55)}" fill="${c3}" stroke="${dk(c1, 0.35)}" stroke-width="1.2" stroke-dasharray="2.5 2.5"/><path d="M${r(-bl * 0.9)},${r(by - bh * 0.95)}Q0,${r(by - bh * 1.15)} ${r(bl * 0.85)},${r(by - bh * 0.9)}" fill="none" stroke="${dk(c1, 0.35)}" stroke-width="1.2" stroke-dasharray="2.5 2.5"/>`;
  if (RPAN) pat = `<ellipse cx="0" cy="${r(by + bh * 0.9)}" rx="${r(bl * 0.9)}" ry="${r(bh * 0.5)}" fill="${dk(c1, 0.55)}"/>`;
  if (CLOUD) pat = [[-0.5, -0.5], [0.05, -0.65], [0.5, -0.3], [-0.2, 0.05]].map(([u, v]) => `<ellipse cx="${r(bl * u)}" cy="${r(by + bh * v)}" rx="${r(bl * 0.2)}" ry="${r(bh * 0.24)}" fill="${dk(c1, 0.25)}" stroke="${dk(c1, 0.6)}" stroke-width="1.8"/>`).join('');
  /* 獵豹：白肚＋全身實心小黑點；花豹：淺肚＋梅花斑（中心較深、外圈斷開的黑環）；美洲獅、獅子：淺色肚子 */
  if (CHEE) pat = `<ellipse cx="0" cy="${r(by + bh * 0.95)}" rx="${r(bl * 0.9)}" ry="${r(bh * 0.45)}" fill="${C.art.white}"/>` + Array.from({ length: 36 }, (_, i) => { const u = -0.9 + ((i % 9) + 0.5 + (R() - 0.5) * 0.7 + (Math.floor(i / 9) % 2) * 0.5) * 1.8 / 9.5, v = -1.0 + (Math.floor(i / 9) + 0.5 + (R() - 0.5) * 0.6) * 1.35 / 4; return `<circle cx="${r(bl * u)}" cy="${r(by + bh * v)}" r="${r(1.3 + R() * 0.6)}" fill="${C.art.ink}" opacity=".85"/>`; }).join('');
  if (PANTH) pat = `<ellipse cx="0" cy="${r(by + bh * 0.95)}" rx="${r(bl * 0.88)}" ry="${r(bh * 0.42)}" fill="${c3}"/>` + Array.from({ length: 13 }, (_, i) => { const row = i < 5 ? 0 : i < 9 ? 1 : 2, k = row ? (i - 5) % 4 : i; return rosette(-bl * 0.78 + k * bl * (row ? 0.42 : 0.36) + (row === 1 ? bl * 0.18 : 0) + (R3() - 0.5) * 3, by + bh * [-0.8, -0.3, 0.18][row] + (R3() - 0.5) * 3, 3.2 + R3() * 0.9); }).join('');
  if (PUMA || LIONW) pat = `<ellipse cx="0" cy="${r(by + bh * 0.95)}" rx="${r(bl * 0.88)}" ry="${r(bh * 0.42)}" fill="${c3}" opacity=".8"/>`;
  if (LEO) pat = Array.from({ length: 9 }, (_, i) => rosette(-bl * 0.78 + (i % 5) * bl * 0.38 + (i >= 5 ? bl * 0.19 : 0) + (R3() - 0.5) * 3, by - bh * (i >= 5 ? 0.05 : 0.6) + (R3() - 0.5) * 4, 4.4 + R3() * 1.4)).join('');
  /* 共通細節：肚子下緣的陰影、肩與臀的毛流 */
  const furC = dk(base, 0.3);
  if (!BIRD && !PANG) pat = `<ellipse cx="0" cy="${r(by + bh * 1.05)}" rx="${r(bl * 0.95)}" ry="${r(bh * 0.4)}" fill="${C.art.ink}" opacity=".08"/>` + pat
    + `<path d="M${r(bl * 0.5)},${r(by - bh * 0.35)}q-2,4 1,7M${r(bl * 0.42)},${r(by - bh * 0.1)}q-2,4 1,7M${r(-bl * 0.55)},${r(by - bh * 0.5)}q3,4 1,8M${r(-bl * 0.68)},${r(by - bh * 0.2)}q3,4 1,7" fill="none" stroke="${furC}" stroke-width="1.2" stroke-linecap="round" opacity=".55"/>`;
  if (H === 'raptor') { const chest = (col: string, op = 1) => `<ellipse cx="${r(bl * 0.45)}" cy="${r(by + bh * 0.2)}" rx="${r(bl * 0.6)}" ry="${r(bh * 0.85)}" fill="${col}" opacity="${op}"/>`, bars2 = (col: string) => Array.from({ length: 5 }, (_, i) => `<path d="M${r(bl * 0.15)},${r(by - bh * 0.35 + i * 4.5)}q${r(bl * 0.3)},2 ${r(bl * 0.7)},0" fill="none" stroke="${col}" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>`).join(''), dots2 = (n: number, col: string, rr: number) => Array.from({ length: n }, (_, i) => `<circle cx="${r(bl * (-0.8 + ((i * 0.618) % 1) * 1.7))}" cy="${r(by + bh * (-0.7 + ((i * 0.382 + i * 0.07) % 1) * 1.4))}" r="${r(rr)}" fill="${col}"/>`).join('');
    pat += pt === 'belly' ? `<rect x="${r(-bl * 1.2)}" y="${r(by - bh * 2)}" width="${r(bl * 2.4)}" height="${r(bh * 4)}" fill="${rpD}" opacity=".75"/>` + dots2(26, C.art.white, 1.3)
      : pt === 'spots' ? chest(c3, 0.8) + dots2(22, rpD, 1.2)
      : pt === 'stripes' ? chest(C.art.white) + bars2(C.art.pet7)
      : pt === 'vmark' ? `<rect x="${r(-bl * 1.2)}" y="${r(by - bh * 2)}" width="${r(bl * 2.4)}" height="${r(bh * 4)}" fill="${dk(c1, 0.3)}" opacity=".6"/>`
      : pt === 'scales' ? chest(C.art.white, 0.95)
      : pt === 'solid' ? chest(C.art.white, 0.9) + bars2(rpD)
      : pt === 'feather' ? dots2(20, dk(c1, 0.35), 1.6)
      : chest(c3, 0.7) + bars2(rpD); }
  if (BIRD) pat += [0, 1, 2].map((i) => `<path d="M${r(-bl * 0.2 + i * bl * 0.25)},${r(by + bh * 0.05)}q3,3 6,0" fill="none" stroke="${dk(c3, 0.2)}" stroke-width="1" opacity=".6"/>`).join('');
  /* 胸前絨毛 */
  const chest = ['dog', 'cat', 'leopardcat', 'twbear', 'macaque'].includes(H) ? `<path d="M${r(bl * 0.82)},${r(by + bh * 0.05)}l-2.5,3.5l3,0.5l-2,3.5l3,0.3" fill="none" stroke="${OL}" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" opacity=".45"/>` : '';
  /* 炸毛＝弓身：背拱高、肚子收起，背部與兩端的輪廓本身變成蓬起的毛邊（舞台受驚時把 `${id}sbn` 換成 `${id}sba`） */
  const archPts: Array<[number, number]> = [];
  for (let i = 0; i <= 16; i++) { const u = i / 16, w = Math.pow(u, 0.75); archPts.push([-bl * 1.02 + u * bl * 2.04, by - bh * 0.1 - bh * 2.2 * Math.pow(Math.sin(Math.PI * w), 0.9)]); }
  const bellyPts: Array<[number, number]> = [];
  for (let i = 1; i < 8; i++) { const u = 1 - i / 8, w = Math.pow(u, 0.75); bellyPts.push([-bl * 1.02 + u * bl * 2.04, by + bh * 0.55 - bh * 1.05 * Math.sin(Math.PI * w)]); }
  const archD = BIRD || H === 'pangolin' ? '' : `M${r(archPts[0][0])},${r(archPts[0][1])}${furry(archPts, 6)}${furry([archPts[16], ...bellyPts, archPts[0]], 2.5)}Z`;
  const bodyOf = (d: string, cid: string) => `<defs><clipPath id="${cid}"><path d="${d}"/></clipPath></defs><path d="${d}" fill="${base}" ${stk}/><g clip-path="url(#${cid})">${pat}${chest}${shadeD(GOLD || RAG ? plainBody : d, 3, -6)}${PANG || BIRD ? '' : `<ellipse cx="${r(hx - hrE * 0.15)}" cy="${r(hy + hrE * 1.05)}" rx="${r(hrE * 0.75)}" ry="${r(hrE * 0.35)}" fill="${C.art.ink}" opacity=".12"/>`}<path d="${d}" fill="none" stroke="${C.art.white}" stroke-width="5" opacity=".18" transform="translate(-2,-3)"/></g>`;
  const body = `<g id="${id}sbn">${pgEdge}${bodyOf(bodyD, `${id}sc`)}</g>${archD ? `<g id="${id}sba" style="display:none">${bodyOf(archD, `${id}sca`)}</g>` : ''}`;
  /* 翅膀（鳥類；或選了「小翅膀」） */
  const wing = BIRD
    ? `<g transform="translate(${r(bl * 0.2)},${r(by - bh * 0.35)})"><g id="${id}sw"><path d="M0,0C-8,-4 -28,0 -32,12C-20,14 -6,10 4,4Z" fill="${H === 'magpie' ? mWing : SNOWY ? C.art.white : CSE || BALD ? dk(c2, 0.3) : c2}" ${stk}/><path d="M-10,4l-14,6M-6,7l-12,5" stroke="${OL}" stroke-width="1.2" opacity=".6"/>${mWingFx}${mDet}${BUDG ? [0, 1, 2].map((k) => `<path d="M${-26 + k * 3},${6 + k * 2.5}q3,-3 6,0t6,0t6,0" fill="none" stroke="${C.art.ink}" stroke-width="1.1" opacity=".55"/>`).join('') : ''}</g></g>`
    : p.extra === 'wings' ? `<g transform="translate(${r(-bl * 0.1)},${r(by - bh * 0.9)})"><g id="${id}sw"><path d="M0,0C-6,-14 -22,-16 -26,-6C-18,-6 -10,0 0,0Z" fill="${C.art.white}" ${stk}/></g></g>` : '';
  /* 頭 */
  /* 靈長類耳朵與正面一致：日本獼猴、金絲猴、紅毛猩猩、長臂猿藏在毛裡不畫；狐猴尖耳；黑猩猩大耳（臉色）、松鼠猴小白耳 */
  const MQE = H === 'macaque' ? P : '', mqHide = MQE === 'spots' || MQE === 'vmark' || MQE === 'scales' || MQE === 'none';
  const earKind = BIRD || mqHide ? 'none' : H === 'dog' && (is('dog', 'solid') || GOLD || POODLE) ? 'lop' : TWD || MQE === 'stripes' ? 'cat' : TIG || BIGC ? 'bear' : H === 'deer' ? 'leaf' : H === 'pangolin' ? (PCHN ? 'tiny' : 'none') : H === 'hamster' || H === 'macaque' || H === 'twbear' ? 'bear' : H === 'rabbit' ? (p.ears === 'lop' ? 'lop' : 'bunny') : p.ears;
  const earC = is('rabbit', 'spots', 'none') || CALI ? c1 : is('hamster', 'scales') ? dk(c1, 0.55) : is('hamster', 'none') ? c1 : MQE === 'solid' ? C.art.hand1 : MQE === 'feather' ? C.art.white : TIGER ? dk(c1, 0.6) : RPAN ? C.art.white : CPT || HIMA ? catD : DAL ? dalC : HUSKY ? dk(c1, 0.5) : BPANDA ? dk(C.art.white, 0.82) : base;
  /* 耳朵位置：熊在頭頂偏後、獼猴在頭的側面、鹿往後斜 */
  const earAt: Record<string, [number, number]> = { twbear: [-0.3, 0.06], macaque: [-0.05, 0.85], deer: [-0.3, 0.12] };
  const earPos = MQE === 'stripes' ? [-0.05, 0.02] : earAt[H] ?? [0, 0];
  /* 頭頂的耳朵畫兩隻：遠側耳朵略小、顏色較深、朝向和近側耳不同（往後斜），只從近側耳旁露出，不超出頭的輪廓；耳朵長在頭側的（獼猴、垂耳兔、穿山甲）只畫近側一隻 */
  const sideEar = (H === 'macaque' && MQE !== 'stripes') || earKind === 'lop' || earKind === 'tiny';
  const ear = (far: boolean) => {
    if (far && sideEar) return '';
    /* 遠側耳朝不同方向：多數往後斜；鹿的葉形耳本來就往後，遠側改為較立起；圓耳往前錯開、往前傾 */
    const farTilt = earKind === 'leaf' ? 30 : earKind === 'bunny' ? -16 : earKind === 'bear' ? 20 : -34;
    const farDx = earKind === 'bear' ? 6 : 2;
    const [dx, dy] = earPos;
    /* `${id}en`／`${id}ef` 以耳根為軸轉動（耳朵往後貼＝不安、受驚） */
    const bx = -3, byy = r(-hr * 0.72);
    return `<g transform="translate(${r(dx * hr + (far ? farDx : 0))},${r(dy * hr + (far ? 1.5 : 0))})"><g transform="translate(${bx},${byy})"><g id="${id}e${far ? 'f' : 'n'}"><g transform="translate(${-bx},${-byy})${far ? ` translate(${bx},${byy}) rotate(${farTilt}) scale(.9) translate(${-bx},${-byy})` : ''}">${TWD ? `<g transform="translate(-1,${r(-hr * 0.6)}) scale(1,1.12) translate(1,${r(hr * 0.6)})">${earIn(far)}</g>` : MQE === 'stripes' || is('rabbit', 'feather', 'scales') ? `<g transform="translate(-3,${r(-hr * 0.7)}) scale(${MQE ? 0.68 : P === 'feather' ? 0.8 : 0.9}) translate(3,${r(hr * 0.7)})">${earIn(far)}</g>` : earIn(far)}${earMark(far)}</g></g></g></g>`;
  };
  /* 耳朵細節：山貓的黑色耳簇；石虎、老虎、雲豹耳背的白斑 */
  const earMark = (far: boolean) => TIG ? (far ? '' : `<ellipse cx="${r(-6 - hr * 0.02)}" cy="${r(-hr * 0.85)}" rx="1.6" ry="2.2" fill="${C.art.white}"/>`) : earKind !== 'cat' ? '' : (LYNX ? `<path d="M-2.5,${-hr - 11}Q-2,${-hr - 20} -0.5,${-hr - 23}Q0.5,${-hr - 18} 0,${-hr - 11}Z" fill="${C.art.ink}"/>` : '')
    + ((LEO || TIGER || CLOUD) && !far ? `<circle cx="0.5" cy="${r(-hr - 4)}" r="1.8" fill="${C.art.white}" opacity=".9"/>` : '');
  const earIn = (far: boolean) => {
    /* 寫實側面：耳朵開口朝前，從側邊看到的是外側毛色；近側耳只在前緣露一條細內耳，遠側耳不露內耳 */
    const ox = -3, col = far ? dk(CALI ? catD : earC, 0.2) : earC;
    /* ↑ 三花（與正面一致）：一耳橘、一耳深色——近側橘耳，遠側深色耳 */
    const rim = (d: string, w = 1.8) => far ? '' : `<path d="${d}" fill="none" stroke="${c4}" stroke-width="${w}" stroke-linecap="round"/>`;
    const fold = (d: string) => `<path d="${d}" fill="none" stroke="${dk(col, 0.25)}" stroke-width="1.1" stroke-linecap="round" opacity=".7"/>`;
    switch (earKind) {
      case 'cat': if (H === 'cat' || TWD) return `<path d="M${-6 + ox},${r(-hr * 0.62)}Q${-3 + ox},${-hr - 3} ${1 + ox},${-hr - 8}Q${7 + ox},${-hr - 2} ${10 + ox},${r(-hr * 0.5)}Z" fill="${col}" ${stk}/>${rim(`M${6.5 + ox},${r(-hr * 0.58)}Q${4.5 + ox},${-hr - 1} ${1.5 + ox},${-hr - 4.5}`)}${fold(`M${-1 + ox},${r(-hr * 0.66)}Q${0 + ox},${-hr - 2} ${1 + ox},${-hr - 5}`)}`;
      return `<path d="M${-3 + ox},${r(-hr * 0.68)}Q${-1 + ox},${-hr - 6} ${2 + ox},${-hr - 13}Q${6 + ox},${-hr - 4} ${8 + ox},${r(-hr * 0.55)}Z" fill="${col}" ${stk}/>${rim(`M${5.8 + ox},${r(-hr * 0.62)}Q${4.6 + ox},${-hr - 4} ${2.6 + ox},${-hr - 9}`)}${far ? '' : `<path d="M${6.5 + ox},${r(-hr * 0.7)}l2.5,-2M${5.6 + ox},${-hr - 2}l2.4,-1.5" stroke="${C.art.white}" stroke-width="1" stroke-linecap="round" opacity=".8"/>`}${fold(`M${1 + ox},${r(-hr * 0.7)}Q${1.5 + ox},${-hr - 3} ${2 + ox},${-hr - 8}`)}`;
      /* 兔遠側耳（與正面一致）：一支直立、一支在三分之一處彎過去往後垂 */
      case 'bunny': if (far && H === 'rabbit') return `<g transform="translate(${ox},0)"><path d="M-8,${-hr + 1}C-9,${-hr - 6} -7,${-hr - 12} -3,${-hr - 13}C0,${-hr - 12} 1,${-hr - 6} 0,${-hr + 1}Z" fill="${col}" ${stk}/><path d="M-7,${-hr - 10}C-12,${-hr - 18} -22,${-hr - 14} -24,${-hr - 5}C-23,${-hr - 1} -19,${-hr - 1} -17,${-hr - 5}C-14,${-hr - 10} -8,${-hr - 9} -1,${-hr - 11}Z" fill="${col}" ${stk}/></g>`;
        return `<g transform="rotate(-18,${-4 + ox},${-hr + 2})"><path d="M${-8 + ox},${-hr + 1}C${-9 + ox},${-hr - 14} ${-6 + ox},${-hr - 28} ${-3 + ox},${-hr - 29}C${0 + ox},${-hr - 28} ${2 + ox},${-hr - 14} ${0 + ox},${-hr + 1}Z" fill="${col}" ${stk}/>${rim(`M${-0.8 + ox},${-hr - 2}C${0.4 + ox},${-hr - 12} ${-0.8 + ox},${-hr - 22} ${-2.6 + ox},${-hr - 26}`, 2.2)}${fold(`M${-5 + ox},${-hr - 4}C${-5.5 + ox},${-hr - 12} ${-5 + ox},${-hr - 20} ${-3.5 + ox},${-hr - 25}`)}</g>`;
      case 'lop': if (H === 'dog') { const LW = POODLE ? 7.5 : GOLD ? 6.5 : 6, LH = hr * (POODLE ? 0.85 : 0.72), ecol = dk(col, POODLE ? 0.06 : 0.12); return `<g transform="rotate(10,${-6 + ox},${r(-hr * 0.7)})"><path d="M${r(-6 + ox - LW)},${r(-hr * 0.72)}C${r(-6 + ox - LW - 1)},${r(-hr * 0.2)} ${r(-6 + ox - LW + 1)},${r(-hr * 0.7 + LH)} ${r(-6 + ox)},${r(-hr * 0.7 + LH + 2)}C${r(-6 + ox + LW)},${r(-hr * 0.7 + LH)} ${r(-6 + ox + LW)},${r(-hr * 0.2)} ${r(-6 + ox + LW - 2)},${r(-hr * 0.78)}Z" fill="${ecol}" ${stk}/>${POODLE ? [0.15, 0.45, 0.75].map((t) => `<path d="M${r(-8 + ox)},${r(-hr * 0.7 + LH * t)}a2.2,2.2 0 1,1 2.6,1.8" fill="none" stroke="${dk(col, 0.3)}" stroke-width="1.1" stroke-linecap="round" opacity=".6"/>`).join('') : GOLD ? fold(`M${r(-4 + ox)},${r(-hr * 0.5)}q2,${r(LH * 0.4)} -1,${r(LH * 0.8)}`) : fold(`M${r(-5 + ox)},${r(-hr * 0.55)}q1,${r(LH * 0.4)} -0.5,${r(LH * 0.75)}`)}</g>`; }
      return `<g transform="rotate(14,${-6 + ox},${r(-hr * 0.7)})"><ellipse cx="${-6 + ox}" cy="${r(-hr * 0.1)}" rx="5.5" ry="${r(hr * 0.82)}" fill="${dk(col, 0.1)}" ${stk}/>${fold(`M${-11 + ox},${r(-hr * 0.62)}q5,-4 10,0`)}${fold(`M${-7 + ox},${r(-hr * 0.4)}Q${-8.5 + ox},${r(hr * 0.1)} ${-6.5 + ox},${r(hr * 0.55)}`)}</g>`;
      case 'bear': { const R0 = hr * 0.33 * (MQE === 'solid' ? 1.3 : MQE === 'feather' ? 0.75 : 1), cx = -4 + ox, cy = -hr * 0.85; return `<ellipse cx="${r(cx)}" cy="${r(cy)}" rx="${r(R0 * 0.72)}" ry="${r(R0)}" fill="${col}" ${stk}/>${rim(`M${r(cx + R0 * 0.45)},${r(cy + R0 * 0.55)}Q${r(cx + R0 * 0.75)},${r(cy)} ${r(cx + R0 * 0.35)},${r(cy - R0 * 0.75)}`, 2)}${fold(`M${r(cx - R0 * 0.1)},${r(cy + R0 * 0.5)}Q${r(cx + R0 * 0.1)},${r(cy)} ${r(cx - R0 * 0.05)},${r(cy - R0 * 0.55)}`)}`; }
      case 'leaf': return `<g transform="rotate(-22,${-1 + ox},${r(-hr * 0.8)})"><path d="M${-1 + ox},${r(-hr * 0.8 - 4)}C${-8 + ox},${r(-hr * 0.8 - 6.5)} ${-17 + ox},${r(-hr * 0.8 - 3.5)} ${-21 + ox},${r(-hr * 0.8)}C${-17 + ox},${r(-hr * 0.8 + 3.5)} ${-8 + ox},${r(-hr * 0.8 + 5)} ${-1 + ox},${r(-hr * 0.8 + 4)}Z" fill="${col}" ${stk}/>${rim(`M${-3 + ox},${r(-hr * 0.8 - 3.4)}C${-9 + ox},${r(-hr * 0.8 - 5.2)} ${-15 + ox},${r(-hr * 0.8 - 3.2)} ${-19 + ox},${r(-hr * 0.8 - 0.8)}`, 1.6)}${fold(`M${-4 + ox},${r(-hr * 0.8 + 1)}H${-16 + ox}`)}</g>`;
      case 'tiny': return `<path d="M${-4 + ox},${r(-hr * 0.5)}q2,-6 6,-4q1,4 -2,6Z" fill="${col}" ${stk}/>`;
      default: return '';
    }
  };
  /* 鹿角依品種（與正面一致）：梅花鹿四叉、白尾鹿主幹往前彎、山羌短角＋角柄、馴鹿高大多叉＋眉叉、駝鹿掌狀、水鹿三叉 */
  const antPale = dk(C.art.pet26, 0.12), antC = H === 'deer' ? (P === 'vmark' || P === 'scales' ? antPale : C.art.pet4) : C.art.props11;
  const antD = (d: string, w = 2.6) => `<path d="${d}" fill="none" stroke="${OL}" stroke-width="${r(w + 2.4)}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${antC}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const b0 = -hr + 2, AP = H === 'deer' ? P : 'spots';
  const antl = p.extra === 'antlers'
    ? AP === 'stripes' ? antD(`M-2,${b0}L-3,${b0 - 7}Q-4,${b0 - 12} -9,${b0 - 13}M-3,${b0 - 4}l3,-3`, 2.4)
      : AP === 'belly' ? antD(`M-2,${b0}C-7,${b0 - 9} -11,${b0 - 17} -7,${b0 - 23}C-4,${b0 - 26} 2,${b0 - 26} 6,${b0 - 24}M-9,${b0 - 13}l-5,-7M-4,${b0 - 25}l-1,-8M2,${b0 - 25.5}l1,-7`, 2.8)
      : AP === 'vmark' ? `<g transform="translate(-2,${b0}) scale(.66) translate(2,${-b0})">` + antD(`M-2,${b0}C-10,${b0 - 12} -18,${b0 - 24} -14,${b0 - 38}C-12,${b0 - 44} -6,${b0 - 46} -1,${b0 - 43}M-8,${b0 - 14}l8,-5M-14,${b0 - 26}l-7,-3M-15,${b0 - 34}l-6,-1M-11,${b0 - 42}l-1,-6M-3,${b0 - 3}q6,-3 9,1`, 3.4) + '</g>'
      : AP === 'scales' ? `<path d="M-1,${b0}L-5,${b0 - 6}C-12,${b0 - 6} -22,${b0 - 10} -26,${b0 - 22}l4,1l0,-5l4,3l1,-5l3,4l2,-4l2,4l3,-2l0,4C-6,${b0 - 14} -3,${b0 - 8} -1,${b0}Z" fill="${antC}" ${stk} stroke-linejoin="round"/>`
      : AP === 'solid' ? antD(`M-2,${b0}C-4,${b0 - 10} -8,${b0 - 18} -10,${b0 - 28}M-5,${b0 - 6}L2,${b0 - 12}M-9,${b0 - 22}L-3,${b0 - 28}`, 2.8)
      : antD(`M-2,${b0}C-4,${-hr - 10} -10,${-hr - 16} -14,${-hr - 24}M-6,${-hr - 10}L4,${-hr - 18}M-10,${-hr - 17}L-4,${-hr - 26}`)
    /* 小角：長在額頭（耳朵前方），近側一支、遠側一支較深，不被耳朵擋住 */
    : p.extra === 'horns' ? [[hr * 0.1, dk(C.art.pet3, 0.15)], [hr * 0.3, C.art.pet3]].map(([x, col]) => `<path d="M${r((x as number) - 3)},${r(-hr * 0.84)}Q${r((x as number) - 1)},${r(-hr - 5)} ${r((x as number) + 1)},${r(-hr - 8)}Q${r((x as number) + 2)},${r(-hr - 3)} ${r((x as number) + 3)},${r(-hr * 0.86)}Z" fill="${col}" ${stk}/>`).join('') : p.extra === 'antenna' ? `<path d="M0,${-hr}q2,-12 8,-14" fill="none" stroke="${OL}" stroke-width="2"/><circle cx="8" cy="${-hr - 14}" r="3" fill="${c4}"/>` : '';
  /* 側臉輪廓：頭頂→額頭→鼻樑（凹陷處＝止）→鼻尖→下巴→下顎，一筆畫完；吻部長短依動物而不同 */
  const PROF: Record<string, [number, number, number, number, number]> = {
    /* [吻長, 鼻樑高, 下巴高, 額頭凹陷, 臉頰鼓起] × 頭半徑 */
    cat: [0.05, 0.16, 0.52, 0.02, 0.1], /* 貓（與正面一致）：短吻、鼻子低在眼睛前下方，臉較扁圓 */ leopardcat: [0.13, 0.05, 0.58, 0.03, 0.06], dog: [0.32, 0.14, 0.64, 0.2, 0.06],
    rabbit: [0.2, -0.02, 0.56, 0, 0.08], hamster: [0.14, 0.04, 0.5, 0, 0.22], twbear: [0.34, 0.1, 0.64, 0.08, 0.08],
    pangolin: [0.42, 0.08, 0.5, 0, 0], macaque: [0.14, 0.22, 0.6, 0.24, 0], deer: [0.85, 0.02, 0.36, 0.04, 0],
  };
  const [pm, pTop, pBot, pStop, pCheek] = TWD ? [0.34, 0.1, 0.56, 0.1, 0] : TIG ? [0.12, 0.06, 0.66, 0.02, 0.1] : PROF[H] ?? PROF.cat, h = hr;
  const nw = H === 'twbear' ? 6.5 : H === 'dog' ? 5.5 : H === 'deer' ? 5 : H === 'cat' ? 3.4 : 4, nh = H === 'twbear' ? 5 : H === 'dog' ? 4.6 : H === 'cat' ? 3 : 3.6;
  /* 吻端鈍圓：吻部越高，鼻尖往前鼓得越多 */
  const n1x = h * (0.9 + pm), n1y = h * pTop, bul = H === 'cat' ? 1.2 : 1.5 + (pBot - pTop) * h * 0.22, n2y = h * (pTop + (pBot - pTop) * 0.55), chx = h * (H === 'cat' ? 0.7 : 0.55 + pm * 0.5), chy = h * pBot;
  /* ↑ 貓：下巴往前收在鼻子正下方偏後，臉的前緣接近直立（不是往後斜的長吻） */
  const headD = BIRD ? '' : `M${r(-0.9 * h)},${r(0.35 * h)}C${r(-1.02 * h)},${r(-0.6 * h)} ${r(-0.35 * h)},${r(-1.02 * h)} ${r(0.3 * h)},${r(-0.92 * h)}`
    + `C${r(0.72 * h)},${r(-0.85 * h)} ${r(0.84 * h)},${r((pTop - pStop - 0.32) * h)} ${r(0.88 * h)},${r((pTop - pStop) * h)}`
    + `C${r(0.9 * h + pm * h * 0.4)},${r((pTop - pStop * 0.2) * h)} ${r(n1x - 3)},${r(n1y - 1)} ${r(n1x)},${r(n1y)}`
    + `C${r(n1x + bul)},${r(n1y + (n2y - n1y) * 0.15)} ${r(n1x + bul * 0.8)},${r(n2y - (n2y - n1y) * 0.25)} ${r(n1x - 1)},${r(n2y)}`
    + `C${r(n1x - 1 - (bul * 0.8 + 1) * 0.9)},${r(n2y + (n2y - n1y) * 0.22)} ${r(chx + (H === 'cat' ? 1.5 : 5))},${r(chy)} ${r(chx)},${r(chy)}`
    + `C${r(chx - 6)},${r(chy + 4)} ${r(0.1 * h)},${r((0.9 + pCheek) * h)} ${r(-0.35 * h)},${r((0.8 + pCheek * 0.6) * h)}`
    + `C${r(-0.7 * h)},${r(0.7 * h)} ${r(-0.9 * h)},${r(0.55 * h)} ${r(-0.9 * h)},${r(0.35 * h)}Z`;
  /* 熊的吻部顏色與坐姿一致（台灣黑熊、棕熊淺棕，馬來熊、眼鏡熊米黃，貓熊、小熊貓白） */
  const bearMuz = pt === 'vmark' || pt === 'solid' ? C.art.pet26 : pt === 'belly' || pt === 'scales' ? C.art.pet3 : pt === 'spots' || pt === 'stripes' ? C.art.white : pt === 'feather' ? C.art.pet6 : light;
  /* 嘴線畫在臉的輪廓內（剪裁），不會凸出下巴 */
  /* 嘴：從鼻子下方往下（人中），再沿下唇往後到嘴角；狗、熊、鹿的嘴角較後面 */
  const mBack = H === 'dog' || H === 'twbear' || H === 'deer' ? pm * h * 0.85 + 4 : 5.5, mY = Math.min(n2y + 1, n1y + (n2y - n1y) * 0.85 + 1);
  const mouth = BIRD ? '' : `<path d="M${r(n1x - 1.5)},${r(n1y + (H === 'macaque' || H === 'pangolin' ? 3.5 : nh))}L${r(n1x - 2)},${r(mY)}Q${r(n1x - 2 - mBack * 0.5)},${r(mY + 2.5)} ${r(n1x - 2 - mBack)},${r(mY - 0.5)}" fill="none" stroke="${OL}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` + (is('deer', 'stripes') ? `<path d="M${r(n1x - 3)},${r(mY - 0.3)}l1.2,3.6l1.2,-3.4Z" fill="${C.art.white}" stroke="${OL}" stroke-width="0.8" stroke-linejoin="round"/>` : '');
  /* 黃金獵犬（與正面一致）：微張嘴、舌頭從嘴前段垂出下巴（嘴縫畫在臉內，舌頭畫在剪裁外才不會被下巴切掉） */
  const goldGap = GOLD ? `<path d="M${r(n1x - 2)},${r(mY - 0.6)}Q${r(n1x - 2 - mBack * 0.5)},${r(mY + 3.2)} ${r(n1x - 2 - mBack)},${r(mY - 0.5)}Q${r(n1x - 2 - mBack * 0.5)},${r(mY + 1.4)} ${r(n1x - 2)},${r(mY - 0.6)}Z" fill="${C.art.pet14}" stroke="${OL}" stroke-width="1.1" stroke-linejoin="round"/>` : '';
  const goldTongue = GOLD ? `<path d="M${r(n1x - 3.2)},${r(mY + 0.6)}Q${r(n1x - 2.2)},${r(mY + 7.5)} ${r(n1x - 5.6)},${r(mY + 8.6)}Q${r(n1x - 9.2)},${r(mY + 8.4)} ${r(n1x - 8.6)},${r(mY + 1.6)}Z" fill="${C.art.pet15}" stroke="${OL}" stroke-width="1.2" stroke-linejoin="round"/><path d="M${r(n1x - 5.8)},${r(mY + 2.4)}V${r(mY + 6.2)}" stroke="${dk(C.art.pet15, 0.25)}" stroke-width="0.9" stroke-linecap="round"/>` : '';
  /* 哈氣：張開的嘴與尖牙（炸毛時顯示 `${id}smh`） */
  const hiss = BIRD ? '' : `<g id="${id}smh" style="display:none"><path d="M${r(n1x - 2)},${r(n1y + nh + 0.5)}Q${r(n1x - 1)},${r(n2y + 4)} ${r(n1x - 4)},${r(chy + 1)}Q${r(n1x - 7 - pm * h * 0.3)},${r((n1y + chy) / 2 + 2)} ${r(n1x - 7 - pm * h * 0.4)},${r(n1y + nh + 1)}Z" fill="${dk(C.art.pet15, 0.45)}" stroke="${OL}" stroke-width="1.3" stroke-linejoin="round"/><path d="M${r(n1x - 3)},${r(n1y + nh + 0.8)}l-1,3.6l-1.4,-3.4Z" fill="${C.art.white}"/></g>`;
  /* 猴臉顏色（坐姿同款）：日本獼猴紅、金絲猴藍、紅毛猩猩／長臂猿深色、狐猴與松鼠猴白 */
  const mFace = P === 'spots' ? C.art.pet15 : P === 'vmark' ? C.art.pet12 : P === 'scales' ? dk(C.art.pet26, 0.35) : P === 'solid' ? C.art.hand1 : P === 'stripes' || P === 'feather' ? C.art.white : P === 'none' ? dk(c1, 0.62) : C.art.pet25;
  const muzzleC = TIGER || RWHITE || HWHITE || SHIBA || CALI ? C.art.white : TWD ? dk(c1, 0.12) : H === 'cat' && pt === 'belly' ? C.art.white : H === 'deer' ? C.art.white : H === 'twbear' ? bearMuz : light;
  const muzzle = BIRD || H === 'pangolin' ? ''
    : H === 'macaque' ? (P === 'scales' ? `<ellipse cx="${r(0.12 * h)}" cy="${r(0.22 * h)}" rx="${r(0.5 * h)}" ry="${r(0.62 * h)}" fill="${dk(c1, 0.1)}" stroke="${OL}" stroke-width="1.2" opacity=".85"/>` : '') + `<path d="M${r(0.05 * h)},${r(-0.45 * h)}C${r(0.6 * h)},${r(-0.55 * h)} ${r(1.2 * h)},${r(-0.3 * h)} ${r(1.2 * h)},${r(0.2 * h)}C${r(1.2 * h)},${r(0.8 * h)} ${r(0.4 * h)},${r(0.9 * h)} ${r(0.1 * h)},${r(0.55 * h)}C${r(-0.1 * h)},${r(0.25 * h)} ${r(-0.12 * h)},${r(-0.2 * h)} ${r(0.05 * h)},${r(-0.45 * h)}Z" fill="${mFace}"${P === 'none' ? ` stroke="${C.art.white}" stroke-width="3"` : ''}/><path d="M${r(0.15 * h)},${r(-0.42 * h)}Q${r(0.55 * h)},${r(-0.6 * h)} ${r(0.92 * h)},${r(-0.28 * h)}" fill="none" stroke="${dk(c1, 0.25)}" stroke-width="3.5" stroke-linecap="round"/>`
    /* 玳瑁（與正面一致）：吻部只是鼻下一小塊淺色鬍鬚墊 */
    : is('cat', 'scales') ? `<ellipse cx="${r(n1x - 3.5)}" cy="${r(n2y + 1.5)}" rx="${r(4.6)}" ry="${r(3.4)}" fill="${muzzleC}"/>`
    : `<ellipse cx="${r(n1x - pm * h * 0.45 - 4)}" cy="${r((pTop + pBot) * 0.5 * h + 2)}" rx="${r(pm * h * 0.62 + 7)}" ry="${r((pBot - pTop) * h * 0.5 + 2)}" fill="${muzzleC}"/>`;
  const whisk = H === 'cat' || H === 'leopardcat' ? [-2, 2].map((d) => `<path d="M${r(n1x - 6)},${r(n2y - 2 + d)}l12,${d * 1.5 - 1}" stroke="${OL}" stroke-width="1" opacity=".55"/>`).join('') : '';
  /* 寵物鳥側面的嘴（與正面一致）：文鳥粗圓錐紅嘴、金絲雀小尖嘴、鸚鵡類往下勾的鉤嘴，顏色依品種 */
  const bBeakC = JAVA ? C.art.pet9 : CANA ? C.art.pet16 : COCK ? dk(C.art.white, 0.55) : TIEL ? dk(C.art.white, 0.4) : QUAK ? C.art.pet6 : C.art.pet3, bk0 = hr * 0.78;
  const snout = H === 'bird'
    ? JAVA ? `<path d="M${r(bk0)},-6.5Q${r(hr + 4)},-4 ${r(hr + 7)},-0.5Q${r(hr + 3)},3.5 ${r(bk0)},5Z" fill="${bBeakC}" ${stk}/><path d="M${r(bk0 + 1)},-0.5H${r(hr + 5)}" stroke="${dk(bBeakC, 0.35)}" stroke-width="1"/>`
      : CANA ? `<path d="M${r(bk0 + 1)},-3.2L${r(hr + 4.5)},-0.3L${r(bk0 + 1)},2.6Z" fill="${bBeakC}" ${stk}/>`
      : `<path d="M${r(bk0)},-4.5Q${r(hr + 3.5)},-5.5 ${r(hr + 4)},0Q${r(hr + 3.8)},3 ${r(hr + 2)},2.8Q${r(hr + 2.2)},0.8 ${r(hr + 0.5)},1L${r(bk0)},1.6Z" fill="${bBeakC}" ${stk}/><path d="M${r(bk0 + 0.5)},1.6Q${r(hr + 0.5)},1.8 ${r(hr + 1)},3Q${r(hr - 1)},4.2 ${r(bk0 + 0.5)},3.6Z" fill="${dk(bBeakC, 0.15)}" ${stk}/>`
    : BIRD
    ? `<path d="M${r(hr * 0.8)},-4L${r(hr + cfg.sn + (H === 'raptor' ? 0 : 2))},${H === 'raptor' ? 2 : -1}L${r(hr * 0.8)},3Z" fill="${H === 'raptor' ? (BALD ? C.art.pet10 : OWL ? (SNOWY || SCOPS ? dk(C.art.white, 0.35) : C.art.pet6) : dk(C.art.white, 0.6)) : H === 'magpie' ? mBeak : C.art.pet16}" ${stk}/>${H === 'magpie' ? `<path d="M${r(hr * 0.85)},-0.4L${r(hr + cfg.sn - 1)},-0.8" stroke="${dk(mBeak, 0.4)}" stroke-width="1"/><circle cx="${r(hr * 0.95)}" cy="-2.2" r=".8" fill="${dk(mBeak, 0.5)}"/>` : ''}${H === 'raptor' ? `<path d="M${r(hr + cfg.sn - 2)},0q3,2 0,6" fill="none" stroke="${OL}" stroke-width="2"/>` : ''}`
    : H === 'macaque' || H === 'pangolin' ? `<ellipse cx="${r(n1x - 1.5)}" cy="${r(n1y + 2.2)}" rx="${H === 'pangolin' ? 2.2 : 1.6}" ry="${H === 'macaque' ? 1.2 : 2.5}" fill="${H === 'macaque' ? dk(C.art.pet25, 0.45) : C.art.ink}"/>`
    : `<path d="M${r(n1x - nw)},${r(n1y - 0.6)}Q${r(n1x + bul * 0.6)},${r(n1y - 1.5)} ${r(n1x + bul * 0.85)},${r(n1y + nh * 0.55)}Q${r(n1x + bul * 0.5)},${r(n1y + nh)} ${r(n1x - 1)},${r(n1y + nh)}Q${r(n1x - nw - 1)},${r(n1y + nh * 0.6)} ${r(n1x - nw)},${r(n1y - 0.6)}Z" fill="${TIG ? dk(C.art.pet15, 0.35) : H === 'rabbit' || H === 'hamster' ? c4 : H === 'cat' ? (CPT || (is('cat', 'solid') && p.color === 7) ? dk(catD, 0.25) : C.art.pet15) : C.art.ink}"/><ellipse cx="${r(n1x + bul * 0.35)}" cy="${r(n1y + nh * 0.55)}" rx="1.1" ry="0.8" fill="${dk(C.art.ink, 0.6)}" opacity="${H === 'rabbit' || H === 'hamster' ? 0.4 : 0}"/><ellipse cx="${r(n1x - nw * 0.4)}" cy="${r(n1y + 0.6)}" rx="${r(nw * 0.3)}" ry="0.9" fill="${C.art.white}" opacity=".45"/>${whisk}`;
  const ex = BIRD ? hr * 0.42 : h * (pm > 0.6 ? 0.3 : H === 'macaque' ? 0.55 : 0.4), ey = BIRD ? -hr * 0.12 : h * (pTop - (H === 'macaque' ? 0.3 : 0.22));
  const eyePatch = H === 'twbear' && pt === 'spots' ? `<ellipse cx="${r(ex)}" cy="${r(ey + 1)}" rx="6.5" ry="5.5" fill="${dk(C.art.white, 0.82)}"/>` : '';
  /* 不另外加眉毛（擁有者決定）：表情靠眼睛與姿勢；鷹類有天生的眉骨 */
  const eagleSide = H === 'raptor' && !['spots', 'scales', 'feather', 'none'].includes(pt);
  /* 貴賓：從額頭、頭頂到後腦一圈蓬鬆捲毛（與正面的捲毛頭一致） */
  const brow = (POODLE ? [200, 225, 250, 275, 300].map((a, k) => { const t = (a * Math.PI) / 180, x = Math.cos(t) * h * 0.82 - h * 0.1, y = Math.sin(t) * h * 0.85 - h * 0.08, rr = h * (k === 4 ? 0.26 : 0.32); return `<circle cx="${r(x)}" cy="${r(y)}" r="${r(rr)}" fill="${dk(base, 0.03)}" ${stk}/><path d="M${r(x - 2)},${r(y)}a2.2,2.2 0 1,1 2.6,1.8" fill="none" stroke="${c2}" stroke-width="1.1" stroke-linecap="round" opacity=".6"/>`; }).join('') : '') + (eagleSide ? `<path d="M${r(ex - 5)},${r(ey - 4.5)}Q${r(ex)},${r(ey - 7.5)} ${r(ex + 6)},${r(ey - 3)}L${r(ex + 5)},${r(ey - 5.5)}Q${r(ex)},${r(ey - 10)} ${r(ex - 5)},${r(ey - 4.5)}Z" fill="${dk(c1, 0.45)}"/>` : '');
  const tuftKinds = ['cat', 'dog', 'leopardcat', 'twbear', 'hamster', 'rabbit'];
  const tuft = tuftKinds.includes(H) && !TIG ? `<path d="M${r(-0.55 * h)},${r(0.58 * h)}l2.5,3l1.5,-2.6l2.5,3l1.5,-2.4" fill="none" stroke="${OL}" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" opacity=".45"/>` : '';
  const headFill = BALD || BPANDA ? C.art.white : H === 'pangolin' ? pgFace : HUSKY ? dk(c1, 0.5) : base;
  /* 眼睛表情（沒有眉毛時靠眼睛表現）：`${id}se_open`／happy／closed／wow／sad，舞台切換顯示 */
  const erx = H === 'twbear' ? 2.9 : 3.4, ery = H === 'twbear' ? 3.4 : 4.2, INKC = C.art.ink;
  /* 睜眼：有品種虹膜色的畫色環＋瞳孔；都有大小兩個亮點 */
  const eyeOpen = (iris ? `<ellipse cx="${r(ex)}" cy="${r(ey)}" rx="${erx}" ry="${ery}" fill="${iris}" stroke="${INKC}" stroke-width="1.1"/><ellipse cx="${r(ex + 0.4)}" cy="${r(ey)}" rx="${r(erx * 0.55)}" ry="${r(ery * 0.62)}" fill="${INKC}"/>` : `<ellipse cx="${r(ex)}" cy="${r(ey)}" rx="${erx}" ry="${ery}" fill="${INKC}"/>`)
    + `<circle cx="${r(ex + 1.2)}" cy="${r(ey - 1.6)}" r="1.3" fill="${C.art.white}"/><circle cx="${r(ex - 1.1)}" cy="${r(ey + 1.9)}" r="0.6" fill="${C.art.white}" opacity=".75"/>`;
  const eyeModes: Record<string, string> = {
    open: eyeOpen,
    happy: `<path d="M${r(ex - 3.6)},${r(ey + 1.2)}Q${r(ex)},${r(ey - 4.2)} ${r(ex + 3.6)},${r(ey + 1.2)}" fill="none" stroke="${INKC}" stroke-width="2.1" stroke-linecap="round"/>`,
    closed: `<path d="M${r(ex - 3.6)},${r(ey)}Q${r(ex)},${r(ey + 2.6)} ${r(ex + 3.6)},${r(ey)}" fill="none" stroke="${INKC}" stroke-width="2" stroke-linecap="round"/>`,
    wow: `<ellipse cx="${r(ex)}" cy="${r(ey)}" rx="${r(erx * 1.25)}" ry="${r(ery * 1.25)}" fill="${C.art.white}" stroke="${INKC}" stroke-width="1.4"/><circle cx="${r(ex + 0.6)}" cy="${r(ey)}" r="${r(erx * 0.75)}" fill="${INKC}"/><circle cx="${r(ex + 1.4)}" cy="${r(ey - 1.2)}" r="0.9" fill="${C.art.white}"/>`,
    /* 炸毛：瞳孔放大、眼皮往鼻子方向壓（兇） */
    fierce: `<ellipse cx="${r(ex)}" cy="${r(ey)}" rx="${r(erx * 1.2)}" ry="${r(ery * 1.15)}" fill="${C.art.pet16}" stroke="${INKC}" stroke-width="1.2"/><ellipse cx="${r(ex + 0.3)}" cy="${r(ey + 0.2)}" rx="${r(erx * 0.95)}" ry="${r(ery * 1.02)}" fill="${INKC}"/><path d="M${r(ex - erx * 1.3 - 1)},${r(ey - ery * 1.3 - 2)}H${r(ex + erx * 1.3 + 1)}V${r(ey - 0.6)}L${r(ex - erx * 1.3 - 1)},${r(ey - ery * 1.15)}Z" fill="${headFill}"/><path d="M${r(ex - erx * 1.25)},${r(ey - ery * 1.1)}L${r(ex + erx * 1.25)},${r(ey - 0.9)}" stroke="${INKC}" stroke-width="1.8" stroke-linecap="round"/><circle cx="${r(ex + 1.4)}" cy="${r(ey + 0.8)}" r="1" fill="${C.art.white}"/>`,
    /* 病倒：轉圈圈 */
    dizzy: `<circle cx="${r(ex)}" cy="${r(ey)}" r="${r(ery * 1.2)}" fill="${C.art.white}" stroke="${INKC}" stroke-width="1"/><path d="M${r(ex)},${r(ey)}m0,-0.8a0.8,0.8 0 1,1 -0.8,0.8a2,2 0 1,1 2,2a3.2,3.2 0 1,1 -3.2,-3.2" fill="none" stroke="${INKC}" stroke-width="1.3" stroke-linecap="round"/>`,
    sad: `<ellipse cx="${r(ex)}" cy="${r(ey + 0.8)}" rx="${erx}" ry="${r(ery * 0.8)}" fill="${INKC}"/><path d="M${r(ex - erx - 1)},${r(ey - ery - 1.5)}H${r(ex + erx + 1)}V${r(ey - 2.2)}L${r(ex - erx - 1)},${r(ey + 0.4)}Z" fill="${headFill}"/><path d="M${r(ex - erx - 0.5)},${r(ey + 0.4)}L${r(ex + erx + 0.5)},${r(ey - 2.2)}" stroke="${INKC}" stroke-width="1.5" stroke-linecap="round"/><circle cx="${r(ex + 1)}" cy="${r(ey + 1.6)}" r="0.9" fill="${C.art.white}"/>`,
  };
  const eye = `<g id="${id}se">${eyePatch}${Object.entries(eyeModes).map(([m, v]) => `<g id="${id}se_${m}"${m === 'open' ? '' : ' style="display:none"'}>${v}</g>`).join('')}</g>`;
  /* 臉部品種花紋（畫在頭輪廓的剪裁內）：重點色面罩、哈士奇白面、柴犬白頰、土狗黑嘴、獵豹淚痕、老虎額紋、大麥町斑點、喜馬拉雅兔深色鼻 */
  const faceFx = BIRD ? '' : [
    /* 穿山甲頭頂到後腦的鱗片帽（臉露出臉色，與正面一致） */
    H === 'pangolin' ? `<path d="M${r(-1.2 * h)},${r(1.2 * h)}V${r(-1.2 * h)}H${r(ex + 0.2 * h)}Q${r(ex + 0.1 * h)},${r(ey - 0.32 * h)} ${r(ex - 0.42 * h)},${r(ey + 0.05 * h)}Q${r(-0.25 * h)},${r(0.55 * h)} ${r(-1.2 * h)},${r(0.62 * h)}Z" fill="${pgC}" stroke="${OL}" stroke-width="1.4"/>` + [[-0.55, -0.45], [-0.2, -0.62], [-0.75, 0.05], [-0.4, -0.05]].map(([u, v]) => `<path d="M${r(u * h)},${r(v * h - 4)}q-5,4 0,8" fill="none" stroke="${OL}" stroke-width="1.3"/>`).join('') : '',
    /* 貓頭部花紋（與正面一致）：賓士白色鼻梁紋、三花頭頂兩色塊、米克斯頭上深色塊、玳瑁額頭亮紋 */
    /* 賓士貓（與正面一致）：倒 V 白斑——額頭前緣細細一道沿鼻樑往下，在眼睛前方變寬，蓋住吻部、下半臉到下巴喉嚨（眼睛留在深色區） */
    TUX ? `<path d="M${r(h * 0.84)},${r(-h * 0.66)}Q${r(ex + erx + 1)},${r(ey - ery - 2)} ${r(ex + erx + 2.5)},${r(ey + 1)}Q${r(ex + erx * 0.2)},${r(ey + ery + 5)} ${r(ex - erx - 6)},${r(ey + ery + 6)}Q${r(-h * 0.25)},${r(h * 0.55)} ${r(-h * 0.45)},${r(h * 1.2)}H${r(n1x + 10)}V${r(-h * 0.66)}Z" fill="${C.art.white}"/>` : '',
    /* 三花側臉（與正面一致）：白臉，橘色塊從耳根蓋過額頭、包住眼睛上方往後到頰側；後腦一小塊深色（接遠側深色耳）；吻部白 */
    CALI ? `<path d="M${r(-h * 1.1)},${r(-h * 0.2)}L${r(-h * 0.7)},${r(-h * 1.1)}H${r(h * 0.2)}Q${r(ex + 2)},${r(ey - ery - 6)} ${r(ex + erx * 0.4)},${r(ey - ery - 0.5)}Q${r(ex - erx - 4)},${r(ey - ery * 0.2)} ${r(ex - erx - 3)},${r(ey + ery * 0.6)}Q${r(-h * 0.15)},${r(h * 0.12)} ${r(-h * 0.5)},${r(h * 0.08)}Q${r(-h * 0.9)},${r(h * 0.02)} ${r(-h * 1.1)},${r(-h * 0.2)}Z" fill="${c1}"/><ellipse cx="${r(-h * 0.75)}" cy="${r(-h * 0.7)}" rx="${r(h * 0.35)}" ry="${r(h * 0.3)}" fill="${catD}" transform="rotate(-25,${r(-h * 0.75)},${r(-h * 0.7)})"/>` : '',
    CMIX ? `<ellipse cx="${r(-h * 0.3)}" cy="${r(-h * 0.75)}" rx="${r(h * 0.5)}" ry="${r(h * 0.38)}" fill="${catD}"/>` : '',
    /* 玳瑁側臉（與正面一致）：深底上不規則的橘色斑駁（兩種橘、大小不一、幾顆疊成一團） */
    is('cat', 'scales') ? [[-0.62, -0.55, 0.2, 0], [-0.3, -0.75, 0.14, 1], [-0.75, -0.05, 0.16, 1], [-0.45, 0.3, 0.2, 0], [-0.1, 0.55, 0.13, 1], [0.05, -0.62, 0.11, 0], [-0.85, 0.45, 0.12, 0], [0.3, 0.55, 0.1, 1]].map(([u, v, rr, k], j) => { const x = u * h, y = v * h; if (Math.hypot(x - ex, y - ey) < erx + rr * h + 2) return ''; const col = k ? dk(c1, 0.2) : c1, R0 = rr * h;
        return `<g opacity="${k ? 0.85 : 1}"><ellipse cx="${r(x)}" cy="${r(y)}" rx="${r(R0)}" ry="${r(R0 * 0.78)}" fill="${col}" transform="rotate(${j * 37},${r(x)},${r(y)})"/><ellipse cx="${r(x + R0 * 0.7)}" cy="${r(y - R0 * 0.35)}" rx="${r(R0 * 0.55)}" ry="${r(R0 * 0.45)}" fill="${col}"/><ellipse cx="${r(x - R0 * 0.4)}" cy="${r(y + R0 * 0.6)}" rx="${r(R0 * 0.4)}" ry="${r(R0 * 0.32)}" fill="${col}"/></g>`; }).join('')
      : '',
    /* 布偶貓（與正面一致）：深色面罩在眼周往額頭暈開，吻部到下巴白色（倒 V 白斑的側面） */
    RAG ? `<ellipse cx="${r(ex - h * 0.15)}" cy="${r(ey - h * 0.25)}" rx="${r(h * 0.95)}" ry="${r(h * 0.7)}" fill="${catD}" opacity=".3"/><ellipse cx="${r(ex - h * 0.05)}" cy="${r(ey - h * 0.12)}" rx="${r(h * 0.7)}" ry="${r(h * 0.55)}" fill="${catD}" opacity=".35"/><ellipse cx="${r(ex + h * 0.05)}" cy="${r(ey)}" rx="${r(h * 0.48)}" ry="${r(h * 0.4)}" fill="${catD}" opacity=".45"/><path d="M${r(-h * 0.3)},${r(h * 1.1)}L${r(-h * 0.1)},${r(h * 0.6)}Q${r(h * 0.2)},${r(h * 0.32)} ${r(h * 0.62)},${r(h * 0.3)}Q${r(h * 0.72)},${r(h * 0.05)} ${r(n1x - 5)},${r(n1y - 2)}L${r(n1x + 6)},${r(h * 1.1)}Z" fill="${C.art.white}"/>`
      /* 暹羅（與正面一致）：深色面罩是一顆橢圓，整個包住眼睛、鼻樑到吻部，外圈一層淡灰暈開；鼻下一小塊淺色鬍鬚墊 */
      : CPT ? (() => { const mx = ex + (n1x - ex) * 0.5, my = ey + ery * 1.1, rx = (n1x - ex) / 2 + erx + 4, ry = ery * 2 + 4, rot = r(Math.atan2(chy - ey, n1x - ex) * 180 / Math.PI * 0.35);
        return `<ellipse cx="${r(mx)}" cy="${r(my)}" rx="${r(rx + 4.5)}" ry="${r(ry + 4)}" fill="${catD}" opacity=".28" transform="rotate(${rot},${r(mx)},${r(my)})"/><ellipse cx="${r(mx)}" cy="${r(my)}" rx="${r(rx)}" ry="${r(ry)}" fill="${catD}" opacity=".9" transform="rotate(${rot},${r(mx)},${r(my)})"/><ellipse cx="${r(n1x - 3.5)}" cy="${r(n2y + 1.5)}" rx="4.4" ry="3.2" fill="${c3}" opacity=".85"/>`; })() : '',
    HIMA ? `<ellipse cx="${r(n1x - 3)}" cy="${r(n1y + 3)}" rx="${r(h * 0.32)}" ry="${r(h * 0.28)}" fill="${catD}"/>` : '',
    /* 哈士奇白臉：眼睛在白色面罩裡、深色只留頭頂到後腦（與正面一致） */
    HUSKY ? `<ellipse cx="${r(ex + h * 0.08)}" cy="${r(ey + h * 0.3)}" rx="${r(h * 0.62)}" ry="${r(h * 0.52)}" fill="${C.art.white}"/><ellipse cx="${r(h * 0.1)}" cy="${r(h * 0.62)}" rx="${r(h * 0.85)}" ry="${r(h * 0.42)}" fill="${C.art.white}"/><ellipse cx="${r(n1x - h * 0.3)}" cy="${r((n1y + chy) / 2 + 1)}" rx="${r(h * 0.45)}" ry="${r((chy - n1y) * 0.6)}" fill="${C.art.white}"/><ellipse cx="${r(ex + 1)}" cy="${r(ey - 6.5)}" rx="3.2" ry="2" fill="${C.art.white}"/>` : '',
    BSPEC ? `<path d="M${r(ex + erx + 3)},${r(ey - 2)}Q${r(ex)},${r(ey - ery - 6)} ${r(ex - erx - 3)},${r(ey + 1)}Q${r(ex - 1)},${r(ey + ery + 6)} ${r(n1x - 6)},${r(n2y + 1)}" fill="none" stroke="${C.art.pet3}" stroke-width="3.2" stroke-linecap="round"/>` : '',
    RPAN ? `<ellipse cx="${r(ex + 0.5)}" cy="${r(ey - ery - 4)}" rx="3.6" ry="2.2" fill="${C.art.white}"/><path d="M${r(ex)},${r(ey + ery + 1)}Q${r(ex + 1)},${r(ey + ery + 7)} ${r(ex - 2)},${r(n2y + 4)}" fill="none" stroke="${dk(c1, 0.3)}" stroke-width="3.2" stroke-linecap="round"/>` : '',
    /* 環尾狐猴：眼睛周圍深色眼斑（與正面一致） */
    is('macaque', 'stripes') ? `<ellipse cx="${r(ex - 0.5)}" cy="${r(ey + 1)}" rx="${r(erx + 3.2)}" ry="${r(ery + 3.6)}" fill="${dk(c1, 0.45)}" transform="rotate(-20,${r(ex - 0.5)},${r(ey + 1)})"/>` : '',
    /* 兔臉（與正面一致）：荷蘭兔白色額帶、英國斑點兔深色眼圈與鼻斑、米克斯眼周色塊 */
    DUTCH ? `<path d="M${r(h * 0.08)},${r(-h * 1.1)}Q${r(h * 0.6)},${r(-h * 0.85)} ${r(n1x - 1)},${r(n1y - 4)}L${r(n1x + 6)},${r(n1y - 4)}L${r(n1x + 6)},${r(h * 1.1)}L${r(ex - erx - 7)},${r(h * 1.1)}Q${r(ex - erx - 6)},${r(ey + ery + 5)} ${r(ex + erx + 2.5)},${r(ey + ery + 2.5)}Q${r(ex + erx + 4)},${r(ey - ery - 3)} ${r(h * 0.2)},${r(-h * 1.05)}Z" fill="${C.art.white}"/>` : '',
    is('rabbit', 'spots') ? `<ellipse cx="${r(ex)}" cy="${r(ey)}" rx="${r(erx + 3)}" ry="${r(ery + 2.6)}" fill="${c1}"/><ellipse cx="${r(n1x - 4)}" cy="${r(n1y + 2)}" rx="3.6" ry="2.6" fill="${c1}"/>` : '',
    is('rabbit', 'none') ? `<ellipse cx="${r(ex - 1)}" cy="${r(ey - 1)}" rx="${r(erx + 5)}" ry="${r(ery + 4)}" fill="${c1}"/>` : '',
    /* 倉鼠頭部色調同身體：三線鼠淡色、公婆鼠較深、布丁鼠奶油色；三線鼠、公婆鼠頭頂背線延伸 */
    is('hamster', 'spots', 'stripes', 'vmark') ? `<rect x="${r(-h * 2)}" y="${r(-h * 2)}" width="${r(h * 4)}" height="${r(h * 4)}" fill="${P === 'spots' ? C.art.white : P === 'stripes' ? dk(c1, 0.22) : c3}" opacity=".55"/>` + (P === 'vmark' ? '' : `<path d="M${r(-h * 0.9)},${r(-h * 0.35)}Q${r(-h * 0.5)},${r(-h * 1.0)} ${r(h * 0.2)},${r(-h * 0.98)}" fill="none" stroke="${dk(c1, 0.55)}" stroke-width="${P === 'stripes' ? 3.4 : 1.6}" stroke-linecap="round" opacity=".85"/>`) : '',
    /* 倉鼠臉（與正面一致）：白色頰囊（黃金、三線、公婆、布丁）、熊貓鼠黑眼斑、米克斯眼周色塊 */
    is('hamster', 'belly', 'spots', 'stripes', 'vmark') ? `<ellipse cx="${r(ex - 1)}" cy="${r(ey + ery + 6)}" rx="${r(h * 0.32)}" ry="${r(h * 0.24)}" fill="${C.art.white}" opacity=".8"/>` : '',
    is('hamster', 'scales') ? `<ellipse cx="${r(ex)}" cy="${r(ey + 0.5)}" rx="${r(erx + 2.4)}" ry="${r(ery + 2)}" fill="${dk(c1, 0.55)}" transform="rotate(-15,${r(ex)},${r(ey)})"/>` : '',
    is('hamster', 'none') ? `<ellipse cx="${r(ex - 1)}" cy="${r(ey - 1)}" rx="${r(erx + 5)}" ry="${r(ery + 4.5)}" fill="${c1}"/>` : '',
    /* 白尾鹿白眼圈；山羌外露的小獠牙（與正面一致） */
    is('deer', 'belly') ? `<ellipse cx="${r(ex)}" cy="${r(ey)}" rx="${r(erx + 2.4)}" ry="${r(ery + 2.4)}" fill="${C.art.white}"/>` : '',
    /* 柴犬（與正面一致）：裏白——吻部、臉頰下半到喉嚨一片白，眼上一顆白色麻呂眉 */
    SHIBA ? `<path d="M${r(-h * 0.55)},${r(h * 1.1)}L${r(-h * 0.42)},${r(h * 0.62)}Q${r(-h * 0.05)},${r(h * 0.22)} ${r(h * 0.5)},${r(h * 0.22)}Q${r(h * 0.62)},${r(h * 0.12)} ${r(n1x - 4)},${r(n1y + 1)}L${r(n1x + 6)},${r(h * 1.1)}Z" fill="${C.art.white}"/><ellipse cx="${r(ex + 0.5)}" cy="${r(ey - ery - 2.8)}" rx="2.7" ry="1.7" fill="${C.art.white}" stroke="${OL}" stroke-width=".8" stroke-opacity=".6" transform="rotate(-12,${r(ex + 0.5)},${r(ey - ery - 2.8)})"/>` : '',
    TWD ? `<ellipse cx="${r(n1x - 2)}" cy="${r((n1y + n2y) / 2 + 1)}" rx="${r(h * 0.28)}" ry="${r((n2y - n1y) * 0.8 + 2.5)}" fill="${dk(c1, 0.6)}"/>` : '',
    CHEE ? `<path d="M${r(ex + 1.5)},${r(ey + 3.5)}Q${r(ex + 4)},${r(ey + 9)} ${r(n1x - 5)},${r(mY + 1)}" fill="none" stroke="${C.art.ink}" stroke-width="1.8" stroke-linecap="round"/>` : '',
    /* 老虎的白色臉頰鬃毛與眼上白斑（畫在紋路下面） */
    TIGER ? `<path d="M${r(-h * 0.7)},${r(h * 0.35)}Q${r(-h * 0.2)},${r(h * 0.05)} ${r(h * 0.55)},${r(h * 0.3)}L${r(h * 0.6)},${r(h)}H${r(-h * 0.8)}Z" fill="${C.art.white}"/><ellipse cx="${r(ex + 0.5)}" cy="${r(ey - 6.5)}" rx="3.4" ry="2" fill="${C.art.white}"/>` : '',
    /* 老虎臉上：紋路沿著以臉中心為圓心的同心圓弧排列（看起來像圓環），斷成幾段、內外圈錯開；避開吻部與白色臉頰 */
    TIGER || TABBY ? (() => { const fcx = h * 0.18, fcy = -h * 0.08; return `<path d="${[[0.48, [[140, 215], [228, 275]]], [0.7, [[128, 190], [202, 252], [264, 305]]], [0.92, [[140, 205], [216, 262], [272, 310]]]].map(([R, segs]) => (segs as number[][]).map(([a0, a1]) => ringArc(fcx, fcy, h * (R as number), a0 + (R3() - 0.5) * 6, a1 + (R3() - 0.5) * 6, (R as number) > 0.85 ? 1.3 : 1.05, 0.95)).join('')).join('')}" fill="${strC}" opacity=".88"/>`; })()
    /* 虎斑貓：額頭細紋、頰側兩道放射紋（角度、長短、彎度各不同，避免平行排成「王」字） */
    : TABBY ? [0, 1, 2].map((k) => stripe(-h * 0.38 + k * h * 0.17, -h * 1.0, h * (0.26 + R3() * 0.08), 1.2, (k - 1) * 12)).join('')
      + [[0.02, 0.06], [0.24, 0.24]].map(([v, v2]) => `<path d="M${r(-h * 0.62)},${r(h * v)}Q${r(-h * 0.35)},${r(h * v - 2)} ${r(-h * 0.1)},${r(h * v2)}" fill="none" stroke="${strC}" stroke-width="2.4" stroke-linecap="round" opacity=".8"/>`).join('') : '',
    /* 台灣犬頭上的虎斑：頭頂、側臉到下顎、額前，吻部上緣幾道短紋 */
    TWD ? brindle(-h * 0.85, -h * 0.95, h * 1.25, h * 1.25, 14, 1.1, 0.6) + brindle(-h * 0.75, h * 0.05, h * 1.4, h * 0.8, 11, 1, 0.55) + brindle(h * 0.35, -h * 0.75, h * 0.5, h * 0.6, 4, 1, 0.55) + brindle(h * 0.55, h * 0.02, h * 0.45, h * 0.22, 4, 1.1, 0.5) : '',
    MUNT ? `<path d="M${r(h * 0.15)},${r(-h * 0.9)}Q${r(h * 0.5)},${r(-h * 0.45)} ${r(h * 0.95)},${r(-h * 0.05)}" fill="none" stroke="${C.art.ink}" stroke-width="2" stroke-linecap="round" opacity=".7"/>` : '',
    DAL ? `<circle cx="${r(-h * 0.3)}" cy="${r(-h * 0.35)}" r="2.6" fill="${dalC}"/><circle cx="${r(h * 0.05)}" cy="${r(h * 0.3)}" r="1.8" fill="${dalC}"/>` : '',
  ].join('');
  /* 鵲鳥頭部：台灣藍鵲／紅嘴藍鵲／喜鵲黑頭（藍鵲後頸白）、灰喜鵲黑頂、星鴉白點、松鴉黑鬍紋 */
  /* 藍鵲頭部（頭的剪裁內，與正面一致）：黑頭罩、紅嘴藍鵲白頭頂、灰喜鵲黑帽白喉、星鴉褐帽白點、松鴉頭頂縱紋＋白喉、綠鵲黑眼罩、樹鵲黑臉淺頭頂 */
  const mgHead = H !== 'magpie' ? '' : [
    MGHOOD ? `<path d="M${r(-hr * 1.1)},${r(-hr * 1.1)}H${r(hr * 1.1)}V${r(hr * 0.55)}Q${r(0)},${r(hr * 0.3)} ${r(-hr * 1.1)},${r(hr * 0.75)}Z" fill="${C.art.ink}"/>` : '',
    mRB ? `<ellipse cx="${r(-hr * 0.3)}" cy="${r(-hr * 0.82)}" rx="${r(hr * 0.62)}" ry="${r(hr * 0.32)}" fill="${C.art.white}" opacity=".95"/>` : '',
    MGCAP ? `<path d="M${r(-hr * 1.1)},${r(-hr * 1.1)}H${r(hr * 1.1)}V${r(-hr * 0.15)}Q${r(0)},${r(-hr * 0.05)} ${r(-hr * 1.1)},${r(hr * 0.1)}Z" fill="${C.art.ink}"/>` : '',
    MGCAP || JAY ? `<ellipse cx="${r(hr * 0.4)}" cy="${r(hr * 0.82)}" rx="${r(hr * 0.5)}" ry="${r(hr * 0.3)}" fill="${C.art.white}"/>` : '',
    NUTC ? `<path d="M${r(-hr * 1.1)},${r(-hr * 1.1)}H${r(hr * 1.1)}V${r(-hr * 0.42)}Q${r(0)},${r(-hr * 0.32)} ${r(-hr * 1.1)},${r(-hr * 0.2)}Z" fill="${dk(c2, 0.45)}"/>` + [[-0.4, 0.05], [0, 0.4], [-0.55, 0.45], [0.25, 0.7], [-0.15, 0.75]].map(([u, v]) => `<circle cx="${r(hr * u)}" cy="${r(hr * v)}" r="1.6" fill="${C.art.white}"/>`).join('') : '',
    JAY ? `<ellipse cx="${r(-hr * 0.1)}" cy="${r(-hr * 0.85)}" rx="${r(hr * 0.75)}" ry="${r(hr * 0.35)}" fill="${C.art.white}" opacity=".85"/>` + [-0.45, -0.18, 0.09, 0.36].map((u, k) => `<path d="M${r(hr * u)},${r(-hr * (0.9 - (k % 2) * 0.06))}v${r(hr * 0.18)}" stroke="${dk(c1, 0.55)}" stroke-width="1.3" stroke-linecap="round"/>`).join('') + `<path d="M${r(hr * 0.62)},${r(hr * 0.28)}Q${r(hr * 0.52)},${r(hr * 0.38)} ${r(hr * 0.3)},${r(hr * 0.62)}Q${r(hr * 0.5)},${r(hr * 0.32)} ${r(hr * 0.62)},${r(hr * 0.28)}Z" fill="${C.art.ink}" stroke="${C.art.ink}" stroke-width="1.6" stroke-linejoin="round" opacity=".7"/>` : '',
    mGRN ? `<path d="M${r(-hr * 1.1)},${r(ey - hr * 0.2)}Q${r(0)},${r(ey - hr * 0.3)} ${r(hr * 1.1)},${r(ey - hr * 0.1)}V${r(ey + hr * 0.25)}Q${r(0)},${r(ey + hr * 0.15)} ${r(-hr * 1.1)},${r(ey + hr * 0.3)}Z" fill="${C.art.ink}" opacity=".9"/><ellipse cx="${r(hr * 0.4)}" cy="${r(hr * 0.85)}" rx="${r(hr * 0.5)}" ry="${r(hr * 0.3)}" fill="${c3}" opacity=".7"/>` : '',
    mTREE ? `<ellipse cx="${r(-hr * 0.2)}" cy="${r(-hr * 0.85)}" rx="${r(hr * 0.9)}" ry="${r(hr * 0.35)}" fill="${C.art.white}" opacity=".5"/><ellipse cx="${r(hr * 0.45)}" cy="${r(hr * 0.35)}" rx="${r(hr * 0.75)}" ry="${r(hr * 0.68)}" fill="${C.art.ink}" opacity=".88"/>` : '',
  ].join('');
  /* 鳥頭細節：玄鳳冠羽＋橘色腮紅、鳳頭鸚鵡大冠羽、文鳥白頰、虎皮鸚鵡頭部細紋、鴞的臉盤、領角鴞耳羽 */
  const crest = (n: number, L: number, col: string) => Array.from({ length: n }, (_, i) => `<g transform="translate(${r(hr * 0.1 - i * 2.5)},${r(-hr * 0.8)}) rotate(${-28 - i * 16})"><path d="M-2.4,0Q-3,${r(-L * 0.6)} 1.5,${r(-L)}Q2.6,${r(-L * 0.5)} 2.4,0Z" fill="${col}" ${stk}/></g>`).reverse().join('');
  /* 寵物鳥頭部配色（頭的剪裁內，與正面一致）：文鳥黑頭頂與喉、玄鳳黃臉、虎皮鸚鵡黃臉＋喉斑、愛情鳥紅臉＋額、和尚鸚鵡灰白臉、米克斯白斑 */
  /* 猛禽頭部（頭的剪裁內，與正面一致）：大冠鷲深色頭＋眼周黃色裸皮、領角鴞與褐林鴞臉盤、鳳頭蒼鷹灰頭＋白喉中線、倉鴞白色心形臉、遊隼深色頭罩＋鬍鬚紋＋白頰、雪鴞頭上黑點 */
  const disc2 = (col: string, rim: string) => `<ellipse cx="${r(hr * 0.42)}" cy="${r(hr * 0.02)}" rx="${r(hr * 0.62)}" ry="${r(hr * 0.82)}" fill="${col}" stroke="${rim}" stroke-width="2"/>`;
  const raptIn = H !== 'raptor' ? '' : CSE ? `<rect x="${r(-hr * 1.1)}" y="${r(-hr * 1.1)}" width="${r(hr * 2.2)}" height="${r(hr * 2.2)}" fill="${rpD}" opacity=".75"/><path d="M${r(ex - hr * 0.2)},${r(ey - hr * 0.18)}Q${r(hr * 1.0)},${r(ey - hr * 0.15)} ${r(hr * 0.9)},${r(ey + hr * 0.2)}Q${r(ex + hr * 0.1)},${r(ey + hr * 0.35)} ${r(ex - hr * 0.2)},${r(ey - hr * 0.18)}Z" fill="${C.art.pet10}"/>`
    : SCOPS ? disc2(c3, rpD) + `<path d="M${r(-hr * 0.05)},${r(hr * 0.72)}Q${r(hr * 0.45)},${r(hr * 0.98)} ${r(hr * 0.95)},${r(hr * 0.62)}" fill="none" stroke="${C.art.white}" stroke-width="3.2" stroke-linecap="round" opacity=".9"/>` : BROWN ? disc2(dk(c1, 0.1), rpD) + `<path d="M${r(ex - hr * 0.3)},${r(ey - hr * 0.3)}Q${r(ex + hr * 0.1)},${r(ey - hr * 0.42)} ${r(hr * 0.95)},${r(ey - hr * 0.2)}" fill="none" stroke="${C.art.white}" stroke-width="2.4" stroke-linecap="round"/>`
    : BARN ? `<path d="M${r(hr * 0.15)},${r(-hr * 0.75)}Q${r(hr * 0.5)},${r(-hr * 0.55)} ${r(hr * 0.75)},${r(-hr * 0.8)}Q${r(hr * 1.2)},${r(-hr * 0.2)} ${r(hr * 0.75)},${r(hr * 0.6)}Q${r(hr * 0.45)},${r(hr * 0.9)} ${r(hr * 0.1)},${r(hr * 0.6)}Q${r(-hr * 0.15)},${r(-hr * 0.1)} ${r(hr * 0.15)},${r(-hr * 0.75)}Z" fill="${C.art.white}" stroke="${rpD}" stroke-width="1.8"/>`
    : CGH ? `<rect x="${r(-hr * 1.1)}" y="${r(-hr * 1.1)}" width="${r(hr * 2.2)}" height="${r(hr * 2.2)}" fill="${C.palettes[4][1]}"/><path d="M${r(hr * 0.05)},${r(hr * 1.1)}Q${r(hr * 0.3)},${r(hr * 0.35)} ${r(hr * 1.1)},${r(hr * 0.3)}V${r(hr * 1.1)}Z" fill="${C.art.white}"/><path d="M${r(hr * 0.55)},${r(hr * 0.45)}V${r(hr * 1.0)}" stroke="${C.art.ink}" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>`
    : FALC ? `<path d="M${r(-hr * 1.1)},${r(hr * 0.5)}Q${r(-hr * 0.2)},${r(hr * 0.25)} ${r(ex - hr * 0.25)},${r(hr * 0.15)}L${r(ex - hr * 0.05)},${r(hr * 0.85)}L${r(ex + hr * 0.18)},${r(hr * 0.85)}L${r(ex + hr * 0.12)},${r(ey + hr * 0.15)}Q${r(hr * 1.0)},${r(ey + hr * 0.1)} ${r(hr * 1.1)},${r(-hr * 0.1)}V${r(-hr * 1.1)}H${r(-hr * 1.1)}Z" fill="${rpD}"/>`
    : SNOWY ? [[-0.3, -0.6], [0.0, -0.75], [-0.55, -0.2], [0.25, -0.5]].map(([u, v]) => `<circle cx="${r(hr * u)}" cy="${r(hr * v)}" r="1.3" fill="${dk(c1, 0.35)}"/>`).join('') : '';
  const birdIn = H === 'raptor' ? raptIn : H !== 'bird' ? '' : [
    JAVA ? `<path d="M${r(-hr * 1.1)},${r(hr * 0.05)}Q${r(-hr * 0.2)},${r(-hr * 0.2)} ${r(hr * 1.1)},${r(-hr * 0.18)}V${r(-hr * 1.1)}H${r(-hr * 1.1)}Z" fill="${dk(c1, 0.7)}"/><path d="M${r(hr * 0.1)},${r(hr * 0.75)}Q${r(hr * 0.6)},${r(hr * 0.5)} ${r(hr * 1.1)},${r(hr * 0.5)}V${r(hr * 1.1)}H${r(hr * 0.1)}Z" fill="${dk(c1, 0.7)}"/>` : '',
    TIEL ? `<ellipse cx="${r(hr * 0.45)}" cy="${r(hr * 0.05)}" rx="${r(hr * 0.8)}" ry="${r(hr * 0.9)}" fill="${C.art.pet10}" opacity=".85"/>` : '',
    /* 虎皮鸚鵡：頭頂到後腦的波浪橫紋（眼睛以上）、眼睛以下到喉的黃色面罩、喉部一排黑點、鼻蠟膜 */
    BUDG ? [-0.86, -0.68, -0.5, -0.32].map((v, k) => { const x1 = k < 2 ? hr * 0.85 : hr * 0.05, n = 6, w = (x1 + hr * 1.1) / n; return `<path d="M${r(-hr * 1.1)},${r(hr * v)}${Array.from({ length: n }, () => `q${r(w / 2)},-2.6 ${r(w)},0`).join('')}" fill="none" stroke="${C.art.ink}" stroke-width="1.3" opacity=".7"/>`; }).join('')
      + `<path d="M${r(-hr * 0.35)},${r(hr * 1.1)}Q${r(-hr * 0.4)},${r(hr * 0.3)} ${r(ex - hr * 0.35)},${r(ey + hr * 0.25)}Q${r(ex + hr * 0.2)},${r(ey + hr * 0.18)} ${r(hr * 1.1)},${r(-hr * 0.15)}V${r(hr * 1.1)}Z" fill="${C.art.pet10}"/>`
      + [0.0, 0.28, 0.56].map((u) => `<circle cx="${r(hr * u)}" cy="${r(hr * (0.66 - u * 0.1))}" r="1.1" fill="${C.art.ink}"/>`).join('') + `<ellipse cx="${r(hr * 0.86)}" cy="${r(-hr * 0.2)}" rx="2" ry="1.6" fill="${C.palettes[3][1]}"/>` : '',
    LOVE ? `<ellipse cx="${r(hr * 0.5)}" cy="${r(hr * 0.25)}" rx="${r(hr * 0.75)}" ry="${r(hr * 0.8)}" fill="${C.art.pet8}" opacity=".9"/><ellipse cx="${r(hr * 0.55)}" cy="${r(-hr * 0.55)}" rx="${r(hr * 0.4)}" ry="${r(hr * 0.25)}" fill="${C.art.pet20}" opacity=".7"/>` : '',
    QUAK ? `<ellipse cx="${r(hr * 0.45)}" cy="${r(hr * 0.35)}" rx="${r(hr * 0.75)}" ry="${r(hr * 0.75)}" fill="${C.palettes[4][2]}" opacity=".95"/>` : '',
    BMIX ? `<ellipse cx="${r(-hr * 0.35)}" cy="${r(-hr * 0.55)}" rx="${r(hr * 0.45)}" ry="${r(hr * 0.35)}" fill="${C.art.white}"/>` : '',
  ].join('');
  /* 眼圈：文鳥紅眼圈、愛情鳥與鳳頭鸚鵡白眼圈 */
  const birdRing = JAVA || LOVE || COCK || FALC || CSE ? `<circle cx="${r(ex)}" cy="${r(ey)}" r="${r(hr * 0.24)}" fill="none" stroke="${JAVA ? C.art.pet20 : FALC || CSE ? C.art.pet10 : C.art.white}" stroke-width="${JAVA ? 2.2 : 2.6}"/>` : '';
  const birdFx = !BIRD ? '' : [
    TIEL ? crest(3, 14, C.art.pet10) + `<circle cx="${r(hr * 0.35)}" cy="${r(hr * 0.32)}" r="${r(hr * 0.26)}" fill="${C.art.pet16}"/>` : '',
    COCK ? crest(4, 18, C.art.pet3) : '',
    JAVA ? `<ellipse cx="${r(hr * 0.25)}" cy="${r(hr * 0.35)}" rx="${r(hr * 0.5)}" ry="${r(hr * 0.35)}" fill="${C.art.white}"/>` : '',
    OWL ? `<path d="M${r(ex - 3)},${r(-hr * 0.85)}Q${r(ex - hr * 0.55)},${r(ey)} ${r(ex - 1)},${r(hr * 0.75)}" fill="none" stroke="${dk(headFill, 0.35)}" stroke-width="1.8" stroke-linecap="round"/>` : '',
    /* 大冠鷲眼前到嘴基的黃色裸皮 */
    CSE ? `<path d="M${r(ex + hr * 0.12)},${r(ey - hr * 0.26)}Q${r(hr * 0.75)},${r(-hr * 0.32)} ${r(hr * 0.86)},-4L${r(hr * 0.86)},3Q${r(hr * 0.65)},${r(ey + hr * 0.36)} ${r(ex + hr * 0.12)},${r(ey + hr * 0.26)}Z" fill="${C.art.pet10}"/>` : '',
    /* 大冠鷲黑白冠羽、鳳頭蒼鷹短冠羽（後腦） */
    CSE || CGH ? `<path d="M${r(-hr * 0.55)},${r(-hr * 0.78)}Q${r(-hr * 1.15)},${r(-hr * 1.05)} ${r(-hr * 1.35)},${r(-hr * 0.75)}Q${r(-hr * 1.0)},${r(-hr * 0.55)} ${r(-hr * 0.8)},${r(-hr * 0.45)}Z" fill="${CSE ? dk(c1, 0.7) : C.palettes[4][1]}" ${stk}/>${CSE ? `<path d="M${r(-hr * 0.75)},${r(-hr * 0.7)}Q${r(-hr * 1.05)},${r(-hr * 0.85)} ${r(-hr * 1.25)},${r(-hr * 0.75)}" fill="none" stroke="${C.art.white}" stroke-width="1.4" stroke-linecap="round"/>` : ''}` : '',
    SCOPS ? `<path d="M${r(-hr * 0.1)},${r(-hr * 0.85)}l-3,-8l7,6Z" fill="${headFill}" ${stk}/>` : '',
  ].join('');
  const cheek = BIRD ? '' : `<ellipse cx="${r(hr * 0.2)}" cy="${r(hr * 0.35)}" rx="4" ry="2.6" fill="${C.art.pet15}" opacity=".35"/>`;
  /* 側面配件：顏色與正面一致（petAccColors） */
  const [aC, aD] = petAccColors(p, C), aS = `stroke="${aD}" stroke-width="1.2"`;
  const acc2 = petAccSideHeadSvg(p.acc, { c: aC, d: aD, s: aS, A: C.art }, { hr, ex, ey });
  const acc = acc2 != null ? acc2 : p.acc === 'sprout' ? `<path d="M2,${-hr + 1}v-8" stroke="${C.art.season11}" stroke-width="2" fill="none"/><ellipse cx="-2" cy="${-hr - 8}" rx="5" ry="2.6" fill="${C.art.season11}" transform="rotate(-25,-2,${-hr - 8})"/><ellipse cx="6" cy="${-hr - 9}" rx="5" ry="2.6" fill="${C.art.season12}" transform="rotate(25,6,${-hr - 9})"/>`
    : p.acc === 'hat' ? `<g transform="translate(-2,${r(-hr * 0.82)}) rotate(-10) scale(${r(Math.min(1, Math.max(0.6, hr / 26)))})"><path d="M-10,2L0,-22L10,2Z" fill="${aC}" ${aS}/><path d="M-6,-6L6,-9M-3,-14L3,-15.5" stroke="${p.accColor ? C.art.white : C.art.pet20}" stroke-width="2.4"/><circle cy="-22" r="3.2" fill="${p.accColor ? C.art.white : C.art.pet20}"/></g>`
    : p.acc === 'flower' ? `<g transform="translate(-6,${r(-hr * 0.8)})"><path d="M1,3q6,3 9,-2q-6,-2 -9,2Z" fill="${C.art.pet18}"/>${[0, 72, 144, 216, 288].map((a) => `<circle cx="${r(Math.cos((a * Math.PI) / 180) * 4.6)}" cy="${r(Math.sin((a * Math.PI) / 180) * 4.6)}" r="3.6" fill="${C.art.white}" stroke="${C.art.pet25}" stroke-width=".8"/>`).join('')}<circle r="3" fill="${C.art.pet23}"/></g>`
    : p.acc === 'beanie' ? `<g transform="translate(-1,${r(-hr * 0.62)}) rotate(-8)"><path d="M${r(-hr * 0.85)},0C${r(-hr * 0.85)},${r(-hr * 0.95)} ${r(hr * 0.8)},${r(-hr * 0.95)} ${r(hr * 0.8)},0Z" fill="${aC}" ${aS}/><rect x="${r(-hr * 0.9)}" y="-3.5" width="${r(hr * 1.75)}" height="7" rx="3.5" fill="${p.accColor === 7 ? C.art.pet25 : C.art.white}" stroke="${aD}" stroke-width="1"/><circle cx="${r(-hr * 0.1)}" cy="${r(-hr * 0.8)}" r="4.6" fill="${p.accColor === 7 ? C.art.pet25 : C.art.white}" stroke="${aD}" stroke-width="1"/></g>`
    : p.acc === 'crown' ? `<g transform="translate(-2,${r(-hr * 0.85)}) rotate(-6)"><path d="M-9,0L-10,-11L-4,-5L1,-13L5,-5L10,-11L9,0Z" fill="${aC}" ${aS} stroke-linejoin="round"/><circle cx="1" cy="-5" r="1.8" fill="${C.art.pet20}"/><circle cx="1" cy="-14" r="1.6" fill="${C.art.white}"/></g>`
    : p.acc === 'sunglasses' ? `<path d="M${r(ex - hr * 0.32)},${r(ey - hr * 0.18)}H${r(ex + hr * 0.3)}Q${r(ex + hr * 0.3)},${r(ey + hr * 0.3)} ${r(ex)},${r(ey + hr * 0.3)}Q${r(ex - hr * 0.32)},${r(ey + hr * 0.3)} ${r(ex - hr * 0.32)},${r(ey - hr * 0.18)}Z" fill="${C.art.props1}" stroke="${aC}" stroke-width="2"/><path d="M${r(ex - hr * 0.32)},${r(ey - hr * 0.12)}L${r(-hr * 0.35)},${r(ey - hr * 0.18)}" stroke="${aC}" stroke-width="2" stroke-linecap="round"/><path d="M${r(ex - hr * 0.12)},${r(ey - hr * 0.05)}l3,3" stroke="${C.art.white}" stroke-width="1.4" stroke-linecap="round" opacity=".7"/>`
    : p.acc === 'chefhat' ? `<g transform="translate(-1,${r(-hr * 0.78)}) rotate(-8)"><rect x="${r(-hr * 0.55)}" y="-7" width="${r(hr * 1.1)}" height="8" rx="2" fill="${C.art.white}" stroke="${C.art.scene30}" stroke-width="1"/><path d="M${r(-hr * 0.55)},-6C${r(-hr * 1.1)},-10 ${r(-hr * 0.6)},${r(-hr * 1.2)} ${r(-hr * 0.1)},${r(-hr * 0.85)}C${r(hr * 0.2)},${r(-hr * 1.25)} ${r(hr * 0.95)},${r(-hr * 0.9)} ${r(hr * 0.55)},-6Z" fill="${C.art.white}" stroke="${C.art.scene30}" stroke-width="1"/></g>`
    : p.acc === 'halo' ? `<g transform="translate(-2,${r(-hr * 1.35)})"><ellipse rx="${r(hr * 0.75)}" ry="3.6" fill="none" stroke="${aC}" stroke-width="7" opacity=".25"/><ellipse rx="${r(hr * 0.75)}" ry="3.6" fill="none" stroke="${aC}" stroke-width="3.2"/></g>`
    : p.acc === 'hairbow' ? `<g transform="translate(-4,${r(-hr * 0.78)}) rotate(-15)"><path d="M0,0C-3,-5 -8,-6 -8,-3V3C-8,6 -3,5 0,0ZM0,0C3,-5 8,-6 8,-3V3C8,6 3,5 0,0Z" fill="${aC}" ${aS}/><circle r="2.2" fill="${aD}"/></g>`
    : p.acc === 'headphones' ? `<path d="M${r(-hr * 0.55)},${r(hr * 0.1)}C${r(-hr * 0.7)},${r(-hr * 1.25)} ${r(hr * 0.55)},${r(-hr * 1.25)} ${r(hr * 0.35)},${r(-hr * 0.2)}" fill="none" stroke="${aC}" stroke-width="3.4" stroke-linecap="round"/><ellipse cx="${r(-hr * 0.2)}" cy="${r(hr * 0.05)}" rx="${r(hr * 0.28)}" ry="${r(hr * 0.36)}" fill="${aC}" ${aS}/><ellipse cx="${r(-hr * 0.2)}" cy="${r(hr * 0.05)}" rx="${r(hr * 0.13)}" ry="${r(hr * 0.2)}" fill="${C.art.pet15}"/>`
    : p.acc === 'straw' ? `<g transform="translate(-1,${r(-hr * 0.66)}) rotate(-8)"><ellipse rx="${r(hr * 1.15)}" ry="3.6" fill="${C.art.scene25}" stroke="${C.art.scene19}" stroke-width="1"/><path d="M${r(-hr * 0.6)},-1C${r(-hr * 0.6)},${r(-hr * 0.85)} ${r(hr * 0.6)},${r(-hr * 0.85)} ${r(hr * 0.6)},-1Z" fill="${C.art.scene25}" stroke="${C.art.scene19}" stroke-width="1"/><path d="M${r(-hr * 0.61)},-3H${r(hr * 0.61)}V-7H${r(-hr * 0.61)}Z" fill="${aC}"/></g>`
    : p.acc === 'glasses' ? `<circle cx="${r(ex)}" cy="${r(ey)}" r="${r(hr * 0.3)}" fill="${C.art.white}" fill-opacity=".18" stroke="${aC}" stroke-width="2.2"/><path d="M${r(ex - hr * 0.3)},${r(ey)}L${r(-hr * 0.35)},${r(ey - hr * 0.08)}" stroke="${aC}" stroke-width="2" stroke-linecap="round"/>` : '';
  const neck2 = petAccSideNeckSvg(p.acc, { c: aC, d: aD, s: aS, A: C.art }, { hx, hy, hrE, bl, bh, by, tilt: PANG ? PANG_NECK_TILT : 0 });
  const neckRaw = neck2 != null ? neck2 : p.acc === 'scarf' ? `<path d="M${r(hx - hrE * 0.7)},${r(hy + hrE * 0.7)}Q${r(hx)},${r(hy + hrE * 1.15)} ${r(hx + hrE * 0.5)},${r(hy + hrE * 0.75)}" fill="none" stroke="${aD}" stroke-width="8" stroke-linecap="round"/><path d="M${r(hx - hrE * 0.7)},${r(hy + hrE * 0.7)}Q${r(hx)},${r(hy + hrE * 1.15)} ${r(hx + hrE * 0.5)},${r(hy + hrE * 0.75)}" fill="none" stroke="${aC}" stroke-width="6" stroke-linecap="round"/><path d="M${r(hx - hrE * 0.5)},${r(hy + hrE * 0.9)}l-7,13l5,1.5l5,-12Z" fill="${aC}" ${aS}/>`
    : p.acc === 'bow' ? `<g transform="translate(${r(hx - hrE * 0.05)},${r(hy + hrE * 0.95)})"><path d="M0,0C-4,-6 -9,-7 -9,-4V4C-9,7 -4,6 0,0ZM0,0C4,-6 9,-7 9,-4V4C9,7 4,6 0,0Z" fill="${aC}" ${aS}/><rect x="-2.5" y="-3" width="5" height="6" rx="2" fill="${aD}"/></g>`
    : p.acc === 'necktie' ? `<path d="M${r(hx - hrE * 0.75)},${r(hy + hrE * 0.55)}Q${r(hx - hrE * 0.1)},${r(hy + hrE * 1.05)} ${r(hx + hrE * 0.45)},${r(hy + hrE * 0.8)}" fill="none" stroke="${C.art.white}" stroke-width="3" stroke-linecap="round"/><path d="M${r(hx + hrE * 0.05)},${r(hy + hrE * 0.95)}l3,2l-2,14l-4,3l-2,-4l2,-13Z" fill="${aC}" ${aS} stroke-linejoin="round"/>`
    : p.acc === 'bandana' ? `<path d="M${r(hx - hrE * 0.75)},${r(hy + hrE * 0.55)}Q${r(hx - hrE * 0.1)},${r(hy + hrE * 1.05)} ${r(hx + hrE * 0.45)},${r(hy + hrE * 0.8)}L${r(hx - hrE * 0.05)},${r(hy + hrE * 1.55)}Z" fill="${aC}" ${aS} stroke-linejoin="round"/><circle cx="${r(hx - hrE * 0.1)}" cy="${r(hy + hrE * 1.0)}" r="1.4" fill="${C.art.white}" opacity=".85"/><circle cx="${r(hx + hrE * 0.15)}" cy="${r(hy + hrE * 0.95)}" r="1.4" fill="${C.art.white}" opacity=".85"/>`
    : p.acc === 'bell' ? `<path d="M${r(hx - hrE * 0.78)},${r(hy + hrE * 0.5)}Q${r(hx - hrE * 0.15)},${r(hy + hrE * 1.0)} ${r(hx + hrE * 0.4)},${r(hy + hrE * 0.85)}" fill="none" stroke="${C.art.pet20}" stroke-width="4.5" stroke-linecap="round"/><g transform="translate(${r(hx - hrE * 0.05)},${r(hy + hrE * 1.08)})"><circle r="5" fill="${aC}" ${aS}/><path d="M-4.2,-1h8.4" stroke="${aD}" stroke-width="1"/><circle cy="2" r="1.2" fill="${aD}"/></g>`
    /* 狗的紅項圈＋金鈴鐺（與正面一致） */
    : H === 'dog' ? `<path d="M${r(hx - hrE * 0.78)},${r(hy + hrE * 0.5)}Q${r(hx - hrE * 0.15)},${r(hy + hrE * 1.0)} ${r(hx + hrE * 0.4)},${r(hy + hrE * 0.85)}" fill="none" stroke="${C.art.pet21}" stroke-width="7.5" stroke-linecap="round"/><path d="M${r(hx - hrE * 0.78)},${r(hy + hrE * 0.5)}Q${r(hx - hrE * 0.15)},${r(hy + hrE * 1.0)} ${r(hx + hrE * 0.4)},${r(hy + hrE * 0.85)}" fill="none" stroke="${C.art.pet20}" stroke-width="5.5" stroke-linecap="round"/><circle cx="${r(hx - hrE * 0.05)}" cy="${r(hy + hrE * 1.12)}" r="3.6" fill="${C.art.pet23}" stroke="${C.art.pet24}" stroke-width="1"/>` : '';
  /* 穿山甲的脖子在頭後方：舊配件整組繞頭心轉到後頸（新配件在 petAccSideNeckSvg 內處理，墜飾維持下垂） */
  const neckAcc = PANG && neck2 == null && neckRaw ? pangNeck() : neckRaw;
  function pangNeck() {
    const t = (PANG_NECK_TILT * Math.PI) / 180, px = hx - hrE * 0.08 * Math.cos(t) - hrE * 0.82 * Math.sin(t), py = hy - hrE * 0.08 * Math.sin(t) + hrE * 0.82 * Math.cos(t);
    const band = (w: number, c: string) => `<path d="M${r(hx - hrE * 0.75)},${r(hy + hrE * 0.55)}Q${r(hx - hrE * 0.1)},${r(hy + hrE * 1.05)} ${r(hx + hrE * 0.45)},${r(hy + hrE * 0.8)}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
    const spun = (x: string) => `<g transform="rotate(${PANG_NECK_TILT},${r(hx)},${r(hy)})">${x}</g>`, at = (x: string) => `<g transform="translate(${r(px)},${r(py)})">${x}</g>`;
    /* 垂下來的部分（領帶、領巾三角、圍巾尾）不跟著轉，維持往下垂 */
    if (p.acc === 'necktie') return spun(band(3, C.art.white)) + at(`<path d="M0,0l3,2l-2,14l-4,3l-2,-4l2,-13Z" fill="${aC}" ${aS} stroke-linejoin="round"/>`);
    if (p.acc === 'bandana') return spun(band(7, aD) + band(5, aC)) + at(`<path d="M-7,-3H6L-1,13Z" fill="${aC}" ${aS} stroke-linejoin="round"/><circle cx="-1" cy="2" r="1.4" fill="${C.art.white}" opacity=".85"/><circle cx="2" cy="-1" r="1.2" fill="${C.art.white}" opacity=".85"/>`);
    if (p.acc === 'scarf') return spun(band(8, aD) + band(6, aC)) + at(`<path d="M0,-2l-6,14l5,1.5l4,-13Z" fill="${aC}" ${aS}/>`);
    return spun(neckRaw);
  }
  const tigPad = !TIG ? '' : `<ellipse cx="${r(n1x - 6.5)}" cy="${r(n2y - 1.5)}" rx="6.4" ry="4.4" fill="${C.art.white}"/><path d="M${r(n1x - 10.5)},${r(n2y + 0.4)}Q${r(n1x - 6)},${r(n2y + 2.2)} ${r(n1x - 2)},${r(n2y + 0.2)}" fill="none" stroke="${dk(C.art.white, 0.12)}" stroke-width="1.2" stroke-linecap="round"/>`;
  /* 唇線與犬齒放在嘴的群組（${id}smn），哈氣張嘴時一起隱藏 */
  const tigLip = !TIG ? '' : (() => {
    const mx = n1x - 4, ly = n2y + 1.2, back = 7;
    return `<path d="M${r(mx - 3.4)},${r(ly + 0.3)}l1.1,3.2l1.4,-3Z" fill="${C.art.white}" stroke="${C.art.ink}" stroke-width=".8" stroke-linejoin="round"/>`
      + `<path d="M${r(n1x - 1.5)},${r(n1y + nh)}L${r(mx)},${r(ly)}Q${r(mx - back * 0.45)},${r(ly + 2.6)} ${r(mx - back)},${r(ly - 0.2)}" fill="none" stroke="${C.art.ink}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
  })();
  /* 猛禽側面頭型：依品種的寬高與超橢圓指數（頂平的鷹、圓的鴞） */
  const rhk = H === 'raptor' ? RAPTOR_HEAD[pt] : undefined;
  const bhD = rhk ? 'M' + Array.from({ length: 48 }, (_, i) => { const t = (i / 48) * Math.PI * 2, cx = Math.cos(t), cy = Math.sin(t); return `${r(hr * rhk.sx * Math.sign(cx) * Math.abs(cx) ** (2 / rhk.sp))},${r(hr * 0.95 * rhk.sy * Math.sign(cy) * Math.abs(cy) ** (2 / rhk.sp))}`; }).join('L') + 'Z' : `M${r(-hr)},0a${r(hr)} ${r(hr * 0.95)} 0 1 0 ${r(hr * 2)} 0a${r(hr)} ${r(hr * 0.95)} 0 1 0 ${r(-hr * 2)} 0Z`;
  const headShape = BIRD
    ? `<defs><clipPath id="${id}hc"><path d="${bhD}"/></clipPath></defs>${H === 'magpie' && p.fur === 'tuft' ? `<path transform="translate(${r(-hr * 0.08)},${r(-hr * 0.86)}) scale(.65)" d="M-1,2c-5,-9 3,-16 9,-11c-5,-1.5 -8,3 -4.5,8" fill="${c1}" ${stk}/>` : ''}<path d="${bhD}" fill="${headFill}" ${stk}/><g clip-path="url(#${id}hc)">${mgHead}${birdIn}${shadeD(bhD, 2, -3.5, 0.12)}<ellipse cx="${r(-hr * 0.1)}" cy="${r(-hr * 0.6)}" rx="${r(hr * 0.4)}" ry="${r(hr * 0.16)}" fill="${C.art.white}" opacity=".22"/></g>${birdFx}${birdRing}${brow}`
    : `<defs><clipPath id="${id}hc"><path d="${headD}"/></clipPath></defs><path d="${headD}" fill="${headFill}" ${stk}/><g clip-path="url(#${id}hc)">${muzzle}${faceFx}${shadeD(headD, 2.5, -4, 0.12)}<ellipse cx="${r(h * 0.1)}" cy="${r(-h * 0.62)}" rx="${r(h * 0.38)}" ry="${r(h * 0.16)}" fill="${C.art.white}" opacity=".22" transform="rotate(12,${r(h * 0.1)},${r(-h * 0.62)})"/>${tigPad}<g id="${id}smn">${TIG ? tigLip : mouth}${goldGap}</g>${hiss}${tuft}</g><g id="${id}smt">${goldTongue}</g>${brow}`;
  /* 駝鹿下巴的垂肉 */
  const dewlap = MOOSE ? `<path d="M${r(chx - 7)},${r(chy - 2)}Q${r(chx - 7)},${r(chy + 9)} ${r(chx - 4)},${r(chy + 10)}Q${r(chx - 1)},${r(chy + 9)} ${r(chx - 1)},${r(chy - 2)}Z" fill="${dk(headFill, 0.1)}" ${stk}/>` : '';
  /* 老虎：吻部的鬍鬚斑點、黑色眼線 */
  /* 老虎的嘴：鼓起的鬍鬚墊、黑色唇線（上唇往後下垂、嘴角較深）、露出一點犬齒尖、白色下巴 */
  const tigFx = !TIG ? '' : [0, 1, 2].map((rw) => [0, 1, 2].map((c) => `<circle cx="${r(n1x - 5 - c * 2.6 - rw * 0.8)}" cy="${r(n2y - 4 + rw * 1.9)}" r="0.65" fill="${C.art.ink}" opacity=".7"/>`).join('')).join('')
    + `<path d="M${r(ex - erx - 0.5)},${r(ey + 0.5)}Q${r(ex)},${r(ey + ery + 1.6)} ${r(ex + erx + 2.5)},${r(ey + 1.5)}" fill="none" stroke="${C.art.ink}" stroke-width="1.3" stroke-linecap="round"/>`;
  /* 鼻頭的反光 */
  const shineN = BIRD || H === 'macaque' || PANG ? '' : `<ellipse cx="${r(n1x - nw * 0.35)}" cy="${r(n1y + 0.6)}" rx="1.4" ry="0.7" fill="${C.art.white}" opacity=".6"/>`;
  /* 獅子的鬃毛：頭後方一圈蓬鬆毛簇 */
  const LIONR = is('rabbit', 'feather'), mane = (LIONW || LIONR) && s.stage > 0 ? (() => { const pts = Array.from({ length: 15 }, (_, i) => { const a = Math.PI * (0.35 + i * 1.3 / 14); const mr = LIONR ? 0.82 : 1; return [r(-hr * 0.15 + Math.cos(a) * hr * 1.25 * mr), r(hr * 0.1 - Math.sin(a) * hr * 1.2 * mr)] as [number, number]; }); return `<path d="M${pts[0][0]},${pts[0][1]}${furry(pts, LIONR ? -3.5 : -5)}L${r(hr * 0.2)},${r(hr * 0.3)}Z" fill="${LIONR ? dk(c1, -0.15) : dk(c1, 0.35)}" ${stk}/>`; })() : '';
  /* 頭放大後線寬除回 HS，外框粗細和身體一致 */
  const thin = (x: string) => x.replace(/stroke-width="([\d.]+)"/g, (_m, w) => `stroke-width="${r(parseFloat(w) / HS)}"`);
  const head = `<g transform="translate(${r(hx)},${r(hy)}) scale(${HS})"><g id="${id}sh">${thin(mane + ear(true) + antl + dewlap + headShape + tigFx + snout + shineN + eye + cheek + ear(false) + acc)}</g></g>`;
  /* 鳥的大腿藏在肚子下，兩腳都畫在身體後面 */
  const neck = NECK ? (() => {
    const a1x = bl * 0.35, a1y = by - bh * 0.85, a2x = bl * 0.98, a2y = by - bh * 0.05, b1x = hx - hrE * 0.55, b1y = hy + hrE * 0.3, b2x = hx + hrE * 0.25, b2y = hy + hrE * 0.7;
    const d = `M${r(a1x)},${r(a1y)}C${r(a1x + (b1x - a1x) * 0.4)},${r(a1y - 4)} ${r(b1x - 4)},${r(b1y + 10)} ${r(b1x)},${r(b1y)}L${r(b2x)},${r(b2y)}C${r(b2x - 2)},${r(b2y + 10)} ${r(a2x + 2)},${r(a2y - 10)} ${r(a2x)},${r(a2y)}`;
    /* 馴鹿頸下的白色長毛 */
    const ruff = REIN ? (() => { const pts = Array.from({ length: 6 }, (_, j) => { const u = j / 5; return [r(a2x + (b2x - a2x) * u + 3 + Math.sin(u * Math.PI) * 5), r(a2y + (b2y - a2y) * u)] as [number, number]; }); return `<path d="M${r(a2x - 2)},${r(a2y)}L${pts[0][0]},${pts[0][1]}${furry(pts, -5)}L${r(b2x - 2)},${r(b2y)}Z" fill="${C.art.white}" ${stk}/>`; })() : '';
    /* 台灣犬脖子也有虎斑（剪裁在脖子形狀內） */
    const nkB = TWD ? `<clipPath id="${id}nk"><path d="${d}Z"/></clipPath><g clip-path="url(#${id}nk)">${brindle(a1x, b1y - 4, a2x - a1x + 8, a2y - b1y + 6, 9, 1.2, 0.6)}</g>` : '';
    return `<path d="${d}Z" fill="${base}"/>${nkB}<path d="${d}" fill="none" ${stk} stroke-linecap="round"/>${ruff}`;
  })() : '';
  const legsFar = (BIRD ? [1, 0] : [1, 3]).map(legSvg).join(''), legsNear = BIRD ? '' : [0, 2].map(legSvg).join('');
  /* 老虎臀部（i<4）與肩部（i≥9）條紋：身體裡畫到大腿上緣為止，大腿上的部分裁在大腿形狀內、只到大腿中線再多一點——不被大腿蓋斷，也不超出大腿 */
  const tigOnThigh = (src: string, k2: number, n: string) => {
    if (!src || !tigTh[k2]) return '';
    const ty0 = by + bh * 0.35, big = bl * 3, top = ty0 - (k2 ? 1 : 2);
    return `<defs><clipPath id="${id}${n}b"><path d="${bodyD}"/></clipPath><clipPath id="${id}${n}a"><rect x="${r(-big)}" y="${r(by - big)}" width="${r(big * 2)}" height="${r(top + 0.4 - by + big)}"/></clipPath><clipPath id="${id}${n}c"><rect x="${r(-big)}" y="${r(top)}" width="${r(big * 2)}" height="${r(big)}"/></clipPath><clipPath id="${id}${n}t"><path transform="${tigTh[k2]}" d="${tigTh[k2 + 1]}"/></clipPath></defs><g clip-path="url(#${id}${n}b)"><g clip-path="url(#${id}${n}a)">${src}</g></g><g clip-path="url(#${id}${n}t)"><g clip-path="url(#${id}${n}c)">${src}</g></g>`;
  };
  const tigRumpSvg = tigOnThigh(tigRump, 0, 'r') + tigOnThigh(tigFore, 2, 'f');
  /* 轉身用：只畫身體（接轉角正面頭）或只畫頭 */
  const svg = `<g transform="scale(${k})">${opt.head === 'only' ? head : `${tail}${legsFar}${body}${wing}${neck}${PANG ? '' : neckAcc}${legsNear}${PANG ? neckAcc : ''}${tigRumpSvg}${opt.head === 'none' ? '' : head}`}</g>`;
  const top = Math.min(hy - hrE - 12, by - bh);
  /* 趴下：肚子貼地（身體下緣約在 by + 0.8bh）；頭往下放到下巴靠在前腳上（長脖子的鹿頭抬著） */
  const lie = leg - 0.25 * bh, chin = hy + hrE * 0.85, rest = -lie - lw * 0.8;
  const lieHead = NECK > 1 ? 2 : Math.max(0, rest - chin) / HS;
  return { svg, meta: { ex: r((hx + ex * HS) * k), ey: r((hy + ey * HS) * k), k, fy: r(hy * k), top: r(top * k), hw: r(bl * k), lie: r(lie * k), lieHead: r(lieHead), hx: r(hx * k), hr: r(hrE * k), hs: HS, bt: r((by - bh * 0.86) * k), bb: r((by + bh * 0.8) * k) } };
}

/**
 * 轉身中間格的頭部比例（#160；依預設外觀在瀏覽器實測）：
 * [轉角頭縮放（與側面頭面積相同再 ×1.2）, 第 3 格轉角頭原寬, 第 4 格轉角頭原寬, 側面頭寬]
 * 改了正面或側面頭的畫法時，用 docs/data-model.md §12 記的量測方式重量一次。
 */
export const PET_TURN_HEAD: Record<string, readonly [number, number, number, number]> = {
  cat: [1.435, 93.5, 93.5, 101], dog: [1.412, 88.5, 91, 97], rabbit: [1.685, 94.5, 94.5, 119.5], hamster: [1.405, 98.5, 98.5, 98.5],
  bird: [1.71, 79, 78.5, 107], raptor: [1.857, 71.5, 73.5, 124.5], twbear: [1.361, 97.5, 97, 101.5], leopardcat: [1.35, 89, 90.5, 89],
  pangolin: [1.535, 72, 72, 90], magpie: [1.506, 66.5, 66.5, 88.5], macaque: [1.608, 90.5, 92.5, 88.5], deer: [1.227, 64, 65.5, 96.5],
};
/** 轉身影格數（不含頭尾的正面、側面）與每格秒數 */
export const PET_TURN_FRAMES = 4;
export const PET_TURN_SEC = 0.125;

/** 轉角頭的寬度：擁有者在預覽調定的係數（寬度只乘在橫向，高度＝縮放）；第 4 格至少是側面頭寬的 95%、第 3 格不比第 4 格窄（猛禽、梅花鹿側面頭比較寬，#161） */
export function petTurnHeadScale(habit: string): { y: number; x3: number; x4: number } {
  const [sc, fw3, fw4, sw] = PET_TURN_HEAD[habit] ?? PET_TURN_HEAD.cat;
  const w4 = Math.max(sc * 1.4 * 0.52 * fw4, sw * 0.95), w3 = Math.max(sc * 1.4 * (1 - 0.48 * 0.55) * fw3, w4);
  return { y: sc, x3: w3 / fw3, x4: w4 / fw4 };
}

/**
 * 正面→側面轉身的中間格（#160），朝右；轉回正面時倒著播。
 * 1＝坐著轉頭（正面座標，舞台照正面縮放）；2、3＝側面身體＋轉角正面頭（以近側眼睛對準側面眼睛）；4＝側面頭略大 3%（2～4 是側面座標，舞台照側面縮放）
 */
export function petTurnSvg(p: PetParts, s: PetLookState, id: string, C: PetArtColors, frame: 1 | 2 | 3 | 4): string {
  if (frame === 1) return petSvg(p, s, id, 'open', C, { turn: 0.5 }).svg;
  const side = petSideSvg(p, s, id + 's', C), sm = side.meta, ex = sm.ex ?? 0, ey = sm.ey ?? 0;
  const body = petSideSvg(p, s, id + 'b', C, { head: 'none' }).svg, sideHead = petSideSvg(p, s, id + 'h', C, { head: 'only' }).svg;
  const at = (sx: number, sy: number, fx: number, fy: number, g: string) => `<g transform="translate(${r(ex)},${r(ey)}) scale(${sx.toFixed(3)},${sy.toFixed(3)}) translate(${r(-fx)},${r(-fy)})">${g}</g>`;
  if (frame === 4) return body + at(1.03, 1.03, ex, ey, sideHead);
  const H = PET_TURN_HEAD[p.habit] ?? PET_TURN_HEAD.cat, k = petTurnHeadScale(p.habit), xs = frame === 2 ? k.x3 : k.x4;
  /* 穿山甲的正面頭被鱗片包住，轉角頭改用側面頭收窄（#161） */
  if (p.habit === 'pangolin') return body + at((xs * H[frame === 2 ? 1 : 2]) / H[3], 1, ex, ey, sideHead);
  const fh = petSvg(p, s, id + 'f', 'open', C, { turn: frame === 2 ? 0.7 : 1.15, headOnly: true });
  return body + at(xs, k.y, fh.meta.ex ?? 0, fh.meta.ey ?? 0, fh.svg);
}

/** issue 207 節日擺設（舞台背景上方）：春節燈籠、中秋月亮與柚子、聖誕樹 */
export function petFestivalSvg(fest: string | null | undefined, C: PetArtColors): string {
  const A = C.art;
  if (fest === 'cny') {
    const lantern = (x: number, sw: number) => `<g transform="translate(${x},0)"><path d="M0,0V30" stroke="${A.pet21}" stroke-width="1.5"/><g transform="rotate(${sw},0,30)"><rect x="-8" y="28" width="16" height="5" rx="1.5" fill="${A.pet23}"/><ellipse cx="0" cy="46" rx="17" ry="14" fill="${A.pet20}" stroke="${A.pet21}" stroke-width="1.5"/><path d="M-9,46Q0,30 9,46Q0,62 -9,46Z" fill="none" stroke="${A.pet21}" stroke-width="1"/><rect x="-8" y="58" width="16" height="5" rx="1.5" fill="${A.pet23}"/><path d="M-3,63V76M0,63V78M3,63V76" stroke="${A.pet23}" stroke-width="1.5"/></g></g>`;
    return `<g data-fest="cny">${lantern(42, -4)}${lantern(358, 4)}</g>`;
  }
  if (fest === 'midautumn') {
    return `<g data-fest="midautumn"><circle cx="92" cy="62" r="26" fill="${A.scene11}" opacity=".95"/><circle cx="84" cy="56" r="5" fill="${A.pet23}" opacity=".35"/><circle cx="100" cy="70" r="3.5" fill="${A.pet23}" opacity=".35"/>`
      + `<g transform="translate(292,248)"><circle r="13" fill="${A.season3}" stroke="${A.season2}" stroke-width="1.5"/><path d="M0,-13q2,-6 0,-8" stroke="${A.scene19}" stroke-width="2" fill="none"/><path d="M1,-18q8,-6 12,0q-7,4 -12,0Z" fill="${A.season11}"/></g></g>`;
  }
  if (fest === 'xmas') {
    const balls = [[-10, -22, A.pet20], [8, -34, A.pet23], [-6, -48, A.pet12], [12, -14, A.pet23], [2, -60, A.pet20]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="3" fill="${c}"/>`).join('');
    return `<g data-fest="xmas" transform="translate(290,256)"><rect x="-5" y="-10" width="10" height="12" fill="${A.scene19}"/><path d="M-28,-8L0,-38L28,-8Z" fill="${A.season12}"/><path d="M-22,-30L0,-58L22,-30Z" fill="${A.season11}"/><path d="M-15,-50L0,-76L15,-50Z" fill="${A.season12}"/>${balls}<path d="M0,-86l3,7h7l-6,4 2,7 -6,-4 -6,4 2,-7 -6,-4h7Z" fill="${A.pet23}" stroke="${A.pet24}" stroke-width="1"/></g>`;
  }
  return '';
}
