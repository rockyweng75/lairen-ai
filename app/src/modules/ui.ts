import { petUi } from './pet/ui';
import type { ModuleUi } from './types';

/**
 * 模組的畫面擴充點註冊表（issue 248）：首頁卡片、通知設定、推播、桌面小工具。
 * 只有畫面層（app、features、widgets）可以載入；資料層請用 modules/registry.ts。
 */
export const MODULE_UI: readonly ModuleUi[] = [petUi];

export const moduleUi = (key: string): ModuleUi | undefined => MODULE_UI.find((m) => m.key === key);
