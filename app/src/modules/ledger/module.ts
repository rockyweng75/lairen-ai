import { liveRows } from '../../data/sync';
import type { AppModule } from '../types';

/** 家計簿：模組定義（issue 250 從 modules/builtin.ts 搬來）。名稱、資料表、依賴在 @home/shared 的 MODULE_REGISTRY */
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
  assistHelp: '記一筆或繳費（「午餐 120」「管理費 2000 每月 10 號」）',
};
