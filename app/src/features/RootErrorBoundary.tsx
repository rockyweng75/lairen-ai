import { router } from 'expo-router';
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { Button } from '../components/Button';
import { captureError } from '../data/errorLog';
import { useTheme } from '../theme';

/**
 * 畫面錯誤（expo-router ErrorBoundary，#86）：記進錯誤紀錄與診斷日誌（已遮蔽），提供「回報這個問題」與「再試一次」。
 * 顯示時整個版面（含 ThemeProvider）已卸下，只用預設主題與不依賴 context 的元件；錯誤原文不顯示在畫面上。
 */
export function RootErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const t = useTheme();
  useEffect(() => { captureError('error', '畫面錯誤', error); }, [error]);
  const report = () => {
    try { router.replace('/feedback?from=error' as never); } catch { /* 導覽還沒準備好：重試後再從設定進入 */ }
    void retry();
  };
  return (
    <View style={{ flex: 1, backgroundColor: t.c.bg, padding: t.space[6], justifyContent: 'center', gap: t.space[4] }} testID="error-boundary">
      <Text accessibilityRole="header" style={[t.type.title, { color: t.c.ink }]}>畫面出了問題</Text>
      <Text style={[t.type.body, { color: t.c.ink2 }]}>資料都還在。可以再試一次；如果一直發生，請回報給開發者，錯誤紀錄會自動附上（已遮蔽個人資料）。</Text>
      <Button label="回報這個問題" icon="send" block onPress={report} testID="error-boundary-report" />
      <Button label="再試一次" variant="outline" block onPress={() => void retry()} testID="error-boundary-retry" />
    </View>
  );
}
