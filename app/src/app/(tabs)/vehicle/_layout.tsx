import { Stack } from 'expo-router';
import { VehicleSelection } from '../../../modules/vehicle/components/VehicleContext';
import { ThemeProvider, useTheme } from '../../../theme';

function VehicleStack() {
  const t = useTheme();
  return <Stack screenOptions={{ headerShown: false, animation: 'none', contentStyle: { backgroundColor: t.c.vehicleBg } }} />;
}

/** 車輛管理（#63：總覽、保險、調配、統計改為頁首分段切換，底部分頁全 App 統一） */
export default function VehicleLayout() {
  return (
    <ThemeProvider module="vehicle">
      <VehicleSelection>
        <VehicleStack />
      </VehicleSelection>
    </ThemeProvider>
  );
}
