/**
 * 寵物場景第二批擺設：背景裝置 30 種＋傢俱 30 種。純函式，顏色一律取 tokens（PetArtColors.art），
 * 明暗由 tokens 混色而來，不寫死色碼。
 *
 * - 背景裝置（PET_BG_DECOR）：畫在場景圖層裡、位置固定，跟著視差層移動。
 *   where：out＝只在室外、in＝只在室內（掛在牆上）、any＝都會出現；layer＝畫在哪一層；
 *   原點在 (x, y) 的底部中央，往上畫（y 為負）。
 * - 傢俱（PET_FURNITURE）：畫在擺設層（寵物後面），可以左右移動；原點在 (x, y) 的地面中央。
 */

type Art = Record<string, string>;
const r = (n: number) => Math.round(n * 10) / 10;
/** 兩色混合（只處理 #rrggbb） */
const mix = (h: string, t: string, f: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(h.substr(i, 2), 16) * (1 - f) + parseInt(t.substr(i, 2), 16) * f).toString(16).padStart(2, '0')).join('');

// ── 背景裝置 ─────────────────────────────────────────────

export type PetBgLayer = 'clouds' | 'far' | 'mid' | 'ground';
export interface PetBgCtx {
  A: Art;
  /** 大氣透視：d 0＝近、1＝遠 */
  sh: (c: string, d: number) => string;
  night: boolean; snow: boolean; winter: boolean; rain: boolean; indoor: boolean;
  season: 'spring' | 'summer' | 'autumn' | 'winter';
  /** 季節的葉色（深、淺） */
  leaf: [string, string];
}
interface BgDef { name: string; level: number; where: 'out' | 'in' | 'any'; layer: PetBgLayer; x: number; y: number; draw: (P: PetBgCtx) => string }

/** 近景（地面層）的上色：d＝0.05 幾乎不受大氣影響 */
const g = (P: PetBgCtx, c: string, d = 0.05) => P.sh(c, d);
const dk = (P: PetBgCtx, c: string, f: number, d = 0.05) => P.sh(mix(c, P.A.black, f), d);
const lt = (P: PetBgCtx, c: string, f: number, d = 0.05) => P.sh(mix(c, P.A.white, f), d);
/** 積雪蓋頂 */
const snowCap = (P: PetBgCtx, d: string) => (P.snow ? `<path d="${d}" fill="${P.A.bgSnow}"/>` : '');

