import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { Icon } from './Icon';

/** ＋／－ 快速填數量 */
export function Stepper({ value, onChange, min = 0, step = 1, testID, unit }: { value: number; onChange: (v: number) => void; min?: number; step?: number; testID?: string; unit?: string }) {
  const t = useTheme();
  const btn = (icon: 'add' | 'minus', delta: number, id: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={delta > 0 ? '增加' : '減少'}
      onPress={() => onChange(Math.max(min, Math.round((value + delta) * 100) / 100))}
      testID={testID ? `${testID}-${id}` : undefined}
      style={{ width: t.size.touch, height: t.size.touch, borderRadius: t.radius.md, backgroundColor: t.c.surfaceSubtle, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={icon} size={20} color={t.c.ink} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
      {btn('minus', -step, 'minus')}
      <Text testID={testID ? `${testID}-value` : undefined} style={[t.type.bodyStrong, { color: t.c.ink, minWidth: 44, textAlign: 'center' }]}>
        {value}{unit ? ` ${unit}` : ''}
      </Text>
      {btn('add', step, 'plus')}
    </View>
  );
}
