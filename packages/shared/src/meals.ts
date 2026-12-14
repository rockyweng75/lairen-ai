/**
 * 用餐確認（#80 ①，data-model §6）：每人每餐一筆回覆（吃／晚到／不吃），同一人覆寫自己的，不會互相衝突。
 * - MealHabit：每人依星期幾的預設（例：週二、四晚餐晚到 20:30）；沒回覆時顯示「依習慣」並計入人數（家庭設定可關）
 * - MealSettings（家庭）：平日與假日各自要確認的餐別（早／午／晚，預設都只有晚餐）、各餐截止時間、掌廚成員（可多人）
 * - 截止前 30 分鐘提醒未回覆者；截止後仍可改，但會通知掌廚者
 */
import { dateAt, type NotifyCandidate } from './notifications';
import type { PlanReminder } from './planRemind';
import { weekdayOf } from './period';

export type Meal = 'Breakfast' | 'Lunch' | 'Dinner';
export type MealStatus = 'Eat' | 'Late' | 'Skip';
export const MEALS: readonly Meal[] = ['Breakfast', 'Lunch', 'Dinner'];
export const MEAL_LABEL: Record<Meal, string> = { Breakfast: '早餐', Lunch: '午餐', Dinner: '晚餐' };
export const MEAL_TONIGHT: Record<Meal, string> = { Breakfast: '今天早餐', Lunch: '今天午餐', Dinner: '今晚' };
export const MEAL_STATUS_LABEL: Record<MealStatus, string> = { Eat: '吃', Late: '晚到', Skip: '不吃' };
/** 截止前幾分鐘提醒未回覆者 */
export const MEAL_REMIND_BEFORE_MIN = 30;

export interface MealCheckLike {
  date: string;
  meal: Meal;
  memberId: string;
  status: MealStatus;
  /** 晚到時間 HH:MM */
  arriveAt?: string | null;
  note?: string | null;
  /** 截止後才回覆或改變（通知掌廚者） */
  afterCutoff?: boolean;
  /** 回覆時間（毫秒） */
  repliedAt?: number;
}

export interface MealHabitRule {
  /** 0＝週日 … 6＝週六 */
  weekday: number;
  meal: Meal;
  status: MealStatus;
  arriveAt?: string | null;
}
export interface MealHabitLike { memberId: string; rules: MealHabitRule[] }

export interface MealSettings {
  /** 平日要確認的餐別 */
  meals: Meal[];
  /** 假日（週末、國定假日、彈性放假；補班日算平日）要確認的餐別；可為空＝假日不統計 */
  holidayMeals: Meal[];
  /** 晚餐截止時間 HH:MM（台北；舊版所有餐別共用） */
  cutoff: string;
  /** 各餐截止時間；沒設定時早餐 07:00、午餐 10:30、晚餐用 cutoff */
  cutoffs: Partial<Record<Meal, string>>;
  cooks: string[];
  /** 沒回覆時依習慣計入人數 */
  useHabits: boolean;
  /** 開啟用餐統計：null／未設＝自動（家裡有其他成員加入才開），true／false＝管理者設定 */
  enabled?: boolean | null;
}
/** 用餐統計是否開啟：沒設定時，只有自己一人（還沒有成員加入）不開 */
export const mealStatsEnabled = (st: Pick<MealSettings, 'enabled'>, memberCount: number) => st.enabled ?? memberCount > 1;
export const DEFAULT_MEAL_SETTINGS: MealSettings = { meals: ['Dinner'], holidayMeals: ['Dinner'], cutoff: '16:00', cutoffs: {}, cooks: [], useHabits: true, enabled: null };
export const DEFAULT_MEAL_CUTOFF: Record<Meal, string> = { Breakfast: '07:00', Lunch: '10:30', Dinner: '16:00' };

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const mealCheckId = (date: string, meal: Meal, memberId: string) => `${date}:${meal}:${memberId}`;

const pickMeals = (v: unknown): Meal[] | null => (Array.isArray(v) ? MEALS.filter((m) => v.includes(m)) : null);

