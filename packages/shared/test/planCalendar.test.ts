import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cellEntries, compareEntries, createLifeFetcher, dayInfo, fetchSuspension, layoutWeek, listRange, memoryLifeStore, monthGrid, monthLongHolidays, officeCalendar,
  parseCalendarCsv, refreshCalendar, suspensionDates, type CalEntry, type CalendarDay, type LifeFetch, type Suspension,
} from '../src';

const fx = (n: string) => readFileSync(join(__dirname, 'fixtures/life', n), 'utf8');
const ms = (s: string) => Date.parse(`${s}:00+08:00`);
const e = (key: string, start: string, end = start, x: Partial<CalEntry> = {}): CalEntry => ({ key, title: key, start, end, allDay: true, time: null, done: false, tone: 'event', ...x });

describe('月曆格子：排序與 +N', () => {
  it('未完成在前、多天在前、整天在前、依時間', () => {
    const list = [
      e('晚餐', '2026-12-02', '2026-12-02', { allDay: false, time: '18:00' }),
      e('已完成', '2026-12-02', '2026-12-02', { done: true }),
      e('旅行', '2026-12-01', '2026-12-03'),
      e('早會', '2026-12-02', '2026-12-02', { allDay: false, time: '09:00' }),
      e('整天', '2026-12-02'),
    ];
    expect([...list].sort(compareEntries).map((x) => x.key)).toEqual(['旅行', '整天', '早會', '晚餐', '已完成']);
  });
  it('每格最多 2 筆，其餘 +N；沒有項目 +0', () => {
    const list = [e('a', '2026-12-02'), e('b', '2026-12-02'), e('c', '2026-12-02'), e('d', '2026-12-02', '2026-12-02', { done: true }), e('x', '2026-12-03')];
    const c = cellEntries(list, '2026-12-02');
    expect(c.shown.map((x) => x.key)).toEqual(['a', 'b']);
    expect(c.more).toBe(2);
    expect(cellEntries(list, '2026-12-04')).toEqual({ shown: [], more: 0 });
    expect(cellEntries(list, '2026-12-02', 5).more).toBe(0);
  });
});

describe('月曆格子：跨格色條', () => {
  const grid = monthGrid('2026-12');
  it('6 週、從星期日開始', () => {
    expect(grid).toHaveLength(6);
    expect(grid[0][0]).toBe('2026-11-29');
    expect(grid[0][2]).toBe('2026-12-01');
    expect(grid[5][6]).toBe('2027-01-09');
  });
  it('同週連續畫一條；跨週切段並標示前後延續', () => {
    const trip = e('旅行', '2026-12-04', '2026-12-08');
    const w1 = layoutWeek(grid[0], [trip]);
    expect(w1.segments).toEqual([expect.objectContaining({ col: 5, span: 2, lane: 0, continuesBefore: false, continuesAfter: true })]);
    const w2 = layoutWeek(grid[1], [trip]);
    expect(w2.segments).toEqual([expect.objectContaining({ col: 0, span: 3, lane: 0, continuesBefore: true, continuesAfter: false })]);
  });
  it('單天項目填空位；放不下的計入該格 +N', () => {
    const w = layoutWeek(grid[1], [e('旅行', '2026-12-07', '2026-12-09'), e('牙醫', '2026-12-08'), e('繳費', '2026-12-08'), e('倒垃圾', '2026-12-10')]);
    const at = (k: string) => w.segments.find((s) => s.entry.key === k);
    expect(at('旅行')).toMatchObject({ col: 1, span: 3, lane: 0 });
    expect(at('倒垃圾')).toMatchObject({ col: 4, lane: 0 });
    expect(w.segments.filter((s) => s.col === 2).map((s) => s.entry.key)).toEqual(['牙醫']);
    expect(w.more).toEqual([0, 0, 1, 0, 0, 0, 0]);
  });
  it('清單範圍：本月 1 號到月底後 30 天', () => {
    expect(listRange('2026-11')).toEqual({ from: '2026-11-01', to: '2026-12-30' });
    expect(listRange('2026-12')).toEqual({ from: '2026-12-01', to: '2027-01-30' });
  });
});

