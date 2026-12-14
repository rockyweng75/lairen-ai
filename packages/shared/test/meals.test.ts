import { describe, expect, it } from 'vitest';
import { allMeals, cookLine, currentMeal, cutoffOf, DEFAULT_MEAL_SETTINGS, mealsOn, roundNotices, roundOpen, roundOrderText, roundSummary, validateMealSettings, validateRound, validateRoundReply, mealChangeNotices, mealReminders, mealReplyState, mealSummary, mealStatsEnabled, normalizeMealSettings, validateHabit, validateMealReply, type MealCheckLike, type MealHabitLike } from '../src';

// 2026-12-01 是週二
const TUE = '2026-12-01';
const at = (date: string, hhmm: string) => Date.parse(`${date}T${hhmm}:00+08:00`);
const members = ['dad', 'mom', 'kid', 'grandma'];

describe('用餐人數', () => {
  it('回覆優先，沒回覆依習慣，晚到計入份量並算出留到幾點', () => {
    const checks: MealCheckLike[] = [
      { date: TUE, meal: 'Dinner', memberId: 'dad', status: 'Eat' },
      { date: TUE, meal: 'Dinner', memberId: 'mom', status: 'Late', arriveAt: '19:30' },
      { date: TUE, meal: 'Lunch', memberId: 'kid', status: 'Skip' },
    ];
    const habits: MealHabitLike[] = [{ memberId: 'kid', rules: [{ weekday: 2, meal: 'Dinner', status: 'Late', arriveAt: '20:30' }] }];
    const s = mealSummary(TUE, 'Dinner', members, checks, habits, { useHabits: true });
    expect(s).toMatchObject({ eat: 1, late: 2, skip: 0, pending: 1, portions: 3, keepUntil: '20:30' });
    expect(s.rows.find((r) => r.memberId === 'kid')).toMatchObject({ source: 'habit', status: 'Late' });
    expect(cookLine(s)).toBe('準備 3 人份、2 份留到 20:30、1 人未回覆');
  });

  it('關閉「依習慣」時，沒回覆的人不計入', () => {
    const habits: MealHabitLike[] = [{ memberId: 'kid', rules: [{ weekday: 2, meal: 'Dinner', status: 'Eat' }] }];
    const s = mealSummary(TUE, 'Dinner', members, [], habits, { useHabits: false });
    expect(s).toMatchObject({ portions: 0, pending: 4 });
  });

  it('習慣只套用在同一個星期幾與餐別', () => {
    const habits: MealHabitLike[] = [{ memberId: 'kid', rules: [{ weekday: 4, meal: 'Dinner', status: 'Skip' }] }];
    expect(mealSummary(TUE, 'Dinner', ['kid'], [], habits, { useHabits: true }).pending).toBe(1);
    expect(mealSummary('2026-12-03', 'Dinner', ['kid'], [], habits, { useHabits: true }).skip).toBe(1);
  });

  it('驗證：晚到要有時間；同一天同一餐只能一個習慣', () => {
    expect(validateMealReply({ status: 'Late', arriveAt: null })).toBe('請選擇晚到時間');
    expect(validateMealReply({ status: 'Late', arriveAt: '20:30' })).toBeNull();
    expect(validateHabit([{ weekday: 2, meal: 'Dinner', status: 'Eat' }, { weekday: 2, meal: 'Dinner', status: 'Skip' }])).toMatch(/只能設定一個/);
  });
});

describe('截止後回覆規則', () => {
  it('截止前 open、截止後當天 afterCutoff、過了那天 closed、之後的日子 open', () => {
    const st = { cutoff: '16:00' };
    expect(mealReplyState(TUE, st, at(TUE, '15:59'), TUE)).toBe('open');
    expect(mealReplyState(TUE, st, at(TUE, '16:00'), TUE)).toBe('afterCutoff');
    expect(mealReplyState('2026-11-30', st, at(TUE, '10:00'), TUE)).toBe('closed');
    expect(mealReplyState('2026-12-02', st, at(TUE, '18:00'), TUE)).toBe('open');
  });

  it('截止後改變回覆通知掌廚者（不通知自己）', () => {
    const settings = { ...DEFAULT_MEAL_SETTINGS, cooks: ['mom', 'dad'] };
    const checks: MealCheckLike[] = [
      { date: TUE, meal: 'Dinner', memberId: 'dad', status: 'Skip', afterCutoff: true, repliedAt: at(TUE, '17:10') },
      { date: TUE, meal: 'Dinner', memberId: 'kid', status: 'Eat', afterCutoff: false },
    ];
    const n = mealChangeNotices({ today: TUE, settings, checks, name: (id) => ({ dad: '爸爸' }[id] ?? id) });
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ title: '爸爸今晚改成不吃', owners: ['mom'] });
    expect(mealChangeNotices({ today: TUE, settings: DEFAULT_MEAL_SETTINGS, checks, name: String })).toHaveLength(0);
  });
});

