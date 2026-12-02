import { describe, expect, it } from 'vitest';
import { cookLine, currentMeal, DEFAULT_MEAL_SETTINGS, mealChangeNotices, mealReminders, mealReplyState, mealSummary, normalizeMealSettings, validateHabit, validateMealReply, type MealCheckLike, type MealHabitLike } from '../src';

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
    expect(normalizeMealSettings({ meals: [], cutoff: '25:00' })).toMatchObject({ meals: ['Dinner'], cutoff: '16:00' });
    const both = { meals: ['Lunch', 'Dinner'] as const };
    expect(currentMeal({ meals: [...both.meals] }, at(TUE, '11:00'), TUE)).toBe('Lunch');
    expect(currentMeal({ meals: [...both.meals] }, at(TUE, '15:00'), TUE)).toBe('Dinner');
  });
});
