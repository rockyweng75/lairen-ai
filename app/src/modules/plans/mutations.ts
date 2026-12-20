import { toBase, type OpDraft } from '@home/shared';
import { ItemRow } from '../inventory/data';
import { type ShoppingRow } from '../ledger/data';
import type { PlanEventLike, Remind, ShoppingScope, SourceRef, TripRemind } from '@home/shared';
import { tripRemindFields, tripTitle, weekdayOf } from '@home/shared';
import { addDays as addDaysIso, validatePlan } from '@home/shared';
import { allBookings, type BookingRow } from '../vehicle/data';
import { checkBooking, formatSlot } from '@home/shared';
import { getRow, liveRows, SyncState } from '../../data/sync';
import { validateDish, type Dish } from '@home/shared';
import { MEAL_LABEL, MEAL_STATUS_LABEL, todayTaipei, roundOpen, roundReplyId, validateRound, validateRoundReply, type MealRoundLike, type RoundKind, type RoundReplyLike, mealCheckId, mealReplyState, normalizeMealSettings, validateHabit, validateMealReply, validateMealSettings, type Meal, type MealCheckLike, type MealHabitLike, type MealHabitRule, type MealSettings, type MealStatus } from '@home/shared';
import { MEAL_SETTINGS_ID, mealSettingsOf } from './meals';
import { validateAnniversary, type AnniversaryLike } from '@home/shared';
import { adoptedEvent, canNudge, pollDeadlineAt, pollState, pollVoteId, validatePoll, validateVote, type PollAnswer, type PollLike, type PollVoteLike } from '@home/shared';
import { create, patch, del, restore, uuid, type Mutation } from '../../data/mutationKit';
import { inventoryMutations } from '../inventory/mutations';
import { ledgerMutations } from '../ledger/mutations';
import { entryOp } from '../ledger/mutations';

/**
 * 家庭計劃的寫入：行程與待辦、用餐確認、晚餐轉盤、臨時統計、出席調查、紀念日（issue 250 從 data/mutations.ts 搬來）。
 * 呼叫端一律用 data/mutations.ts 的 mutations（彙整所有模組）；模組內部可直接用本檔的物件。
 */
/**
 * 調查的管理動作（延長、結束、採用、提醒、刪除）只有發起人或管理者能做（#80 ②）：
 * 發起人看 poll 紀錄的作者（createdBy），管理者看成員紀錄；沒有伺服器可擋，驗證在這裡。
 */
export function pollManagerError(s: SyncState, pollId: string, me: string | null): string | null {
  const row = getRow<{ createdBy?: string | null }>(s, 'poll', pollId);
  if (!row) return '找不到這個調查';
  if (!me) return '只有發起人或管理者可以操作';
  if (row.createdBy === me || getRow<{ role?: string }>(s, 'member', me)?.role === 'Admin') return null;
  return '只有發起人或管理者可以操作';
}

