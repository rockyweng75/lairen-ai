import { applyOp, emptyMaterialized, HlcClock, upcomingFor, type Op } from '@home/shared';
import { entryViews } from '../src/modules/ledger/data';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';
import { allBookings, currentPoliciesOf, policiesOf, recordsOf, serviceItemsOf, vehicleById, vehiclesToMigrate, type VehicleRow } from '../src/modules/vehicle/data';
import { todoViews } from '../src/modules/plans/data';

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
const today = '2026-11-17';
const newCar = (d: ReturnType<typeof device>, extra: Partial<Parameters<typeof mutations.saveVehicle>[1]> = {}) => {
  const { ids } = d.run(mutations.saveVehicle(null, { name: '家用車', model: '', year: 2022, plate: 'abc-1234', kind: 'Gasoline', odometer: 48210, inspectionDue: null, shared: true, ...extra }, today, [{ name: '機油', everyKm: 5000, everyMonths: 6 }, { name: '輪胎', everyKm: 40000, everyMonths: 48 }, { name: '雨刷', everyKm: null, everyMonths: 12 }]));
  return () => vehicleById(d.s, ids!.id) as VehicleRow;
};
const policyFields = { kind: 'Compulsory' as const, insurer: '富邦', policyNo: 'A123', coverage: '', startDate: '2026-01-01', endDate: '2026-12-31', premium: 900, agentName: '王小明', agentPhone: '0912', remindDays: [30, 7] };

describe('舊資料移轉', () => {
  it('舊的強制險到期與保養週期轉成新結構，舊欄位保留；重複執行不會多建', () => {
    const d = device();
    // 舊版建立的車（#38 以前的欄位）
    d.run({ label: 'legacy', ops: [{ entity: 'vehicle', entityId: 'v1', kind: 'create', fields: { name: '老車', model: '', year: 2015, plate: 'OLD-0001', kind: 'Gasoline', odometer: 120000, odometerAt: '2026-10-01', serviceEveryKm: 5000, serviceEveryMonths: 6, lastServiceKm: 118000, lastServiceDate: '2026-08-01', insuranceExpiry: '2027-03-15', inspectionDue: '2027-01-10' } }] });
    expect(vehiclesToMigrate(d.s)).toHaveLength(1);
    d.run(mutations.migrateVehicles(d.s));
    const v = vehicleById(d.s, 'v1')!;
    expect(v).toMatchObject({ schema: 2, insuranceExpiry: '2027-03-15', serviceEveryKm: 5000, lastServiceKm: 118000 });
    expect(policiesOf(d.s, 'v1')).toEqual([expect.objectContaining({ kind: 'Compulsory', startDate: '2026-03-16', endDate: '2027-03-15', premium: null })]);
    expect(serviceItemsOf(d.s, 'v1')).toEqual([expect.objectContaining({ name: '定期保養', everyKm: 5000, everyMonths: 6, lastKm: 118000, lastDate: '2026-08-01' })]);
    expect(mutations.migrateVehicles(d.s)).toBeNull();
    // 移轉後「接下來」照常出現保單、保養、驗車
    const kinds = upcomingFor(v, policiesOf(d.s, 'v1'), serviceItemsOf(d.s, 'v1'), today).map((u) => u.kind);
    expect(kinds).toEqual(expect.arrayContaining(['policy', 'service', 'inspection']));
  });
});