describe('提醒與設定', () => {
  it('截止前 30 分鐘提醒未回覆者，已回覆或依習慣的不提醒，截止後不排', () => {
    const settings = DEFAULT_MEAL_SETTINGS;
    const checks: MealCheckLike[] = [{ date: TUE, meal: 'Dinner', memberId: 'dad', status: 'Eat' }];
    const habits: MealHabitLike[] = [{ memberId: 'mom', rules: [{ weekday: 2, meal: 'Dinner', status: 'Eat' }] }];
    const list = mealReminders({ today: TUE, settings, memberIds: ['dad', 'mom', 'kid'], checks, habits, nowMs: at(TUE, '09:00'), days: 1 });
    expect(list.map((r) => r.key)).toEqual([`meal:${TUE}:Dinner:kid`]);
    expect(list[0].at).toBe(at(TUE, '15:30'));
    expect(list[0].title).toBe('今晚在家吃嗎？');
    expect(mealReminders({ today: TUE, settings, memberIds: ['kid'], checks: [], habits: [], nowMs: at(TUE, '16:01'), days: 1 })).toHaveLength(0);
  });

  it('設定正規化與現在的餐別', () => {
    expect(normalizeMealSettings(null)).toEqual(DEFAULT_MEAL_SETTINGS);
    expect(normalizeMealSettings({ enabled: false }).enabled).toBe(false);
    expect(normalizeMealSettings({ enabled: 'x' as never }).enabled).toBeNull();
    expect([mealStatsEnabled({ enabled: null }, 1), mealStatsEnabled({ enabled: null }, 2), mealStatsEnabled({ enabled: true }, 1), mealStatsEnabled({ enabled: false }, 3)]).toEqual([false, true, true, false]);
    expect(normalizeMealSettings({ meals: [], cutoff: '25:00' })).toMatchObject({ meals: ['Dinner'], cutoff: '16:00' });
    const both = { meals: ['Lunch', 'Dinner'] as const, holidayMeals: ['Lunch', 'Dinner'] as const };
    expect(currentMeal({ meals: [...both.meals], holidayMeals: [...both.holidayMeals] }, at(TUE, '11:00'), TUE)).toBe('Lunch');
    expect(currentMeal({ meals: [...both.meals], holidayMeals: [...both.holidayMeals] }, at(TUE, '15:00'), TUE)).toBe('Dinner');
  });
});

describe('平日／假日餐別', () => {
  const SAT = '2026-12-05';
  const st = normalizeMealSettings({ meals: ['Dinner'], holidayMeals: ['Breakfast', 'Lunch', 'Dinner'] });
  it('舊資料沒有假日設定時沿用平日；平日假日都空才回到預設', () => {
    expect(normalizeMealSettings({ meals: ['Lunch', 'Dinner'] }).holidayMeals).toEqual(['Lunch', 'Dinner']);
    expect(normalizeMealSettings({ meals: ['Dinner'], holidayMeals: [] }).holidayMeals).toEqual([]);
    expect(normalizeMealSettings({ meals: [], holidayMeals: [] })).toMatchObject({ meals: ['Dinner'], holidayMeals: ['Dinner'] });
    expect(validateMealSettings({ ...st, meals: [], holidayMeals: [] })).toContain('至少');
    expect(validateMealSettings({ ...st, cutoffs: { Breakfast: '7點' } })).toContain('早餐');
  });
  it('平日只統計晚餐、假日三餐；各餐截止時間', () => {
    expect(mealsOn(st, false)).toEqual(['Dinner']);
    expect(mealsOn(st, true)).toEqual(['Breakfast', 'Lunch', 'Dinner']);
    expect(allMeals(st)).toEqual(['Breakfast', 'Lunch', 'Dinner']);
    expect(currentMeal(st, at(SAT, '08:00'), SAT)).toBe('Breakfast');
    expect(currentMeal(st, at(TUE, '08:00'), TUE)).toBe('Dinner');
    // 國定假日由呼叫端傳 off
    expect(currentMeal(st, at(TUE, '08:00'), TUE, true)).toBe('Breakfast');
    expect(currentMeal({ meals: ['Dinner'], holidayMeals: [] }, at(SAT, '08:00'), SAT)).toBeNull();
    expect(cutoffOf(st, 'Breakfast')).toBe('07:00');
    expect(cutoffOf(st, 'Lunch')).toBe('10:30');
    expect(cutoffOf({ ...st, cutoffs: { Lunch: '11:00' } }, 'Lunch')).toBe('11:00');
    expect(cutoffOf(st, 'Dinner')).toBe('16:00');
    expect(mealReplyState(SAT, st, at(SAT, '07:30'), SAT, 'Breakfast')).toBe('afterCutoff');
    expect(mealReplyState(SAT, st, at(SAT, '07:30'), SAT, 'Dinner')).toBe('open');
  });
  it('提醒依平日／假日與各餐截止時間', () => {
    const list = mealReminders({ today: SAT, settings: st, memberIds: ['kid'], checks: [], habits: [], nowMs: at(SAT, '05:00'), days: 2 });
    expect(list.map((r) => r.key)).toEqual([`meal:${SAT}:Breakfast:kid`, `meal:${SAT}:Lunch:kid`, `meal:${SAT}:Dinner:kid`, 'meal:2026-12-06:Breakfast:kid', 'meal:2026-12-06:Lunch:kid', 'meal:2026-12-06:Dinner:kid']);
    expect(list[0].at).toBe(at(SAT, '06:30'));
    const mon = mealReminders({ today: '2026-12-07', settings: st, memberIds: ['kid'], checks: [], habits: [], nowMs: at('2026-12-07', '05:00'), days: 1 });
    expect(mon.map((r) => r.key)).toEqual(['meal:2026-12-07:Dinner:kid']);
    const holiday = mealReminders({ today: '2026-12-07', settings: st, memberIds: ['kid'], checks: [], habits: [], nowMs: at('2026-12-07', '05:00'), days: 1, isOff: () => true });
    expect(holiday).toHaveLength(3);
  });
});

