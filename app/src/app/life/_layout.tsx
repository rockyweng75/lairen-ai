import { Stack } from 'expo-router';
import { useRememberModule } from '../../components';
import { ThemeProvider, useTheme } from '../../theme';

function LifeStack() {
  const t = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.c.lifeBg } }} />;
}

/** 生活資訊模組（#46）：今天、車班、設定＋助手；油價走勢等子頁面疊在上面 */
export default function LifeLayout() {
  useRememberModule('life');
  return (
    <ThemeProvider module="life">
      <LifeStack />
    </ThemeProvider>
  );
}
