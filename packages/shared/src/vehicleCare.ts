/**
 * 車輛管理改版（issue #38，data-model §7）：保險保單、保養項目、保固、共用車調配、快速里程。
 * 以「什麼時候到期」為主；全部是純函式，資料由 App 的 mutations 寫入。
 */
import { addDays } from './stock';
import { addMonths, fixedReminders, isElectric, isMotorcycle, type VehicleKind, type VehicleLike } from './vehicle';

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

// ── 保險 ─────────────────────────────────────────────
export type PolicyKind = 'Compulsory' | 'Voluntary' | 'Rider';
export const POLICY_KIND_LABEL: Record<PolicyKind, string> = { Compulsory: '強制險', Voluntary: '任意險', Rider: '附加險' };
export const DEFAULT_POLICY_REMIND = [30, 7];

export interface PolicyLike {
  id: string;
  vehicleId: string;
  kind: PolicyKind;
  insurer: string;
  policyNo: string;
  coverage: string;
  startDate: string;
  endDate: string;
  premium: number | null;
  agentName: string;
  agentPhone: string;
  remindDays: number[];
  /** 續保後指向下一張保單 */
  renewedBy?: string | null;
  /** #165 繳費方式：一次繳（預設）、年繳、半年繳、季繳、月繳 */
  payPlan?: PayPlan | null;
}

// ── #165 保費分期 ──
export type PayPlan = 'Once' | 'Yearly' | 'HalfYear' | 'Quarterly' | 'Monthly';
export const PAY_PLAN_LABEL: Record<PayPlan, string> = { Once: '一次繳', Yearly: '年繳', HalfYear: '半年繳', Quarterly: '季繳', Monthly: '月繳' };
export const PAY_PLAN_MONTHS: Record<Exclude<PayPlan, 'Once'>, number> = { Yearly: 12, HalfYear: 6, Quarterly: 3, Monthly: 1 };
/** 保單期間（月，整月期才有；不是整月回 null） */
export function policyMonths(start: string, end: string): number | null {
  for (let n = 1; n <= 36; n++) if (Math.abs(days(addDays(addMonths(start, n), -1), end)) <= 1) return n;
  return null;
}
/** 這張保單可選的繳費方式：分期至少 2 期（年繳只有多年期保單才有）；不是整月期只能一次繳 */
export function payPlansFor(start: string, end: string): PayPlan[] {
  const months = policyMonths(start, end);
  const out: PayPlan[] = ['Once'];
  if (!months) return out;
  for (const p of ['Yearly', 'HalfYear', 'Quarterly', 'Monthly'] as const) if (months % PAY_PLAN_MONTHS[p] === 0 && months / PAY_PLAN_MONTHS[p] >= 2) out.push(p);
  return out;
}
export interface Installments { count: number; per: number; first: number; dates: string[]; stepMonths: number }
/**
 * 分期：保費總額 ÷ 期數（取整數，除不盡的餘數放在第一期）；每期日期＝生效日起每隔 N 個月。
 * 一次繳、沒有保費或期數不到 2 期回 null。
 */
export function installmentsFor(p: Pick<PolicyLike, 'startDate' | 'endDate' | 'premium' | 'payPlan'>): Installments | null {
  const plan = p.payPlan ?? 'Once';
  if (plan === 'Once' || !p.premium || !(p.premium > 0) || !payPlansFor(p.startDate, p.endDate).includes(plan)) return null;
  const step = PAY_PLAN_MONTHS[plan];
  const count = policyMonths(p.startDate, p.endDate)! / step;
  const total = Math.round(p.premium);
  const per = Math.floor(total / count);
  return { count, per, first: total - per * (count - 1), dates: Array.from({ length: count }, (_, i) => addMonths(p.startDate, i * step)), stepMonths: step };
}

