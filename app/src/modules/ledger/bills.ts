import {
  billPeriodLabel, dateAt, RETIRED_LABEL, estimateAmount, formatNtd, fuelFeeFor, licenseTaxPlan, monthBills, openDues, remindDates, remindStage, billDueText,
  type BillDue, type BillLike, type BillPaymentLike, type NotifyCandidate, type NotifySettings, type OfficeCalendar, type PlanReminder, type VehicleUse,
} from '@home/shared';
import { getRow, liveRows, type SyncState } from '../../data/sync';
import { vehicles, type VehicleRow } from '../vehicle/data';

/**
 * 固定支出與繳費提醒（#81）App 端：帳單與繳費紀錄的資料列、個人帳解密、辦公日曆快取、通知與推播預排。
 * 個人帳的帳單與繳費紀錄用個人金鑰加密（sealed），只有本人裝置解得開，也只在本人裝置提醒。
 */

export type BillFields = Omit<BillLike, 'id' | 'ownerUserId'>;
export interface BillRow extends Partial<BillFields> { id: string; ownerUserId: string | null; sealed?: string | null; isDeleted: boolean; createdAt: string }
export interface PaymentFields extends Omit<BillPaymentLike, never> { paymentMethod?: string | null }
export interface BillPaymentRow extends Partial<PaymentFields> { id: string; ownerUserId: string | null; sealed?: string | null; operationId?: string | null; isDeleted: boolean; createdAt: string }
export interface PaymentView extends PaymentFields { id: string; ownerUserId: string | null; operationId: string | null }

/** 解開個人帳（session.openPrivate）；沒有時個人帳一律不顯示 */
export type PrivateOpener = <T>(sealed: string) => T | null;

const BILL_FIELDS = ['name', 'kind', 'category', 'frequency', 'months', 'dueDay', 'windowStart', 'dueOffset', 'amount', 'estimate', 'remindDays', 'paymentMethod', 'vehicleId', 'policyId', 'taxKey', 'startDate', 'endDate', 'firstAmount', 'active'] as const;
export function pickBillFields(f: BillFields): BillFields {
  const out: Record<string, unknown> = {};
  for (const k of BILL_FIELDS) out[k] = (f as unknown as Record<string, unknown>)[k] ?? null;
  return out as unknown as BillFields;
}

/**
 * issue 165-B：帳單綁的車已出售、不再使用或已刪除時不提醒（回傳原因；null＝照常）。
 * 只影響提醒與待繳，帳單自己的「暫停」不動，車恢復使用就照常提醒。
 */
export function billVehicleOff(s: SyncState, vehicleId: string | null | undefined): string | null {
  if (!vehicleId) return null;
  const v = getRow<VehicleRow>(s, 'vehicle', vehicleId);
  if (!v || v.isDeleted) return '車輛已刪除';
  return v.retired ? `車輛${RETIRED_LABEL[v.retired]}` : null;
}

export type BillView = BillLike & { vehicleOff?: string | null };

