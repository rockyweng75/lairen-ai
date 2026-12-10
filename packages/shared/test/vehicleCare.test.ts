import { describe, expect, it } from 'vitest';
import {
  checkBooking, completeOdometer, currentPolicies, legacyPolicyId, legacyVehicleDrafts, nextAvailable, overdueForNext, policyStatus, presetEnd,
  renewalDraft, policyEndFor, policyTermYears, serviceItemStatus, upcomingFor, bookingState, inUseNow, warrantyStatus, validatePolicy, type BookingLike, type PolicyLike, type VehicleLike,
} from '../src';

const policy = (p: Partial<PolicyLike> = {}): PolicyLike => ({
  id: 'p1', vehicleId: 'v', kind: 'Compulsory', insurer: '富邦', policyNo: 'A1', coverage: '', startDate: '2026-01-01', endDate: '2026-12-31', premium: 900, agentName: '', agentPhone: '', remindDays: [30, 7], ...p,
});
const vehicle = (p: Partial<VehicleLike> = {}): VehicleLike => ({
  id: 'v', name: '家用車', kind: 'Gasoline', odometer: 48210, odometerAt: '2026-11-01', serviceEveryKm: 5000, serviceEveryMonths: 6, lastServiceKm: 45000, lastServiceDate: '2026-06-01', insuranceExpiry: '2027-03-15', inspectionDue: null, ...p,
});

describe('保單', () => {
  it('到期狀態：提醒天數內為快到了、過了為已過期', () => {
    expect(policyStatus(policy(), '2026-11-17')).toEqual({ daysLeft: 44, status: 'ok' });
    expect(policyStatus(policy(), '2026-12-01').status).toBe('soon');
    expect(policyStatus(policy(), '2027-01-01').status).toBe('over');
    expect(policyStatus(policy({ remindDays: [60] }), '2026-11-17').status).toBe('soon');
  });
  it('續保：起訖日順延一年，其他帶入；舊保單續保後不算目前有效', () => {
    const next = renewalDraft(policy());
    expect(next).toMatchObject({ startDate: '2027-01-01', endDate: '2027-12-31', insurer: '富邦', premium: 900, kind: 'Compulsory' });
    expect(renewalDraft(policy({ startDate: '2026-03-16', endDate: '2027-03-15' }))).toMatchObject({ startDate: '2027-03-16', endDate: '2028-03-15' });
    const list = [policy({ renewedBy: 'p2' }), policy({ id: 'p2', ...next })];
    expect(currentPolicies(list).map((p) => p.id)).toEqual(['p2']);
  });
  it('多種期數：1／2／3 年期，續保順延同樣年數', () => {
    expect(policyEndFor('2026-03-16', 2)).toBe('2028-03-15');
    expect(policyTermYears('2026-03-16', '2028-03-15')).toBe(2);
    expect(policyTermYears('2024-02-29', '2027-02-28')).toBe(3);
    expect(policyTermYears('2026-01-01', '2026-06-30')).toBeNull();
    expect(renewalDraft(policy({ startDate: '2025-01-01', endDate: '2026-12-31' }))).toMatchObject({ startDate: '2027-01-01', endDate: '2028-12-31' });
    expect(renewalDraft(policy({ startDate: '2024-01-01', endDate: '2026-12-31' }))).toMatchObject({ startDate: '2027-01-01', endDate: '2029-12-31' });
    expect(renewalDraft(policy({ startDate: '2026-07-01', endDate: '2026-12-31' }))).toMatchObject({ startDate: '2027-01-01', endDate: '2027-06-30' });
  });
  it('驗證', () => {
    expect(validatePolicy({ startDate: '2026-01-01', endDate: '2025-12-31', premium: null, remindDays: [30] })).toMatch('早於');
    expect(validatePolicy({ startDate: '', endDate: '2025-12-31', premium: null, remindDays: [30] })).toMatch('起訖日');
    expect(validatePolicy({ startDate: '2026-01-01', endDate: '2026-12-31', premium: 0, remindDays: [30, 7] })).toBeNull();
  });
});

