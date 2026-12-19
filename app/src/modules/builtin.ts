import { liveRows } from '../data/sync';
import { homeSummary } from '../data/inventory';
import { shoppingViews } from '../data/ledger';
import { itemsInRange } from '../data/plans';
import type { AppModule } from './types';

/**
 * 相容層（issue 248）：尚未搬進 modules/<key>/ 的內建模組，先在這裡註冊，行為與搬遷前相同。
 * issue 250 逐一搬遷後刪除這個檔案。
 */

export const inventoryModule: AppModule = {
  key: 'inventory',
  // #63：倉管入口改為物品頁，首頁是跨模組的「今天」
  route: '/items',
  // 親友圈（#95）分享的是倉管物品與借用狀態，歸在倉管（issue 112）：倉管上鎖時親友圈也要驗證、倉管停用時不能進
  areas: ['items', 'shopping', 'locations', 'item', 'asset', 'quantities', 'purchase-add', 'scan', 'purchase', 'used-up', 'circles'],
  accent: 'inventory',
  summary: (s, today) => {
    const shopping = shoppingViews(s, () => '').length;
    const expiring = homeSummary(s, today).expiringSoon.length;
    return shopping || expiring ? [shopping ? `待買 ${shopping}` : '', expiring ? `快到期 ${expiring}` : ''].filter(Boolean).join('・') : '沒有待處理';
  },
};

export const ledgerModule: AppModule = {
  key: 'ledger',
  route: '/ledger',
  areas: ['ledger'],
  accent: 'ledger',
  sections: [{ key: 'index', label: '總覽', href: '/ledger' }, { key: 'bills', label: '固定支出', href: '/ledger/bills' }, { key: 'report', label: '報表', href: '/ledger/report' }, { key: 'budget', label: '預算', href: '/ledger/budget' }],
  summary: (s, today) => {
    const month = today.slice(0, 7);
    const n = liveRows<{ date: string | null; ownerUserId: string | null }>(s, 'ledgerEntry').filter((e) => !e.ownerUserId && e.date?.startsWith(month)).length;
    return n ? `本月 ${n} 筆共用帳` : '本月還沒有記帳';
  },
};

export const plansModule: AppModule = {
  key: 'plans',
  route: '/plans',
  // #80 家庭計劃的出席調查、紀念日、手機月曆：家庭計劃上鎖或停用時一起擋
  areas: ['plans', 'polls', 'anniversaries', 'calendar-sync'],
  accent: 'plans',
  sections: [{ key: 'index', label: '月曆', href: '/plans' }, { key: 'todos', label: '待辦', href: '/plans/todos' }, { key: 'meals', label: '吃飯', href: '/plans/meals' }, { key: 'goals', label: '目標', href: '/plans/goals' }],
  summary: (s, today) => {
    const n = itemsInRange(s, today, today, null).filter((x) => !x.done).length;
    return n ? `今天 ${n} 件` : '今天沒有安排';
  },
};

export const vehicleModule: AppModule = {
  key: 'vehicle',
  route: '/vehicle',
  areas: ['vehicle'],
  accent: 'vehicle',
  sections: [{ key: 'index', label: '總覽', href: '/vehicle' }, { key: 'insurance', label: '保險', href: '/vehicle/insurance' }, { key: 'booking', label: '調配', href: '/vehicle/booking' }, { key: 'stats', label: '統計', href: '/vehicle/stats' }],
  summary: (s) => {
    const n = liveRows(s, 'vehicle').length;
    return n ? `${n} 台車` : '還沒有車輛';
  },
};

export const lifeModule: AppModule = {
  key: 'life',
  route: '/life',
  areas: ['life'],
  accent: 'life',
  sections: [{ key: 'index', label: '今天', href: '/life' }, { key: 'settings', label: '設定', href: '/life/settings' }],
  summary: () => '天氣・車班・油價',
  // #46 生活資訊推播（降雨、節日…）：同一天同一種只送一次，紀錄保留 70 天
  pushPrefixes: [{ prefix: 'life.', keepMs: 70 * 86400000 }],
};
