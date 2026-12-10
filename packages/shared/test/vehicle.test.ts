import { describe, expect, it } from 'vitest';
import { addMonths, efficiency, fixedReminders, nextInspectionDue, inspectionMonthEnd, autoInspectionStep, inspectionDueFromMonth, validateInspectionMonth, nextService, suggestInspectionMonths, validateInspectionEvery, validateOdometer, validateRecord, vehicleStats, type RecordLike, type VehicleLike } from '../src/vehicle';

let n = 0;
const rec = (p: Partial<RecordLike>): RecordLike => ({ id: `r${++n}`, vehicleId: 'v', type: 'Fuel', date: '2026-01-01', odometer: null, amount: 1000, liters: null, fullTank: true, note: '', isRegularService: false, ...p });
const car: VehicleLike = { id: 'v', name: '車', kind: 'Gasoline', odometer: 52000, odometerAt: '2026-11-01', serviceEveryKm: 5000, serviceEveryMonths: 6, lastServiceKm: 48000, lastServiceDate: '2026-08-01', insuranceExpiry: '2027-03-15', inspectionDue: null };

describe('車輛', () => {
  it('里程不可倒退，單次超過 5,000 km 需確認', () => {
    expect(validateOdometer(1000, 900).error).toMatch('不可小於');
    expect(validateOdometer(1000, 7000).confirm).toMatch('6,000');
    expect(validateOdometer(1000, 6000)).toEqual({});
  });

  it('加油、保養必填里程', () => {
    expect(validateRecord({ type: 'Fuel', odometer: null, amount: 1000, liters: 30 })).toBe('加油需填寫里程');
    expect(validateRecord({ type: 'Parking', odometer: null, amount: 60, liters: null })).toBeNull();
    expect(validateRecord({ type: 'Tax', odometer: null, amount: 0, liters: null })).toBe('金額需大於 0');
  });

  it('油耗只用加滿到加滿，中間未加滿的量併入；低於平均 90% 標紅', () => {
    const r = efficiency([
      rec({ date: '2026-01-01', odometer: 1000, liters: 40 }),
      rec({ date: '2026-01-10', odometer: 1200, liters: 10, fullTank: false }),
      rec({ date: '2026-01-20', odometer: 1500, liters: 30 }), // 500 / 40 = 12.5
      rec({ date: '2026-02-01', odometer: 1800, liters: 40 }), // 300 / 40 = 7.5
      rec({ date: '2026-02-10', odometer: 2400, liters: 40 }), // 600 / 40 = 15
    ]);
    expect(r.points.map((p) => p.value)).toEqual([12.5, 7.5, 15]);
    expect(r.average).toBe(11.7);
    expect(r.points.map((p) => p.low)).toEqual([false, true, false]);
  });

  it('只有一次加滿時沒有油耗', () => {
    expect(efficiency([rec({ odometer: 1000, liters: 40 })]).average).toBeNull();
  });

  it('下次保養取里程或時間先到者', () => {
    const s = nextService(car, '2026-11-13')!;
    expect(s).toMatchObject({ dueKm: 53000, dueDate: '2027-02-01', kmLeft: 1000, by: 'km', status: 'soon' });
    expect(nextService({ ...car, odometer: 49000 }, '2027-02-02')!.status).toBe('over');
    expect(nextService({ ...car, serviceEveryKm: null, serviceEveryMonths: null }, '2026-11-13')).toBeNull();
  });

  it('每月加月底取當月最後一天', () => {
    expect(addMonths('2026-08-31', 6)).toBe('2027-02-28');
  });

  it('固定提醒：電動車沒有燃料費；過了期限排到明年', () => {
    const g = fixedReminders(car, '2026-11-13').map((r) => `${r.key}@${r.date}`);
    expect(g).toEqual(['insurance@2027-03-15', 'licenseTax@2027-04-30', 'fuelFee@2027-07-31']);
    expect(fixedReminders({ ...car, kind: 'EV' }, '2026-04-10').map((r) => r.key)).toEqual(['licenseTax', 'insurance']);
  });

  it('每公里成本＝期間總花費 ÷ 里程；月均里程不含未滿月', () => {
    const recs = [
      rec({ date: '2026-01-15', odometer: 10000, amount: 1000 }),
      rec({ date: '2026-02-01', odometer: 10500, amount: 1000 }),
      rec({ date: '2026-03-01', odometer: 11100, amount: 1000 }),
      rec({ date: '2026-04-01', odometer: 11700, amount: 1000 }),
      rec({ date: '2026-04-10', odometer: null, amount: 3000, type: 'Tax' }),
      rec({ date: '2026-04-20', odometer: 12000, amount: 1000 }),
    ];
    const s = vehicleStats(recs, '2026-01-01', '2026-04-30');
    expect(s.total).toBe(8000);
    expect(s.km).toBe(2000);
    expect(s.costPerKm).toBe(4);
    // 只有 2、3 月是完整月份：500 + 600… 2 月 10500→11100、3 月 11100→11700
    expect(s.fullMonths).toBe(2);
    expect(s.monthlyKm).toBe(600);
    expect(s.groups).toEqual({ energy: 5000, maintenance: 0, fees: 3000, parking: 0 });
  });
});

