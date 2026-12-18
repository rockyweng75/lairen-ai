import { Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';

/** 虛線主色按鈕：沒有 Fab 的頁面直接新增用（EmptyState 內、或清單下方，issue 241） */
export function DashedAction({ label, icon = 'add', onPress, testID, style }: { label: string; icon?: IconName | null; onPress: () => void; testID?: string; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} testID={testID} style={[{ borderWidth: 1, borderStyle: 'dashed', borderColor: t.accent, borderRadius: t.radius.lg, minHeight: t.size.touch, paddingHorizontal: t.space[3], alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: t.space[2] }, style]}>
      {icon ? <Icon name={icon} size={18} color={t.accent} /> : null}
      <Text style={[t.type.control, { color: t.accent }]}>{label}</Text>
    </Pressable>
  );
}

/** 沒有資料：說明為什麼空與怎麼會有資料；可直接新增時給虛線主色按鈕 */
export function EmptyState({ text, icon, actionLabel, actionIcon = 'add', onAction, actionTestID, testID }: { text: string; icon?: IconName; actionLabel?: string; actionIcon?: IconName | null; onAction?: () => void; actionTestID?: string; testID?: string }) {
  const t = useTheme();
  return (
    <View testID={testID} style={{ gap: t.space[2] }}>
      <View style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: t.c.fieldBorder, backgroundColor: t.c.surface, borderRadius: t.radius.lg, padding: t.space[4], alignItems: 'center', gap: t.space[2] }}>
        {icon ? <Icon name={icon} size={28} color={t.c.muted} /> : null}
        <Text style={[t.type.control, { color: t.c.muted, textAlign: 'center', fontWeight: '400' }]}>{text}</Text>
      </View>
      {actionLabel && onAction ? <DashedAction label={actionLabel} icon={actionIcon} onPress={onAction} testID={actionTestID} /> : null}
    </View>
  );
}
