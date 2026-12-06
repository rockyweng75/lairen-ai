import { nearestDistrict, type GpsPoint } from '@home/shared';
import { persist } from '../../data/persist';

/**
 * 帶寵物出門的地點紀念（issue 147）：只存在這台裝置（`pet.places`），不同步、不寫變更紀錄。
 * 只記縣市與鄉鎮區（由概略位置換算），不存座標。
 */
export interface PetPlace { date: string; county: string; district: string; steps?: number }
export const PET_PLACES_KEY = 'pet.places';
export const PET_PLACES_MAX = 100;

const valid = (p: unknown): p is PetPlace => {
  const x = p as PetPlace;
  return !!x && typeof x.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && typeof x.county === 'string' && typeof x.district === 'string' && (x.steps == null || (Number.isInteger(x.steps) && x.steps >= 0));
};

export function normalizePlaces(raw: unknown): PetPlace[] {
  return Array.isArray(raw) ? raw.filter(valid).slice(0, PET_PLACES_MAX) : [];
}

/** 由座標換算鄉鎮區（座標本身不保留） */
export function placeFromPoint(p: GpsPoint, date: string, steps?: number): PetPlace {
  const d = nearestDistrict(p);
  return { date, county: d.county, district: d.name, ...(steps ? { steps } : {}) };
}

/** 加在最前面；同一天同一區只留一筆（步數取較大），最多 100 筆 */
export function addPlace(list: readonly PetPlace[], p: PetPlace): PetPlace[] {
  const same = list.find((x) => x.date === p.date && x.county === p.county && x.district === p.district);
  const merged: PetPlace = same ? { ...p, steps: Math.max(same.steps ?? 0, p.steps ?? 0) || undefined } : p;
  if (merged.steps == null) delete merged.steps;
  return [merged, ...list.filter((x) => x !== same)].slice(0, PET_PLACES_MAX);
}

/** 去過幾個不同的鄉鎮區 */
export const placeCount = (list: readonly PetPlace[]) => new Set(list.map((x) => x.county + x.district)).size;

export const loadPlaces = async (): Promise<PetPlace[]> => normalizePlaces(await persist.read<unknown>(PET_PLACES_KEY).catch(() => null));
export const savePlaces = (l: PetPlace[]) => persist.write(PET_PLACES_KEY, l).catch(() => {});