export function validatePolicy(p: Pick<PolicyLike, 'startDate' | 'endDate' | 'premium' | 'remindDays'> & { payPlan?: PayPlan | null }): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(p.endDate)) return '請輸入起訖日';
  if (p.endDate < p.startDate) return '到期日不能早於生效日';
  if (p.premium != null && !(p.premium >= 0)) return '保費格式不正確';
  if (p.remindDays.some((d) => !(d >= 0 && d <= 365))) return '提醒天數需在 0–365 天';
  const plan = (p as Partial<PolicyLike>).payPlan ?? 'Once';
  if (plan !== 'Once') {
    if (!payPlansFor(p.startDate, p.endDate).includes(plan)) return `這張保單的期間不能選「${PAY_PLAN_LABEL[plan]}」`;
    if (!p.premium || !(p.premium > 0)) return '分期繳請輸入保費總額';
  }
  return null;
}

export type DueStatus = 'ok' | 'soon' | 'over';

/** 保單狀態：已到期／進入提醒天數內為「快到了」 */
export function policyStatus(p: Pick<PolicyLike, 'endDate' | 'remindDays'>, today: string): { daysLeft: number; status: DueStatus } {
  const daysLeft = days(today, p.endDate);
  const lead = Math.max(0, ...(p.remindDays.length ? p.remindDays : DEFAULT_POLICY_REMIND));
  return { daysLeft, status: daysLeft < 0 ? 'over' : daysLeft <= lead ? 'soon' : 'ok' };
}

/** 保單期數：台灣強制險常見 1、2 年期（機車另有 3 年期） */
export const POLICY_TERMS = [1, 2, 3] as const;
/** N 年期保單的到期日：生效日加 N 年前一天 */
export const policyEndFor = (start: string, years: number) => addDays(addMonths(start, 12 * years), -1);
/** 起訖日剛好是幾年期（差 1 天內也算）；不是整年回 null */
export function policyTermYears(start: string, end: string): number | null {
  for (const n of POLICY_TERMS) if (Math.abs(days(policyEndFor(start, n), end)) <= 1) return n;
  return null;
}

/** 續保：沿用目前保單建立下一期（整月期保單順延同樣月數，其他維持相同天數；其餘帶入可改） */
export function renewalDraft(p: PolicyLike): Omit<PolicyLike, 'id'> {
  const start = addDays(p.endDate, 1);
  // 整月期（1–36 個月，含 1／2／3 年期與半年期）順延同樣月數；其他維持相同天數
  const months = policyMonths(p.startDate, p.endDate);
  const end = months ? addDays(addMonths(start, months), -1) : addDays(start, days(p.startDate, p.endDate));
  const { id: _id, renewedBy: _r, ...rest } = p;
  return { ...rest, startDate: start, endDate: end };
}

/** 每台車目前有效的保單：每種險只留最新一期（已續保的舊保單不算） */
export function currentPolicies<T extends PolicyLike>(list: T[]): T[] {
  const by = new Map<string, T>();
  for (const p of list) {
    if (p.renewedBy) continue;
    const k = `${p.vehicleId}:${p.kind}:${p.insurer}:${p.coverage}`;
    const cur = by.get(k);
    if (!cur || cur.endDate < p.endDate) by.set(k, p);
  }
  return [...by.values()].sort((a, b) => a.endDate.localeCompare(b.endDate));
}

/** #165-B 強制險過期：這台車有強制險，但最新一期（含續保）都已過到期日；daysOver＝過期第幾天（到期日隔天＝1） */
export interface CompulsoryLapse { policyId: string; endDate: string; daysOver: number }
export function compulsoryLapse(policies: PolicyLike[], today: string): CompulsoryLapse | null {
  let latest: PolicyLike | null = null;
  for (const p of policies) if (p.kind === 'Compulsory' && (!latest || latest.endDate < p.endDate)) latest = p;
  if (!latest || latest.endDate >= today) return null;
  return { policyId: latest.id, endDate: latest.endDate, daysOver: days(latest.endDate, today) };
}
/** 過期提醒：過期當天一次，之後每 3 天，過期 30 天後改每週 */
export const LAPSE_EVERY_DAYS = 3;
export const LAPSE_WEEKLY_AFTER = 30;
/** 到今天為止最近一次該提醒的「過期第幾天」（1、4、7…28，之後 35、42…）；通知 key 帶這個數字，每次提醒是新的一則 */
export function lapseReminderDay(daysOver: number): number {
  if (daysOver < 1) return 0;
  const lastShort = 1 + LAPSE_EVERY_DAYS * Math.floor((LAPSE_WEEKLY_AFTER - 1) / LAPSE_EVERY_DAYS);
  if (daysOver <= LAPSE_WEEKLY_AFTER) return Math.min(lastShort, 1 + LAPSE_EVERY_DAYS * Math.floor((daysOver - 1) / LAPSE_EVERY_DAYS));
  return lastShort + 7 * Math.floor((daysOver - lastShort) / 7);
}

