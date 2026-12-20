import { applyOp, emptyMaterialized, HlcClock, monthBills, presetsFor, type Op } from '@home/shared';
import { billViews, paymentViews } from '../src/modules/ledger/bills';
import { entryViews } from '../src/modules/ledger/data';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';
import { activeVehicles, compulsoryLapses, lapseHint, policiesOf, recordsOf, sharedVehicles, vehicleById, type VehicleRow } from '../src/modules/vehicle/data';
import { candidates, rulesOf } from '../src/data/notifications';
import { buildSuggestions } from '@home/shared';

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
    run<T extends Mutation | string | null>(mu: T): Exclude<T, string | null> {
      if (typeof mu === 'string') throw new Error(mu);
      if (!mu) throw new Error('no mutation');
      (mu as Mutation).ops.forEach((d, i) => applyOp(m, { ...d, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu as Exclude<T, string | null>;
    },
  };
}
const today = '2026-12-11';
const newCar = (d: ReturnType<typeof device>, extra: Partial<Parameters<typeof mutations.saveVehicle>[1]> = {}) => {
  const { ids } = d.run(mutations.saveVehicle(null, { name: '家用車', model: '', year: 2026, plate: 'abc-1234', kind: 'Gasoline', odometer: 10, inspectionDue: null, shared: true, ...extra }, today));
  return () => vehicleById(d.s, ids!.id) as VehicleRow;
};
const fields = { kind: 'Voluntary' as const, insurer: '富邦', policyNo: 'A1', coverage: '乙式', startDate: '2026-01-15', endDate: '2027-01-14', premium: 10001, agentName: '', agentPhone: '', remindDays: [30], payPlan: 'Quarterly' as const };
const bills = (d: ReturnType<typeof device>) => billViews(d.s, null, null);

describe('#165 保費分期連動固定支出', () => {
  it('新增分期保單：產生連結保單的固定支出，不在生效日記總額', () => {
    const d = device();
    const v = newCar(d);
    const m = d.run(mutations.savePolicy(d.s, null, v(), fields, 'm'));
    const p = policiesOf(d.s, v().id)[0];
    expect(p).toMatchObject({ payPlan: 'Quarterly', recordId: null });
    const b = bills(d);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ id: p.billId, policyId: m.policyId, vehicleId: v().id, kind: 'Insurance', category: 'transport', frequency: 'Quarterly', months: [1, 4, 7, 10], dueDay: 15, amount: 2500, firstAmount: 2501, startDate: '2026-01-15', endDate: '2026-10-15', ownerUserId: null });
    expect(recordsOf(d.s, v().id)).toHaveLength(0);
    expect(entryViews(d.s, 'm', () => null)).toHaveLength(0);
    expect(monthBills(b, [], '2026-01', today, null)[0].amount).toBe(2501);
    expect(monthBills(b, [], '2027-01', today, null)).toHaveLength(0);
  });

  it('保單迄日填到滿一年當天（差 1 天）也只排 4 期', () => {
    const d = device();
    const v = newCar(d);
    d.run(mutations.savePolicy(d.s, null, v(), { ...fields, endDate: '2027-01-15' }, 'm'));
    const b = bills(d);
    expect(b[0].endDate).toBe('2026-10-15');
    expect(monthBills(b, [], '2027-01', today, null)).toHaveLength(0);
  });

  it('標記已繳：每期記帳並建車輛保險紀錄', () => {
    const d = device();
    const v = newCar(d);
    d.run(mutations.savePolicy(d.s, null, v(), fields, 'm'));
    const b = bills(d)[0];
    d.run(mutations.payBill(b, '2026-04', { amount: 2500, date: '2026-04-15', paymentMethod: 'Cash' }, 'm', undefined, { id: v().id, name: v().name }));
    expect(entryViews(d.s, 'm', () => null).map((e) => e.amount)).toEqual([2500]);
    expect(recordsOf(d.s, v().id)[0]).toMatchObject({ type: 'Insurance', amount: 2500 });
    expect(paymentViews(d.s, null, null)).toHaveLength(1);
  });

  it('修改：改成一次繳時停用固定支出、改記一筆保費；再改回分期還原同一筆', () => {
    const d = device();
    const v = newCar(d);
    d.run(mutations.savePolicy(d.s, null, v(), fields, 'm'));
    const p0 = policiesOf(d.s, v().id)[0];
    d.run(mutations.savePolicy(d.s, p0, v(), { ...fields, payPlan: 'Once' }, 'm'));
    expect(bills(d)).toHaveLength(0);
    expect(recordsOf(d.s, v().id)[0]).toMatchObject({ type: 'Insurance', amount: 10001 });
    const p1 = policiesOf(d.s, v().id)[0];
    d.run(mutations.savePolicy(d.s, p1, v(), { ...fields, payPlan: 'Monthly', premium: 1200 }, 'm'));
    expect(bills(d)).toEqual([expect.objectContaining({ id: p0.billId, frequency: 'Monthly', amount: 100, firstAmount: 100 })]);
    expect(recordsOf(d.s, v().id)).toHaveLength(0);
  });

  it('續保沿用繳費方式；完成續保填的金額當總額；復原續保連固定支出一起刪', () => {
    const d = device();
    const v = newCar(d);
    d.run(mutations.savePolicy(d.s, null, v(), fields, 'm'));
    const old = policiesOf(d.s, v().id)[0];
    const m = d.run(mutations.quickRenewPolicy(d.s, old, v(), 'm', 12000));
    const renewed = policiesOf(d.s, v().id).find((p) => p.id === m.policyId)!;
    expect(renewed).toMatchObject({ payPlan: 'Quarterly', startDate: '2027-01-15', endDate: '2028-01-14' });
    expect(bills(d).find((b) => b.id === renewed.billId)).toMatchObject({ amount: 3000, firstAmount: 3000, startDate: '2027-01-15' });
    expect(bills(d)).toHaveLength(2);
    d.run(mutations.undoRenewPolicy(m, old.id));
    expect(bills(d).map((b) => b.id)).toEqual([old.billId]);
  });

  it('刪除保單：固定支出一起停用；復原時一起還原', () => {
    const d = device();
    const v = newCar(d);
    d.run(mutations.savePolicy(d.s, null, v(), fields, 'm'));
    const p = policiesOf(d.s, v().id)[0];
    d.run(mutations.deletePolicy(d.s, p));
    expect(bills(d)).toHaveLength(0);
    d.run(mutations.restorePolicy(d.s, p, []));
    expect(bills(d).map((b) => b.id)).toEqual([p.billId]);
  });

  it('期間不能選的繳費方式被擋', () => {
    const d = device();
    const v = newCar(d);
    expect(mutations.savePolicy(d.s, null, v(), { ...fields, payPlan: 'Yearly' }, 'm')).toContain('年繳');
  });
});

