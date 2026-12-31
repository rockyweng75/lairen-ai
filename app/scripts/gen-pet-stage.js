#!/usr/bin/env node
/**
 * 產生電子寵物舞台（issue 147、156）：把 packages/shared/src/petArt.ts（作圖）、pet-stage/physics.js（球物理）、pet-stage/engine.js（動畫、音效、手指互動）、
 * pet-stage/player.js 與 live.js（現畫的寵物；繪圖核心是私有的，由 gen-pet-art.js 另外放）
 * 包成一份 HTML 字串 src/modules/pet/components/stageHtml.ts，給 WebView（Android）與 iframe（網頁）使用。
 * 顏色、寵物資料與繪圖程式在執行時才注入（__PET_COLORS__、__PET_INIT__、__PET_ART__），產生的檔案不含色碼。
 * 改了 petArt.ts 或 pet-stage/ 底下的檔後執行 `npm run gen:pet-stage -w app`；`--check` 只檢查是否已更新（測試用）。
 */
const fs = require('fs');
const path = require('path');
// TypeScript 7 不再提供 JS API（transpileModule），改用 esbuild 只移除型別
const { transformSync } = require('esbuild');

const root = path.resolve(__dirname, '..');
const artSrc = fs.readFileSync(path.resolve(root, '../packages/shared/src/petArt.ts'), 'utf8');
const engine = fs.readFileSync(path.resolve(root, 'pet-stage/engine.js'), 'utf8');
const player = fs.readFileSync(path.resolve(root, 'pet-stage/player.js'), 'utf8');
const live = fs.readFileSync(path.resolve(root, 'pet-stage/live.js'), 'utf8');
const physics = fs.readFileSync(path.resolve(root, 'pet-stage/physics.js'), 'utf8');
const out = path.resolve(root, 'src/modules/pet/components/stageHtml.ts');

/** 第二批配件（petAccArt.ts）與場景擺設（petPropArt.ts）：各自包在自己的範圍裡（避免與 petArt 的輔助函式同名），只露出 export 的名稱 */
const wrap = (file) => {
  const src = fs.readFileSync(path.resolve(root, '../packages/shared/src', file), 'utf8');
  const names = [...src.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]);
  const code = transformSync(src, { loader: 'ts', format: 'esm', target: 'es2020', legalComments: 'none' })
    .code.replace(/^export \{\s*\};?$/gm, '')
    .replace(/^export /gm, '');
  return `const { ${names.join(', ')} } = (() => {\n${code}\nreturn { ${names.join(', ')} };\n})();\n`;
};
const accArt = wrap('petAccArt.ts') + wrap('petPropArt.ts');

const art = accArt + transformSync(artSrc, { loader: 'ts', format: 'esm', target: 'es2020', legalComments: 'none' })
  .code.replace(/^import .*$/gm, '')
  .replace(/^export \{\s*\};?$/gm, '')
  .replace(/^export /gm, '');

