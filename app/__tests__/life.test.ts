import { applyOp, emptyMaterialized, HlcClock, lifeTips, parseForecast, type Op, type PlanEventLike } from '@home/shared';
import { readFileSync } from 'fs';
import { join } from 'path';
import { lifeErrorText, lifeEvents, stockList } from '../src/modules/life/data';
import { mutations, type Mutation } from '../src/data/mutations';
import { itemsInRange } from '../src/modules/plans/data';
import { getRow, liveRows, type SyncState } from '../src/data/sync';
import type { BookingRow, VehicleRow } from '../src/modules/vehicle/data';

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
const today = '2026-11-19';
const forecast = parseForecast(readFileSync(join(__dirname, '../../packages/shared/test/fixtures/life/open-meteo-forecast.json'), 'utf8'));
const plan = (d: ReturnType<typeof device>, id: string) => getRow<PlanEventLike & { isDeleted: boolean }>(d.s, 'planEvent', id)!;

describe('生活資訊 × 家庭計劃、車輛：雨天改期（需確認後寫入、可復原）', () => {
  it('預約採購週六 70% 降雨 → 提醒改到週日；改期後提醒消失、復原後回來', () => {
    const d = device();
    d.run(mutations.addShopping({ itemId: null, name: '雞蛋', quantity: 1, unit: '盒' }));
    const { ids } = d.run(mutations.scheduleShopping({ date: '2026-11-21', remind: 'Morning10', assignee: null, scope: 'all', weekly: false, today }));
    const events = lifeEvents(d.s, today);
    expect(events).toEqual([expect.objectContaining({ id: ids!.id, kind: 'shopping', date: '2026-11-21', time: '10:00' })]);
    const tip = lifeTips({ forecast, today, events, items: [] }).find((x) => x.kind === 'rain')!;
    expect(tip.action).toMatchObject({ type: 'reschedule', suggest: '2026-11-22' });
    const m = d.run(mutations.reschedulePlan(plan(d, ids!.id), '2026-11-21', '2026-11-22'));
    expect(plan(d, ids!.id).startDate).toBe('2026-11-22');
    expect(lifeTips({ forecast, today, events: lifeEvents(d.s, today), items: [] }).some((x) => x.kind === 'rain')).toBe(false);
    d.run(m.undo);
    expect(plan(d, ids!.id).startDate).toBe('2026-11-21');
  });
  it('重複行程只改這一次：略過這次＋另建一筆；復原兩個一起撤銷', () => {
    const d = device();
    const { ids } = d.run(mutations.savePlan(null, { kind: 'Event', title: '游泳課', startDate: '2026-11-14', endDate: null, allDay: false, startTime: '09:00', repeat: 'Weekly', remind: 'None', assignees: [] }));
    const m = d.run(mutations.reschedulePlan(plan(d, ids!.id), '2026-11-21', '2026-11-22'));
    const days = itemsInRange(d.s, '2026-11-20', '2026-11-29', null).map((x) => `${x.date} ${x.event.title} ${x.event.repeat}`);
    expect(days).toEqual(['2026-11-22 游泳課 None', '2026-11-28 游泳課 Weekly']);
    d.run(m.undo);
    expect(itemsInRange(d.s, '2026-11-20', '2026-11-29', null).map((x) => x.date)).toEqual(['2026-11-21', '2026-11-28']);
  });
  it('多天行程整段平移；同一天不改', () => {
    const d = device();
    const { ids } = d.run(mutations.savePlan(null, { kind: 'Event', title: '露營', startDate: '2026-11-21', endDate: '2026-11-22', allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: [] }));
    d.run(mutations.reschedulePlan(plan(d, ids!.id), '2026-11-21', '2026-11-28'));
    expect(plan(d, ids!.id)).toMatchObject({ startDate: '2026-11-28', endDate: '2026-11-29' });
    expect(mutations.reschedulePlan(plan(d, ids!.id), '2026-11-28', '2026-11-28')).toBe('日期沒有變');
  });
  it('車輛預約整段平移、沿用重疊檢查、備註不動', () => {
    const d = device();
    const { ids } = d.run(mutations.saveVehicle(null, { name: '家用車', model: '', year: 2022, plate: 'abc-1234', kind: 'Gasoline', odometer: 48210, inspectionDue: null, shared: true }, today, []));
    const v = getRow<VehicleRow>(d.s, 'vehicle', ids!.id)!;
    const names = { member: (id: string) => (id === 'dad' ? '爸爸' : '媽媽'), vehicle: () => '家用車' };
    d.run(mutations.saveBooking(d.s, null, { vehicleId: v.id, kind: 'Use', start: '2026-11-24T09:00', end: '2026-11-24T12:00', note: '看牙醫' }, 'dad', names, (n) => `sealed:${n}`));
    d.run(mutations.saveBooking(d.s, null, { vehicleId: v.id, kind: 'Use', start: '2026-11-25T10:00', end: '2026-11-25T11:00' }, 'mom', names));
    const b = liveRows<BookingRow>(d.s, 'vehicleBooking').find((x) => x.memberId === 'dad')!;
    expect(lifeEvents(d.s, today).filter((e) => e.kind === 'booking').map((e) => e.date)).toEqual(['2026-11-24', '2026-11-25']);
    expect(mutations.rescheduleBooking(d.s, b, '2026-11-25', names)).toMatch(/媽媽/);
    const m = d.run(mutations.rescheduleBooking(d.s, b, '2026-11-26', names));
    expect(getRow<BookingRow>(d.s, 'vehicleBooking', b.id)).toMatchObject({ start: '2026-11-26T09:00', end: '2026-11-26T12:00' });
    expect(getRow<{ isDeleted: boolean }>(d.s, 'bookingNote', b.id)?.isDeleted).toBe(false);
    d.run(m.undo);
    expect(getRow<BookingRow>(d.s, 'vehicleBooking', b.id)!.start).toBe('2026-11-24T09:00');
  });
  it('防災物品存量：耗材庫存比對；設備不算', () => {
    const d = device();
    d.run(mutations.createConsumable({ name: '電池', baseUnit: '顆', conversions: [], safetyStock: 4, trackExpiry: false, defaultLocationId: null, tags: [] }));
    const list = stockList(d.s);
    expect(list).toEqual([expect.objectContaining({ name: '電池', stock: 0, safetyStock: 4 })]);
    const storm = lifeTips({ forecast, today, events: [], items: list }).find((x) => x.kind === 'storm')!;
    expect(storm.action).toMatchObject({ type: 'addShopping', items: expect.arrayContaining([expect.objectContaining({ name: '電池', itemId: list[0].id })]) });
  });
  it('錯誤訊息：網頁版 CORS 提示用手機 App', () => {
    expect(lifeErrorText('network', 'web')).toBe('網頁版無法連線，請用手機 App');
    expect(lifeErrorText('network', 'android')).toBe('連不上資料來源，稍後再試');
    expect(lifeErrorText('unauthorized')).toBe('金鑰無效、已過期，或解鎖已失效');
    expect(lifeErrorText('locked')).toBe('尚未訂閱（設定 → 資料來源）');
  });
});
