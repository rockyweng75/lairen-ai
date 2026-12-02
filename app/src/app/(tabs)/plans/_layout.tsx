import { Stack } from 'expo-router';
import { ThemeProvider, useTheme } from '../../../theme';

function PlanStack() {
  const t = useTheme();
  return <Stack screenOptions={{ headerShown: false, animation: 'none', contentStyle: { backgroundColor: t.c.plansBg } }} />;
}

/** 家庭計劃（#63：月曆、待辦、吃飯、目標改為頁首分段切換，底部分頁全 App 統一） */
export default function PlansLayout() {
  return (
    <ThemeProvider module="plans">
      <PlanStack />
    </ThemeProvider>
  );
}
