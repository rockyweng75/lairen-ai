import { longHolidays, type CalendarDay } from './life/calendar';
import { affected, type Suspension } from './life/suspension';
import { shiftDate, weekdayOfDate } from './life/time';

/**
 * 家庭計劃月曆（#83）：格子內容排序、+N、跨格色條切段、假日判斷（人事行政總處辦公日曆）。
 * 純函式，App 只負責畫。
 */

// ── 假日 ──

export interface OfficeCalendar {
  days: Map<string, CalendarDay>;
  /** 有資料的年度（沒有資料的年度只把週末當假日） */
  years: Set<number>;
}

export function officeCalendar(list: CalendarDay[]): OfficeCalendar {
  const days = new Map<string, CalendarDay>();
  const years = new Set<number>();
  for (const d of list) {
    days.set(d.date, d);
    years.add(Number(d.date.slice(0, 4)));
  }
  return { days, years };
}

export interface DayInfo {
  /** 放假（週末、國定假日、彈性放假；補班日不算） */
  off: boolean;
  /** 補班：週末但要上班 */
  makeup: boolean;
  /** 假日名稱（CSV 備註欄，例「國慶日」「調整放假」）；一般週末沒有 */
  name: string | null;
  /** 這天所屬年度有辦公日曆資料 */
  known: boolean;
}

const weekend = (date: string) => [0, 6].includes(weekdayOfDate(date));
/** 備註只寫星期的不是假日名稱；補班的備註（補行上班）不當名稱 */
const holidayName = (note: string) => (note && !/^(星期|週)/.test(note) && !/上班/.test(note) ? note : null);

export function dayInfo(date: string, cal: OfficeCalendar | null): DayInfo {
  const known = !!cal?.years.has(Number(date.slice(0, 4)));
  const d = known ? cal!.days.get(date) : undefined;
  if (!d) return { off: weekend(date), makeup: false, name: null, known };
  return { off: d.holiday, makeup: !d.holiday && weekend(date), name: d.holiday ? holidayName(d.note) : null, known };
}

/** 月份標題下方的連假提示（≥ 3 天，與該月重疊）：「12/25–12/27 連假 3 天」 */
export function monthLongHolidays(list: CalendarDay[], month: string): string[] {
  const from = `${month}-01`;
  const to = `${month}-31`;
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
  return longHolidays(list)
    .filter((h) => h.to >= from && h.from <= to)
    .map((h) => `${md(h.from)}–${md(h.to)} ${h.name !== '連假' ? `${h.name} ` : ''}連假 ${h.days} 天`);
}

/**
 * 停班停課公告標在哪幾天：公告的更新日（沒有就用今天）；原文寫「明天／明日」的標隔天。
 * 公告超過 1 天前（快取舊資料）不標。
 */
export function suspensionDates(s: Suspension | null, today: string): string[] {
  if (!s?.active) return [];
  const hit = affected(s);
  if (!hit.length) return [];
  const m = s.updatedAt?.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  const base = m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : today;
  if (base < shiftDate(today, -1)) return [];
  const text = hit.map((e) => e.text).join(' ');
  const out = new Set<string>();
  const tomorrow = /明天|明日/.test(text);
  if (/今天|今日/.test(text) || !tomorrow) out.add(base);
  if (tomorrow) out.add(shiftDate(base, 1));
  return [...out].sort();
}

// ── 格子內容 ──

export interface CalEntry {
  /** 唯一鍵（行程 id＋該次日期） */
  key: string;
  title: string;
  /** 這次的第一天與最後一天（單天兩者相同） */
  start: string;
  end: string;
  allDay: boolean;
  time: string | null;
  done: boolean;
  /** 顏色分類（App 依此選色：event／todo／模組名稱） */
  tone: string;
}

const spanOf = (e: CalEntry) => Math.round((Date.parse(e.end) - Date.parse(e.start)) / 86400000);

/** 排序：未完成在前 → 多天（較長）在前 → 開始日早 → 整天在前 → 時間 → 標題 */
export function compareEntries(a: CalEntry, b: CalEntry): number {
  return Number(a.done) - Number(b.done)
    || spanOf(b) - spanOf(a)
    || a.start.localeCompare(b.start)
    || Number(b.allDay) - Number(a.allDay)
    || (a.time ?? '').localeCompare(b.time ?? '')
    || a.title.localeCompare(b.title)
    || a.key.localeCompare(b.key);
}

/** 單一格子：顯示前 max 筆，其餘算成 +N */
export function cellEntries(entries: CalEntry[], date: string, max = 2): { shown: CalEntry[]; more: number } {
  const list = entries.filter((e) => e.start <= date && e.end >= date).sort(compareEntries);
  return { shown: list.slice(0, max), more: Math.max(0, list.length - max) };
}

export interface CalSegment {
  entry: CalEntry;
  /** 從第幾欄開始（0＝星期日）、跨幾欄 */
  col: number;
  span: number;
  /** 第幾條（0 起） */
  lane: number;
  /** 這段之前／之後還有（跨週） */
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/**
 * 一週的格子排版：多天行程畫成同週連續的色條（跨週切段），單天項目填空位；
 * 每格最多 rows 條，放不下的計入該格 +N。
 */
export function layoutWeek(week: string[], entries: CalEntry[], rows = 2): { segments: CalSegment[]; more: number[] } {
  const first = week[0];
  const last = week[week.length - 1];
  const lanes: Array<Array<boolean>> = [];
  const free = (lane: number, a: number, b: number) => { for (let c = a; c <= b; c++) if (lanes[lane]?.[c]) return false; return true; };
  const segments: CalSegment[] = [];
  const more = week.map(() => 0);
  for (const e of entries.filter((x) => x.start <= last && x.end >= first).sort(compareEntries)) {
    const a = Math.max(0, week.indexOf(e.start < first ? first : e.start));
    const b = week.indexOf(e.end > last ? last : e.end);
    let lane = 0;
    while (!free(lane, a, b)) lane++;
    lanes[lane] ??= week.map(() => false);
    for (let c = a; c <= b; c++) lanes[lane][c] = true;
    if (lane < rows) segments.push({ entry: e, col: a, span: b - a + 1, lane, continuesBefore: e.start < first, continuesAfter: e.end > last });
    else for (let c = a; c <= b; c++) more[c]++;
  }
  return { segments, more };
}

/** 月曆 6 週（42 天），從包含 1 號那週的星期日開始 */
export function monthGrid(month: string): string[][] {
  const first = `${month}-01`;
  const start = shiftDate(first, -weekdayOfDate(first));
  return Array.from({ length: 6 }, (_, r) => Array.from({ length: 7 }, (_, c) => shiftDate(start, r * 7 + c)));
}

/** 清單檢視的範圍：本月 1 號到月底後 30 天 */
export function listRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { from: `${month}-01`, to: shiftDate(lastDay, 30) };
}
