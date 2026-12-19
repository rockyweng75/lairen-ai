import { applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { goalViews, itemsInRange, todoViews } from '../src/modules/plans/data';
import { entryViews, monthSummary } from '../src/modules/ledger/data';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';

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
      (mu as Mutation).ops.forEach((d, i) => applyOp(m, { ...d, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu as Exclude<T, string>;
    },
  };
}
const base = { kind: 'Todo' as const, title: '繳電費', startDate: '2026-11-05', endDate: null, allDay: true, startTime: null, repeat: 'Monthly' as const, remind: 'None' as const, assignees: [] as string[] };

describe('家庭計劃', () => {
  it('重複待辦逐次完成，下一次自動出現；取消完成可復原', () => {
    const d = device();
    const { ids } = d.run(mutations.savePlan(null, base));
    expect(todoViews(d.s, null, '2026-11-13')[0]).toMatchObject({ due: '2026-11-05', group: 'overdue' });
    d.run(mutations.completeTodo(ids!.id, '2026-11-05', 'm'));
    expect(todoViews(d.s, null, '2026-11-13')[0]).toMatchObject({ due: '2026-12-05', group: 'later' });
    d.run(mutations.uncompleteTodo(ids!.id, '2026-11-05'));
    expect(todoViews(d.s, null, '2026-11-13')[0].due).toBe('2026-11-05');
  });

  it('只刪這一次不影響其他重複；延到明天建立一次性待辦', () => {
    const d = device();
    const { ids } = d.run(mutations.savePlan(null, { ...base, kind: 'Event', title: '倒垃圾', repeat: 'Weekly', startDate: '2026-11-02' }));
    d.run(mutations.skipOccurrence(ids!.id, '2026-11-09'));
    const dates = itemsInRange(d.s, '2026-11-01', '2026-11-30', null).map((x) => x.date);
    expect(dates).toEqual(['2026-11-02', '2026-11-16', '2026-11-23', '2026-11-30']);

    const todo = d.run(mutations.savePlan(null, base));
    const ev = { id: todo.ids!.id, ...base };
    d.run(mutations.postponeTodo(ev, '2026-11-05', '2026-11-13'));
    const titles = todoViews(d.s, null, '2026-11-13').map((v) => `${v.event.title}@${v.due}`);
    expect(titles).toContain('繳電費@2026-11-14');
    expect(titles).toContain('繳電費@2026-12-05');
  });

  it('驗證：結束日不可早於開始日', () => {
    expect(typeof mutations.savePlan(null, { ...base, kind: 'Event', repeat: 'None', endDate: '2026-11-01' })).toBe('string');
  });

  it('存入目標寫入家計簿轉帳（不算支出），復原一起撤銷；刪除目標轉為未分配', () => {
    const d = device();
    const g = d.run(mutations.saveGoal(null, { name: '旅行', targetAmount: 60000, targetDate: '2027-06-30', color: 'plans', startDate: '2026-11-01' }));
    const dep = d.run(mutations.deposit({ id: g.ids!.id, name: '旅行' }, 10000, '2026-11-13', 'm'));
    expect(goalViews(d.s, '2026-11-13').goals[0].saved).toBe(10000);
    const entries = entryViews(d.s, 'm', () => null).filter((e) => e.date.startsWith('2026-11'));
    expect(entries[0]).toMatchObject({ type: 'Transfer', category: 'savings', amount: 10000 });
    expect(monthSummary(entryViews(d.s, 'm', () => null), '2026-11').expense).toBe(0);

    d.run(mutations.deleteGoal(g.ids!.id));
    expect(goalViews(d.s, '2026-11-13')).toMatchObject({ goals: [], unassigned: 10000 });
    d.run(mutations.restoreGoal(g.ids!.id));
    d.run(mutations.undoDeposit(dep.ids!.id, dep.ids!.entryId));
    expect(goalViews(d.s, '2026-11-13').goals[0].saved).toBe(0);
    expect(entryViews(d.s, 'm', () => null)).toHaveLength(0);
  });

  it('目標金額需大於 0、目標日需晚於今天', () => {
    expect(mutations.saveGoal(null, { name: 'x', targetAmount: 0, targetDate: '2027-01-01', color: 'plans', startDate: '2026-11-13' })).toBe('目標金額需大於 0');
    expect(mutations.saveGoal(null, { name: 'x', targetAmount: 1, targetDate: '2026-11-13', color: 'plans', startDate: '2026-11-13' })).toBe('目標日需晚於今天');
  });
});
