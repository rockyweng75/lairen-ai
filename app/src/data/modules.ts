import { availableModules, startModule, todayTaipei, type ModuleKey } from '@home/shared';
import { homeSummary } from './inventory';
import { itemsInRange } from './plans';
import { liveRows, type SyncState } from './sync';
import { shoppingViews } from './ledger';

/** 上次使用的模組（只存在這台裝置） */
export const LAST_MODULE_KEY = 'ui.lastModule';

/** 各模組的首頁路由 */
export const MODULE_ROUTE: Partial<Record<ModuleKey, string>> = { inventory: '/home', ledger: '/ledger', plans: '/plans', vehicle: '/vehicle', life: '/life' };

/**
 * 路由第一段屬於哪個模組（不在表內的是全家共用：家庭與設定、通知、助手…）。
 * 親友圈（#95）分享的是倉管物品與借用狀態，歸在倉管（issue 112）：倉管上鎖時親友圈也要驗證、倉管停用時不能進。
 */
const AREA_MODULE: Record<string, ModuleKey> = {
  '(tabs)': 'inventory', item: 'inventory', asset: 'inventory', quantities: 'inventory', 'purchase-add': 'inventory', scan: 'inventory', purchase: 'inventory', 'used-up': 'inventory', circles: 'inventory',
  ledger: 'ledger', plans: 'plans', vehicle: 'vehicle', life: 'life',
  // #80 家庭計劃的出席調查：家庭計劃上鎖或停用時一起擋
  polls: 'plans', anniversaries: 'plans', 'calendar-sync': 'plans',
};
export const areaModule = (area: string | undefined): ModuleKey | null => (area ? AREA_MODULE[area] ?? null : null);

/** 已啟用的模組（排除尚未開放），依 registry 順序 */
export function enabledModuleKeys(s: SyncState): ModuleKey[] {
  const on = new Set(liveRows<{ key: string; isEnabled: boolean }>(s, 'module').filter((m) => m.isEnabled).map((m) => m.key));
  return availableModules().filter((m) => on.has(m.key)).map((m) => m.key);
}

export const isModuleOn = (s: SyncState, key: ModuleKey) => enabledModuleKeys(s).includes(key);

/** 開 App 的起始路由：上次使用的模組，否則第一個啟用的模組；都停用時到「家庭與設定」 */
export function startRoute(s: SyncState, last: string | null | undefined): string {
  const key = startModule(enabledModuleKeys(s), last);
  return (key && MODULE_ROUTE[key]) ?? '/household';
}

/** 這個路由區域在目前的模組設定下能不能進（模組停用時導回起始路由） */
export function areaAllowed(s: SyncState, area: string | undefined): boolean {
  const m = areaModule(area);
  return !m || enabledModuleKeys(s).includes(m);
}

/** 模組選單上的今日摘要，例：「待買 6・快到期 2」「今天 2 件」 */
export function moduleSummaries(s: SyncState, today = todayTaipei()): Partial<Record<ModuleKey, string>> {
  const out: Partial<Record<ModuleKey, string>> = {};
  const on = enabledModuleKeys(s);
  if (on.includes('inventory')) {
    const shopping = shoppingViews(s, () => '').length;
    const expiring = homeSummary(s, today).expiringSoon.length;
    out.inventory = shopping || expiring ? [shopping ? `待買 ${shopping}` : '', expiring ? `快到期 ${expiring}` : ''].filter(Boolean).join('・') : '沒有待處理';
  }
  if (on.includes('ledger')) {
    const month = today.slice(0, 7);
    const n = liveRows<{ date: string | null; ownerUserId: string | null }>(s, 'ledgerEntry').filter((e) => !e.ownerUserId && e.date?.startsWith(month)).length;
    out.ledger = n ? `本月 ${n} 筆共用帳` : '本月還沒有記帳';
  }
  if (on.includes('plans')) {
    const n = itemsInRange(s, today, today, null).filter((x) => !x.done).length;
    out.plans = n ? `今天 ${n} 件` : '今天沒有安排';
  }
  if (on.includes('vehicle')) {
    const n = liveRows(s, 'vehicle').length;
    out.vehicle = n ? `${n} 台車` : '還沒有車輛';
  }
  if (on.includes('life')) out.life = '天氣・車班・油價';
  return out;
}
