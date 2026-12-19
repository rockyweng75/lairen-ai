import { applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { mealRounds, mealStatsOn, mealView, roundReplies } from '../src/modules/plans/meals';
import { roundSummary } from '@home/shared';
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
    run<T extends Mutation | string>(mu: T, author = 'm'): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author } as Op));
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

describe('平日／假日餐別', () => {
  it('平日只統計晚餐、假日三餐：提醒與建議依當天；早餐截止 07:00 後不能當天未回覆提醒', () => {
    const d = home();
    d.run(mutations.saveMealSettings(d.s, { meals: ['Dinner'], holidayMeals: ['Breakfast', 'Lunch', 'Dinner'] }));
    const SAT = '2026-12-05';
    const sat = mealReminderList(d.s, SAT, at('05:00', SAT)).filter((r) => r.key.includes(SAT) && r.key.endsWith(':dad')).map((r) => r.key);
    expect(sat).toEqual([`meal:${SAT}:Breakfast:dad`, `meal:${SAT}:Lunch:dad`, `meal:${SAT}:Dinner:dad`]);
    const tue = mealReminderList(d.s, TUE, at('05:00')).filter((r) => r.key.includes(TUE) && r.key.endsWith(':dad')).map((r) => r.key);
    expect(tue).toEqual([`meal:${TUE}:Dinner:dad`]);
    expect(mealAsks(d.s, 'dad', at('08:00', SAT)).map((a) => a.meal)).toEqual(['Lunch', 'Dinner']);
    // 早餐截止後當天仍可改（記 afterCutoff）
    const m = d.run(mutations.replyMeal(d.s, { date: SAT, meal: 'Breakfast', memberId: 'dad', status: 'Skip' }, at('07:30', SAT), SAT, 'dad'));
    expect((m.ops[0] as unknown as { fields: { afterCutoff: boolean } }).fields.afterCutoff).toBe(true);
  });
  it('假日可以不統計；平日假日都不選回到預設', () => {
    const d = home();
    expect(typeof mutations.saveMealSettings(d.s, { meals: ['Dinner'], holidayMeals: [] })).toBe('object');
    // 都不選時正規化回預設（只有晚餐），不會整個關掉
    const m = d.run(mutations.saveMealSettings(d.s, { meals: [], holidayMeals: [] }));
    expect((m.ops[0] as unknown as { fields: { meals: string[]; holidayMeals: string[] } }).fields).toMatchObject({ meals: ['Dinner'], holidayMeals: ['Dinner'] });
  });
});