describe('假日判斷（人事行政總處辦公日曆）', () => {
  const days = parseCalendarCsv(fx('dgpa-calendar-115.csv'));
  const cal = officeCalendar(days);
  it('週末、國定假日、補假、補班', () => {
    expect(dayInfo('2026-10-10', cal)).toEqual({ off: true, makeup: false, name: '國慶日', known: true });
    expect(dayInfo('2026-10-09', cal)).toEqual({ off: true, makeup: false, name: '國慶日補假', known: true });
    expect(dayInfo('2026-11-28', cal)).toEqual({ off: true, makeup: false, name: null, known: true });
    expect(dayInfo('2026-11-25', cal)).toEqual({ off: false, makeup: false, name: null, known: true });
    // 補班：週六要上班，不套假日色、不當假日名稱
    expect(dayInfo('2026-02-07', cal)).toEqual({ off: false, makeup: true, name: null, known: true });
  });
  it('彈性放假（調整放假）：平日也放假、顯示名稱', () => {
    const flex: CalendarDay[] = [
      { date: '2027-02-05', holiday: true, note: '調整放假' },
      { date: '2027-02-06', holiday: true, note: '' },
      { date: '2027-01-30', holiday: false, note: '補行上班' },
    ];
    const c = officeCalendar(flex);
    expect(dayInfo('2027-02-05', c)).toMatchObject({ off: true, name: '調整放假' });
    expect(dayInfo('2027-01-30', c)).toMatchObject({ off: false, makeup: true, name: null });
  });
  it('沒有資料的年度：只把週末當假日、標示未更新', () => {
    expect(dayInfo('2027-01-02', cal)).toEqual({ off: true, makeup: false, name: null, known: false });
    expect(dayInfo('2027-01-04', cal)).toEqual({ off: false, makeup: false, name: null, known: false });
    expect(dayInfo('2026-10-10', null)).toEqual({ off: true, makeup: false, name: null, known: false });
  });
  it('連假提示（≥ 3 天、與該月重疊）', () => {
    expect(monthLongHolidays(days, '2026-12')).toEqual(['12/25–12/27 行憲紀念日 連假 3 天']);
    expect(monthLongHolidays(days, '2026-11')).toEqual([]);
  });
});

describe('停班停課標在哪天', () => {
  const s = (text: string, updatedAt: string | null = '2026/11/25 10:30'): Suspension => ({ active: true, updatedAt, entries: [{ county: '臺北市', text, status: 'stop' }] });
  it('今天、明天、舊公告不標', () => {
    expect(suspensionDates(s('今天停止上班、停止上課'), '2026-11-25')).toEqual(['2026-11-25']);
    expect(suspensionDates(s('明天停止上班、停止上課'), '2026-11-25')).toEqual(['2026-11-26']);
    expect(suspensionDates(s('今天停止上班，明日停止上課'), '2026-11-25')).toEqual(['2026-11-25', '2026-11-26']);
    expect(suspensionDates(s('停止上班', '2026/11/01 10:00'), '2026-11-25')).toEqual([]);
    expect(suspensionDates(s('停止上班', null), '2026-11-25')).toEqual(['2026-11-25']);
    expect(suspensionDates({ active: false, updatedAt: null, entries: [] }, '2026-11-25')).toEqual([]);
    expect(suspensionDates(null, '2026-11-25')).toEqual([]);
  });
});

describe('不開生活資訊仍會抓辦公日曆', () => {
  function setup() {
    const counts: Record<string, number> = {};
    let now = ms('2026-01-01T08:00');
    const fetch: LifeFetch = async (url) => {
      const k = url.includes('data.gov.tw') ? 'meta' : url.includes('FileConversion') ? 'csv' : 'other';
      counts[k] = (counts[k] ?? 0) + 1;
      return { status: 200, headers: { get: () => null }, text: async () => (k === 'meta' ? fx('datagov-14718.json') : k === 'csv' ? fx('dgpa-calendar-115.csv') : '') };
    };
    const store = memoryLifeStore();
    const f = createLifeFetcher({ fetch, store, now: () => now, enabled: () => false, alwaysOn: ['calendar'] });
    return { f, counts, store, setNow: (v: number) => { now = v; } };
  }
  it('模組停用：其他來源不查，日曆照抓；整年每天開 App，每年度嘗試 ≤ 2 次', async () => {
    const { f, counts, store, setNow } = setup();
    for (let d = 0; d < 365; d++) {
      const t = ms('2026-01-01T08:00') + d * 86400_000;
      setNow(t);
      await refreshCalendar(f, t);
      await fetchSuspension(f);
    }
    expect(counts.other ?? 0).toBe(0);
    expect(counts.csv).toBe(1); // 2026 一次成功，快取到年底
    const log = JSON.parse(store.data.get('life.cache.calendar.log')!).data as { attempts: Record<string, number[]> };
    expect(log.attempts['2026']).toHaveLength(1);
    expect(log.attempts['2027'].length).toBeLessThanOrEqual(2); // 資料集還沒有 116 年：11 月起最多補抓 2 次
    expect(counts.meta).toBeLessThanOrEqual(3);
  });
  it('同時觸發（月曆與生活資訊）只算一次嘗試', async () => {
    const { f, counts, store } = setup();
    await Promise.all([refreshCalendar(f, ms('2026-01-01T08:00')), refreshCalendar(f, ms('2026-01-01T08:00'))]);
    expect(counts.csv).toBe(1);
    const log = JSON.parse(store.data.get('life.cache.calendar.log')!).data as { attempts: Record<string, number[]> };
    expect(log.attempts['2026']).toHaveLength(1);
  });
});
