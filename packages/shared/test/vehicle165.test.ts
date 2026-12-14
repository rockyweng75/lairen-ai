import { describe, expect, it } from 'vitest';
import {
  autoInspectionStep, energyType, energyUnit, fixedReminders, fuelFeeFor, inspectionDueFromMonth, installmentsFor, isElectric, isMotorcycle, licenseTaxFor, licenseTaxPlan,
  monthBills, newVehicleSuggestion, nextInspectionDue, nextOccurrence, openDues, payPlansFor, policyEndFor, presetsFor, renewalDraft, suggestInspectionMonths, validateMadeMonth, validatePolicy,
  compulsoryLapse, isActiveVehicle, lapseReminderDay, RETIRED_LABEL,
  type BillLike, type PolicyLike, type VehicleLike,
} from '../src';

const car = (o: Partial<VehicleLike> = {}): VehicleLike => ({ id: 'v', name: '車', kind: 'Gasoline', odometer: 0, odometerAt: '2026-01-01', serviceEveryKm: null, serviceEveryMonths: null, lastServiceKm: null, lastServiceDate: null, insuranceExpiry: null, inspectionDue: null, ...o });

describe('#165 電動機車', () => {
  it('分類：電動、機車', () => {
    expect(isElectric('EMotorcycle')).toBe(true);
    expect(isMotorcycle('EMotorcycle')).toBe(true);
    expect(isElectric('Motorcycle')).toBe(false);
    expect(energyType('EMotorcycle')).toBe('Charge');
    expect(energyUnit('EMotorcycle').amount).toBe('度');
  });
  it('智慧判讀不排驗車，選了固定週期才排', () => {
    expect(suggestInspectionMonths('EMotorcycle', 2015, '2026-12-11')).toBeNull();
    expect(suggestInspectionMonths('Motorcycle', 2015, '2026-12-11')).toBe(12);
    expect(inspectionDueFromMonth(5, '2026-12-11', null, { kind: 'EMotorcycle', year: 2015 })).toBeNull();
    expect(inspectionDueFromMonth(5, '2026-12-11', 12, { kind: 'EMotorcycle', year: 2015 })).toBe('2027-05-31');
    expect(nextInspectionDue('2026-05-31', null, '2026-05-20', { kind: 'EMotorcycle', year: 2015 })).toBeNull();
    expect(autoInspectionStep('EMotorcycle', 2015, '2026-05-31')).toBe(12);
  });
  it('不繳燃料費、免牌照稅；固定提醒沒有養管費與驗車', () => {
    expect(fuelFeeFor({ kind: 'EMotorcycle', cc: null })).toBe(0);
    expect(licenseTaxFor({ kind: 'EMotorcycle', cc: null })).toBe(0);
    expect(licenseTaxPlan({ kind: 'EMotorcycle', cc: null, use: 'business' }).frequency).toBe('Yearly');
    const keys = fixedReminders(car({ kind: 'EMotorcycle', use: 'business' }), '2026-12-11').map((r) => r.key);
    expect(keys).not.toContain('fuelFee');
    expect(fixedReminders(car({ kind: 'EMotorcycle', use: 'business' }), '2026-12-11').find((r) => r.key === 'licenseTax')?.window).toBe('4/1–4/30');
    expect(fixedReminders(car({ kind: 'Motorcycle' }), '2026-12-11').map((r) => r.key)).toContain('fuelFee');
  });
  it('保養清單用電動機車版本（沒有機油）', () => {
    const keys = presetsFor('EMotorcycle').map((p) => p.key);
    expect(keys).toContain('gearOil');
    expect(keys).not.toContain('oil');
    expect(presetsFor('Motorcycle').map((p) => p.key)).toContain('oil');
  });
});

describe('#165 新車建議', () => {
  it('填了出廠年月：驗車月份建議為出廠月，滿 5 年才排', () => {
    expect(newVehicleSuggestion({ kind: 'Gasoline', year: 2026, month: 3, inspectionMonth: null }, '2026-12-11')).toEqual({ inspectionMonth: 3, firstInspection: '2031-03-31' });
    expect(newVehicleSuggestion({ kind: 'Motorcycle', year: 2019, month: 8, inspectionMonth: null }, '2026-12-11').firstInspection).toBe('2027-08-31');
  });
  it('已經填了驗車月份不覆蓋；沒填月份、電動機車不建議', () => {
    expect(newVehicleSuggestion({ kind: 'Gasoline', year: 2026, month: 3, inspectionMonth: 5 }, '2026-12-11').inspectionMonth).toBe(5);
    expect(newVehicleSuggestion({ kind: 'Gasoline', year: 2026, month: null, inspectionMonth: null }, '2026-12-11')).toEqual({ inspectionMonth: null, firstInspection: null });
    expect(newVehicleSuggestion({ kind: 'EMotorcycle', year: 2026, month: 3, inspectionMonth: null }, '2026-12-11')).toEqual({ inspectionMonth: null, firstInspection: null });
    expect(validateMadeMonth(13)).toBeTruthy();
    expect(validateMadeMonth(null)).toBeNull();
  });
});

