import { colors, radius, space, type } from '../theme/tokens';

/**
 * 小工具用的色碼常數：全部取自 design tokens（tokens.ts 由 design/tokens.json 產生），不手寫色碼。
 * 小工具不能用 RN 樣式與主題 hook，所以在這裡把 token 轉成固定的色碼。
 */
type Hex = `#${string}`;
const pick = (scheme: 'light' | 'dark') => {
  const c = colors[scheme];
  return {
    bg: c.surface as Hex,
    subtle: c.surfaceSubtle as Hex,
    border: c.border as Hex,
    ink: c.ink as Hex,
    ink2: c.ink2 as Hex,
    muted: c.muted as Hex,
    accent: c.inventory as Hex,
    accentStrong: c.inventoryStrong as Hex,
    accentTint: c.inventoryTint as Hex,
    onAccent: c.onAccent as Hex,
    warning: c.warning as Hex,
    warningTint: c.warningTint as Hex,
  };
};

export const widgetPalette = { light: pick('light'), dark: pick('dark') };
export type WidgetPalette = ReturnType<typeof pick>;

/** 條碼固定黑白高對比，不隨深色模式變化 */
export const BARCODE_COLORS = { dark: colors.light.ink as Hex, light: colors.light.surface as Hex };

export const widgetSpace = space;
export const widgetRadius = radius;
export const widgetType = {
  number: type.title.fontSize,
  title: type.bodyStrong.fontSize,
  body: type.body.fontSize,
  label: type.label.fontSize,
  caption: type.caption.fontSize,
  micro: type.micro.fontSize,
  code: type.sheetTitle.fontSize,
};
