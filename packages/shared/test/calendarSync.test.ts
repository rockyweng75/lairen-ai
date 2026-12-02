import { describe, expect, it } from 'vitest';
import { calendarItems, diffCalendar, icsItems, normalizeCalSync, simpleRecurrence, toIcs, toRRule, type CalSource, type PlanEventLike } from '../src';

const ev = (p: Partial<PlanEventLike>): PlanEventLike => ({ id: 'e1', kind: 'Event', title: '家庭聚餐', startDate: '2026-12-05', endDate: null, allDay: false, startTime: '18:00', repeat: 'None', remind: 'None', assignees: [], ...p });
const src = (p: Partial<CalSource> = {}): CalSource => ({ today: '2026-12-01', me: 'dad', events: [], exceptions: new Map(), trips: [], anniversaries: [], bookings: [], ...p });
const ALL = { plans: true, anniversaries: true, trips: true, bookings: true };

describe('RRULE 轉換', () => {
  it('每週、每月（29 日以後取月底）、每年（2/29 平年取 2/28）', () => {
    expect(toRRule('None', '2026-12-01')).toBeNull();
    expect(toRRule('Weekly', '2026-12-01')).toBe('FREQ=WEEKLY;BYDAY=TU');
    expect(toRRule('Monthly', '2026-12-05')).toBe('FREQ=MONTHLY;BYMONTHDAY=5');
    expect(toRRule('Monthly', '2026-12-31')).toBe('FREQ=MONTHLY;BYMONTHDAY=28,29,30,31;BYSETPOS=-1');
    expect(toRRule('Yearly', '2026-12-24')).toBe('FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=24');
    expect(toRRule('Yearly', '2028-02-29')).toBe('FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1');
  });
  it('手機月曆的簡單重複：有單次刪除、月底、2/29 要展開', () => {
    expect(simpleRecurrence('Weekly', '2026-12-01', [])).toEqual({ frequency: 'weekly' });
    expect(simpleRecurrence('Weekly', '2026-12-01', ['2026-12-08'])).toBeNull();
    expect(simpleRecurrence('Monthly', '2026-12-31', [])).toBeNull();
    expect(simpleRecurrence('Yearly', '2028-02-29', [])).toBeNull();
  });
});

describe('要寫入的月曆項目', () => {
  it('行程只寫我的與全家的（不含待辦）；簡單重複保留規則、複雜的展開成單次', () => {
    const items = calendarItems(src({
      events: [ev({}), ev({ id: 'e2', assignees: ['mom'] }), ev({ id: 't', kind: 'Todo' }), ev({ id: 'w', repeat: 'Weekly', startDate: '2026-12-01', allDay: true, startTime: null }), ev({ id: 'm', repeat: 'Monthly', startDate: '2026-10-31', allDay: true, startTime: null })],
      exceptions: new Map([['m', new Set(['2026-12-31'])]]),
    }), ALL);
    const keys = items.map((i) => i.key);
    expect(keys).toContain('plan:e1');
    expect(keys).not.toContain('plan:e2');
    expect(keys).not.toContain('plan:t');
    expect(items.find((i) => i.key === 'plan:w')).toMatchObject({ recurrence: { frequency: 'weekly' }, allDay: true, start: '2026-12-01' });
    expect(items.find((i) => i.key === 'plan:e1')).toMatchObject({ start: '2026-12-05T18:00', end: '2026-12-05T19:00' });
    const monthly = keys.filter((k) => k.startsWith('plan:m:'));
    expect(monthly).toContain('plan:m:2026-11-30');
    expect(monthly).not.toContain('plan:m:2026-12-31');
    expect(monthly).toContain('plan:m:2027-02-28');
  });

  it('紀念日寫下兩次、只寫我的車輛預約、預約採購目前這一次', () => {
    const items = calendarItems(src({
      anniversaries: [{ id: 'a', name: '奶奶生日', kind: 'Birthday', month: 12, day: 8, year: 1946, lunar: false, remindDays: [] }],
      bookings: [{ id: 'b1', memberId: 'dad', start: '2026-12-02T09:00', end: '2026-12-02T12:00', title: '用車：小白' }, { id: 'b2', memberId: 'mom', start: '2026-12-02T13:00', end: '2026-12-02T15:00', title: '用車' }],
      trips: [{ event: ev({ id: 'tr', kind: 'Todo', title: '週六採購', allDay: true, startTime: null }), due: '2026-12-05' }],
    }), ALL);
    expect(items.filter((i) => i.key.startsWith('anniv:')).map((i) => [i.start, i.title])).toEqual([['2026-12-08', '奶奶生日（80 歲）'], ['2027-12-08', '奶奶生日（81 歲）']]);
    expect(items.filter((i) => i.key.startsWith('booking:')).map((i) => i.key)).toEqual(['booking:b1']);
    expect(items.find((i) => i.key === 'trip:tr:2026-12-05')).toMatchObject({ allDay: true });
    expect(calendarItems(src({ bookings: [{ id: 'b1', memberId: 'dad', start: '2026-12-02T09:00', end: '2026-12-02T12:00', title: 'x' }] }), { ...ALL, bookings: false })).toHaveLength(0);
  });
});

describe('月曆事件對照', () => {
  it('新增、修改（內容雜湊不同）、刪除（App 刪掉或不再同步）', () => {
    const before = calendarItems(src({ events: [ev({}), ev({ id: 'e3', title: '看牙' })] }), ALL);
    const d1 = diffCalendar(before, {});
    expect(d1.create.map((i) => i.key)).toEqual(['plan:e1', 'plan:e3']);
    const map = Object.fromEntries(before.map((i, n) => [i.key, { eventId: `cal-${n}`, hash: i.hash }]));
    expect(diffCalendar(before, map)).toEqual({ create: [], update: [], remove: [] });
    const after = calendarItems(src({ events: [ev({ startTime: '19:00' })] }), ALL);
    const d2 = diffCalendar(after, map);
    expect(d2.update).toEqual([{ eventId: 'cal-0', item: after[0] }]);
    expect(d2.remove).toEqual([{ key: 'plan:e3', eventId: 'cal-1' }]);
  });
  it('設定正規化：沒有選月曆就不算開啟', () => {
    expect(normalizeCalSync({ enabled: true })).toMatchObject({ enabled: false, plans: true });
    expect(normalizeCalSync({ enabled: true, calendarId: '3' }).enabled).toBe(true);
  });
});

describe('.ics 匯出', () => {
  it('整天 VALUE=DATE（DTEND 隔天）、有時間轉 UTC、RRULE、EXDATE、跳脫與折行', () => {
    const items = icsItems(src({
      events: [ev({ title: '聚餐, 帶;酒' }), ev({ id: 'w', title: '倒垃圾', repeat: 'Weekly', startDate: '2026-12-01', allDay: true, startTime: null })],
      exceptions: new Map([['w', new Set(['2026-12-08'])]]),
    }), ALL);
    const ics = toIcs(items, Date.parse('2026-12-01T00:00:00Z'));
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics).toContain('SUMMARY:聚餐\\, 帶\\;酒');
    expect(ics).toContain('DTSTART:20261205T100000Z');
    expect(ics).toContain('DTEND:20261205T110000Z');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261201');
    expect(ics).toContain('DTEND;VALUE=DATE:20261202');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=TU');
    expect(ics).toContain('EXDATE;VALUE=DATE:20261208');
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true);
    const long = toIcs([{ ...items[0], title: '很長的標題'.repeat(20) }], 0);
    expect(long.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  });
});
