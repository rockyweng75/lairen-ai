#!/usr/bin/env node
/**
 * 電子寵物的繪圖核心與動物資料（code-art，私有）→ src/modules/pet/components/petLiveArt.json，由 stage.ts 放進舞台。
 * 這些檔不能進這個公開的 repo：pet-art/ 與 petLiveArt.json 都在 .gitignore，沒有的時候寵物用 SVG 畫（petArt.ts）。
 *
 *   node scripts/gen-pet-art.js                          postinstall 會跑：有 pet-art/ 就用，沒有就產生空的
 *   npm run gen:pet-art -w app -- --from ../code-art     從 code-art 打包過來；要先在那邊 npm install
 *   …… --update-player                                   播放器（pet-stage/player.js，公開）也換新；之後要跑 gen:pet-stage，並更新 pet-stage/art-ref.json
 *   …… --empty                                           清掉，回到 SVG
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const dir = path.join(root, 'pet-art'), out = path.join(root, 'src/modules/pet/components/petLiveArt.json'), playerFile = path.join(root, 'pet-stage/player.js');
const HABITS = ['cat', 'dog', 'rabbit', 'hamster', 'bird', 'raptor', 'twbear', 'leopardcat', 'pangolin', 'magpie', 'macaque', 'deer'];

async function pull(from, updatePlayer) {
  const made = await require(path.resolve(from, 'scripts/pack.js')).build('lairen-ai');
  if (fs.readFileSync(playerFile, 'utf8') !== made['player.js']) {
    if (!updatePlayer) throw new Error('code-art 的播放器和 pet-stage/player.js 不一樣：版本要照 pet-stage/art-ref.json，或加 --update-player 一起換新');
    fs.writeFileSync(playerFile, made['player.js']);
    console.log('已更新 pet-stage/player.js，請執行 npm run gen:pet-stage -w app');
  }
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, s] of Object.entries(made)) if (f.startsWith('art/')) fs.writeFileSync(path.join(dir, path.basename(f)), s);
}

/** { files: { 檔名: 程式 }, of: { 習性: [要哪些檔，照順序] } } */
function collect() {
  if (!fs.existsSync(path.join(dir, 'core.js'))) return { files: {}, of: {} };
  const player = require(playerFile), files = {}, of = {};
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js')).sort()) files[path.basename(f, '.js')] = fs.readFileSync(path.join(dir, f), 'utf8');
  for (const habit of HABITS) {
    const need = player.files(player.lookFrom('lairen-ai', { habit }).who).map((f) => path.basename(f, '.js')), no = need.filter((f) => !files[f]);
    if (no.length) console.warn(`gen-pet-art：${habit} 少了 ${no.join('、')}，這種先用 SVG`); else of[habit] = need;
  }
  return { files, of };
}

(async () => {
  const args = process.argv.slice(2), i = args.indexOf('--from');
  if (i >= 0) await pull(args[i + 1] ?? '', args.includes('--update-player'));
  if (args.includes('--empty')) fs.rmSync(dir, { recursive: true, force: true });
  const art = collect(), n = Object.keys(art.files).length;
  fs.writeFileSync(out, JSON.stringify(art));
  console.log(n ? `已產生 petLiveArt.json（${n} 個檔、${Math.round(fs.statSync(out).size / 1024)} KB），寵物用現畫的` : 'petLiveArt.json 是空的，寵物用 SVG 畫');
})().catch((e) => { console.error(`gen-pet-art：${e.message}`); process.exit(1); });