const BG: Record<string, BgDef> = {
  windmill: { name: '風車', level: 3, where: 'out', layer: 'ground', x: 352, y: 232, draw: (P) => {
    const w = g(P, P.A.bgWall1), o = dk(P, P.A.bgWall1, 0.4), roof = g(P, P.A.bgRed), bl = lt(P, P.A.bgWoodDark, 0.15);
    const blade = (a: number) => `<g transform="rotate(${a})"><path d="M-2,0L-3,-34H3L2,0Z" fill="${bl}"/><path d="M3,-8L13,-10L12,-34L3,-33Z" fill="${lt(P, P.A.white, 0, 0.05)}" stroke="${bl}" stroke-width="1"/><path d="M5,-14H11M5,-21H12M5,-28H12" stroke="${bl}" stroke-width=".8"/></g>`;
    return `<path d="M-14,0L-10,-52H10L14,0Z" fill="${w}" stroke="${o}" stroke-width="1.2"/><path d="M-10,-52L0,-66L10,-52Z" fill="${roof}" stroke="${dk(P, P.A.bgRed, 0.3)}" stroke-width="1.2"/><path d="M-4,0V-12Q0,-16 4,-12V0Z" fill="${g(P, P.A.bgWoodDark)}"/><rect x="-4" y="-34" width="8" height="8" rx="1" fill="${P.night ? P.A.bgWinLit : g(P, P.A.bgWinDay)}" stroke="${o}" stroke-width="1"/>${snowCap(P, 'M-10,-52L0,-66L10,-52L6,-52L0,-61L-6,-52Z')}<g transform="translate(0,-56)"><g class="spin">${[0, 90, 180, 270].map(blade).join('')}</g><circle r="3.2" fill="${dk(P, P.A.bgWoodDark, 0.2)}"/></g>`;
  } },
  fountain: { name: '噴水池', level: 4, where: 'out', layer: 'ground', x: 300, y: 236, draw: (P) => {
    const st = g(P, P.A.bgCurb), sd = dk(P, P.A.bgCurb, 0.25), wa = g(P, P.A.bgSea0), wl = lt(P, P.A.bgSea0, 0.5);
    return `<ellipse cy="-2" rx="40" ry="9" fill="${sd}"/><path d="M-40,-2V-10Q0,-22 40,-10V-2Q0,10 -40,-2Z" fill="${st}"/><ellipse cy="-10" rx="40" ry="8" fill="${lt(P, P.A.bgCurb, 0.25)}"/><ellipse cy="-10" rx="34" ry="6" fill="${wa}"/><path d="M-22,-10q6,-2 12,0M6,-9q6,-2 12,0" stroke="${wl}" stroke-width="1.2" fill="none"/>`
      + `<path d="M-4,-10V-30H4V-10Z" fill="${st}"/><ellipse cy="-30" rx="14" ry="3.5" fill="${lt(P, P.A.bgCurb, 0.25)}" stroke="${sd}" stroke-width="1"/><ellipse cy="-31" rx="11" ry="2.4" fill="${wa}"/>`
      + `<g class="bob"><path d="M0,-33Q-2,-46 0,-50Q2,-46 0,-33M0,-48Q-10,-48 -14,-31M0,-48Q10,-48 14,-31" fill="none" stroke="${wl}" stroke-width="2" stroke-linecap="round" opacity=".85"/><circle cy="-51" r="2" fill="${wl}"/></g>${P.snow ? `<path d="M-38,-12Q0,-24 38,-12" stroke="${P.A.bgSnow}" stroke-width="3" fill="none"/>` : ''}`;
  } },
  scarecrow: { name: '稻草人', level: 2, where: 'out', layer: 'ground', x: 300, y: 232, draw: (P) => {
    const wd = g(P, P.A.bgWoodDark), hay = g(P, P.A.season13), hd = dk(P, P.A.season13, 0.25), sh = g(P, P.A.bgCurtain), hat = g(P, P.A.scene25);
    return `<path d="M0,0V-60M-24,-44H24" stroke="${wd}" stroke-width="3.4" stroke-linecap="round"/><path d="M-12,-46H12L14,-22H-14Z" fill="${sh}" stroke="${dk(P, P.A.bgCurtain, 0.3)}" stroke-width="1.1"/><path d="M-6,-40l4,4M4,-34l4,3" stroke="${g(P, P.A.pet23)}" stroke-width="2"/>`
      + `<path d="M-24,-44l-5,-3M-24,-44l-5,2M24,-44l5,-3M24,-44l5,2M-6,-22l-3,6M6,-22l3,6" stroke="${hay}" stroke-width="1.6" stroke-linecap="round"/><circle cy="-56" r="9" fill="${hay}" stroke="${hd}" stroke-width="1.1"/><path d="M-4,-57h1.5M3,-57h1.5M-3,-52q3,2 6,0" stroke="${P.A.ink}" stroke-width="1.3" stroke-linecap="round" fill="none"/>`
      + `<ellipse cy="-63" rx="15" ry="3" fill="${hat}"/><path d="M-8,-63Q-7,-74 0,-74Q7,-74 8,-63Z" fill="${hat}" stroke="${dk(P, P.A.scene25, 0.3)}" stroke-width="1"/>${snowCap(P, 'M-15,-64Q0,-80 15,-64Z')}`;
  } },
  well: { name: '水井', level: 3, where: 'out', layer: 'ground', x: 70, y: 234, draw: (P) => {
    const b = g(P, P.A.bgBrick), bd = dk(P, P.A.bgBrick, 0.3), wd = g(P, P.A.bgWoodDark), rf = g(P, P.A.props17);
    return `<path d="M-22,0V-20H22V0Z" fill="${b}" stroke="${bd}" stroke-width="1.2"/>${[-14, -7].map((y, i) => `<path d="M-22,${y}H22" stroke="${bd}" stroke-width=".8"/>` + [-16, -6, 4, 14].map((x) => `<path d="M${x + (i ? 5 : 0)},${y}v7" stroke="${bd}" stroke-width=".8"/>`).join('')).join('')}<ellipse cy="-20" rx="22" ry="5" fill="${dk(P, P.A.bgBrick, 0.1)}"/><ellipse cy="-20" rx="17" ry="3.4" fill="${P.A.bgShade}"/>`
      + `<path d="M-18,-20V-50M18,-20V-50" stroke="${wd}" stroke-width="3.4"/><path d="M-18,-40H18" stroke="${wd}" stroke-width="2.4"/><path d="M0,-40V-30" stroke="${P.A.bgCurb}" stroke-width="1"/><path d="M-4,-30H4L3,-24H-3Z" fill="${g(P, P.A.props11)}"/><path d="M-26,-48L0,-62L26,-48Z" fill="${rf}" stroke="${dk(P, P.A.props17, 0.3)}" stroke-width="1.2"/>${snowCap(P, 'M-26,-48L0,-62L26,-48L20,-48L0,-58L-20,-48Z')}`;
  } },
  bamboo: { name: '竹林', level: 4, where: 'out', layer: 'ground', x: 20, y: 232, draw: (P) => {
    const c = g(P, P.A.season8), cd = dk(P, P.A.season8, 0.3), lf = g(P, P.A.season10);
    return [-10, 2, 14, 24].map((x, i) => { const h = 96 - i * 10; return `<path d="M${x},0V${-h}" stroke="${c}" stroke-width="${5 - i * 0.6}" stroke-linecap="round"/>${[0.25, 0.5, 0.75].map((f) => `<path d="M${x - 2.5},${r(-h * f)}h5" stroke="${cd}" stroke-width="1.2"/>`).join('')}${[0.55, 0.8, 0.95].map((f, k) => `<path d="M${x},${r(-h * f)}q${k % 2 ? 10 : -10},-2 ${k % 2 ? 16 : -16},4q${k % 2 ? -8 : 8},-1 ${k % 2 ? -16 : 16},-4Z" fill="${lf}"/>`).join('')}`; }).join('') + (P.snow ? `<path d="M-26,-74q10,-6 20,0M4,-88q10,-6 18,0" stroke="${P.A.bgSnow}" stroke-width="3" stroke-linecap="round" fill="none"/>` : '');
  } },
  sunflower: { name: '向日葵', level: 2, where: 'out', layer: 'ground', x: 282, y: 236, draw: (P) => {
    if (P.winter) return `<path d="M-8,0V-30M8,0V-24" stroke="${dk(P, P.A.season13, 0.3)}" stroke-width="2"/>`;
    const st = g(P, P.A.season11), pe = g(P, P.A.pet23), pd = dk(P, P.A.pet23, 0.25), ce = g(P, P.A.bgWoodDark);
    const head = (x: number, y: number, s: number) => `<g transform="translate(${x},${y}) scale(${s})">${Array.from({ length: 12 }, (_, i) => `<ellipse cy="-9" rx="3.2" ry="6" fill="${i % 2 ? pe : pd}" transform="rotate(${i * 30})"/>`).join('')}<circle r="6" fill="${ce}"/><circle r="6" fill="none" stroke="${dk(P, P.A.bgWoodDark, 0.3)}" stroke-dasharray="1.5 1.5"/></g>`;
    return `<path d="M-10,0V-46M6,0V-58M18,0V-38" stroke="${st}" stroke-width="2.6"/><path d="M-10,-24q-10,-6 -14,2q8,2 14,-2ZM6,-30q10,-6 14,2q-8,2 -14,-2Z" fill="${st}"/>${head(-10, -48, 0.9)}${head(6, -60, 1)}${head(18, -40, 0.75)}`;
  } },
  cherrytree: { name: '櫻花樹', level: 5, where: 'out', layer: 'ground', x: 120, y: 232, draw: (P) => {
    const tr = g(P, P.A.bgTrunkDark), bl = P.season === 'spring' || P.season === 'summer' ? [g(P, P.A.bgPetal), lt(P, P.A.bgPetal, 0.4), dk(P, P.A.bgPetal, 0.12)] : P.winter ? null : [g(P, P.leaf[0]), g(P, P.leaf[1]), dk(P, P.leaf[0], 0.12)];
    const crown = bl ? [[-22, -70, 18], [20, -74, 20], [0, -90, 22], [-6, -66, 16], [12, -60, 14]].map(([x, y, rr], i) => `<circle cx="${x}" cy="${y}" r="${rr}" fill="${bl[i % 3]}"/>`).join('') + (P.season === 'spring' || P.season === 'summer' ? Array.from({ length: 10 }, (_, i) => `<circle cx="${-26 + i * 6}" cy="${-62 - ((i * 37) % 30)}" r="1.6" fill="${P.A.white}" opacity=".8"/>`).join('') : '') : '';
    return `<path d="M-6,0Q-4,-30 -2,-52L2,-52Q4,-30 7,0Z" fill="${tr}"/><path d="M-2,-46L-20,-66M1,-50L18,-72M0,-52V-80" stroke="${tr}" stroke-width="4" stroke-linecap="round"/>${crown}${P.season === 'spring' || P.season === 'summer' ? `<circle cx="30" cy="-20" r="1.8" fill="${g(P, P.A.bgPetal)}"/><circle cx="-34" cy="-8" r="1.6" fill="${g(P, P.A.bgPetal)}"/>` : ''}${P.snow ? `<path d="M-32,-86Q0,-120 34,-88Q0,-104 -32,-86Z" fill="${P.A.bgSnow}"/>` : ''}`;
  } },
  pinetree: { name: '松樹', level: 3, where: 'out', layer: 'ground', x: 388, y: 232, draw: (P) => {
    const c = g(P, P.A.bgPine), cd = dk(P, P.A.bgPine, 0.25), tr = g(P, P.A.bgTrunkDark);
    return `<rect x="-4" y="-14" width="8" height="14" fill="${tr}"/>${[[-14, 30], [-38, 24], [-60, 18]].map(([y, w]) => `<path d="M${-w},${y}L0,${y - 34}L${w},${y}Z" fill="${c}"/><path d="M0,${y - 34}L${w},${y}H${r(w * 0.3)}Z" fill="${cd}"/>${P.snow || P.winter ? `<path d="M${r(-w * 0.7)},${y - 8}L0,${y - 34}L${r(w * 0.7)},${y - 8}L${r(w * 0.4)},${y - 12}L0,${y - 24}L${r(-w * 0.4)},${y - 12}Z" fill="${P.A.bgSnow}"/>` : ''}`).join('')}`;
  } },
  palm: { name: '椰子樹', level: 4, where: 'out', layer: 'ground', x: 330, y: 234, draw: (P) => {
    const tr = g(P, P.A.scene25), td = dk(P, P.A.scene25, 0.3), lf = g(P, P.A.season8), ld = dk(P, P.A.season8, 0.2), nut = g(P, P.A.bgWoodDark);
    const frond = (a: number, c: string) => `<path transform="rotate(${a})" d="M0,0Q14,-10 34,-4Q20,-2 14,4Q24,6 30,14Q16,10 6,6Z" fill="${c}"/>`;
    return `<path d="M-4,0Q-2,-40 6,-80L12,-80Q6,-40 4,0Z" fill="${tr}"/>${[-12, -26, -40, -54, -68].map((y) => `<path d="M${r(-3 + (-y) * 0.1)},${y}h${r(7 + (-y) * 0.01)}" stroke="${td}" stroke-width="1.2"/>`).join('')}<g transform="translate(9,-80)">${frond(-10, lf)}${frond(30, ld)}${frond(160, lf)}${frond(200, ld)}${frond(250, lf)}${frond(-60, ld)}<circle cx="-3" cy="4" r="3.4" fill="${nut}"/><circle cx="3" cy="5" r="3.4" fill="${nut}"/></g>`;
  } },
  rainbow: { name: '彩虹', level: 6, where: 'out', layer: 'far', x: 210, y: 236, draw: (P) => {
    if (P.night) return '';
    const cs = [P.A.bgRed, P.A.props5, P.A.pet23, P.A.season8, P.A.props14, P.A.props4];
    return cs.map((c, i) => `<path d="M${-150 + i * 7},0A${150 - i * 7},${120 - i * 6} 0 0 1 ${150 - i * 7},0" fill="none" stroke="${P.sh(c, 0.55)}" stroke-width="7" opacity="${P.rain ? 0.55 : 0.4}"/>`).join('');
  } },
  hotair: { name: '熱氣球', level: 5, where: 'out', layer: 'clouds', x: 96, y: 110, draw: (P) => {
    const a = P.sh(P.A.bgRed, 0.4), b = P.sh(P.A.pet23, 0.4), c = P.sh(P.A.props14, 0.4), bk = P.sh(P.A.props11, 0.4);
    return `<g class="bob"><path d="M-22,-44C-22,-74 22,-74 22,-44C22,-28 8,-18 6,-12H-6C-8,-18 -22,-28 -22,-44Z" fill="${a}"/><path d="M-8,-70C-14,-56 -12,-26 -4,-12H4C12,-26 14,-56 8,-70Z" fill="${b}"/><path d="M-2,-71C-4,-56 -3,-26 -1,-12H1C3,-26 4,-56 2,-71Z" fill="${c}"/><path d="M-16,-58Q-10,-66 -2,-68" stroke="${P.A.white}" stroke-width="2" fill="none" opacity=".5"/><path d="M-6,-12L-5,-4M6,-12L5,-4" stroke="${bk}" stroke-width="1"/><path d="M-6,-4H6L5,4H-5Z" fill="${bk}"/></g>`;
  } },
  kite: { name: '風箏', level: 2, where: 'out', layer: 'clouds', x: 300, y: 70, draw: (P) => {
    const a = P.sh(P.A.bgSign5, 0.3), b = P.sh(P.A.pet23, 0.3), s = P.sh(P.A.white, 0.3);
    return `<g class="bob"><path d="M0,-16L12,0L0,18L-12,0Z" fill="${a}"/><path d="M0,-16L12,0L0,0Z M0,18L-12,0L0,0Z" fill="${b}"/><path d="M0,-16V18M-12,0H12" stroke="${s}" stroke-width=".8"/><path d="M0,18q6,10 0,20t2,18q6,8 -4,16" fill="none" stroke="${s}" stroke-width="1"/>${[26, 40, 54].map((y, i) => `<path d="M${i % 2 ? 2 : -2},${y}l-4,-3v6Z" fill="${i % 2 ? a : b}"/>`).join('')}<path d="M0,0Q60,60 140,170" fill="none" stroke="${s}" stroke-width=".6" opacity=".6"/></g>`;
  } },
  haystack: { name: '草堆', level: 2, where: 'out', layer: 'ground', x: 96, y: 236, draw: (P) => {
    const h = g(P, P.A.season13), hd = dk(P, P.A.season13, 0.25), hl = lt(P, P.A.season13, 0.3);
    return `<path d="M-30,0Q-32,-30 0,-38Q32,-30 30,0Z" fill="${h}" stroke="${hd}" stroke-width="1.2"/>${[-20, -10, 0, 10, 20].map((x) => `<path d="M${x},-2Q${x + 2},-18 ${r(x * 0.6)},-30" stroke="${hd}" stroke-width="1" fill="none"/>`).join('')}<path d="M-18,-26Q0,-36 16,-28" stroke="${hl}" stroke-width="2" fill="none"/><path d="M28,0q8,-2 12,0M-28,0q-6,-3 -10,0" stroke="${hd}" stroke-width="1.2"/>${snowCap(P, 'M-24,-24Q0,-46 24,-24Q0,-32 -24,-24Z')}`;
  } },
  signpost: { name: '路標', level: 1, where: 'out', layer: 'ground', x: 276, y: 234, draw: (P) => {
    const wd = g(P, P.A.bgWood), wo = dk(P, P.A.bgWood, 0.35);
    const arrow = (y: number, dir: number, c: string) => `<path d="M${dir < 0 ? 4 : -4},${y}H${dir * 22}L${dir * 28},${y + 5}L${dir * 22},${y + 10}H${dir < 0 ? 4 : -4}Z" fill="${c}" stroke="${wo}" stroke-width="1.1"/><path d="M${dir < 0 ? -2 : 2},${y + 5}H${dir * 18}" stroke="${wo}" stroke-width="1" stroke-dasharray="2 2"/>`;
    return `<rect x="-2.5" y="-62" width="5" height="62" fill="${dk(P, P.A.bgWood, 0.2)}"/>${arrow(-58, 1, wd)}${arrow(-44, -1, lt(P, P.A.bgWood, 0.2))}${arrow(-30, 1, wd)}${snowCap(P, 'M-4,-62h8v-2h-8Z')}`;
  } },
  birdhouse: { name: '鳥屋', level: 3, where: 'out', layer: 'ground', x: 108, y: 232, draw: (P) => {
    const wd = g(P, P.A.bgWoodDark), h = g(P, P.A.props13), hd = dk(P, P.A.props13, 0.3), rf = g(P, P.A.props14);
    return `<rect x="-2" y="-58" width="4" height="58" fill="${wd}"/><path d="M-12,-58V-80H12V-58Z" fill="${h}" stroke="${hd}" stroke-width="1.2"/><path d="M-16,-78L0,-92L16,-78Z" fill="${rf}" stroke="${dk(P, P.A.props14, 0.3)}" stroke-width="1.2"/><circle cy="-70" r="4" fill="${P.A.bgShade}"/><path d="M-4,-62h8" stroke="${hd}" stroke-width="2" stroke-linecap="round"/>${P.night ? '' : `<g transform="translate(10,-94)"><ellipse rx="4.5" ry="3.4" fill="${g(P, P.A.pet12)}"/><circle cx="3" cy="-2" r="2.4" fill="${g(P, P.A.pet12)}"/><path d="M5,-2l3,1l-3,1Z" fill="${g(P, P.A.pet10)}"/><circle cx="3.6" cy="-2.4" r=".6" fill="${P.A.ink}"/></g>`}${snowCap(P, 'M-16,-78L0,-92L16,-78L12,-78L0,-88L-12,-78Z')}`;
  } },
  garden: { name: '菜園', level: 3, where: 'out', layer: 'ground', x: 310, y: 240, draw: (P) => {
    const so = g(P, P.A.bgWoodDark), wd = g(P, P.A.bgWood), lf = g(P, P.A.season8), lfl = g(P, P.A.season3);
    const veg = (x: number, i: number) => i % 3 === 0 ? `<path d="M${x},-8q-6,-10 0,-14q6,4 0,14Z" fill="${lf}"/><path d="M${x},-6l-2,6h4Z" fill="${g(P, P.A.season17)}"/>` : i % 3 === 1 ? `<circle cx="${x}" cy="-8" r="6" fill="${lfl}"/><path d="M${x - 4},-9q4,-3 8,0" stroke="${lf}" stroke-width="1" fill="none"/>` : `<path d="M${x},-4V-14" stroke="${lf}" stroke-width="1.4"/><circle cx="${x}" cy="-15" r="3" fill="${g(P, P.A.bgRed)}"/><circle cx="${x + 3}" cy="-10" r="2.4" fill="${g(P, P.A.bgRed)}"/>`;
    return `<path d="M-46,0L-40,-8H40L46,0Z" fill="${so}"/><rect x="-48" y="-2" width="96" height="6" fill="${wd}" stroke="${dk(P, P.A.bgWood, 0.3)}" stroke-width="1"/>${P.winter ? '' : [-34, -20, -6, 8, 22, 36].map(veg).join('')}<path d="M48,4V-20" stroke="${wd}" stroke-width="2"/><rect x="40" y="-30" width="16" height="10" rx="1" fill="${P.A.white}" stroke="${dk(P, P.A.bgWood, 0.3)}" stroke-width="1"/><path d="M43,-25h10" stroke="${g(P, P.A.season8)}" stroke-width="1.2"/>`;
  } },
  pond: { name: '小池塘', level: 4, where: 'out', layer: 'ground', x: 96, y: 246, draw: (P) => {
    const ed = g(P, P.A.bgCurb), wa = P.winter || P.snow ? lt(P, P.A.bgSnowShade, 0.2) : g(P, P.A.props10), wl = lt(P, P.A.props10, 0.5), pad = g(P, P.A.season8);
    return `<ellipse rx="46" ry="11" fill="${ed}"/><ellipse cy="-1" rx="40" ry="8" fill="${wa}"/><path d="M-24,-2q8,-2 16,0M6,1q8,-2 14,0" stroke="${wl}" stroke-width="1.2" fill="none"/>${P.winter ? '' : `<path d="M-16,-1a6,2.4 0 1 1 1,1Z" fill="${pad}"/><path d="M14,-3a5,2 0 1 1 1,1Z" fill="${pad}"/><circle cx="16" cy="-5" r="2.2" fill="${g(P, P.A.bgPetal)}"/>`}${[-40, -30, 38, 44].map((x, i) => `<ellipse cx="${x}" cy="${i % 2 ? 3 : -2}" rx="5" ry="3" fill="${dk(P, P.A.bgCurb, 0.15)}"/>`).join('')}<path d="M36,-2V-20M40,-2V-16" stroke="${g(P, P.A.season11)}" stroke-width="1.6"/><ellipse cx="36" cy="-22" rx="1.6" ry="4" fill="${g(P, P.A.bgWoodDark)}"/>`;
  } },
  stonelamp: { name: '石燈籠', level: 5, where: 'out', layer: 'ground', x: 40, y: 234, draw: (P) => {
    const s = g(P, P.A.bgCurb), sd = dk(P, P.A.bgCurb, 0.25), sl = lt(P, P.A.bgCurb, 0.25);
    return `<path d="M-10,0H10L8,-6H-8Z" fill="${sd}"/><rect x="-4" y="-26" width="8" height="20" fill="${s}"/><path d="M-12,-26H12L10,-30H-10Z" fill="${sl}"/><rect x="-8" y="-44" width="16" height="14" fill="${s}" stroke="${sd}" stroke-width="1"/><rect x="-4" y="-41" width="8" height="8" fill="${P.night ? P.A.bgLampOn : P.A.bgShade}"/><path d="M-16,-44L0,-54L16,-44Z" fill="${sl}" stroke="${sd}" stroke-width="1"/><circle cy="-56" r="2.6" fill="${s}"/>${P.night ? `<circle cy="-37" r="16" fill="${P.A.bgLampGlow}" opacity=".3"/>` : ''}${snowCap(P, 'M-16,-44L0,-54L16,-44L10,-44L0,-50L-10,-44Z')}`;
  } },
  snowman: { name: '雪人', level: 3, where: 'out', layer: 'ground', x: 280, y: 236, draw: (P) => {
    const sw = P.A.bgSnow, ss = P.A.bgSnowShade;
    return `<ellipse cy="-1" rx="20" ry="4" fill="${ss}"/><circle cy="-16" r="16" fill="${sw}" stroke="${ss}" stroke-width="1.2"/><circle cy="-40" r="11" fill="${sw}" stroke="${ss}" stroke-width="1.2"/><path d="M-10,-30q10,6 20,0l2,4q-12,6 -24,0Z" fill="${g(P, P.A.bgCurtain)}"/><path d="M6,-28l3,10l3,-1l-2,-9Z" fill="${g(P, P.A.bgCurtain)}"/><circle cx="-4" cy="-43" r="1.4" fill="${P.A.ink}"/><circle cx="4" cy="-43" r="1.4" fill="${P.A.ink}"/><path d="M0,-40l8,2l-8,1Z" fill="${g(P, P.A.season17)}"/>${[-20, -14, -8].map((y) => `<circle cy="${y}" r="1.4" fill="${P.A.ink}"/>`).join('')}<path d="M-14,-20L-28,-30M14,-20L28,-32" stroke="${g(P, P.A.bgWoodDark)}" stroke-width="1.6" stroke-linecap="round"/><rect x="-7" y="-58" width="14" height="8" fill="${P.A.ink}"/><rect x="-10" y="-51" width="20" height="2.4" fill="${P.A.ink}"/>`;
  } },
  bridge: { name: '小橋流水', level: 6, where: 'out', layer: 'ground', x: 200, y: 248, draw: (P) => {
    const wa = P.winter ? lt(P, P.A.bgSnowShade, 0.2) : g(P, P.A.props10), wl = lt(P, P.A.props10, 0.55), wd = g(P, P.A.bgWood), wo = dk(P, P.A.bgWood, 0.35), rl = g(P, P.A.bgRed);
    return `<path d="M-200,-6Q-100,-12 0,-6T200,-6V8Q100,2 0,8T-200,8Z" fill="${wa}"/>${[-150, -60, 50, 140].map((x) => `<path class="wave" d="M${x},0h18" stroke="${wl}" stroke-width="1.4" stroke-linecap="round"/>`).join('')}<path d="M-44,4Q0,-26 44,4" fill="none" stroke="${wo}" stroke-width="8"/><path d="M-44,4Q0,-26 44,4" fill="none" stroke="${wd}" stroke-width="5.6"/>${[-30, -15, 0, 15, 30].map((x) => `<path d="M${x},${r(-11 + Math.abs(x) * 0.33)}V${r(-27 + Math.abs(x) * 0.33)}" stroke="${rl}" stroke-width="2.4"/>`).join('')}<path d="M-34,-12Q0,-38 34,-12" fill="none" stroke="${rl}" stroke-width="2.6"/>${snowCap(P, 'M-34,-14Q0,-40 34,-14Q0,-36 -34,-14Z')}`;
  } },
  hedge: { name: '樹籬', level: 2, where: 'out', layer: 'ground', x: 200, y: 234, draw: (P) => {
    const c = g(P, P.A.season10), cl = lt(P, P.A.season10, 0.2), cd = dk(P, P.A.season10, 0.2);
    let h = `<rect x="-200" y="-22" width="400" height="22" fill="${cd}"/>`;
    for (let x = -196; x < 200; x += 14) h += `<circle cx="${x}" cy="-22" r="9" fill="${c}"/><circle cx="${x - 3}" cy="-25" r="4" fill="${cl}"/>`;
    return h + (P.snow || P.winter ? `<rect x="-200" y="-32" width="400" height="5" rx="2" fill="${P.A.bgSnow}"/>` : '');
  } },
  arch: { name: '花拱門', level: 5, where: 'out', layer: 'ground', x: 120, y: 234, draw: (P) => {
    const wd = g(P, P.A.white), wo = dk(P, P.A.bgCurb, 0.1), lf = g(P, P.A.season10), fl = [g(P, P.A.bgPetal), g(P, P.A.pet23), g(P, P.A.bgSign5), P.A.white];
    const path = 'M-30,0V-50A30,30 0 0 1 30,-50V0';
    let h = `<path d="${path}" fill="none" stroke="${wo}" stroke-width="7"/><path d="${path}" fill="none" stroke="${wd}" stroke-width="5"/>`;
    for (let i = 0; i <= 16; i++) { const tt = i / 16, a = Math.PI * tt; const [x, y] = tt < 0.3 ? [-30, -tt / 0.3 * 50] : tt > 0.7 ? [30, -(1 - tt) / 0.3 * 50] : [-Math.cos((tt - 0.3) / 0.4 * Math.PI) * 30, -50 - Math.sin((tt - 0.3) / 0.4 * Math.PI) * 30]; void a; h += `<circle cx="${r(x + (i % 2 ? 3 : -3))}" cy="${r(y)}" r="5" fill="${lf}"/>${P.winter ? '' : `<circle cx="${r(x)}" cy="${r(y - 2)}" r="2.6" fill="${fl[i % 4]}"/>`}`; }
    return h + snowCap(P, 'M-28,-60A30,30 0 0 1 28,-60A28,26 0 0 0 -28,-60Z');
  } },
  phonebooth: { name: '電話亭', level: 6, where: 'out', layer: 'ground', x: 370, y: 234, draw: (P) => {
    const c = g(P, P.A.bgRed), cd = dk(P, P.A.bgRed, 0.3), gl = P.night ? P.A.bgWinLit : g(P, P.A.bgGlass);
    return `<rect x="-14" y="-74" width="28" height="74" rx="2" fill="${c}" stroke="${cd}" stroke-width="1.2"/><path d="M-16,-74Q0,-82 16,-74Z" fill="${cd}"/><rect x="-10" y="-62" width="20" height="54" fill="${gl}"/>${[-44, -26].map((y) => `<path d="M-10,${y}H10" stroke="${c}" stroke-width="2"/>`).join('')}<path d="M0,-62V-8" stroke="${c}" stroke-width="2"/><rect x="-8" y="-71" width="16" height="5" fill="${P.A.white}"/><path d="M-5,-68.5h10" stroke="${c}" stroke-width="1.2"/>${snowCap(P, 'M-16,-74Q0,-84 16,-74Q0,-79 -16,-74Z')}`;
  } },
  busstop: { name: '公車站牌', level: 4, where: 'out', layer: 'ground', x: 30, y: 234, draw: (P) => {
    const p = g(P, P.A.bgPole), sg = g(P, P.A.bgSign2), sd = dk(P, P.A.bgSign2, 0.3);
    return `<rect x="-2" y="-74" width="4" height="74" fill="${p}"/><circle cy="-78" r="11" fill="${sg}" stroke="${sd}" stroke-width="1.4"/><rect x="-6" y="-83" width="12" height="9" rx="2" fill="${P.A.white}"/><path d="M-6,-78h12" stroke="${sg}" stroke-width="1"/><circle cx="-3" cy="-73.5" r="1.2" fill="${P.A.white}"/><circle cx="3" cy="-73.5" r="1.2" fill="${P.A.white}"/><rect x="-9" y="-62" width="18" height="24" rx="1.5" fill="${P.A.white}" stroke="${dk(P, P.A.white, 0.3)}" stroke-width="1"/>${[-57, -52, -47, -42].map((y) => `<path d="M-6,${y}h12" stroke="${dk(P, P.A.white, 0.4)}" stroke-width="1"/>`).join('')}${snowCap(P, 'M-11,-86a11,4 0 0 1 22,0Z')}`;
  } },
  vending: { name: '販賣機', level: 5, where: 'out', layer: 'ground', x: 148, y: 234, draw: (P) => {
    const c = g(P, P.A.bgSign2), cd = dk(P, P.A.bgSign2, 0.3), lit = P.night ? P.A.bgShopCool : g(P, P.A.bgShopCool);
    const cans = [P.A.bgSign1, P.A.bgSign3, P.A.bgSign4, P.A.bgSign5, P.A.bgSign6, P.A.white];
    return `<rect x="-20" y="-70" width="40" height="70" rx="3" fill="${c}" stroke="${cd}" stroke-width="1.2"/><rect x="-16" y="-64" width="24" height="40" rx="1.5" fill="${lit}"/>${[-58, -45, -32].map((y, k) => cans.slice(0, 4).map((cc, i) => `<rect x="${-14 + i * 5.5}" y="${y}" width="4" height="8" rx="1" fill="${g(P, cans[(i + k) % 6])}"/>`).join('') + `<path d="M-16,${y + 9}h24" stroke="${dk(P, P.A.bgShopCool, 0.2)}" stroke-width="1"/>`).join('')}<rect x="11" y="-60" width="6" height="12" rx="1" fill="${dk(P, P.A.bgSign2, 0.4)}"/><circle cx="14" cy="-42" r="1.6" fill="${g(P, P.A.pet23)}"/><rect x="-14" y="-16" width="20" height="8" rx="1.5" fill="${P.A.bgShade}"/>${P.night ? `<rect x="-26" y="-74" width="52" height="80" rx="6" fill="${P.A.bgShopCool}" opacity=".12"/>` : ''}`;
  } },
  bunting: { name: '彩旗', level: 1, where: 'any', layer: 'ground', x: 200, y: 160, draw: (P) => {
    const cs = [P.A.bgSign1, P.A.bgSign3, P.A.bgSign4, P.A.bgSign2, P.A.bgSign5];
    let h = `<path d="M-200,-10Q-100,10 0,-10T200,-10" fill="none" stroke="${g(P, P.A.bgCurb)}" stroke-width="1"/>`;
    for (let i = 0; i < 20; i++) { const x = -190 + i * 20, y = -10 + Math.sin(((x + 200) / 200) * Math.PI) * 10 * (i < 10 ? 1 : -1) * -1; h += `<path d="M${x - 6},${r(y)}L${x + 6},${r(y)}L${x},${r(y + 14)}Z" fill="${g(P, cs[i % 5])}"/>`; }
    return h;
  } },
  stringlights: { name: '燈串', level: 3, where: 'any', layer: 'ground', x: 200, y: 140, draw: (P) => {
    const cs = [P.A.bgLampOn, P.A.bgSign5, P.A.bgWinLit, P.A.bgSign4];
    let h = `<path d="M-200,0Q-100,24 0,0T200,0" fill="none" stroke="${g(P, P.A.bgPole)}" stroke-width="1"/>`;
    for (let i = 0; i < 24; i++) { const x = -195 + i * 17, f = ((x + 200) % 200) / 200, y = Math.sin(f * Math.PI) * 12 * (x < 0 ? 1 : -1); h += `<circle${P.night ? ` class="tw" style="animation-delay:${r((i % 5) * 0.4)}s"` : ''} cx="${x}" cy="${r(y + 4)}" r="${P.night ? 3 : 2.4}" fill="${P.night ? cs[i % 4] : g(P, mix(cs[i % 4], P.A.white, 0.3))}"/>${P.night ? `<circle cx="${x}" cy="${r(y + 4)}" r="7" fill="${cs[i % 4]}" opacity=".2"/>` : ''}`; }
    return h;
  } },
  painting: { name: '掛畫', level: 2, where: 'in', layer: 'mid', x: 72, y: 130, draw: (P) => {
    const fr = g(P, P.A.bgShelf), fo = dk(P, P.A.bgShelf, 0.3), sky = g(P, P.A.bgDaySky1), hill = g(P, P.A.season8), sun = g(P, P.A.pet23);
    return `<path d="M0,-58L-14,-44M0,-58L14,-44" stroke="${fo}" stroke-width="1"/><rect x="-28" y="-44" width="56" height="40" fill="${fr}" stroke="${fo}" stroke-width="1.2"/><rect x="-23" y="-39" width="46" height="30" fill="${sky}"/><path d="M-23,-9V-20Q-10,-30 0,-20T23,-22V-9Z" fill="${hill}"/><circle cx="12" cy="-31" r="4" fill="${sun}"/><path d="M-14,-30q4,-3 8,0" stroke="${P.A.white}" stroke-width="2" fill="none"/>`;
  } },
  wallclock: { name: '掛鐘', level: 3, where: 'in', layer: 'mid', x: 340, y: 100, draw: (P) => {
    const c = g(P, P.A.bgShelf), cd = dk(P, P.A.bgShelf, 0.3);
    return `<circle cy="-16" r="16" fill="${c}" stroke="${cd}" stroke-width="1.2"/><circle cy="-16" r="12.5" fill="${P.A.white}"/>${Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6; return `<circle cx="${r(Math.sin(a) * 10)}" cy="${r(-16 - Math.cos(a) * 10)}" r="${i % 3 ? 0.6 : 1.1}" fill="${P.A.ink}"/>`; }).join('')}<path d="M0,-16V-24M0,-16L6,-13" stroke="${P.A.ink}" stroke-width="1.4" stroke-linecap="round"/><circle cy="-16" r="1.2" fill="${g(P, P.A.bgRed)}"/>`;
  } },
  photos: { name: '相框牆', level: 4, where: 'in', layer: 'mid', x: 350, y: 168, draw: (P) => {
    const fr = [g(P, P.A.white), g(P, P.A.bgShelf), g(P, P.A.bgSign3)], ph = [g(P, P.A.bgSign5), g(P, P.A.props15), g(P, P.A.season3)];
    return [[-22, -26, 16, 20], [0, -34, 18, 14], [2, -16, 14, 14], [22, -28, 14, 18]].map(([x, y, w, h], i) => `<rect x="${x - w / 2}" y="${y}" width="${w}" height="${h}" fill="${fr[i % 3]}" stroke="${dk(P, P.A.bgShelf, 0.3)}" stroke-width="1"/><rect x="${x - w / 2 + 2.5}" y="${y + 2.5}" width="${w - 5}" height="${h - 5}" fill="${ph[i % 3]}"/><circle cx="${x}" cy="${y + h * 0.4}" r="${r(Math.min(w, h) * 0.16)}" fill="${P.A.white}" opacity=".7"/>`).join('');
  } },
};