/** 背景分層（issue 158）：每層畫成 800 寬一圈，左右各接一份；位移由 engine.js 依視差係數設定 */
const lay = (k) => `<g id="L_${k}"><g id="c_${k}"></g><use href="#c_${k}" x="-800"/><use href="#c_${k}" x="800"/></g>`;
const tri = (k) => `<use href="#c_${k}"/><use href="#c_${k}" x="-800"/><use href="#c_${k}" x="800"/>`;
/** 雨天地面倒影：中景與近景上下翻轉，只畫在地面（y≥228）並往下淡出 */
const refl = `<g id="refl" clip-path="url(#gclip)" mask="url(#rmask)" opacity=".38" style="display:none"><g id="R_mid">${tri('mid')}</g><g id="R_near">${tri('near')}</g></g>`;
const css = '.tw{animation:tw 2.6s ease-in-out infinite}@keyframes tw{50%{opacity:.15}}.blink{animation:bl 1.4s steps(2) infinite}@keyframes bl{50%{opacity:0}}.flick{animation:fl 3s steps(3) infinite}@keyframes fl{40%{opacity:.4}}.neon{animation:ne 4s ease-in-out infinite}@keyframes ne{50%{opacity:.82}}.wave{animation:wv 3s ease-in-out infinite}@keyframes wv{50%{opacity:.05}}.bob{animation:bo 4s ease-in-out infinite}@keyframes bo{50%{transform:translateY(1.5px)}}.foam{animation:fo 5s ease-in-out infinite}@keyframes fo{50%{transform:translateY(5px)}}.beam{transform-origin:0 0;animation:be 6s linear infinite}@keyframes be{0%,100%{transform:scaleX(1)}25%,75%{transform:scaleX(.05)}50%{transform:scaleX(-1)}}.sway{transform-origin:0 -102px;animation:sw 3.2s ease-in-out infinite}@keyframes sw{50%{transform:rotate(4deg)}0%,100%{transform:rotate(-4deg)}}.spin{transform-origin:0 0;animation:sp 9s linear infinite}@keyframes sp{to{transform:rotate(360deg)}}.bub{animation:bu 2.4s ease-in infinite}@keyframes bu{0%{transform:translateY(6px);opacity:0}30%{opacity:1}100%{transform:translateY(-6px);opacity:0}}.rm .tw,.rm .blink,.rm .flick,.rm .neon,.rm .wave,.rm .bob,.rm .foam,.rm .beam,.rm .sway,.rm .bub,.rm .spin{animation:none}';

const html = `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><style>html,body{margin:0;height:100%;overflow:hidden;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}svg{position:absolute;inset:0;width:100%;height:100%;display:block}svg{touch-action:pan-y}#pp{cursor:pointer}${css}</style></head><body>
<svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" role="img" aria-label="寵物的小窩"><defs><clipPath id="gclip"><rect x="-2000" y="228" width="4000" height="80"/></clipPath><linearGradient id="rfade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="white" stop-opacity=".9"/><stop offset=".6" stop-color="white" stop-opacity="0"/></linearGradient><mask id="rmask"><rect x="-2000" y="228" width="4000" height="80" fill="url(#rfade)"/></mask><filter id="evo" color-interpolation-filters="sRGB"><feColorMatrix id="evom" type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0"/></filter></defs><g id="sky"></g>${lay('cel')}${lay('clouds')}${lay('far')}<g id="ambB"></g>${lay('mid')}${lay('near')}${lay('ground')}${refl}<g id="props"></g><g id="propsW"><use href="#props" x="-800"/><use href="#props" x="800"/></g><g id="night"></g><g id="fx"></g><g id="amb"></g><g id="pp"><ellipse id="shadow" cx="0" cy="2" rx="40" ry="6" opacity=".16"/><g id="pa"></g><g id="ps" style="display:none"></g><g id="pt" style="display:none"></g><g id="plive" style="display:none"></g></g><g id="furnF"></g><g id="ballfx" style="display:none"><ellipse id="bfs" rx="12" ry="3" opacity=".15"/><g id="bfb"></g></g><g id="held"></g><g id="hand" style="display:none"></g><g id="fx"></g></svg>
<script>const C=__PET_COLORS__;const INIT=__PET_INIT__;</script>
<script>${art}</script>
<script>${physics}</script>
<script>${player}</script>
<script>__PET_ART__</script>
<script>${live}</script>
<script>${engine}</script>
</body></html>`;

const body = `// 由 scripts/gen-pet-stage.js 產生，請勿手改（來源：packages/shared/src/petArt.ts、pet-stage/physics.js、pet-stage/engine.js）。
export const PET_STAGE_HTML = ${JSON.stringify(html)};
`;
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (cur !== body) { console.error('stageHtml.ts 不是最新的，請執行 npm run gen:pet-stage -w app'); process.exit(1); }
  console.log('stageHtml.ts 已是最新');
} else {
  fs.writeFileSync(out, body);
  console.log(`已產生 ${path.relative(process.cwd(), out)}（${Math.round(body.length / 1024)} KB）`);
}
