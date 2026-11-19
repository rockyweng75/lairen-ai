/** 生活資訊共用的台北時間工具（台灣不實施日光節約，固定 UTC+8） */
const TZ = 8 * 3600_000;

/** ms → 台北日期 YYYY-MM-DD */
export const taipeiDate = (ms: number) => new Date(ms + TZ).toISOString().slice(0, 10);
/** ms → 台北時間 HH:mm */
export const taipeiTime = (ms: number) => new Date(ms + TZ).toISOString().slice(11, 16);
/** ms → 台北星期（0＝週日） */
export const taipeiWeekday = (ms: number) => new Date(ms + TZ).getUTCDay();
/** 台北時間 YYYY-MM-DD［HH:mm］→ ms */
export const taipeiMs = (date: string, time = '00:00') => Date.parse(`${date}T${time}:00+08:00`);
export const shiftDate = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400_000).toISOString().slice(0, 10);
export const weekdayOfDate = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const WEEKDAY_ZH = '日一二三四五六';
