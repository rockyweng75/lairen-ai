import { handFilter, inked } from './draw';

/**
 * 產品 logo「貓頭鷹管家」的路徑與 SVG（viewBox 0 0 100 100，內容中心約在 (50, 53)）。
 * App 內的 AppLogo 用 LOGO_PATHS；圖示檔（app/scripts/brand-assets.js）與作品集用 logoArtSvg／logoMonoSvg。
 */
export const LOGO_PATHS = {
  head: 'M16 44 C16 26 30 14 50 14 C70 14 84 26 84 44 C84 60 70 68 50 68 C30 68 16 60 16 44 Z',
  heart: 'M50 27 C43 17 22 18 22 38 C22 53 37 63 50 66 C63 63 78 53 78 38 C78 18 57 17 50 27 Z',
  body: 'M34 62 C34 76 40 88 50 88 C60 88 66 76 66 62 Z',
  feet: 'M44 87 L42 92 M44 87 L46 92 M56 87 L54 92 M56 87 L58 92',
  wings: 'M37 70 C40 74 41 80 40 84 M63 70 C60 74 59 80 60 84',
  beak: 'M46 46 L54 46 L50 56 Z',
  chain: 'M70 43 C74 50 72 56 76 62',
  bow: 'M43 65.5 L50 70 L43 74.5 Z M57 65.5 L50 70 L57 74.5 Z',
};
/** 色塊往右下錯開的距離（手繪墨線風格） */
export const LOGO_SHIFT = 2.5;

export interface LogoColors { ink: string; gold: string; white: string }
const centered = (scale: number, inner: string) => `<g transform="translate(50 50) scale(${scale}) translate(-50 -53)">${inner}</g>`;

/** 彩色 logo（透明背景）；scale 讓內容落在圖示的安全圓內。含手繪抖動濾鏡，react-native-svg 不支援，只用在圖檔 */
export function logoArtSvg(c: LogoColors, scale = 0.92, id = 'hand'): string {
  const P = LOGO_PATHS;
  return `<defs>${handFilter(id)}</defs>` + centered(scale, `<g filter="url(#${id})" fill="none" stroke="${c.ink}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round">
  <path d="${P.feet}" stroke-width="2.2"/>
  ${inked(P.body, c.gold, c.ink, 3.4, LOGO_SHIFT)}<path d="${P.wings}" stroke-width="2"/>
  ${inked(P.head, c.gold, c.ink, 3.4, LOGO_SHIFT)}
  <path d="${P.heart}" fill="${c.white}" stroke-width="2.4"/>
  <circle cx="38" cy="40" r="4" fill="${c.ink}" stroke="none"/><circle cx="62" cy="40" r="4" fill="${c.ink}" stroke="none"/>
  <circle cx="39.4" cy="38.6" r="1.2" fill="${c.white}" stroke="none"/><circle cx="63.4" cy="38.6" r="1.2" fill="${c.white}" stroke="none"/>
  <path d="${P.beak}" fill="${c.gold}" stroke-width="1.8"/>
  <circle cx="62" cy="40" r="8" stroke="${c.gold}" stroke-width="3"/><path d="${P.chain}" stroke-width="1.6" stroke-dasharray="2 2.2"/>
  <path d="${P.bow}" fill="${c.gold}" stroke-width="2.2"/>
</g>`);
}

/** 單色剪影（Android 13 主題圖示）：臉外框、眼睛、喙、單片眼鏡、領結挖空；fill 預設白色，系統會自己上色 */
export function logoMonoSvg(scale = 0.92, fill = 'white', id = 'm'): string {
  const P = LOGO_PATHS;
  return `<defs><mask id="${id}"><rect width="100" height="100" fill="white"/>
  <g fill="none" stroke="black" stroke-linecap="round" stroke-linejoin="round"><path d="${P.heart}" stroke-width="3"/>
  <circle cx="38" cy="40" r="4.4" fill="black" stroke="none"/><circle cx="62" cy="40" r="4.4" fill="black" stroke="none"/>
  <circle cx="62" cy="40" r="8" stroke-width="2.6"/><path d="${P.beak}" fill="black" stroke-width="1.6"/><path d="${P.bow}" fill="black" stroke-width="1.6"/>
  <path d="${P.wings}" stroke-width="2"/></g></mask></defs>
${centered(scale, `<g mask="url(#${id})" fill="${fill}" stroke="${fill}" stroke-linecap="round" stroke-linejoin="round"><path d="${P.head}" stroke-width="3.4"/><path d="${P.body}" stroke-width="3.4"/><path d="${P.feet}" fill="none" stroke-width="2.6"/></g>`)}`;
}
