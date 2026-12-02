import { Stack } from 'expo-router';
import { ThemeProvider, useTheme } from '../../../theme';

function LedgerStack() {
  const t = useTheme();
  return <Stack screenOptions={{ headerShown: false, animation: 'none', contentStyle: { backgroundColor: t.c.ledgerBg } }} />;
}

/** 家計簿（#63：總覽、固定支出、報表、預算改為頁首分段切換，底部分頁全 App 統一） */
export default function LedgerLayout() {
  return (
    <ThemeProvider module="ledger">
      <LedgerStack />
    </ThemeProvider>
  );
}
