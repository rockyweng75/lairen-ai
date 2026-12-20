import { applyOp, DEFAULT_DELIVERY, emptyMaterialized, HlcClock, planDeliveries, upcomingPushes, type Op } from '@home/shared';
import { myNotifications, myUpcomingReminders, prefsOf } from '../src/data/notifications';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';
import { todoViews } from '../src/modules/plans/data';
import { vehicleById, type VehicleRow } from '../src/modules/vehicle/data';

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
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu as Exclude<T, string>;
    },
  };
}
const ms = (s: string) => Date.parse(`${s}:00+08:00`);
const iso = (n: number) => new Date(n + 8 * 3600000).toISOString().slice(0, 16);
const at = (s: string) => ({ today: s.slice(0, 10), nowIso: new Date(ms(s)).toISOString() });
const dad = { id: 'dad', role: 'Member' as const };
const mom = { id: 'mom', role: 'Admin' as const };
const today = '2026-11-19'; // 週四
const notes = (d: ReturnType<typeof device>, me: typeof dad | typeof mom, when: string) => myNotifications(d.s, me, at(when).today, at(when).nowIso);

function withTrip(assignee: string | null = 'dad') {
  const d = device();
  d.run(mutations.addShopping({ itemId: null, name: '雞蛋', quantity: 1, unit: '盒' }));
  d.run(mutations.addShopping({ itemId: null, name: '牛奶', quantity: 2, unit: '瓶' }));
  const { ids } = d.run(mutations.scheduleShopping({ date: '2026-11-21', remind: 'Morning10', assignee, scope: 'all', weekly: false, today }));
  return { d, id: ids!.id };
}

describe('家庭計劃提醒推播', () => {
  it('預約週六 10:00 採購：週四先排好推播，週六 10:00 通知中心出現，點擊開待辦', () => {
    const { d, id } = withTrip();
    expect(notes(d, dad, '2026-11-19T12:00').some((n) => n.key.startsWith('todo:'))).toBe(false);
    const up = myUpcomingReminders(d.s, dad, ms('2026-11-19T12:00'));
    const pushes = upcomingPushes(up, DEFAULT_DELIVERY, prefsOf(d.s, 'dad').settings, ms('2026-11-19T12:00'), new Set());
    expect(pushes).toEqual([{ id: `todo:${id}:2026-11-21`, at: ms('2026-11-21T10:00'), title: '週六採購', body: '今天 10:00 採購・2 項', keys: [`todo:${id}:2026-11-21`], url: `/plans/todos?open=${id}` }]);
    expect(notes(d, dad, '2026-11-21T09:59').some((n) => n.key === `todo:${id}:2026-11-21`)).toBe(false);
    const n = notes(d, dad, '2026-11-21T10:00').find((x) => x.key === `todo:${id}:2026-11-21`)!;
    expect(n).toMatchObject({ title: '週六採購', body: '今天 10:00 採購・2 項', at: ms('2026-11-21T10:00'), url: `/plans/todos?open=${id}`, actionLabel: '完成' });
    // 已送出的（預排時間已過）不重送
    expect(planDeliveries([n], DEFAULT_DELIVERY, prefsOf(d.s, 'dad').settings, ms('2026-11-21T10:01'), new Set([n.key]))).toEqual([]);
  });

  it('對象：只排給負責人；「全家」依通知規則「誰收到」', () => {
    expect(myUpcomingReminders(withTrip('dad').d.s, mom, ms('2026-11-19T12:00'))).toEqual([]);
    const { d } = withTrip(null);
    expect(myUpcomingReminders(d.s, dad, ms('2026-11-19T12:00'))).toHaveLength(1);
    d.run(mutations.saveNotifyRule('Admin', 'Todo', { audience: 'Admin', leadDays: 0 }));
    expect(myUpcomingReminders(d.s, dad, ms('2026-11-19T12:00'))).toEqual([]);
    expect(myUpcomingReminders(d.s, mom, ms('2026-11-19T12:00'))).toHaveLength(1);
  });

  it('完成、刪除、延後、略過後不再排這一次（重排時已排的推播被取消）', () => {
    const now = ms('2026-11-19T12:00');
    const a = withTrip();
    a.d.run(mutations.completeTodo(a.id, '2026-11-21', 'dad'));
    expect(myUpcomingReminders(a.d.s, dad, now)).toEqual([]);
    const b = withTrip();
    b.d.run(mutations.deletePlan(b.id));
    expect(myUpcomingReminders(b.d.s, dad, now)).toEqual([]);
    const c = withTrip();
    const e = todoViews(c.d.s, null, today)[0].event;
    c.d.run(mutations.postponeTodo(e, '2026-11-21', today));
    expect(myUpcomingReminders(c.d.s, dad, now).map((r) => r.key)).toEqual([`todo:${c.id}:2026-11-22`]);
    const x = withTrip();
    x.d.run(mutations.notifyState('dad', `todo:${x.id}:2026-11-21`, { state: 'Dismissed' }));
    expect(myUpcomingReminders(x.d.s, dad, now)).toEqual([]);
  });

  it('重複待辦完成後排下一次；前一天晚上依個人的晚上提醒時間', () => {
    const d = device();
    const { ids } = d.run(mutations.savePlan(null, { kind: 'Todo', title: '倒資源回收', startDate: '2026-11-20', endDate: null, allDay: true, startTime: null, repeat: 'Weekly', remind: 'Evening', assignees: ['dad'] }));
    d.run(mutations.saveNotifySettings('dad', { quietFrom: '22:00', quietTo: '07:00', digestTime: '08:00', eveningTime: '21:00' }));
    expect(myUpcomingReminders(d.s, dad, ms('2026-11-19T12:00')).map((r) => iso(r.at))).toEqual(['2026-11-19T21:00']);
    d.run(mutations.completeTodo(ids!.id, '2026-11-20', 'dad'));
    expect(myUpcomingReminders(d.s, dad, ms('2026-11-19T12:00')).map((r) => [r.key, iso(r.at)])).toEqual([[`todo:${ids!.id}:2026-11-27`, '2026-11-26T21:00']]);
    expect(mutations.saveNotifySettings('dad', { quietFrom: null, quietTo: null, digestTime: '08:00', eveningTime: '25:00' })).toBe('時間格式應為 HH:MM');
  });

  it('不提醒的待辦只出現在通知中心、不推播；關閉勿擾後不延後', () => {
    const d = device();
    d.run(mutations.savePlan(null, { kind: 'Todo', title: '繳電費', startDate: today, endDate: null, allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: [] }));
    const n = notes(d, dad, '2026-11-19T12:00').find((x) => x.title === '繳電費')!;
    expect(n.at).toBeNull();
    expect(planDeliveries([n], DEFAULT_DELIVERY, prefsOf(d.s, 'dad').settings, ms('2026-11-19T12:00'), new Set())).toEqual([]);
    d.run(mutations.saveNotifySettings('dad', { quietFrom: null, quietTo: null, digestTime: '08:00' }));
    expect(prefsOf(d.s, 'dad').settings.quietFrom).toBeNull();
  });

  it('行程：到提醒時間出現在通知中心，行程結束後消失', () => {
    const d = device();
    d.run(mutations.savePlan(null, { kind: 'Event', title: '家庭聚餐', startDate: '2026-11-21', endDate: null, allDay: false, startTime: '18:00', repeat: 'None', remind: 'Day1', assignees: [] }));
    expect(notes(d, dad, '2026-11-20T17:59').some((n) => n.title === '家庭聚餐')).toBe(false);
    expect(notes(d, dad, '2026-11-20T18:00').find((n) => n.title === '家庭聚餐')).toMatchObject({ body: '明天 18:00 開始', action: 'openPlan', url: '/plans?date=2026-11-21' });
    expect(notes(d, dad, '2026-11-22T00:00').some((n) => n.title === '家庭聚餐')).toBe(false);
  });
});

