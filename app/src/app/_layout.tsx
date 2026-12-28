import { setDevModules } from '@home/shared';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '../components';
import { PushScheduler } from '../features/PushScheduler';
import { PhoneAiSync } from '../features/PhoneAiSync';
import { ShareInHandler, ShareInProvider } from '../features/ShareIn';
import { WakeListener } from '../features/voice';
import { LairenHost, LairenProvider } from '../features/Lairen';
import { AppLockProvider } from '../features/AppLock';
import { ModuleGate } from '../features/ModuleLock';
import { useModuleLocks } from '../features/AppLock';
import { areaLockKey } from '../data/moduleLock';
import { DiagTracker } from '../features/DiagTracker';
import { RestoreNotice } from '../features/RestoreNotice';
import { RootErrorBoundary } from '../features/RootErrorBoundary';
import { installLogGuards } from '../data/errorLog';
import { PENDING_SYNC_KEY } from '../data/access';
import { areaAllowed, areaOf, startRoute } from '../data/modules';
import { persist } from '../data/persist';
import { afterInteractions } from '../data/afterInteractions';
import { MODULE_UI } from '../modules/ui';

// 開發用模組（範例模組，issue 251）只在開發版出現；匯出網頁版測試時用 EXPO_PUBLIC_DEV_MODULES=1 打開
setDevModules(__DEV__ || process.env.EXPO_PUBLIC_DEV_MODULES === '1');
import { SessionProvider, useSession } from '../data/session';
import { consentRedirect, useConsent } from '../data/legal';
import { ThemeProvider, useTheme } from '../theme';
import { fontFamily } from '../theme/tokens';
import { appModules } from '../modules/registry';

// #57：console 與全域錯誤先遮蔽（正式版不輸出 debug log）
installLogGuards();

/** 全家共用（不屬於任何模組）的路由區域；模組的區域由模組註冊表的 areas 宣告（issue 248） */
const CORE_AREAS = ['home', 'household', 'notifications', 'notification-settings', 'assistant', 'history', 'due', 'carrier', 'devices', 'security', 'feedback', 'legal', 'key-share', 'ask', 'link-commands', 'phone-ai', 'contacts', 'guides', 'tools', 'support', 'messages', 'magnifier'];
const READY_AREAS = [...CORE_AREAS, ...appModules().flatMap((m) => m.areas)];

/**
 * 使用聲明（#90）：這台裝置還沒同意（或文件主版本更新）時，一律先到 /consent（首次設定、加入家庭都在後面）。
 * 依家庭狀態導向：沒有家庭 → 開始設定；有家庭 → 跨模組的「今天」（#63；模組都停用時到家庭與設定，不需要帳號）。
 * 模組停用時，停在該模組畫面的會被導回起始模組。
 */
function Gate() {
  const { status, sync } = useSession();
  const segments = useSegments();
  const router = useRouter();
  const t = useTheme();
  // #63：底部分頁群組 (tabs) 內含今天、物品、採購與各模組，區域取第一個非群組的段落
  const area = areaOf(segments);
  // #94：所在模組還沒解鎖時，底下的畫面對輔助工具隱藏（只看得到解鎖面板）
  const { hidden } = useModuleLocks();
  const lockKey = areaLockKey(area);
  const moduleHidden = status === 'ready' && !!lockKey && hidden.has(lockKey);
  const consent = useConsent();

  useEffect(() => {
    if (status === 'loading' || consent.loading) return;
    const target =
      consentRedirect(consent.needed, area)
      ?? (consent.needed ? null
      : status === 'noHousehold' && area !== 'onboarding' && area !== 'feedback' && area !== 'legal' ? '/onboarding'
      : status === 'ready' && (!READY_AREAS.includes(area ?? '') || !areaAllowed(sync, area)) ? startRoute(sync)
      : null);
    if (!target) return;
    // 換區域時清掉舊的堆疊，避免返回鍵回到上一個區域
    if (router.canDismiss()) router.dismissAll();
    router.replace(target as never);
  }, [status, area, sync, router, consent.loading, consent.needed]);

  // 首次設定選了雲端硬碟或自架服務：進到模組後帶到同步設定（只帶一次）
  const pendingChecked = useRef(false);
  useEffect(() => {
    if (status !== 'ready') { pendingChecked.current = false; return; }
    if (pendingChecked.current || !READY_AREAS.includes(area ?? '')) return;
    pendingChecked.current = true;
    void persist.read<string>(PENDING_SYNC_KEY).then((target) => {
      if (!target) return;
      void persist.write(PENDING_SYNC_KEY, null);
      router.push(target as never);
    }).catch(() => 0);
  }, [status, area, router]);

  // #87：首頁畫好且互動（轉場動畫）結束後（RN 0.88 已移除 InteractionManager，改用下一畫格＋requestIdleCallback），才允許生活資訊請求；首次設定（onboarding）期間不發任何請求
  const onModuleScreen = status === 'ready' && READY_AREAS.includes(area ?? '');
  useEffect(() => {
    // 模組的就緒通知（issue 250；例：#87 生活資訊請求）
    const ready = (v: boolean) => MODULE_UI.forEach((m) => m.onAppReady?.(v));
    if (status === 'noHousehold') { ready(false); return; }
    if (!onModuleScreen) return;
    return afterInteractions(() => ready(true));
  }, [status, onModuleScreen]);

  if (status === 'loading' || consent.loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.bg }}>
        <ActivityIndicator color={t.accent} />
      </View>
    );
  }
  return (
    <>
      <View style={{ flex: 1 }} importantForAccessibility={moduleHidden ? 'no-hide-descendants' : 'auto'} aria-hidden={moduleHidden}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.c.bg } }} />
      </View>
      {/* #94 模組上鎖：所在模組還沒解鎖時蓋住畫面 */}
      {status === 'ready' ? <ModuleGate /> : null}
      {/* ＃107 來人面板（所有入口共用） */}
      {status === 'ready' ? <LairenHost /> : null}
    </>
  );
}

/** expo-router：畫面丟出例外時顯示（#86 可直接「回報這個問題」） */
export const ErrorBoundary = RootErrorBoundary;

export default function RootLayout() {
  // issue 223：手寫感字體（主紙用）。不等載入完成；還沒載入或缺字時用系統字體
  useFonts({ [fontFamily.hand]: require('../../assets/fonts/LXGWWenKaiTC-Regular.ttf') });
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ToastProvider>
          <AppLockProvider>
          <SessionProvider>
            <ShareInProvider>
            <LairenProvider>
              <StatusBar style="auto" />
              <Gate />
              <PushScheduler />
              <PhoneAiSync />
              <ShareInHandler />
              <WakeListener />
              <DiagTracker />
              {/* 模組的背景元件（issue 250；例：手機月曆同步、車輛資料遷移、親友圈同步） */}
              {MODULE_UI.map((m) => (m.Background ? <m.Background key={m.key} /> : null))}
              <RestoreNotice />
            </LairenProvider>
            </ShareInProvider>
          </SessionProvider>
          </AppLockProvider>
        </ToastProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
