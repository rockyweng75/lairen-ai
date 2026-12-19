import { createContext, ReactNode, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { colors, ColorScheme, radius, shadows, size, space, type } from './tokens';
import type { ModuleKey } from '@home/shared';

/** 模組強調色：design tokens 裡有模組色的模組 key（issue 248：新增模組要在 design/tokens.json 加 <key> 與 <key>Tint） */
export type ModuleAccent = Extract<ModuleKey, keyof (typeof colors)['light']>;

export interface Theme {
  scheme: ColorScheme;
  c: (typeof colors)[ColorScheme];
  type: typeof type;
  space: typeof space;
  radius: typeof radius;
  size: typeof size;
  shadow: (typeof shadows)[ColorScheme];
  /** 目前模組的主色（按鈕、選取狀態） */
  accent: string;
  accentTint: string;
}

const ThemeContext = createContext<Theme | null>(null);

/** 沒有指定模組時的強調色（全家共用的畫面） */
export const DEFAULT_ACCENT: ModuleAccent = 'inventory';

export function buildTheme(scheme: ColorScheme, module: ModuleAccent = DEFAULT_ACCENT): Theme {
  const c = colors[scheme];
  return {
    scheme, c, type, space, radius, size, shadow: shadows[scheme],
    accent: c[module],
    accentTint: c[`${module}Tint` as const],
  };
}

export function ThemeProvider({ children, module = DEFAULT_ACCENT, scheme }: { children: ReactNode; module?: ModuleAccent; scheme?: ColorScheme }) {
  const system = useColorScheme();
  const resolved: ColorScheme = scheme ?? (system === 'dark' ? 'dark' : 'light');
  const theme = useMemo(() => buildTheme(resolved, module), [resolved, module]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const t = useContext(ThemeContext);
  return t ?? buildTheme('light');
}
