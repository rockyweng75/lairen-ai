import { Tabs, useRouter } from 'expo-router';
import { AssistantTab } from '../../components/ModuleTabBar';
import { useRememberModule } from '../../components/ModuleHeader';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme';
import { Icon, type IconName } from '../../components/Icon';

const TABS: Record<string, { label: string; icon: IconName }> = {
  home: { label: '首頁', icon: 'home' },
  items: { label: '物品', icon: 'items' },
  shopping: { label: '採購', icon: 'shopping' },
  locations: { label: '位置', icon: 'locations' },
};

/** 居家倉管底部選單：首頁、物品、採購、位置＋共用的「助手」（家庭與設定移到模組選單） */
export default function TabsLayout() {
  useRememberModule('inventory');
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.c.bg } }}
      tabBar={({ state, navigateToTab }) => (
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', height: t.size.nav - 8 + Math.max(8, insets.bottom), paddingBottom: Math.max(8, insets.bottom), backgroundColor: t.c.surface, borderTopWidth: 1, borderTopColor: t.c.border }}>
          {state.routes.map((r, i) => {
            const meta = TABS[r.name] ?? { label: r.name, icon: 'more' as IconName };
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
                <Icon name={meta.icon} size={22} color={on ? t.accent : t.c.muted} />
                <Text style={[t.type.micro, { color: on ? t.accent : t.c.muted, fontWeight: on ? '700' : '500' }]}>{meta.label}</Text>
              </Pressable>
            );
          })}
          <AssistantTab onPress={() => router.push('/assistant')} />
        </View>
      )}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="items" />
      <Tabs.Screen name="shopping" />
      <Tabs.Screen name="locations" />
    </Tabs>
  );
}
