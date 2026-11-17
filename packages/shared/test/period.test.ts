import { describe, expect, it } from 'vitest';
import { dayTitle, filterByPeriod, groupByDay, groupByMonth, monthTitle, periodRange, periodText, taipeiDay, weekdayOf } from '../src';

describe('日期標題', () => {
  it('今天、昨天、M/D（週）；不同年加年份', () => {
    expect(dayTitle('2026-11-17', '2026-11-17')).toBe('今天・11/17（二）');
    expect(dayTitle('2026-11-16', '2026-11-17')).toBe('昨天・11/16（一）');
    expect(dayTitle('2026-11-12', '2026-11-17')).toBe('11/12（四）');
    expect(dayTitle('2025-12-31', '2026-01-01')).toBe('昨天・2025/12/31（三）');
    expect(monthTitle('2026-01')).toBe('2026 年 1 月');
    expect(weekdayOf('2026-11-15')).toBe(0);
  });
  it('台北時區：UTC 16:00 以後算隔天', () => {
    expect(taipeiDay('2026-11-30T15:59:00Z')).toBe('2026-11-30');
    expect(taipeiDay('2026-11-30T16:00:00Z')).toBe('2026-12-01');
  });
});

describe('分組', () => {
  const rows = [
    { d: '2026-01-02', amt: 100 }, { d: '2026-01-02', amt: null }, { d: '2026-01-01', amt: 50 },
    { d: '2025-12-31', amt: 30 }, { d: '2025-12-01', amt: 20 }, { d: '2025-11-30', amt: 10 },
  ];
  it('跨月、跨年：月份標題附筆數與金額（null 不計），月內再依日期', () => {
    const g = groupByMonth(rows, '2026-01-02', (r) => r.d, (r) => r.amt);
    expect(g.map((m) => [m.label, m.count, m.total])).toEqual([['2026 年 1 月', 3, 150], ['2025 年 12 月', 2, 50], ['2025 年 11 月', 1, 10]]);
    expect(g[0].days.map((d) => [d.label, d.rows.length])).toEqual([['今天・1/2（五）', 2], ['昨天・1/1（四）', 1]]);
    expect(g[1].days.map((d) => d.label)).toEqual(['2025/12/31（三）', '2025/12/1（一）']);
  });
  it('只依日期', () => {
    expect(groupByDay(rows.slice(0, 3), '2026-01-02', (r) => r.d).map((d) => d.rows.length)).toEqual([2, 1]);
  });
});

describe('期間', () => {
  it('本週從週一算起（週日屬於前一週）', () => {
    expect(periodRange({ kind: 'week' }, '2026-11-17')).toEqual({ from: '2026-11-16', to: '2026-11-22' });
    expect(periodRange({ kind: 'week' }, '2026-11-16')).toEqual({ from: '2026-11-16', to: '2026-11-22' });
    expect(periodRange({ kind: 'week' }, '2026-11-22')).toEqual({ from: '2026-11-16', to: '2026-11-22' });
    // 跨年的一週
    expect(periodRange({ kind: 'week' }, '2027-01-01')).toEqual({ from: '2026-12-28', to: '2027-01-03' });
  });
  it('本月、上個月（跨年、閏年二月）', () => {
    expect(periodRange({ kind: 'month' }, '2026-11-17')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(periodRange({ kind: 'lastMonth' }, '2026-01-10')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(periodRange({ kind: 'lastMonth' }, '2028-03-05')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodRange({ kind: 'month' }, '2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
  it('自訂期間：起訖顛倒時自動對調；全部不限', () => {
    expect(periodRange({ kind: 'custom', from: '2026-11-10', to: '2026-11-01' }, '2026-11-17')).toEqual({ from: '2026-11-01', to: '2026-11-10' });
    expect(periodRange({ kind: 'all' }, '2026-11-17')).toEqual({ from: null, to: null });
  });
  it('篩選與說明文字', () => {
    const list = ['2026-11-17', '2026-11-01', '2026-10-31', '2025-11-17'];
    expect(filterByPeriod(list, { kind: 'month' }, '2026-11-17', (d) => d)).toEqual(['2026-11-17', '2026-11-01']);
    expect(filterByPeriod(list, { kind: 'lastMonth' }, '2026-11-17', (d) => d)).toEqual(['2026-10-31']);
    expect(filterByPeriod(list, { kind: 'custom', from: '2025-01-01', to: '2025-12-31' }, '2026-11-17', (d) => d)).toEqual(['2025-11-17']);
    expect(periodText({ kind: 'month' }, '2026-11-17')).toBe('11/1–11/30');
    expect(periodText({ kind: 'custom', from: '2025-12-20', to: '2026-01-05' }, '2026-11-17')).toBe('2025/12/20–1/5');
  });
});