/** 背景裝置的選項（名稱與解鎖等級），順序即畫面上的順序 */
export const PET_BG_DECOR_OPTIONS = [
  ['windmill', '風車', 3], ['fountain', '噴水池', 4], ['scarecrow', '稻草人', 2], ['well', '水井', 3], ['bamboo', '竹林', 4], ['sunflower', '向日葵', 2],
  ['cherrytree', '櫻花樹', 5], ['pinetree', '松樹', 3], ['palm', '椰子樹', 4], ['rainbow', '彩虹', 6], ['hotair', '熱氣球', 5], ['kite', '風箏', 2],
  ['haystack', '草堆', 2], ['signpost', '路標', 1], ['birdhouse', '鳥屋', 3], ['garden', '菜園', 3], ['pond', '小池塘', 4], ['stonelamp', '石燈籠', 5],
  ['snowman', '雪人', 3], ['bridge', '小橋流水', 6], ['hedge', '樹籬', 2], ['arch', '花拱門', 5], ['phonebooth', '電話亭', 6], ['busstop', '公車站牌', 4],
  ['vending', '販賣機', 5], ['bunting', '彩旗', 1], ['stringlights', '燈串', 3], ['painting', '掛畫', 2], ['wallclock', '掛鐘', 3], ['photos', '相框牆', 4],
] as const;
export type PetBgDecor = (typeof PET_BG_DECOR_OPTIONS)[number][0];
export const PET_BG_DECOR: Readonly<Record<string, Readonly<BgDef>>> = BG;
/** 背景裝置在這個場景會不會出現（室外限定、室內限定） */
export const petBgDecorShown = (k: string, indoor: boolean) => { const d = BG[k]; return !!d && (d.where === 'any' || (d.where === 'in') === indoor); };
/** 掛在牆上的裝飾（室內限定）：可以左右移動（其他背景裝置位置固定） */
export const PET_WALL_DECOR = ['painting', 'wallclock', 'photos'] as const;
export const PET_WALL_DECOR_X: Readonly<Record<string, number>> = Object.fromEntries(PET_WALL_DECOR.map((k) => [k, BG[k].x]));
/** 把場景裡選到的背景裝置畫進各層；X＝牆上裝飾玩家擺的位置（沒擺用預設） */
export function petBgDecorLayers(props: readonly string[], P: PetBgCtx, X?: (k: string) => number | undefined): Partial<Record<PetBgLayer, string>> {
  const out: Partial<Record<PetBgLayer, string>> = {};
  for (const [k] of PET_BG_DECOR_OPTIONS) {
    if (!props.includes(k) || !petBgDecorShown(k, P.indoor)) continue;
    const d = BG[k], x = (PET_WALL_DECOR as readonly string[]).includes(k) ? X?.(k) ?? d.x : d.x;
    out[d.layer] = (out[d.layer] ?? '') + `<g transform="translate(${x},${d.y})">${d.draw(P)}</g>`;
  }
  return out;
}

