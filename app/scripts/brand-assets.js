/**
 * 產生 App 圖示與啟動畫面（logo「貓頭鷹管家」）：npm run gen:brand -w app
 * 畫法在 @home/shared logoArt（與 src/components/AppLogo.tsx 共用路徑），顏色取自 design/tokens.json。
 * 圖示多加一層手繪抖動濾鏡，App 內的 AppLogo 沒有（react-native-svg 不支援）。
 * 輸出：assets/icon.png、android-icon-foreground/background/monochrome.png、splash-icon.png、favicon.png、brand/logo.svg
 */
const fs = require('fs');
const path = require('path');
const { loadKit, svgToPng } = require('../../scripts/lib/art-kit');

const { lib, color } = loadKit();
const PAPER = color.brandPaper;
const art = (scale) => lib.logoArtSvg({ ink: color.brandInk, gold: color.brandGold, white: color.surface }, scale);
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="512" height="512">${body}</svg>`;

// 輸出資料夾：預設 app/assets；BRAND_OUT 可指定別處（比對新舊圖時用）
const OUT = process.env.BRAND_OUT || path.join(__dirname, '..', 'assets');
const files = {
  // 一般圖示：滿版底色（系統自己裁圓角）
  'icon.png': [1024, svg(`<rect width="100" height="100" fill="${PAPER}"/>${art(0.92)}`)],
  // 自適應圖示：前景放在 108dp 畫布中央 66dp 安全區內
  'android-icon-foreground.png': [1024, svg(art(0.72))],
  'android-icon-background.png': [1024, svg(`<rect width="100" height="100" fill="${PAPER}"/>`)],
  'android-icon-monochrome.png': [1024, svg(lib.logoMonoSvg(0.72))],
  // 啟動畫面：圓角方塊 logo，背景色由 app.json splash 設定
  'splash-icon.png': [1024, svg(`<rect x="18.75" y="18.75" width="62.5" height="62.5" rx="14" fill="${PAPER}"/><g transform="translate(18.75 18.75) scale(0.625)">${art(0.92)}</g>`)],
  'favicon.png': [196, svg(`<rect width="100" height="100" rx="22" fill="${PAPER}"/>${art(0.92)}`)],
};

(async () => {
  fs.mkdirSync(path.join(OUT, 'brand'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'brand', 'logo.svg'), svg(`<rect width="100" height="100" rx="22" fill="${PAPER}"/>${art(0.92)}`) + '\n');
  await svgToPng(Object.entries(files).map(([name, [px, s]]) => ({ svg: s, width: px, height: px, file: path.join(OUT, name) })));
  for (const name of Object.keys(files)) console.log('已產生', name);
})().catch((e) => { console.error(e); process.exit(1); });
