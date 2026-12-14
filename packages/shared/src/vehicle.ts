/** 車輛管理（data-model §7）：里程、加滿到加滿油耗、保養、統計、固定提醒 */
import { addDays } from './stock';

export type VehicleKind = 'Gasoline' | 'EV' | 'Hybrid' | 'Motorcycle' | 'EMotorcycle';
export type RecordType = 'Fuel' | 'Charge' | 'Service' | 'Repair' | 'Tax' | 'Insurance' | 'Parking';

export const VEHICLE_KIND_LABEL: Record<VehicleKind, string> = { Gasoline: '汽油', EV: '電動', Hybrid: '油電', Motorcycle: '機車', EMotorcycle: '電動機車' };
/** #165 電動車（汽車或機車）：能源記充電／度、免燃料費 */
export const isElectric = (k: VehicleKind) => k === 'EV' || k === 'EMotorcycle';
/** 機車（燃油或電動）：驗車與保養週期依機車 */
export const isMotorcycle = (k: VehicleKind) => k === 'Motorcycle' || k === 'EMotorcycle';
/** 免驗車：電動機車免排氣定檢 */
export const inspectionExempt = (k: VehicleKind) => k === 'EMotorcycle';
export const RECORD_LABEL: Record<RecordType, string> = { Fuel: '加油', Charge: '充電', Service: '保養', Repair: '維修', Tax: '稅費', Insurance: '保險', Parking: '停車' };
/** 必填里程的紀錄類型 */
export const NEEDS_ODOMETER: readonly RecordType[] = ['Fuel', 'Charge', 'Service', 'Repair'];
/** 花費組成分組 */
export type CostGroup = 'energy' | 'maintenance' | 'fees' | 'parking';
export const COST_GROUP_LABEL: Record<CostGroup, string> = { energy: '能源', maintenance: '保養維修', fees: '稅費保險', parking: '停車' };
export const costGroup = (t: RecordType): CostGroup => (t === 'Fuel' || t === 'Charge' ? 'energy' : t === 'Service' || t === 'Repair' ? 'maintenance' : t === 'Parking' ? 'parking' : 'fees');
export const energyType = (k: VehicleKind): RecordType => (isElectric(k) ? 'Charge' : 'Fuel');
export const energyUnit = (k: VehicleKind) => (isElectric(k) ? { amount: '度', eff: 'km/度' } : { amount: '公升', eff: 'km/L' });

export interface VehicleLike {
  id: string;
  name: string;
  kind: VehicleKind;
  odometer: number;
  odometerAt: string;
  serviceEveryKm: number | null;
  serviceEveryMonths: number | null;
  lastServiceKm: number | null;
  lastServiceDate: string | null;
  insuranceExpiry: string | null;
  inspectionDue: string | null;
  /** 驗車週期（月）：null／未設＝智慧判讀（依車種與車齡）、0＝不重複、其他＝固定月數；驗車日只記月份，存成該月最後一天 */
  inspectionEveryMonths?: number | null;
  /** 固定驗車月份（1–12，通常是發照月）；下次驗車日由此算出 */
  inspectionMonth?: number | null;
  /** 資料版本：2＝保單與保養項目已移轉成新結構（#38） */
  schema?: number;
  /** 家裡共用的車：才出現在「調配」 */
  shared?: boolean;
  /** #81 用途：營業用車牌照稅分 4 月、10 月兩期 */
  use?: 'private' | 'business' | null;
  /** #165-B 停用：已出售或不再使用（不提醒、不出現在調配）；null／未設＝使用中 */
  retired?: VehicleRetired | null;
  /** 停用日期（YYYY-MM-DD） */
  retiredAt?: string | null;
}
export type VehicleRetired = 'sold' | 'unused';
export const RETIRED_LABEL: Record<VehicleRetired, string> = { sold: '已出售', unused: '不再使用' };
/** 使用中的車（沒有停用） */
export const isActiveVehicle = (v: Pick<VehicleLike, 'retired'>) => !v.retired;
export interface RecordLike {
  id: string;
  vehicleId: string;
  type: RecordType;
  date: string;
  odometer: number | null;
  amount: number;
  liters: number | null;
  fullTank: boolean;
  note: string;
  isRegularService: boolean;
}

export const OdometerJump = 5000;

/** 里程更新驗證：不可小於目前值；單次增加超過 5,000 km 需確認 */
export function validateOdometer(current: number, next: number): { error?: string; confirm?: string } {
  if (!Number.isFinite(next) || next < 0) return { error: '請輸入里程' };
  if (next < current) return { error: `里程不可小於目前的 ${current.toLocaleString('en-US')} km` };
  if (next - current > OdometerJump) return { confirm: `這次增加 ${(next - current).toLocaleString('en-US')} km，確定嗎？` };
  return {};
}

