/**
 * 產生 App 圖示與啟動畫面（logo「貓頭鷹管家」）：npm run gen:brand -w app
 * 顏色取自 design tokens（tokens.ts 由 design/tokens.json 產生）；設計與 src/components/AppLogo.tsx 相同。
 * 圖示多加一層手繪抖動濾鏡（feTurbulence＋feDisplacementMap），App 內的 AppLogo 沒有（react-native-svg 不支援）。
 * 輸出：assets/icon.png、android-icon-foreground/background/monochrome.png、splash-icon.png、favicon.png、brand/logo.svg
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const tokens = fs.readFileSync(path.join(__dirname, '../src/theme/tokens.ts'), 'utf8');
const pick = (scheme, name) => {
  const block = tokens.split(`"${scheme}": {`)[1];
  return new RegExp(`"${name}": "(#[0-9A-Fa-f]{6})"`).exec(block)[1];
};
const PAPER = pick('light', 'brandPaper');
const INK = pick('light', 'brandInk');
const GOLD = pick('light', 'brandGold');
const WHITE = pick('light', 'surface');

// 貓頭鷹管家（viewBox 0 0 100 100，與 src/components/AppLogo.tsx 的 LOGO_PATHS 相同）
const HEAD = 'M16 44 C16 26 30 14 50 14 C70 14 84 26 84 44 C84 60 70 68 50 68 C30 68 16 60 16 44 Z';
const HEART = 'M50 27 C43 17 22 18 22 38 C22 53 37 63 50 66 C63 63 78 53 78 38 C78 18 57 17 50 27 Z';
const BODY = 'M34 62 C34 76 40 88 50 88 C60 88 66 76 66 62 Z';
const FEET = 'M44 87 L42 92 M44 87 L46 92 M56 87 L54 92 M56 87 L58 92';
const WINGS = 'M37 70 C40 74 41 80 40 84 M63 70 C60 74 59 80 60 84';
const BEAK = 'M46 46 L54 46 L50 56 Z';
const CHAIN = 'M70 43 C74 50 72 56 76 62';
const BOW = 'M43 65.5 L50 70 L43 74.5 Z M57 65.5 L50 70 L57 74.5 Z';
const OFF = 'transform="translate(2.5 2.5)"';

const HAND = '<filter id="hand" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="1.8"/></filter>';
// 內容中心約在 (50, 53)；scale 讓內容落在自適應圖示的安全圓內
const place = (scale, inner) => `<g transform="translate(50 50) scale(${scale}) translate(-50 -53)">${inner}</g>`;
const art = (scale) => `<defs>${HAND}</defs>` + place(scale, `<g filter="url(#hand)" fill="none" stroke="${INK}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round">
  <path d="${FEET}" stroke-width="2.2"/>
  <path d="${BODY}" fill="${GOLD}" stroke="none" ${OFF}/><path d="${BODY}"/><path d="${WINGS}" stroke-width="2"/>
  <path d="${HEAD}" fill="${GOLD}" stroke="none" ${OFF}/><path d="${HEAD}"/>
  <path d="${HEART}" fill="${WHITE}" stroke-width="2.4"/>
  <circle cx="38" cy="40" r="4" fill="${INK}" stroke="none"/><circle cx="62" cy="40" r="4" fill="${INK}" stroke="none"/>
  <circle cx="39.4" cy="38.6" r="1.2" fill="${WHITE}" stroke="none"/><circle cx="63.4" cy="38.6" r="1.2" fill="${WHITE}" stroke="none"/>
  <path d="${BEAK}" fill="${GOLD}" stroke-width="1.8"/>
  <circle cx="62" cy="40" r="8" stroke="${GOLD}" stroke-width="3"/><path d="${CHAIN}" stroke-width="1.6" stroke-dasharray="2 2.2"/>
  <path d="${BOW}" fill="${GOLD}" stroke-width="2.2"/>
</g>`);
// 單色（Android 13 主題圖示）：白色剪影，心形臉外框、眼睛、喙、單片眼鏡、領結挖空
const mono = (scale) => `<defs><mask id="m"><rect width="100" height="100" fill="#fff"/>
  <g fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round"><path d="${HEART}" stroke-width="3"/>
  <circle cx="38" cy="40" r="4.4" fill="#000" stroke="none"/><circle cx="62" cy="40" r="4.4" fill="#000" stroke="none"/>
  <circle cx="62" cy="40" r="8" stroke-width="2.6"/><path d="${BEAK}" fill="#000" stroke-width="1.6"/><path d="${BOW}" fill="#000" stroke-width="1.6"/>
  <path d="${WINGS}" stroke-width="2"/></g></mask></defs>
${place(scale, `<g mask="url(#m)" fill="#fff" stroke="#fff" stroke-linecap="round" stroke-linejoin="round"><path d="${HEAD}" stroke-width="3.4"/><path d="${BODY}" stroke-width="3.4"/><path d="${FEET}" fill="none" stroke-width="2.6"/></g>`)}`;
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="512" height="512">${body}</svg>`;

const OUT = path.join(__dirname, '..', 'assets');
const files = {
  // 一般圖示：滿版底色（系統自己裁圓角）
  'icon.png': [1024, svg(`<rect width="100" height="100" fill="${PAPER}"/>${art(0.92)}`)],
  // 自適應圖示：前景放在 108dp 畫布中央 66dp 安全區內
  'android-icon-foreground.png': [1024, svg(art(0.72))],
  'android-icon-background.png': [1024, svg(`<rect width="100" height="100" fill="${PAPER}"/>`)],
  'android-icon-monochrome.png': [1024, svg(mono(0.72))],
  // 啟動畫面：圓角方塊 logo，背景色由 app.json splash 設定
  'splash-icon.png': [1024, svg(`<rect x="18.75" y="18.75" width="62.5" height="62.5" rx="14" fill="${PAPER}"/><g transform="translate(18.75 18.75) scale(0.625)">${art(0.92)}</g>`)],
  'favicon.png': [196, svg(`<rect width="100" height="100" rx="22" fill="${PAPER}"/>${art(0.92)}`)],
};

(async () => {
  fs.writeFileSync(path.join(OUT, 'brand', 'logo.svg'), svg(`<rect width="100" height="100" rx="22" fill="${PAPER}"/>${art(0.92)}`) + '\n');
  const b = await chromium.launch();
  const p = await b.newPage();
  for (const [name, [px, s]] of Object.entries(files)) {
    await p.setViewportSize({ width: px, height: px });
    await p.setContent(`<html><body style="margin:0;background:transparent">${s.replace('width="512" height="512"', `width="${px}" height="${px}"`)}</body></html>`);
    await p.screenshot({ path: path.join(OUT, name), omitBackground: true, clip: { x: 0, y: 0, width: px, height: px } });
    console.log('已產生', name);
  }
  await b.close();
})();
