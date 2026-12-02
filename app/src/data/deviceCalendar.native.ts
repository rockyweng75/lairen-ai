import { addDays, type CalItem } from '@home/shared';
import * as Calendar from 'expo-calendar/legacy';
import type { DeviceCal, ExternalEvent } from './deviceCalendar';

/**
 * 手機月曆（#80 ④）：透過 expo-calendar（Android Calendar Provider）寫入使用者選的月曆，
 * 由手機的 Google 帳號同步到雲端；不需要 Google 登入、不經伺服器。
 * 權限只在使用者開啟同步時請求（calendarPermission(true)）。
 */
export type { DeviceCal, ExternalEvent };
export const calendarSupported = true;

export async function calendarPermission(ask: boolean): Promise<boolean> {
  const cur = await Calendar.getCalendarPermissionsAsync();
  if (cur.granted) return true;
  if (!ask || !cur.canAskAgain) return false;
  return (await Calendar.requestCalendarPermissionsAsync()).granted;
}

/** 可以寫入的月曆（例：Google 帳號的「家庭」月曆） */
export async function writableCalendars(): Promise<DeviceCal[]> {
  const list = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
  return list.filter((c) => c.allowsModifications).map((c) => ({ id: c.id, title: c.title, account: c.source?.name ?? '' }));
}

const FREQ = { weekly: Calendar.Frequency.WEEKLY, monthly: Calendar.Frequency.MONTHLY, yearly: Calendar.Frequency.YEARLY } as const;

/** 整天事件用 UTC 午夜（Android 規定），結束為隔天；有時間的用台北時間 */
function details(item: CalItem): Omit<Partial<Calendar.Event>, 'id' | 'organizer'> {
  const timed = !item.allDay;
  return {
    title: item.title,
    notes: item.notes,
    allDay: item.allDay,
    startDate: timed ? new Date(`${item.start}:00+08:00`) : new Date(`${item.start}T00:00:00Z`),
    endDate: timed ? new Date(`${item.end}:00+08:00`) : new Date(`${addDays(item.end, 1)}T00:00:00Z`),
    timeZone: timed ? 'Asia/Taipei' : 'UTC',
    recurrenceRule: item.recurrence ? { frequency: FREQ[item.recurrence.frequency] } : null,
  };
}

export async function createCalEvent(calendarId: string, item: CalItem): Promise<string> {
  return Calendar.createEventAsync(calendarId, details(item));
}

export async function updateCalEvent(eventId: string, item: CalItem): Promise<void> {
  await Calendar.updateEventAsync(eventId, details(item), { futureEvents: true });
}

export async function deleteCalEvent(eventId: string): Promise<void> {
  await Calendar.deleteEventAsync(eventId, { futureEvents: true });
}

const taipei = (d: string | Date) => new Date(new Date(d).getTime() + 8 * 3600000).toISOString().slice(0, 16);

/** 讀手機月曆的行程（選用的「顯示 Google 月曆行程」，只讀、不存進 App）；不含 App 自己寫入的事件 */
export async function readCalEvents(from: string, to: string, exclude: ReadonlySet<string>): Promise<ExternalEvent[]> {
  if (!(await calendarPermission(false))) return [];
  const cals = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).map((c) => c.id);
  if (!cals.length) return [];
  const list = await Calendar.getEventsAsync(cals, new Date(`${from}T00:00:00+08:00`), new Date(`${addDays(to, 1)}T00:00:00+08:00`));
  return list.filter((e) => !exclude.has(e.id)).map((e) => ({
    id: e.id, title: e.title, allDay: e.allDay,
    start: e.allDay ? new Date(e.startDate).toISOString().slice(0, 10) : taipei(e.startDate),
    end: e.allDay ? addDays(new Date(e.endDate).toISOString().slice(0, 10), -1) : taipei(e.endDate),
  }));
}
