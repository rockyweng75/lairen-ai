import { Pressable, Text } from 'react-native';
import { useTheme } from '../theme';
import { Badge } from './Badge';
import { Icon, type IconName } from './Icon';

/**
 * 頁首與頁內捷徑（issue 219）：圖示＋短文字，主分頁頁首最多 2 個，再多的放進頁內捷徑列。
 * tone：ink（頁首，預設）、accent（頁內連結）、warning（有待處理）。
 */
export function HeaderAction({ icon, label, onPress, tone = 'ink', badge, accessibilityLabel, testID }: {
  icon: IconName; label: string; onPress: () => void; tone?: 'ink' | 'accent' | 'warning'; badge?: string; accessibilityLabel?: string; testID?: string;
}) {
  const t = useTheme();
  const color = tone === 'accent' ? t.accent : tone === 'warning' ? t.c.warning : t.c.ink2;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} onPress={onPress} hitSlop={8} testID={testID}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space[1], minHeight: t.size.touch, opacity: pressed ? 0.7 : 1 })}>
      <Icon name={icon} size={20} color={color} />
      <Text style={[t.type.control, { color }]}>{label}</Text>
      {badge ? <Badge label={badge} tone="warning" /> : null}
    </Pressable>
  );
}