export type ClaimStatus = 'Open' | 'Closed';
export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = { Open: '處理中', Closed: '已結案' };

// ── 保養項目 ─────────────────────────────────────────
export interface ServiceItemLike {
  id: string;
  vehicleId: string;
  name: string;
  everyKm: number | null;
  everyMonths: number | null;
  lastKm: number | null;
  lastDate: string | null;
}

export interface ServicePreset { key: string; name: string; everyKm: number | null; everyMonths: number | null }

/** 依車種建議的保養項目（汽油、油電共用；電動車沒有機油；機車週期較短） */
export const SERVICE_PRESETS: Record<'car' | 'ev' | 'moto' | 'emoto', ServicePreset[]> = {
  car: [
    { key: 'oil', name: '機油', everyKm: 5000, everyMonths: 6 },
    { key: 'oilFilter', name: '機油濾芯', everyKm: 10000, everyMonths: 12 },
    { key: 'tire', name: '輪胎', everyKm: 40000, everyMonths: 48 },
    { key: 'brakeFluid', name: '煞車油', everyKm: 40000, everyMonths: 24 },
    { key: 'battery', name: '電瓶', everyKm: null, everyMonths: 30 },
    { key: 'cabinFilter', name: '冷氣濾網', everyKm: 10000, everyMonths: 12 },
    { key: 'wiper', name: '雨刷', everyKm: null, everyMonths: 12 },
  ],
  ev: [
    { key: 'tire', name: '輪胎', everyKm: 40000, everyMonths: 48 },
    { key: 'brakeFluid', name: '煞車油', everyKm: 40000, everyMonths: 24 },
    { key: 'battery12v', name: '小電瓶', everyKm: null, everyMonths: 36 },
    { key: 'cabinFilter', name: '冷氣濾網', everyKm: 15000, everyMonths: 12 },
    { key: 'wiper', name: '雨刷', everyKm: null, everyMonths: 12 },
  ],
  moto: [
    { key: 'oil', name: '機油', everyKm: 1000, everyMonths: 3 },
    { key: 'gearOil', name: '齒輪油', everyKm: 3000, everyMonths: 6 },
    { key: 'tire', name: '輪胎', everyKm: 15000, everyMonths: 36 },
    { key: 'brakeFluid', name: '煞車油', everyKm: 10000, everyMonths: 24 },
    { key: 'battery', name: '電瓶', everyKm: null, everyMonths: 24 },
    { key: 'airFilter', name: '空氣濾芯', everyKm: 6000, everyMonths: 12 },
  ],
  // #165 電動機車：沒有機油與空氣濾芯
  emoto: [
    { key: 'gearOil', name: '齒輪油', everyKm: 5000, everyMonths: 12 },
    { key: 'tire', name: '輪胎', everyKm: 15000, everyMonths: 36 },
    { key: 'brakePad', name: '煞車皮', everyKm: 8000, everyMonths: 12 },
    { key: 'brakeFluid', name: '煞車油', everyKm: 10000, everyMonths: 24 },
    { key: 'battery12v', name: '小電瓶', everyKm: null, everyMonths: 24 },
  ],
};
export const presetsFor = (kind: VehicleKind) => SERVICE_PRESETS[kind === 'EMotorcycle' ? 'emoto' : isElectric(kind) ? 'ev' : isMotorcycle(kind) ? 'moto' : 'car'];