describe('保險保單', () => {
  it('新增保單：保費記入家計簿交通（並成為保險紀錄）；續保順延一年，舊的不再算有效', () => {
    const d = device();
    const v = newCar(d);
    const p = d.run(mutations.savePolicy(d.s, null, v(), policyFields, 'm'));
    expect(entryViews(d.s, 'm', () => null)).toEqual([expect.objectContaining({ category: 'transport', amount: 900, source: 'Vehicle' })]);
    expect(recordsOf(d.s, v().id)[0]).toMatchObject({ type: 'Insurance', amount: 900, policyId: p.policyId });
    const cur = currentPoliciesOf(d.s, v().id)[0];
    const r = d.run(mutations.renewPolicy(d.s, cur, v(), { ...policyFields, startDate: '2027-01-01', endDate: '2027-12-31', premium: 950 }, 'm'));
    expect(currentPoliciesOf(d.s, v().id).map((x) => x.id)).toEqual([r.policyId]);
    expect(policiesOf(d.s, v().id)).toHaveLength(2);
    expect(entryViews(d.s, 'm', () => null).map((e) => e.amount).sort()).toEqual([900, 950]);
    // 刪除續保的保單：保費一起刪、舊保單恢復有效
    const renewed = currentPoliciesOf(d.s, v().id)[0];
    d.run(mutations.deletePolicy(d.s, renewed));
    expect(currentPoliciesOf(d.s, v().id).map((x) => x.id)).toEqual([p.policyId]);
    expect(entryViews(d.s, 'm', () => null)).toHaveLength(1);
  });
  it('保費改為空白時刪除保費紀錄；理賠紀錄', () => {
    const d = device();
    const v = newCar(d);
    const p = d.run(mutations.savePolicy(d.s, null, v(), policyFields, 'm'));
    d.run(mutations.savePolicy(d.s, policiesOf(d.s, v().id)[0], v(), { ...policyFields, premium: null }, 'm'));
    expect(entryViews(d.s, 'm', () => null)).toHaveLength(0);
    expect(mutations.saveClaim(null, p.policyId, { date: today, reason: '', amount: null, status: 'Open' })).toBe('請輸入事由');
    d.run(mutations.saveClaim(null, p.policyId, { date: today, reason: '後保險桿擦撞', amount: 12000, status: 'Open' }));
  });
});

describe('保養項目與補登保養', () => {
  it('新車依建議清單建立項目；補登保養勾兩個項目各自重新起算，沒填金額不記帳、之後可補', () => {
    const d = device();
    const v = newCar(d);
    const items = serviceItemsOf(d.s, v().id);
    expect(items.map((i) => i.name)).toEqual(['機油', '輪胎', '雨刷']);
    const oil = items[0];
    const wiper = items[2];
    const m = d.run(mutations.logService(d.s, v(), { date: '2026-11-16', itemIds: [oil.id, wiper.id], odometer: null, amount: null, note: '' }, 'm', today));
    const after = serviceItemsOf(d.s, v().id);
    expect(after[0]).toMatchObject({ lastKm: 48210, lastDate: '2026-11-16' });
    expect(after[2]).toMatchObject({ lastDate: '2026-11-16' });
    expect(after[1]).toMatchObject({ lastDate: today }); // 輪胎沒勾不變
    expect(entryViews(d.s, 'm', () => null)).toHaveLength(0);
    const rec = recordsOf(d.s, v().id)[0];
    expect(rec).toMatchObject({ type: 'Service', amount: 0, ledgerEntryId: null, note: '機油、雨刷', serviceItemIds: [oil.id, wiper.id] });
    expect(m.recordId).toBe(rec.id);
    // 之後補上金額才記帳
    d.run(mutations.updateRecord(v(), rec, { date: rec.date, odometer: rec.odometer, amount: 1800, liters: null, fullTank: false, note: rec.note, isRegularService: false }));
    expect(entryViews(d.s, 'm', () => null)).toEqual([expect.objectContaining({ amount: 1800, category: 'transport' })]);
  });
  it('有填里程與金額：用填的里程起算並記帳；驗證', () => {
    const d = device();
    const v = newCar(d);
    const oil = serviceItemsOf(d.s, v().id)[0];
    d.run(mutations.logService(d.s, v(), { date: today, itemIds: [oil.id], odometer: 48600, amount: 1500, note: '' }, 'm', today));
    expect(serviceItemsOf(d.s, v().id)[0]).toMatchObject({ lastKm: 48600 });
    expect(v().odometer).toBe(48600);
    expect(entryViews(d.s, 'm', () => null)[0]).toMatchObject({ amount: 1500 });
    expect(mutations.logService(d.s, v(), { date: today, itemIds: [], odometer: null, amount: null, note: '' }, 'm', today)).toBe('請勾選做了哪些項目');
    expect(mutations.logService(d.s, v(), { date: '2026-11-18', itemIds: [oil.id], odometer: null, amount: null, note: '' }, 'm', today)).toBe('日期不能晚於今天');
  });
});

