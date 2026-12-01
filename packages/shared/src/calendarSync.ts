/**
 * 同步到手機月曆（#80 ④）：單向寫入手機內建月曆（Android Calendar Provider，由手機的 Google 帳號同步到雲端）。
 * - 純函式：App 資料 → 要寫入的月曆項目（CalItem）→ 和裝置上的對照表比對 → 新增／修改／刪除
 * - 對照表（App 項目 key ↔ 月曆事件 id）只存在這台手機，不寫變更紀錄、不同步；每台各自開啟
 * - 重複規則轉成 RRULE（.ics 匯出用完整 RRULE＋EXDATE；手機月曆能用簡單規則就用，否則展開成單次事件）
 * - 網頁版改為匯出 .ics
 */
import { addDays } from './stock';
import { weekdayOf } from './period';
import { occurrencesInRange, visibleTo, type PlanEventLike, type Repeat } from './plans';
import { nextAnniversary, nthLabel, type AnniversaryLike } from './anniversary';

export interface CalSyncPrefs {
  enabled: boolean;
  calendarId: string | null;
  calendarTitle: string | null;
  /** 行程（我的＋全家） */
  plans: boolean;
  anniversaries: boolean;
  /** 預約採購 */
  trips: boolean;
  /** 車輛預約（只寫我自己的預約） */
  bookings: boolean;
  /** 在家庭計劃月曆顯示手機月曆的行程（只讀、不存進 App） */
  showExternal: boolean;
}
export const DEFAULT_CAL_SYNC: CalSyncPrefs = { enabled: false, calendarId: null, calendarTitle: null, plans: true, anniversaries: true, trips: false, bookings: false, showExternal: false };

export function normalizeCalSync(v: Partial<CalSyncPrefs> | null | undefined): CalSyncPrefs {
  const b = (x: unknown, d: boolean) => (typeof x === 'boolean' ? x : d);
  return {
    enabled: b(v?.enabled, false) && typeof v?.calendarId === 'string', calendarId: typeof v?.calendarId === 'string' ? v.calendarId : null, calendarTitle: typeof v?.calendarTitle === 'string' ? v.calendarTitle : null,
    plans: b(v?.plans, true), anniversaries: b(v?.anniversaries, true), trips: b(v?.trips, false), bookings: b(v?.bookings, false), showExternal: b(v?.showExternal, false),
  };
}

export type CalFrequency = 'weekly' | 'monthly' | 'yearly';
export interface CalItem {
  /** 對照 key：`plan:<id>`、`plan:<id>:<日期>`（展開的單次）、`anniv:<id>:<日期>`、`trip:<id>:<日期>`、`booking:<id>` */
  key: string;
  title: string;
  notes: string;
  allDay: boolean;
  /** 開始、結束（整天＝日期 YYYY-MM-DD，結束為最後一天；有時間＝台北 YYYY-MM-DDTHH:MM） */
  start: string;
  end: string;
  /** .ics 用的完整 RRULE（不含 "RRULE:"） */
  rrule: string | null;
  /** 單次刪除的日期（.ics EXDATE） */
  exdates: string[];
  /** 手機月曆可直接用的簡單重複（沒有就是單次或已展開） */
  recurrence: { frequency: CalFrequency } | null;
  /** 內容雜湊：不同才更新 */
  hash: string;
}

const DAY_CODE = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/**
 * 重複規則 → RRULE，與 App 的規則一致：每月遇到沒有的日子取當月最後一天、2/29 每年取 2/28（用 BYSETPOS=-1 表達）。
 */
export function toRRule(repeat: Repeat, startDate: string): string | null {
  if (repeat === 'None') return null;
  if (repeat === 'Weekly') return `FREQ=WEEKLY;BYDAY=${DAY_CODE[weekdayOf(startDate)]}`;
  const m = Number(startDate.slice(5, 7));
  const d = Number(startDate.slice(8, 10));
  const days = (from: number) => Array.from({ length: d - from + 1 }, (_, i) => from + i).join(',');
  if (repeat === 'Monthly') return d <= 28 ? `FREQ=MONTHLY;BYMONTHDAY=${d}` : `FREQ=MONTHLY;BYMONTHDAY=${days(28)};BYSETPOS=-1`;
  return m === 2 && d === 29 ? 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1' : `FREQ=YEARLY;BYMONTH=${m};BYMONTHDAY=${d}`;
}