describe('車輛預約推播', () => {
  const names = { member: (id: string) => (id === 'mom' ? '媽媽' : '爸爸'), vehicle: () => '家用車' };
  function car() {
    const d = device();
    const { ids } = d.run(mutations.saveVehicle(null, { name: '家用車', model: '', year: 2022, plate: 'abc-1234', kind: 'Gasoline', odometer: 48210, inspectionDue: null, shared: true }, today, []));
    return { d, v: () => vehicleById(d.s, ids!.id) as VehicleRow };
  }
  it('開始前 30 分鐘只提醒預約人，開始後消失', () => {
    const { d, v } = car();
    d.run(mutations.saveBooking(d.s, null, { vehicleId: v().id, kind: 'Use', start: '2026-11-21T09:00', end: '2026-11-21T12:00' }, 'mom', names));
    expect(myUpcomingReminders(d.s, mom, ms('2026-11-19T12:00')).map((r) => iso(r.at))).toEqual(['2026-11-21T08:30']);
    expect(myUpcomingReminders(d.s, dad, ms('2026-11-19T12:00'))).toEqual([]);
    expect(notes(d, mom, '2026-11-21T08:30').find((n) => n.key.startsWith('veh:booking:'))).toMatchObject({ title: '家用車預約快開始了', body: '今天 09:00 開始，還車時間 12:00', url: '/vehicle/booking' });
    expect(notes(d, dad, '2026-11-21T08:30').some((n) => n.key.startsWith('veh:booking:'))).toBe(false);
    expect(notes(d, mom, '2026-11-21T09:00').some((n) => n.key.startsWith('veh:booking:'))).toBe(false);
  });
  it('超過結束時間未還車：只推給下一位預約者，類別是每日摘要也立即推', () => {
    const { d, v } = car();
    d.run(mutations.saveBooking(d.s, null, { vehicleId: v().id, kind: 'Use', start: '2026-11-21T09:00', end: '2026-11-21T12:00' }, 'dad', names));
    d.run(mutations.saveBooking(d.s, null, { vehicleId: v().id, kind: 'Use', start: '2026-11-21T13:00', end: '2026-11-21T15:00' }, 'mom', names));
    const now = ms('2026-11-21T12:20');
    const list = notes(d, mom, '2026-11-21T12:20').filter((n) => n.key.startsWith('veh:overdue:'));
    expect(list).toHaveLength(1);
    expect(planDeliveries(list, prefsOf(d.s, 'mom').delivery, prefsOf(d.s, 'mom').settings, now, new Set())).toEqual([expect.objectContaining({ at: now, url: '/vehicle/booking' })]);
    expect(notes(d, dad, '2026-11-21T12:20').some((n) => n.key.startsWith('veh:overdue:'))).toBe(false);
  });
});