describe('共用車調配', () => {
  const names = { member: (id: string) => (id === 'mom' ? '媽媽' : '爸爸'), vehicle: () => '家用車' };
  it('兩位成員預約重疊被擋並建議下一個時段；備註加密另存；取消可復原', () => {
    const d = device();
    const v = newCar(d);
    const seal = (note: string) => `sealed:${note}`;
    const a = d.run(mutations.saveBooking(d.s, null, { vehicleId: v().id, kind: 'Use', start: '2026-11-21T09:00', end: '2026-11-21T12:00', note: '回娘家' }, 'mom', names, seal));
    const booking = allBookings(d.s)[0];
    expect(booking).toMatchObject({ memberId: 'mom', start: '2026-11-21T09:00', end: '2026-11-21T12:00' });
    expect(JSON.stringify(booking)).not.toContain('回娘家');
    expect(d.s.entities.bookingNote[a.ids!.id]).toMatchObject({ ownerUserId: 'mom', sealed: 'sealed:回娘家' });
    expect(mutations.saveBooking(d.s, null, { vehicleId: v().id, kind: 'Use', start: '2026-11-21T10:00', end: '2026-11-21T11:00' }, 'dad', names)).toBe('和媽媽的預約重疊（11/21 09:00–12:00）；下一個可用：11/21 12:00–13:00');
    d.run(mutations.cancelBooking(a.ids!.id));
    d.run(mutations.saveBooking(d.s, null, { vehicleId: v().id, kind: 'Use', start: '2026-11-21T10:00', end: '2026-11-21T11:00' }, 'dad', names));
    expect(typeof mutations.cancelBooking(a.ids!.id, false)).toBe('object');
  });
  it('只有共用車可以預約；保養停用時段不能預約；還車里程沿用里程驗證', () => {
    const d = device();
    const own = newCar(d, { shared: false });
    expect(mutations.saveBooking(d.s, null, { vehicleId: own().id, kind: 'Use', start: '2026-11-21T09:00', end: '2026-11-21T10:00' }, 'dad', names)).toBe('只有共用車可以預約');
    const v = newCar(d);
    d.run(mutations.saveBooking(d.s, null, { vehicleId: v().id, kind: 'Block', start: '2026-11-22T00:00', end: '2026-11-23T00:00' }, 'dad', names));
    expect(mutations.saveBooking(d.s, null, { vehicleId: v().id, kind: 'Use', start: '2026-11-22T09:00', end: '2026-11-22T10:00' }, 'mom', names)).toMatch('保養停用');
    d.run(mutations.saveBooking(d.s, null, { vehicleId: v().id, kind: 'Use', start: '2026-11-21T09:00', end: '2026-11-21T10:00' }, 'mom', names));
    const b = allBookings(d.s).find((x) => x.kind === 'Use')!;
    expect(mutations.returnVehicle(d.s, b, 40000, '2026-11-21T10:05')).toMatch('不可小於');
    d.run(mutations.returnVehicle(d.s, b, 48300, '2026-11-21T10:05'));
    expect(v().odometer).toBe(48300);
    expect(allBookings(d.s).find((x) => x.id === b.id)!.returnedAt).toBe('2026-11-21T10:00');
  });
});

describe('車輛轉成待辦', () => {
  it('驗車轉成待辦，完成時記支出', () => {
    const d = device();
    const v = newCar(d);
    d.run(mutations.vehicleTodo(d.s, v(), { key: 'inspection', label: '驗車', date: '2026-12-01' }, today));
    const todo = todoViews(d.s, null, today)[0];
    expect(todo.event).toMatchObject({ title: '家用車驗車', startDate: '2026-12-01', source: { module: 'vehicle', kind: 'vehicle' } });
    expect(mutations.vehicleTodo(d.s, v(), { key: 'inspection', label: '驗車', date: '2026-12-01' }, today)).toMatch('已在待辦裡');
    d.run(mutations.completeVehicleTodo(d.s, todo.event, todo.due!, { amount: 450, type: 'Tax', date: today }, 'm'));
    expect(todoViews(d.s, null, today)[0].group).toBe('done');
    expect(entryViews(d.s, 'm', () => null)[0]).toMatchObject({ amount: 450, category: 'transport' });
  });
});