/** 手機月曆的簡單重複能不能完整表達（每月 29 日以後、2/29、有單次刪除的要展開） */
export function simpleRecurrence(repeat: Repeat, startDate: string, exdates: readonly string[]): { frequency: CalFrequency } | null {
  if (repeat === 'None' || exdates.length) return null;
  const d = Number(startDate.slice(8, 10));
  if (repeat === 'Monthly' && d > 28) return null;
  if (repeat === 'Yearly' && startDate.slice(5) === '02-29') return null;
  return { frequency: repeat === 'Weekly' ? 'weekly' : repeat === 'Monthly' ? 'monthly' : 'yearly' };
}

const hashOf = (x: Omit<CalItem, 'hash' | 'key'>) => {
  const s = JSON.stringify(x);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};
const item = (key: string, x: Omit<CalItem, 'hash' | 'key'>): CalItem => ({ key, ...x, hash: hashOf(x) });

const plusMinutes = (date: string, hhmm: string, min: number) => {
  const ms = Date.parse(`${date}T${hhmm}:00+08:00`) + min * 60000;
  return new Date(ms + 8 * 3600000).toISOString().slice(0, 16);
};

export interface CalSource {
  today: string;
  me: string;
  events: PlanEventLike[];
  /** 單次刪除（行程 id → 日期） */
  exceptions: Map<string, Set<string>>;
  /** 預約採購目前要做的那一次 */
  trips: Array<{ event: PlanEventLike; due: string }>;
  anniversaries: AnniversaryLike[];
  bookings: Array<{ id: string; memberId: string; start: string; end: string; title: string; cancelled?: boolean }>;
}

/** 展開的範圍：之前 7 天到之後 180 天 */
export const EXPAND_DAYS = 180;

/**
 * 要寫入手機月曆的項目：行程（我的＋全家；不含待辦）、紀念日（農曆展開下兩次）、預約採購（目前這一次）、我的車輛預約。
 */
export function calendarItems(src: CalSource, prefs: Pick<CalSyncPrefs, 'plans' | 'anniversaries' | 'trips' | 'bookings'>): CalItem[] {
  const out: CalItem[] = [];
  const from = addDays(src.today, -7);
  const to = addDays(src.today, EXPAND_DAYS);
  if (prefs.plans) {
    for (const e of src.events) {
      if (e.kind !== 'Event' || !visibleTo(e, src.me)) continue;
      const ex = [...(src.exceptions.get(e.id) ?? [])].sort();
      const span = e.endDate ? Math.round((Date.parse(e.endDate) - Date.parse(e.startDate)) / 86400000) : 0;
      const at = (date: string) => (e.allDay || !e.startTime ? { allDay: true, start: date, end: addDays(date, span) } : { allDay: false, start: `${date}T${e.startTime}`, end: plusMinutes(addDays(date, span), e.startTime, 60) });
      const rec = simpleRecurrence(e.repeat, e.startDate, ex);
      if (e.repeat === 'None' || rec) {
        if (e.repeat === 'None' && addDays(e.startDate, span) < from) continue;
        out.push(item(`plan:${e.id}`, { title: e.title, notes: e.prep?.length ? `要準備：${e.prep.join('、')}` : '', ...at(e.startDate), rrule: toRRule(e.repeat, e.startDate), exdates: [], recurrence: rec }));
      } else {
        for (const o of occurrencesInRange(e, from, to, new Set(ex))) {
          if (o.date !== o.occurrence) continue;
          out.push(item(`plan:${e.id}:${o.occurrence}`, { title: e.title, notes: '', ...at(o.occurrence), rrule: null, exdates: [], recurrence: null }));
        }
      }
    }
  }
  if (prefs.trips) {
    for (const t of src.trips) {
      if (t.due < from) continue;
      const time = t.event.allDay || !t.event.startTime ? null : t.event.startTime;
      out.push(item(`trip:${t.event.id}:${t.due}`, { title: t.event.title, notes: '預約採購', allDay: !time, start: time ? `${t.due}T${time}` : t.due, end: time ? plusMinutes(t.due, time, 60) : t.due, rrule: null, exdates: [], recurrence: null }));
    }
  }
  if (prefs.anniversaries) {
    for (const a of src.anniversaries) {
      let cursor = src.today;
      for (let i = 0; i < 2; i++) {
        const n = nextAnniversary(a, cursor);
        if (!n) break;
        const nth = nthLabel(a.kind, n.nth);
        out.push(item(`anniv:${a.id}:${n.date}`, { title: nth ? `${a.name}（${nth}）` : a.name, notes: a.note ?? '', allDay: true, start: n.date, end: n.date, rrule: null, exdates: [], recurrence: null }));
        cursor = addDays(n.date, 1);
      }
    }
  }
  if (prefs.bookings) {
    for (const b of src.bookings) {
      if (b.cancelled || b.memberId !== src.me || b.end.slice(0, 10) < from) continue;
      out.push(item(`booking:${b.id}`, { title: b.title, notes: '車輛預約', allDay: false, start: b.start, end: b.end, rrule: null, exdates: [], recurrence: null }));
    }
  }
  return out;
}

