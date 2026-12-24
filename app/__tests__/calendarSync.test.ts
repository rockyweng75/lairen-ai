import { applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { mutations, type Mutation } from '../src/data/mutations';
import { exportIcsText, loadCalMap, runCalendarSync, stopCalendarSync } from '../src/modules/plans/calendarSync';
import { DEFAULT_CAL_SYNC } from '@home/shared';
import type { SyncState } from '../src/data/sync';
import { plansModule } from '../src/modules/plans/module';

const mockStore = new Map<string, unknown>();
jest.mock('../src/data/persist', () => ({ persist: { read: async (k: string) => mockStore.get(k) ?? null, write: async (k: string, v: unknown) => { mockStore.set(k, v); } } }));
const mockCal = { events: new Map<string, { title: string; start: string }>(), n: 0 };
jest.mock('../src/data/deviceCalendar', () => ({
  calendarSupported: true,
  calendarPermission: async () => true,
  createCalEvent: async (_c: string, i: { title: string; start: string }) => { const id = `ev${++mockCal.n}`; mockCal.events.set(id, { title: i.title, start: i.start }); return id; },
  updateCalEvent: async (id: string, i: { title: string; start: string }) => { if (!mockCal.events.has(id)) throw new Error('gone'); mockCal.events.set(id, { title: i.title, start: i.start }); },
  deleteCalEvent: async (id: string) => { mockCal.events.delete(id); },
}));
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
const PREFS = { ...DEFAULT_CAL_SYNC, enabled: true, calendarId: 'c1', calendarTitle: '家庭' };
const ev = { kind: 'Event' as const, endDate: null, allDay: false, startTime: '18:00', repeat: 'None' as const, remind: 'None' as const, assignees: [] as string[] };

function home() {
  const d = device();
  d.run({ label: '家', ops: [{ entity: 'module', entityId: 'plans', kind: 'create', fields: { key: 'plans', isEnabled: true } }] } as Mutation);
  return d;
}

describe('同步到手機月曆（#80 ④）', () => {
  beforeEach(() => { mockStore.clear(); mockCal.events.clear(); mockCal.n = 0; });

  it('新增、修改、刪除時同步更新月曆事件；對照表只存在裝置', async () => {
    const d = home();
    const a = d.run(mutations.savePlan(null, { ...ev, title: '家庭聚餐', startDate: '2099-01-05' }));
    d.run(mutations.saveAnniversary(null, { name: '奶奶生日', kind: 'Birthday', month: 12, day: 8, lunar: false, remindDays: [] }, 2026));
    const r1 = await runCalendarSync(d.s, 'dad', 'h1', PREFS);
    expect(r1).toMatchObject({ created: 3, updated: 0, removed: 0 });
    expect([...mockCal.events.values()].map((e) => e.title).sort()).toEqual(['奶奶生日', '奶奶生日', '家庭聚餐']);
    expect(Object.keys(await loadCalMap('h1'))).toContain(`plan:${a.ids!.id}`);
    // 沒變就不寫
    expect(await runCalendarSync(d.s, 'dad', 'h1', PREFS)).toMatchObject({ created: 0, updated: 0, removed: 0 });

    // 修改
    d.run(mutations.savePlan({ id: a.ids!.id, title: '家庭聚餐', startDate: '2099-01-05', ...ev }, { ...ev, title: '家庭聚餐（改到 19:00）', startDate: '2099-01-05', startTime: '19:00' }));
    expect(await runCalendarSync(d.s, 'dad', 'h1', PREFS)).toMatchObject({ updated: 1 });
    expect([...mockCal.events.values()].some((e) => e.title === '家庭聚餐（改到 19:00）' && e.start === '2099-01-05T19:00')).toBe(true);

    // 使用者在月曆刪掉了 → 修改時重建
    const evId = (await loadCalMap('h1'))[`plan:${a.ids!.id}`].eventId;
    mockCal.events.delete(evId);
    d.run(mutations.savePlan({ id: a.ids!.id, title: 'x', startDate: '2099-01-05', ...ev }, { ...ev, title: '家庭聚餐', startDate: '2099-01-06' }));
    expect(await runCalendarSync(d.s, 'dad', 'h1', PREFS)).toMatchObject({ created: 1 });

    // 刪除
    d.run(mutations.deletePlan(a.ids!.id));
    expect(await runCalendarSync(d.s, 'dad', 'h1', PREFS)).toMatchObject({ removed: 1 });
    expect([...mockCal.events.values()].map((e) => e.title)).toEqual(['奶奶生日', '奶奶生日']);

    // 關閉紀念日同步 → 刪除
    expect(await runCalendarSync(d.s, 'dad', 'h1', { ...PREFS, anniversaries: false })).toMatchObject({ removed: 2 });
    // 對照表不在變更紀錄裡
    expect(Object.keys(d.s.entities)).not.toContain('calsync');
  });

  it('關閉同步：可選擇刪除已寫入的事件或保留；沒開啟時不寫', async () => {
    const d = home();
    d.run(mutations.savePlan(null, { ...ev, title: '看牙', startDate: '2099-02-01' }));
    expect(await runCalendarSync(d.s, 'dad', 'h1', DEFAULT_CAL_SYNC)).toBeNull();
    await runCalendarSync(d.s, 'dad', 'h1', PREFS);
    expect(await stopCalendarSync('h1', false)).toBe(0);
    expect(mockCal.events.size).toBe(1);
    await runCalendarSync(d.s, 'dad', 'h1', PREFS);
    expect(await stopCalendarSync('h1', true)).toBe(1);
    expect(await loadCalMap('h1')).toEqual({});
  });

  it('離開家庭（模組掛勾）：刪掉寫入手機月曆的事件與對照表，其他家庭的不動', async () => {
    const d = home();
    d.run(mutations.savePlan(null, { ...ev, title: '家族旅遊', startDate: '2099-03-01' }));
    await runCalendarSync(d.s, 'dad', 'h2', PREFS);
    await runCalendarSync(d.s, 'dad', 'h3', PREFS);
    const ids = (h: string) => Object.values(mockStore.get(`calsync.map.${h}`) as Record<string, { eventId: string }>).map((m) => m.eventId);
    const gone = ids('h2'), kept = ids('h3');
    await plansModule.onLeaveHousehold!('h2');
    expect(gone.some((id) => mockCal.events.has(id))).toBe(false);
    expect(kept.every((id) => mockCal.events.has(id))).toBe(true);
    expect(mockStore.get('calsync.map.h2')).toBeNull();
  });

  it('匯出 .ics：重複行程用 RRULE', () => {
    const d = home();
    d.run(mutations.savePlan(null, { ...ev, title: '倒垃圾', startDate: '2099-01-06', repeat: 'Weekly', allDay: true, startTime: null }));
    const { text, count } = exportIcsText(d.s, 'dad', PREFS, Date.parse('2098-12-30T00:00:00Z'));
    expect(count).toBe(1);
    expect(text).toContain('SUMMARY:倒垃圾');
    expect(text).toContain('RRULE:FREQ=WEEKLY;BYDAY=TU');
  });
});
