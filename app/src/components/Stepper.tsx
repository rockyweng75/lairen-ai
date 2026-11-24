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

/**
 * 清單列的精簡 −／＋（#62）：按一下就寫入（由呼叫端決定），中間顯示目前數量。
 * 按鈕畫成 32px 但點擊範圍擴到 44px（hitSlop）。
 */
export function QuickStepper({ label, name, onMinus, onPlus, minusDisabled, testID }: { label: string; name: string; onMinus: () => void; onPlus: () => void; minusDisabled?: boolean; testID?: string }) {
  const t = useTheme();
  const side = 32;
  const slop = (t.size.touch - side) / 2;
  const btn = (icon: 'add' | 'minus', onPress: () => void, id: string, a11y: string, disabled?: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={slop}
      onPress={onPress}
      testID={testID ? `${testID}-${id}` : undefined}
      style={{ width: side, height: side, borderRadius: t.radius.sm, borderWidth: 1, borderColor: t.c.border, backgroundColor: t.c.surfaceSubtle, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.45 : 1 }}
    >
      <Icon name={icon} size={18} color={t.c.ink} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
      {btn('minus', onMinus, 'minus', `用掉 1 個${name}`, minusDisabled)}
      <Text testID={testID ? `${testID}-value` : undefined} style={[t.type.bodyStrong, { color: t.c.ink, minWidth: 44, textAlign: 'center' }]} numberOfLines={1}>{label}</Text>
      {btn('add', onPlus, 'plus', `入庫 1 個${name}`)}
    </View>
  );
}
