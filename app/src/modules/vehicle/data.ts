import type { RecordLike, VehicleLike } from '@home/shared';
import { completeOdometer, compulsoryLapse, currentPolicies, isActiveVehicle, VEHICLE_SCHEMA, vehicleStats, type CompulsoryLapse, type BookingLike, type ClaimStatus, type PolicyLike, type ServiceItemLike } from '@home/shared';

import { getRow, liveRows, type SyncState } from '../../data/sync';

export interface VehicleRow extends VehicleLike { /** #81 排氣量 cc、用途（估算牌照稅、燃料費） */ displacement?: number | null; /** issue 165 出廠月份 */ madeMonth?: number | null; use?: 'private' | 'business' | null; model: string; year: number | null; plate: string; warrantyUntil?: string | null; warrantyKm?: number | null; extWarrantyUntil?: string | null; extWarrantyKm?: number | null; isDeleted: boolean; createdAt: string }
export interface VehicleRecordRow extends RecordLike { ledgerEntryId: string | null; serviceItemIds?: string[]; policyId?: string | null; /** 收據照片雜湊（#79） */ photo?: string | null; operationId: string; isDeleted: boolean; createdAt: string }

export const vehicles = (s: SyncState) => liveRows<VehicleRow>(s, 'vehicle').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
/** issue 165-B 使用中的車（已出售、不再使用的不提醒、不出現在調配） */
export const activeVehicles = (s: SyncState) => vehicles(s).filter(isActiveVehicle);
export const vehicleById = (s: SyncState, id: string) => getRow<VehicleRow>(s, 'vehicle', id);
/** 某車的紀錄，新到舊 */
export const recordsOf = (s: SyncState, vehicleId: string) =>
  liveRows<VehicleRecordRow>(s, 'vehicleRecord').filter((r) => r.vehicleId === vehicleId).sort((a, b) => b.date.localeCompare(a.date) || (b.odometer ?? 0) - (a.odometer ?? 0) || b.createdAt.localeCompare(a.createdAt));

// ── #38 保險、保養項目、共用車調配 ──

export interface PolicyRow extends PolicyLike { recordId: string | null; /** issue 165 分期繳連結的固定支出 */ billId?: string | null; photo?: string | null; isDeleted: boolean; createdAt: string }
export interface ClaimRow { id: string; policyId: string; date: string; reason: string; amount: number | null; status: ClaimStatus; isDeleted: boolean; createdAt: string }
export interface ServiceItemRow extends ServiceItemLike { isDeleted: boolean; createdAt: string }
export interface BookingRow extends BookingLike { isDeleted: boolean; createdAt: string }
/** 預約備註：只有預約人看得到（內容用個人金鑰加密） */
export interface BookingNoteRow { id: string; ownerUserId: string; sealed: string; isDeleted: boolean }

export const policiesOf = (s: SyncState, vehicleId: string) => liveRows<PolicyRow>(s, 'vehiclePolicy').filter((p) => p.vehicleId === vehicleId).sort((a, b) => b.endDate.localeCompare(a.endDate));
export const currentPoliciesOf = (s: SyncState, vehicleId: string) => currentPolicies(policiesOf(s, vehicleId));
export const claimsOf = (s: SyncState, policyId: string) => liveRows<ClaimRow>(s, 'vehicleClaim').filter((c) => c.policyId === policyId).sort((a, b) => b.date.localeCompare(a.date));
export const serviceItemsOf = (s: SyncState, vehicleId: string) => liveRows<ServiceItemRow>(s, 'serviceItem').filter((i) => i.vehicleId === vehicleId).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.name.localeCompare(b.name));
/** 成員被移出時要取消的預約：他還沒結束、沒取消、沒還車的（留著會一直佔住共用車）；過去的保留當紀錄 */
export const bookingsOfRemovedMember = (s: SyncState, memberId: string, now: string) =>
  allBookings(s).filter((b) => b.memberId === memberId && !b.cancelled && !b.returnedAt && b.end > now);
export const allBookings = (s: SyncState) => liveRows<BookingRow>(s, 'vehicleBooking').sort((a, b) => a.start.localeCompare(b.start));
/** issue 165-B：使用中的車的預約（車已刪除、出售、不再使用的不提醒、不進行事曆）；紀錄與衝突檢查仍用 allBookings */
export function activeBookings(s: SyncState) {
  const ok = new Set(activeVehicles(s).map((v) => v.id));
  return allBookings(s).filter((b) => ok.has(b.vehicleId));
}
export const sharedVehicles = (s: SyncState) => activeVehicles(s).filter((v) => v.shared);
/** issue 165-B 強制險已過期的使用中車輛（過期最久的在前） */
export function compulsoryLapses(s: SyncState, today: string): Array<{ vehicle: VehicleRow; lapse: CompulsoryLapse }> {
  const out: Array<{ vehicle: VehicleRow; lapse: CompulsoryLapse }> = [];
  for (const v of activeVehicles(s)) {
    const lapse = compulsoryLapse(policiesOf(s, v.id), today);
    if (lapse) out.push({ vehicle: v, lapse });
  }
  return out.sort((a, b) => b.lapse.daysOver - a.lapse.daysOver);
}
/** 預約用車的提示：強制險過期時提醒（不擋） */
export function lapseHint(s: SyncState, vehicleId: string, today: string): string | null {
  const v = vehicleById(s, vehicleId);
  const lapse = v ? compulsoryLapse(policiesOf(s, v.id), today) : null;
  return v && lapse ? `${v.name}強制險已過期 ${lapse.daysOver} 天，開車上路前請先續保` : null;
}

/** 還沒移轉成新結構的車（舊的保險到期、保養週期欄位） */
export const vehiclesToMigrate = (s: SyncState) => vehicles(s).filter((v) => (v.schema ?? 1) < VEHICLE_SCHEMA);

/** 每天平均里程（用統計的月均里程；資料不足時 null），給只有里程的到期項目推估日期 */
export function kmPerDay(s: SyncState, v: VehicleRow, today: string): number | null {
  const from = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const st = vehicleStats(recordsOf(s, v.id), from, today, [{ date: v.odometerAt, odometer: v.odometer }]);
  return st.monthlyKm ? st.monthlyKm / 30 : null;
}

/**
 * 助手快速里程：「家用車 48500」「家用車里程 500」「機車 12,345 km」→ 車輛與補位後的里程（只打後幾碼也可以）。
 * 只有一台車時可省略車名（「里程 48500」）。只解析，不寫入：由快速里程面板讓使用者確認。
 */
export function parseOdometerCommand(text: string, list: Array<{ id: string; name: string; odometer: number }>): { vehicleId: string; name: string; km: number } | null {
  const t = text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/(\d),(\d{3})/g, '$1$2').trim();
  const m = t.match(/^(.*?)\s*(?:里程(?:數)?|跑了|到了)?\s*[:：]?\s*(\d{1,7})\s*(?:km|公里|KM)?$/);
  if (!m) return null;
  const name = m[1].replace(/(的)?(里程(?:數)?|跑了|到了)$/, '').trim();
  const hit = name ? [...list].sort((a, b) => b.name.length - a.name.length).find((v) => name === v.name || name.includes(v.name)) : list.length === 1 && /里程/.test(t) ? list[0] : undefined;
  if (!hit) return null;
  const km = completeOdometer(hit.odometer, m[2]);
  return km == null ? null : { vehicleId: hit.id, name: hit.name, km };
}
