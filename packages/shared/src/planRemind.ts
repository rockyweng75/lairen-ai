/**
 * 家庭計劃提醒（#44）：依待辦／行程的提醒設定算出提醒時刻，並轉成通知中心與本機推播用的提醒。
 * 只算時間與文字，誰收到、勿擾延後、已送出不重送由通知規則（notifications.ts）處理。
 */
import { dateAt, DEFAULT_EVENING, type Delivery, type NotifyCategory, type NotifySettings, type PlannedPush, afterQuiet } from './notifications';
import { currentTodoOccurrence, isShoppingTrip, occurrencesInRange, type PlanEventLike } from './plans';
import { weekdayOf } from './period';
import { addDays } from './stock';
import type { BookingLike } from './vehicleCare';

/** 提前預排推播的天數（App 開著時每次資料變動都會重排） */
export const REMIND_HORIZON_DAYS = 14;
/** 車輛預約開始前幾分鐘提醒預約人 */
export const BOOKING_REMIND_MINUTES = 30;

const taipeiDate = (ms: number) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
const timeOf = (e: Pick<PlanEventLike, 'allDay' | 'startTime'>) => (!e.allDay && e.startTime && /^\d{2}:\d{2}$/.test(e.startTime) ? e.startTime : null);

/**
 * 某一次的提醒時刻（毫秒；不提醒回 null）：
 * - 準時：有時間＝當天該時間；整天＝當天摘要時間
 * - 開始前 N 分鐘：有時間＝開始前 N 分鐘（可能跨到前一天）；整天＝當天摘要時間
 * - 前一天：前一天同一時間（整天＝前一天摘要時間）
 * - 前一天晚上：前一天的「晚上提醒時間」（個人設定，未設定 20:00）
 */
export function remindAt(e: Pick<PlanEventLike, 'allDay' | 'startTime' | 'remind' | 'remindMinutes'>, occurrence: string, s: NotifySettings): number | null {
  const time = timeOf(e);
  switch (e.remind) {
    case 'OnTime': return dateAt(occurrence, time ?? s.digestTime);
    case 'Min30': return time ? dateAt(occurrence, time) - (e.remindMinutes ?? 30) * 60000 : dateAt(occurrence, s.digestTime);
    case 'Day1': return dateAt(addDays(occurrence, -1), time ?? s.digestTime);
    case 'Evening': return dateAt(addDays(occurrence, -1), s.eveningTime ?? DEFAULT_EVENING);
    default: return null;
  }
}

