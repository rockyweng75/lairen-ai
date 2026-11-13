import { Pressable, Text } from 'react-native';
import { useTheme } from '../theme';

/** 篩選、單選（取代下拉選單）、多選 */
export function Chip({ label, selected, onPress, testID, role = 'button' }: { label: string; selected?: boolean; onPress?: () => void; testID?: string; role?: 'button' | 'radio' }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={role === 'radio' ? { checked: !!selected } : { selected: !!selected }}
      onPress={onPress}
      testID={testID}
      style={{
        height: 36, paddingHorizontal: 14, borderRadius: t.radius.pill, borderWidth: 1, justifyContent: 'center',
        borderColor: selected ? t.accent : t.c.fieldBorder, backgroundColor: selected ? t.accentTint : t.c.surface,
      }}
    >
      <Text style={[t.type.control, { color: selected ? t.accent : t.c.ink2, fontWeight: selected ? '500' : '400' }]}>{label}</Text>
    </Pressable>
  );
}