describe('保養項目', () => {
  const item = { everyKm: 5000, everyMonths: 6, lastKm: 45000, lastDate: '2026-06-01' };
  it('里程與月份先到為準', () => {
    // 里程：還有 1,790 km；日期：12/1，還有 14 天 → 快到了（14 天內）
    const st = serviceItemStatus(item, 48210, '2026-11-17')!;
    expect(st).toMatchObject({ dueKm: 50000, dueDate: '2026-12-01', kmLeft: 1790, daysLeft: 14, status: 'soon', by: 'date' });
    expect(serviceItemStatus(item, 48210, '2026-10-01')!.status).toBe('ok');
    // 剩 10% 里程（500 km）就是快到了
    expect(serviceItemStatus(item, 49600, '2026-07-01')!).toMatchObject({ status: 'soon', by: 'km' });
    expect(serviceItemStatus(item, 50100, '2026-07-01')!.status).toBe('over');
    expect(serviceItemStatus(item, 48210, '2026-12-02')!.status).toBe('over');
    expect(serviceItemStatus({ everyKm: null, everyMonths: null, lastKm: null, lastDate: null }, 1, '2026-01-01')).toBeNull();
  });
  it('重新起算：上次里程與日期換成這次', () => {
    expect(serviceItemStatus({ ...item, lastKm: 48210, lastDate: '2026-11-17' }, 48210, '2026-11-17')).toMatchObject({ dueKm: 53210, dueDate: '2027-05-17', status: 'ok' });
  });
  it('保固：到期日與里程上限', () => {
    expect(warrantyStatus({ label: '原廠保固', until: '2027-01-01', km: 100000 }, 95000, '2026-11-17', '2022-01-01')!.status).toBe('soon');
    expect(warrantyStatus({ label: '原廠保固', until: '2026-11-01', km: null }, 0, '2026-11-17', null)!.status).toBe('over');
  });
});

describe('接下來', () => {
  it('保單、保養、稅費、驗車依日期排序', () => {
    const v = { ...vehicle({ inspectionDue: '2027-02-01' }), warrantyUntil: '2028-01-01', warrantyKm: null };
    const list = upcomingFor(v, [policy({ endDate: '2027-03-15' })], [{ id: 's1', vehicleId: 'v', name: '機油', everyKm: 5000, everyMonths: 6, lastKm: 45000, lastDate: '2026-06-01' }], '2026-11-17');
    expect(list.map((x) => x.kind)).toEqual(['service', 'inspection', 'policy', 'licenseTax', 'fuelFee', 'warranty']);
    expect(list[0]).toMatchObject({ label: '機油', status: 'soon' });
  });
});

describe('舊資料移轉', () => {
  it('強制險到期轉成一張強制險保單；保養週期轉成「定期保養」', () => {
    const { policy: p, item } = legacyVehicleDrafts(vehicle());
    expect(p).toMatchObject({ id: legacyPolicyId('v'), kind: 'Compulsory', startDate: '2026-03-16', endDate: '2027-03-15' });
    expect(item).toMatchObject({ name: '定期保養', everyKm: 5000, everyMonths: 6, lastKm: 45000, lastDate: '2026-06-01' });
  });
  it('沒有舊欄位或已移轉時不產生', () => {
    expect(legacyVehicleDrafts(vehicle({ insuranceExpiry: null, serviceEveryKm: null, serviceEveryMonths: null }))).toEqual({ policy: null, item: null });
    expect(legacyVehicleDrafts({ ...vehicle(), schema: 2 })).toEqual({ policy: null, item: null });
  });
});

describe('快速里程補位', () => {
  it('只打後幾碼', () => {
    expect(completeOdometer(48210, '500')).toBe(48500);
    expect(completeOdometer(48210, '8500')).toBe(48500);
    expect(completeOdometer(48210, '48500')).toBe(48500);
  });
  it('比上次小時往上補位（跨位）', () => {
    expect(completeOdometer(48210, '100')).toBe(49100);
    expect(completeOdometer(48210, '05')).toBe(48305);
    expect(completeOdometer(49950, '20')).toBe(50020);
    expect(completeOdometer(99980, '010')).toBe(100010);
  });
  it('整串打完時照打的數字（比上次小交給里程驗證擋）', () => {
    expect(completeOdometer(48210, '40000')).toBe(40000);
    expect(completeOdometer(48210, '')).toBeNull();
    expect(completeOdometer(0, '12')).toBe(12);
  });
});

