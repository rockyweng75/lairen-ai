import { Tabs } from 'expo-router';
import { ModuleTabBar } from '../../components';
import { VehicleSelection } from '../../features/VehicleContext';
import { ThemeProvider, useTheme } from '../../theme';

const TABS = { index: { label: '總覽', icon: 'car' }, stats: { label: '統計', icon: 'stats' } } as const;

function VehicleTabs() {
  const t = useTheme();
  return (
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.c.vehicleBg } }} tabBar={({ state, navigateToTab }) => <ModuleTabBar tabs={TABS} state={state} navigateToTab={navigateToTab} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="stats" />
    </Tabs>
  );
}

export default function VehicleLayout() {
  return (
    <ThemeProvider module="vehicle">
      <VehicleSelection>
        <VehicleTabs />
      </VehicleSelection>
    </ThemeProvider>
  );
}