/** 相對日期：「今天」「明天」「11/22（六）」；過了的寫「逾期 N 天」 */
export function relativeDay(date: string, ref: string): string {
  if (date === ref) return '今天';
  if (date === addDays(ref, 1)) return '明天';
  if (date < ref) return `逾期 ${Math.round((Date.parse(ref) - Date.parse(date)) / 86400000)} 天`;
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}（${'日一二三四五六'[weekdayOf(date)]}）`;
}

/**
 * 提醒內文（以 ref 這天的角度寫）：預約採購「今天 10:00 採購・6 項」「明天採購・6 項」；
 * 行程「明天 09:00 開始」；待辦「今天 15:00」「逾期 2 天」
 */
export function reminderBody(e: Pick<PlanEventLike, 'kind' | 'allDay' | 'startTime' | 'source'>, occurrence: string, ref: string, tripCount?: number): string {
  const day = relativeDay(occurrence, ref);
  const time = timeOf(e);
  const when = time && occurrence >= ref ? `${day} ${time}` : day;
  if (isShoppingTrip(e)) return `${when}${occurrence >= ref ? ' 採購' : ''}${tripCount != null ? `・${tripCount} 項` : ''}`.replace(/^(今天|明天) 採購/, '$1採購');
  if (e.kind === 'Event') return `${when} 開始`;
  return when;
}

export interface PlanReminder {
  /** 通知 key：待辦沿用 `todo:<id>:<日期>`（和通知中心同一則）、行程 `plan:<id>:<日期>`、預約 `veh:booking:<id>:<開始>` */
  key: string;
  category: NotifyCategory;
  at: number;
  /** 收件對象（空＝全家，依通知規則「誰收到」） */
  owners: string[];
  /** 只通知 owners（車輛預約只提醒預約人，不受「誰收到」影響） */
  ownersOnly: boolean;
  title: string;
  body: string;
  url: string;
  ref: Record<string, string>;
  /** 過了這個時間就不再顯示（行程結束、預約開始） */
  until: number | null;
}

export interface PlanSets { done: Map<string, Set<string>>; exceptions: Map<string, Set<string>> }

/** 點推播要開的畫面：待辦開待辦清單並打開這一則（預約採購＝即時清單＋完成採購）；行程開月曆那天 */
export const planUrl = (e: Pick<PlanEventLike, 'id' | 'kind'>, occurrence: string) => (e.kind === 'Todo' ? `/plans/todos?open=${e.id}` : `/plans?date=${occurrence}`);

/**
 * 家庭計劃的提醒：提醒時刻在 nowMs＋horizonDays 之內、還沒結束的。
 * 待辦只看目前要做的那一次（完成或略過後自然換成下一次；刪除就沒有），行程看每一次出現。
 */
export function planReminders(events: PlanEventLike[], sets: PlanSets, s: NotifySettings, nowMs: number, opts: { horizonDays?: number; tripCount?: (e: PlanEventLike) => number } = {}): PlanReminder[] {
  const horizon = nowMs + (opts.horizonDays ?? REMIND_HORIZON_DAYS) * 86400000;
  const today = taipeiDate(nowMs);
  const out: PlanReminder[] = [];
  for (const e of events) {
    if (e.remind === 'None') continue;
    const occs: string[] = [];
    if (e.kind === 'Todo') {
      const due = currentTodoOccurrence(e, sets.done.get(e.id) ?? new Set(), sets.exceptions.get(e.id) ?? new Set());
      if (due) occs.push(due);
    } else {
      const seen = new Set<string>();
      for (const o of occurrencesInRange(e, addDays(today, -1), addDays(today, (opts.horizonDays ?? REMIND_HORIZON_DAYS) + 2), sets.exceptions.get(e.id))) if (!seen.has(o.occurrence)) { seen.add(o.occurrence); occs.push(o.occurrence); }
    }
    for (const occ of occs) {
      const at = remindAt(e, occ, s);
      if (at == null || at > horizon) continue;
      const span = e.endDate ? Math.round((Date.parse(e.endDate) - Date.parse(e.startDate)) / 86400000) : 0;
      // 行程：結束那天過完就不提醒；待辦一直留到完成
      const until = e.kind === 'Event' ? dateAt(addDays(occ, span + 1), '00:00') : null;
      if (until != null && until <= nowMs) continue;
      out.push({
        key: `${e.kind === 'Todo' ? 'todo' : 'plan'}:${e.id}:${occ}`, category: 'Todo', at, owners: e.assignees, ownersOnly: false,
        title: e.title, body: reminderBody(e, occ, taipeiDate(Math.max(at, nowMs)), opts.tripCount && isShoppingTrip(e) ? opts.tripCount(e) : undefined),
        url: planUrl(e, occ), ref: { eventId: e.id, date: occ }, until,
      });
    }
  }
  return out;
}

const bookingMs = (dt: string) => Date.parse(`${dt}:00+08:00`);

/** 車輛預約：開始前 30 分鐘提醒預約人（取消、保養停用、已開始的不提醒） */
export function bookingReminders(list: BookingLike[], nowMs: number, carName: (id: string) => string, horizonDays = REMIND_HORIZON_DAYS): PlanReminder[] {
  const out: PlanReminder[] = [];
  for (const b of list) {
    if (b.cancelled || b.kind !== 'Use' || b.returnedAt) continue;
    const start = bookingMs(b.start);
    const at = start - BOOKING_REMIND_MINUTES * 60000;
    if (start <= nowMs || at > nowMs + horizonDays * 86400000) continue;
    out.push({
      key: `veh:booking:${b.id}:${b.start}`, category: 'Vehicle', at, owners: [b.memberId], ownersOnly: true,
      title: `${carName(b.vehicleId)}預約快開始了`, body: `${relativeDay(b.start.slice(0, 10), taipeiDate(Math.max(at, nowMs)))} ${b.start.slice(11, 16)} 開始，還車時間 ${b.end.slice(11, 16)}`,
      url: '/vehicle/booking', ref: { vehicleId: b.vehicleId, bookingId: b.id }, until: start,
    });
  }
  return out;
}

/**
 * 還沒到時間的提醒先排成本機推播（App 關著也會準時送）：提醒時刻在未來、類別沒關閉、沒送過、不是已完成或略過的。
 * 到了時間會出現在通知中心，key 相同所以不重送。
 */
export function upcomingPushes(list: PlanReminder[], prefs: Record<NotifyCategory, Delivery>, s: NotifySettings, nowMs: number, skip: Set<string>): PlannedPush[] {
  const out: PlannedPush[] = [];
  for (const r of list) {
    if (r.at <= nowMs || skip.has(r.key) || prefs[r.category] === 'Off') continue;
    const at = afterQuiet(r.at, s);
    out.push({ id: r.key, at, title: r.title, body: r.body, keys: [r.key], url: r.url });
  }
  return out.sort((a, b) => a.at - b.at);
}