export const plansMutations = {
  // ── 家庭計劃 ──
  savePlan(existing: PlanEventLike | null, fields: Omit<PlanEventLike, 'id'>): Mutation | string {
    const err = validatePlan(fields);
    if (err) return err;
    const f = { ...fields, title: fields.title.trim(), endDate: fields.endDate && fields.endDate !== fields.startDate ? fields.endDate : null, startTime: fields.allDay ? null : fields.startTime };
    if (existing) return { label: '更新計劃', ops: [patch('planEvent', existing.id, f)] };
    const id = uuid();
    return { label: `新增「${f.title}」`, ops: [create('planEvent', id, f)], ids: { id } };
  },
  /**
   * 預約採購（#37）：在家庭計劃建立一個待辦，來源記成採購清單（SourceRef）；
   * 待辦內容即時顯示清單，完成採購時一起打勾，每週重複則排下一次。
   */
  scheduleShopping(input: { date: string | null; remind: TripRemind; assignee: string | null; scope: ShoppingScope; weekly: boolean; today: string }): Mutation | string {
    if (!input.date) return '請選擇日期';
    if (input.date < input.today) return '日期不能早於今天';
    const title = input.weekly ? `每週${'日一二三四五六'[weekdayOf(input.date)]}採購` : tripTitle(input.date, input.today);
    const fields: Omit<PlanEventLike, 'id'> = {
      kind: 'Todo', title, startDate: input.date, endDate: null, ...tripRemindFields(input.remind), repeat: input.weekly ? 'Weekly' : 'None',
      assignees: input.assignee ? [input.assignee] : [], source: { module: 'inventory', kind: 'shopping', id: null, label: '採購清單' }, shoppingScope: input.scope,
    };
    const id = uuid();
    return { label: `預約「${title}」`, ops: [create('planEvent', id, fields)], ids: { id } };
  },
  /**
   * 從其他模組轉成待辦（保養、保固、驗車…）：記下來源，待辦可點回去；
   * 同一個來源還有未完成的待辦時不重複建立。
   */
  linkTodo(s: SyncState, input: { title: string; date: string; source: SourceRef; assignee: string | null; remind: Remind }): Mutation | string {
    const exists = liveRows<PlanEventLike>(s, 'planEvent').find((e) => e.kind === 'Todo' && e.source?.kind === input.source.kind && e.source.id === input.source.id && !getRow(s, 'planCompletion', `${e.id}:${e.startDate}`));
    if (exists) return `「${exists.title}」已在待辦裡`;
    const m = plansMutations.savePlan(null, { kind: 'Todo', title: input.title, startDate: input.date, endDate: null, allDay: true, startTime: null, repeat: 'None', remind: input.remind, assignees: input.assignee ? [input.assignee] : [], source: input.source });
    if (typeof m === 'string') return m;
    return { ...m, label: `轉成待辦「${input.title.trim()}」` };
  },
  /** 行程要準備的東西加進採購清單（已在清單上的略過）；來源記成這個行程 */
  prepToShopping(s: SyncState, e: PlanEventLike): (Mutation & { undo: Mutation }) | string {
    const names = e.prep ?? [];
    if (!names.length) return '這個行程還沒有要準備的東西';
    const pending = liveRows<ShoppingRow>(s, 'shopping').filter((r) => r.status === 'Pending');
    const items = liveRows<ItemRow>(s, 'item');
    const ops: OpDraft[] = [];
    for (const name of names) {
      const item = items.find((i) => i.name === name);
      if (pending.some((r) => (item ? r.itemId === item.id : r.name === name))) continue;
      ops.push(create('shopping', uuid(), { itemId: item?.id ?? null, name, quantity: 1, unit: item?.baseUnit ?? '個', source: 'Manual', status: 'Pending', checked: false, sourceRef: { module: 'plans', kind: 'planEvent', id: e.id, label: e.title } }));
    }
    if (!ops.length) return '要準備的東西都已在採購清單上';
    return { label: `加入採購清單 ${ops.length} 項`, ops, undo: { label: '復原加入採購清單', ops: ops.map((o) => del('shopping', o.entityId)) } };
  },
  /**
   * 生活資訊（#46）雨天改期：不重複的行程／待辦整筆改到 to（多天行程一起平移）；
   * 重複項只改這一次（略過這次＋在 to 建一筆不重複的），可復原。
   */
  reschedulePlan(e: PlanEventLike, occurrence: string, to: string): (Mutation & { undo: Mutation }) | string {
    if (to === occurrence) return '日期沒有變';
    const { id: _id, ...fields } = e;
    const shift = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${occurrence}T00:00:00Z`)) / 86400000);
    if (e.repeat === 'None') {
      const m = plansMutations.savePlan(e, { ...fields, startDate: addDaysIso(e.startDate, shift), endDate: e.endDate ? addDaysIso(e.endDate, shift) : null });
      if (typeof m === 'string') return m;
      return { ...m, label: `「${e.title}」改到 ${to.slice(5).replace('-', '/')}`, undo: { label: '復原改期', ops: [patch('planEvent', e.id, { startDate: e.startDate, endDate: e.endDate })] } };
    }
    const copy = plansMutations.savePlan(null, { ...fields, startDate: to, endDate: null, repeat: 'None' });
    if (typeof copy === 'string') return copy;
    const skip = plansMutations.skipOccurrence(e.id, occurrence);
    return {
      label: `「${e.title}」這次改到 ${to.slice(5).replace('-', '/')}`, ops: [...skip.ops, ...copy.ops], ids: copy.ids,
      undo: { label: '復原改期', ops: [...plansMutations.unskipOccurrence(e.id, occurrence).ops, del('planEvent', copy.ids!.id)] },
    };
  },
  /** 生活資訊（#46）雨天把車輛預約整段平移到另一天（沿用重疊檢查） */
  rescheduleBooking(s: SyncState, b: BookingRow, to: string, names: { member: (id: string) => string; vehicle: (id: string) => string }): (Mutation & { undo: Mutation }) | string {
    const from = b.start.slice(0, 10);
    const shift = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
    const end = `${addDaysIso(b.end.slice(0, 10), shift)}${b.end.slice(10)}`;
    const start = `${to}${b.start.slice(10)}`;
    // 不經 saveBooking：只改時段，備註保持不動
    const r = checkBooking(allBookings(s), { id: b.id, vehicleId: b.vehicleId, memberId: b.memberId, kind: b.kind, start, end }, names.member, names.vehicle);
    if (r) return r.suggestion ? `${r.error}；下一個可用：${formatSlot(r.suggestion)}` : r.error;
    return { ops: [patch('vehicleBooking', b.id, { start, end })], label: `預約改到 ${to.slice(5).replace('-', '/')}`, undo: { label: '復原改期', ops: [patch('vehicleBooking', b.id, { start: b.start, end: b.end })] } };
  },
  /** 刪除整個項目（含所有重複） */
  deletePlan(id: string): Mutation {
    return { label: '刪除計劃', ops: [del('planEvent', id)] };
  },
  restorePlan(id: string): Mutation {
    return { label: '復原計劃', ops: [restore('planEvent', id)] };
  },
  /** 只刪這一次（重複項） */
  skipOccurrence(eventId: string, date: string): Mutation {
    return { label: '刪除這一次', ops: [create('planException', `${eventId}:${date}`, { eventId, date })] };
  },
  unskipOccurrence(eventId: string, date: string): Mutation {
    return { label: '復原這一次', ops: [del('planException', `${eventId}:${date}`)] };
  },
  /** 完成待辦的某一次（重複待辦逐次完成，下一次自動出現） */
  completeTodo(eventId: string, date: string, memberId: string | null): Mutation {
    return { label: '完成待辦', ops: [create('planCompletion', `${eventId}:${date}`, { eventId, date, completedBy: memberId })] };
  },
  uncompleteTodo(eventId: string, date: string): Mutation {
    return { label: '取消完成', ops: [del('planCompletion', `${eventId}:${date}`)] };
  },
  /** 延到明天：不重複的改日期；重複的跳過這次並新增明天的一次性待辦 */
  postponeTodo(e: PlanEventLike, occurrence: string, today: string): Mutation {
    const tomorrow = addDaysIso(occurrence < today ? today : occurrence, 1);
    if (e.repeat === 'None') return { label: '延到明天', ops: [patch('planEvent', e.id, { startDate: tomorrow })] };
    return {
      label: '延到明天',
      ops: [
        create('planException', `${e.id}:${occurrence}`, { eventId: e.id, date: occurrence }),
        create('planEvent', uuid(), { kind: 'Todo', title: e.title, startDate: tomorrow, endDate: null, allDay: true, startTime: null, repeat: 'None', remind: e.remind, assignees: e.assignees }),
      ],
    };
  },

  // ── 用餐確認（#80 ①）──
  /**
   * 回覆用餐：每人每餐一筆（id＝日期:餐:成員），只覆寫自己的；截止後當天仍可改（記 afterCutoff，通知掌廚者），過了那天不能回覆。
   * me＝目前這台裝置的成員，只能回覆自己的。回傳 undo：還原成之前的回覆，或刪除（原本沒回覆）。
   */
  replyMeal(s: SyncState, input: { date: string; meal: Meal; memberId: string; status: MealStatus; arriveAt?: string | null; note?: string | null }, nowMs: number, today: string, me: string | null): (Mutation & { undo: Mutation }) | string {
    // 每人只回覆自己的（沒有伺服器可擋，驗證在這裡）
    if (!me || input.memberId !== me) return '只能回覆自己的用餐';
    const settings = mealSettingsOf(s);
    const state = mealReplyState(input.date, settings, nowMs, today, input.meal);
    if (state === 'closed') return '已經過了那一餐，不能再回覆';
    const err = validateMealReply({ status: input.status, arriveAt: input.arriveAt ?? null });
    if (err) return err;
    const id = mealCheckId(input.date, input.meal, input.memberId);
    const prev = getRow<MealCheckLike>(s, 'mealCheck', id);
    const fields = { date: input.date, meal: input.meal, memberId: input.memberId, status: input.status, arriveAt: input.status === 'Late' ? input.arriveAt ?? null : null, note: input.note?.trim() || null, afterCutoff: state === 'afterCutoff' && (!prev || prev.status !== input.status || prev.arriveAt !== (input.arriveAt ?? null)), repliedAt: nowMs };
    const undo: Mutation = prev
      ? { label: '復原用餐回覆', ops: [create('mealCheck', id, { date: prev.date, meal: prev.meal, memberId: prev.memberId, status: prev.status, arriveAt: prev.arriveAt ?? null, note: prev.note ?? null, afterCutoff: prev.afterCutoff ?? false, repliedAt: prev.repliedAt ?? nowMs })] }
      : { label: '復原用餐回覆', ops: [del('mealCheck', id)] };
    return { label: `${MEAL_LABEL[input.meal]}${MEAL_STATUS_LABEL[input.status]}`, ops: [create('mealCheck', id, fields)], undo };
  },
  saveMealSettings(s: SyncState, fields: Partial<MealSettings>): (Mutation & { undo: Mutation }) | string {
    const prev = mealSettingsOf(s);
    const next = normalizeMealSettings({ ...prev, ...fields });
    const err = validateMealSettings(next);
    if (err) return err;
    return { label: '更新用餐設定', ops: [create('mealSettings', MEAL_SETTINGS_ID, { ...next })], undo: { label: '復原用餐設定', ops: [create('mealSettings', MEAL_SETTINGS_ID, { ...prev })] } };
  },
  /** 每人的用餐習慣（依星期幾）；只能改自己的（管理者可改別人） */
  saveMealHabit(s: SyncState, memberId: string, rules: MealHabitRule[]): (Mutation & { undo: Mutation }) | string {
    const err = validateHabit(rules);
    if (err) return err;
    const prev = getRow<MealHabitLike>(s, 'mealHabit', memberId);
    const clean = rules.map((r) => ({ weekday: r.weekday, meal: r.meal, status: r.status, arriveAt: r.status === 'Late' ? r.arriveAt ?? null : null })).sort((a, b) => a.weekday - b.weekday || (a.meal < b.meal ? -1 : 1));
    return {
      label: '更新用餐習慣', ops: [create('mealHabit', memberId, { memberId, rules: clean })],
      undo: { label: '復原用餐習慣', ops: [prev ? create('mealHabit', memberId, { memberId, rules: prev.rules }) : del('mealHabit', memberId)] },
    };
  },

  // ── 晚餐轉盤：我的菜色、缺的加採購、煮好了用掉材料（#65）──
  /** 新增或修改我的菜色（家庭共用）；從內建複製時帶 from */
  saveDish(existing: Dish | null, fields: Omit<Dish, 'id'>): (Mutation & { dishId: string; undo: Mutation }) | string {
    const err = validateDish(fields);
    if (err) return err;
    const clean = {
      name: fields.name.trim(), cat: fields.cat, serves: fields.serves, tags: fields.tags.filter((t) => typeof t === 'string').slice(0, 5),
      ingredients: fields.ingredients.map((i) => ({ name: i.name.trim(), qty: i.qty, unit: i.unit.trim(), seasoning: i.seasoning ?? null })),
      from: fields.from ?? null, ai: !!fields.ai,
    };
    if (existing && !existing.id.startsWith('builtin:')) {
      const { id: _id, ...prev } = existing;
      return { label: `更新「${clean.name}」`, dishId: existing.id, ops: [create('dish', existing.id, clean)], undo: { label: '復原菜色', ops: [create('dish', existing.id, { ...prev })] } };
    }
    const dishId = uuid();
    return { label: `加入我的菜色「${clean.name}」`, dishId, ops: [create('dish', dishId, clean)], undo: { label: '復原菜色', ops: [del('dish', dishId)] } };
  },
  deleteDish(id: string): Mutation {
    return { label: '刪除菜色', ops: [del('dish', id)] };
  },
  restoreDish(id: string): Mutation {
    return { label: '復原菜色', ops: [restore('dish', id)] };
  },
  /** 缺的材料加採購（已在清單上的略過）；lines 由使用者確認過數量 */
  dinnerShopping(s: SyncState, dishName: string, lines: Array<{ itemId: string | null; name: string; quantity: number; unit: string }>): (Mutation & { undo: Mutation }) | string {
    const pending = liveRows<ShoppingRow>(s, 'shopping').filter((r) => r.status === 'Pending');
    const ops: OpDraft[] = [];
    for (const l of lines) {
      if (!(l.quantity > 0) || !l.name.trim()) continue;
      if (pending.some((r) => (l.itemId ? r.itemId === l.itemId : r.name === l.name.trim()))) continue;
      ops.push(create('shopping', uuid(), { itemId: l.itemId, name: l.name.trim(), quantity: l.quantity, unit: l.unit, source: 'Manual', status: 'Pending', checked: false, sourceRef: { module: 'tools', kind: 'dish', id: dishName, label: dishName } }));
    }
    if (!ops.length) return '缺的材料都已在採購清單上';
    return { label: `加入採購清單 ${ops.length} 項`, ops, undo: { label: '復原加入採購清單', ops: ops.map((o) => del('shopping', o.entityId)) } };
  },
  /**
   * 煮好了，用掉材料：多樣材料一起扣庫存（FEFO），同一個 operationId；復原用 undoTransaction(txId) 一起撤銷。
   * lines 的數量由使用者確認過（可改）；庫存不足的那樣直接回傳錯誤，不部分寫入。
   */
  cookDish(s: SyncState, dishName: string, lines: Array<{ itemId: string; quantity: number; unit: string }>): (Mutation & { txId: string }) | string {
    // 同一物品出現在多樣材料：先換成基本單位合併，避免重複分配同一批
    const merged = new Map<string, number>();
    for (const l of lines) {
      if (!(l.quantity > 0)) continue;
      const item = getRow<ItemRow>(s, 'item', l.itemId);
      if (!item) return '找不到物品';
      const q = toBase(l.quantity, item.baseUnit, item.conversions, l.unit);
      if (q == null) return `「${item.name}」沒有「${l.unit}」這個單位`;
      merged.set(item.id, (merged.get(item.id) ?? 0) + q);
    }
    const use = [...merged];
    if (!use.length) return '沒有要扣的材料';
    const operationId = uuid();
    const ops: OpDraft[] = [];
    let txId: string | null = null;
    for (const [itemId, q] of use) {
      const item = getRow<ItemRow>(s, 'item', itemId)!;
      const m = inventoryMutations.transaction(s, item, { type: 'Use', quantity: Math.round(q * 1000) / 1000, unit: item.baseUnit, reason: `煮${dishName}`, operationId });
      if (typeof m === 'string') return `「${item.name}」${m}`;
      txId = txId ?? m.txId;
      ops.push(...m.ops);
    }
    return { label: `煮好${dishName}，用掉 ${use.length} 樣材料`, txId: txId!, ops };
  },

  // ── 臨時統計（飲料、宵夜）──
  /** 發起臨時統計（任何成員）；發起人＝建立紀錄的作者（createdBy，同調查） */
  createRound(input: { kind: RoundKind; title: string; date: string; deadline: string; note?: string | null }, me: string | null, nowMs: number = Date.now()): (Mutation & { roundId: string; undo: Mutation }) | string {
    if (!me) return '請先加入家庭';
    const err = validateRound(input);
    if (err) return err;
    if (!roundOpen({ date: input.date, deadline: input.deadline }, nowMs, todayTaipei(new Date(nowMs)))) return '截止時間已經過了';
    const roundId = uuid();
    const fields: Omit<MealRoundLike, 'id' | 'createdBy'> & Record<string, unknown> = { kind: input.kind, title: input.title.trim(), date: input.date, deadline: input.deadline, note: input.note?.trim() || null, closed: false, startedAt: nowMs };
    return { label: `發起${input.title.trim()}`, ops: [create('mealRound', roundId, fields)], roundId, undo: { label: '復原統計', ops: [del('mealRound', roundId)] } };
  },
  /** 回覆臨時統計：只改自己的；截止或結束後不能回覆 */
  replyRound(s: SyncState, input: { roundId: string; want: boolean; item?: string | null; qty?: number }, nowMs: number, today: string, me: string | null): (Mutation & { undo: Mutation }) | string {
    if (!me) return '請先加入家庭';
    const round = getRow<MealRoundLike>(s, 'mealRound', input.roundId);
    if (!round) return '找不到這個統計';
    if (!roundOpen(round, nowMs, today)) return '已經截止，不能再回覆';
    const err = validateRoundReply(input);
    if (err) return err;
    const id = roundReplyId(input.roundId, me);
    const prev = getRow<RoundReplyLike>(s, 'mealRoundReply', id);
    const fields: RoundReplyLike = { roundId: input.roundId, memberId: me, want: input.want, item: input.want ? input.item?.trim() || null : null, qty: input.want ? input.qty ?? 1 : 0, repliedAt: nowMs };
    const undo: Mutation = prev
      ? { label: '復原回覆', ops: [create('mealRoundReply', id, { roundId: prev.roundId, memberId: prev.memberId, want: prev.want, item: prev.item ?? null, qty: prev.qty ?? 0, repliedAt: prev.repliedAt ?? nowMs })] }
      : { label: '復原回覆', ops: [del('mealRoundReply', id)] };
    return { label: input.want ? '回覆要' : '回覆不要', ops: [create('mealRoundReply', id, { ...fields })], undo };
  },
  /** 提前結束或重新開放（發起人或管理者） */
  closeRound(s: SyncState, roundId: string, closed: boolean, me: { id: string; role: string } | null): Mutation | string {
    const round = getRow<MealRoundLike>(s, 'mealRound', roundId);
    if (!round) return '找不到這個統計';
    if (!me || (round.createdBy !== me.id && me.role !== 'Admin')) return '只有發起人或管理者可以結束';
    return { label: closed ? '結束統計' : '重新開放統計', ops: [patch('mealRound', roundId, { closed })] };
  },
  /** 刪除臨時統計（軟刪除，發起人或管理者） */
  deleteRound(s: SyncState, roundId: string, me: { id: string; role: string } | null): Mutation | string {
    const round = getRow<MealRoundLike>(s, 'mealRound', roundId);
    if (!round) return '找不到這個統計';
    if (!me || (round.createdBy !== me.id && me.role !== 'Admin')) return '只有發起人或管理者可以刪除';
    return { label: '刪除統計', ops: [del('mealRound', roundId)] };
  },
  restoreRound(roundId: string): Mutation {
    return { label: '復原統計', ops: [restore('mealRound', roundId)] };
  },

  // ── 出席意願調查（#80 ②）──
  /** 發起調查（建立後只能延長、結束、採用；選項不再修改，避免已投的票對不上）；發起人＝建立紀錄的作者 */
  createPoll(input: { title: string; options: Array<{ label: string; date?: string | null; time?: string | null }>; multi: boolean; allowMaybe: boolean; allowGuests: boolean; deadline: string; note?: string | null }, nowMs: number): Mutation | string {
    const options = input.options.filter((o) => o.label.trim() || o.date).map((o, i) => ({ id: `o${i + 1}`, label: o.label.trim(), date: o.date || null, time: o.time || null }));
    const fields = { title: input.title.trim(), options, multi: input.multi, allowMaybe: input.allowMaybe, allowGuests: input.allowGuests, deadline: input.deadline, status: 'Open' as const, note: input.note?.trim() || null };
    // 發起人＝建立紀錄的作者（row.createdBy）
    const err = validatePoll(fields, nowMs);
    if (err) return err;
    const id = uuid();
    return { label: `發起調查「${fields.title}」`, ops: [create('poll', id, fields)], ids: { id } };
  },
  /** 回覆（每人一筆，只改自己的）；截止後不能改 */
  votePoll(s: SyncState, poll: PollLike, input: { memberId: string; answer: PollAnswer; choices: string[]; guests: number; note?: string | null }, nowMs: number): (Mutation & { undo: Mutation }) | string {
    const v = { answer: input.answer, choices: input.answer === 'No' ? [] : input.choices, guests: input.answer === 'No' ? 0 : input.guests };
    const err = validateVote(poll, v, nowMs);
    if (err) return err;
    const id = pollVoteId(poll.id, input.memberId);
    const prev = getRow<PollVoteLike>(s, 'pollVote', id);
    return {
      label: `回覆「${poll.title}」`, ops: [create('pollVote', id, { pollId: poll.id, memberId: input.memberId, ...v, note: input.note?.trim() || null })],
      undo: { label: '復原回覆', ops: [prev ? create('pollVote', id, { pollId: prev.pollId, memberId: prev.memberId, answer: prev.answer, choices: prev.choices, guests: prev.guests, note: prev.note ?? null }) : del('pollVote', id)] },
    };
  },
  /** 延長截止（已結束的也可以重新開放）；只有發起人或管理者 */
  extendPoll(s: SyncState, poll: PollLike, deadline: string, nowMs: number, me: string | null): (Mutation & { undo: Mutation }) | string {
    const deny = pollManagerError(s, poll.id, me);
    if (deny) return deny;
    if (poll.status === 'Adopted') return '已採用的調查不能延長';
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(deadline)) return '請選擇截止時間';
    if (pollDeadlineAt(deadline) <= nowMs) return '截止時間要晚於現在';
    return { label: '延長截止', ops: [patch('poll', poll.id, { deadline, status: 'Open' })], undo: { label: '復原截止時間', ops: [patch('poll', poll.id, { deadline: poll.deadline, status: poll.status })] } };
  },
  /** 提前結束；只有發起人或管理者 */
  closePoll(s: SyncState, poll: PollLike, me: string | null): (Mutation & { undo: Mutation }) | string {
    const deny = pollManagerError(s, poll.id, me);
    if (deny) return deny;
    if (poll.status !== 'Open') return '調查已結束';
    return { label: '結束調查', ops: [patch('poll', poll.id, { status: 'Closed' })], undo: { label: '復原結束', ops: [patch('poll', poll.id, { status: 'Open' })] } };
  },
  /**
   * 採用一個選項：建立行程（參加者＝選這個選項參加的成員）並把調查標成已採用；同一個 Mutation、同一個 operationId，
   * 復原時一起撤銷。參加者會收到通知（pollNotices）。
   */
  adoptPoll(s: SyncState, poll: PollLike, optionId: string, pick: { date?: string | null; time?: string | null }, nowMs: number, me: string | null): (Mutation & { undo: Mutation }) | string {
    const deny = pollManagerError(s, poll.id, me);
    if (deny) return deny;
    if (poll.status === 'Adopted') return '這個調查已經採用了';
    const ev = adoptedEvent(poll, optionId, liveRows<PollVoteLike>(s, 'pollVote').filter((v) => v.pollId === poll.id), liveRows<{ id: string }>(s, 'member').map((m) => m.id), pick);
    if (typeof ev === 'string') return ev;
    const eventId = uuid();
    const operationId = uuid();
    return {
      label: `採用「${poll.title}」`,
      ops: [create('planEvent', eventId, { ...ev, operationId }), patch('poll', poll.id, { status: 'Adopted', adoptedOption: optionId, planEventId: eventId, adoptedAt: nowMs, adoptedDate: ev.startDate, operationId })],
      ids: { eventId, operationId },
      undo: { label: '復原採用', ops: [del('planEvent', eventId), patch('poll', poll.id, { status: poll.status, adoptedOption: null, planEventId: null, adoptedAt: null, adoptedDate: null })] },
    };
  },
  /** 提醒未回覆（每天最多一次）：未回覆的人會收到新的一則通知與推播；只有發起人或管理者 */
  nudgePoll(s: SyncState, poll: PollLike, today: string, nowMs: number, me: string | null): (Mutation & { undo: Mutation }) | string {
    const deny = pollManagerError(s, poll.id, me);
    if (deny) return deny;
    if (pollState(poll, nowMs) !== 'Open') return '調查已截止';
    if (!canNudge(poll, today)) return '今天已經提醒過了，明天再提醒';
    return { label: '提醒未回覆', ops: [patch('poll', poll.id, { nudgedOn: today, nudgedAt: nowMs })], undo: { label: '復原提醒', ops: [patch('poll', poll.id, { nudgedOn: poll.nudgedOn ?? null, nudgedAt: poll.nudgedAt ?? null })] } };
  },
  /** 刪除（軟刪除）；只有發起人或管理者 */
  deletePoll(s: SyncState, id: string, me: string | null): Mutation | string {
    const deny = pollManagerError(s, id, me);
    if (deny) return deny;
    return { label: '刪除調查', ops: [del('poll', id)] };
  },
  restorePoll(id: string): Mutation {
    return { label: '復原調查', ops: [restore('poll', id)] };
  },

  // ── 紀念日（#80 ③）──
  saveAnniversary(existing: { id: string } | null, fields: Omit<AnniversaryLike, 'id'>, thisYear: number): Mutation | string {
    const f = { ...fields, name: fields.name.trim(), leap: fields.lunar ? !!fields.leap : false, year: fields.year ?? null, memberId: fields.memberId ?? null, giftBudget: fields.giftBudget ?? null, note: fields.note?.trim() || null, remindDays: [...new Set(fields.remindDays)].sort((a, b) => b - a) };
    const err = validateAnniversary(f, thisYear);
    if (err) return err;
    if (existing) return { label: `更新「${f.name}」`, ops: [patch('anniversary', existing.id, f)] };
    const id = uuid();
    return { label: `新增「${f.name}」`, ops: [create('anniversary', id, f)], ids: { id } };
  },
  deleteAnniversary(id: string): Mutation {
    return { label: '刪除紀念日', ops: [del('anniversary', id)] };
  },
  restoreAnniversary(id: string): Mutation {
    return { label: '復原紀念日', ops: [restore('anniversary', id)] };
  },
  /** 紀念日加採購（使用者在確認面板勾選後才呼叫）：已在採購清單的略過；來源記成這個紀念日；可復原 */
  anniversaryShopping(s: SyncState, a: Pick<AnniversaryLike, 'id' | 'name'>, names: string[]): (Mutation & { undo: Mutation }) | string {
    const pending = liveRows<ShoppingRow>(s, 'shopping').filter((r) => r.status === 'Pending');
    const items = liveRows<ItemRow>(s, 'item');
    const ops: OpDraft[] = [];
    for (const raw of names) {
      const name = raw.trim();
      if (!name) continue;
      const item = items.find((i) => i.name === name);
      if (pending.some((r) => (item ? r.itemId === item.id : r.name === name))) continue;
      ops.push(create('shopping', uuid(), { itemId: item?.id ?? null, name, quantity: 1, unit: item?.baseUnit ?? '個', source: 'Manual', status: 'Pending', checked: false, sourceRef: { module: 'plans', kind: 'anniversary', id: a.id, label: a.name } }));
    }
    if (!ops.length) return names.length ? '都已在採購清單上' : '請選擇要買的東西';
    return { label: `加入採購清單 ${ops.length} 項`, ops, undo: { label: '復原加入採購清單', ops: ops.map((o) => del('shopping', o.entityId)) } };
  },
  /** 紀念日記帳（使用者在確認面板確認金額後才呼叫）：共用帳支出，帶入禮物預算 */
  anniversaryEntry(a: Pick<AnniversaryLike, 'id' | 'name'>, input: { amount: number; date: string; note: string; paymentMethod: string }): Mutation | string {
    const m = ledgerMutations.addEntry({ type: 'Expense', amount: input.amount, date: input.date, category: 'other', paymentMethod: input.paymentMethod, note: input.note.trim() || `${a.name}禮物`, source: 'Manual', sourceRefId: a.id }, null);
    if (typeof m === 'string') return m;
    return { ...m, label: `記帳「${input.note.trim() || `${a.name}禮物`}」` };
  },
  saveGoal(existing: { id: string } | null, fields: { name: string; targetAmount: number; targetDate: string; color: string; startDate: string }): Mutation | string {
    if (!fields.name.trim()) return '請輸入目標名稱';
    if (!(fields.targetAmount > 0)) return '目標金額需大於 0';
    if (fields.targetDate <= fields.startDate) return '目標日需晚於今天';
    if (existing) return { label: '更新目標', ops: [patch('savingsGoal', existing.id, { ...fields, name: fields.name.trim() })] };
    const id = uuid();
    return { label: `新增目標「${fields.name.trim()}」`, ops: [create('savingsGoal', id, { ...fields, name: fields.name.trim() })], ids: { id } };
  },
  deleteGoal(id: string): Mutation {
    return { label: '刪除目標', ops: [del('savingsGoal', id)] };
  },
  restoreGoal(id: string): Mutation {
    return { label: '復原目標', ops: [restore('savingsGoal', id)] };
  },
  /** 存入：寫入家計簿「儲蓄」轉帳（不計支出） */
  deposit(goal: { id: string; name: string }, amount: number, date: string, memberId: string | null): Mutation | string {
    if (!(amount > 0)) return '金額需大於 0';
    const id = uuid();
    const entryId = uuid();
    return {
      label: `存入「${goal.name}」`,
      ops: [
        create('savingsDeposit', id, { goalId: goal.id, amount, date, userId: memberId, ledgerEntryId: entryId }),
        entryOp(entryId, { type: 'Transfer', amount, date, category: 'savings', paymentMethod: 'Bank', note: `存入「${goal.name}」`, source: 'Manual', sourceRefId: id }, null, undefined, null),
      ],
      ids: { id, entryId },
    };
  },
  undoDeposit(depositId: string, entryId: string): Mutation {
    return { label: '取消存入', ops: [del('savingsDeposit', depositId), del('ledgerEntry', entryId)] };
  },
  restoreDeposit(depositId: string, entryId: string): Mutation {
    return { label: '復原存入', ops: [restore('savingsDeposit', depositId), restore('ledgerEntry', entryId)] };
  },
};
