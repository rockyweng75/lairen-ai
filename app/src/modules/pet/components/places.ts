import { nearestDistrict, type GpsPoint } from '@home/shared';
import { persist } from '../../../data/persist';

/**
 * 帶寵物出門的地點紀念（issue 147）：只存在這台裝置（`pet.places`），不同步、不寫變更紀錄。
 * 只記縣市與鄉鎮區（由概略位置換算），不存座標。
 */
export interface PetPlace {
  date: string; county: string; district: string; steps?: number;
  /** issue 202：這次散步走了幾分鐘、撿了幾次球（選填，舊資料沒有） */
  minutes?: number; balls?: number;
}
export const PET_PLACES_KEY = 'pet.places';
export const PET_PLACES_MAX = 100;

const cnt = (n: unknown) => n == null || (Number.isInteger(n) && (n as number) >= 0);
const valid = (p: unknown): p is PetPlace => {
  const x = p as PetPlace;
  return !!x && typeof x.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && typeof x.county === 'string' && typeof x.district === 'string' && cnt(x.steps) && cnt(x.minutes) && cnt(x.balls);
};

export function normalizePlaces(raw: unknown): PetPlace[] {
  return Array.isArray(raw) ? raw.filter(valid).slice(0, PET_PLACES_MAX) : [];
}

/** 由座標換算鄉鎮區（座標本身不保留） */
export function placeFromPoint(p: GpsPoint, date: string, steps?: number, extra?: { minutes?: number; balls?: number }): PetPlace {
  const d = nearestDistrict(p);
  return { date, county: d.county, district: d.name, ...(steps ? { steps } : {}), ...(extra?.minutes ? { minutes: extra.minutes } : {}), ...(extra?.balls ? { balls: extra.balls } : {}) };
}

const NUMS = ['steps', 'minutes', 'balls'] as const;

/** 加在最前面；同一天同一區只留一筆（步數、分鐘、撿球取較大），最多 100 筆 */
export function addPlace(list: readonly PetPlace[], p: PetPlace): PetPlace[] {
  const same = list.find((x) => x.date === p.date && x.county === p.county && x.district === p.district);
  const merged: PetPlace = { date: p.date, county: p.county, district: p.district };
  for (const k of NUMS) { const v = Math.max(same?.[k] ?? 0, p[k] ?? 0); if (v) merged[k] = v; }
  return [merged, ...list.filter((x) => x !== same)].slice(0, PET_PLACES_MAX);
}

/** 散步日記貼紙（issue 202）：累積走過 5／10／20 個鄉鎮區、單日 5000 步 */
export type PetDiarySticker = 'district5' | 'district10' | 'district20' | 'steps5000';
export const PET_DIARY_STICKERS: Record<PetDiarySticker, string> = {
  district5: '走過 5 個地方', district10: '走過 10 個地方', district20: '走過 20 個地方', steps5000: '一天 5000 步',
};
export const PET_DIARY_DISTRICTS = [5, 10, 20] as const;
export const PET_DIARY_STEPS = 5000;

/** 日記的一天：同一天去過的地方合併；步數、分鐘、撿球取當天最大（同一趟散步可能記了好幾個地方） */
export interface PetDiaryDay { date: string; places: string[]; steps: number; minutes: number; balls: number; stickers: PetDiarySticker[] }
export interface PetDiaryMonth { month: string; days: PetDiaryDay[] }

/** 依日期由舊到新算貼紙，再以新到舊、依月份分組 */
export function petDiary(list: readonly PetPlace[]): PetDiaryMonth[] {
  const byDay = new Map<string, PetPlace[]>();
  for (const p of list) byDay.set(p.date, [...(byDay.get(p.date) ?? []), p]);
  const seen = new Set<string>();
  const days: PetDiaryDay[] = [];
  for (const date of [...byDay.keys()].sort()) {
    const ps = byDay.get(date)!;
    const before = seen.size;
    const places: string[] = [];
    for (const p of [...ps].reverse()) {
      const k = p.county + p.district;
      if (!places.includes(p.district)) places.push(p.district);
      seen.add(k);
    }
    const max = (k: (typeof NUMS)[number]) => Math.max(0, ...ps.map((p) => p[k] ?? 0));
    const steps = max('steps');
    const stickers: PetDiarySticker[] = [];
    for (const n of PET_DIARY_DISTRICTS) if (before < n && seen.size >= n) stickers.push(`district${n}`);
    if (steps >= PET_DIARY_STEPS) stickers.push('steps5000');
    days.push({ date, places, steps, minutes: max('minutes'), balls: max('balls'), stickers });
  }
  const months: PetDiaryMonth[] = [];
  for (const d of days.reverse()) {
    const m = d.date.slice(0, 7);
    if (months[months.length - 1]?.month !== m) months.push({ month: m, days: [] });
    months[months.length - 1].days.push(d);
  }
  return months;
}

/** 某一天的日記（散步結束的卡片用） */
export const petDiaryDay = (list: readonly PetPlace[], date: string): PetDiaryDay | null =>
  petDiary(list).find((m) => m.month === date.slice(0, 7))?.days.find((d) => d.date === date) ?? null;

/** 去過幾個不同的鄉鎮區 */
export const placeCount = (list: readonly PetPlace[]) => new Set(list.map((x) => x.county + x.district)).size;

export const loadPlaces = async (): Promise<PetPlace[]> => normalizePlaces(await persist.read<unknown>(PET_PLACES_KEY).catch(() => null));
export const savePlaces = (l: PetPlace[]) => persist.write(PET_PLACES_KEY, l).catch(() => {});