export interface ServiceStatus { dueKm: number | null; dueDate: string | null; kmLeft: number | null; daysLeft: number | null; progress: number; by: 'km' | 'date'; status: DueStatus }

/**
 * 保養項目狀態：每幾 km 或每幾個月，先到為準。
 * 已用比例取較高者；剩 10% 里程或 14 天標「快到了」，超過標「已過期」。
 */
export function serviceItemStatus(item: Pick<ServiceItemLike, 'everyKm' | 'everyMonths' | 'lastKm' | 'lastDate'>, odometer: number, today: string): ServiceStatus | null {
  if (!item.everyKm && !item.everyMonths) return null;
  const baseKm = item.lastKm ?? odometer;
  const baseDate = item.lastDate ?? today;
  const dueKm = item.everyKm ? baseKm + item.everyKm : null;
  const dueDate = item.everyMonths ? addMonths(baseDate, item.everyMonths) : null;
  const kmLeft = dueKm != null ? dueKm - odometer : null;
  const daysLeft = dueDate ? days(today, dueDate) : null;
  const pKm = item.everyKm ? (odometer - baseKm) / item.everyKm : 0;
  const pDate = dueDate ? days(baseDate, today) / Math.max(1, days(baseDate, dueDate)) : 0;
  const over = (kmLeft != null && kmLeft < 0) || (daysLeft != null && daysLeft < 0);
  const soon = (kmLeft != null && item.everyKm != null && kmLeft <= item.everyKm * 0.1) || (daysLeft != null && daysLeft <= 14);
  return { dueKm, dueDate, kmLeft, daysLeft, progress: Math.min(1, Math.max(0, pKm, pDate)), by: pKm >= pDate ? 'km' : 'date', status: over ? 'over' : soon ? 'soon' : 'ok' };
}

// ── 保固 ─────────────────────────────────────────────
export interface WarrantyLike { label: string; until: string | null; km: number | null }

/** 保固：到期日與里程上限，先到為準（同保養項目的「快到了」規則） */
export function warrantyStatus(w: WarrantyLike, odometer: number, today: string, startDate: string | null): ServiceStatus | null {
  if (!w.until && !w.km) return null;
  const kmLeft = w.km != null ? w.km - odometer : null;
  const daysLeft = w.until ? days(today, w.until) : null;
  const pKm = w.km ? odometer / w.km : 0;
  const pDate = w.until && startDate ? days(startDate, today) / Math.max(1, days(startDate, w.until)) : 0;
  const over = (kmLeft != null && kmLeft < 0) || (daysLeft != null && daysLeft < 0);
  const soon = (kmLeft != null && w.km != null && kmLeft <= w.km * 0.1) || (daysLeft != null && daysLeft <= 14);
  return { dueKm: w.km, dueDate: w.until, kmLeft, daysLeft, progress: Math.min(1, Math.max(0, pKm, pDate)), by: pKm >= pDate ? 'km' : 'date', status: over ? 'over' : soon ? 'soon' : 'ok' };
}

// ── 總覽「接下來」──────────────────────────────────────
export type UpcomingKind = 'policy' | 'service' | 'inspection' | 'licenseTax' | 'fuelFee' | 'warranty';
export interface Upcoming { key: string; kind: UpcomingKind; refId: string | null; label: string; date: string | null; daysLeft: number | null; kmLeft: number | null; status: DueStatus; window?: string }

export interface VehicleV2 extends VehicleLike {
  warrantyUntil?: string | null;
  warrantyKm?: number | null;
  extWarrantyUntil?: string | null;
  extWarrantyKm?: number | null;
  year?: number | null;
  /** #165 出廠月份（選填，1–12） */
  madeMonth?: number | null;
}

