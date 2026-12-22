import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Icon } from '../../../components/Icon';
import { useTheme } from '../../../theme';

/**
 * 寵物頁下方的資訊（家人的寵物、照顧紀錄、散步日記、紀念冊）：預設收起，只留一列標題與摘要，
 * 點一下展開；舞台與操作列才是主角，資訊不常駐佔位。
 */
export function PetFold({ title, summary, testID, children }: { title: string; summary?: string; testID: string; children: ReactNode }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border }}>
      <Pressable accessibilityRole="button" accessibilityLabel={summary ? `${title}，${summary}` : title} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} testID={testID}
        style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch, paddingHorizontal: t.space[3] }}>
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{title}</Text>
        <Text style={[t.type.caption, { color: t.c.muted, flex: 1 }]} numberOfLines={1}>{summary ?? ''}</Text>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} size={18} color={t.c.muted} />
      </Pressable>
      {open ? <View style={{ paddingHorizontal: t.space[3], paddingBottom: t.space[3], gap: t.space[2] }}>{children}</View> : null}
    </View>
  );
}
