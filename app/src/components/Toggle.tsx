import { Platform, Switch, type SwitchProps } from 'react-native';
import { useTheme } from '../theme';

/**
 * 開關（issue 239）：軌道與圓鈕都用 tokens，開啟時跟著模組主色（軌道 accent、圓鈕 onAccent），
 * 關閉時為中性色（軌道 fieldBorder、圓鈕 muted）。App 內一律用這個，不直接用 Switch。
 */
export function Toggle(props: Omit<SwitchProps, 'trackColor' | 'thumbColor' | 'ios_backgroundColor'>) {
  const t = useTheme();
  const on = !!props.value;
  return (
    <Switch
      {...props}
      trackColor={{ true: t.accent, false: t.c.fieldBorder }}
      thumbColor={on ? t.c.onAccent : t.c.muted}
      ios_backgroundColor={t.c.fieldBorder}
      // 網頁版開啟時的圓鈕顏色另用 activeThumbColor（原生不認得這個屬性，只在網頁傳）
      {...(Platform.OS === 'web' ? ({ activeThumbColor: t.c.onAccent, activeTrackColor: t.accent } as object) : {})}
    />
  );
}