describe('#165 保費分期', () => {
  const pol = (o: Partial<PolicyLike> = {}): PolicyLike => ({ id: 'p', vehicleId: 'v', kind: 'Voluntary', insurer: '', policyNo: '', coverage: '', startDate: '2026-01-15', endDate: policyEndFor('2026-01-15', 1), premium: 10000, agentName: '', agentPhone: '', remindDays: [30], ...o });
  it('可選的繳費方式：年繳只有多年期，至少 2 期', () => {
    expect(payPlansFor('2026-01-15', policyEndFor('2026-01-15', 1))).toEqual(['Once', 'HalfYear', 'Quarterly', 'Monthly']);
    expect(payPlansFor('2026-01-15', policyEndFor('2026-01-15', 2))).toEqual(['Once', 'Yearly', 'HalfYear', 'Quarterly', 'Monthly']);
    expect(payPlansFor('2026-01-15', '2026-03-20')).toEqual(['Once']);
  });
  it('每期金額與餘數放第一期、每期日期', () => {
    const i = installmentsFor(pol({ payPlan: 'Quarterly', premium: 10001 }))!;
    expect(i).toMatchObject({ count: 4, per: 2500, first: 2501, stepMonths: 3 });
    expect(i.dates).toEqual(['2026-01-15', '2026-04-15', '2026-07-15', '2026-10-15']);
    expect(installmentsFor(pol({ payPlan: 'Monthly', premium: 1000 }))).toMatchObject({ count: 12, per: 83, first: 87 });
    expect(installmentsFor(pol({ payPlan: 'Once' }))).toBeNull();
    expect(installmentsFor(pol({ payPlan: 'Yearly' }))).toBeNull();
    expect(installmentsFor(pol({ payPlan: 'Monthly', premium: null }))).toBeNull();
  });
  it('驗證：期間不合或沒有保費', () => {
    expect(validatePolicy({ ...pol(), payPlan: 'Yearly' })).toContain('年繳');
    expect(validatePolicy({ ...pol(), payPlan: 'Monthly', premium: null })).toBe('分期繳請輸入保費總額');
    expect(validatePolicy({ ...pol(), payPlan: 'Monthly' })).toBeNull();
  });
  it('續保沿用繳費方式', () => {
    expect(renewalDraft(pol({ payPlan: 'HalfYear' })).payPlan).toBe('HalfYear');
  });
});

describe('#165 固定支出：結束日與第一期金額', () => {
  const bill: BillLike = { id: 'b', name: '保費', kind: 'Insurance', category: 'transport', frequency: 'Quarterly', months: [1, 4, 7, 10], dueDay: 15, amount: 2500, estimate: false, remindDays: [7, 1], startDate: '2026-01-15', endDate: '2027-01-14', firstAmount: 2501, active: true };
  it('第一期用第一期金額，結束日之後不再出現', () => {
    const jan = monthBills([bill], [], '2026-01', '2026-01-01', null);
    expect(jan[0].amount).toBe(2501);
    expect(monthBills([bill], [], '2026-04', '2026-01-01', null)[0].amount).toBe(2500);
    expect(monthBills([bill], [], '2027-01', '2026-01-01', null)).toEqual([]);
    expect(nextOccurrence(bill, '2026-11-01', null)).toBeNull();
    const dues = openDues(bill, [{ billId: 'b', period: '2026-01', paidAt: '2026-01-15', amount: 2501, entryId: null }], '2026-12-31', null);
    expect(dues.map((d) => d.period)).toEqual(['2026-04', '2026-07', '2026-10']);
  });
});

describe('#165-B 強制險過期、車輛停用', () => {
  const pol = (o: Partial<PolicyLike>): PolicyLike => ({ id: 'p', vehicleId: 'v', kind: 'Compulsory', insurer: '', policyNo: '', coverage: '', startDate: '2025-12-01', endDate: '2026-11-30', premium: null, remindDays: [30, 7], agentName: '', agentPhone: '', ...o });
  it('最新一期強制險已過到期日才算過期', () => {
    expect(compulsoryLapse([], '2026-12-13')).toBeNull();
    expect(compulsoryLapse([pol({ kind: 'Voluntary' })], '2026-12-13')).toBeNull();
    expect(compulsoryLapse([pol({})], '2026-11-30')).toBeNull();
    expect(compulsoryLapse([pol({})], '2026-12-01')).toEqual({ policyId: 'p', endDate: '2026-11-30', daysOver: 1 });
    // 已續保（新的一期還沒到期，或還沒開始）不算過期
    expect(compulsoryLapse([pol({}), pol({ id: 'p2', startDate: '2026-12-20', endDate: '2027-12-19' })], '2026-12-13')).toBeNull();
    expect(compulsoryLapse([pol({}), pol({ id: 'old', startDate: '2024-12-01', endDate: '2025-11-30' })], '2026-12-13')?.policyId).toBe('p');
  });
  it('提醒：當天、每 3 天、30 天後每週', () => {
    expect([0, 1, 2, 3, 4, 6, 7, 28, 30, 31, 34, 35, 41, 42].map(lapseReminderDay)).toEqual([0, 1, 1, 1, 4, 4, 7, 28, 28, 28, 28, 35, 35, 42]);
  });
  it('停用狀態', () => {
    expect(isActiveVehicle(car())).toBe(true);
    expect(isActiveVehicle(car({ retired: 'sold' }))).toBe(false);
    expect(RETIRED_LABEL.unused).toBe('不再使用');
  });
});