/** 看得到的帳單：共用全部；個人帳只有本人且解得開的 */
export function billViews(s: SyncState, me: string | null, open: PrivateOpener | null): BillView[] {
  const out: BillView[] = [];
  for (const r of liveRows<BillRow>(s, 'recurringBill')) {
    let f: BillFields | null;
    if (r.ownerUserId) {
      if (r.ownerUserId !== me || !r.sealed || !open) continue;
      f = open<BillFields>(r.sealed);
      if (!f) continue;
    } else f = r as BillFields;
    out.push({ ...pickBillFields(f), remindDays: f.remindDays ?? [7, 1], months: f.months ?? [], active: f.active !== false, id: r.id, ownerUserId: r.ownerUserId, vehicleOff: billVehicleOff(s, f.vehicleId) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function paymentViews(s: SyncState, me: string | null, open: PrivateOpener | null): PaymentView[] {
  const out: PaymentView[] = [];
  for (const r of liveRows<BillPaymentRow>(s, 'billPayment')) {
    let f: PaymentFields | null;
    if (r.ownerUserId) {
      if (r.ownerUserId !== me || !r.sealed || !open) continue;
      f = open<PaymentFields>(r.sealed);
      if (!f) continue;
    } else f = r as PaymentFields;
    out.push({ billId: f.billId, period: f.period, paidAt: f.paidAt, amount: f.amount ?? null, entryId: f.entryId ?? null, skipped: !!f.skipped, paymentMethod: f.paymentMethod ?? null, id: r.id, ownerUserId: r.ownerUserId, operationId: r.operationId ?? null });
  }
  return out;
}

/** 上次付款方式（同一張帳單最近一次已繳；沒有用帳單設定、再沒有現金） */
export function lastPaymentMethod(b: BillLike, payments: readonly PaymentView[]): string {
  const last = payments.filter((p) => p.billId === b.id && !p.skipped && p.paymentMethod).sort((a, c) => c.paidAt.localeCompare(a.paidAt))[0];
  return last?.paymentMethod ?? b.paymentMethod ?? 'Cash';
}

// ── 辦公日曆（#49，只讀 lifeFetcher 快取；不論生活資訊是否開啟都會抓） ──

let calendar: OfficeCalendar | null = null;
const calListeners = new Set<() => void>();
export const billCalendar = () => calendar;
export function setBillCalendar(c: OfficeCalendar | null) {
  calendar = c;
  calListeners.forEach((cb) => cb());
}
export const onBillCalendar = (cb: () => void) => { calListeners.add(cb); return () => { calListeners.delete(cb); }; };
// ── 待繳 ──

export function allOpenDues(bills: readonly BillView[], payments: readonly BillPaymentLike[], today: string, cal: OfficeCalendar | null = calendar): BillDue[] {
  // 綁的車停用或刪除的帳單不列（issue 165-B）
  return bills.filter((b) => !b.vehicleOff).flatMap((b) => openDues(b, payments, today, cal)).sort((a, b) => a.due.localeCompare(b.due) || a.bill.name.localeCompare(b.bill.name));
}

/** 今天頁與固定支出頁「快到期」：逾期、今天、進入提醒天數的 */
export const urgentDues = (list: readonly BillDue[]) => list.filter((d) => d.status === 'overdue' || d.status === 'today' || d.status === 'soon');

export function billMonth(bills: readonly BillView[], payments: readonly BillPaymentLike[], month: string, today: string, cal: OfficeCalendar | null = calendar) {
  // 綁的車停用或刪除：已繳、略過的照樣算進這個月，待繳的不列（issue 165-B）
  return monthBills(bills, payments, month, today, cal).filter((d) => !(d.bill as BillView).vehicleOff || d.status === 'paid' || d.status === 'skipped');
}

/** 依車輛排氣量估算牌照稅、燃料費（車輛加填「排氣量 cc」與用途）；不知道時 null */
export function vehicleFeeEstimate(v: Pick<VehicleRow, 'kind'> & { displacement?: number | null; use?: VehicleUse | null }, taxKey: string | null | undefined): number | null {
  const input = { kind: v.kind, cc: v.displacement ?? null, use: v.use ?? 'private' };
  // 營業用牌照稅分兩期：回每期金額
  if (taxKey === 'licenseTax') return licenseTaxPlan(input).amount;
  if (taxKey === 'fuelFee') return fuelFeeFor(input);
  return null;
}

/** 由車輛管理接手的稅費（有對應帳單的車，車輛提醒就不重複） */
export function billTaxVehicles(bills: readonly BillLike[]): Set<string> {
  const out = new Set<string>();
  for (const b of bills) if (b.active && b.vehicleId && (b.taxKey === 'licenseTax' || b.taxKey === 'fuelFee')) out.add(`${b.vehicleId}:${b.taxKey}`);
  return out;
}

// ── 通知與推播 ──

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
function title(d: BillDue): string {
  if (d.status === 'overdue') return `${d.bill.name}已逾期 ${-d.daysLeft} 天`;
  if (d.status === 'today') return `${d.bill.name}今天截止`;
  if (d.daysLeft === 1) return `${d.bill.name}明天截止`;
  return `${d.bill.name}・${d.daysLeft} 天後截止`;
}
const body = (d: BillDue) => [billDueText(d), d.amount != null ? `約 ${formatNtd(d.amount)}` : '金額待輸入', d.unknown ? '假日資料未更新' : null].filter(Boolean).join('・');

/**
 * 繳費通知：進入提醒天數（預設前 7 天、前 1 天）起到標記已繳或略過為止；換提醒階段是新的一則（前 7 天、前 1 天、逾期各提醒一次）。
 * 提醒時刻＝那天的個人摘要時間。個人帳的只給本人（owners＝本人）。
 */
export function billCandidates(bills: readonly BillLike[], payments: readonly BillPaymentLike[], today: string, settings: NotifySettings, cal: OfficeCalendar | null = calendar): NotifyCandidate[] {
  const out: NotifyCandidate[] = [];
  for (const d of allOpenDues(bills, payments, today, cal)) {
    const stage = remindStage(d.due, today, d.bill.remindDays);
    if (!stage) continue;
    const date = remindDates(d.due, d.bill.remindDays).find((r) => r.stage === stage)?.date ?? today;
    out.push({
      key: `bill:${d.bill.id}:${d.period}:${stage}`, category: 'Bill', title: title(d), body: body(d), action: 'payBill', actionLabel: '標記已繳',
      date, due: d.due, owners: d.bill.ownerUserId ? [d.bill.ownerUserId] : [], at: dateAt(date, settings.digestTime), url: `/ledger/bills?pay=${d.bill.id}:${d.period}`,
      ref: { billId: d.bill.id, period: d.period, ...(d.bill.ownerUserId ? { personal: '1' } : {}) },
    });
  }
  return out;
}

/** 還沒到的提醒階段（推播預排 14 天內，App 關著也準時送） */
export function billReminders(bills: readonly BillLike[], payments: readonly BillPaymentLike[], nowMs: number, settings: NotifySettings, horizonDays = 14, cal: OfficeCalendar | null = calendar): PlanReminder[] {
  const today = new Date(nowMs + 8 * 3600000).toISOString().slice(0, 10);
  const out: PlanReminder[] = [];
  for (const d of allOpenDues(bills, payments, today, cal)) {
    for (const r of remindDates(d.due, d.bill.remindDays)) {
      const at = dateAt(r.date, settings.digestTime);
      if (at <= nowMs || at > nowMs + horizonDays * 86400000) continue;
      const future = { ...d, daysLeft: Math.round((Date.parse(d.due) - Date.parse(r.date)) / 86400000) };
      future.status = future.daysLeft < 0 ? 'overdue' : future.daysLeft === 0 ? 'today' : 'soon';
      out.push({
        key: `bill:${d.bill.id}:${d.period}:${r.stage}`, category: 'Bill', at, owners: d.bill.ownerUserId ? [d.bill.ownerUserId] : [], ownersOnly: !!d.bill.ownerUserId,
        title: title(future), body: body(future), url: `/ledger/bills?pay=${d.bill.id}:${d.period}`, ref: { billId: d.bill.id, period: d.period }, until: null,
      });
    }
  }
  return out;
}

export { billPeriodLabel, estimateAmount };
export const billVehicle = (s: SyncState, b: BillLike) => (b.vehicleId ? vehicles(s).find((v) => v.id === b.vehicleId) ?? null : null);
