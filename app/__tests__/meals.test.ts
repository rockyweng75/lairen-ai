import { applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { mealView } from '../src/data/meals';
import { mutations, type Mutation } from '../src/data/mutations';
import { candidates, mealReminderList, myNotifications, rulesOf } from '../src/data/notifications';
import { mealAsks, suggestionsFor } from '../src/data/suggest';
import { runSuggestAction } from '../src/data/suggestActions';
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
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu as Exclude<T, string>;
    },
  };
}
// 2026-12-01 週二
const TUE = '2026-12-01';
const at = (hhmm: string, date = TUE) => Date.parse(`${date}T${hhmm}:00+08:00`);
const mom = { id: 'mom', role: 'Admin' as const };
const dad = { id: 'dad', role: 'Member' as const };

function home() {
  const d = device();
  d.run({ label: '家', ops: [
    ...['inventory', 'plans'].map((k) => ({ entity: 'module', entityId: k, kind: 'create', fields: { key: k, isEnabled: true } })),
    { entity: 'member', entityId: 'mom', kind: 'create', fields: { displayName: '媽媽', role: 'Admin' } },
    { entity: 'member', entityId: 'dad', kind: 'create', fields: { displayName: '爸爸', role: 'Member' } },
    { entity: 'member', entityId: 'kid', kind: 'create', fields: { displayName: '哥哥', role: 'Member' } },
  ] } as Mutation);
  d.run(mutations.saveMealSettings(d.s, { cooks: ['mom'] }));
  return d;
}