export type CalMap = Record<string, { eventId: string; hash: string }>;
export interface CalDiff {
  create: CalItem[];
  update: Array<{ eventId: string; item: CalItem }>;
  remove: Array<{ key: string; eventId: string }>;
}

/** 對照表比對：新的建立、內容變了更新、App 已刪除（或不再同步）的刪除 */
export function diffCalendar(items: readonly CalItem[], map: CalMap): CalDiff {
  const want = new Map(items.map((i) => [i.key, i]));
  const out: CalDiff = { create: [], update: [], remove: [] };
  for (const i of items) {
    const m = map[i.key];
    if (!m) out.create.push(i);
    else if (m.hash !== i.hash) out.update.push({ eventId: m.eventId, item: i });
  }
  for (const [key, m] of Object.entries(map)) if (!want.has(key)) out.remove.push({ key, eventId: m.eventId });
  return out;
}

// ── .ics 匯出（網頁版）──
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (line: string) => {
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (bytes + n > 74) { out.push(cur); cur = ' '; bytes = 1; }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n');
};
const ymd = (d: string) => d.replace(/-/g, '');
const utc = (local: string) => new Date(Date.parse(`${local}:00+08:00`)).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';

/** 匯出 .ics（RFC 5545）：整天用 VALUE=DATE（DTEND 為隔天），有時間轉成 UTC；重複規則 RRULE＋EXDATE */
export function toIcs(items: readonly CalItem[], nowMs: number, calName = '來人 家庭計劃'): string {
  const stamp = new Date(nowMs).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//lairen//family-plans//ZH-TW', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(calName)}`, 'X-WR-TIMEZONE:Asia/Taipei'];
  for (const i of items) {
    lines.push('BEGIN:VEVENT', `UID:${i.key}@lairen`, `DTSTAMP:${stamp}`, `SUMMARY:${esc(i.title)}`);
    if (i.allDay) lines.push(`DTSTART;VALUE=DATE:${ymd(i.start)}`, `DTEND;VALUE=DATE:${ymd(addDays(i.end, 1))}`);
    else lines.push(`DTSTART:${utc(i.start)}`, `DTEND:${utc(i.end)}`);
    if (i.rrule) lines.push(`RRULE:${i.rrule}`);
    for (const x of i.exdates) lines.push(i.allDay ? `EXDATE;VALUE=DATE:${ymd(x)}` : `EXDATE:${utc(`${x}${i.start.slice(10)}`)}`);
    if (i.notes) lines.push(`DESCRIPTION:${esc(i.notes)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** .ics 用的項目：重複行程不展開，改用完整 RRULE＋EXDATE */
export function icsItems(src: CalSource, prefs: Pick<CalSyncPrefs, 'plans' | 'anniversaries' | 'trips' | 'bookings'>): CalItem[] {
  const list = calendarItems(src, { ...prefs, plans: false });
  if (!prefs.plans) return list;
  const out: CalItem[] = [];
  for (const e of src.events) {
    if (e.kind !== 'Event' || !visibleTo(e, src.me)) continue;
    const span = e.endDate ? Math.round((Date.parse(e.endDate) - Date.parse(e.startDate)) / 86400000) : 0;
    const timed = !e.allDay && !!e.startTime;
    const ex = [...(src.exceptions.get(e.id) ?? [])].sort();
    if (e.repeat === 'None' && addDays(e.startDate, span) < addDays(src.today, -7)) continue;
    out.push(item(`plan:${e.id}`, {
      title: e.title, notes: e.prep?.length ? `要準備：${e.prep.join('、')}` : '', allDay: !timed,
      start: timed ? `${e.startDate}T${e.startTime}` : e.startDate, end: timed ? plusMinutes(addDays(e.startDate, span), e.startTime!, 60) : addDays(e.startDate, span),
      rrule: toRRule(e.repeat, e.startDate), exdates: ex, recurrence: null,
    }));
  }
  return [...out, ...list];
}
