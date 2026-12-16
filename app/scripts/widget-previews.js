/**
 * 產生 Android 小工具選單的預覽圖（assets/widget-previews/*.png）。
 * 輸入：jest 依真實畫面元件產生的原生畫面樹（__tests__/widgetPreview.test.tsx 寫到 WIDGET_TREES 路徑），
 * 轉成 HTML 後用 Playwright 截圖，所以預覽圖與實際小工具同一套排版與 tokens。
 * 用法：npm run gen:widget-previews -w app
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const SIZES = { TodaySummary: [320, 150], ShoppingList: [320, 230], MarketMode: [320, 330], CarrierBarcode: [320, 64], ScanShortcut: [80, 80], PetStatus: [160, 160] };

const px = (v) => (typeof v === 'number' ? `${v}px` : undefined);
const box = (b) => (b ? `${b.top}px ${b.right}px ${b.bottom}px ${b.left}px` : undefined);
const radius = (r) => (r ? `${r.topLeft}px ${r.topRight}px ${r.bottomRight}px ${r.bottomLeft}px` : undefined);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

// Android Gravity：水平 bits 0x07（1 置中、5 靠右），垂直 bits 0x70（0x10 置中、0x50 靠下）
function align(g) {
  const h = g & 7, v = g & 0x70;
  return { h: h === 1 ? 'center' : h === 5 ? 'flex-end' : 'flex-start', v: v === 0x10 ? 'center' : v === 0x50 ? 'flex-end' : 'flex-start' };
}

function node(n, parentRow) {
  const p = n.props;
  const css = [];
  const size = (dim, v, mainAxis) => {
    if (v === 'match_parent') css.push(mainAxis ? 'flex: 1 1 0; min-' + dim + ': 0' : 'align-self: stretch');
    else if (typeof v === 'number') css.push(`${dim}: ${v}px; flex-shrink: 0`);
  };
  size('width', p.width, parentRow === true);
  size('height', p.height, parentRow === false);
  if (p.weight) css.push('flex: 1 1 0; min-width: 0; min-height: 0');
  if (p.backgroundColor) css.push(`background: ${p.backgroundColor}`);
  if (p.padding) css.push(`padding: ${box(p.padding)}`);
  if (p.borderRadius) css.push(`border-radius: ${radius(p.borderRadius)}`);
  if (p.borderWidth) css.push(`border-style: solid; border-width: ${box(p.borderWidth)}; border-color: ${typeof p.borderColor === 'object' ? `${p.borderColor.top} ${p.borderColor.right} ${p.borderColor.bottom} ${p.borderColor.left}` : p.borderColor}`);
  css.push('box-sizing: border-box; overflow: hidden');
  if (n.type === 'TextWidget') {
    css.push(`font-size: ${p.fontSize}px; color: ${p.color}; font-weight: ${p.fontWeight ?? 400}; white-space: nowrap; text-overflow: ellipsis; line-height: 1.3`);
    if (p.fontFamily) css.push(`font-family: ${p.fontFamily}`);
    if (p.letterSpacing) css.push(`letter-spacing: ${p.letterSpacing}em`);
    return `<div style="${css.join(';')}">${esc(p.text)}</div>`;
  }
  if (n.type === 'SvgWidget') {
    const svg = p.svgString.replace('<svg ', '<svg style="width:100%;height:100%;display:block" ');
    return `<div style="${css.join(';')}">${svg}</div>`;
  }
  const row = n.type === 'LinearLayoutWidget' && p.orientation === 'HORIZONTAL';
  const g = align(p.gravity ?? 8388611);
  css.push(`display: flex; flex-direction: ${row ? 'row' : 'column'}`);
  css.push(row ? `justify-content: ${g.h}; align-items: ${g.v}` : `justify-content: ${g.v}; align-items: ${g.h}`);
  if (p.separator?.size) css.push(`gap: ${p.separator.size}px`);
  return `<div style="${css.join(';')}">${(n.children ?? []).map((c) => node(c, row)).join('')}</div>`;
}

async function main() {
  const trees = JSON.parse(fs.readFileSync(process.env.WIDGET_TREES, 'utf8'));
  const out = path.join(__dirname, '..', 'assets', 'widget-previews');
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  for (const [name, tree] of Object.entries(trees)) {
    const [w, h] = SIZES[name];
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent;font-family:'Noto Sans CJK TC','Noto Sans TC',sans-serif}#r{width:${w}px;height:${h}px;display:flex;flex-direction:column}</style><div id="r">${node(tree, false)}</div>`);
    await page.locator('#r').screenshot({ path: path.join(out, `${name}.png`), omitBackground: true });
    console.log('已產生', name);
  }
  await browser.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
