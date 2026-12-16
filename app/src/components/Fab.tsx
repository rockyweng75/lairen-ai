import { Pressable, Text } from 'react-native';
import { useTheme, type Theme } from '../theme';
import { Icon, type IconName } from './Icon';

/** 浮動新增按鈕：右下、底部選單上方 20px */
export function Fab({ label, icon = 'add', onPress, testID }: { label: string; icon?: IconName; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        {
          position: 'absolute', right: 20, bottom: 20, width: t.size.fab, height: t.size.fab, borderRadius: t.radius.pill,
          backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1,
        },
        t.shadow.fab,
      ]}
    >
      <Icon name={icon} size={24} color={t.c.onAccent} />
    </Pressable>
  );
}

/** 有浮動新增按鈕的捲動頁底部留白（issue 215）：捲到底時最後一列不被按鈕蓋住 */
export function fabClearance(t: Theme): number {
  return t.size.fab + 20 * 2 + t.space[6];
}