export function validateRecord(r: Pick<RecordLike, 'type' | 'odometer' | 'amount' | 'liters'>): string | null {
  if (!(r.amount > 0)) return '金額需大於 0';
  if (NEEDS_ODOMETER.includes(r.type) && !(r.odometer != null && r.odometer > 0)) return `${RECORD_LABEL[r.type]}需填寫里程`;
  if (r.liters != null && !(r.liters > 0)) return '數量需大於 0';
  return null;
}

const byOdo = (a: RecordLike, b: RecordLike) => (a.odometer! - b.odometer!) || a.date.localeCompare(b.date);

export interface EfficiencyPoint { date: string; odometer: number; km: number; amount: number; value: number; low: boolean }

/** 油耗只用「加滿到加滿」：兩次加滿之間的里程 ÷ 期間加入的總量（含中間未加滿的） */
export function efficiency(records: RecordLike[], type: RecordType = 'Fuel'): { points: EfficiencyPoint[]; average: number | null } {
  const list = records.filter((r) => r.type === type && r.odometer != null && r.liters != null).sort(byOdo);
  const raw: Omit<EfficiencyPoint, 'low'>[] = [];
  let prevFull: RecordLike | null = null;
  let acc = 0;
  for (const r of list) {
    if (prevFull) acc += r.liters!;
    if (r.fullTank) {
      if (prevFull && acc > 0 && r.odometer! > prevFull.odometer!) {
        const km = r.odometer! - prevFull.odometer!;
        raw.push({ date: r.date, odometer: r.odometer!, km, amount: acc, value: Math.round((km / acc) * 10) / 10 });
      }
      prevFull = r;
      acc = 0;
    }
  }
  const tk = raw.reduce((n, p) => n + p.km, 0);
  const ta = raw.reduce((n, p) => n + p.amount, 0);
  const average = ta > 0 ? Math.round((tk / ta) * 10) / 10 : null;
  return { points: raw.map((p) => ({ ...p, low: average != null && p.value < average * 0.9 })), average };
}

export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = m - 1 + n;
  const yy = y + Math.floor(total / 12);
  const mm = ((total % 12) + 12) % 12 + 1;
  const dim = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  return `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(d, dim)).padStart(2, '0')}`;
}
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** 下次保養：里程或時間先到者為準 */
export function nextService(v: VehicleLike, today: string) {
  if (!v.serviceEveryKm && !v.serviceEveryMonths) return null;
  const baseKm = v.lastServiceKm ?? 0;
  const baseDate = v.lastServiceDate ?? v.odometerAt;
  const dueKm = v.serviceEveryKm ? baseKm + v.serviceEveryKm : null;
  const dueDate = v.serviceEveryMonths ? addMonths(baseDate, v.serviceEveryMonths) : null;
  const pKm = dueKm != null ? (v.odometer - baseKm) / v.serviceEveryKm! : 0;
  const pDate = dueDate ? days(baseDate, today) / Math.max(1, days(baseDate, dueDate)) : 0;
  const progress = Math.max(0, Math.max(pKm, pDate));
  const kmLeft = dueKm != null ? dueKm - v.odometer : null;
  const daysLeft = dueDate ? days(today, dueDate) : null;
  return { dueKm, dueDate, kmLeft, daysLeft, progress: Math.min(1, progress), by: pKm >= pDate ? ('km' as const) : ('date' as const), status: progress >= 1 ? ('over' as const) : progress >= 0.8 ? ('soon' as const) : ('ok' as const) };
}

export interface Reminder { key: string; label: string; date: string; daysLeft: number; window?: string }

/**
 * 建議驗車週期（月，台灣規定）：汽車出廠滿 5 年每年 1 次、滿 10 年每年 2 次；
 * 機車出廠滿 5 年每年排氣定檢（電動機車免）。未滿 5 年或不知道出廠年回 null。
 */
