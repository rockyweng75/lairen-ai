import { createContext, ReactNode, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { colors, ColorScheme, radius, shadows, size, space, type } from './tokens';

export type ModuleAccent = 'inventory' | 'ledger' | 'plans' | 'vehicle' | 'life' | 'pet';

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

export function buildTheme(scheme: ColorScheme, module: ModuleAccent = 'inventory'): Theme {
  const c = colors[scheme];
  return {
    scheme, c, type, space, radius, size, shadow: shadows[scheme],
    accent: c[module],
    accentTint: c[`${module}Tint` as const],
  };
}

export function ThemeProvider({ children, module = 'inventory', scheme }: { children: ReactNode; module?: ModuleAccent; scheme?: ColorScheme }) {
  const system = useColorScheme();
  const resolved: ColorScheme = scheme ?? (system === 'dark' ? 'dark' : 'light');
  const theme = useMemo(() => buildTheme(resolved, module), [resolved, module]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const t = useContext(ThemeContext);
  return t ?? buildTheme('light');
}
