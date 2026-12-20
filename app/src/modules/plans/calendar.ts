import { addDays, cachedCalendar, type CalEntry, type CalendarDay, type Suspension } from '@home/shared';
import { lifeFetcher } from '../life/data';
import type { DayItem } from './data';

/**
 * 家庭計劃月曆（#83）App 端：行程 → 格子項目；辦公日曆與停班課只讀 lifeFetcher 的快取。
 * 辦公日曆不論生活資訊模組是否開啟都會抓（lifeFetcher 的 alwaysOn），停班課只用生活資訊抓過的快取。
 */

/** 顏色分類：有來源的用來源模組色（預約採購、車輛預約）、待辦 todo、行程 event */
export const toneOf = (it: DayItem): string => it.event.source?.module && it.event.source.module !== 'plans' ? it.event.source.module : it.event.kind === 'Todo' ? 'todo' : 'event';

/** 每次出現只算一筆（多天行程每天都會出現在 itemsInRange） */
export function calEntries(items: DayItem[]): CalEntry[] {
  const out = new Map<string, CalEntry>();
  for (const it of items) {
    const key = `${it.event.id}@${it.occurrence}`;
    if (out.has(key)) continue;
    const span = it.event.endDate ? Math.round((Date.parse(it.event.endDate) - Date.parse(it.event.startDate)) / 86400000) : 0;
    out.set(key, { key, title: it.event.title, start: it.occurrence, end: addDays(it.occurrence, Math.max(0, span)), allDay: it.event.allDay, time: it.event.allDay ? null : it.event.startTime ?? null, done: it.done, tone: toneOf(it) });
  }
  return [...out.values()];
}

export interface OfficeData { calendar: CalendarDay[]; suspension: Suspension | null }

export async function readOfficeData(nowMs: number): Promise<OfficeData> {
  return {
    calendar: await cachedCalendar(lifeFetcher, nowMs),
    suspension: (await lifeFetcher.cached<Suspension>('suspension'))?.data ?? null,
  };
}