describe('#165 電動機車與出廠月份', () => {
  it('電動機車：智慧判讀不排驗車；出廠月份存起來', () => {
    const d = device();
    const v = newCar(d, { kind: 'EMotorcycle', year: 2018, madeMonth: 6, inspectionMonth: 6 });
    expect(v()).toMatchObject({ kind: 'EMotorcycle', madeMonth: 6, inspectionDue: null });
    expect(presetsFor('EMotorcycle').some((p) => p.key === 'oil')).toBe(false);
    expect(mutations.saveVehicle(null, { name: 'x', model: '', year: 2026, plate: '', kind: 'Gasoline', odometer: 0, madeMonth: 13 }, today)).toBe('出廠月份需在 1–12 月');
  });
  it('一般車填出廠年月與驗車月份：滿 5 年才排第一次驗車', () => {
    const d = device();
    const v = newCar(d, { year: 2026, madeMonth: 3, inspectionMonth: 3 });
    expect(v().inspectionDue).toBe('2031-03-31');
  });
});


describe('#165-B 強制險過期警示、車輛停用', () => {
  const comp = { kind: 'Compulsory' as const, insurer: '', policyNo: 'C-9', coverage: '', startDate: '2025-12-01', endDate: '2026-11-30', premium: null, agentName: '', agentPhone: '', remindDays: [30], payPlan: 'Once' as const };
  const lapseKeys = (d: ReturnType<typeof device>, day: string) => candidates(d.s, rulesOf(d.s), day).filter((c) => c.category === 'Vehicle' && c.ref.vehicleId);
  it('過期當天、每 3 天提醒一次（key 帶提醒日），不重複出原本的保單到期提醒、不寫保單號碼', () => {
    const d = device();
    const v = newCar(d);
    d.run(mutations.savePolicy(d.s, null, v(), comp, 'm'));
    expect(lapseKeys(d, '2026-11-30').some((c) => c.key.startsWith('veh:lapse:'))).toBe(false);
    const day1 = lapseKeys(d, '2026-12-01');
    const lapse = day1.find((c) => c.key.startsWith('veh:lapse:'))!;
    expect(lapse).toMatchObject({ key: `veh:lapse:${v().id}:2026-11-30:1`, title: '家用車強制險已過期 1 天', actionLabel: '續保', date: '2026-12-01' });
    expect(lapse.url).toContain('renew=');
    expect(`${lapse.title}${lapse.body}`).not.toContain('C-9');
    expect(day1.some((c) => c.key.includes(':policy:'))).toBe(false);
    expect(lapseKeys(d, '2026-12-03').find((c) => c.key.startsWith('veh:lapse:'))!.key).toBe(lapse.key);
    expect(lapseKeys(d, '2026-12-04').find((c) => c.key.startsWith('veh:lapse:'))!.key).toMatch(/:4$/);
    expect(lapseKeys(d, '2027-01-05').find((c) => c.key.startsWith('veh:lapse:'))!.key).toMatch(/:35$/);
    expect(compulsoryLapses(d.s, '2026-12-13')).toEqual([{ vehicle: v(), lapse: expect.objectContaining({ daysOver: 13 }) }]);
    expect(lapseHint(d.s, v().id, '2026-12-13')).toBe('家用車強制險已過期 13 天，開車上路前請先續保');
  });
  it('建議卡不重複出現（首頁已有置頂警示卡）', () => {
    const d = device();
    const v = newCar(d);
    d.run(mutations.savePolicy(d.s, null, v(), comp, 'm'));
    const list = buildSuggestions({ notices: candidates(d.s, rulesOf(d.s), '2026-12-13'), today: '2026-12-13', shoppingItemIds: [] });
    expect(list.some((x) => x.key.startsWith('veh:lapse:'))).toBe(false);
  });
  it('續保後就不再警示', () => {
    const d = device();
    const v = newCar(d);
    d.run(mutations.savePolicy(d.s, null, v(), comp, 'm'));
    d.run(mutations.savePolicy(d.s, null, v(), { ...comp, startDate: '2026-12-13', endDate: '2027-12-12' }, 'm'));
    expect(compulsoryLapses(d.s, '2026-12-13')).toEqual([]);
  });
  it('停用（已出售）：不提醒、不出現在調配，可復原；恢復使用', () => {
    const d = device();
    const v = newCar(d);
    d.run(mutations.savePolicy(d.s, null, v(), comp, 'm'));
    const m = d.run(mutations.retireVehicle(v(), 'sold', '2026-12-13'));
    expect(m.label).toBe('家用車已出售');
    expect(v()).toMatchObject({ retired: 'sold', retiredAt: '2026-12-13' });
    expect(activeVehicles(d.s)).toHaveLength(0);
    expect(sharedVehicles(d.s)).toHaveLength(0);
    expect(compulsoryLapses(d.s, '2026-12-13')).toEqual([]);
    expect(candidates(d.s, rulesOf(d.s), '2026-12-13').some((c) => c.ref.vehicleId === v().id)).toBe(false);
    d.run(m.undo);
    expect(v().retired).toBeNull();
    expect(sharedVehicles(d.s)).toHaveLength(1);
    d.run(mutations.retireVehicle(v(), 'unused', '2026-12-13'));
    const r = d.run(mutations.reactivateVehicle(v()));
    expect(v()).toMatchObject({ retired: null, retiredAt: null });
    d.run(r.undo);
    expect(v().retired).toBe('unused');
  });
});
