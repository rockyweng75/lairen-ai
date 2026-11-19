import { Tabs } from 'expo-router';
import { ModuleTabBar } from '../../../components';
import { useTheme } from '../../../theme';

const TABS = { index: { label: '今天', icon: 'weather' }, transit: { label: '車班', icon: 'train' }, settings: { label: '設定', icon: 'settings' } } as const;

export default function LifeTabs() {
  const t = useTheme();
  return (
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.c.lifeBg } }} tabBar={({ state, navigateToTab }) => <ModuleTabBar tabs={TABS} state={state} navigateToTab={navigateToTab} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="transit" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}