/** 依里程推估到期日（用最近的月均里程；沒有時不推估） */
const estDate = (kmLeft: number | null, perDay: number | null, today: string) => (kmLeft != null && perDay && perDay > 0 ? addDays(today, Math.round(kmLeft / perDay)) : null);

/** 總覽「接下來」：保單到期、保養項目、驗車、牌照稅、燃料費、保固，依日期排序（只有里程的依月均里程推估） */
export function upcomingFor(v: VehicleV2, policies: PolicyLike[], items: ServiceItemLike[], today: string, kmPerDay: number | null = null): Upcoming[] {
  const out: Upcoming[] = [];
  for (const p of currentPolicies(policies.filter((x) => x.vehicleId === v.id))) {
    const st = policyStatus(p, today);
    out.push({ key: `policy:${p.id}`, kind: 'policy', refId: p.id, label: `${POLICY_KIND_LABEL[p.kind]}到期${p.insurer ? `（${p.insurer}）` : ''}`, date: p.endDate, daysLeft: st.daysLeft, kmLeft: null, status: st.status });
  }
  for (const it of items.filter((x) => x.vehicleId === v.id)) {
    const st = serviceItemStatus(it, v.odometer, today);
    if (!st) continue;
    const byKm = estDate(st.kmLeft, kmPerDay, today);
    const date = [st.dueDate, byKm].filter(Boolean).sort()[0] ?? null;
    out.push({ key: `service:${it.id}`, kind: 'service', refId: it.id, label: it.name, date, daysLeft: date ? days(today, date) : null, kmLeft: st.kmLeft, status: st.status });
  }
  for (const r of fixedReminders({ ...v, insuranceExpiry: null }, today)) {
    const kind: UpcomingKind = r.key === 'inspection' ? 'inspection' : r.key === 'fuelFee' ? 'fuelFee' : 'licenseTax';
    out.push({ key: `${r.key}:${r.date}`, kind, refId: null, label: r.label, date: r.date, daysLeft: r.daysLeft, kmLeft: null, status: r.daysLeft < 0 ? 'over' : r.daysLeft <= 30 ? 'soon' : 'ok', window: r.window });
  }
  const wars: Array<[string, WarrantyLike]> = [
    ['factory', { label: '原廠保固', until: v.warrantyUntil ?? null, km: v.warrantyKm ?? null }],
    ['extended', { label: '延長保固', until: v.extWarrantyUntil ?? null, km: v.extWarrantyKm ?? null }],
  ];
  for (const [k, w] of wars) {
    const st = warrantyStatus(w, v.odometer, today, v.year ? `${v.year}-01-01` : null);
    if (!st) continue;
    const date = [st.dueDate, estDate(st.kmLeft, kmPerDay, today)].filter(Boolean).sort()[0] ?? null;
    out.push({ key: `warranty:${k}`, kind: 'warranty', refId: null, label: `${w.label}到期`, date, daysLeft: date ? days(today, date) : null, kmLeft: st.kmLeft, status: st.status });
  }
  return out.sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.label.localeCompare(b.label));
}

// ── 舊資料移轉 ───────────────────────────────────────
export const VEHICLE_SCHEMA = 2;
export const legacyPolicyId = (vehicleId: string) => `${vehicleId}:legacy-insurance`;
export const legacyServiceId = (vehicleId: string) => `${vehicleId}:legacy-service`;

/**
 * 舊欄位轉新結構（id 固定，兩台裝置同時移轉也只會有一筆）：
 * InsuranceExpiry → 一張強制險保單（起日＝到期日往前一年）；ServiceEveryKm/Months＋LastServiceKm/Date →「定期保養」項目。
 * 舊欄位保留不刪。
 */
