/**
 * 固定支出與繳費提醒（#81，data-model §5 家計簿「固定支出」）
 * 純函式：各週期的期別與截止日、假日順延（人事行政總處辦公日曆，#49）、上期估算、提醒階段、
 * 稅費與國民年金的日期常數、牌照稅與燃料費估算。寫入（已繳、略過）由 App 的 mutations 處理。
 */
import { dayInfo, type OfficeCalendar } from './planCalendar';
import { shiftDate } from './life/time';

export type BillKind = 'Utility' | 'Telecom' | 'Management' | 'Rent' | 'Insurance' | 'HealthInsurance' | 'NationalPension' | 'Tuition' | 'Subscription' | 'Tax' | 'Other';
export const BILL_KIND_LABEL: Record<BillKind, string> = {
  Utility: '水電瓦斯', Telecom: '電信網路', Management: '管理費', Rent: '房租房貸', Insurance: '保險', HealthInsurance: '健保', NationalPension: '國民年金',
  Tuition: '學費補習', Subscription: '訂閱服務', Tax: '稅費', Other: '其他',
};
/** BiMonthly＝每兩個月（單月或雙月由 months 決定）；Yearly＝指定月份；Custom＝指定月份清單 */
export type BillFrequency = 'Monthly' | 'BiMonthly' | 'Quarterly' | 'HalfYear' | 'Yearly' | 'Custom';
export const BILL_FREQUENCY_LABEL: Record<BillFrequency, string> = { Monthly: '每月', BiMonthly: '每兩個月', Quarterly: '每季', HalfYear: '每半年', Yearly: '每年', Custom: '指定月份' };

export type TaxKey = 'licenseTax' | 'fuelFee' | 'incomeTax' | 'houseTax' | 'landTax' | 'businessTax' | 'smallBusinessTax' | 'nationalPension' | 'healthInsurance';

export interface BillLike {
  id: string;
  name: string;
  kind: BillKind;
  /** 家計簿分類（LEDGER_CATEGORIES key） */
  category: string;
  frequency: BillFrequency;
  /** 期別月份（1–12）：每兩個月＝單月 [1,3,…] 或雙月 [2,4,…]；每季、每半年、每年、指定月份＝那幾個月；每月不看 */
  months: number[];
  /** 截止日（每期第幾日；超過月底取月底） */
  dueDay: number;
  /** 繳納期間起日（同一個月；例：牌照稅 4/1–4/30＝1）；null＝只有截止日 */
  windowStart?: number | null;
  /** 截止日在期別月份之後第幾個月（國民年金 1–2 月保費 4 月底前繳＝3；健保自付次月底＝1） */
  dueOffset?: number;
  /** 固定金額；EstimateFromLast 時是沒有上期時的預設（可為 null＝要求輸入） */
  amount: number | null;
  /** 金額依上期估算 */
  estimate: boolean;
  /** 截止日前幾天提醒（預設 [7, 1]） */
  remindDays: number[];
  paymentMethod?: string | null;
  vehicleId?: string | null;
  policyId?: string | null;
  taxKey?: TaxKey | null;
  /** 起算日：截止日早於這天的期別不算（建立時＝今天） */
  startDate: string;
  /** #165 結束日：截止日晚於這天的期別不算（保費分期＝保單到期日）；null＝沒有結束 */
  endDate?: string | null;
  /** #165 第一期金額（保費分期除不盡的餘數放在第一期）；第一期＝起算日那個月 */
  firstAmount?: number | null;
  active: boolean;
  /** 個人帳（只有本人看得到）；null＝家庭共用 */
  ownerUserId?: string | null;
}

export interface BillPaymentLike {
  billId: string;
  /** 期別（YYYY-MM，期別月份） */
  period: string;
  paidAt: string;
  amount: number | null;
  entryId: string | null;
  /** 略過這期（沒有記帳） */
  skipped?: boolean;
}

export const BILL_REMIND_DAYS = [7, 1];

