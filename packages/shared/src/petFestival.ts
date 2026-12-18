import { lunarToSolar, solarToLunar } from './lunar';
import type { PetParts } from './pet';
import { addDays } from './stock';

/**
 * 節日裝扮（issue 207）：春節（除夕～初五）、中秋（當天前後 1 天）、聖誕（12/24–25）。
 * 寵物沒戴配件時暫時戴上節日配件（不寫入資料）；舞台加節日擺設。可在自訂畫面關閉（只存在裝置）。
 */
export type PetFestival = 'cny' | 'midautumn' | 'xmas';
export const PET_FESTIVAL_LABEL: Record<PetFestival, string> = { cny: '春節', midautumn: '中秋', xmas: '聖誕' };
export const PET_FESTIVAL_ACC: Record<PetFestival, PetParts['acc']> = { cny: 'scarf', midautumn: 'bow', xmas: 'beanie' };

export function petFestivalOn(date: string): PetFestival | null {
  const md = date.slice(5);
  if (md === '12-24' || md === '12-25') return 'xmas';
  const l = solarToLunar(date);
  if (!l) return null;
  for (const y of [l.year, l.year + 1]) {
    const ny = lunarToSolar(y, 1, 1);
    if (ny && date >= addDays(ny, -1) && date <= addDays(ny, 4)) return 'cny';
  }
  const ma = lunarToSolar(l.year, 8, 15);
  if (ma && date >= addDays(ma, -1) && date <= addDays(ma, 1)) return 'midautumn';
  return null;
}

/** 沒戴配件時才換上節日配件 */
export const petFestivalParts = (p: PetParts, f: PetFestival | null): PetParts => (f && p.acc === 'none' ? { ...p, acc: PET_FESTIVAL_ACC[f] } : p);