export function legacyVehicleDrafts(v: VehicleLike & { schema?: number }): { policy: (Omit<PolicyLike, 'id'> & { id: string }) | null; item: ServiceItemLike | null } {
  if ((v.schema ?? 1) >= VEHICLE_SCHEMA) return { policy: null, item: null };
  const policy = v.insuranceExpiry
    ? { id: legacyPolicyId(v.id), vehicleId: v.id, kind: 'Compulsory' as const, insurer: '', policyNo: '', coverage: '', startDate: addDays(addMonths(v.insuranceExpiry, -12), 1), endDate: v.insuranceExpiry, premium: null, agentName: '', agentPhone: '', remindDays: [...DEFAULT_POLICY_REMIND] }
    : null;
  const item = v.serviceEveryKm || v.serviceEveryMonths
    ? { id: legacyServiceId(v.id), vehicleId: v.id, name: '定期保養', everyKm: v.serviceEveryKm, everyMonths: v.serviceEveryMonths, lastKm: v.lastServiceKm, lastDate: v.lastServiceDate }
    : null;
  return { policy, item };
}

// ── 快速里程 ─────────────────────────────────────────
/**
 * 只打後幾碼：位數比上次少時，用上次里程的前段補齊；補齊後比上次小就往上進一位。
 * 例：上次 48,210，打 500 → 48,500；打 100 → 49,100；打 48500 → 48,500。
 */
export function completeOdometer(last: number, typed: string): number | null {
  const digits = typed.replace(/\D/g, '');
  if (!digits) return null;
  const n = Number(digits);
  const lastLen = String(Math.max(0, Math.floor(last))).length;
  if (digits.length >= lastLen) return n;
  const base = 10 ** digits.length;
  let v = Math.floor(last / base) * base + n;
  if (v < last) v += base;
  return v;
}

export const ODOMETER_STEPS = [10, 50, 100, 500];

// ── 共用車調配 ────────────────────────────────────────
export type BookingKind = 'Use' | 'Block';
export type BookingState = 'booked' | 'inUse' | 'ended' | 'cancelled';
export const BOOKING_STATE_LABEL: Record<BookingState, string> = { booked: '已預約', inUse: '使用中', ended: '已結束', cancelled: '取消' };

/** 共用資料只有「誰、哪個時段」；備註存在預約人的個人加密區 */
export interface BookingLike {
  id: string;
  vehicleId: string;
  memberId: string;
  kind: BookingKind;
  /** 台灣時間 YYYY-MM-DDTHH:mm */
  start: string;
  end: string;
  cancelled: boolean;
  returnedAt?: string | null;
}

export const DURATION_PRESETS: Array<{ key: string; label: string; minutes: number | 'day' }> = [
  { key: '1h', label: '1 小時', minutes: 60 },
  { key: '3h', label: '3 小時', minutes: 180 },
  { key: 'half', label: '半天', minutes: 240 },
  { key: 'day', label: '整天', minutes: 'day' },
];

