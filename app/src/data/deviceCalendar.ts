import type { CalItem } from '@home/shared';

/**
 * 手機月曆（#80 ④）網頁版：沒有手機月曆，改為匯出 .ics（見 calendarSync.ts exportIcs）。
 * 原生版在 deviceCalendar.native.ts（expo-calendar）。
 */
export interface DeviceCal { id: string; title: string; account: string }
export interface ExternalEvent { id: string; title: string; start: string; end: string; allDay: boolean }

export const calendarSupported = false;
export async function calendarPermission(_ask: boolean): Promise<boolean> { return false; }
export async function writableCalendars(): Promise<DeviceCal[]> { return []; }
export async function createCalEvent(_calendarId: string, _item: CalItem): Promise<string> { throw new Error('網頁版不支援手機月曆'); }
export async function updateCalEvent(_eventId: string, _item: CalItem): Promise<void> { throw new Error('網頁版不支援手機月曆'); }
export async function deleteCalEvent(_eventId: string): Promise<void> {}
export async function readCalEvents(_from: string, _to: string, _exclude: ReadonlySet<string>): Promise<ExternalEvent[]> { return []; }
