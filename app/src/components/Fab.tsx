import { Pressable, Text } from 'react-native';
import { useTheme } from '../theme';

/** 浮動新增按鈕：右下、底部選單上方 20px */
export function Fab({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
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
      <Text style={{ color: t.c.onAccent, fontSize: 24, lineHeight: 26 }}>＋</Text>
    </Pressable>
  );
}
