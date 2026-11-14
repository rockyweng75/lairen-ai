import { Tabs } from 'expo-router';
import { ModuleTabBar } from '../../components';
import { ThemeProvider, useTheme } from '../../theme';

const TABS = { index: { label: '總覽', icon: '◉' }, report: { label: '報表', icon: '▤' }, budget: { label: '預算', icon: '◔' } };

function LedgerTabs() {
  const t = useTheme();
  return (
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.c.ledgerBg } }} tabBar={({ state, navigateToTab }) => <ModuleTabBar tabs={TABS} state={state} navigateToTab={navigateToTab} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="report" />
      <Tabs.Screen name="budget" />
    </Tabs>
  );
}

export default function LedgerLayout() {
  return (
    <ThemeProvider module="ledger">
      <LedgerTabs />
    </ThemeProvider>
  );
}
