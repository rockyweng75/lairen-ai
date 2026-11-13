import { describe, expect, it } from 'vitest';
import { currentTodoOccurrence, goalStatus, nthOccurrence, occurrencesInRange, todoGroup, validatePlan, visibleTo, type PlanEventLike } from '../src';

const ev = (p: Partial<PlanEventLike>): PlanEventLike => ({ id: 'e', kind: 'Event', title: 'x', startDate: '2026-01-31', endDate: null, allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: [], ...p });

describe('重複規則', () => {
  it('每月遇到沒有的日子取月底；閏年 2/29 每年取 2/28；每週', () => {
    expect(nthOccurrence('2026-01-31', 'Monthly', 1)).toBe('2026-02-28');
    expect(nthOccurrence('2026-01-31', 'Monthly', 2)).toBe('2026-03-31');
    expect(nthOccurrence('2028-02-29', 'Yearly', 1)).toBe('2029-02-28');
    expect(nthOccurrence('2026-11-13', 'Weekly', 2)).toBe('2026-11-27');
    expect(nthOccurrence('2026-11-30', 'Monthly', 1)).toBe('2026-12-30');
  });
  it('區間內出現、單次刪除、多天行程每天都標示', () => {
    const weekly = ev({ startDate: '2026-11-02', repeat: 'Weekly' });
    expect(occurrencesInRange(weekly, '2026-11-01', '2026-11-30', new Set(['2026-11-16'])).map((o) => o.date)).toEqual(['2026-11-02', '2026-11-09', '2026-11-23', '2026-11-30']);
    const trip = ev({ startDate: '2026-11-20', endDate: '2026-11-22' });
    expect(occurrencesInRange(trip, '2026-11-21', '2026-11-30').map((o) => o.date)).toEqual(['2026-11-21', '2026-11-22']);
  });
  it('驗證：多天不可重複、結束日不可早於開始', () => {
    expect(validatePlan({ title: 'a', startDate: '2026-11-20', endDate: '2026-11-22', repeat: 'Weekly', allDay: true, startTime: null })).toMatch('多天');
    expect(validatePlan({ title: 'a', startDate: '2026-11-20', endDate: '2026-11-19', repeat: 'None', allDay: true, startTime: null })).toMatch('結束日');
    expect(validatePlan({ title: ' ', startDate: '2026-11-20', endDate: null, repeat: 'None', allDay: true, startTime: null })).toMatch('標題');
  });
  it('成員篩選：他的＋全家的', () => {
    expect(visibleTo({ assignees: [] }, 'm1')).toBe(true);
    expect(visibleTo({ assignees: ['m2'] }, 'm1')).toBe(false);
    expect(visibleTo({ assignees: ['m1', 'm2'] }, 'm1')).toBe(true);
  });
});

describe('待辦', () => {
  it('重複待辦逐次完成；分組', () => {
    const t = ev({ kind: 'Todo', startDate: '2026-11-10', repeat: 'Weekly' });
    expect(currentTodoOccurrence(t, new Set(), new Set())).toBe('2026-11-10');
    expect(currentTodoOccurrence(t, new Set(['2026-11-10']), new Set())).toBe('2026-11-17');
    expect(currentTodoOccurrence(ev({ kind: 'Todo', startDate: '2026-11-10' }), new Set(['2026-11-10']), new Set())).toBeNull();
    expect(todoGroup('2026-11-12', '2026-11-13')).toBe('overdue');
    expect(todoGroup('2026-11-13', '2026-11-13')).toBe('today');
    expect(todoGroup('2026-11-20', '2026-11-13')).toBe('week');
    expect(todoGroup('2026-11-21', '2026-11-13')).toBe('later');
    expect(todoGroup(null, '2026-11-13')).toBe('done');
  });
});

describe('儲蓄目標', () => {
  it('每月需存與落後', () => {
    const g = { targetAmount: 60000, startDate: '2026-01-01', targetDate: '2026-12-31' };
    const s = goalStatus(g, 20000, '2026-07-01');
    expect(s.monthly).toBe(Math.ceil(40000 / 5));
    expect(s.behind).toBe(true); // 進度 33% < 時間 50% × 0.9
    expect(goalStatus(g, 30000, '2026-07-01').behind).toBe(false);
    expect(goalStatus(g, 60000, '2026-07-01')).toMatchObject({ done: true, monthly: 0 });
  });
});
