import { Tabs } from 'expo-router';
import { ModuleTabBar } from '../../components/ModuleTabBar';
import { useRememberModule } from '../../components/ModuleHeader';
import { useTheme } from '../../theme';
import type { IconName } from '../../components/Icon';

const TABS: Record<string, { label: string; icon: IconName }> = {
  home: { label: '今天', icon: 'home' },
  items: { label: '物品', icon: 'items' },
  shopping: { label: '採購', icon: 'shopping' },
  locations: { label: '位置', icon: 'locations' },
};

/** 底部選單：今天（#63 跨模組）、物品、＃107「來人」（正中間）、採購、位置（家庭與設定移到模組選單） */
export default function TabsLayout() {
  useRememberModule('inventory');
  const t = useTheme();
  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.c.bg } }}
      tabBar={({ state, navigateToTab }) => <ModuleTabBar tabs={TABS} state={state} navigateToTab={navigateToTab} />}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="items" />
      <Tabs.Screen name="shopping" />
      <Tabs.Screen name="locations" />
    </Tabs>
  );
}
