/**
 * 農曆換算（#80 紀念日；#64 生活資訊可共用）：查表（lunarData.ts，1901–2099），不需網路、不需套件。
 * - lunarToSolar：閏月規則＝指定閏月但那年沒有該閏月時用一般月份；日數超過該月（30 日遇小月）用該月最後一天
 */
import { LUNAR_FIRST_YEAR, LUNAR_START, LUNAR_YEARS } from './lunarData';

export interface LunarDate { year: number; month: number; day: number; leap: boolean }
export const LUNAR_LAST_YEAR = LUNAR_FIRST_YEAR + LUNAR_YEARS.length - 1;

const DAY = 86400000;
const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

interface YearInfo { start: number; months: Array<{ month: number; leap: boolean; days: number }> }
const cache: YearInfo[] = [];
function info(i: number): YearInfo {
  if (cache[i]) return cache[i];
  let start = toMs(LUNAR_START);
  for (let k = 0; k < i; k++) start += yearDays(k) * DAY;
  const code = LUNAR_YEARS[i];
  const leap = (code >> 13) & 0xf;
  const months: YearInfo['months'] = [];
  for (let n = 0, m = 1; n < (leap ? 13 : 12); n++) {
    const isLeap = leap > 0 && n === leap;
    months.push({ month: isLeap ? leap : m, leap: isLeap, days: code & (1 << n) ? 30 : 29 });
    if (!isLeap) m++;
  }
  cache[i] = { start, months };
  return cache[i];
}
function yearDays(i: number): number {
  const code = LUNAR_YEARS[i];
  const n = (code >> 13) & 0xf ? 13 : 12;
  let d = 0;
  for (let k = 0; k < n; k++) d += code & (1 << k) ? 30 : 29;
  return d;
}

/** 這一年的閏月（0＝沒有） */
export const leapMonthOf = (year: number) => (year < LUNAR_FIRST_YEAR || year > LUNAR_LAST_YEAR ? 0 : (LUNAR_YEARS[year - LUNAR_FIRST_YEAR] >> 13) & 0xf);

/** 國曆 → 農曆（超出範圍回傳 null） */
export function solarToLunar(date: string): LunarDate | null {
  const ms = toMs(date);
  if (Number.isNaN(ms) || ms < toMs(LUNAR_START)) return null;
  for (let i = 0; i < LUNAR_YEARS.length; i++) {
    const y = info(i);
    let off = Math.round((ms - y.start) / DAY);
    if (off >= yearDays(i)) continue;
    for (const m of y.months) {
      if (off < m.days) return { year: LUNAR_FIRST_YEAR + i, month: m.month, day: off + 1, leap: m.leap };
      off -= m.days;
    }
  }
  return null;
}

/**
 * 農曆 → 國曆：leap 指定閏月但那年沒有該閏月時用一般月份；day 超過該月天數時用該月最後一天。
 * 超出範圍回傳 null。
 */
export function lunarToSolar(year: number, month: number, day: number, leap = false): string | null {
  if (year < LUNAR_FIRST_YEAR || year > LUNAR_LAST_YEAR || month < 1 || month > 12 || day < 1 || day > 30) return null;
  const y = info(year - LUNAR_FIRST_YEAR);
  const useLeap = leap && leapMonthOf(year) === month;
  let off = 0;
  for (const m of y.months) {
    if (m.month === month && m.leap === useLeap) return toIso(y.start + (off + Math.min(day, m.days) - 1) * DAY);
    off += m.days;
  }
  return null;
}

const MONTH_NAME = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
const DAY_NAME = (d: number) => (d === 10 ? '初十' : d === 20 ? '二十' : d === 30 ? '三十' : `${['初', '十', '廿'][Math.floor((d - 1) / 10)]}${'一二三四五六七八九十'[(d - 1) % 10]}`);
/** 「閏六月初一」「正月十五」 */
export const lunarLabel = (month: number, day: number, leap = false) => `${leap ? '閏' : ''}${MONTH_NAME[month - 1]}月${DAY_NAME(day)}`;
