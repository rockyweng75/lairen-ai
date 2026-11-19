import { describe, expect, it } from 'vitest';
import {
  afterQuiet, bookingReminders, DEFAULT_DELIVERY, DEFAULT_SETTINGS, planDeliveries, planReminders, reminderBody, remindAt, upcomingPushes, validatePlan,
  type BookingLike, type NotifySettings, type NotifyView, type PlanEventLike,
} from '../src';

const ms = (s: string) => Date.parse(`${s}:00+08:00`); // 台北時間 YYYY-MM-DDTHH:mm
const iso = (n: number) => new Date(n + 8 * 3600000).toISOString().slice(0, 16);
const ev = (p: Partial<PlanEventLike>): PlanEventLike => ({ id: 'e1', kind: 'Todo', title: '繳電費', startDate: '2026-11-21', endDate: null, allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: [], ...p });
const S: NotifySettings = { ...DEFAULT_SETTINGS, quietFrom: null, quietTo: null };
const sets = (done: Record<string, string[]> = {}, exc: Record<string, string[]> = {}) => ({
  done: new Map(Object.entries(done).map(([k, v]) => [k, new Set(v)])),
  exceptions: new Map(Object.entries(exc).map(([k, v]) => [k, new Set(v)])),
});

describe('提醒時間計算', () => {
  it('前一天晚上：依個人晚上提醒時間，未設定 20:00', () => {
    expect(iso(remindAt(ev({ remind: 'Evening' }), '2026-11-21', S)!)).toBe('2026-11-20T20:00');
    expect(iso(remindAt(ev({ remind: 'Evening' }), '2026-11-21', { ...S, eveningTime: '21:30' })!)).toBe('2026-11-20T21:30');
    expect(iso(remindAt(ev({ remind: 'Evening' }), '2026-11-21', { quietFrom: null, quietTo: null, digestTime: '08:00' })!)).toBe('2026-11-20T20:00');
  });
  it('當天指定時間；整天的準時用摘要時間；前一天同時間', () => {
    expect(iso(remindAt(ev({ remind: 'OnTime', allDay: false, startTime: '10:00' }), '2026-11-21', S)!)).toBe('2026-11-21T10:00');
    expect(iso(remindAt(ev({ remind: 'OnTime' }), '2026-11-21', S)!)).toBe('2026-11-21T08:00');
    expect(iso(remindAt(ev({ remind: 'Day1', allDay: false, startTime: '18:30' }), '2026-11-21', S)!)).toBe('2026-11-20T18:30');
  });
  it('開始前 N 分鐘：跨午夜退到前一天；未設定 30 分鐘', () => {
    expect(iso(remindAt(ev({ remind: 'Min30', allDay: false, startTime: '00:15' }), '2026-11-21', S)!)).toBe('2026-11-20T23:45');
    expect(iso(remindAt(ev({ remind: 'Min30', remindMinutes: 60, allDay: false, startTime: '00:30' }), '2026-01-01', S)!)).toBe('2025-12-31T23:30');
    expect(iso(remindAt(ev({ remind: 'Min30', remindMinutes: 10, allDay: false, startTime: '09:00' }), '2026-11-21', S)!)).toBe('2026-11-21T08:50');
  });
  it('提前分鐘需在 1–1440', () => {
    const base = { title: 'x', startDate: '2026-11-21', endDate: null, repeat: 'None' as const, allDay: false, startTime: '09:00' };
    expect(validatePlan({ ...base, remindMinutes: 0 })).toBe('提前分鐘需在 1–1440 分鐘');
    expect(validatePlan({ ...base, remindMinutes: 30 })).toBeNull();
  });
  it('不提醒回 null', () => {
    expect(remindAt(ev({ remind: 'None' }), '2026-11-21', S)).toBeNull();
  });
  it('勿擾延後：23:45 的提醒延到隔天 07:00；前一天晚上 20:00 不受影響', () => {
    const at = remindAt(ev({ remind: 'Min30', allDay: false, startTime: '00:15' }), '2026-11-21', DEFAULT_SETTINGS)!;
    expect(iso(afterQuiet(at, DEFAULT_SETTINGS))).toBe('2026-11-21T07:00');
    const evening = remindAt(ev({ remind: 'Evening' }), '2026-11-21', DEFAULT_SETTINGS)!;
    expect(afterQuiet(evening, DEFAULT_SETTINGS)).toBe(evening);
  });
});

describe('提醒內文', () => {
  const trip = ev({ title: '週六採購', source: { module: 'inventory', kind: 'shopping', id: null, label: '採購清單' } });
  it('預約採購：當天「今天 10:00 採購・6 項」、前一晚「明天採購・6 項」、逾期', () => {
    expect(reminderBody({ ...trip, allDay: false, startTime: '10:00' }, '2026-11-21', '2026-11-21', 6)).toBe('今天 10:00 採購・6 項');
    expect(reminderBody(trip, '2026-11-21', '2026-11-20', 6)).toBe('明天採購・6 項');
    expect(reminderBody(trip, '2026-11-21', '2026-11-23', 6)).toBe('逾期 2 天・6 項');
  });
  it('行程與一般待辦', () => {
    expect(reminderBody(ev({ kind: 'Event', allDay: false, startTime: '09:00' }), '2026-11-21', '2026-11-20')).toBe('明天 09:00 開始');
    expect(reminderBody(ev({}), '2026-11-24', '2026-11-20')).toBe('11/24（二）');
  });
});