const toMin = (dt: string) => Date.parse(`${dt}:00Z`) / 60000;
const fromMin = (m: number) => new Date(m * 60000).toISOString().slice(0, 16);
export const addMinutes = (dt: string, n: number) => fromMin(toMin(dt) + n);
export const isDateTime = (s: string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}:00Z`));

/** 時長快捷：整天＝到當天 24:00 */
export function presetEnd(start: string, preset: number | 'day'): string {
  return preset === 'day' ? `${addDays(start.slice(0, 10), 1)}T00:00` : addMinutes(start, preset);
}

/** 台灣現在時間 YYYY-MM-DDTHH:mm */
export const nowTaipei = (ms = Date.now()) => new Date(ms + 8 * 3600000).toISOString().slice(0, 16);

export function bookingState(b: BookingLike, now: string): BookingState {
  if (b.cancelled) return 'cancelled';
  if (now < b.start) return 'booked';
  if (now < b.end && !b.returnedAt) return 'inUse';
  return 'ended';
}

const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) => a.start < b.end && b.start < a.end;
const live = (list: BookingLike[], exceptId?: string) => list.filter((x) => !x.cancelled && x.id !== exceptId);
const hhmm = (dt: string) => dt.slice(11, 16);
export const formatSlot = (b: { start: string; end: string }) => `${Number(b.start.slice(5, 7))}/${Number(b.start.slice(8, 10))} ${hhmm(b.start)}–${b.end.slice(0, 10) === b.start.slice(0, 10) ? hhmm(b.end) : `${Number(b.end.slice(5, 7))}/${Number(b.end.slice(8, 10))} ${hhmm(b.end)}`}`;

/** 同一台車、從 from 起第一個放得下這段時長的空檔 */
export function nextAvailable(list: BookingLike[], vehicleId: string, from: string, minutes: number, exceptId?: string): { start: string; end: string } {
  const busy = live(list, exceptId).filter((x) => x.vehicleId === vehicleId).sort((a, b) => a.start.localeCompare(b.start));
  let start = from;
  for (let guard = 0; guard < 500; guard++) {
    const end = addMinutes(start, minutes);
    const hit = busy.find((x) => overlaps({ start, end }, x));
    if (!hit) return { start, end };
    start = hit.end;
  }
  return { start, end: addMinutes(start, minutes) };
}

/**
 * 預約驗證（只要時間）：起訖必填且結束晚於開始；同一台車不能重疊（含保養停用時段）；
 * 同一人同時段只能預約一台。重疊時附上下一個可用時段。
 */
export function checkBooking(
  list: BookingLike[],
  draft: Pick<BookingLike, 'vehicleId' | 'memberId' | 'kind' | 'start' | 'end'> & { id?: string },
  memberName: (id: string) => string,
  vehicleName: (id: string) => string,
): { error: string; suggestion?: { start: string; end: string } } | null {
  if (!isDateTime(draft.start) || !isDateTime(draft.end)) return { error: '請選擇開始與結束時間' };
  if (draft.end <= draft.start) return { error: '結束時間要晚於開始時間' };
  const others = live(list, draft.id);
  const sameCar = others.filter((x) => x.vehicleId === draft.vehicleId && overlaps(draft, x));
  const minutes = toMin(draft.end) - toMin(draft.start);
  const block = sameCar.find((x) => x.kind === 'Block');
  if (block) return { error: `${formatSlot(block)} 車子保養停用`, suggestion: draft.kind === 'Use' ? nextAvailable(list, draft.vehicleId, draft.start, minutes, draft.id) : undefined };
  const clash = sameCar[0];
  if (clash) return { error: `和${memberName(clash.memberId)}的預約重疊（${formatSlot(clash)}）`, suggestion: nextAvailable(list, draft.vehicleId, draft.start, minutes, draft.id) };
  if (draft.kind === 'Use') {
    const mine = others.find((x) => x.kind === 'Use' && x.memberId === draft.memberId && x.vehicleId !== draft.vehicleId && overlaps(draft, x));
    if (mine) return { error: `你在這段時間已預約「${vehicleName(mine.vehicleId)}」（${formatSlot(mine)}）` };
  }
  return null;
}

/** 現在誰在用（只顯示名字） */
export const inUseNow = <T extends BookingLike>(list: T[], vehicleId: string, now: string): T | null =>
  list.find((b) => b.vehicleId === vehicleId && b.kind === 'Use' && bookingState(b, now) === 'inUse') ?? null;

/**
 * 超過結束時間未還車（預約人沒按「已還車」）：提醒下一位預約者。
 * 只在交接很近時提醒：下一筆在上一筆結束後 3 小時內開始，且現在在上一筆結束後 3 小時內。
 */
export function overdueForNext<T extends BookingLike>(list: T[], now: string): Array<{ overdue: T; next: T }> {
  const out: Array<{ overdue: T; next: T }> = [];
  const uses = list.filter((b) => !b.cancelled && b.kind === 'Use').sort((a, b) => a.start.localeCompare(b.start));
  for (const b of uses) {
    if (b.returnedAt || now < b.end || now > addMinutes(b.end, 180)) continue;
    const next = uses.find((x) => x.vehicleId === b.vehicleId && x.id !== b.id && x.start >= b.end && x.start <= addMinutes(b.end, 180) && now < x.end);
    if (next && next.memberId !== b.memberId) out.push({ overdue: b, next });
  }
  return out;
}
