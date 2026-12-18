import { ActivityIndicator, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';

export type ButtonVariant = 'primary' | 'outline' | 'secondary' | 'danger' | 'danger-outline';
export type ButtonSize = 'lg' | 'md' | 'sm';

export interface ButtonProps {
  label: string;
  /** 文字前的圖示 */
  icon?: IconName;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  /** 滿版寬（面板、表單底部主按鈕） */
  block?: boolean;
  style?: ViewStyle;
  testID?: string;
  /** 螢幕閱讀器讀的名稱（同一畫面有多個同名按鈕時補上對象，例：「沙發左移」）；沒給用 label */
  accessibilityLabel?: string;
}

const HEIGHT: Record<ButtonSize, number> = { lg: 52, md: 48, sm: 40 };

/** 設計系統 Button：文字用動詞；一個畫面只有一個 primary；disabled 透明度 45% */
export function Button({ label, icon, onPress, variant = 'primary', size = 'lg', disabled, loading, block, style, testID, accessibilityLabel }: ButtonProps) {
  const t = useTheme();
  const palette = {
    primary: { bg: t.accent, fg: t.c.onAccent, border: t.accent },
    outline: { bg: t.c.surface, fg: t.accent, border: t.accent },
    secondary: { bg: t.c.surfaceSubtle, fg: t.c.ink, border: t.c.surfaceSubtle },
    danger: { bg: t.c.danger, fg: t.c.onAccent, border: t.c.danger },
    'danger-outline': { bg: t.c.surface, fg: t.c.danger, border: t.c.dangerBorder },
  }[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={inactive}
      onPress={onPress}
      hitSlop={size === 'sm' ? (t.size.touch - HEIGHT.sm) / 2 : undefined}
      style={({ pressed }) => [
        styles.base,
        {
          height: size === 'lg' ? t.size.button : HEIGHT[size],
          borderRadius: size === 'sm' ? t.radius.md : t.radius.lg,
          backgroundColor: palette.bg,
          borderColor: palette.border,
          paddingHorizontal: t.space[4],
          alignSelf: block ? 'stretch' : 'auto',
          opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
          {icon ? <Icon name={icon} size={size === 'sm' ? 16 : 20} color={palette.fg} /> : null}
          <Text style={[size === 'sm' ? t.type.control : t.type.bodyStrong, { color: palette.fg, fontWeight: '700' }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, flexDirection: 'row' },
});
