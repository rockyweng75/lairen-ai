import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '../components';
import { PushScheduler } from '../features/PushScheduler';
import { ShareInHandler, ShareInProvider } from '../features/ShareIn';
import { SessionProvider, useSession } from '../data/session';
import { ThemeProvider, useTheme } from '../theme';

const READY_AREAS = ['(tabs)', 'item', 'asset', 'quantities', 'purchase-add', 'modules', 'ledger', 'scan', 'plans', 'vehicle', 'notifications', 'notification-settings', 'assistant', 'history', 'due', 'purchase', 'carrier', 'used-up'];

/** 依家庭狀態導向：沒有家庭 → 開始設定；有家庭 → 首頁（不需要帳號） */
function Gate() {
  const { status } = useSession();
  const segments = useSegments();
  const router = useRouter();
  const t = useTheme();

  useEffect(() => {
    if (status === 'loading') return;
    const area = segments[0];
    const target =
      status === 'noHousehold' && area !== 'onboarding' ? '/onboarding'
      : status === 'ready' && !READY_AREAS.includes(area ?? '') ? '/home'
      : null;
    if (!target) return;
    // 換區域時清掉舊的堆疊，避免返回鍵回到上一個區域
    if (router.canDismiss()) router.dismissAll();
    router.replace(target);
  }, [status, segments, router]);

  if (status === 'loading') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.bg }}>
        <ActivityIndicator color={t.accent} />
      </View>
    );
  }
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.c.bg } }} />;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ToastProvider>
          <SessionProvider>
            <ShareInProvider>
              <StatusBar style="auto" />
              <Gate />
              <PushScheduler />
              <ShareInHandler />
            </ShareInProvider>
          </SessionProvider>
        </ToastProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
