import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';

/** 篩選、單選（取代下拉選單）、多選；swatch：選顏色時在文字前顯示色塊（issue 240） */
export function Chip({ label, icon, swatch, selected, onPress, onLongPress, testID, role = 'button' }: { label: string; icon?: IconName; swatch?: string; selected?: boolean; onPress?: () => void; onLongPress?: () => void; testID?: string; role?: 'button' | 'radio' }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={role === 'radio' ? { checked: !!selected } : { selected: !!selected }}
      onPress={onPress}
      onLongPress={onLongPress}
      testID={testID}
      style={{
        height: 36, paddingHorizontal: 14, borderRadius: t.radius.pill, borderWidth: 1, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: 6,
        borderColor: selected ? t.accent : t.c.fieldBorder, backgroundColor: selected ? t.accentTint : t.c.surface,
      }}
    >
      {swatch ? <View testID={testID ? `${testID}-swatch` : undefined} style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: swatch, borderWidth: 1, borderColor: t.c.border }} /> : null}
      {icon ? <Icon name={icon} size={16} color={selected ? t.accent : t.c.ink2} /> : null}
      <Text style={[t.type.control, { color: selected ? t.accent : t.c.ink2, fontWeight: selected ? '500' : '400' }]}>{label}</Text>
    </Pressable>
  );
}