describe('共用車調配', () => {
  const b = (p: Partial<BookingLike>): BookingLike => ({ id: 'b1', vehicleId: 'v', memberId: 'mom', kind: 'Use', start: '2026-11-21T09:00', end: '2026-11-21T12:00', cancelled: false, ...p });
  const name = (id: string) => ({ mom: '媽媽', dad: '爸爸' }[id] ?? id);
  const car = (id: string) => ({ v: '家用車', w: '機車' }[id] ?? id);
  it('重疊即時提示並建議下一個可用時段', () => {
    const r = checkBooking([b({})], { vehicleId: 'v', memberId: 'dad', kind: 'Use', start: '2026-11-21T10:00', end: '2026-11-21T11:00' }, name, car);
    expect(r?.error).toBe('和媽媽的預約重疊（11/21 09:00–12:00）');
    expect(r?.suggestion).toEqual({ start: '2026-11-21T12:00', end: '2026-11-21T13:00' });
    // 接續不算重疊；取消的不算
    expect(checkBooking([b({})], { vehicleId: 'v', memberId: 'dad', kind: 'Use', start: '2026-11-21T12:00', end: '2026-11-21T13:00' }, name, car)).toBeNull();
    expect(checkBooking([b({ cancelled: true })], { vehicleId: 'v', memberId: 'dad', kind: 'Use', start: '2026-11-21T10:00', end: '2026-11-21T11:00' }, name, car)).toBeNull();
  });
  it('不能和保養停用時段重疊；同一人同時段只能一台；結束要晚於開始', () => {
    expect(checkBooking([b({ kind: 'Block' })], { vehicleId: 'v', memberId: 'dad', kind: 'Use', start: '2026-11-21T10:00', end: '2026-11-21T11:00' }, name, car)?.error).toMatch('保養停用');
    expect(checkBooking([b({ memberId: 'dad' })], { vehicleId: 'w', memberId: 'dad', kind: 'Use', start: '2026-11-21T10:00', end: '2026-11-21T11:00' }, name, car)?.error).toMatch('已預約「家用車」');
    expect(checkBooking([], { vehicleId: 'v', memberId: 'dad', kind: 'Use', start: '2026-11-21T10:00', end: '2026-11-21T10:00' }, name, car)?.error).toMatch('晚於');
    expect(checkBooking([], { vehicleId: 'v', memberId: 'dad', kind: 'Use', start: '', end: '' }, name, car)?.error).toMatch('開始與結束');
  });
  it('下一個空檔會跳過連續的預約；時長快捷整天到 24:00', () => {
    const list = [b({}), b({ id: 'b2', start: '2026-11-21T12:00', end: '2026-11-21T15:00' })];
    expect(nextAvailable(list, 'v', '2026-11-21T09:30', 60)).toEqual({ start: '2026-11-21T15:00', end: '2026-11-21T16:00' });
    expect(presetEnd('2026-11-21T09:00', 'day')).toBe('2026-11-22T00:00');
    expect(presetEnd('2026-11-21T23:00', 180)).toBe('2026-11-22T02:00');
  });
  it('狀態依時間自動判斷；現在誰在用；超過結束未還車提醒下一位', () => {
    expect(bookingState(b({}), '2026-11-21T08:00')).toBe('booked');
    expect(bookingState(b({}), '2026-11-21T10:00')).toBe('inUse');
    expect(bookingState(b({}), '2026-11-21T12:00')).toBe('ended');
    expect(bookingState(b({ returnedAt: '2026-11-21T10:30' }), '2026-11-21T11:00')).toBe('ended');
    expect(inUseNow([b({})], 'v', '2026-11-21T10:00')?.memberId).toBe('mom');
    const list = [b({}), b({ id: 'b2', memberId: 'dad', start: '2026-11-21T12:30', end: '2026-11-21T14:00' })];
    expect(overdueForNext(list, '2026-11-21T12:10').map((x) => x.next.memberId)).toEqual(['dad']);
    expect(overdueForNext([b({ returnedAt: '2026-11-21T11:50' }), list[1]], '2026-11-21T12:10')).toEqual([]);
  });
});
