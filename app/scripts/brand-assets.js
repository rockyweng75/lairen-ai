/**
 * 產生 App 圖示與啟動畫面（logo「家的對話」）：npm run gen:brand -w app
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
const HOUSE = pick('light', 'surface');
const ACCENT = pick('dark', 'ledger');

const HOUSE_PATH = 'M256 122 L396 232 V372 a24 24 0 0 1 -24 24 H140 a24 24 0 0 1 -24 -24 V232 Z';
const BUBBLE_PATH = 'M206 276 h100 a22 22 0 0 1 22 22 v40 a22 22 0 0 1 -22 22 h-46 l-30 26 v-26 h-24 a22 22 0 0 1 -22 -22 v-40 a22 22 0 0 1 22 -22 z';
// 內容（房子＋右上圓點）中心約在 (256, 260)；scale 讓內容落在自適應圖示的安全圓內
const art = (scale) => `<g transform="translate(256 256) scale(${scale}) translate(-256 -260)">
  <path d="${HOUSE_PATH}" fill="${HOUSE}" stroke="${HOUSE}" stroke-width="12" stroke-linejoin="round"/>
  <path d="${BUBBLE_PATH}" fill="${BG}"/>
  <circle cx="232" cy="318" r="10" fill="${HOUSE}"/><circle cx="268" cy="318" r="10" fill="${HOUSE}"/><circle cx="304" cy="318" r="10" fill="${ACCENT}"/>
  <circle cx="372" cy="150" r="26" fill="${ACCENT}"/>
</g>`;
// 單色（Android 13 主題圖示）：白色剪影，對話框挖空、點保留
const mono = (scale) => `<defs><mask id="m"><rect width="512" height="512" fill="#fff"/><path d="${BUBBLE_PATH}" fill="#000"/>
  <circle cx="232" cy="318" r="10" fill="#fff"/><circle cx="268" cy="318" r="10" fill="#fff"/><circle cx="304" cy="318" r="10" fill="#fff"/></mask></defs>
<g transform="translate(256 256) scale(${scale}) translate(-256 -260)">
  <path d="${HOUSE_PATH}" fill="#fff" stroke="#fff" stroke-width="12" stroke-linejoin="round" mask="url(#m)"/>
  <circle cx="372" cy="150" r="26" fill="#fff"/>
</g>`;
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
