import { useRouter } from 'expo-router';
import { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';

/** 詳情頁頁首：返回＋標題（可加一行副標）＋少用操作以 icon 放右側（不用省略號選單） */
export function BackHeader({ title, subtitle, subtitleTestID, actions }: { title: string; subtitle?: string; subtitleTestID?: string; actions?: Array<{ icon: IconName; label: string; onPress: () => void; danger?: boolean }> | ReactNode }) {
  const t = useTheme();
  const router = useRouter();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch }}>
      <Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={() => (router.canGoBack() ? router.back() : router.replace('/items'))} style={{ width: t.size.touch, height: t.size.touch, alignItems: 'center', justifyContent: 'center', marginLeft: -t.space[3] }}>
        <Icon name="back" size={24} color={t.c.ink} />
      </Pressable>
      {subtitle ? (
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" numberOfLines={1} style={[t.type.sheetTitle, { color: t.c.ink }]}>{title}</Text>
          <Text numberOfLines={2} style={[t.type.caption, { color: t.c.muted }]} testID={subtitleTestID}>{subtitle}</Text>
        </View>
      ) : (
        <Text accessibilityRole="header" numberOfLines={1} style={[t.type.sheetTitle, { color: t.c.ink, flex: 1 }]}>{title}</Text>
      )}
      {Array.isArray(actions)
        ? actions.map((a) => (
            <Pressable key={a.label} accessibilityRole="button" accessibilityLabel={a.label} onPress={a.onPress} testID={`header-${a.label}`} style={{ width: t.size.touch, height: t.size.touch, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={a.icon} size={20} color={a.danger ? t.c.danger : t.c.ink2} />
            </Pressable>
          ))
        : actions}
    </View>
  );
}
