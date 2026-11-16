import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';

/** 沒有資料：說明為什麼空與怎麼會有資料；可直接新增時給虛線主色按鈕 */
export function EmptyState({ text, icon, actionLabel, actionIcon = 'add', onAction, testID }: { text: string; icon?: IconName; actionLabel?: string; actionIcon?: IconName | null; onAction?: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <View testID={testID} style={{ gap: t.space[2] }}>
      <View style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: t.c.fieldBorder, backgroundColor: t.c.surface, borderRadius: t.radius.lg, padding: t.space[4], alignItems: 'center', gap: t.space[2] }}>
        {icon ? <Icon name={icon} size={28} color={t.c.muted} /> : null}
        <Text style={[t.type.control, { color: t.c.muted, textAlign: 'center', fontWeight: '400' }]}>{text}</Text>
      </View>
      {actionLabel && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: t.accent, borderRadius: t.radius.lg, minHeight: t.size.touch, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: t.space[2] }}>
          {actionIcon ? <Icon name={actionIcon} size={18} color={t.accent} /> : null}
          <Text style={[t.type.control, { color: t.accent }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
