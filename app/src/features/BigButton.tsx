import { Pressable, Text } from 'react-native';
import { useTheme } from '../theme';

/** 給長輩用的大按鈕（＃289、＃291）：至少 56px 高、大字 */
export function BigButton({ label, onPress, disabled, testID, tone = 'primary' }: { label: string; onPress: () => void; disabled?: boolean; testID?: string; tone?: 'primary' | 'secondary' }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({ minHeight: t.size.fab, borderRadius: t.radius.lg, backgroundColor: tone === 'secondary' ? (pressed ? t.c.border : t.c.surface) : pressed ? t.c.inventoryStrong : t.c.inventory, borderWidth: tone === 'secondary' ? 1 : 0, borderColor: t.c.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: t.space[4], marginTop: t.space[2], opacity: disabled ? 0.45 : 1 })}
    >
      <Text style={[t.type.title, { color: tone === 'secondary' ? t.c.ink : t.c.onAccent }]}>{label}</Text>
    </Pressable>
  );
}