export function normalizeMealSettings(v: Partial<MealSettings> | null | undefined): MealSettings {
  const weekday = pickMeals(v?.meals);
  const holiday = pickMeals(v?.holidayMeals);
  const meals = weekday ?? [...DEFAULT_MEAL_SETTINGS.meals];
  // 舊資料沒有假日設定：假日沿用平日
  const holidayMeals = holiday ?? [...meals];
  const both = !meals.length && !holidayMeals.length;
  const cutoffs: Partial<Record<Meal, string>> = {};
  for (const m of MEALS) { const c = v?.cutoffs?.[m]; if (typeof c === 'string' && HHMM.test(c)) cutoffs[m] = c; }
  return {
    meals: both ? [...DEFAULT_MEAL_SETTINGS.meals] : meals,
    holidayMeals: both ? [...DEFAULT_MEAL_SETTINGS.holidayMeals] : holidayMeals,
    cutoff: typeof v?.cutoff === 'string' && HHMM.test(v.cutoff) ? v.cutoff : DEFAULT_MEAL_SETTINGS.cutoff,
    cutoffs,
    cooks: Array.isArray(v?.cooks) ? v!.cooks!.filter((x) => typeof x === 'string') : [],
    useHabits: v?.useHabits !== false,
    enabled: typeof v?.enabled === 'boolean' ? v.enabled : null,
  };
}

export function validateMealSettings(v: MealSettings): string | null {
  if (!v.meals.length && !v.holidayMeals.length) return '至少選一個要確認的餐別';
  if (!HHMM.test(v.cutoff)) return '截止時間格式應為 HH:MM';
  for (const m of MEALS) { const c = v.cutoffs?.[m]; if (c != null && !HHMM.test(c)) return `${MEAL_LABEL[m]}截止時間格式應為 HH:MM`; }
  return null;
}

/** 平日與假日要確認的餐別（聯集，依早午晚排序）：瀏覽、習慣設定用 */
export const allMeals = (st: Pick<MealSettings, 'meals' | 'holidayMeals'>): Meal[] => MEALS.filter((m) => st.meals.includes(m) || (st.holidayMeals ?? []).includes(m));

/** 這天要確認的餐別：off＝假日（週末、國定假日、彈性放假） */
export const mealsOn = (st: Pick<MealSettings, 'meals' | 'holidayMeals'>, off: boolean): Meal[] => (off ? st.holidayMeals ?? st.meals : st.meals);

/** 沒有辦公日曆時的假日判斷：週末 */
export const weekendOff = (date: string) => [0, 6].includes(weekdayOf(date));

/** 某一餐的截止時間 */
export function cutoffOf(st: Pick<MealSettings, 'cutoff' | 'cutoffs'>, meal: Meal): string {
  return st.cutoffs?.[meal] ?? (meal === 'Dinner' ? st.cutoff : DEFAULT_MEAL_CUTOFF[meal]);
}

export function validateMealReply(r: Pick<MealCheckLike, 'status' | 'arriveAt'>): string | null {
  if (r.status === 'Late' && (!r.arriveAt || !HHMM.test(r.arriveAt))) return '請選擇晚到時間';
  return null;
}

export function validateHabit(rules: MealHabitRule[]): string | null {
  const seen = new Set<string>();
  for (const r of rules) {
    if (!(Number.isInteger(r.weekday) && r.weekday >= 0 && r.weekday <= 6)) return '星期不正確';
    const err = validateMealReply(r);
    if (err) return err;
    const k = `${r.weekday}:${r.meal}`;
    if (seen.has(k)) return '同一天同一餐只能設定一個習慣';
    seen.add(k);
  }
  return null;
}

/** 這個人這天這餐的習慣 */
export function habitFor(habit: MealHabitLike | undefined, date: string, meal: Meal): MealHabitRule | null {
  if (!habit) return null;
  const wd = weekdayOf(date);
  return habit.rules.find((r) => r.weekday === wd && r.meal === meal) ?? null;
}

export type MealSource = 'reply' | 'habit' | 'none';
export interface MealMemberRow {
  memberId: string;
  /** null＝未回覆（也沒有習慣，或家庭設定不依習慣） */
  status: MealStatus | null;
  arriveAt: string | null;
  note: string | null;
  source: MealSource;
  afterCutoff: boolean;
}
export interface MealSummary {
  date: string;
  meal: Meal;
  rows: MealMemberRow[];
  eat: number;
  late: number;
  skip: number;
  pending: number;
  /** 準備幾人份＝吃＋晚到 */
  portions: number;
  /** 最晚的晚到時間（留到幾點） */
  keepUntil: string | null;
}

/**
 * 用餐人數：回覆優先；沒回覆時依習慣（家庭設定可關）；都沒有＝未回覆（不計入）。
 * 已移除的成員不列。
 */