// ── 傢俱 ─────────────────────────────────────────────────

export interface PetFurnCtx { A: Art; night: boolean }
interface FurnDef { name: string; level: number; x: number; y: number; draw: (P: PetFurnCtx) => string }
const D = (c: string, f: number, A: Art) => mix(c, A.black, f);
const L = (c: string, f: number, A: Art) => mix(c, A.white, f);
const shadow = (A: Art, rx: number, cy = 2) => `<ellipse cy="${cy}" rx="${rx}" ry="${r(rx * 0.12 + 2)}" fill="${A.black}" opacity=".12"/>`;
const ol = (A: Art, c: string, w = 1.3) => `stroke="${D(c, 0.35, A)}" stroke-width="${w}"`;

const FURN: Record<string, FurnDef> = {
  doghouse: { name: '狗屋', level: 2, x: 330, y: 254, draw: ({ A }) => `${shadow(A, 40)}<path d="M-34,0V-40H34V0Z" fill="${A.props12}" ${ol(A, A.props12)}/>${[-30, -20, -10].map((y) => `<path d="M-34,${y}H34" stroke="${D(A.props12, 0.2, A)}" stroke-width="1"/>`).join('')}<path d="M-40,-38L0,-70L40,-38Z" fill="${A.bgRed}" ${ol(A, A.bgRed)} stroke-linejoin="round"/><path d="M-30,-42L0,-64L4,-61L-24,-40Z" fill="${A.white}" opacity=".25"/><path d="M-14,0V-20A14,14 0 0 1 14,-20V0Z" fill="${A.bgShade}"/><rect x="-12" y="-58" width="24" height="9" rx="2" fill="${A.white}" ${ol(A, A.white, 1)}/><path d="M-6,-53.5q3,-3 6,0q3,-3 6,0" stroke="${A.bgRed}" stroke-width="1.4" fill="none"/>` },
  scratcher: { name: '貓抓板', level: 1, x: 292, y: 258, draw: ({ A }) => `${shadow(A, 30)}<path d="M-30,0L-22,-12H28L30,0Z" fill="${A.props8}" ${ol(A, A.props8)}/>${Array.from({ length: 12 }, (_, i) => `<path d="M${-24 + i * 4.4},-11V-1" stroke="${D(A.props8, 0.25, A)}" stroke-width="1"/>`).join('')}<path d="M-22,-12H28" stroke="${L(A.props8, 0.4, A)}" stroke-width="1.4"/><circle cx="24" cy="-18" r="5" fill="${A.ball4}"/><path d="M24,-13V-6" stroke="${A.ball5}" stroke-width="1"/>` },
  feeder: { name: '自動餵食器', level: 3, x: 362, y: 254, draw: ({ A }) => `${shadow(A, 18)}<rect x="-14" y="-40" width="28" height="40" rx="6" fill="${A.white}" ${ol(A, A.props2)}/><rect x="-10" y="-36" width="20" height="16" rx="3" fill="${A.bgGlass}"/><path d="M-10,-26H10V-20H-10Z" fill="${A.props11}" opacity=".8"/>${[-6, 0, 5].map((x) => `<circle cx="${x}" cy="-24" r="1.6" fill="${A.props12}"/>`).join('')}<path d="M-16,0Q-16,-10 0,-10Q16,-10 16,0Z" fill="${A.props14}"/><circle cx="8" cy="-14" r="1.6" fill="${A.season8}"/>` },
  waterer: { name: '飲水機', level: 2, x: 300, y: 256, draw: ({ A }) => `${shadow(A, 18)}<ellipse cy="-2" rx="18" ry="5" fill="${A.props15}" ${ol(A, A.props15)}/><path d="M-12,-2V-16Q0,-24 12,-16V-2Z" fill="${A.white}" ${ol(A, A.props2)}/><ellipse cy="-16" rx="12" ry="4" fill="${A.props10}"/><g class="bob"><path d="M0,-17Q-1,-26 0,-30Q1,-26 0,-17" stroke="${L(A.props10, 0.5, A)}" stroke-width="2" fill="none"/></g><path d="M-8,-8q8,3 16,0" stroke="${A.props10}" stroke-width="1" fill="none"/>` },
  desk: { name: '書桌', level: 4, x: 64, y: 252, draw: ({ A }) => `${shadow(A, 40)}<rect x="-38" y="-40" width="76" height="6" rx="1.5" fill="${A.props12}" ${ol(A, A.props12)}/><path d="M-34,-34V0M34,-34V0" stroke="${D(A.props12, 0.2, A)}" stroke-width="4"/><rect x="8" y="-34" width="24" height="22" fill="${A.props13}" ${ol(A, A.props13)}/><path d="M12,-23h16" stroke="${D(A.props13, 0.3, A)}" stroke-width="1"/><circle cx="20" cy="-28" r="1.2" fill="${A.props9}"/><path d="M-30,-40V-58" stroke="${A.props1}" stroke-width="2"/><path d="M-30,-58L-18,-54" stroke="${A.props1}" stroke-width="2"/><path d="M-22,-58L-12,-50L-20,-46Z" fill="${A.props3}"/>${[[-4, A.bgSign1], [0, A.bgSign2], [4, A.bgSign4]].map(([x, c]) => `<rect x="${x}" y="-52" width="3.4" height="12" fill="${c}"/>`).join('')}` },
  /* 椅背比坐著的寵物高，寵物坐上去還看得到椅背頂 */
  chair: { name: '椅子', level: 1, x: 110, y: 254, draw: ({ A }) => `${shadow(A, 18)}<path d="M-12,0V-22M12,0V-22M-13,-22V-80M13,-22V-80" stroke="${A.props9}" stroke-width="3.4" stroke-linecap="round"/><path d="M-13,-62H13M-13,-50H13" stroke="${A.props9}" stroke-width="2.4"/><path d="M-16,-78Q0,-88 16,-78V-71Q0,-79 -16,-71Z" fill="${A.props12}" ${ol(A, A.props12)}/><rect x="-16" y="-25" width="32" height="6" rx="2" fill="${A.props12}" ${ol(A, A.props12)}/><path d="M-14,-29Q0,-33 14,-29V-25H-14Z" fill="${A.props4}"/>` },
  table: { name: '小圓桌', level: 2, x: 345, y: 254, draw: ({ A }) => `${shadow(A, 30)}<path d="M0,-30V-2M-14,0H14" stroke="${A.props9}" stroke-width="3.4" stroke-linecap="round"/><ellipse cy="-31" rx="30" ry="7" fill="${A.props12}" ${ol(A, A.props12)}/><path d="M-24,-30Q0,-24 24,-30" stroke="${A.white}" stroke-width="1" fill="none" opacity=".4"/><path d="M-4,-38H6V-33H-4Z" fill="${A.white}" ${ol(A, A.white, 1)}/><path d="M6,-37q4,0 3,3" stroke="${D(A.white, 0.3, A)}" stroke-width="1" fill="none"/><path d="M-14,-36q2,-6 6,-2q-1,4 -6,2Z" fill="${A.bgPetal}"/>` },
  floorlamp: { name: '立燈', level: 3, x: 22, y: 252, draw: ({ A, night }) => `${shadow(A, 14)}${night ? `<ellipse cy="-70" rx="30" ry="26" fill="${A.bgLampGlow}" opacity=".3"/>` : ''}<path d="M-10,0H10L6,-4H-6Z" fill="${A.props1}"/><path d="M0,-4V-64" stroke="${A.props1}" stroke-width="2.4"/><path d="M-14,-64H14L9,-84H-9Z" fill="${night ? A.bgLampOn : A.bgLampOff}" ${ol(A, A.bgLampOff, 1.1)}/><path d="M-12,-68H12" stroke="${A.props16}" stroke-width="1.2" opacity=".6"/><ellipse class="glow" cy="-70" rx="30" ry="26" fill="${A.bgLampGlow}" opacity="0"/><g class="cord" style="transform-box:view-box;transform-origin:8px -66px"><path d="M8,-66V-48" stroke="${A.props1}" stroke-width=".8"/><circle cx="8" cy="-46.5" r="1.8" fill="${A.props3}"/></g>` },
  tv: { name: '電視', level: 5, x: 260, y: 254, draw: ({ A, night }) => `${shadow(A, 34)}<rect x="-32" y="-20" width="64" height="20" rx="2" fill="${A.props9}" ${ol(A, A.props9)}/><path d="M-30,-10H30" stroke="${D(A.props9, 0.25, A)}" stroke-width="1"/><rect x="-28" y="-62" width="56" height="38" rx="3" fill="${A.props1}"/><rect x="-25" y="-59" width="50" height="32" rx="1.5" fill="${night ? A.props15 : A.bgWinDim}"/>${night ? `<path d="M-18,-36L-6,-48L4,-40L14,-50L20,-36Z" fill="${A.season3}" opacity=".8"/><circle cx="14" cy="-52" r="3" fill="${A.pet11}"/>` : `<path d="M-22,-56L-6,-40" stroke="${A.white}" stroke-width="4" opacity=".12"/>`}<path d="M-4,-24h8l2,4h-12Z" fill="${A.props1}"/>` },
  fridge: { name: '小冰箱', level: 4, x: 30, y: 252, draw: ({ A }) => `${shadow(A, 18)}<rect x="-16" y="-62" width="32" height="62" rx="4" fill="${A.props2}" ${ol(A, A.props2)}/><path d="M-16,-38H16" stroke="${D(A.props2, 0.3, A)}" stroke-width="1.2"/><path d="M11,-56V-46M11,-32V-20" stroke="${A.props1}" stroke-width="2.2" stroke-linecap="round"/><circle cx="-6" cy="-50" r="3" fill="${A.bgSign1}"/><rect x="-10" y="-30" width="9" height="7" fill="${A.bgSign3}" transform="rotate(-8 -6 -26)"/><path d="M-12,-58V-42" stroke="${A.white}" stroke-width="1.6" opacity=".7"/>` },
  bathtub: { name: '浴缸', level: 6, x: 120, y: 256, draw: ({ A }) => `${shadow(A, 44)}<path d="M-40,-26H40Q40,0 24,0H-24Q-40,0 -40,-26Z" fill="${A.white}" ${ol(A, A.props2)}/><path d="M-34,-2l-4,6M34,-2l4,6" stroke="${A.props3}" stroke-width="3" stroke-linecap="round"/><path d="M-42,-26H42" stroke="${A.props2}" stroke-width="3" stroke-linecap="round"/>${[[-24, -30, 7], [-12, -33, 9], [4, -31, 8], [18, -34, 6], [28, -30, 5]].map(([x, y, rr]) => `<circle cx="${x}" cy="${y}" r="${rr}" fill="${A.fx4}" stroke="${A.fx5}" stroke-width=".8"/>`).join('')}<path d="M34,-26V-44Q34,-50 26,-50" stroke="${A.props1}" stroke-width="2.4" fill="none"/><g transform="translate(-30,-40)"><ellipse rx="5" ry="3.4" fill="${A.pet10}"/><circle cx="3" cy="-3" r="2.6" fill="${A.pet10}"/><path d="M5,-3l3,1l-3,1Z" fill="${A.props5}"/></g>` },
  wardrobe: { name: '衣櫃', level: 5, x: 50, y: 252, draw: ({ A }) => `${shadow(A, 30)}<rect x="-28" y="-90" width="56" height="88" rx="3" fill="${A.props13}" ${ol(A, A.props13)}/><rect x="-26" y="-86" width="25" height="78" fill="${D(A.props13, 0.55, A)}"/><path d="M-24,-80H-3" stroke="${A.props1}" stroke-width="1.2"/>${[[-20, A.pet20], [-13, A.props15], [-7, A.props3]].map(([x, c]) => `<path d="M${x},-80v3l-5,4v18h10v-18l-5,-4" fill="${c}" stroke="${D(c as string, 0.3, A)}" stroke-width=".8"/>`).join('')}<path d="M0,-86V-6" stroke="${D(A.props13, 0.3, A)}" stroke-width="1.2"/><g class="door" style="transform-box:fill-box;transform-origin:left center"><rect x="-26" y="-86" width="25" height="78" fill="${A.props13}"/><rect x="-24" y="-84" width="21" height="72" rx="2" fill="none" stroke="${D(A.props13, 0.18, A)}" stroke-width="1"/><circle cx="-4" cy="-46" r="1.8" fill="${A.props3}"/></g><rect x="3" y="-84" width="21" height="72" rx="2" fill="none" stroke="${D(A.props13, 0.18, A)}" stroke-width="1"/><circle cx="4" cy="-46" r="1.8" fill="${A.props3}"/><path d="M-26,-2V4M26,-2V4" stroke="${A.props9}" stroke-width="3"/><path d="M-30,-90H30" stroke="${D(A.props13, 0.25, A)}" stroke-width="3" stroke-linecap="round"/>` },
  rocker: { name: '搖椅', level: 4, x: 90, y: 254, draw: ({ A }) => `${shadow(A, 28)}<path d="M-30,-4Q0,8 30,-4" stroke="${A.props9}" stroke-width="3.4" fill="none" stroke-linecap="round"/><path d="M-16,1V-24M16,1V-24" stroke="${A.props9}" stroke-width="3" stroke-linecap="round"/><g transform="rotate(-12 -16 -26)"><rect x="-21" y="-70" width="10" height="46" rx="3" fill="${A.props9}"/><rect x="-19" y="-66" width="6" height="38" rx="2" fill="${A.props6}"/>${[-58, -48, -38].map((y) => `<path d="M-19,${y}h6" stroke="${D(A.props6, 0.2, A)}" stroke-width="1"/>`).join('')}</g><rect x="-20" y="-28" width="40" height="6" rx="2" fill="${A.props9}"/><path d="M-18,-28Q0,-34 18,-28Z" fill="${A.props6}"/><path d="M14,-28V-40H20" stroke="${A.props9}" stroke-width="2.6" fill="none" stroke-linecap="round"/>` },
  beanbag: { name: '懶骨頭', level: 2, x: 290, y: 260, draw: ({ A }) => `${shadow(A, 32, 0)}<path d="M-32,0Q-36,-26 -10,-34Q10,-40 26,-26Q36,-14 30,0Z" fill="${A.props5}" ${ol(A, A.props5)}/><path d="M-14,-10Q0,-22 16,-12" stroke="${D(A.props5, 0.2, A)}" stroke-width="1.4" fill="none"/><path d="M-20,-26Q-8,-34 6,-32" stroke="${A.white}" stroke-width="2.4" fill="none" opacity=".35" stroke-linecap="round"/><circle cx="18" cy="-24" r="1.4" fill="${D(A.props5, 0.3, A)}"/>` },
  cradle: { name: '搖籃', level: 6, x: 340, y: 256, draw: ({ A }) => `${shadow(A, 32)}<path d="M-30,0Q0,10 30,0" stroke="${A.props9}" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M-22,0V-12M22,0V-12" stroke="${A.props9}" stroke-width="2.6"/><path d="M-30,-34Q-30,-8 0,-8Q30,-8 30,-34Z" fill="${A.props7}" ${ol(A, A.props7)}/>${[-20, -10, 0, 10, 20].map((x) => `<path d="M${x},${r(-10 - (1 - Math.abs(x) / 30) * 0)}V-34" stroke="${D(A.props7, 0.2, A)}" stroke-width="1"/>`).join('')}<path d="M-30,-34H30" stroke="${A.props9}" stroke-width="2.6" stroke-linecap="round"/><path d="M-18,-34Q-8,-42 4,-34Z" fill="${A.bgPetal}"/><path d="M30,-34Q34,-60 12,-62" stroke="${A.props9}" stroke-width="2" fill="none"/><path d="M12,-62Q-4,-58 -6,-44Q14,-52 30,-40Z" fill="${A.props4}" opacity=".8"/>` },
  birdcage: { name: '鳥籠', level: 5, x: 370, y: 248, draw: ({ A }) => `${shadow(A, 12, 6)}<path d="M0,4V-20" stroke="${A.props1}" stroke-width="2"/><path d="M-10,4H10" stroke="${A.props1}" stroke-width="2.4"/><path d="M-16,-20V-52Q-16,-66 0,-66Q16,-66 16,-52V-20Z" fill="${A.props3}" opacity=".12"/>${[-16, -10, -4, 2, 8, 14].map((x) => `<path d="M${x + 1},-20V-50" stroke="${A.props3}" stroke-width="1.2"/>`).join('')}<path d="M-16,-52Q-16,-66 0,-66Q16,-66 16,-52M-17,-20H17M-16,-50H16" stroke="${A.pet24}" stroke-width="2" fill="none"/><circle cy="-69" r="3" fill="none" stroke="${A.pet24}" stroke-width="1.6"/><path d="M-10,-32H10" stroke="${A.props9}" stroke-width="1.6"/><g transform="translate(0,-38)"><ellipse rx="5" ry="4" fill="${A.pet18}"/><circle cx="3" cy="-3" r="3" fill="${A.pet18}"/><path d="M5,-3l3,1l-3,1Z" fill="${A.pet10}"/><circle cx="3.8" cy="-3.6" r=".7" fill="${A.ink}"/></g>` },
  cactus: { name: '仙人掌', level: 1, x: 380, y: 252, draw: ({ A }) => `${shadow(A, 12, 2)}<path d="M-10,-14H10L8,0H-8Z" fill="${A.props16}" ${ol(A, A.props16)}/><path d="M-11,-14H11" stroke="${A.props17}" stroke-width="2.4" stroke-linecap="round"/><path d="M-5,-14V-40Q-5,-46 0,-46Q5,-46 5,-40V-14Z" fill="${A.season8}" ${ol(A, A.season8, 1.1)}/><path d="M-5,-26H-10V-34M5,-30H10V-38" stroke="${A.season8}" stroke-width="4.4" stroke-linecap="round" fill="none"/><path d="M0,-44V-16" stroke="${D(A.season8, 0.2, A)}" stroke-width=".8"/><circle cy="-48" r="3" fill="${A.bgSign5}"/>${[[-3, -36], [3, -28], [-3, -22]].map(([x, y]) => `<path d="M${x},${y}l-2,-1" stroke="${A.white}" stroke-width=".8"/>`).join('')}` },
  globe: { name: '地球儀', level: 4, x: 300, y: 252, draw: ({ A }) => `${shadow(A, 14)}<path d="M-10,0H10L6,-4H-6Z" fill="${A.props9}"/><path d="M0,-4V-12" stroke="${A.props9}" stroke-width="2.6"/><path d="M-16,-30A17,17 0 0 0 10,-14" stroke="${A.pet24}" stroke-width="2" fill="none"/><circle cy="-30" r="14" fill="${A.props14}" ${ol(A, A.props14)}/><path d="M-8,-38q4,-4 8,0q-2,6 -6,6q-4,-2 -2,-6ZM4,-28q6,-2 6,4q-4,4 -8,2Z" fill="${A.season7}"/><path d="M-14,-30H14" stroke="${L(A.props14, 0.3, A)}" stroke-width=".8"/><path d="M-6,-40q-4,4 -4,10" stroke="${A.white}" stroke-width="1.6" fill="none" opacity=".5"/>` },
  easel: { name: '畫架', level: 5, x: 300, y: 254, draw: ({ A }) => `${shadow(A, 24)}<path d="M-18,0L-4,-66M18,0L4,-66M0,-60V4" stroke="${A.props9}" stroke-width="2.6" stroke-linecap="round"/><path d="M-20,-22H20" stroke="${A.props9}" stroke-width="2.4"/><rect x="-18" y="-58" width="36" height="34" fill="${A.white}" ${ol(A, A.props2, 1.1)}/><path d="M-14,-30Q-6,-44 2,-34T14,-40V-28H-14Z" fill="${A.props10}"/><circle cx="-6" cy="-48" r="5" fill="${A.props3}"/><path d="M6,-50q4,-4 8,0" stroke="${A.bgSign5}" stroke-width="2" fill="none"/><g transform="translate(22,-12) rotate(20)"><ellipse rx="9" ry="6" fill="${A.props8}"/>${[[-4, -2, A.bgSign1], [0, -3, A.bgSign3], [4, -1, A.bgSign2]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="${c}"/>`).join('')}</g>` },
  guitar: { name: '吉他', level: 6, x: 112, y: 254, draw: ({ A }) => `${shadow(A, 46)}<g transform="translate(47,-12) scale(1.15,.75) rotate(-90)"><path d="M0,0C-14,0 -16,-14 -10,-20C-14,-26 -10,-36 0,-36C10,-36 14,-26 10,-20C16,-14 14,0 0,0Z" fill="${A.props13}" ${ol(A, A.props13)}/><circle cy="-20" r="4.4" fill="${A.props9}"/><rect x="-2.6" y="-74" width="5.2" height="40" fill="${A.props9}"/><rect x="-4" y="-82" width="8" height="10" rx="2" fill="${A.props9}"/><path d="M-1,-74V-6M1,-74V-6" stroke="${A.props2}" stroke-width=".5"/><rect x="-6" y="-9" width="12" height="3" fill="${A.props9}"/></g>` },
  drum: { name: '小鼓', level: 3, x: 118, y: 256, draw: ({ A }) => `${shadow(A, 20)}<path d="M-18,-26V-4Q0,4 18,-4V-26Z" fill="${A.bgRed}" ${ol(A, A.bgRed)}/>${Array.from({ length: 6 }, (_, i) => `<path d="M${-15 + i * 6},-25L${-12 + i * 6},-3" stroke="${A.pet24}" stroke-width="1.2"/>`).join('')}<path d="M-18,-6Q0,2 18,-6" stroke="${A.white}" stroke-width="2" fill="none"/><ellipse cy="-26" rx="18" ry="5" fill="${A.white}" ${ol(A, A.props2, 1.1)}/><path d="M30,0L19,-21" stroke="${A.props12}" stroke-width="2" stroke-linecap="round"/><circle cx="19" cy="-21" r="2" fill="${A.props12}"/><path d="M14,2.2L34,0.6" stroke="${A.props12}" stroke-width="2" stroke-linecap="round"/><circle cx="34" cy="0.6" r="2" fill="${A.props12}"/>` },
  radio: { name: '收音機', level: 2, x: 340, y: 256, draw: ({ A }) => `${shadow(A, 20)}<path d="M-10,-24L8,-40" stroke="${A.props1}" stroke-width="1.4"/><rect x="-20" y="-24" width="40" height="24" rx="5" fill="${A.props16}" ${ol(A, A.props16)}/><circle cx="-8" cy="-12" r="7.5" fill="${D(A.props16, 0.35, A)}"/>${[-2, 2].map((d) => `<circle cx="${-8 + d}" cy="${-12 + d}" r="1" fill="${A.props16}"/>`).join('')}<rect x="3" y="-19" width="13" height="7" rx="1.5" fill="${A.pet11}"/><path d="M6,-15.5h7" stroke="${A.props9}" stroke-width=".8"/><circle cx="6" cy="-6" r="2" fill="${A.props2}"/><circle cx="13" cy="-6" r="2" fill="${A.props2}"/>` },
  fan: { name: '電風扇', level: 3, x: 380, y: 254, draw: ({ A }) => `${shadow(A, 14)}<ellipse cy="-2" rx="12" ry="3.6" fill="${A.props15}"/><path d="M0,-4V-38" stroke="${A.props1}" stroke-width="3"/><circle cy="-50" r="16" fill="${A.white}" fill-opacity=".35" stroke="${A.props15}" stroke-width="1.8"/><g transform="translate(0,-50)"><g class="spin">${[0, 120, 240].map((a) => `<path transform="rotate(${a})" d="M0,0Q6,-6 2,-13Q-4,-10 0,0Z" fill="${A.props15}"/>`).join('')}</g><circle r="2.6" fill="${A.props1}"/></g>${[-12, -6, 0, 6, 12].map((x) => `<path d="M${x},-64V-36" stroke="${A.props15}" stroke-width=".6" opacity=".6"/>`).join('')}` },
  heater: { name: '暖爐', level: 4, x: 24, y: 254, draw: ({ A }) => `${shadow(A, 22)}<rect x="-20" y="-40" width="40" height="40" rx="4" fill="${A.props1}" ${ol(A, A.props1)}/><rect x="-15" y="-34" width="30" height="22" rx="2" fill="${A.props5}"/>${[-10, -4, 2, 8].map((x) => `<path d="M${x + 1},-32V-14" stroke="${A.pet10}" stroke-width="1.8"/>`).join('')}<rect x="-15" y="-34" width="30" height="22" rx="2" fill="${A.props5}" opacity=".35"/><circle cx="-10" cy="-6" r="2" fill="${A.props2}"/><circle cx="10" cy="-6" r="1.4" fill="${A.bgSign1}"/><path d="M-6,-46q-3,-4 0,-8M2,-46q-3,-4 0,-8M10,-46q-3,-4 0,-8" stroke="${A.props5}" stroke-width="1.2" fill="none" opacity=".5"/>` },
  parasol: { name: '海灘傘', level: 3, x: 350, y: 256, draw: ({ A }) => `${shadow(A, 40, 2)}<path d="M2,2L-6,-70" stroke="${A.props2}" stroke-width="2.6" stroke-linecap="round"/><g transform="rotate(-8 -6 -70)"><path d="M-46,-62A40,20 0 0 1 34,-62Z" fill="${A.white}" ${ol(A, A.props2, 1)}/>${[-38, -6, 26].map((x) => `<path d="M${x - 8},-62Q${x},${x === -6 ? -80 : -74} -6,-82Q${x + 2},-70 ${x + 8},-62Z" fill="${A.bgRed}"/>`).join('')}<path d="M-46,-62Q-38,-58 -30,-62Q-22,-58 -14,-62Q-6,-58 2,-62Q10,-58 18,-62Q26,-58 34,-62" stroke="${D(A.bgRed, 0.2, A)}" stroke-width="1.2" fill="none"/><circle cx="-6" cy="-83" r="2.4" fill="${A.props3}"/></g>` },
  picnic: { name: '野餐墊', level: 2, x: 96, y: 270, draw: ({ A }) => `<path d="M-56,-10L-44,-22H44L56,-10L48,6H-48Z" fill="${A.white}"/>${[-36, -12, 12, 36].map((x) => `<path d="M${x - 6},-22L${x - 10},6M${x + 6},-22L${x + 10},6" stroke="${A.bgRed}" stroke-width="5" opacity=".7"/>`).join('')}<path d="M-50,-16H50M-52,-4H52" stroke="${A.bgRed}" stroke-width="5" opacity=".55"/><path d="M-56,-10L-44,-22H44L56,-10L48,6H-48Z" fill="none" ${ol(A, A.bgRed, 1)}/><g transform="translate(20,-18)"><path d="M-12,0H12L10,10H-10Z" fill="${A.props12}" ${ol(A, A.props12, 1)}/><path d="M-8,0Q0,-12 8,0" stroke="${A.props9}" stroke-width="1.6" fill="none"/></g><circle cx="-24" cy="-12" r="4" fill="${A.pet20}"/><path d="M-24,-16l1,-3" stroke="${A.food5}" stroke-width="1.2"/>` },
  slide: { name: '溜滑梯', level: 6, x: 100, y: 256, draw: ({ A }) => `${shadow(A, 46)}<path d="M-36,0V-64M-20,0V-64" stroke="${A.props14}" stroke-width="3.4"/>${[-12, -24, -36, -48].map((y) => `<path d="M-36,${y}H-20" stroke="${A.props14}" stroke-width="2.4"/>`).join('')}<rect x="-40" y="-68" width="24" height="6" rx="2" fill="${A.props3}" ${ol(A, A.props3, 1.1)}/><path d="M-18,-66Q4,-60 18,-20Q26,-2 44,0L44,-8Q30,-10 24,-24Q10,-62 -18,-74Z" fill="${A.bgRed}" ${ol(A, A.bgRed)}/><path d="M-14,-68Q8,-60 20,-26" stroke="${A.white}" stroke-width="1.6" fill="none" opacity=".45"/>` },
  seesaw: { name: '翹翹板', level: 5, x: 300, y: 256, draw: ({ A }) => `${shadow(A, 44)}<path d="M-8,0L0,-16L8,0Z" fill="${A.props1}"/><g class="board" transform="rotate(-10 0 -16)"><rect x="-46" y="-20" width="92" height="6" rx="3" fill="${A.props3}" ${ol(A, A.props3, 1.1)}/><path d="M-38,-20V-30M38,-20V-30" stroke="${A.props14}" stroke-width="2.4"/><path d="M-42,-30H-34M34,-30H42" stroke="${A.props14}" stroke-width="3.4" stroke-linecap="round"/><rect x="-44" y="-24" width="14" height="5" rx="2" fill="${A.bgRed}"/><rect x="30" y="-24" width="14" height="5" rx="2" fill="${A.bgRed}"/></g>` },
  tunnel: { name: '寵物隧道', level: 3, x: 66, y: 262, draw: ({ A }) => `${shadow(A, 48, 2)}<path d="M-46,0Q-46,-34 -20,-34H24Q50,-34 50,0Z" fill="${A.props4}" ${ol(A, A.props4)}/>${[-28, -12, 4, 20, 34].map((x) => `<path d="M${x},-34Q${x - 4},-17 ${x},0" stroke="${D(A.props4, 0.2, A)}" stroke-width="1.4" fill="none"/>`).join('')}<ellipse cx="-44" cy="-16" rx="7" ry="16" fill="${A.bgShade}"/><ellipse cx="-44" cy="-16" rx="7" ry="16" fill="none" ${ol(A, A.props4, 1.6)}/><path d="M-20,-30H22" stroke="${A.white}" stroke-width="2" opacity=".3" stroke-linecap="round"/>` },
  trampoline: { name: '彈跳床', level: 7, x: 330, y: 260, draw: ({ A }) => `${shadow(A, 48, 2)}${[-40, -14, 14, 40].map((x) => `<path d="M${x},-14L${r(x * 1.06)},2" stroke="${A.props1}" stroke-width="2.6" stroke-linecap="round"/>`).join('')}<ellipse cy="-16" rx="46" ry="10" fill="${A.props14}" ${ol(A, A.props14)}/><g class="mat"><ellipse cy="-16" rx="38" ry="7" fill="${A.props1}"/><path d="M-30,-16Q0,-12 30,-16" stroke="${A.white}" stroke-width="1" opacity=".25" fill="none"/></g>${Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2; return `<path d="M${r(Math.cos(a) * 38)},${r(-16 + Math.sin(a) * 7)}L${r(Math.cos(a) * 45)},${r(-16 + Math.sin(a) * 9.6)}" stroke="${A.props2}" stroke-width="1"/>`; }).join('')}` },
};

/** 傢俱的選項（名稱與解鎖等級） */
export const PET_FURNITURE_OPTIONS = [
  ['doghouse', '狗屋', 2], ['scratcher', '貓抓板', 1], ['feeder', '自動餵食器', 3], ['waterer', '飲水機', 2], ['desk', '書桌', 4], ['chair', '椅子', 1],
  ['table', '小圓桌', 2], ['floorlamp', '立燈', 3], ['tv', '電視', 5], ['fridge', '小冰箱', 4], ['bathtub', '浴缸', 6], ['wardrobe', '衣櫃', 5],
  ['rocker', '搖椅', 4], ['beanbag', '懶骨頭', 2], ['cradle', '搖籃', 6], ['birdcage', '鳥籠', 5], ['cactus', '仙人掌', 1], ['globe', '地球儀', 4],
  ['easel', '畫架', 5], ['guitar', '吉他', 6], ['drum', '小鼓', 3], ['radio', '收音機', 2], ['fan', '電風扇', 3], ['heater', '暖爐', 4],
  ['parasol', '海灘傘', 3], ['picnic', '野餐墊', 2], ['slide', '溜滑梯', 6], ['seesaw', '翹翹板', 5], ['tunnel', '寵物隧道', 3], ['trampoline', '彈跳床', 7],
] as const;
export type PetFurniture = (typeof PET_FURNITURE_OPTIONS)[number][0];
export const PET_FURNITURE: Readonly<Record<string, Readonly<FurnDef>>> = FURN;
/** 傢俱的預設橫向位置（畫面寬 400） */
export const PET_FURNITURE_X: Readonly<Record<string, number>> = Object.fromEntries(Object.entries(FURN).map(([k, d]) => [k, d.x]));
/** 畫場景裡選到的傢俱；X＝橫向位置（玩家擺的或預設） */
export function petFurnitureSvg(props: readonly string[], X: (k: string) => number, P: PetFurnCtx): string {
  let h = '';
  for (const [k] of PET_FURNITURE_OPTIONS) if (props.includes(k)) h += `<g data-k="${k}" transform="translate(${r(X(k))},${FURN[k].y})">${FURN[k].draw(P)}</g>`;
  return h;
}
