import { Tabs } from 'expo-router';
import { ModuleTabBar, useRememberModule } from '../../components';
import { VehicleSelection } from '../../features/VehicleContext';
import { ThemeProvider, useTheme } from '../../theme';

const TABS = { index: { label: '總覽', icon: 'car' }, insurance: { label: '保險', icon: 'insurance' }, booking: { label: '調配', icon: 'calendar' }, stats: { label: '統計', icon: 'stats' } } as const;

function VehicleTabs() {
  const t = useTheme();
  return (
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.c.vehicleBg } }} tabBar={({ state, navigateToTab }) => <ModuleTabBar tabs={TABS} state={state} navigateToTab={navigateToTab} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="insurance" />
      <Tabs.Screen name="booking" />
      <Tabs.Screen name="stats" />
    </Tabs>
  );
}

export default function VehicleLayout() {
  useRememberModule('vehicle');
  return (
    <ThemeProvider module="vehicle">
      <VehicleSelection>
        <VehicleTabs />
      </VehicleSelection>
    </ThemeProvider>
  );
}
