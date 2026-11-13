import { applyOp, efficiency, emptyMaterialized, HlcClock, nextService, type Op } from '@home/shared';
import { entryViews } from '../src/data/ledger';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';
import { recordsOf, vehicleById, type VehicleRow } from '../src/data/vehicle';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = 1_763_000_000_000;
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((d, i) => applyOp(m, { ...d, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu as Exclude<T, string>;
    },
  };
}
const setup = () => {
  const d = device();
  const { ids } = d.run(mutations.saveVehicle(null, { name: '家裡的車', model: '', year: null, plate: 'abc-1234', kind: 'Gasoline', odometer: 50000, serviceEveryKm: 5000, serviceEveryMonths: 6, lastServiceKm: null, lastServiceDate: null, insuranceExpiry: null, inspectionDue: null }, '2026-11-01'));
  const v = () => vehicleById(d.s, ids!.id) as VehicleRow;
  return { d, v };
};
const fuel = { type: 'Fuel' as const, date: '2026-11-02', odometer: 50300, amount: 1200, liters: 40, fullTank: true, note: '', isRegularService: false };

describe('車輛', () => {
  it('里程不可倒退；超過 5,000 km 需確認後才寫入', () => {
    const { d, v } = setup();
    expect(v().plate).toBe('ABC-1234');
    expect(mutations.updateOdometer(v(), 49000, '2026-11-03')).toMatch('不可小於');
    expect(mutations.updateOdometer(v(), 56000, '2026-11-03')).toMatch(/^confirm:/);
    d.run(mutations.updateOdometer(v(), 56000, '2026-11-03', true));
    expect(v().odometer).toBe(56000);
  });

  it('每筆紀錄同步記入家計簿交通，並更新里程；刪除時一併刪除、復原一起回來', () => {
    const { d, v } = setup();
    const r = d.run(mutations.addRecord(v(), fuel, 'm'));
    expect(v().odometer).toBe(50300);
    const e = entryViews(d.s, 'm', () => null);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ type: 'Expense', category: 'transport', amount: 1200, source: 'Vehicle', sourceRefId: r.ids!.id });

    const row = recordsOf(d.s, v().id)[0];
    d.run(mutations.updateRecord(v(), row, { ...fuel, amount: 1300 }));
    expect(entryViews(d.s, 'm', () => null)[0].amount).toBe(1300);

    d.run(mutations.deleteRecord(row));
    expect(recordsOf(d.s, v().id)).toHaveLength(0);
    expect(entryViews(d.s, 'm', () => null)).toHaveLength(0);
    d.run(mutations.restoreRecord(row));
    expect(entryViews(d.s, 'm', () => null)).toHaveLength(1);
  });

  it('加油必填里程；補登較低里程不會讓車輛里程倒退', () => {
    const { d, v } = setup();
    expect(mutations.addRecord(v(), { ...fuel, odometer: null }, 'm')).toBe('加油需填寫里程');
    d.run(mutations.addRecord(v(), { ...fuel, odometer: 49000, date: '2026-10-01' }, 'm'));
    expect(v().odometer).toBe(50000);
  });

  it('定期保養重設下次保養；非定期不重設', () => {
    const { d, v } = setup();
    d.run(mutations.addRecord(v(), { ...fuel, type: 'Repair', odometer: 54000, liters: null }, 'm'));
    expect(nextService(v(), '2026-11-13')!.dueKm).toBe(55000);
    d.run(mutations.addRecord(v(), { ...fuel, type: 'Service', odometer: 54500, liters: null, isRegularService: true, date: '2026-11-10' }, 'm'));
    expect(v()).toMatchObject({ lastServiceKm: 54500, lastServiceDate: '2026-11-10' });
    expect(nextService(v(), '2026-11-13')!.dueKm).toBe(59500);
  });

  it('油耗以紀錄的加滿到加滿計算', () => {
    const { d, v } = setup();
    d.run(mutations.addRecord(v(), { ...fuel, odometer: 50000, date: '2026-11-01' }, 'm'));
    d.run(mutations.addRecord(v(), { ...fuel, odometer: 50200, liters: 10, fullTank: false, date: '2026-11-05' }, 'm'));
    d.run(mutations.addRecord(v(), { ...fuel, odometer: 50500, liters: 30, date: '2026-11-10' }, 'm'));
    expect(efficiency(recordsOf(d.s, v().id)).average).toBe(12.5);
  });
});