export function mealSummary(date: string, meal: Meal, memberIds: readonly string[], checks: readonly MealCheckLike[], habits: readonly MealHabitLike[], settings: Pick<MealSettings, 'useHabits'>): MealSummary {
  const byMember = new Map(checks.filter((c) => c.date === date && c.meal === meal).map((c) => [c.memberId, c]));
  const habitOf = new Map(habits.map((h) => [h.memberId, h]));
  const rows: MealMemberRow[] = memberIds.map((id) => {
    const c = byMember.get(id);
    if (c) return { memberId: id, status: c.status, arriveAt: c.status === 'Late' ? c.arriveAt ?? null : null, note: c.note ?? null, source: 'reply', afterCutoff: !!c.afterCutoff };
    const h = settings.useHabits ? habitFor(habitOf.get(id), date, meal) : null;
    if (h) return { memberId: id, status: h.status, arriveAt: h.status === 'Late' ? h.arriveAt ?? null : null, note: null, source: 'habit', afterCutoff: false };
    return { memberId: id, status: null, arriveAt: null, note: null, source: 'none', afterCutoff: false };
  });
  const count = (s: MealStatus | null) => rows.filter((r) => r.status === s).length;
  const eat = count('Eat');
  const late = count('Late');
  const lateTimes = rows.filter((r) => r.status === 'Late' && r.arriveAt).map((r) => r.arriveAt!).sort();
  return { date, meal, rows, eat, late, skip: count('Skip'), pending: count(null), portions: eat + late, keepUntil: lateTimes[lateTimes.length - 1] ?? null };
}

/** 掌廚者看到的一句話：「準備 4 人份、1 份留到 20:30」 */
export function cookLine(sum: Pick<MealSummary, 'portions' | 'late' | 'keepUntil' | 'pending'>): string {
  const parts = [`準備 ${sum.portions} 人份`];
  if (sum.late) parts.push(`${sum.late} 份留到 ${sum.keepUntil ?? '晚一點'}`);
  if (sum.pending) parts.push(`${sum.pending} 人未回覆`);
  return parts.join('、');
}

/** 截止時刻（毫秒） */
export const mealCutoffAt = (date: string, cutoff: string) => dateAt(date, cutoff);

export type MealReplyState = 'open' | 'afterCutoff' | 'closed';
/**
 * 截止後回覆規則：截止前自由回覆；截止後當天仍可改（記為截止後改變，通知掌廚者）；過了那天不能再回覆。
 */
export function mealReplyState(date: string, settings: Pick<MealSettings, 'cutoff' | 'cutoffs'>, nowMs: number, today: string, meal: Meal = 'Dinner'): MealReplyState {
  if (date < today) return 'closed';
  if (date > today) return 'open';
  return nowMs < mealCutoffAt(date, cutoffOf(settings, meal)) ? 'open' : 'afterCutoff';
}

/**
 * 現在要確認的那一餐：今天要確認的餐別中第一個還沒過的（早餐 10:00、午餐 14:00、晚餐 22:00 後算過了）；
 * 都過了顯示最後一餐；今天沒有要確認的餐（例：假日不統計）回傳 null。
 */
export function currentMeal(settings: Pick<MealSettings, 'meals' | 'holidayMeals'>, nowMs: number, today: string, off: boolean = weekendOff(today)): Meal | null {
  const end: Record<Meal, string> = { Breakfast: '10:00', Lunch: '14:00', Dinner: '22:00' };
  const list = mealsOn(settings, off);
  return list.find((m) => nowMs < dateAt(today, end[m])) ?? list[list.length - 1] ?? null;
}

const mealUrl = (date: string, meal: Meal) => `/plans/meals?date=${date}&meal=${meal}`;

/**
 * 截止前 30 分鐘提醒未回覆者（沿用家庭計劃提醒的推播排程，key `meal:<日期>:<餐>:<成員>`）：
 * 已回覆、依習慣（家庭設定有開）的人不提醒；截止後消失。只算今天與明天。
 */
