/**
 * 作圖工具庫的載入與輸出（給 scripts/art.js、app/scripts/brand-assets.js 用）。
 * - loadKit()：直接從原始碼打包 @home/shared（不必先 build），連同 design/tokens.json 的顏色一起回傳
 * - svgToPng()：用內建的 Chromium 把 SVG 轉成 PNG（只有要輸出 PNG 時才需要 Playwright）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const camel = (s) => s.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

let kit;
/** { draw 工具庫, lib 整個 @home/shared（petSvg、logoArtSvg…）, color 介面與品牌色（camelCase）, pet 寵物插圖色 } */
function loadKit() {
  if (kit) return kit;
  const { buildSync } = require('esbuild');
  const out = buildSync({ entryPoints: [path.join(ROOT, 'packages/shared/src/index.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error' });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require);
  const t = JSON.parse(fs.readFileSync(path.join(ROOT, 'design/tokens.json'), 'utf8'));
  kit = {
    draw: mod.exports.draw,
    lib: mod.exports,
    color: Object.fromEntries(t.color.tokens.map((c) => [camel(c.name), c.value.light])),
    pet: { palettes: t.pet.palettes.map((p) => p.value), art: t.pet.art },
  };
  return kit;
}

/** items：[{ svg, width, height, file }]；scale＝輸出倍率。背景透明 */
async function svgToPng(items, scale = 1) {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: scale });
    for (const { svg, width, height, file } of items) {
      await page.setViewportSize({ width, height });
      const sized = svg.replace(/^<svg ([^>]*)>/, (_, a) => `<svg ${a.replace(/ (?:width|height)="[^"]*"/g, '')} width="${width}" height="${height}">`);
      await page.setContent(`<html><body style="margin:0;background:transparent">${sized}</body></html>`);
      await page.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width, height } });
    }
  } finally {
    await browser.close();
  }
}

module.exports = { ROOT, loadKit, svgToPng };