describe('驗車週期', () => {
  it('依車種與出廠年建議週期', () => {
    expect(suggestInspectionMonths('Gasoline', 2023, '2026-12-10')).toBeNull();
    expect(suggestInspectionMonths('Gasoline', 2020, '2026-12-10')).toBe(12);
    expect(suggestInspectionMonths('EV', 2015, '2026-12-10')).toBe(6);
    expect(suggestInspectionMonths('Motorcycle', 2010, '2026-12-10')).toBe(12);
    expect(suggestInspectionMonths('Gasoline', null, '2026-12-10')).toBeNull();
  });
  it('固定週期：依原驗車月往後推到今天之後，存成月底', () => {
    expect(nextInspectionDue('2026-12-20', 12, '2026-12-10')).toBe('2027-12-31');
    expect(nextInspectionDue('2026-06-30', 6, '2026-12-20')).toBe('2027-06-30');
    expect(nextInspectionDue('2025-03-31', 6, '2026-12-10')).toBe('2027-03-31');
    expect(nextInspectionDue('2026-08-31', 6, '2026-12-10')).toBe('2027-02-28');
    expect(nextInspectionDue('2026-12-31', 0, '2026-12-10')).toBeNull();
  });
  it('智慧判讀：依驗車當時的車齡決定間隔', () => {
    // 未滿 10 年每年；半年後滿 10 年起每半年
    expect(nextInspectionDue('2026-04-30', null, '2026-04-10', { kind: 'Gasoline', year: 2019 })).toBe('2027-04-30');
    expect(nextInspectionDue('2026-10-31', null, '2026-10-10', { kind: 'Gasoline', year: 2017 })).toBe('2027-04-30');
    expect(nextInspectionDue('2027-04-30', null, '2027-04-10', { kind: 'Gasoline', year: 2017 })).toBe('2027-10-31');
    // 機車滿 10 年仍每年
    expect(nextInspectionDue('2026-04-30', null, '2026-04-10', { kind: 'Motorcycle', year: 2010 })).toBe('2027-04-30');
    // 未滿 5 年跳到滿 5 年的同月；不知道出廠年每年
    expect(nextInspectionDue('2026-04-30', null, '2026-04-10', { kind: 'Gasoline', year: 2024 })).toBe('2029-04-30');
    expect(nextInspectionDue('2026-04-30', undefined, '2026-04-10')).toBe('2027-04-30');
    expect(autoInspectionStep('EV', 2015, '2026-04-30')).toBe(6);
  });
  it('固定驗車月份算出最近一期', () => {
    expect(inspectionDueFromMonth(12, '2026-12-10', 12)).toBe('2026-12-31');
    expect(inspectionDueFromMonth(4, '2026-12-10', 12)).toBe('2027-04-30');
    expect(inspectionDueFromMonth(4, '2026-12-10', 6)).toBe('2027-04-30');
    expect(inspectionDueFromMonth(4, '2026-08-10', 6)).toBe('2026-10-31');
    expect(inspectionDueFromMonth(4, '2026-08-10', null, { kind: 'Gasoline', year: 2015 })).toBe('2026-10-31');
    expect(inspectionDueFromMonth(4, '2026-08-10', null, { kind: 'Gasoline', year: 2023 })).toBe('2028-04-30');
    expect(inspectionDueFromMonth(4, '2026-08-10', null, { kind: 'Motorcycle', year: 2010 })).toBe('2027-04-30');
    expect(inspectionDueFromMonth(null, '2026-08-10', 12)).toBeNull();
    expect(validateInspectionMonth(13)).toMatch('1–12');
    expect(validateInspectionMonth(4)).toBeNull();
  });
  it('驗車月份轉月底', () => {
    expect(inspectionMonthEnd('2027-02-01')).toBe('2027-02-28');
    expect(inspectionMonthEnd('2028-02-10')).toBe('2028-02-29');
  });
  it('週期需在 1–60 個月（0＝不重複）', () => {
    expect(validateInspectionEvery(null)).toBeNull();
    expect(validateInspectionEvery(0)).toBeNull();
    expect(validateInspectionEvery(12)).toBeNull();
    expect(validateInspectionEvery(61)).toMatch('1–60');
    expect(validateInspectionEvery(1.5)).toMatch('1–60');
  });
});
