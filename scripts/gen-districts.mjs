/**
 * 產生全台 368 鄉鎮區的代表點與簡化界線（packages/shared/src/life/districts.ts 的 RAW、townBounds.ts）。
 * 來源：內政部國土測繪中心「鄉鎮市區界線」（政府資料開放授權），經 taiwan-atlas 的 TopoJSON（towns-10t.json）取得。
 * 用法（工具不進 repo 相依，放在暫存資料夾）：
 *   npm pack taiwan-atlas && tar xzf taiwan-atlas-*.tgz
 *   npm i topojson-client@3 topojson-simplify@3 d3-geo@3   # 在暫存資料夾
 *   NODE_PATH=<暫存資料夾>/node_modules node scripts/gen-districts.mjs package/towns-10t.json
 * 代表點＝面積重心（落在界外時改用界內最接近重心的格點），小數 3 位；
 * 界線＝topojson-simplify 保留 20% 頂點，座標 ×1000 取整數後差分編碼（約 100 公尺），判斷點在哪個鄉鎮用。
 */
import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
const require = createRequire(path.join(process.env.NODE_PATH ?? '.', 'x.js'));
const { feature } = require('topojson-client');
const { presimplify, simplify, quantile } = require('topojson-simplify');
const { geoCentroid, geoContains } = require('d3-geo');

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const src = path.join(root, 'packages/shared/src/life/districts.ts');
const topo = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const fc = feature(topo, topo.objects.towns);
const norm = (x) => x.replace(/台/g, '臺');

// 縣市順序沿用原本的 districts.ts
const s = fs.readFileSync(src, 'utf8');
const order = [];
for (const m of s.matchAll(/\['([^']+)', '[^']+', [\d.]+, [\d.]+\]/g)) if (!order.includes(m[1])) order.push(m[1]);

const rows = fc.features.map((f) => {
  let [lon, lat] = geoCentroid(f);
  if (!geoContains(f, [lon, lat])) {
    const pts = []; const walk = (c) => (typeof c[0] === 'number' ? pts.push(c) : c.forEach(walk)); walk(f.geometry.coordinates);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    let best = null;
    for (let i = 0; i <= 60; i++) for (let j = 0; j <= 60; j++) {
      const p = [x0 + ((x1 - x0) * i) / 60, y0 + ((y1 - y0) * j) / 60];
      if (!geoContains(f, p)) continue;
      const d = (p[0] - lon) ** 2 + (p[1] - lat) ** 2;
      if (!best || d < best.d) best = { p, d };
    }
    if (best) [lon, lat] = best.p;
  }
  const p = f.properties;
  return { county: norm(p.COUNTYNAME), name: norm(p.TOWNNAME), code: p.TOWNCODE, lat: +lat.toFixed(3), lon: +lon.toFixed(3) };
});
const unknown = rows.filter((r) => !order.includes(r.county));
if (unknown.length) throw new Error('未知縣市：' + unknown.map((r) => r.county).join('、'));
rows.sort((a, b) => order.indexOf(a.county) - order.indexOf(b.county) || a.code.localeCompare(b.code));

// districts.ts 的 RAW
const lines = [];
for (let i = 0, cur = null, buf = []; i <= rows.length; i++) {
  const r = rows[i];
  if (!r || r.county !== cur || buf.length === 4) { if (buf.length) lines.push('  ' + buf.join(', ') + ','); buf = []; }
  if (!r) break;
  cur = r.county;
  buf.push(`['${r.county}', '${r.name}', ${r.lat.toFixed(3)}, ${r.lon.toFixed(3)}]`);
}
const start = s.indexOf('const RAW'), end = s.indexOf('];', start) + 2;
fs.writeFileSync(src, s.slice(0, start) + 'const RAW: Array<[string, string, number, number]> = [\n' + lines.join('\n') + '\n];' + s.slice(end));

// townBounds.ts：簡化界線
const pre = presimplify(topo);
const simp = simplify(pre, quantile(pre, 0.2));
const sf = feature(simp, simp.objects.towns);
const byCode = new Map(sf.features.map((f) => [f.properties.TOWNCODE, f]));
const out = rows.map((r) => {
  const g = byCode.get(r.code).geometry;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  const enc = polys.map((poly) => poly.map((ring) => {
    let px = 0, py = 0; const o = [];
    for (const [x, y] of ring) { const ix = Math.round(x * 1000), iy = Math.round(y * 1000); if (ix === px && iy === py) continue; o.push(ix - px, iy - py); px = ix; py = iy; }
    return o;
  }).filter((ring) => ring.length >= 6));
  return `  ${JSON.stringify(r.county + r.name)}: ${JSON.stringify(enc.filter((p) => p.length))},`;
});
fs.writeFileSync(path.join(root, 'packages/shared/src/life/townBounds.ts'), `// 由 scripts/gen-districts.mjs 產生，請勿手改。
// 鄉鎮區簡化界線（內政部國土測繪中心「鄉鎮市區界線」，政府資料開放授權）：鄉鎮區 id → 多邊形［外框, 內洞…］，
// 每圈為經緯度 ×1000 的整數差分 [dx, dy, dx, dy…]（第一點為絕對值）。只用來判斷點在哪個鄉鎮區，不畫圖。
/* eslint-disable */
export const TOWN_BOUNDS: Record<string, number[][][]> = {
${out.join('\n')}
};
`);
console.log('鄉鎮區', rows.length);