describe('臨時統計（飲料、宵夜）', () => {
  const round = { id: 'r1', kind: 'Drink' as const, title: '要訂飲料嗎？', date: TUE, deadline: '15:00', createdBy: 'mom' };
  it('驗證', () => {
    expect(validateRound({ ...round, title: ' ' })).toContain('標題');
    expect(validateRound({ ...round, deadline: '3點' })).toContain('截止');
    expect(validateRound(round)).toBeNull();
    expect(validateRoundReply({ want: true, item: '珍奶', qty: 0 })).toContain('份數');
    expect(validateRoundReply({ want: true, item: 'x'.repeat(41) })).toContain('品項');
    expect(validateRoundReply({ want: false, qty: 0 })).toBeNull();
  });
  it('截止、提前結束、過了那天就不能回覆', () => {
    expect(roundOpen(round, at(TUE, '14:59'), TUE)).toBe(true);
    expect(roundOpen(round, at(TUE, '15:00'), TUE)).toBe(false);
    expect(roundOpen({ ...round, closed: true }, at(TUE, '10:00'), TUE)).toBe(false);
    expect(roundOpen(round, at('2026-12-02', '10:00'), '2026-12-02')).toBe(false);
  });
  it('彙總：同品項合併、份數、未回覆；訂購清單文字', () => {
    const s = roundSummary('r1', members, [
      { roundId: 'r1', memberId: 'dad', want: true, item: '珍奶半糖少冰', qty: 1 },
      { roundId: 'r1', memberId: 'mom', want: true, item: ' 珍奶半糖少冰 ', qty: 2 },
      { roundId: 'r1', memberId: 'kid', want: true, item: '', qty: 1 },
      { roundId: 'r1', memberId: 'grandma', want: false },
      { roundId: 'r2', memberId: 'dad', want: false },
    ]);
    expect(s).toMatchObject({ want: 3, no: 1, pending: 0, total: 4 });
    expect(s.lines).toEqual([{ item: '珍奶半糖少冰', qty: 3, members: ['dad', 'mom'] }, { item: '沒指定', qty: 1, members: ['kid'] }]);
    expect(roundOrderText(round.title, s)).toBe('要訂飲料嗎？（共 4 份）\n珍奶半糖少冰 ×3\n沒指定 ×1');
  });
  it('通知未回覆者（不含發起人），截止後消失', () => {
    const replies = [{ roundId: 'r1', memberId: 'dad', want: true }];
    const n = roundNotices([round], replies, members, at(TUE, '10:00'), TUE, (id) => (id === 'mom' ? '媽媽' : id));
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ key: 'round:r1', owners: ['kid', 'grandma'], title: '媽媽：要訂飲料嗎？' });
    expect(roundNotices([round], replies, members, at(TUE, '15:01'), TUE, String)).toHaveLength(0);
  });
});
