import { availableModules, todayTaipei, type ModuleKey } from '@home/shared';
import { homeSummary } from './inventory';
import { itemsInRange } from './plans';
import { liveRows, type SyncState } from './sync';
import { shoppingViews } from './ledger';

/** 各模組的入口路由（#63：倉管入口改為物品頁，首頁是跨模組的「今天」） */
export const MODULE_ROUTE: Partial<Record<ModuleKey, string>> = { inventory: '/items', ledger: '/ledger', plans: '/plans', vehicle: '/vehicle', life: '/life', pet: '/pet' };

/**
 * 路由第一段屬於哪個模組（不在表內的是全家共用：今天、家庭與設定、通知、助手…）。
 * 親友圈（#95）分享的是倉管物品與借用狀態，歸在倉管（issue 112）：倉管上鎖時親友圈也要驗證、倉管停用時不能進。
 */
const AREA_MODULE: Record<string, ModuleKey> = {
  items: 'inventory', shopping: 'inventory', locations: 'inventory',
  item: 'inventory', asset: 'inventory', quantities: 'inventory', 'purchase-add': 'inventory', scan: 'inventory', purchase: 'inventory', 'used-up': 'inventory', circles: 'inventory',
  ledger: 'ledger', plans: 'plans', vehicle: 'vehicle', life: 'life', pet: 'pet', 'pet-ar': 'pet',
  // #80 家庭計劃的出席調查：家庭計劃上鎖或停用時一起擋
  polls: 'plans', anniversaries: 'plans', 'calendar-sync': 'plans',
};
export const areaModule = (area: string | undefined): ModuleKey | null => (area ? AREA_MODULE[area] ?? null : null);

/** 路由區域：略過路由群組（#63 底部分頁群組 `(tabs)` 內含今天、物品、採購與各模組），例 ['(tabs)', 'ledger', 'bills'] → 'ledger' */
export function areaOf(segments: readonly string[]): string | undefined {
  return segments.find((x) => !/^\(.*\)$/.test(x));
}

/** 已啟用的模組（排除尚未開放），依 registry 順序 */
export function enabledModuleKeys(s: SyncState): ModuleKey[] {
  const on = new Set(liveRows<{ key: string; isEnabled: boolean }>(s, 'module').filter((m) => m.isEnabled).map((m) => m.key));
  return availableModules().filter((m) => on.has(m.key)).map((m) => m.key);
}

export const isModuleOn = (s: SyncState, key: ModuleKey) => enabledModuleKeys(s).includes(key);

/** 開 App 的起始路由（#63）：跨模組的「今天」；模組都停用時到「家庭與設定」 */
export function startRoute(s: SyncState): string {
  return enabledModuleKeys(s).length ? '/home' : '/household';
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
  if (on.includes('pet')) out.pet = '一起做家事，寵物會長大';
  return out;
}

/** 模組內的子頁（#63：原本各模組自己的底部分頁，改為頁首分段切換） */
export const MODULE_SECTIONS: Record<string, Array<{ key: string; label: string; href: string }>> = {
  ledger: [{ key: 'index', label: '總覽', href: '/ledger' }, { key: 'bills', label: '固定支出', href: '/ledger/bills' }, { key: 'report', label: '報表', href: '/ledger/report' }, { key: 'budget', label: '預算', href: '/ledger/budget' }],
  plans: [{ key: 'index', label: '月曆', href: '/plans' }, { key: 'todos', label: '待辦', href: '/plans/todos' }, { key: 'meals', label: '吃飯', href: '/plans/meals' }, { key: 'goals', label: '目標', href: '/plans/goals' }],
  vehicle: [{ key: 'index', label: '總覽', href: '/vehicle' }, { key: 'insurance', label: '保險', href: '/vehicle/insurance' }, { key: 'booking', label: '調配', href: '/vehicle/booking' }, { key: 'stats', label: '統計', href: '/vehicle/stats' }],
  life: [{ key: 'index', label: '今天', href: '/life' }, { key: 'transit', label: '車班', href: '/life/transit' }, { key: 'settings', label: '設定', href: '/life/settings' }],
};

/** 目前網址是哪個模組的哪個子頁（不是子頁的，例如 /life/oil，回傳 null） */
const LIFE_PAGES = ['/life/transit', '/life/oil', '/life/invoice', '/life/suspension', '/life/almanac'];

export function sectionsFor(pathname: string, lifeOptions?: Array<{ key: string; label: string; href: string }> | null): { module: string; value: string; options: Array<{ key: string; label: string; href: string }> } | null {
  const path = pathname.split('?')[0].replace(/\/+$/, '') || '/';
  const module = path.split('/')[1] ?? '';
  // #64 生活資訊：分類列依使用者開啟的分類
  const options = module === 'life' && lifeOptions ? lifeOptions : MODULE_SECTIONS[module];
  const hit = options?.find((o) => o.href === path);
  if (options && hit) return { module, value: hit.key, options };
  // 生活資訊的分類頁（例：沒開的車班）仍顯示分類列，只是不選取任何一項
  if (module === 'life' && options && LIFE_PAGES.includes(path)) return { module, value: '', options };
  return null;
}
