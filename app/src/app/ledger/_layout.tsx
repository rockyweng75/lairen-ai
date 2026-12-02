import { Tabs } from 'expo-router';
import { ModuleTabBar, useRememberModule } from '../../components';
import { ThemeProvider, useTheme } from '../../theme';

const TABS = { index: { label: '總覽', icon: 'overview' }, bills: { label: '固定支出', icon: 'tax' }, report: { label: '報表', icon: 'report' }, budget: { label: '預算', icon: 'budget' } } as const;

function LedgerTabs() {
  const t = useTheme();
  return (
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.c.ledgerBg } }} tabBar={({ state, navigateToTab }) => <ModuleTabBar tabs={TABS} state={state} navigateToTab={navigateToTab} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="bills" />
      <Tabs.Screen name="report" />
      <Tabs.Screen name="budget" />
    </Tabs>
  );
}

export default function LedgerLayout() {
  useRememberModule('ledger');
  return (
    <ThemeProvider module="ledger">
      <LedgerTabs />
    </ThemeProvider>
  );
}