export function suggestInspectionMonths(kind: VehicleKind, year: number | null | undefined, today: string): number | null {
  if (!year || inspectionExempt(kind)) return null;
  const age = Number(today.slice(0, 4)) - year;
  if (age < 5) return null;
  if (isMotorcycle(kind)) return 12;
  return age >= 10 ? 6 : 12;
}
export function validateInspectionEvery(n: number | null | undefined): string | null {
  if (n == null || n === 0) return null;
  return Number.isInteger(n) && n >= 1 && n <= 60 ? null : '驗車週期需在 1–60 個月';
}
/** 驗車只記月份：任何日期轉成該月最後一天（月底前驗完即可） */
export function inspectionMonthEnd(iso: string): string {
  const [y, m] = iso.split('-').map(Number);
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(dim).padStart(2, '0')}`;
}
/**
 * 智慧判讀：這次驗車（月份 at）之後隔幾個月再驗。
 * 不知道出廠年→每年；出廠未滿 5 年→跳到滿 5 年的同月；機車每年；汽車半年後已滿 10 年→每半年，否則每年。
 */
export function autoInspectionStep(kind: VehicleKind, year: number | null | undefined, at: string): number {
  if (!year) return 12;
  const y = Number(at.slice(0, 4));
  if (y - year < 5) return (year + 5 - y) * 12;
  if (isMotorcycle(kind)) return 12;
  return Number(addMonths(at, 6).slice(0, 4)) - year >= 10 ? 6 : 12;
}
/**
 * 固定驗車月份 → 最近一期（本月還沒過就算本月）。每半年（或智慧判讀汽車滿 10 年）時該月與 6 個月後輪流；
 * 智慧判讀出廠未滿 5 年時排到滿 5 年那年的這個月。
 */
export function inspectionDueFromMonth(month: number | null | undefined, today: string, everyMonths: number | null | undefined, car?: { kind: VehicleKind; year?: number | null }): string | null {
  if (!month) return null;
  // 電動機車免排氣定檢：智慧判讀不排驗車（使用者選了固定週期才排）
  if (everyMonths == null && car && inspectionExempt(car.kind)) return null;
  const y = Number(today.slice(0, 4));
  const year = car?.year ?? null;
  const half = everyMonths === 6 || (everyMonths == null && !!year && !(car && isMotorcycle(car.kind)) && y - year >= 10);
  const months = half ? [month, ((month + 5) % 12) + 1] : [month];
  const at = (yy: number, mm: number) => inspectionMonthEnd(`${yy}-${String(mm).padStart(2, '0')}-01`);
  if (everyMonths == null && year && y - year < 5) return at(year + 5, month);
  const ym = today.slice(0, 7);
  return [y, y + 1].flatMap((yy) => months.map((mm) => at(yy, mm))).filter((d) => d.slice(0, 7) >= ym).sort()[0];
}
export function validateInspectionMonth(n: number | null | undefined): string | null {
  return n == null || (Number.isInteger(n) && n >= 1 && n <= 12) ? null : '驗車月份需在 1–12 月';
}
/**
 * 完成驗車後的下次驗車月份（月底）：從原本的驗車月按週期往後推到本月之後（逾期驗車不改變基準）。
 * everyMonths：0＝不重複（回 null）、null／undefined＝智慧判讀（需 car）、其他＝固定月數。
 */
export function nextInspectionDue(due: string | null, everyMonths: number | null | undefined, today: string, car?: { kind: VehicleKind; year?: number | null }): string | null {
  if (everyMonths === 0) return null;
  if (everyMonths == null && car && inspectionExempt(car.kind)) return null;
  let d = inspectionMonthEnd(due ?? today);
  do d = inspectionMonthEnd(addMonths(`${d.slice(0, 7)}-01`, everyMonths || autoInspectionStep(car?.kind ?? 'Gasoline', car?.year, d)));
  while (d.slice(0, 7) <= today.slice(0, 7)); // 這個月剛驗完，本月這一期算已完成
  return d;
}

/** 固定提醒：牌照稅 4/1–4/30（營業用另有 10/1–10/31）、公路養管費 7/1–7/31（有油箱的車，電動車與電動機車不收）、強制險到期、驗車 */
export function fixedReminders(v: VehicleLike, today: string): Reminder[] {
  const y = Number(today.slice(0, 4));
  const yearly = (mmdd: string) => (today <= `${y}-${mmdd}` ? `${y}-${mmdd}` : `${y + 1}-${mmdd}`);
  const out: Reminder[] = [];
  // 營業用車分兩期：取比較近的那一期
  const apr = yearly('04-30');
  const oct = v.use === 'business' && !isElectric(v.kind) ? yearly('10-31') : null;
  const tax = oct && oct < apr ? oct : apr;
  out.push({ key: 'licenseTax', label: '使用牌照稅', date: tax, daysLeft: days(today, tax), window: tax === oct ? '10/1–10/31' : '4/1–4/30' });
  if (!isElectric(v.kind)) {
    const fee = yearly('07-31');
    out.push({ key: 'fuelFee', label: '公路養管費', date: fee, daysLeft: days(today, fee), window: '7/1–7/31' });
  }
  if (v.insuranceExpiry) out.push({ key: 'insurance', label: '強制險到期', date: v.insuranceExpiry, daysLeft: days(today, v.insuranceExpiry) });
  if (v.inspectionDue) out.push({ key: 'inspection', label: '驗車', date: v.inspectionDue, daysLeft: days(today, v.inspectionDue) });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

const monthStart = (m: string) => `${m}-01`;
const nextMonth = (m: string) => addMonths(`${m}-01`, 1).slice(0, 7);

/** 以里程讀數線性內插某天的里程 */
function odoAt(readings: Array<{ date: string; odometer: number }>, date: string): number | null {
  if (!readings.length || date < readings[0].date || date > readings[readings.length - 1].date) return null;
  for (let i = 0; i < readings.length; i++) {
    const r = readings[i];
    if (r.date === date) return r.odometer;
    if (r.date > date) {
      const p = readings[i - 1];
      return p.odometer + ((r.odometer - p.odometer) * days(p.date, date)) / Math.max(1, days(p.date, r.date));
    }
  }
  return readings[readings.length - 1].odometer;
}

/**
 * 統計（期間 from–to，含頭尾）：每公里成本＝期間總花費 ÷ 行駛里程；
 * 月均里程只算完整月份（以里程讀數內插月初、月底）。
 */
export function vehicleStats(records: RecordLike[], from: string, to: string, extraReadings: Array<{ date: string; odometer: number }> = []) {
  const inRange = records.filter((r) => r.date >= from && r.date <= to);
  const total = inRange.reduce((n, r) => n + r.amount, 0);
  const readings = [...records.filter((r) => r.odometer != null).map((r) => ({ date: r.date, odometer: r.odometer! })), ...extraReadings].sort((a, b) => a.date.localeCompare(b.date) || a.odometer - b.odometer);
  // 同一天取最大值，避免同日多筆造成內插跳動
  const dedup: typeof readings = [];
  for (const r of readings) {
    if (dedup.length && dedup[dedup.length - 1].date === r.date) dedup[dedup.length - 1].odometer = Math.max(dedup[dedup.length - 1].odometer, r.odometer);
    else dedup.push({ ...r });
  }
  const inside = dedup.filter((r) => r.date >= from && r.date <= to);
  const km = inside.length >= 2 ? Math.round(inside[inside.length - 1].odometer - inside[0].odometer) : 0;
  // 完整月份：月初與下月初都在讀數範圍內，且在統計期間內
  let fullMonths = 0;
  let fullKm = 0;
  for (let m = from.slice(0, 7); monthStart(m) <= to; m = nextMonth(m)) {
    const s = monthStart(m);
    const e = monthStart(nextMonth(m));
    if (s < from || addDays(e, -1) > to) continue;
    const a = odoAt(dedup, s);
    const b = odoAt(dedup, e);
    if (a == null || b == null) continue;
    fullMonths++;
    fullKm += b - a;
  }
  const groups = { energy: 0, maintenance: 0, fees: 0, parking: 0 } as Record<CostGroup, number>;
  for (const r of inRange) groups[costGroup(r.type)] += r.amount;
  return {
    total,
    km,
    costPerKm: km > 0 ? Math.round((total / km) * 10) / 10 : null,
    monthlyKm: fullMonths ? Math.round(fullKm / fullMonths) : null,
    fullMonths,
    groups,
  };
}

/** 每月花費（依分組堆疊） */
export function monthlyCosts(records: RecordLike[], months: string[]): Array<{ month: string } & Record<CostGroup, number> & { total: number }> {
  return months.map((month) => {
    const g = { energy: 0, maintenance: 0, fees: 0, parking: 0 } as Record<CostGroup, number>;
    for (const r of records) if (r.date.startsWith(month)) g[costGroup(r.type)] += r.amount;
    return { month, ...g, total: g.energy + g.maintenance + g.fees + g.parking };
  });
}

/**
 * #165 新車建議（只是建議，畫面要讓使用者確認；已經填了值就不覆蓋）：
 * 填了出廠年月時，驗車月份建議為出廠月（發照月通常接近出廠月），智慧判讀從滿 5 年那年開始排；電動機車不建議驗車月份。
 */
export function newVehicleSuggestion(input: { kind: VehicleKind; year: number | null | undefined; month: number | null | undefined; inspectionMonth: number | null | undefined }, today: string): { inspectionMonth: number | null; firstInspection: string | null } {
  if (inspectionExempt(input.kind) || !input.year || !input.month || input.month < 1 || input.month > 12) return { inspectionMonth: input.inspectionMonth ?? null, firstInspection: null };
  const month = input.inspectionMonth ?? input.month;
  return { inspectionMonth: month, firstInspection: inspectionDueFromMonth(month, today, null, { kind: input.kind, year: input.year }) };
}
export function validateMadeMonth(n: number | null | undefined): string | null {
  return n == null || (Number.isInteger(n) && n >= 1 && n <= 12) ? null : '出廠月份需在 1–12 月';
}
