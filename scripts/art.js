#!/usr/bin/env node
/**
 * 程式作圖作品集（說明見 design/art/README.md）。作品是 design/art/works/<名稱>.js，畫法用工具庫（packages/shared/src/draw.ts）。
 *   npm run art                              重畫全部作品：gallery/*.svg 與 README 的作品表
 *   npm run art -- <名稱>…                   只重畫指定的作品
 *   npm run art -- new <名稱> --title 標題    新增作品（產生範本）
 *   npm run art -- png <資料夾> [名稱…]       另存 PNG（2 倍大小；放 repo 外，不提交）
 */
const fs = require('fs');
const path = require('path');
const { ROOT, loadKit, svgToPng } = require('./lib/art-kit');

const DIR = path.join(ROOT, 'design/art');
const WORKS = path.join(DIR, 'works');
const GALLERY = path.join(DIR, 'gallery');
const README = path.join(DIR, 'README.md');
const NAME = /^[a-z][a-z0-9-]*$/;

/** 全部作品，新的在前（同一天依名稱） */
function loadWorks() {
  return fs.readdirSync(WORKS).filter((f) => f.endsWith('.js'))
    .map((f) => ({ name: f.slice(0, -3), ...require(path.join(WORKS, f)) }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
}

/** 作品資料的問題（沒有就是空陣列） */
function workProblems(w) {
  const out = [];
  if (!NAME.test(w.name)) out.push('檔名只能用小寫英文、數字和 -');
  if (!w.title) out.push('缺 title');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(w.date ?? '')) out.push('date 要是 YYYY-MM-DD');
  if (!Array.isArray(w.tags) || !w.tags.length) out.push('缺 tags');
  if (!w.note) out.push('缺 note');
  if (!(w.size?.length === 2 && w.size.every((n) => n > 0))) out.push('size 要是 [寬, 高]');
  if (typeof w.draw !== 'function') out.push('缺 draw');
  return out;
}

/** 排成格子：cells＝[(x0, y0) 為左上角的 SVG 片段]，每格 cell＝[寬, 高]，超過 cols 換行 */
const grid = (cells, { cols, cell: [w, h], x = 0, y = 0 }) =>
  cells.map((c, i) => `<g transform="translate(${x + (i % cols) * w},${y + Math.floor(i / cols) * h})">${c}</g>`).join('');

/** SVG 語法問題（屬性寫壞、重複、標籤沒關好、連到不存在的 id）；沒有就是 null。瀏覽器把 .svg 當 XML 讀，錯一個字就整張破圖 */
function svgProblem(svg) {
  const open = [], ids = new Set();
  for (const [tag] of svg.matchAll(/<[^>]*>/g)) {
    const m = /^<(\/?)([\w:]+)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>$/.exec(tag);
    if (!m) return `標籤格式錯誤：${tag.slice(0, 120)}`;
    if (m[1]) { if (open.pop() !== m[2]) return `標籤沒有成對：${tag}`; continue; }
    const attrs = [...m[3].matchAll(/([\w:-]+)="([^"]*)"/g)];
    if (new Set(attrs.map((a) => a[1])).size !== attrs.length) return `屬性重複：${tag.slice(0, 120)}`;
    if (!m[4]) open.push(m[2]);
  }
  if (open.length) return `標籤沒關：${open.join('、')}`;
  for (const [, id] of svg.matchAll(/ id="([^"]*)"/g)) ids.add(id);
  const lost = [...svg.matchAll(/url\(#([^)]*)\)|href="#([^"]*)"/g)].map((m) => m[1] ?? m[2]).find((id) => !ids.has(id));
  return lost ? `找不到 id：${lost}` : null;
}

/** 畫一件作品，回傳完整的 SVG */
function render(w) {
  const [W, H] = w.size;
  const body = w.draw({ ...loadKit(), grid, W, H });
  if (/undefined|NaN/.test(body)) throw new Error(`${w.name}：畫出來有 undefined 或 NaN`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${body}</svg>\n`;
  const bad = svgProblem(svg);
  if (bad) throw new Error(`${w.name}：${bad}`);
  return svg;
}

const START = '<!-- 作品表開始（npm run art 產生，勿手改） -->';
const END = '<!-- 作品表結束 -->';
/** README 的作品表：每列兩件 */
function table(works) {
  const cell = (w) => (w ? `<img src="gallery/${w.name}.svg" width="380" alt="${w.title}"><br>**${w.title}**（${w.date}）<br>${w.note}<br>\`${w.name}\`・${w.tags.join('、')}` : '');
  const rows = [];
  for (let i = 0; i < works.length; i += 2) rows.push(`| ${cell(works[i])} | ${cell(works[i + 1])} |`);
  return `${START}\n共 ${works.length} 件，新的在前。\n\n| | |\n|---|---|\n${rows.join('\n')}\n${END}`;
}
function readmeWith(works) {
  const s = fs.readFileSync(README, 'utf8');
  const i = s.indexOf(START), j = s.indexOf(END);
  if (i < 0 || j < 0) throw new Error('README 找不到作品表的標記');
  return s.slice(0, i) + table(works) + s.slice(j + END.length);
}

function pick(works, names) {
  const missing = names.filter((n) => !works.some((w) => w.name === n));
  if (missing.length) throw new Error(`找不到作品：${missing.join('、')}`);
  return names.length ? works.filter((w) => names.includes(w.name)) : works;
}
function checked(works) {
  const bad = works.flatMap((w) => workProblems(w).map((p) => `${w.name}：${p}`));
  if (bad.length) throw new Error(bad.join('\n'));
  return works;
}

const TEMPLATE = (title, date) => `/** ${title} */
module.exports = {
  title: '${title}',
  date: '${date}',
  tags: ['插畫'],
  note: '一句話說明畫了什麼。',
  size: [400, 300],
  // draw＝作圖工具庫、lib＝@home/shared（petSvg、logoArtSvg…）、color＝介面與品牌色、pet＝寵物插圖色（pet.art.*）
  // 顏色一律取自 tokens，不寫色碼
  draw: ({ draw, color, W, H }) => {
    const { place, starPath, inked } = draw;
    return \`<rect width="\${W}" height="\${H}" fill="\${color.brandPaper}"/>\`
      + place(W / 2, H / 2, inked(starPath(60), color.brandGold, color.brandInk));
  },
};
`;

async function main([cmd, ...rest]) {
  if (cmd === 'new') {
    const [name] = rest, k = rest.indexOf('--title');
    const title = k >= 0 ? rest[k + 1] : null;
    if (!name || !NAME.test(name) || !title) throw new Error('用法：npm run art -- new <名稱（小寫英文、數字、-）> --title 標題');
    if (/['\\`]/.test(title)) throw new Error('標題不能有引號或反斜線');
    const file = path.join(WORKS, `${name}.js`);
    // 台北時間的今天
    fs.writeFileSync(file, TEMPLATE(title, new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)), { flag: 'wx' });
    console.log(`已新增 ${path.relative(ROOT, file)}，畫好後執行 npm run art -- ${name}`);
    return;
  }
  const works = checked(loadWorks());
  if (cmd === 'png') {
    const [dir, ...names] = rest;
    if (!dir) throw new Error('用法：npm run art -- png <資料夾> [名稱…]');
    fs.mkdirSync(dir, { recursive: true });
    const list = pick(works, names);
    await svgToPng(list.map((w) => ({ svg: render(w), width: w.size[0], height: w.size[1], file: path.join(dir, `${w.name}.png`) })), 2);
    console.log(`已輸出 ${list.length} 張 PNG 到 ${dir}`);
    return;
  }
  fs.mkdirSync(GALLERY, { recursive: true });
  for (const w of pick(works, cmd ? [cmd, ...rest] : [])) {
    const file = path.join(GALLERY, `${w.name}.svg`), svg = render(w);
    const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (old !== svg) fs.writeFileSync(file, svg);
    console.log(`${old === null ? '新增' : old === svg ? '沒變' : '更新'} ${w.name}（${Math.round(svg.length / 1024)} KB）`);
  }
  fs.writeFileSync(README, readmeWith(works));
}

module.exports = { WORKS, GALLERY, README, loadWorks, workProblems, svgProblem, render, readmeWith };
if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
