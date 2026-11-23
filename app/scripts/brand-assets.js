/**
 * 產生 App 圖示與啟動畫面（logo「單片眼鏡管家」）：npm run gen:brand -w app
 * 顏色取自 design tokens（tokens.ts 由 design/tokens.json 產生）；設計與 src/components/AppLogo.tsx 相同。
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
const BG = pick('light', 'inventory');
const SUIT = pick('light', 'inventoryStrong');
const WHITE = pick('light', 'surface');
const GOLD = pick('dark', 'ledger');

// 單片眼鏡管家（與 src/components/AppLogo.tsx 的 LOGO_PATHS 相同）
const BODY = 'M150 412 V330 a106 92 0 0 1 212 0 V412 Z';
const LAPEL = 'M206 254 L256 346 L306 254 L334 262 L282 412 H230 L178 262 Z';
const SHIRT = 'M226 252 L256 318 L286 252 Z';
const STACHE = 'M0 -6 C-14 -18 -40 -16 -52 -2 C-60 6 -70 6 -76 -4 C-74 14 -56 22 -38 16 C-22 11 -10 4 0 6 C10 4 22 11 38 16 C56 22 74 14 76 -4 C70 6 60 6 52 -2 C40 -16 14 -18 0 -6 Z';
const WING = 'M-58 -30 Q-62 -38 -52 -36 L-12 -14 V14 L-52 36 Q-62 38 -58 30 Z';
const CHAIN = 'M296 162 Q312 196 300 230';
const bow = (c) => `<g transform="translate(256 262) scale(0.62)"><path d="${WING}" fill="${c}" stroke="${c}" stroke-width="10" stroke-linejoin="round"/>
  <path d="${WING}" transform="scale(-1 1)" fill="${c}" stroke="${c}" stroke-width="10" stroke-linejoin="round"/><rect x="-16" y="-20" width="32" height="40" rx="10" fill="${c}"/></g>`;
// 人物中心約在 (256, 255)；scale 讓內容落在自適應圖示的安全圓內
const art = (scale) => `<g transform="translate(256 256) scale(${scale}) translate(-256 -255)">
  <path d="${BODY}" fill="${WHITE}"/><path d="${LAPEL}" fill="${SUIT}"/><path d="${SHIRT}" fill="${WHITE}"/>
  <circle cx="256" cy="166" r="66" fill="${WHITE}"/>
  <circle cx="280" cy="152" r="18" fill="none" stroke="${GOLD}" stroke-width="7"/><path d="${CHAIN}" fill="none" stroke="${GOLD}" stroke-width="4"/>
  <path d="${STACHE}" transform="translate(256 190) scale(0.6)" fill="${BG}"/>
  ${bow(GOLD)}
</g>`;
// 單色（Android 13 主題圖示）：白色剪影，燕尾服、鬍子挖空
const mono = (scale) => `<defs><mask id="m"><rect width="512" height="512" fill="#fff"/><path d="${LAPEL}" fill="#000"/><path d="${SHIRT}" fill="#fff"/>
  <path d="${STACHE}" transform="translate(256 190) scale(0.6)" fill="#000"/>${bow('#fff')}</mask></defs>
<g transform="translate(256 256) scale(${scale}) translate(-256 -255)"><g mask="url(#m)">
  <path d="${BODY}" fill="#fff"/><circle cx="256" cy="166" r="66" fill="#fff"/>
</g></g>`;
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${body}</svg>`;

const OUT = path.join(__dirname, '..', 'assets');
const files = {
  // 一般圖示：滿版底色（系統自己裁圓角）
  'icon.png': [1024, svg(`<rect width="512" height="512" fill="${BG}"/>${art(1)}`)],
  // 自適應圖示：前景放在 108dp 畫布中央 66dp 安全區內
  'android-icon-foreground.png': [1024, svg(art(0.78))],
  'android-icon-background.png': [1024, svg(`<rect width="512" height="512" fill="${BG}"/>`)],
  'android-icon-monochrome.png': [1024, svg(mono(0.78))],
  // 啟動畫面：圓角方塊 logo，背景色由 app.json splash 設定
  'splash-icon.png': [1024, svg(`<rect x="96" y="96" width="320" height="320" rx="72" fill="${BG}"/><g transform="translate(96 96) scale(0.625)">${art(1)}</g>`)],
  'favicon.png': [196, svg(`<rect width="512" height="512" rx="112" fill="${BG}"/>${art(1)}`)],
};

(async () => {
  fs.writeFileSync(path.join(OUT, 'brand', 'logo.svg'), svg(`<rect width="512" height="512" rx="112" fill="${BG}"/>${art(1)}`) + '\n');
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