describe('家庭計劃提醒清單', () => {
  const now = ms('2026-11-19T12:00');
  it('預約週六採購 10:00：週六 10:00 提醒，內容含項數，點擊開待辦', () => {
    const trip = ev({ id: 't1', title: '週六採購', allDay: false, startTime: '10:00', remind: 'OnTime', source: { module: 'inventory', kind: 'shopping', id: null, label: '採購清單' } });
    const [r] = planReminders([trip], sets(), S, now, { tripCount: () => 6 });
    expect(r).toMatchObject({ key: 't1'.replace(/^/, 'todo:') + ':2026-11-21', body: '今天 10:00 採購・6 項', url: '/plans/todos?open=t1', category: 'Todo' });
    expect(iso(r.at)).toBe('2026-11-21T10:00');
  });
  it('重複待辦：完成或略過這次後換成下一次；完成不重複的待辦就沒有提醒（已排的推播會被取消）', () => {
    const weekly = ev({ id: 'w', repeat: 'Weekly', remind: 'Evening' });
    expect(planReminders([weekly], sets(), S, now)[0].key).toBe('todo:w:2026-11-21');
    expect(planReminders([weekly], sets({ w: ['2026-11-21'] }), S, now)[0].key).toBe('todo:w:2026-11-28');
    expect(planReminders([weekly], sets({}, { w: ['2026-11-21'] }), S, now)[0].key).toBe('todo:w:2026-11-28');
    const once = ev({ id: 'o', remind: 'Evening' });
    expect(planReminders([once], sets({ o: ['2026-11-21'] }), S, now)).toEqual([]);
  });
  it('超過預排天數的不列；行程結束後不列；每次出現各一則', () => {
    expect(planReminders([ev({ startDate: '2026-12-31', remind: 'OnTime' })], sets(), S, now)).toEqual([]);
    const past = ev({ kind: 'Event', startDate: '2026-11-18', remind: 'OnTime' });
    expect(planReminders([past], sets(), S, now)).toEqual([]);
    const weekly = ev({ kind: 'Event', id: 'g', startDate: '2026-11-16', repeat: 'Weekly', remind: 'Day1', allDay: false, startTime: '19:00' });
    expect(planReminders([weekly], sets(), S, now).map((r) => r.key)).toEqual(['plan:g:2026-11-23', 'plan:g:2026-11-30']);
  });
  it('排推播：未來的才預排、勿擾延後、已送出或已處理的不排、類別關閉不排', () => {
    const late = ev({ id: 'l', allDay: false, startTime: '00:15', remind: 'Min30' });
    const list = planReminders([late, ev({ id: 'x', remind: 'Evening' })], sets(), DEFAULT_SETTINGS, now);
    const pushes = upcomingPushes(list, DEFAULT_DELIVERY, DEFAULT_SETTINGS, now, new Set());
    expect(pushes.map((p) => [p.id, iso(p.at)])).toEqual([['todo:x:2026-11-21', '2026-11-20T20:00'], ['todo:l:2026-11-21', '2026-11-21T07:00']]);
    expect(upcomingPushes(list, DEFAULT_DELIVERY, DEFAULT_SETTINGS, now, new Set(['todo:x:2026-11-21'])).map((p) => p.id)).toEqual(['todo:l:2026-11-21']);
    expect(upcomingPushes(list, { ...DEFAULT_DELIVERY, Todo: 'Off' }, DEFAULT_SETTINGS, now, new Set())).toEqual([]);
  });
});

describe('車輛預約提醒', () => {
  const b = (p: Partial<BookingLike>): BookingLike => ({ id: 'b1', vehicleId: 'v', memberId: 'dad', kind: 'Use', start: '2026-11-21T09:00', end: '2026-11-21T12:00', cancelled: false, ...p });
  it('開始前 30 分鐘提醒預約人；取消、保養停用、已開始的不提醒', () => {
    const now = ms('2026-11-19T12:00');
    const [r, ...rest] = bookingReminders([b({}), b({ id: 'c', cancelled: true }), b({ id: 'k', kind: 'Block' }), b({ id: 'p', start: '2026-11-19T11:00' })], now, () => '家用車');
    expect(rest).toEqual([]);
    expect(r).toMatchObject({ owners: ['dad'], ownersOnly: true, title: '家用車預約快開始了', body: '今天 09:00 開始，還車時間 12:00' });
    expect(iso(r.at)).toBe('2026-11-21T08:30');
  });
});

describe('推播計畫：指定時刻', () => {
  const view = (p: Partial<NotifyView>): NotifyView => ({ key: 'k', category: 'Todo', title: 't', body: '', action: null, actionLabel: null, date: '2026-11-21', owners: [], ref: {}, read: false, module: 'plans', ...p });
  const now = ms('2026-11-21T09:00');
  it('指定時刻的提醒即使類別是摘要也準時送；不提醒（null）不推播；帶點擊網址', () => {
    const plan = planDeliveries([view({ key: 'a', category: 'Vehicle', at: ms('2026-11-21T08:30'), url: '/vehicle/booking' }), view({ key: 'b', at: null })], DEFAULT_DELIVERY, S, now, new Set());
    expect(plan).toEqual([{ id: 'a', at: now, title: 't', body: '', keys: ['a'], url: '/vehicle/booking' }]);
  });
  it('已送出的不重送', () => {
    expect(planDeliveries([view({ key: 'a', at: now })], DEFAULT_DELIVERY, S, now, new Set(['a']))).toEqual([]);
  });
});
