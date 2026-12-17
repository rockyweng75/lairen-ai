#!/usr/bin/env node
/**
 * 由 design/tokens.json（Claude 設計系統「居家倉管」）產生 src/theme/tokens.ts。
 * 不要手改 tokens.ts；改 tokens.json 後重新執行 `npm run gen:tokens -w app`。
 */
const fs = require('fs');
const path = require('path');

const src = path.resolve(__dirname, '../../design/tokens.json');
const out = path.resolve(__dirname, '../src/theme/tokens.ts');
const t = JSON.parse(fs.readFileSync(src, 'utf8'));

/** 手寫感字體（issue 223）：app/assets/fonts，於根版面以 expo-font 載入；缺字時系統自動改用預設字體 */
const HAND_FONT = 'LXGWWenKaiTC';

const px = (v) => Number(String(v).replace('px', ''));
const camel = (s) => s.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

const colors = { light: {}, dark: {} };
for (const tok of t.color.tokens) {
  colors.light[camel(tok.name)] = tok.value.light;
  colors.dark[camel(tok.name)] = tok.value.dark;
}

const type = {};
for (const g of t.type.groups) {
  for (const s of g.styles) {
    type[camel(s.name)] = {
      fontSize: px(s.fontSize),
      lineHeight: px(s.lineHeight),
      fontWeight: String(s.fontWeight),
      ...(s.family === 'mono' || g.family === 'mono' ? { fontFamily: 'monospace' } : {}),
      ...(g.family === 'hand' ? { fontFamily: HAND_FONT } : {}),
    };
  }
}

const scale = (list, prefix) =>
  Object.fromEntries(list.map((tok) => [camel(tok.name.replace(prefix, '')) || tok.name, px(tok.value)]));

/** "0 6px 16px rgba(15, 107, 92, 0.3)" → RN shadow props */
function shadow(css) {
  const m = css.match(/^(-?\d+)(?:px)?\s+(-?\d+)(?:px)?\s+(\d+)(?:px)?\s+(rgba?\([^)]+\))$/);
  if (!m) throw new Error(`無法解析陰影：${css}`);
  const [, x, y, blur, color] = m;
  const alpha = Number((color.match(/,\s*([\d.]+)\)$/) || [])[1] ?? 1);
  return { shadowColor: color.replace(/,\s*[\d.]+\)$/, ')').replace('rgba', 'rgb'), shadowOffset: { width: +x, height: +y }, shadowOpacity: alpha, shadowRadius: +blur / 2, elevation: Math.round(+blur / 2) };
}
const shadows = { light: {}, dark: {} };
for (const tok of t.shadow.tokens) {
  const k = camel(tok.name.replace('shadow-', ''));
  shadows.light[k] = shadow(tok.value.light);
  shadows.dark[k] = shadow(tok.value.dark);
}

const petColors = { palettes: t.pet.palettes.map((p) => p.value), art: t.pet.art };

const body = `// 由 scripts/gen-tokens.js 自 design/tokens.json 產生，請勿手改。
// 來源：${t.name} v${t.version}（${t.meta?.source ?? ''}）

export const colors = ${JSON.stringify(colors, null, 2)} as const;

export type ColorScheme = keyof typeof colors;
export type ColorToken = keyof (typeof colors)['light'];

export const fontFamily = { sans: undefined as string | undefined, mono: 'monospace', hand: '${HAND_FONT}' };

export const type = ${JSON.stringify(type, null, 2)} as const;

export const space = ${JSON.stringify(scale(t.spacing.tokens, 'space-'), null, 2)} as const;

export const radius = ${JSON.stringify(scale(t.radius.tokens, 'radius-'), null, 2)} as const;

export const size = ${JSON.stringify(scale(t.size.tokens, 'size-'), null, 2)} as const;

export const shadows = ${JSON.stringify(shadows, null, 2)} as const;

/** 電子寵物插圖用色（不隨主題變化；只給 petArt 與寵物舞台） */
export const petColors = ${JSON.stringify(petColors, null, 2)} as const;
`;
fs.writeFileSync(out, body);
console.log(`已產生 ${path.relative(process.cwd(), out)}（${Object.keys(colors.light).length} 色、${Object.keys(type).length} 字級）`);