describe('臨時統計（飲料、宵夜）', () => {
  it('發起 → 家人回覆品項與份數 → 合併清單；只改自己的；截止後不能回覆；通知未回覆者', () => {
    const d = home();
    expect(mutations.createRound({ kind: 'Drink', title: '要訂飲料嗎？', date: TUE, deadline: '15:00' }, null)).toBe('請先加入家庭');
    expect(mutations.createRound({ kind: 'Drink', title: '要訂飲料嗎？', date: TUE, deadline: '13:00' }, 'mom', at('14:00'))).toBe('截止時間已經過了');
    const c = d.run(mutations.createRound({ kind: 'Drink', title: '要訂飲料嗎？', date: TUE, deadline: '15:00', note: '五十嵐' }, 'mom', at('14:00')), 'mom');
    const id = c.roundId;
    d.run(mutations.replyRound(d.s, { roundId: id, want: true, item: '珍奶半糖少冰', qty: 2 }, at('14:05'), TUE, 'dad'));
    const r2 = d.run(mutations.replyRound(d.s, { roundId: id, want: true, item: '珍奶半糖少冰' }, at('14:06'), TUE, 'kid'));
    expect(mutations.replyRound(d.s, { roundId: id, want: true, qty: 0 }, at('14:07'), TUE, 'mom')).toContain('份數');
    const sum = roundSummary(id, ['mom', 'dad', 'kid'], roundReplies(d.s));
    expect(sum).toMatchObject({ want: 2, total: 3, pending: 1 });
    expect(sum.lines[0]).toMatchObject({ item: '珍奶半糖少冰', qty: 3 });
    // 媽媽是發起人，不通知；未回覆的只有媽媽 → 沒有通知對象
    const iso = (h: string) => new Date(at(h)).toISOString();
    expect(myNotifications(d.s, { id: 'kid', role: 'Member' as const }, TUE, iso('14:10')).some((n) => n.key === `round:${id}`)).toBe(false);
    d.run(r2.undo);
    expect(myNotifications(d.s, { id: 'kid', role: 'Member' as const }, TUE, iso('14:10')).find((x) => x.key === `round:${id}`)?.title).toBe('媽媽：要訂飲料嗎？');
    expect(myNotifications(d.s, dad, TUE, iso('14:10')).some((x) => x.key === `round:${id}`)).toBe(false);
    expect(mutations.replyRound(d.s, { roundId: id, want: false }, at('15:00'), TUE, 'kid')).toContain('截止');
    expect(myNotifications(d.s, { id: 'kid', role: 'Member' as const }, TUE, iso('15:01')).some((x) => x.key === `round:${id}`)).toBe(false);
  });
  it('只有發起人或管理者能結束、刪除；刪除可復原', () => {
    const d = home();
    const { roundId } = d.run(mutations.createRound({ kind: 'Snack', title: '誰要吃宵夜？', date: TUE, deadline: '22:00' }, 'dad', at('20:00')), 'dad');
    expect(mutations.closeRound(d.s, roundId, true, { id: 'kid', role: 'Member' })).toContain('發起人');
    d.run(mutations.closeRound(d.s, roundId, true, dad));
    expect(mutations.replyRound(d.s, { roundId, want: true }, at('20:10'), TUE, 'kid')).toContain('截止');
    d.run(mutations.closeRound(d.s, roundId, false, mom));
    expect(typeof mutations.replyRound(d.s, { roundId, want: true }, at('20:11'), TUE, 'kid')).toBe('object');
    d.run(mutations.deleteRound(d.s, roundId, mom));
    expect(mealRounds(d.s)).toHaveLength(0);
    d.run(mutations.restoreRound(roundId));
    expect(mealRounds(d.s)).toHaveLength(1);
  });
});

describe('用餐統計預設開關：還沒有成員加入時不開', () => {
  const solo = () => {
    const d = device();
    d.run({ label: '家', ops: [
      { entity: 'module', entityId: 'plans', kind: 'create', fields: { key: 'plans', isEnabled: true } },
      { entity: 'member', entityId: 'mom', kind: 'create', fields: { displayName: '媽媽', role: 'Admin' } },
    ] } as Mutation);
    return d;
  };
  it('只有自己：不統計、不提醒、不出建議；家人加入後自動開啟', () => {
    const d = solo();
    expect(mealStatsOn(d.s)).toBe(false);
    expect(mealReminderList(d.s, TUE, at('15:40'))).toEqual([]);
    expect(mealAsks(d.s, 'mom', at('09:00'))).toEqual([]);
    d.run({ label: '加入', ops: [{ entity: 'member', entityId: 'dad', kind: 'create', fields: { displayName: '爸爸', role: 'Member' } }] } as Mutation);
    expect(mealStatsOn(d.s)).toBe(true);
    expect(mealAsks(d.s, 'mom', at('09:00')).length).toBeGreaterThan(0);
  });
  it('管理者設定優先：一人也可開啟、多人也可關閉，可復原', () => {
    const d = solo();
    const on = d.run(mutations.saveMealSettings(d.s, { enabled: true }));
    expect(mealStatsOn(d.s)).toBe(true);
    d.run(on.undo);
    expect(mealStatsOn(d.s)).toBe(false);
    const h = home();
    expect(mealStatsOn(h.s)).toBe(true);
    h.run(mutations.saveMealSettings(h.s, { enabled: false }));
    expect(mealStatsOn(h.s)).toBe(false);
    expect(mealReminderList(h.s, TUE, at('15:40'))).toEqual([]);
    // 改其他設定不動開關
    h.run(mutations.saveMealSettings(h.s, { cutoff: '17:00' }));
    expect(mealStatsOn(h.s)).toBe(false);
  });
});
