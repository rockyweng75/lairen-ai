import { useRouter } from 'expo-router';
import { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme';

/** 詳情頁頁首：返回＋標題＋少用操作以 icon 放右側（不用省略號選單） */
export function BackHeader({ title, actions }: { title: string; actions?: Array<{ icon: string; label: string; onPress: () => void; danger?: boolean }> | ReactNode }) {
  const t = useTheme();
  const router = useRouter();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch }}>
      <Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={() => (router.canGoBack() ? router.back() : router.replace('/items'))} style={{ width: t.size.touch, height: t.size.touch, alignItems: 'center', justifyContent: 'center', marginLeft: -t.space[3] }}>
        <Text style={{ fontSize: 22, color: t.c.ink }}>‹</Text>
      </Pressable>
      <Text accessibilityRole="header" numberOfLines={1} style={[t.type.sheetTitle, { color: t.c.ink, flex: 1 }]}>{title}</Text>
      {Array.isArray(actions)
        ? actions.map((a) => (
            <Pressable key={a.label} accessibilityRole="button" accessibilityLabel={a.label} onPress={a.onPress} testID={`header-${a.label}`} style={{ width: t.size.touch, height: t.size.touch, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 18, color: a.danger ? t.c.danger : t.c.ink2 }}>{a.icon}</Text>
            </Pressable>
          ))
        : actions}
    </View>
  );
}
