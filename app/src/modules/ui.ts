import { inventoryUi } from './inventory/ui';
import { lifeUi } from './life/ui';
import { petUi } from './pet/ui';
import { plansUi } from './plans/ui';
import { vehicleUi } from './vehicle/ui';
import { sampleUi } from './sample/ui';
// new-module: import（腳手架在這行之前插入，請保留）
import type { ModuleUi } from './types';

/**
 * 模組的畫面擴充點註冊表（issue 248）：首頁卡片與置頂警示、背景元件、通知設定、推播、桌面小工具、動態分段。
 * 只有畫面層（app、features、widgets）可以載入；資料層請用 modules/registry.ts。
 */
export const MODULE_UI: readonly ModuleUi[] = [inventoryUi, plansUi, vehicleUi, lifeUi, petUi, sampleUi/* new-module: list */];

export const moduleUi = (key: string): ModuleUi | undefined => MODULE_UI.find((m) => m.key === key);

/** 各模組的動態頁首分段（ModuleUi.useSections）；MODULE_UI 固定不變，hook 呼叫順序穩定 */
export function useModuleSections(): Record<string, ReadonlyArray<{ key: string; label: string; href: string }> | null> {
  const out: Record<string, ReadonlyArray<{ key: string; label: string; href: string }> | null> = {};
  for (const m of MODULE_UI) if (m.useSections) out[m.key] = m.useSections();
  return out;
}
