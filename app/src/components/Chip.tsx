import { Pressable, Text } from 'react-native';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';

/** 篩選、單選（取代下拉選單）、多選 */
export function Chip({ label, icon, selected, onPress, onLongPress, testID, role = 'button' }: { label: string; icon?: IconName; selected?: boolean; onPress?: () => void; onLongPress?: () => void; testID?: string; role?: 'button' | 'radio' }) {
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
      {icon ? <Icon name={icon} size={16} color={selected ? t.accent : t.c.ink2} /> : null}
      <Text style={[t.type.control, { color: selected ? t.accent : t.c.ink2, fontWeight: selected ? '500' : '400' }]}>{label}</Text>
    </Pressable>
  );
}
