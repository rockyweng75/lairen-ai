import { calendarItems, diffCalendar, icsItems, normalizeCalSync, todayTaipei, toIcs, type CalMap, type CalSource, type CalSyncPrefs } from '@home/shared';
import { anniversaries } from './anniversaries';
import { calendarPermission, calendarSupported, createCalEvent, deleteCalEvent, updateCalEvent } from '../../data/deviceCalendar';
import { isModuleOn } from '../../data/modules';
import { persist } from '../../data/persist';
import { planSets, tripViews, type PlanRow } from './data';
import { liveRows, type SyncState } from '../../data/sync';
import { activeBookings, vehicles } from '../vehicle/data';

/**
 * 同步到手機月曆（#80 ④）App 端：設定 `calsync.prefs` 與對照表 `calsync.map.<家庭>` 只存在這台手機，
 * 不寫變更紀錄、不同步；每台各自開啟。資料變動時由 CalendarSyncer 重算差異寫入。
 */
export const CAL_PREFS_KEY = 'calsync.prefs';
export const calMapKey = (household: string) => `calsync.map.${household}`;

export async function loadCalPrefs(): Promise<CalSyncPrefs> {
  return normalizeCalSync(await persist.read<Partial<CalSyncPrefs>>(CAL_PREFS_KEY).catch(() => null));
}
const listeners = new Set<(p: CalSyncPrefs) => void>();
export const onCalPrefs = (cb: (p: CalSyncPrefs) => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
export async function saveCalPrefs(p: CalSyncPrefs): Promise<void> {
  await persist.write(CAL_PREFS_KEY, p);
  listeners.forEach((cb) => cb(p));
}
export const loadCalMap = async (household: string): Promise<CalMap> => (await persist.read<CalMap>(calMapKey(household)).catch(() => null)) ?? {};
export const saveCalMap = (household: string, m: CalMap) => persist.write(calMapKey(household), m);

/** App 資料 → 月曆來源（模組停用的不寫） */
export function calSource(s: SyncState, me: string, today = todayTaipei()): CalSource {
  const plansOn = isModuleOn(s, 'plans');
  const cars = new Map(vehicles(s).map((v) => [v.id, v.name]));
  return {
    today, me,
    events: plansOn ? liveRows<PlanRow>(s, 'planEvent') : [],
    exceptions: plansOn ? planSets(s).exceptions : new Map(),
    trips: plansOn ? tripViews(s) : [],
    anniversaries: plansOn ? anniversaries(s) : [],
    bookings: isModuleOn(s, 'vehicle') ? activeBookings(s).map((b) => ({ id: b.id, memberId: b.memberId, start: b.start, end: b.end, cancelled: b.cancelled, title: `用車：${cars.get(b.vehicleId) ?? '車'}` })) : [],
  };
}

export interface CalRunResult { created: number; updated: number; removed: number; failed: number }

/**
 * 依差異寫入手機月曆：新增、修改（事件被使用者刪掉時重建）、刪除；每一步成功才更新對照表。
 * 沒有權限或沒開啟時不做事（不會在這裡請求權限）。
 */
export async function runCalendarSync(s: SyncState, me: string, household: string, prefs: CalSyncPrefs): Promise<CalRunResult | null> {
  if (!calendarSupported || !prefs.enabled || !prefs.calendarId) return null;
  if (!(await calendarPermission(false))) return null;
  const map = { ...(await loadCalMap(household)) };
  const diff = diffCalendar(calendarItems(calSource(s, me), prefs), map);
  const r: CalRunResult = { created: 0, updated: 0, removed: 0, failed: 0 };
  for (const x of diff.remove) {
    try { await deleteCalEvent(x.eventId); } catch { /* 使用者已在月曆刪掉 */ }
    delete map[x.key];
    r.removed++;
  }
  for (const x of diff.update) {
    try {
      await updateCalEvent(x.eventId, x.item);
      map[x.item.key] = { eventId: x.eventId, hash: x.item.hash };
      r.updated++;
    } catch {
      try {
        map[x.item.key] = { eventId: await createCalEvent(prefs.calendarId, x.item), hash: x.item.hash };
        r.created++;
      } catch { r.failed++; }
    }
  }
  for (const item of diff.create) {
    try {
      map[item.key] = { eventId: await createCalEvent(prefs.calendarId, item), hash: item.hash };
      r.created++;
    } catch { r.failed++; }
  }
  await saveCalMap(household, map);
  return r;
}

/** 關閉同步：選擇刪除已寫入的事件，或保留（只清掉對照表，之後不再更新） */
export async function stopCalendarSync(household: string, removeEvents: boolean): Promise<number> {
  const map = await loadCalMap(household);
  let n = 0;
  if (removeEvents) for (const m of Object.values(map)) { try { await deleteCalEvent(m.eventId); n++; } catch { /* 已不存在 */ } }
  await saveCalMap(household, {});
  return n;
}

/** 離開家庭：刪掉已寫入手機月曆的事件與對照表（離開後不會再更新，留著只會變成過時的行程） */
export async function forgetCalendarSync(household: string): Promise<number> {
  const n = await stopCalendarSync(household, true);
  await persist.write(calMapKey(household), null);
  return n;
}

/** 網頁版：匯出 .ics（重複行程用 RRULE＋EXDATE） */
export function exportIcsText(s: SyncState, me: string, prefs: CalSyncPrefs, nowMs = Date.now()): { text: string; count: number } {
  const items = icsItems(calSource(s, me, todayTaipei(new Date(nowMs))), prefs);
  return { text: toIcs(items, nowMs), count: items.length };
}
