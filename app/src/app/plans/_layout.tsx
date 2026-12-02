import { Tabs } from 'expo-router';
import { ModuleTabBar, useRememberModule } from '../../components';
import { ThemeProvider, useTheme } from '../../theme';

const TABS = { index: { label: '月曆', icon: 'calendar' }, todos: { label: '待辦', icon: 'todo' }, meals: { label: '吃飯', icon: 'dining' }, goals: { label: '目標', icon: 'goal' } } as const;

function PlanTabs() {
  const t = useTheme();
  return (
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.c.plansBg } }} tabBar={({ state, navigateToTab }) => <ModuleTabBar tabs={TABS} state={state} navigateToTab={navigateToTab} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="todos" />
      <Tabs.Screen name="meals" />
      <Tabs.Screen name="goals" />
    </Tabs>
  );
}

export default function PlansLayout() {
  useRememberModule('plans');
  return (
    <ThemeProvider module="plans">
      <PlanTabs />
    </ThemeProvider>
  );
}
