import { nowTaipei } from '@home/shared';
import { liveRows } from '../../data/sync';
import type { AppModule } from '../types';
import { activeVehicles, bookingsOfRemovedMember } from './data';

/** 車輛管理：模組定義（issue 250 從 modules/builtin.ts 搬來）。名稱、資料表、依賴在 @home/shared 的 MODULE_REGISTRY */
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
  // #38 共用車預約：成員被移出時取消他還沒結束的預約（併進移除成員的同一個 Mutation）
  // 加油以外紀錄的收據照片、保單照片（#79；同步給家人、離開家庭時刪除）
  photos: (s) => [...liveRows<{ photo?: string | null }>(s, 'vehicleRecord'), ...liveRows<{ photo?: string | null }>(s, 'vehiclePolicy')].map((r) => r.photo ?? '').filter(Boolean),
  onMemberRemoved: (s, memberId) => bookingsOfRemovedMember(s, memberId, nowTaipei()).map((b) => ({ entity: 'vehicleBooking', entityId: b.id, kind: 'patch' as const, fields: { cancelled: true } })),
  // ＃108：線上 AI 只送車名（最多 20 個），不送車牌、里程、花費
  onlineNames: { max: 20, names: (s) => activeVehicles(s).map((v) => v.name), prompt: (names) => `家裡的車：${names.join('、')}。vehicle 用這些名稱。` },
  assistHelp: '記加油保養（「加油 1200 里程 35210」）',
};
