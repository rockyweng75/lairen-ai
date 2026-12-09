#!/usr/bin/env node
/**
 * 電子寵物「手指互動」預覽：把正式的作圖（petArt.ts）＋本資料夾的 engine.js（手指互動版）包成單一 HTML。
 * 執行：node poc/pet-touch/build.js → poc/pet-touch/index.html
 * 擁有者確認手感後，engine.js 的互動段落再搬回 app/pet-stage/engine.js。
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '../..');
const artSrc = fs.readFileSync(path.join(root, 'packages/shared/src/petArt.ts'), 'utf8');
const engine = fs.readFileSync(path.join(__dirname, 'engine.js'), 'utf8');
const art = ts
  .transpileModule(artSrc, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, removeComments: true } })
  .outputText.replace(/^import .*$/gm, '').replace(/^export \{\s*\};?$/gm, '').replace(/^export /gm, '');

/* 寵物資料與顏色（tokens）：用 esbuild 在 node 跑一次 shared 與 tokens */
const entry = `
import { DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, PET_PRESETS, PET_BALLS, PET_FACE_MOTIONS, PET_HABIT_MOTIONS, PET_MOTIONS, PET_FOODS } from './packages/shared/src/index';
import { petColors, colors } from './app/src/theme/tokens';
const inits = {};
for (const h of ['dog', 'cat', 'rabbit', 'bird']) {
  const parts = { ...DEFAULT_PET_PARTS, habit: h, ...(PET_PRESETS[h] || {}) };
  inits[h] = { petId: 'demo', parts, scene: { ...DEFAULT_PET_SCENE, time: 'day' }, look: { full: 80, mood: 85, clean: 80 }, stage: 1, sound: true, skin: 0,
    motions: PET_MOTIONS, faceMotions: PET_FACE_MOTIONS, habits: PET_HABIT_MOTIONS[h], favorite: 'fish', balls: PET_BALLS };
}
globalThis.__out = { C: petColors, ui: colors.light, uiDark: colors.dark, inits, foods: PET_FOODS };
`;
const bundle = esbuild.buildSync({ stdin: { contents: entry, resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', write: false, format: 'cjs', logLevel: 'warning' });
new Function('require', bundle.outputFiles[0].text)(require);
const { C, ui, uiDark, inits, foods } = globalThis.__out;
const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

const wrap = (id) => `<g id="${id}W"><use href="#${id}" x="-800"/><use href="#${id}" transform="scale(-1,1)"/><use href="#${id}" transform="translate(800,0) scale(-1,1)"/><use href="#${id}" x="800"/><use href="#${id}" transform="translate(1600,0) scale(-1,1)"/></g>`;

const html = `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>寵物手指互動</title>
<meta name="claude:search" content="電子寵物的手指互動試玩頁。上方是寵物的小窩場景，可以直接用手指摸頭、搓肚子搔癢，或按下方按鈕後拖食物餵食、拿海綿洗澡、甩球、點掌心擊掌。可切換狗、貓、兔子、鳥。類似觸控式養成遊戲。">
<meta name="claude:viewport-fit-sides" content="cover">
<style>
:root{color-scheme:light dark;--bg:light-dark(${ui.bg},${uiDark.bg});--surface:light-dark(${ui.surface},${uiDark.surface});--ink:light-dark(${ui.ink},${uiDark.ink});--muted:light-dark(${ui.muted},${uiDark.muted});--border:light-dark(${ui.border},${uiDark.border});--accent:light-dark(${ui.inventory},${uiDark.inventory});--on:light-dark(${ui.onAccent},${uiDark.onAccent});--tint:light-dark(${ui.inventoryTint},${uiDark.inventoryTint})}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
html,body{margin:0;height:100%;overflow:hidden;background:var(--bg);color:var(--ink);font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}
#wrap{position:absolute;inset:0 0 auto 0;height:62vh;overflow:hidden}
svg{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none}
#bubble{position:absolute;left:16px;right:16px;top:12px;text-align:center;pointer-events:none}
#bubble span{display:inline-block;background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:8px 14px;font-size:15px;opacity:0;transition:opacity .2s}
#bubble span.on{opacity:1}
#panel{position:absolute;inset:62vh 0 0 0;background:var(--bg);padding:14px max(16px,env(safe-area-inset-right,0px)) calc(14px + env(safe-area-inset-bottom,0px)) max(16px,env(safe-area-inset-left,0px));box-sizing:border-box;overflow:auto}
.row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:12px}
.row.five{grid-template-columns:repeat(5,minmax(0,1fr))}
.row.five button{font-size:13px;padding:10px 2px}
.row.two{grid-template-columns:repeat(2,minmax(0,1fr))}
button{font:inherit;font-size:15px;border:1px solid var(--border);background:var(--surface);color:var(--ink);border-radius:12px;padding:12px 4px;cursor:pointer}
button.main{background:var(--accent);color:var(--on);border-color:var(--accent)}
button.sel{background:var(--tint);border-color:var(--accent)}
button:disabled{opacity:.4}
button.main.on{background:var(--surface);color:var(--accent)}
button:active{transform:scale(.97)}
</style></head><body>
<div id="wrap">
<svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" role="img" aria-label="寵物的小窩"><defs><clipPath id="winclip"><rect x="120" y="40" width="160" height="130"/></clipPath></defs><g id="bg"></g>${wrap('bg')}<g id="props"></g><g id="propsW"><use href="#props" x="-800"/><use href="#props" x="800"/></g><g id="night"></g>${wrap('night')}<g id="amb"></g>${wrap('amb')}<g id="pp"><ellipse id="shadow" cx="0" cy="2" rx="40" ry="6" opacity=".16"/><g id="pa"></g><g id="ps" style="display:none"></g></g><g id="ballfx" style="display:none"><ellipse id="bfs" rx="12" ry="3" opacity=".15"/><g id="bfb"></g></g><g id="held"></g><g id="hand" style="display:none"></g><g id="fx"></g></svg>
<div id="bubble"><span id="say"></span></div>
</div>
<div id="panel">
<div class="row">
<button class="main" data-k="feed">餵食</button><button class="main" data-k="bath">洗澡</button><button class="main" data-k="ball">玩球</button><button class="main" data-k="five">擊掌</button>
</div>
<div class="row two"><button data-t="pat">示範摸頭</button><button data-t="tickle">示範搔癢</button></div>
<div class="row five" id="balls"><button data-b="tennis" class="sel">網球</button><button data-b="soccer">足球</button><button data-b="yarn">毛線球</button><button data-b="beach">沙灘球</button><button data-b="basket">籃球</button></div>
<div class="row" id="pets"><button data-h="dog">狗</button><button data-h="cat">貓</button><button data-h="rabbit">兔子</button><button data-h="bird">鳥</button></div>
</div>
<script>
const ALL=${json(inits)};const FOODS=${json(foods.map((f) => f[0]))};
const H=(location.hash.slice(1)||'dog');const C=${json(C)};const INIT=ALL[H]||ALL.dog;
let tm;window.__stageEvent=(m)=>{if(m.type==='busy'){setBusy(m.kind);return;}const el=document.getElementById('say');let text='';
 if(m.type==='say'||m.type==='hint')text=m.text;
 if(m.type==='interacted')text={pat:'舒服到瞇眼了',tickle:'笑到停不下來',feed:'吃光光了！',bath:'泡泡洗好了，甩一甩',ball:'接到了！',five:'擊掌成功！'}[m.kind]||'';
 if(!text)return;el.textContent=text;el.classList.add('on');clearTimeout(tm);tm=setTimeout(()=>el.classList.remove('on'),2600);};
const LBL={feed:'餵食',bath:'洗澡',ball:'玩球',five:'擊掌'};let cur=null;
/* 互動中：該按鈕變成「結束」，其他按鈕暫停 */
const setBusy=(k)=>{cur=k;document.querySelectorAll('[data-k]').forEach((b)=>{const me=b.dataset.k===k;b.classList.toggle('on',me);b.textContent=me?'結束':LBL[b.dataset.k];b.disabled=!!k&&!me;});document.querySelectorAll('[data-t],[data-b]').forEach((b)=>b.disabled=!!k);};
let fi=0,BALL='tennis';document.querySelectorAll('[data-b]').forEach((b)=>b.onclick=()=>{BALL=b.dataset.b;document.querySelectorAll('[data-b]').forEach((x)=>x.classList.toggle('sel',x===b));});
document.querySelectorAll('[data-k]').forEach((b)=>b.onclick=()=>{const k=b.dataset.k;if(cur===k){window.petCmd({type:'cancel'});return;}const m={type:'interact',kind:k};if(k==='feed'){m.food=FOODS[fi++%FOODS.length];}if(k==='ball'){m.ball=BALL;}window.petCmd(m);});
document.querySelectorAll('[data-t]').forEach((b)=>b.onclick=()=>{window.petCmd({type:'tutorial',kind:b.dataset.t});__stageEvent({type:'hint',text:b.dataset.t==='pat'?'跟著白點：在頭上來回摸':'跟著白點：在肚子上快速搓'});});
setTimeout(()=>{if(cur)return;window.petCmd({type:'tutorial',kind:'pat'});__stageEvent({type:'hint',text:'跟著白點：在頭上來回摸'});},1500);
document.querySelectorAll('[data-h]').forEach((b)=>{if(b.dataset.h===H)b.classList.add('sel');b.onclick=()=>{location.hash=b.dataset.h;location.reload();};});
</script>
<script>${art}</script>
<script>${engine}</script>
</body></html>`;
fs.writeFileSync(path.join(__dirname, 'index.html'), html);
console.log(`已產生 poc/pet-touch/index.html（${Math.round(html.length / 1024)} KB）`);