// ── 期別與截止日 ──

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const addMonths = (y: number, m: number, d: number): [number, number] => {
  const t = y * 12 + (m - 1) + d;
  return [Math.floor(t / 12), (t % 12) + 1];
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** 這張帳單的期別月份 */
export function billMonths(b: Pick<BillLike, 'frequency' | 'months'>): number[] {
  if (b.frequency === 'Monthly') return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  return [...new Set(b.months.filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, c) => a - c);
}

/** 依週期與起始月補齊月份：每兩個月（單／雙月）、每季、每半年 */
export function monthsFrom(freq: BillFrequency, start: number): number[] {
  const step = freq === 'BiMonthly' ? 2 : freq === 'Quarterly' ? 3 : freq === 'HalfYear' ? 6 : freq === 'Monthly' ? 1 : 12;
  const out: number[] = [];
  for (let i = 0; i < 12; i += step) out.push(((start - 1 + i) % 12) + 1);
  return out.sort((a, c) => a - c);
}

export interface BillOccurrence {
  period: string;
  /** 原始截止日（未順延） */
  rawDue: string;
  /** 繳納期間起日 */
  from: string | null;
}

/** 某期（YYYY-MM）的截止日與繳納期間 */
export function occurrenceOf(b: Pick<BillLike, 'dueDay' | 'windowStart' | 'dueOffset'>, period: string): BillOccurrence {
  const [py, pm] = period.split('-').map(Number);
  const [y, m] = addMonths(py, pm, b.dueOffset ?? 0);
  const last = lastDay(y, m);
  const day = Math.min(Math.max(1, b.dueDay), last);
  return { period, rawDue: `${y}-${pad(m)}-${pad(day)}`, from: b.windowStart ? `${y}-${pad(m)}-${pad(Math.min(b.windowStart, day))}` : null };
}

/** 截止日落在 [from, to] 的所有期別（依截止日排序） */
export function occurrencesBetween(b: BillLike, from: string, to: string): BillOccurrence[] {
  const months = new Set(billMonths(b));
  if (!months.size) return [];
  const off = b.dueOffset ?? 0;
  const [fy, fm] = addMonths(Number(from.slice(0, 4)), Number(from.slice(5, 7)), -off - 1);
  const [ty, tm] = [Number(to.slice(0, 4)), Number(to.slice(5, 7))];
  const out: BillOccurrence[] = [];
  for (let [y, m] = [fy, fm]; y * 12 + m <= ty * 12 + tm; [y, m] = addMonths(y, m, 1)) {
    if (!months.has(m)) continue;
    const o = occurrenceOf(b, `${y}-${pad(m)}`);
    if (o.rawDue >= from && o.rawDue <= to) out.push(o);
  }
  return out.sort((a, c) => a.rawDue.localeCompare(c.rawDue));
}

// ── 假日順延 ──

export interface ShiftedDue { date: string; shifted: boolean; /** 該年度沒有辦公日曆資料：不順延 */ unknown: boolean }

/**
 * 截止日遇放假日順延到下一個上班日（人事行政總處辦公日曆：週末、國定假日、彈性放假；補班日照常上班）。
 * 沒有該年度的日曆資料時不順延並標示 unknown。
 */
export function shiftDue(date: string, cal: OfficeCalendar | null): ShiftedDue {
  if (!dayInfo(date, cal).known) return { date, shifted: false, unknown: true };
  let d = date;
  for (let i = 0; i < 20 && dayInfo(d, cal).off; i++) d = shiftDate(d, 1);
  return { date: d, shifted: d !== date, unknown: false };
}

// ── 狀態與提醒 ──

export type BillStatus = 'overdue' | 'today' | 'soon' | 'later' | 'paid' | 'skipped';
export const BILL_STATUS_LABEL: Record<BillStatus, string> = { overdue: '逾期', today: '今天截止', soon: '快到期', later: '未到期', paid: '已繳', skipped: '已略過' };

export function billStatus(due: string, today: string, remindDays: readonly number[]): BillStatus {
  const d = daysBetween(today, due);
  if (d < 0) return 'overdue';
  if (d === 0) return 'today';
  return d <= Math.max(0, ...remindDays) ? 'soon' : 'later';
}

/**
 * 目前的提醒階段（通知 key 用；換階段＝新的一則，例如前 7 天、前 1 天各提醒一次）：
 * 過了截止日＝'over'；已到某個提醒天數＝那個天數（取最近的）；還沒到＝null
 */
export function remindStage(due: string, today: string, remindDays: readonly number[]): string | null {
  const d = daysBetween(today, due);
  if (d < 0) return 'over';
  const passed = remindDays.filter((r) => r >= d);
  return passed.length ? String(Math.min(...passed)) : null;
}

/** 每個提醒階段的日期（推播預排用）：截止日前 N 天、截止日隔天（逾期） */
export function remindDates(due: string, remindDays: readonly number[]): Array<{ stage: string; date: string }> {
  const out = [...new Set(remindDays)].filter((r) => r >= 0).map((r) => ({ stage: String(r), date: shiftDate(due, -r) }));
  out.push({ stage: 'over', date: shiftDate(due, 1) });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export interface BillDue extends BillOccurrence {
  bill: BillLike;
  /** 順延後的截止日 */
  due: string;
  shifted: boolean;
  unknown: boolean;
  status: BillStatus;
  daysLeft: number;
  /** 帶入的金額（固定或上期；沒有＝要輸入） */
  amount: number | null;
  payment?: BillPaymentLike;
}

const paymentKey = (billId: string, period: string) => `${billId}:${period}`;
export const billPaymentId = (billId: string, period: string) => `billpay:${billId}:${period}`;

/** 金額：固定金額；依上期估算＝最近一期已繳的金額（沒有時用預設金額，都沒有＝null，要求輸入） */
export function estimateAmount(b: Pick<BillLike, 'id' | 'amount' | 'estimate'> & Partial<Pick<BillLike, 'firstAmount' | 'startDate'>>, payments: readonly BillPaymentLike[], period?: string): number | null {
  if (!b.estimate) return b.firstAmount != null && b.startDate && period === b.startDate.slice(0, 7) ? b.firstAmount : b.amount;
  const last = payments.filter((p) => p.billId === b.id && !p.skipped && p.amount != null).sort((a, c) => c.period.localeCompare(a.period) || c.paidAt.localeCompare(a.paidAt))[0];
  return last?.amount ?? b.amount ?? null;
}

/** 有結束日的帳單：查詢範圍不超過結束日 */
const endCap = (b: Pick<BillLike, 'endDate'>, to: string) => (b.endDate && b.endDate < to ? b.endDate : to);

/**
 * 待繳的期別：起算日後到今天為止沒繳也沒略過的（逾期，最多 12 期），加上下一期（今天以後第一期）。
 * 暫停（active=false）的不列。
 */
export function openDues(b: BillLike, payments: readonly BillPaymentLike[], today: string, cal: OfficeCalendar | null): BillDue[] {
  if (!b.active) return [];
  const done = new Set(payments.filter((p) => p.billId === b.id).map((p) => paymentKey(p.billId, p.period)));
  const make = (o: BillOccurrence): BillDue => {
    const s = shiftDue(o.rawDue, cal);
    return { ...o, bill: b, due: s.date, shifted: s.shifted, unknown: s.unknown, status: billStatus(s.date, today, b.remindDays), daysLeft: daysBetween(today, s.date), amount: estimateAmount(b, payments, o.period) };
  };
  const from = b.startDate > shiftDate(today, -400) ? b.startDate : shiftDate(today, -400);
  const all = occurrencesBetween(b, from, endCap(b, shiftDate(today, 800))).filter((o) => !done.has(paymentKey(b.id, o.period))).map(make);
  const overdue = all.filter((x) => x.due < today).slice(-12);
  const next = all.find((x) => x.due >= today);
  return next ? [...overdue, next] : overdue;
}

/** 下一期（不論是否已繳；畫面「下次」用） */
export function nextOccurrence(b: BillLike, today: string, cal: OfficeCalendar | null): (BillOccurrence & ShiftedDue) | null {
  const o = occurrencesBetween(b, today < b.startDate ? b.startDate : today, endCap(b, shiftDate(today, 800)))[0];
  return o ? { ...o, ...shiftDue(o.rawDue, cal) } : null;
}

/**
 * 某月的固定支出：截止日（順延後）在這個月的期別，含已繳與略過（合計＝已繳金額＋待繳估算）
 */
export function monthBills(bills: readonly BillLike[], payments: readonly BillPaymentLike[], month: string, today: string, cal: OfficeCalendar | null): BillDue[] {
  const from = `${month}-01`;
  const to = `${month}-${pad(lastDay(Number(month.slice(0, 4)), Number(month.slice(5, 7))))}`;
  const byKey = new Map(payments.map((p) => [paymentKey(p.billId, p.period), p]));
  const out: BillDue[] = [];
  for (const b of bills) {
    if (!b.active) continue;
    for (const o of occurrencesBetween(b, shiftDate(from, -10), endCap(b, to))) {
      if (o.rawDue < b.startDate) continue;
      const amount = estimateAmount(b, payments, o.period);
      const s = shiftDue(o.rawDue, cal);
      if (s.date < from || s.date > to) continue;
      const p = byKey.get(paymentKey(b.id, o.period));
      const status: BillStatus = p ? (p.skipped ? 'skipped' : 'paid') : billStatus(s.date, today, b.remindDays);
      out.push({ ...o, bill: b, due: s.date, shifted: s.shifted, unknown: s.unknown, status, daysLeft: daysBetween(today, s.date), amount: p && !p.skipped ? p.amount : amount, payment: p });
    }
  }
  return out.sort((a, c) => a.due.localeCompare(c.due) || a.bill.name.localeCompare(c.bill.name));
}

export function monthBillSummary(list: readonly BillDue[]): { total: number; pending: number; unknownAmount: number } {
  let total = 0;
  let pending = 0;
  let unknownAmount = 0;
  for (const d of list) {
    if (d.status === 'skipped') continue;
    if (d.status !== 'paid') pending++;
    if (d.amount == null) unknownAmount++;
    else total += d.amount;
  }
  return { total, pending, unknownAmount };
}

/** 「11/1–11/30」「12/15 截止」；順延時加註 */
export function billDueText(d: Pick<BillDue, 'from' | 'due' | 'rawDue' | 'shifted' | 'unknown'>): string {
  const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
  const base = d.from ? `${md(d.from)}–${md(d.rawDue)}` : `${md(d.rawDue)} 截止`;
  return d.shifted ? `${base}・遇假日順延到 ${md(d.due)}` : base;
}

/** 期別顯示：「2026 年 11 月」；每兩個月的「11–12 月」 */
export function billPeriodLabel(b: Pick<BillLike, 'frequency'>, period: string): string {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  if (b.frequency === 'BiMonthly') return m === 12 ? `${y} 年 12 月–${y + 1} 年 1 月` : `${y} 年 ${m}–${m + 1} 月`;
  if (b.frequency === 'Monthly') return `${y} 年 ${m} 月`;
  return `${y} 年 ${m} 月期`;
}

export function validateBill(b: Pick<BillLike, 'name' | 'frequency' | 'months' | 'dueDay' | 'windowStart' | 'amount' | 'estimate' | 'remindDays'>): string | null {
  if (!b.name.trim()) return '請輸入名稱';
  if (b.frequency !== 'Monthly' && !billMonths(b as BillLike).length) return '請選擇月份';
  if (!(Number.isInteger(b.dueDay) && b.dueDay >= 1 && b.dueDay <= 31)) return '截止日需在 1–31 日';
  if (b.windowStart != null && !(b.windowStart >= 1 && b.windowStart <= b.dueDay)) return '繳納期間起日需早於截止日';
  if (b.amount != null && !(b.amount > 0)) return '金額需大於 0';
  if (!b.estimate && b.amount == null) return '請輸入金額，或改成「依上期估算」';
  if (b.remindDays.some((d) => !(Number.isInteger(d) && d >= 0 && d <= 60))) return '提醒天數需在 0–60 天';
  return null;
}

// ── 稅費、國民年金、營業稅日期（常數，註明出處與查詢日期） ──

/** 查詢日期：以下日期與金額表在這天整理，法規修正時要更新 */
export const BILL_RULES_CHECKED_AT = '2026-12-02';

export interface TaxSchedule {
  key: TaxKey;
  name: string;
  frequency: BillFrequency;
  months: number[];
  windowStart: number | null;
  dueDay: number;
  dueOffset?: number;
  source: string;
}

/**
 * 稅費、規費繳納期間（自用）。截止日遇假日順延（稅捐稽徵法第 12 條之 1：期間末日為假日以次日代之，依辦公日曆計算）。
 * 出處：財政部稅務入口網「繳稅期間」與牌照稅稅額表、交通部公路局「公路養管費（原汽車燃料使用費）」費額表、衛生福利部中央健康保險署、衛福部／勞動部勞工保險局國民年金說明。
 * 查證日期 2026-12-02（公路養管費經 TVBS、Money101 等交叉比對；電動車免稅延長見 2025-12-23 立法院三讀）。
 */
export const TAX_SCHEDULE: Record<TaxKey, TaxSchedule> = {
  licenseTax: { key: 'licenseTax', name: '使用牌照稅', frequency: 'Yearly', months: [4], windowStart: 1, dueDay: 30, source: '財政部稅務入口網：自用車使用牌照稅每年 4/1–4/30 一次開徵；營業用車分兩期 4/1–4/30、10/1–10/31（見 licenseTaxPlan）' },
  incomeTax: { key: 'incomeTax', name: '綜合所得稅', frequency: 'Yearly', months: [5], windowStart: 1, dueDay: 31, source: '財政部稅務入口網：綜合所得稅結算申報 5/1–5/31' },
  houseTax: { key: 'houseTax', name: '房屋稅', frequency: 'Yearly', months: [5], windowStart: 1, dueDay: 31, source: '財政部稅務入口網：房屋稅每年 5/1–5/31 開徵' },
  fuelFee: { key: 'fuelFee', name: '公路養管費（原汽車燃料使用費）', frequency: 'Yearly', months: [7], windowStart: 1, dueDay: 31, source: '交通部公路局：自用車每年 7/1–7/31 繳納；2025 年立法院三讀「汽車燃料使用費」更名「公路使用養護安全管理費」，115 年（2026）起帳單改用新名稱' },
  landTax: { key: 'landTax', name: '地價稅', frequency: 'Yearly', months: [11], windowStart: 1, dueDay: 30, source: '財政部稅務入口網：地價稅每年 11/1–11/30 開徵' },
  businessTax: { key: 'businessTax', name: '營業稅（使用統一發票）', frequency: 'BiMonthly', months: [1, 3, 5, 7, 9, 11], windowStart: 1, dueDay: 15, source: '加值型及非加值型營業稅法第 35 條：每兩個月為一期，次期開始 15 日內申報繳納（1/15、3/15、5/15、7/15、9/15、11/15）' },
  smallBusinessTax: { key: 'smallBusinessTax', name: '營業稅（小規模營業人，查定課徵）', frequency: 'Quarterly', months: [2, 5, 8, 11], windowStart: 1, dueDay: 10, source: '財政部：查定課徵營業人每季發單，繳納期間 2/1–2/10、5/1–5/10、8/1–8/10、11/1–11/10（依繳款書為準）' },
  nationalPension: { key: 'nationalPension', name: '國民年金', frequency: 'BiMonthly', months: [1, 3, 5, 7, 9, 11], windowStart: null, dueDay: 31, dueOffset: 3, source: '勞動部勞工保險局：國民年金保險費每 2 個月為 1 期，單月月底寄發繳款單，繳費期限為次次月底（例：1–2 月保費 4/30 前繳；依繳款單為準）' },
  healthInsurance: { key: 'healthInsurance', name: '健保（自付）', frequency: 'Monthly', months: [], windowStart: null, dueDay: 31, dueOffset: 1, source: '衛生福利部中央健康保險署：第 6 類保險對象每月寄發繳款單；查無明確官方期限，預設次月底，截止日依繳款單為準' },
};

// ── 牌照稅、燃料費估算（常數，註明出處） ──

export type VehicleUse = 'private' | 'business';
type Bracket = readonly [maxCc: number, amount: number];
const pick = (table: readonly Bracket[], cc: number) => table.find(([max]) => cc <= max)?.[1] ?? table[table.length - 1][1];

/** 使用牌照稅法第 6 條附表：自用小客車（依汽缸總排氣量 cc，年稅額） */
const LICENSE_CAR_PRIVATE: readonly Bracket[] = [[500, 1620], [600, 2160], [1200, 4320], [1800, 7120], [2400, 11230], [3000, 15210], [4200, 28220], [5400, 46170], [6600, 69690], [7800, 117000], [Infinity, 151200]];
/** 使用牌照稅法第 6 條附表：營業用小客車 */
const LICENSE_CAR_BUSINESS: readonly Bracket[] = [[500, 900], [600, 1260], [1200, 2160], [1800, 3060], [2400, 6480], [3000, 9900], [4200, 16380], [5400, 24300], [6600, 33660], [7800, 44460], [Infinity, 56700]];
/** 使用牌照稅法第 6 條附表：機車（150cc 以下免徵，第 7 條） */
const LICENSE_MOTO: readonly Bracket[] = [[150, 0], [250, 800], [500, 1620], [600, 2160], [1200, 4320], [1800, 7120], [Infinity, 11230]];
/**
 * 公路養管費（原汽車燃料使用費）費額表：自用小客車（汽油，年費額）。
 * 4,200cc 以下經 2026-12-02 查證（公路局費額表，TVBS、Money101 交叉比對）；
 * 4,201cc 以上沿用舊值，未查證，以公路局費額表為準。
 */
const FUEL_CAR_PRIVATE: readonly Bracket[] = [[500, 2160], [600, 2880], [1200, 4320], [1800, 4800], [2400, 6180], [3000, 7200], [3600, 8640], [4200, 9810], [4800, 11220], [5400, 12180], [6000, 13080], [Infinity, 13950]];
/** 公路養管費（原汽車燃料使用費）費額表：機車（年費額；未完整查證，以公路局費額表為準） */
const FUEL_MOTO: readonly Bracket[] = [[50, 300], [125, 450], [250, 600], [500, 900], [600, 1200], [1200, 1800], [Infinity, 2010]];

export const VEHICLE_FEE_SOURCES = {
  licenseTax: '使用牌照稅法第 6 條附表（財政部稅務入口網牌照稅稅額表）；營業用車分 4 月、10 月兩期各繳半年；電動車與電動機車（第 5 條）：2025-12-23 立法院三讀延長至 2030-12-31，地方政府得免徵',
  fuelFee: '公路養管費（原汽車燃料使用費）費額表（交通部公路局，經 TVBS、Money101 交叉比對）；電動車與電動機車目前不徵收，預計 2030 年起徵收',
  checkedAt: BILL_RULES_CHECKED_AT,
} as const;

export interface VehicleFeeInput { kind: 'Gasoline' | 'EV' | 'Hybrid' | 'Motorcycle' | 'EMotorcycle'; cc: number | null | undefined; use?: VehicleUse | null }
const electric = (k: VehicleFeeInput['kind']) => k === 'EV' || k === 'EMotorcycle';

/** 使用牌照稅估算（年）；不知道排氣量回 null；電動車與電動機車免徵回 0（使用牌照稅法第 5 條，至 2030-12-31） */
export function licenseTaxFor(v: VehicleFeeInput): number | null {
  if (electric(v.kind)) return 0;
  if (!v.cc || !(v.cc > 0)) return null;
  if (v.kind === 'Motorcycle') return pick(LICENSE_MOTO, v.cc);
  return pick(v.use === 'business' ? LICENSE_CAR_BUSINESS : LICENSE_CAR_PRIVATE, v.cc);
}

/**
 * 牌照稅的繳納期別：自用 4 月一期（全年）；營業用分 4/1–4/30、10/1–10/31 兩期，每期半年稅額。
 * 回傳範本與提醒用的週期、月份、截止日與每期金額（不知道排氣量時 amount＝null）。
 */
export function licenseTaxPlan(v: VehicleFeeInput): { frequency: BillFrequency; months: number[]; dueDay: number; windowStart: number; amount: number | null } {
  const year = licenseTaxFor(v);
  if (v.use === 'business' && !electric(v.kind)) return { frequency: 'HalfYear', months: [4, 10], dueDay: 31, windowStart: 1, amount: year == null ? null : Math.round(year / 2) };
  return { frequency: 'Yearly', months: [4], dueDay: 30, windowStart: 1, amount: year };
}

/** 公路養管費（原汽車燃料使用費）估算（年，自用）；營業用與不知道排氣量回 null；電動車與電動機車回 0 */
export function fuelFeeFor(v: VehicleFeeInput): number | null {
  if (electric(v.kind)) return 0;
  if (!v.cc || !(v.cc > 0) || v.use === 'business') return null;
  return pick(v.kind === 'Motorcycle' ? FUEL_MOTO : FUEL_CAR_PRIVATE, v.cc);
}

// ── 範本 ──

export type BillGroup = 'life' | 'insurance' | 'tax' | 'business';
export const BILL_GROUP_LABEL: Record<BillGroup, string> = { life: '生活', insurance: '保險與年金', tax: '稅費（自用）', business: '營業稅' };

export interface BillTemplate {
  key: string;
  name: string;
  group: BillGroup;
  kind: BillKind;
  category: string;
  frequency: BillFrequency;
  months: number[];
  dueDay: number;
  windowStart?: number | null;
  dueOffset?: number;
  estimate: boolean;
  taxKey?: TaxKey;
  /** 要選車（牌照稅、燃料費：依排氣量估算） */
  needsVehicle?: boolean;
  /** 可改的選項：單／雙月、週期 */
  choose?: 'oddEven' | 'frequency';
  frequencies?: BillFrequency[];
  hint?: string;
}

const fromTax = (key: TaxKey, extra: Partial<BillTemplate> & Pick<BillTemplate, 'key' | 'group' | 'kind' | 'category'>): BillTemplate => {
  const t = TAX_SCHEDULE[key];
  return { name: t.name, frequency: t.frequency, months: t.months, dueDay: t.dueDay, windowStart: t.windowStart, dueOffset: t.dueOffset, estimate: true, taxKey: key, ...extra };
};

/** 新增時勾選的範本（期間與金額可改）；車險沿用車輛管理的保單，不在這裡建立 */
export const BILL_TEMPLATES: readonly BillTemplate[] = [
  { key: 'electricity', name: '電費', group: 'life', kind: 'Utility', category: 'utility', frequency: 'BiMonthly', months: [1, 3, 5, 7, 9, 11], dueDay: 15, estimate: true, choose: 'oddEven', hint: '台電每兩個月一期，單月或雙月依繳費通知單' },
  { key: 'water', name: '水費', group: 'life', kind: 'Utility', category: 'utility', frequency: 'BiMonthly', months: [2, 4, 6, 8, 10, 12], dueDay: 15, estimate: true, choose: 'oddEven', frequencies: ['BiMonthly', 'Monthly'] },
  { key: 'gas', name: '瓦斯', group: 'life', kind: 'Utility', category: 'utility', frequency: 'Monthly', months: [], dueDay: 20, estimate: true, frequencies: ['Monthly', 'BiMonthly'] },
  { key: 'telecom', name: '電信網路', group: 'life', kind: 'Telecom', category: 'telecom', frequency: 'Monthly', months: [], dueDay: 15, estimate: true },
  { key: 'management', name: '管理費', group: 'life', kind: 'Management', category: 'housing', frequency: 'Monthly', months: [], dueDay: 10, estimate: false, choose: 'frequency', frequencies: ['Monthly', 'Quarterly', 'Yearly'] },
  { key: 'rent', name: '房租／房貸', group: 'life', kind: 'Rent', category: 'housing', frequency: 'Monthly', months: [], dueDay: 5, estimate: false },
  { key: 'tuition', name: '學費補習', group: 'life', kind: 'Tuition', category: 'education', frequency: 'Monthly', months: [], dueDay: 10, estimate: false, choose: 'frequency', frequencies: ['Monthly', 'HalfYear', 'Custom'] },
  { key: 'subscription', name: '訂閱服務', group: 'life', kind: 'Subscription', category: 'fun', frequency: 'Monthly', months: [], dueDay: 1, estimate: false, choose: 'frequency', frequencies: ['Monthly', 'Yearly'] },
  fromTax('healthInsurance', { key: 'healthInsurance', group: 'life', kind: 'HealthInsurance', category: 'insurance', estimate: false, hint: '自付者（第 6 類）適用；預設次月底，截止日依繳款單為準' }),
  { key: 'lifeInsurance', name: '壽險', group: 'insurance', kind: 'Insurance', category: 'insurance', frequency: 'Yearly', months: [1], dueDay: 1, estimate: false, choose: 'frequency', frequencies: ['Yearly', 'HalfYear', 'Quarterly', 'Monthly'] },
  { key: 'medicalInsurance', name: '醫療險', group: 'insurance', kind: 'Insurance', category: 'insurance', frequency: 'Yearly', months: [1], dueDay: 1, estimate: false, choose: 'frequency', frequencies: ['Yearly', 'HalfYear', 'Quarterly', 'Monthly'] },
  { key: 'fireInsurance', name: '房屋火險地震險', group: 'insurance', kind: 'Insurance', category: 'insurance', frequency: 'Yearly', months: [1], dueDay: 1, estimate: false, choose: 'frequency', frequencies: ['Yearly', 'HalfYear', 'Quarterly', 'Monthly'] },
  fromTax('nationalPension', { key: 'nationalPension', group: 'insurance', kind: 'NationalPension', category: 'insurance', estimate: true, hint: '每 2 個月一期，次次月底前繳（依勞保局繳款單）' }),
  fromTax('licenseTax', { key: 'licenseTax', group: 'tax', kind: 'Tax', category: 'tax', needsVehicle: true, hint: '依車輛排氣量估算；營業用車分 4 月、10 月兩期' }),
  fromTax('incomeTax', { key: 'incomeTax', group: 'tax', kind: 'Tax', category: 'tax' }),
  fromTax('houseTax', { key: 'houseTax', group: 'tax', kind: 'Tax', category: 'tax' }),
  fromTax('fuelFee', { key: 'fuelFee', group: 'tax', kind: 'Tax', category: 'tax', needsVehicle: true, hint: '依車輛排氣量估算；115 年起帳單名稱為「公路養管費」（電動車目前不用繳）' }),
  fromTax('landTax', { key: 'landTax', group: 'tax', kind: 'Tax', category: 'tax' }),
  fromTax('businessTax', { key: 'businessTax', group: 'business', kind: 'Tax', category: 'tax' }),
  fromTax('smallBusinessTax', { key: 'smallBusinessTax', group: 'business', kind: 'Tax', category: 'tax' }),
];

export const billTemplate = (key: string) => BILL_TEMPLATES.find((t) => t.key === key);