describe('驗車週期', () => {
  it('只記月份；固定週期往後推、可復原；不重複就清掉', () => {
    const d = device();
    expect(mutations.saveVehicle(null, { name: 'x', model: '', year: null, plate: '', kind: 'Gasoline', odometer: 0, inspectionDue: null, inspectionEveryMonths: 12 }, today)).toMatch('先選驗車月份');
    expect(mutations.saveVehicle(null, { name: 'x', model: '', year: null, plate: '', kind: 'Gasoline', odometer: 0, inspectionDue: '2026-12-20', inspectionEveryMonths: 61 }, today)).toMatch('1–60');
    const v = newCar(d, { inspectionDue: '2026-12-20', inspectionEveryMonths: 12 });
    expect(v().inspectionDue).toBe('2026-12-31');
    const before = v();
    d.run(mutations.completeInspection(before, today));
    expect(v().inspectionDue).toBe('2027-12-31');
    d.run(mutations.undoInspection(before.id, '2026-12-31'));
    expect(v().inspectionDue).toBe('2026-12-31');
    const once = newCar(d, { name: '機車', inspectionDue: '2026-12-20', inspectionEveryMonths: 0 });
    d.run(mutations.completeInspection(once(), today));
    expect(once().inspectionDue).toBeNull();
    expect(mutations.completeInspection(once(), today)).toMatch('沒有設定驗車日');
  });
  it('固定驗車月份：算出最近一期，月份週期沒改就不動', () => {
    const d = device();
    const v = newCar(d, { year: 2019, inspectionMonth: 4, inspectionEveryMonths: null });
    expect(v()).toMatchObject({ inspectionMonth: 4, inspectionDue: '2027-04-30' });
    d.run(mutations.completeInspection(v(), '2027-04-10'));
    expect(v().inspectionDue).toBe('2028-04-30');
    d.run(mutations.saveVehicle(v(), { name: '家用車', model: '', year: 2019, plate: '', kind: 'Gasoline', odometer: 48210, inspectionMonth: 4, inspectionEveryMonths: null }, today));
    expect(v().inspectionDue).toBe('2028-04-30');
    d.run(mutations.saveVehicle(v(), { name: '家用車', model: '', year: 2019, plate: '', kind: 'Gasoline', odometer: 48210, inspectionMonth: 12, inspectionEveryMonths: null }, today));
    expect(v().inspectionDue).toBe('2026-12-31');
    expect(mutations.saveVehicle(v(), { name: '家用車', model: '', year: 2019, plate: '', kind: 'Gasoline', odometer: 48210, inspectionMonth: 13 }, today)).toMatch('1–12');
  });
  it('智慧判讀：依車齡排下一次', () => {
    const d = device();
    const old = newCar(d, { year: 2016, inspectionDue: '2026-11-01' });
    d.run(mutations.completeInspection(old(), today));
    expect(old().inspectionDue).toBe('2027-05-31');
    const mid = newCar(d, { year: 2019, inspectionDue: '2026-11-01' });
    d.run(mutations.completeInspection(mid(), today));
    expect(mid().inspectionDue).toBe('2027-11-30');
  });
  it('完成驗車待辦也會排下一次', () => {
    const d = device();
    const v = newCar(d, { inspectionDue: '2026-12-01', inspectionEveryMonths: 6 });
    d.run(mutations.vehicleTodo(d.s, v(), { key: 'inspection', label: '驗車', date: '2026-12-31' }, today));
    const todo = todoViews(d.s, null, today)[0];
    d.run(mutations.completeVehicleTodo(d.s, todo.event, todo.due!, { amount: null, type: 'Tax', date: '2026-12-02' }, 'm'));
    expect(v().inspectionDue).toBe('2027-06-30');
  });
});

describe('強制險一鍵續保', () => {
  it('順延一年、保費沿用並可復原；完成續保待辦也會續保', () => {
    const d = device();
    const v = newCar(d);
    const { policyId } = d.run(mutations.savePolicy(d.s, null, v(), policyFields, 'm')) as unknown as { policyId: string };
    const p = () => policiesOf(d.s, v().id).find((x) => x.id === policyId)!;
    const m = mutations.quickRenewPolicy(d.s, p(), v(), 'm');
    if (typeof m === 'string') throw new Error(m);
    expect(m.endDate).toBe('2027-12-31');
    d.run(m);
    const cur = policiesOf(d.s, v().id).find((x) => x.id === m.policyId)!;
    expect(cur).toMatchObject({ startDate: '2027-01-01', endDate: '2027-12-31', premium: 900, policyNo: '', insurer: '富邦' });
    expect(mutations.quickRenewPolicy(d.s, p(), v(), 'm')).toMatch('已續保');
    d.run(mutations.undoRenewPolicy(m, policyId));
    expect(p().renewedBy).toBeNull();
    // 轉成待辦再完成：金額當新保費
    d.run(mutations.vehicleTodo(d.s, v(), { key: `policy:${policyId}`, label: '強制險到期', date: '2026-12-31' }, today));
    const todo = todoViews(d.s, null, today)[0];
    d.run(mutations.completeVehicleTodo(d.s, todo.event, todo.due!, { amount: 1100, type: 'Insurance', date: today }, 'm'));
    expect(p().renewedBy).toBeTruthy();
    expect(policiesOf(d.s, v().id).find((x) => x.id === p().renewedBy)!.premium).toBe(1100);
  });
});

