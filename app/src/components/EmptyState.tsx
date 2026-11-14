import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme';

/** 沒有資料：說明為什麼空與怎麼會有資料；可直接新增時給虛線主色按鈕 */
export function EmptyState({ text, actionLabel, onAction, testID }: { text: string; actionLabel?: string; onAction?: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <View testID={testID} style={{ gap: t.space[2] }}>
      <View style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: t.c.fieldBorder, backgroundColor: t.c.surface, borderRadius: t.radius.lg, padding: t.space[4] }}>
        <Text style={[t.type.control, { color: t.c.muted, textAlign: 'center', fontWeight: '400' }]}>{text}</Text>
      </View>
      {actionLabel && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: t.accent, borderRadius: t.radius.lg, minHeight: t.size.touch, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={[t.type.control, { color: t.accent }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