describe('用餐確認（#80 ①）', () => {
  it('兩人回覆＋一人依習慣 → 掌廚看到人數；每人一筆、覆寫自己的；復原回到之前', () => {
    const d = home();
    d.run(mutations.replyMeal(d.s, { date: TUE, meal: 'Dinner', memberId: 'mom', status: 'Eat' }, at('09:00'), TUE, 'mom'));
    const first = d.run(mutations.replyMeal(d.s, { date: TUE, meal: 'Dinner', memberId: 'dad', status: 'Eat' }, at('09:00'), TUE, 'dad'));
    d.run(mutations.saveMealHabit(d.s, 'kid', [{ weekday: 2, meal: 'Dinner', status: 'Late', arriveAt: '20:30' }]));
    expect(mealView(d.s, TUE, 'Dinner')).toMatchObject({ eat: 2, late: 1, portions: 3, keepUntil: '20:30' });
    expect(first.undo.ops[0].kind).toBe('delete');

    const change = d.run(mutations.replyMeal(d.s, { date: TUE, meal: 'Dinner', memberId: 'dad', status: 'Skip' }, at('10:00'), TUE, 'dad'));
    expect(mealView(d.s, TUE, 'Dinner')).toMatchObject({ eat: 1, skip: 1 });
    d.run(change.undo);
    expect(mealView(d.s, TUE, 'Dinner').rows.find((r) => r.memberId === 'dad')?.status).toBe('Eat');
    expect(Object.keys(d.s.entities.mealCheck)).toHaveLength(2);
  });

  it('只能回覆自己的用餐（mutation 內驗證）', () => {
    const d = home();
    expect(mutations.replyMeal(d.s, { date: TUE, meal: 'Dinner', memberId: 'kid', status: 'Eat' }, at('09:00'), TUE, 'dad')).toBe('只能回覆自己的用餐');
    expect(mutations.replyMeal(d.s, { date: TUE, meal: 'Dinner', memberId: 'kid', status: 'Eat' }, at('09:00'), TUE, null)).toBe('只能回覆自己的用餐');
    expect(typeof mutations.replyMeal(d.s, { date: TUE, meal: 'Dinner', memberId: 'kid', status: 'Eat' }, at('09:00'), TUE, 'kid')).toBe('object');
  });

  it('晚到要有時間；過了那天不能回覆；截止後改變記 afterCutoff 並通知掌廚（不通知本人）', () => {
    const d = home();
    expect(mutations.replyMeal(d.s, { date: TUE, meal: 'Dinner', memberId: 'dad', status: 'Late' }, at('09:00'), TUE, 'dad')).toBe('請選擇晚到時間');
    expect(mutations.replyMeal(d.s, { date: '2026-11-30', meal: 'Dinner', memberId: 'dad', status: 'Eat' }, at('09:00'), TUE, 'dad')).toMatch(/不能再回覆/);
    d.run(mutations.replyMeal(d.s, { date: TUE, meal: 'Dinner', memberId: 'dad', status: 'Eat' }, at('09:00'), TUE, 'dad'));
    d.run(mutations.replyMeal(d.s, { date: TUE, meal: 'Dinner', memberId: 'dad', status: 'Late', arriveAt: '21:00', note: '加班' }, at('17:10'), TUE, 'dad'));
    const notes = candidates(d.s, rulesOf(d.s), TUE, '2026-12-01T17:20').filter((n) => n.key.startsWith('meal:chg:'));
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ title: '爸爸今晚改成晚到 21:00', owners: ['mom'] });
    // 爸爸自己看不到、媽媽（掌廚）看得到
    expect(myNotifications(d.s, dad, TUE, new Date(at('17:20')).toISOString()).some((n) => n.key.startsWith('meal:chg:'))).toBe(false);
    expect(myNotifications(d.s, mom, TUE, new Date(at('17:20')).toISOString()).some((n) => n.key.startsWith('meal:chg:'))).toBe(true);
  });

  it('截止前 30 分鐘提醒未回覆者（只給本人），回覆後消失', () => {
    const d = home();
    d.run(mutations.replyMeal(d.s, { date: TUE, meal: 'Dinner', memberId: 'mom', status: 'Eat' }, at('09:00'), TUE, 'mom'));
    const keys = mealReminderList(d.s, TUE, at('09:00')).filter((r) => r.key.includes(TUE)).map((r) => r.key).sort();
    expect(keys).toEqual([`meal:${TUE}:Dinner:dad`, `meal:${TUE}:Dinner:kid`]);
    const iso = new Date(at('15:40')).toISOString();
    expect(myNotifications(d.s, dad, TUE, iso).map((n) => n.key)).toContain(`meal:${TUE}:Dinner:dad`);
    expect(myNotifications(d.s, dad, TUE, iso).map((n) => n.key)).not.toContain(`meal:${TUE}:Dinner:kid`);
    d.run(mutations.replyMeal(d.s, { date: TUE, meal: 'Dinner', memberId: 'dad', status: 'Skip' }, at('15:41'), TUE, 'dad'));
    expect(myNotifications(d.s, dad, TUE, new Date(at('15:42')).toISOString()).map((n) => n.key)).not.toContain(`meal:${TUE}:Dinner:dad`);
  });

  it('主動提醒：今晚用餐未回 → 建議卡一鍵回覆，可復原', () => {
    const d = home();
    const now = at('11:00');
    expect(mealAsks(d.s, 'dad', now)).toHaveLength(1);
    const sg = suggestionsFor(d.s, dad, now).find((x) => x.source === `meal:${TUE}:Dinner`);
    expect(sg?.actions.map((a) => a.type)).toEqual(['mealEat', 'mealSkip']);
    let wrote: Mutation | null = null;
    const r = runSuggestAction(d.s, sg!, sg!.actions[0], 'dad', TUE, (m) => { wrote = m; d.run(m); });
    expect(typeof r === 'object' && r.kind === 'write' && r.message).toBe('已回覆今晚吃');
    expect(wrote).not.toBeNull();
    expect(mealAsks(d.s, 'dad', now)).toHaveLength(0);
    if (typeof r === 'object' && r.kind === 'write') d.run(r.undo);
    expect(mealAsks(d.s, 'dad', now)).toHaveLength(1);
    // 截止後不再建議
    expect(mealAsks(d.s, 'dad', at('16:00'))).toHaveLength(0);
  });

  it('設定驗證：至少一個餐別、截止時間格式；復原回到之前', () => {
    const d = home();
    expect(mutations.saveMealSettings(d.s, { meals: [] })).not.toBe('至少選一個要確認的餐別'); // 空值正規化為預設晚餐
    const m = d.run(mutations.saveMealSettings(d.s, { meals: ['Lunch', 'Dinner'], cutoff: '10:30' }));
    expect(mealReminderList(d.s, TUE, at('08:00')).some((r) => r.key.includes(':Lunch:'))).toBe(true);
    d.run(m.undo);
    expect(mealReminderList(d.s, TUE, at('08:00')).some((r) => r.key.includes(':Lunch:'))).toBe(false);
    expect(mutations.saveMealHabit(d.s, 'dad', [{ weekday: 2, meal: 'Dinner', status: 'Late' }])).toBe('請選擇晚到時間');
  });
});