describe('助手快速里程', () => {
  const { parseOdometerCommand } = jest.requireActual('../src/modules/vehicle/data') as typeof import('../src/modules/vehicle/data');
  const list = [{ id: 'a', name: '家用車', odometer: 48210 }, { id: 'b', name: '機車', odometer: 12000 }];
  it('車名＋里程，可只打後幾碼', () => {
    expect(parseOdometerCommand('家用車 48500', list)).toEqual({ vehicleId: 'a', name: '家用車', km: 48500 });
    expect(parseOdometerCommand('家用車里程 500', list)?.km).toBe(48500);
    expect(parseOdometerCommand('機車 12,345 km', list)).toMatchObject({ vehicleId: 'b', km: 12345 });
    expect(parseOdometerCommand('里程 48500', [list[0]])?.vehicleId).toBe('a');
  });
  it('不是里程指令', () => {
    expect(parseOdometerCommand('衛生紙 3', list)).toBeNull();
    expect(parseOdometerCommand('買了家用車', list)).toBeNull();
    expect(parseOdometerCommand('里程 48500', list)).toBeNull();
  });
});

describe('車輛通知', () => {
  const { myNotifications } = jest.requireActual('../src/data/notifications') as typeof import('../src/data/notifications');
  const names = { member: () => '家人', vehicle: () => '家用車' };
  it('保單依自己的提醒天數通知；未還車只通知下一位預約者', () => {
    const d = device();
    const v = newCar(d);
    d.run(mutations.savePolicy(d.s, null, v(), { ...policyFields, startDate: '2025-12-08', endDate: '2026-12-07' }, 'm'));
    d.run(mutations.saveBooking(d.s, null, { vehicleId: v().id, kind: 'Use', start: '2026-11-17T09:00', end: '2026-11-17T12:00' }, 'mom', names));
    d.run(mutations.saveBooking(d.s, null, { vehicleId: v().id, kind: 'Use', start: '2026-11-17T12:30', end: '2026-11-17T14:00' }, 'dad', names));
    const nowIso = '2026-11-17T04:10:00.000Z'; // 台灣 12:10
    const dad = myNotifications(d.s, { id: 'dad', role: 'Admin' }, today, nowIso).map((n) => n.title);
    const mom = myNotifications(d.s, { id: 'mom', role: 'Member' }, today, nowIso).map((n) => n.title);
    expect(dad).toEqual(expect.arrayContaining(['家用車：強制險到期（富邦）', '家用車可能還沒還']));
    expect(mom).toContain('家用車：強制險到期（富邦）');
    expect(mom).not.toContain('家用車可能還沒還');
  });
});

describe('補登保養復原', () => {
  it('復原時刪除紀錄與家計簿，項目回到原本的上次里程與日期、里程還原', () => {
    const d = device();
    const v = newCar(d);
    const oil = serviceItemsOf(d.s, v().id)[0];
    const before = [{ id: oil.id, lastKm: oil.lastKm, lastDate: oil.lastDate }];
    const m = d.run(mutations.logService(d.s, v(), { date: today, itemIds: [oil.id], odometer: 48600, amount: 1500, note: '' }, 'm', today));
    d.run(mutations.undoLogService(m, before, { vehicleId: v().id, odometer: 48210, odometerAt: today }));
    expect(serviceItemsOf(d.s, v().id)[0]).toMatchObject({ lastKm: 48210, lastDate: today });
    expect(recordsOf(d.s, v().id)).toHaveLength(0);
    expect(entryViews(d.s, 'm', () => null)).toHaveLength(0);
    expect(v().odometer).toBe(48210);
  });
});
