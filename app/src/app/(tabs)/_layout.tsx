import { bottomTabs } from '@home/shared';
import { Tabs } from 'expo-router';
import { useMemo } from 'react';
import { ModuleTabBar } from '../../components/ModuleTabBar';
import { enabledModuleKeys } from '../../data/modules';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';
import type { IconName } from '../../components/Icon';

const TABS: Record<string, { label: string; icon: IconName }> = {
  home: { label: '今天', icon: 'home' },
  items: { label: '物品', icon: 'items' },
  shopping: { label: '採購', icon: 'shopping' },
  ledger: { label: '家計簿', icon: 'wallet' },
  plans: { label: '家庭計劃', icon: 'calendar' },
  vehicle: { label: '車輛', icon: 'car' },
  life: { label: '生活資訊', icon: 'weather' },
};

/**
 * 全 App 統一的底部分頁（#63）：今天、物品、＃107「來人」（正中間）、採購、家計簿；
 * 未開啟的模組由下一個常用模組補位（家庭計劃 → 車輛 → 生活資訊）。不在底部的模組從今天頁卡片或模組選單進入。
 * 各模組自己的子頁（報表、預算…）改為頁首分段切換（ModuleHeader）。
 */
export default function TabsLayout() {
  const t = useTheme();
  const { sync } = useSession();
  const slots = useMemo(() => bottomTabs(enabledModuleKeys(sync)), [sync]);
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.c.bg } }}
      tabBar={({ state, navigateToTab }) => <ModuleTabBar tabs={TABS} slots={slots} state={state} navigateToTab={navigateToTab} />}
    >
      {Object.keys(TABS).map((name) => <Tabs.Screen key={name} name={name} />)}
    </Tabs>
  );
}