export function mealReminders(input: { today: string; settings: MealSettings; memberIds: readonly string[]; checks: readonly MealCheckLike[]; habits: readonly MealHabitLike[]; nowMs: number; days?: number; isOff?: (date: string) => boolean }): PlanReminder[] {
  const isOff = input.isOff ?? weekendOff;
  const out: PlanReminder[] = [];
  const days = input.days ?? 2;
  for (let i = 0; i < days; i++) {
    const date = new Date(Date.parse(`${input.today}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10);
    for (const meal of mealsOn(input.settings, isOff(date))) {
      const cutoff = cutoffOf(input.settings, meal);
      const until = mealCutoffAt(date, cutoff);
      if (until <= input.nowMs) continue;
      const sum = mealSummary(date, meal, input.memberIds, input.checks, input.habits, input.settings);
      for (const r of sum.rows) {
        if (r.source !== 'none') continue;
        out.push({
          key: `meal:${date}:${meal}:${r.memberId}`, category: 'Todo', at: until - MEAL_REMIND_BEFORE_MIN * 60000, owners: [r.memberId], ownersOnly: true,
          title: `${i === 0 ? MEAL_TONIGHT[meal] : `明天${MEAL_LABEL[meal]}`}在家吃嗎？`, body: `${cutoff} 截止・回覆吃或不吃`,
          url: mealUrl(date, meal), ref: { date, meal, memberId: r.memberId }, until,
        });
      }
    }
  }
  return out;
}

/**
 * 截止後有人改變回覆 → 通知掌廚者（通知中心，key 帶回覆時間，同一人再改會再通知一次）。
 * 自己改的不通知自己；只看今天。
 */
export function mealChangeNotices(input: { today: string; settings: MealSettings; checks: readonly MealCheckLike[]; name: (id: string) => string }): NotifyCandidate[] {
  const out: NotifyCandidate[] = [];
  if (!input.settings.cooks.length) return out;
  for (const c of input.checks) {
    if (c.date !== input.today || !c.afterCutoff || !allMeals(input.settings).includes(c.meal)) continue;
    const owners = input.settings.cooks.filter((id) => id !== c.memberId);
    if (!owners.length) continue;
    const what = c.status === 'Late' ? `晚到 ${c.arriveAt ?? ''}`.trim() : MEAL_STATUS_LABEL[c.status];
    out.push({
      key: `meal:chg:${c.date}:${c.meal}:${c.memberId}:${c.repliedAt ?? 0}`, category: 'Todo',
      title: `${input.name(c.memberId)}${MEAL_TONIGHT[c.meal]}改成${what}`, body: c.note ? `備註：${c.note}` : '截止後改變回覆，請調整份量',
      action: 'openMeal', actionLabel: '查看', date: c.date, owners, ref: { date: c.date, meal: c.meal },
      at: c.repliedAt ?? null, url: mealUrl(c.date, c.meal),
    });
  }
  return out;
}

// ── 臨時統計（飲料、宵夜）────────────────────────────
/**
 * 臨時統計：任何成員都能發起「要訂飲料嗎？」「誰要吃宵夜？」，大家回覆要／不要＋品項（例：珍奶半糖少冰）與份數，
 * 發起人看到彙總清單去訂。MealRound（`mealRound`）＋每人一筆 RoundReply（`mealRoundReply`，id＝`統計:成員`，只改自己的）。
 */
export type RoundKind = 'Drink' | 'Snack' | 'Other';
export const ROUND_KINDS: readonly RoundKind[] = ['Drink', 'Snack', 'Other'];
export const ROUND_KIND_LABEL: Record<RoundKind, string> = { Drink: '飲料', Snack: '宵夜', Other: '其他' };
export const ROUND_DEFAULT_TITLE: Record<RoundKind, string> = { Drink: '要訂飲料嗎？', Snack: '誰要吃宵夜？', Other: '' };
export const ROUND_QTY_MAX = 20;

export interface MealRoundLike {
  id: string;
  kind: RoundKind;
  title: string;
  /** 台北日期 YYYY-MM-DD */
  date: string;
  /** 截止時間 HH:MM（當天） */
  deadline: string;
  /** 店家或說明（選填） */
  note?: string | null;
  /** 發起人提前結束 */
  closed?: boolean;
  /** 發起人＝建立紀錄的作者（同步保留欄位，不可偽造） */
  createdBy: string;
  /** 發起時間（毫秒）：通知立即推播 */
  startedAt?: number;
}
export interface RoundReplyLike {
  roundId: string;
  memberId: string;
  want: boolean;
  /** 品項（例：珍奶半糖少冰）；不要時為空 */
  item?: string | null;
  qty?: number;
  repliedAt?: number;
}
export const roundReplyId = (roundId: string, memberId: string) => `${roundId}:${memberId}`;

export function validateRound(r: Pick<MealRoundLike, 'kind' | 'title' | 'deadline' | 'note'>): string | null {
  if (!ROUND_KINDS.includes(r.kind)) return '類型不正確';
  const title = r.title.trim();
  if (!title) return '請輸入標題';
  if (title.length > 30) return '標題最多 30 字';
  if (!HHMM.test(r.deadline)) return '截止時間格式應為 HH:MM';
  if ((r.note ?? '').length > 60) return '說明最多 60 字';
  return null;
}

export function validateRoundReply(r: Pick<RoundReplyLike, 'want' | 'item' | 'qty'>): string | null {
  if (!r.want) return null;
  if ((r.item ?? '').trim().length > 40) return '品項最多 40 字';
  const q = r.qty ?? 1;
  if (!(Number.isInteger(q) && q >= 1 && q <= ROUND_QTY_MAX)) return `份數需介於 1～${ROUND_QTY_MAX}`;
  return null;
}

/** 還能回覆嗎：提前結束、過了那天或過了截止時間就不能 */
export function roundOpen(r: Pick<MealRoundLike, 'date' | 'deadline' | 'closed'>, nowMs: number, today: string): boolean {
  if (r.closed || r.date < today) return false;
  if (r.date > today) return true;
  return nowMs < dateAt(r.date, r.deadline);
}

export interface RoundRow { memberId: string; want: boolean | null; item: string | null; qty: number }
export interface RoundSummary {
  rows: RoundRow[];
  want: number;
  no: number;
  pending: number;
  /** 總份數 */
  total: number;
  /** 訂購清單：同品項合併（不分大小寫與前後空白），份數多的在前；沒寫品項的歸「沒指定」 */
  lines: Array<{ item: string; qty: number; members: string[] }>;
}

export function roundSummary(roundId: string, memberIds: readonly string[], replies: readonly RoundReplyLike[]): RoundSummary {
  const by = new Map(replies.filter((x) => x.roundId === roundId).map((x) => [x.memberId, x]));
  const rows: RoundRow[] = memberIds.map((id) => {
    const r = by.get(id);
    if (!r) return { memberId: id, want: null, item: null, qty: 0 };
    return r.want ? { memberId: id, want: true, item: r.item?.trim() || null, qty: r.qty ?? 1 } : { memberId: id, want: false, item: null, qty: 0 };
  });
  const lines = new Map<string, { item: string; qty: number; members: string[] }>();
  for (const r of rows) {
    if (!r.want) continue;
    const item = r.item ?? '沒指定';
    const k = item.toLowerCase();
    const l = lines.get(k) ?? { item, qty: 0, members: [] };
    l.qty += r.qty;
    l.members.push(r.memberId);
    lines.set(k, l);
  }
  return {
    rows,
    want: rows.filter((r) => r.want === true).length,
    no: rows.filter((r) => r.want === false).length,
    pending: rows.filter((r) => r.want === null).length,
    total: rows.reduce((n, r) => n + r.qty, 0),
    lines: [...lines.values()].sort((a, b) => b.qty - a.qty || a.item.localeCompare(b.item)),
  };
}

/** 訂購清單文字（可複製貼給店家或家人） */
export const roundOrderText = (title: string, s: Pick<RoundSummary, 'lines' | 'total'>) =>
  [`${title}（共 ${s.total} 份）`, ...s.lines.map((l) => `${l.item} ×${l.qty}`)].join('\n');

/** 通知：進行中的臨時統計 → 還沒回覆的人（不含發起人）；截止後消失 */
export function roundNotices(rounds: readonly MealRoundLike[], replies: readonly RoundReplyLike[], memberIds: readonly string[], nowMs: number, today: string, name: (id: string) => string): NotifyCandidate[] {
  const out: NotifyCandidate[] = [];
  for (const r of rounds) {
    if (!roundOpen(r, nowMs, today)) continue;
    const replied = new Set(replies.filter((x) => x.roundId === r.id).map((x) => x.memberId));
    const owners = memberIds.filter((id) => id !== r.createdBy && !replied.has(id));
    if (!owners.length) continue;
    out.push({
      key: `round:${r.id}`, category: 'Todo', title: `${name(r.createdBy)}：${r.title}`, body: `${r.deadline} 截止・回覆要或不要${r.note ? `・${r.note}` : ''}`,
      action: 'openMeal', actionLabel: '回覆', date: r.date, owners, ref: { roundId: r.id }, url: `/plans/meals?round=${r.id}`,
      ...(r.startedAt != null ? { at: r.startedAt } : {}),
    });
  }
  return out;
}
