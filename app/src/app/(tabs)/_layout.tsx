import { Tabs } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useToast } from '../../components';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';

const TABS: Record<string, { label: string; icon: string }> = {
  home: { label: '首頁', icon: '⌂' },
  items: { label: '物品', icon: '▦' },
  locations: { label: '位置', icon: '⌖' },
  family: { label: '家庭', icon: '☺' },
};

/** 居家倉管底部選單（採購、助手在 M2、M5 加入） */
export default function TabsLayout() {
  const t = useTheme();
  const toast = useToast();
  const { onIssue } = useSession();
  const insets = useSafeAreaInsets();

  // 背景送出失敗時提示（驗證錯誤、衝突）
  useEffect(() => {
    onIssue((i) => toast.show({ message: `「${i.label}」未完成：${i.message}`, aboveNav: true }));
    return () => onIssue(null);
  }, [onIssue, toast]);

  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.c.bg } }}
      tabBar={({ state, navigateToTab }) => (
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', height: t.size.nav - 8 + Math.max(8, insets.bottom), paddingBottom: Math.max(8, insets.bottom), backgroundColor: t.c.surface, borderTopWidth: 1, borderTopColor: t.c.border }}>
          {state.routes.map((r, i) => {
            const meta = TABS[r.name] ?? { label: r.name, icon: '•' };
            const on = state.index === i;
            return (
              <Pressable
                key={r.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={meta.label}
                testID={`tab-${r.name}`}
                onPress={() => !on && navigateToTab(r.key)}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}
              >
                <Text style={{ fontSize: 22, lineHeight: 26, color: on ? t.accent : t.c.muted }}>{meta.icon}</Text>
                <Text style={[t.type.micro, { color: on ? t.accent : t.c.muted, fontWeight: on ? '700' : '500' }]}>{meta.label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="items" />
      <Tabs.Screen name="locations" />
      <Tabs.Screen name="family" />
    </Tabs>
  );
}
