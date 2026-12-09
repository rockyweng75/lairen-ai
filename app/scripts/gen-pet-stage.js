#!/usr/bin/env node
/**
 * 產生電子寵物舞台（issue 147、156）：把 packages/shared/src/petArt.ts（作圖）、pet-stage/physics.js（球物理）與 pet-stage/engine.js（動畫、音效、手指互動）
 * 包成一份 HTML 字串 src/features/pet/stageHtml.ts，給 WebView（Android）與 iframe（網頁）使用。
 * 顏色與寵物資料在執行時才注入（__PET_COLORS__、__PET_INIT__），產生的檔案不含色碼。
 * 改了 petArt.ts、physics.js 或 engine.js 後執行 `npm run gen:pet-stage -w app`；`--check` 只檢查是否已更新（測試用）。
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const artSrc = fs.readFileSync(path.resolve(root, '../packages/shared/src/petArt.ts'), 'utf8');
const engine = fs.readFileSync(path.resolve(root, 'pet-stage/engine.js'), 'utf8');
const physics = fs.readFileSync(path.resolve(root, 'pet-stage/physics.js'), 'utf8');
const out = path.resolve(root, 'src/features/pet/stageHtml.ts');

const art = ts
  .transpileModule(artSrc, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, removeComments: true } })
  .outputText.replace(/^import .*$/gm, '')
  .replace(/^export \{\s*\};?$/gm, '')
  .replace(/^export /gm, '');

/** 360 度環景：場景每 800 為一圈（原圖 0–400＋鏡像 400–800，接縫無縫），左右各再接一圈 */
const wrap = (id) => `<g id="${id}W"><use href="#${id}" x="-800"/><use href="#${id}" transform="scale(-1,1)"/><use href="#${id}" transform="translate(800,0) scale(-1,1)"/><use href="#${id}" x="800"/><use href="#${id}" transform="translate(1600,0) scale(-1,1)"/></g>`;

const html = `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><style>html,body{margin:0;height:100%;overflow:hidden;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}svg{position:absolute;inset:0;width:100%;height:100%;display:block}svg{touch-action:pan-y}#pp{cursor:pointer}</style></head><body>
<svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" role="img" aria-label="寵物的小窩"><defs><clipPath id="winclip"><rect x="120" y="40" width="160" height="130"/></clipPath></defs><g id="bg"></g>${wrap('bg')}<g id="props"></g><g id="propsW"><use href="#props" x="-800"/><use href="#props" x="800"/></g><g id="night"></g>${wrap('night')}<g id="amb"></g>${wrap('amb')}<g id="pp"><ellipse id="shadow" cx="0" cy="2" rx="40" ry="6" opacity=".16"/><g id="pa"></g><g id="ps" style="display:none"></g></g><g id="ballfx" style="display:none"><ellipse id="bfs" rx="12" ry="3" opacity=".15"/><g id="bfb"></g></g><g id="held"></g><g id="hand" style="display:none"></g><g id="fx"></g></svg>
<script>const C=__PET_COLORS__;const INIT=__PET_INIT__;</script>
<script>${art}</script>
<script>${physics}</script>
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
